import {
  DEFAULT_R2_BUCKET_NAME,
  MAX_BATCH_DELETE_KEYS,
  MAX_PHOTO_SIZE_BYTES,
  MIN_PHOTO_SIZE_BYTES,
  buildCanonicalPhotoUrl,
  decodePathSafely,
  extractManagedPhotoKeyFromReference,
  generateManagedPhotoKey,
  isPrivatePhotoSlot,
  isValidPhotoSlot,
  isValidUuid,
  normalizeAllowedImageMime,
  parseManagedPhotoKey,
} from './photoKeys';
import {
  createPresignedR2GetUrl,
  createPresignedR2PutUrl,
  type R2PresignCredentials,
} from './r2Presign';
import { checkRateLimit, getClientIp } from './rateLimit';
import {
  verifyPrivatePhotoAccess,
  verifySupabaseRequestAuth,
} from './supabaseAuth';
import type {
  WorkerCacheLike,
  WorkerEnv,
  WorkerExecutionContext,
} from './types';

const PRESIGN_PUT_TTL_SECONDS = 120;
const PRESIGN_GET_PRIVATE_TTL_SECONDS = 300;
const GALLERY_EDGE_CACHE_SECONDS = 604800; // 7 días (claves UUID inmutables)
const MAX_JSON_BODY_BYTES = 32 * 1024;
const MAX_ACCOUNT_DELETE_PAGES = 10; // Hasta 10.000 objetos por petición síncrona

export interface PhotoApiRuntimeOptions {
  fetchImpl?: typeof fetch;
  edgeCache?: WorkerCacheLike | null;
  now?: () => Date;
}

export function buildApiJsonResponse(
  body: unknown,
  status = 200,
  extraHeaders?: Record<string, string>
): Response {
  const headers = new Headers({
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
    'X-Content-Type-Options': 'nosniff',
    'X-Frame-Options': 'DENY',
    'Referrer-Policy': 'no-referrer',
    ...extraHeaders,
  });
  return new Response(JSON.stringify(body), { status, headers });
}

function getR2PresignCredentials(env: WorkerEnv): R2PresignCredentials | null {
  const accountId = (env.R2_ACCOUNT_ID ?? '').trim();
  const bucketName = (env.R2_BUCKET_NAME ?? DEFAULT_R2_BUCKET_NAME).trim();
  const accessKeyId = (env.R2_ACCESS_KEY_ID ?? '').trim();
  const secretAccessKey = (env.R2_SECRET_ACCESS_KEY ?? '').trim();

  if (!accountId || !bucketName || !accessKeyId || !secretAccessKey) {
    return null;
  }

  return {
    accountId,
    bucketName,
    accessKeyId,
    secretAccessKey,
  };
}

function resolveDefaultEdgeCache(
  override?: WorkerCacheLike | null
): WorkerCacheLike | null {
  if (override !== undefined) return override;
  const globalCaches = (
    globalThis as unknown as { caches?: { default?: WorkerCacheLike } }
  ).caches;
  return globalCaches?.default ?? null;
}

async function readJsonBody(
  request: Request
): Promise<
  | { ok: true; data: Record<string, unknown> }
  | { ok: false; status: 400 | 413; error: string }
> {
  const contentLengthHeader = request.headers.get('Content-Length');
  if (contentLengthHeader) {
    const parsedLength = Number(contentLengthHeader);
    if (Number.isFinite(parsedLength) && parsedLength > MAX_JSON_BODY_BYTES) {
      return { ok: false, status: 413, error: 'Cuerpo de petición demasiado grande' };
    }
  }

  let rawText: string;
  try {
    rawText = await request.text();
  } catch {
    return { ok: false, status: 400, error: 'No se pudo leer el cuerpo JSON' };
  }

  if (rawText.length > MAX_JSON_BODY_BYTES) {
    return { ok: false, status: 413, error: 'Cuerpo de petición demasiado grande' };
  }

  if (!rawText.trim()) {
    return { ok: true, data: {} };
  }

  try {
    const parsed = JSON.parse(rawText) as unknown;
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
      return { ok: false, status: 400, error: 'Se esperaba un objeto JSON válido' };
    }
    return { ok: true, data: parsed as Record<string, unknown> };
  } catch {
    return { ok: false, status: 400, error: 'JSON inválido' };
  }
}

export function buildPhotosHealthPayload(env: WorkerEnv) {
  const supabaseUrlConfigured = Boolean((env.SUPABASE_URL ?? '').trim());
  const supabaseAnonConfigured = Boolean((env.SUPABASE_ANON_KEY ?? '').trim());
  const hs256LocalConfigured = Boolean((env.SUPABASE_JWT_SECRET ?? '').trim());
  const presignReady = Boolean(getR2PresignCredentials(env));
  const r2Binding = Boolean(env.PHOTOS_BUCKET);

  const authMode = supabaseUrlConfigured
    ? hs256LocalConfigured
      ? 'jwks+hs256-local'
      : supabaseAnonConfigured
        ? 'jwks+auth-api-fallback'
        : 'jwks-only'
    : hs256LocalConfigured
      ? 'hs256-local'
      : 'unconfigured';

  return {
    ok: true,
    service: 'straikfail-worker',
    stage: 2,
    bucketPrivacy: 'private',
    r2BindingConfigured: r2Binding,
    capabilities: {
      r2Binding,
      presignReady,
      supabaseAuthReady: supabaseUrlConfigured || hs256LocalConfigured,
      privateUnlockAuthReady: supabaseUrlConfigured && supabaseAnonConfigured,
      authMode,
      nativeRateLimit: Boolean(
        env.PHOTO_UPLOAD_RATE_LIMITER || env.PHOTO_API_RATE_LIMITER
      ),
    },
  };
}

async function handlePresignUpload(
  request: Request,
  env: WorkerEnv,
  url: URL,
  runtime: PhotoApiRuntimeOptions
): Promise<Response> {
  if (request.method !== 'POST') {
    return buildApiJsonResponse({ error: 'Method not allowed' }, 405);
  }

  const now = runtime.now?.() ?? new Date();
  const auth = await verifySupabaseRequestAuth(request, env, {
    fetchImpl: runtime.fetchImpl,
    nowSeconds: Math.floor(now.getTime() / 1000),
  });
  if (!auth.ok) {
    return buildApiJsonResponse({ error: auth.error }, auth.status);
  }

  const ip = getClientIp(request);
  const [userLimit, ipLimit] = await Promise.all([
    checkRateLimit({
      binding: env.PHOTO_UPLOAD_RATE_LIMITER,
      key: `photo-presign:user:${auth.user.id}`,
      limit: 20,
      windowSeconds: 300,
      nowMs: now.getTime(),
    }),
    checkRateLimit({
      binding: env.PHOTO_API_RATE_LIMITER,
      key: `photo-presign:ip:${ip}`,
      limit: 60,
      windowSeconds: 60,
      nowMs: now.getTime(),
    }),
  ]);

  if (!userLimit.allowed || !ipLimit.allowed) {
    const retryAfter = Math.max(
      userLimit.retryAfterSeconds,
      ipLimit.retryAfterSeconds,
      1
    );
    return buildApiJsonResponse(
      {
        error:
          'Has alcanzado temporalmente el límite de subidas de fotografías. Inténtalo en unos momentos.',
      },
      429,
      { 'Retry-After': String(retryAfter) }
    );
  }

  const credentials = getR2PresignCredentials(env);
  if (!credentials) {
    return buildApiJsonResponse(
      {
        error:
          'El servicio de firma temporal para R2 no está configurado todavía en el servidor.',
      },
      503
    );
  }

  const parsedBody = await readJsonBody(request);
  if (!parsedBody.ok) {
    return buildApiJsonResponse(
      { error: parsedBody.error },
      parsedBody.status
    );
  }

  const { slot, contentType, sizeBytes } = parsedBody.data;

  if (!isValidPhotoSlot(slot)) {
    return buildApiJsonResponse(
      {
        error:
          'Slot de fotografía inválido. Valores permitidos: gallery, favorite, proud.',
      },
      400
    );
  }

  const normalizedMime = normalizeAllowedImageMime(contentType);
  if (!normalizedMime) {
    return buildApiJsonResponse(
      {
        error:
          'Tipo de imagen no permitido. Solo se aceptan WebP, JPEG, PNG o GIF.',
      },
      415
    );
  }

  if (
    typeof sizeBytes !== 'number' ||
    !Number.isFinite(sizeBytes) ||
    !Number.isInteger(sizeBytes) ||
    sizeBytes < MIN_PHOTO_SIZE_BYTES
  ) {
    return buildApiJsonResponse(
      { error: 'Tamaño de archivo inválido.' },
      400
    );
  }

  if (sizeBytes > MAX_PHOTO_SIZE_BYTES) {
    return buildApiJsonResponse(
      {
        error: `La fotografía supera el límite máximo permitido de ${Math.floor(MAX_PHOTO_SIZE_BYTES / (1024 * 1024))} MB.`,
      },
      413
    );
  }

  const key = generateManagedPhotoKey({
    userId: auth.user.id,
    slot,
    contentType: normalizedMime,
    nowMs: now.getTime(),
  });
  const parsedKey = parseManagedPhotoKey(key);
  if (!parsedKey) {
    return buildApiJsonResponse(
      { error: 'Error interno generando la clave de fotografía' },
      500
    );
  }

  const presigned = await createPresignedR2PutUrl({
    credentials,
    key,
    contentType: normalizedMime,
    expiresInSeconds: PRESIGN_PUT_TTL_SECONDS,
    now,
  });

  return buildApiJsonResponse({
    key,
    slot,
    uploadUrl: presigned.url,
    method: 'PUT',
    requiredHeaders: {
      'Content-Type': normalizedMime,
    },
    expiresIn: presigned.expiresIn,
    expiresAt: presigned.expiresAt,
    canonicalUrl: buildCanonicalPhotoUrl(url.origin, parsedKey),
  });
}

async function handleConfirmUpload(
  request: Request,
  env: WorkerEnv,
  url: URL,
  runtime: PhotoApiRuntimeOptions
): Promise<Response> {
  if (request.method !== 'POST') {
    return buildApiJsonResponse({ error: 'Method not allowed' }, 405);
  }

  const now = runtime.now?.() ?? new Date();
  const auth = await verifySupabaseRequestAuth(request, env, {
    fetchImpl: runtime.fetchImpl,
    nowSeconds: Math.floor(now.getTime() / 1000),
  });
  if (!auth.ok) {
    return buildApiJsonResponse({ error: auth.error }, auth.status);
  }

  if (!env.PHOTOS_BUCKET) {
    return buildApiJsonResponse(
      { error: 'Binding R2 PHOTOS_BUCKET no disponible en este entorno.' },
      503
    );
  }

  const parsedBody = await readJsonBody(request);
  if (!parsedBody.ok) {
    return buildApiJsonResponse(
      { error: parsedBody.error },
      parsedBody.status
    );
  }

  const parsedKey = parseManagedPhotoKey(parsedBody.data.key);
  if (!parsedKey) {
    return buildApiJsonResponse({ error: 'Clave de fotografía inválida.' }, 400);
  }

  if (parsedKey.userId !== auth.user.id) {
    return buildApiJsonResponse(
      { error: 'No autorizado para confirmar objetos de otro usuario.' },
      403
    );
  }

  const objectMeta = await env.PHOTOS_BUCKET.head(parsedKey.key);
  if (!objectMeta) {
    return buildApiJsonResponse(
      { error: 'La fotografía aún no existe en el almacenamiento R2.' },
      404
    );
  }

  // Defensa en profundidad: si el archivo subido incumple tamaño o tipo MIME, eliminarlo de R2 inmediatamente
  if (
    objectMeta.size < MIN_PHOTO_SIZE_BYTES ||
    objectMeta.size > MAX_PHOTO_SIZE_BYTES
  ) {
    await env.PHOTOS_BUCKET.delete(parsedKey.key);
    return buildApiJsonResponse(
      {
        error:
          'El archivo subido supera el límite máximo permitido y ha sido descartado.',
      },
      413
    );
  }

  const uploadedMime = normalizeAllowedImageMime(
    objectMeta.httpMetadata?.contentType ?? parsedKey.expectedContentType
  );
  if (!uploadedMime) {
    await env.PHOTOS_BUCKET.delete(parsedKey.key);
    return buildApiJsonResponse(
      {
        error:
          'El tipo de contenido del archivo subido no es una imagen válida y ha sido descartado.',
      },
      415
    );
  }

  return buildApiJsonResponse({
    confirmed: true,
    key: parsedKey.key,
    slot: parsedKey.slot,
    size: objectMeta.size,
    contentType: uploadedMime,
    etag: objectMeta.httpEtag || objectMeta.etag,
    canonicalUrl: buildCanonicalPhotoUrl(url.origin, parsedKey),
  });
}

async function handleServeGalleryPhoto(
  request: Request,
  env: WorkerEnv,
  ctx: WorkerExecutionContext,
  url: URL,
  rawKeySegment: string,
  runtime: PhotoApiRuntimeOptions
): Promise<Response> {
  if (request.method !== 'GET' && request.method !== 'HEAD') {
    return buildApiJsonResponse({ error: 'Method not allowed' }, 405);
  }

  const decodedKey = decodePathSafely(rawKeySegment);
  const parsedKey = parseManagedPhotoKey(decodedKey);
  if (!parsedKey) {
    return buildApiJsonResponse({ error: 'Fotografía no encontrada' }, 404);
  }

  // Nunca permitir que el endpoint de galería sirva fotografías privadas (`favorite` o `proud`)
  if (parsedKey.slot !== 'gallery') {
    return buildApiJsonResponse(
      { error: 'Acceso denegado: fotografía privada' },
      403
    );
  }

  if (!env.PHOTOS_BUCKET) {
    return buildApiJsonResponse(
      { error: 'Binding R2 PHOTOS_BUCKET no disponible' },
      503
    );
  }

  const edgeCache = resolveDefaultEdgeCache(runtime.edgeCache);
  const cacheKeyUrl = `${url.origin}/api/photos/gallery/${parsedKey.key}`;
  const cacheKeyRequest = new Request(cacheKeyUrl, { method: 'GET' });

  if (edgeCache && request.method === 'GET') {
    const cached = await edgeCache.match(cacheKeyRequest);
    if (cached) {
      return cached;
    }
  }

  const object = await env.PHOTOS_BUCKET.get(parsedKey.key);
  if (!object) {
    return buildApiJsonResponse({ error: 'Fotografía no encontrada' }, 404);
  }

  const safeContentType =
    normalizeAllowedImageMime(object.httpMetadata?.contentType) ??
    parsedKey.expectedContentType;
  const etag = object.httpEtag || `"${object.etag}"`;
  const ifNoneMatch = request.headers.get('If-None-Match');

  const headers = new Headers({
    'Content-Type': safeContentType,
    'Cache-Control': `public, max-age=${GALLERY_EDGE_CACHE_SECONDS}, immutable`,
    ETag: etag,
    'Content-Length': String(object.size),
    'X-Content-Type-Options': 'nosniff',
    'Cross-Origin-Resource-Policy': 'same-site',
  });

  if (ifNoneMatch && ifNoneMatch === etag) {
    return new Response(null, { status: 304, headers });
  }

  const response = new Response(
    request.method === 'HEAD' ? null : object.body,
    {
      status: 200,
      headers,
    }
  );

  if (edgeCache && request.method === 'GET') {
    ctx.waitUntil(edgeCache.put(cacheKeyRequest, response.clone()));
  }

  return response;
}

async function handlePrivatePhotoSignedUrl(
  request: Request,
  env: WorkerEnv,
  runtime: PhotoApiRuntimeOptions
): Promise<Response> {
  if (request.method !== 'POST') {
    return buildApiJsonResponse({ error: 'Method not allowed' }, 405);
  }

  const now = runtime.now?.() ?? new Date();
  const auth = await verifySupabaseRequestAuth(request, env, {
    fetchImpl: runtime.fetchImpl,
    nowSeconds: Math.floor(now.getTime() / 1000),
  });
  if (!auth.ok) {
    return buildApiJsonResponse({ error: auth.error }, auth.status);
  }

  const rateCheck = await checkRateLimit({
    binding: env.PHOTO_API_RATE_LIMITER,
    key: `photo-private-url:user:${auth.user.id}`,
    limit: 120,
    windowSeconds: 60,
    nowMs: now.getTime(),
  });
  if (!rateCheck.allowed) {
    return buildApiJsonResponse(
      { error: 'Demasiadas solicitudes de acceso a fotografías privadas.' },
      429,
      { 'Retry-After': String(rateCheck.retryAfterSeconds) }
    );
  }

  if (!env.PHOTOS_BUCKET) {
    return buildApiJsonResponse(
      { error: 'Binding R2 PHOTOS_BUCKET no disponible.' },
      503
    );
  }

  const credentials = getR2PresignCredentials(env);
  if (!credentials) {
    return buildApiJsonResponse(
      { error: 'Credenciales de firma temporal R2 no configuradas en servidor.' },
      503
    );
  }

  const parsedBody = await readJsonBody(request);
  if (!parsedBody.ok) {
    return buildApiJsonResponse(
      { error: parsedBody.error },
      parsedBody.status
    );
  }

  const parsedKey = extractManagedPhotoKeyFromReference(parsedBody.data.key);
  if (!parsedKey || !isPrivatePhotoSlot(parsedKey.slot)) {
    return buildApiJsonResponse(
      { error: 'Referencia de fotografía privada inválida.' },
      400
    );
  }

  const matchId =
    typeof parsedBody.data.matchId === 'string'
      ? parsedBody.data.matchId.trim()
      : null;

  const access = await verifyPrivatePhotoAccess({
    requester: auth.user,
    ownerId: parsedKey.userId,
    slot: parsedKey.slot,
    key: parsedKey.key,
    matchId,
    env,
    fetchImpl: runtime.fetchImpl,
  });

  if (!access.authorized) {
    return buildApiJsonResponse({ error: access.error }, access.status);
  }

  const head = await env.PHOTOS_BUCKET.head(parsedKey.key);
  if (!head) {
    return buildApiJsonResponse(
      { error: 'Fotografía privada no encontrada en almacenamiento.' },
      404
    );
  }

  const presignedGet = await createPresignedR2GetUrl({
    credentials,
    key: parsedKey.key,
    expiresInSeconds: PRESIGN_GET_PRIVATE_TTL_SECONDS,
    responseContentDisposition: 'inline',
    responseCacheControl: `private, max-age=${PRESIGN_GET_PRIVATE_TTL_SECONDS}, no-transform`,
    now,
  });

  return buildApiJsonResponse(
    {
      url: presignedGet.url,
      key: parsedKey.key,
      slot: parsedKey.slot,
      expiresIn: presignedGet.expiresIn,
      expiresAt: presignedGet.expiresAt,
      authorization: access.reason,
    },
    200,
    { 'Cache-Control': 'private, no-store' }
  );
}

async function handleServePrivatePhotoAuthenticated(
  request: Request,
  env: WorkerEnv,
  url: URL,
  rawKeySegment: string,
  runtime: PhotoApiRuntimeOptions
): Promise<Response> {
  if (request.method !== 'GET' && request.method !== 'HEAD') {
    return buildApiJsonResponse({ error: 'Method not allowed' }, 405);
  }

  const now = runtime.now?.() ?? new Date();
  const auth = await verifySupabaseRequestAuth(request, env, {
    fetchImpl: runtime.fetchImpl,
    nowSeconds: Math.floor(now.getTime() / 1000),
  });
  if (!auth.ok) {
    return buildApiJsonResponse(
      { error: 'Fotografía privada: autenticación requerida.' },
      auth.status,
      { 'Cache-Control': 'private, no-store' }
    );
  }

  const decodedKey = decodePathSafely(rawKeySegment);
  const parsedKey = parseManagedPhotoKey(decodedKey);
  if (!parsedKey || !isPrivatePhotoSlot(parsedKey.slot)) {
    return buildApiJsonResponse(
      { error: 'Fotografía privada no encontrada.' },
      404,
      { 'Cache-Control': 'private, no-store' }
    );
  }

  if (!env.PHOTOS_BUCKET) {
    return buildApiJsonResponse(
      { error: 'Binding R2 PHOTOS_BUCKET no disponible.' },
      503
    );
  }

  const rawMatchId = url.searchParams.get('matchId');
  const matchId = isValidUuid(rawMatchId) ? rawMatchId.trim() : null;

  const access = await verifyPrivatePhotoAccess({
    requester: auth.user,
    ownerId: parsedKey.userId,
    slot: parsedKey.slot,
    key: parsedKey.key,
    matchId,
    env,
    fetchImpl: runtime.fetchImpl,
  });

  if (!access.authorized) {
    return buildApiJsonResponse(
      { error: access.error },
      access.status,
      { 'Cache-Control': 'private, no-store' }
    );
  }

  const object = await env.PHOTOS_BUCKET.get(parsedKey.key);
  if (!object) {
    return buildApiJsonResponse(
      { error: 'Fotografía privada no encontrada.' },
      404,
      { 'Cache-Control': 'private, no-store' }
    );
  }

  const safeContentType =
    normalizeAllowedImageMime(object.httpMetadata?.contentType) ??
    parsedKey.expectedContentType;

  return new Response(request.method === 'HEAD' ? null : object.body, {
    status: 200,
    headers: {
      'Content-Type': safeContentType,
      'Content-Length': String(object.size),
      'Cache-Control': 'private, no-store, max-age=0',
      'X-Content-Type-Options': 'nosniff',
      'Cross-Origin-Resource-Policy': 'same-site',
    },
  });
}

async function handleDeletePhotoObjects(
  request: Request,
  env: WorkerEnv,
  ctx: WorkerExecutionContext,
  url: URL,
  runtime: PhotoApiRuntimeOptions
): Promise<Response> {
  if (request.method !== 'DELETE') {
    return buildApiJsonResponse({ error: 'Method not allowed' }, 405);
  }

  const now = runtime.now?.() ?? new Date();
  const auth = await verifySupabaseRequestAuth(request, env, {
    fetchImpl: runtime.fetchImpl,
    nowSeconds: Math.floor(now.getTime() / 1000),
  });
  if (!auth.ok) {
    return buildApiJsonResponse({ error: auth.error }, auth.status);
  }

  if (!env.PHOTOS_BUCKET) {
    return buildApiJsonResponse(
      { error: 'Binding R2 PHOTOS_BUCKET no disponible.' },
      503
    );
  }

  const parsedBody = await readJsonBody(request);
  if (!parsedBody.ok) {
    return buildApiJsonResponse(
      { error: parsedBody.error },
      parsedBody.status
    );
  }

  const rawCandidates: unknown[] = [];
  if (typeof parsedBody.data.key === 'string') {
    rawCandidates.push(parsedBody.data.key);
  }
  if (Array.isArray(parsedBody.data.keys)) {
    rawCandidates.push(...parsedBody.data.keys);
  }

  if (rawCandidates.length === 0) {
    return buildApiJsonResponse(
      { error: 'Debes indicar al menos una clave de fotografía a eliminar.' },
      400
    );
  }

  if (rawCandidates.length > MAX_BATCH_DELETE_KEYS) {
    return buildApiJsonResponse(
      {
        error: `Máximo ${MAX_BATCH_DELETE_KEYS} fotografías por solicitud de borrado.`,
      },
      400
    );
  }

  const validatedKeys: string[] = [];
  const galleryKeysToPurge: string[] = [];
  const seen = new Set<string>();

  for (const rawItem of rawCandidates) {
    const parsed = extractManagedPhotoKeyFromReference(rawItem);
    if (!parsed) {
      return buildApiJsonResponse(
        { error: 'Una o más claves de fotografía tienen un formato inválido.' },
        400
      );
    }
    if (parsed.userId !== auth.user.id) {
      return buildApiJsonResponse(
        { error: 'No autorizado para eliminar fotografías de otro usuario.' },
        403
      );
    }
    if (!seen.has(parsed.key)) {
      seen.add(parsed.key);
      validatedKeys.push(parsed.key);
      if (parsed.slot === 'gallery') {
        galleryKeysToPurge.push(parsed.key);
      }
    }
  }

  await env.PHOTOS_BUCKET.delete(validatedKeys);

  const edgeCache = resolveDefaultEdgeCache(runtime.edgeCache);
  if (edgeCache && galleryKeysToPurge.length > 0) {
    ctx.waitUntil(
      Promise.all(
        galleryKeysToPurge.map((key) =>
          edgeCache.delete(
            new Request(`${url.origin}/api/photos/gallery/${key}`, {
              method: 'GET',
            })
          )
        )
      )
    );
  }

  return buildApiJsonResponse({
    deletedCount: validatedKeys.length,
    deletedKeys: validatedKeys,
  });
}

async function handleDeleteOwnAccountPhotos(
  request: Request,
  env: WorkerEnv,
  ctx: WorkerExecutionContext,
  url: URL,
  runtime: PhotoApiRuntimeOptions
): Promise<Response> {
  if (request.method !== 'DELETE') {
    return buildApiJsonResponse({ error: 'Method not allowed' }, 405);
  }

  const now = runtime.now?.() ?? new Date();
  const auth = await verifySupabaseRequestAuth(request, env, {
    fetchImpl: runtime.fetchImpl,
    nowSeconds: Math.floor(now.getTime() / 1000),
  });
  if (!auth.ok) {
    return buildApiJsonResponse({ error: auth.error }, auth.status);
  }

  if (!env.PHOTOS_BUCKET) {
    return buildApiJsonResponse(
      { error: 'Binding R2 PHOTOS_BUCKET no disponible.' },
      503
    );
  }

  const prefix = `users/${auth.user.id}/`;
  let cursor: string | undefined = undefined;
  let truncated = false;
  let deletedCount = 0;
  const galleryKeysToPurge: string[] = [];

  for (let page = 0; page < MAX_ACCOUNT_DELETE_PAGES; page++) {
    const listed = await env.PHOTOS_BUCKET.list({
      prefix,
      cursor,
      limit: 1000,
    });

    const keys = listed.objects
      .map((item) => item.key)
      .filter((key) => key.startsWith(prefix));

    if (keys.length > 0) {
      await env.PHOTOS_BUCKET.delete(keys);
      deletedCount += keys.length;
      for (const key of keys) {
        const parsed = parseManagedPhotoKey(key);
        if (parsed?.slot === 'gallery') {
          galleryKeysToPurge.push(key);
        }
      }
    }

    truncated = Boolean(listed.truncated);
    cursor = listed.cursor;
    if (!truncated || !cursor) {
      truncated = false;
      break;
    }
  }

  const edgeCache = resolveDefaultEdgeCache(runtime.edgeCache);
  if (edgeCache && galleryKeysToPurge.length > 0) {
    ctx.waitUntil(
      Promise.all(
        galleryKeysToPurge.map((key) =>
          edgeCache.delete(
            new Request(`${url.origin}/api/photos/gallery/${key}`, {
              method: 'GET',
            })
          )
        )
      )
    );
  }

  return buildApiJsonResponse({
    deletedCount,
    truncated,
  });
}

export async function handlePhotosApiRequest(
  request: Request,
  env: WorkerEnv,
  ctx: WorkerExecutionContext,
  url: URL,
  runtime: PhotoApiRuntimeOptions = {}
): Promise<Response | null> {
  const { pathname } = url;

  if (pathname === '/api/photos/health') {
    if (request.method !== 'GET' && request.method !== 'HEAD') {
      return buildApiJsonResponse({ error: 'Method not allowed' }, 405);
    }
    return buildApiJsonResponse(buildPhotosHealthPayload(env));
  }

  if (pathname === '/api/photos/presign') {
    return handlePresignUpload(request, env, url, runtime);
  }

  if (pathname === '/api/photos/confirm') {
    return handleConfirmUpload(request, env, url, runtime);
  }

  if (pathname === '/api/photos/private-url') {
    return handlePrivatePhotoSignedUrl(request, env, runtime);
  }

  if (pathname === '/api/photos/object') {
    return handleDeletePhotoObjects(request, env, ctx, url, runtime);
  }

  if (pathname === '/api/photos/account') {
    return handleDeleteOwnAccountPhotos(request, env, ctx, url, runtime);
  }

  if (pathname.startsWith('/api/photos/gallery/')) {
    const keySegment = pathname.slice('/api/photos/gallery/'.length);
    return handleServeGalleryPhoto(
      request,
      env,
      ctx,
      url,
      keySegment,
      runtime
    );
  }

  if (pathname.startsWith('/api/photos/private/')) {
    const keySegment = pathname.slice('/api/photos/private/'.length);
    return handleServePrivatePhotoAuthenticated(
      request,
      env,
      url,
      keySegment,
      runtime
    );
  }

  return null;
}
