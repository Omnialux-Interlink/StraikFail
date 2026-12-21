import { compressImageForUpload } from './imageCompression';
import { supabase } from './supabase';

export type R2PhotoSlot = 'gallery' | 'favorite' | 'proud';

export interface R2UploadedPhotoResult {
  key: string;
  slot: R2PhotoSlot;
  canonicalUrl: string;
  contentType: string;
  sizeBytes: number;
  originalSizeBytes: number;
  wasCompressed: boolean;
  fileName: string;
}

interface PresignResponsePayload {
  key: string;
  slot: R2PhotoSlot;
  uploadUrl: string;
  method: 'PUT';
  requiredHeaders: Record<string, string>;
  expiresIn: number;
  expiresAt: string;
  canonicalUrl: string;
}

interface ConfirmResponsePayload {
  confirmed: boolean;
  key: string;
  slot: R2PhotoSlot;
  size: number;
  contentType: string;
  etag: string;
  canonicalUrl: string;
}

interface PrivateUrlResponsePayload {
  url: string;
  key: string;
  slot: R2PhotoSlot;
  expiresIn: number;
  expiresAt: string;
  authorization: 'owner' | 'unlocked-straik';
}

const MANAGED_R2_KEY_REGEX =
  /^users\/([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})\/(gallery|favorite|proud)\/(\d{13}_[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.(webp|jpg|png|gif))$/i;

const PRIVATE_URL_REFRESH_BUFFER_MS = 30_000; // Renovar 30 s antes de expirar
const MAX_BATCH_DELETE = 50;
const MAX_ACCOUNT_DELETE_CALLS = 10;

interface CachedPrivateUrl {
  url: string;
  expiresAtMs: number;
}

const privateUrlCache = new Map<string, CachedPrivateUrl>();
const inFlightPrivateUrlRequests = new Map<string, Promise<string>>();

export function clearPrivatePhotoUrlCache(): void {
  privateUrlCache.clear();
  inFlightPrivateUrlRequests.clear();
}

function getApiBaseUrl(): string {
  const configured = (
    (import.meta.env.VITE_PHOTOS_API_BASE_URL as string | undefined) ?? ''
  )
    .trim()
    .replace(/\/+$/, '');
  return configured;
}

function buildApiEndpoint(pathname: string): string {
  const base = getApiBaseUrl();
  return base ? `${base}${pathname}` : pathname;
}

function decodeSafely(segment: string): string | null {
  try {
    return decodeURIComponent(segment);
  } catch {
    return null;
  }
}

export interface ParsedClientR2PhotoRef {
  key: string;
  userId: string;
  slot: R2PhotoSlot;
  isPrivate: boolean;
}

export function parseManagedR2PhotoReference(
  reference: string | null | undefined
): ParsedClientR2PhotoRef | null {
  if (!reference || typeof reference !== 'string') return null;
  const trimmed = reference.trim();
  if (!trimmed) return null;

  const directMatch = MANAGED_R2_KEY_REGEX.exec(trimmed);
  if (directMatch) {
    const slot = directMatch[2].toLowerCase() as R2PhotoSlot;
    return {
      key: trimmed,
      userId: directMatch[1].toLowerCase(),
      slot,
      isPrivate: slot === 'favorite' || slot === 'proud',
    };
  }

  let pathname: string;
  if (/^https?:\/\//i.test(trimmed)) {
    try {
      pathname = new URL(trimmed).pathname;
    } catch {
      return null;
    }
  } else {
    pathname = trimmed.split('?')[0]?.split('#')[0] ?? '';
  }

  for (const prefix of ['/api/photos/gallery/', '/api/photos/private/']) {
    if (pathname.startsWith(prefix)) {
      const candidate = decodeSafely(pathname.slice(prefix.length));
      if (!candidate) return null;
      const match = MANAGED_R2_KEY_REGEX.exec(candidate);
      if (!match) return null;
      const slot = match[2].toLowerCase() as R2PhotoSlot;
      if (prefix === '/api/photos/gallery/' && slot !== 'gallery') return null;
      if (
        prefix === '/api/photos/private/' &&
        slot !== 'favorite' &&
        slot !== 'proud'
      ) {
        return null;
      }
      return {
        key: candidate,
        userId: match[1].toLowerCase(),
        slot,
        isPrivate: slot === 'favorite' || slot === 'proud',
      };
    }
  }

  return null;
}

export function isManagedR2PhotoUrl(url: string | null | undefined): boolean {
  return parseManagedR2PhotoReference(url) !== null;
}

export function isManagedPrivateR2PhotoUrl(
  url: string | null | undefined
): boolean {
  return parseManagedR2PhotoReference(url)?.isPrivate === true;
}

export function extractManagedR2PhotoKeyForUser(
  url: string | null | undefined,
  userId: string
): string | null {
  const parsed = parseManagedR2PhotoReference(url);
  if (!parsed) return null;
  return parsed.userId === userId.trim().toLowerCase() ? parsed.key : null;
}

async function getAccessTokenOrThrow(): Promise<string> {
  const {
    data: { session },
    error,
  } = await supabase.auth.getSession();

  if (error || !session?.access_token) {
    throw new Error('Tu sesión ha expirado. Inicia sesión de nuevo para gestionar fotografías.');
  }

  return session.access_token;
}

async function parseErrorMessage(
  response: Response,
  fallback: string
): Promise<string> {
  try {
    const contentType = response.headers.get('Content-Type') ?? '';
    if (contentType.includes('application/json')) {
      const body = (await response.json()) as { error?: unknown };
      if (typeof body?.error === 'string' && body.error.trim()) {
        return body.error.trim();
      }
    }
  } catch {
    // Usar mensaje de respaldo
  }
  return `${fallback} (HTTP ${response.status})`;
}

/**
 * Sube una fotografía a Cloudflare R2 (`red-social-fotografias`) mediante el flujo seguro:
 * 1) Comprime/redimensiona a WebP en el navegador.
 * 2) Solicita URL firmada temporal PUT al Worker (`POST /api/photos/presign`) con JWT de Supabase.
 * 3) Sube los bytes directamente desde el navegador a R2 (`PUT uploadUrl`).
 * 4) Confirma el objeto en el Worker (`POST /api/photos/confirm`) usando el binding `PHOTOS_BUCKET`.
 */
export async function uploadPhotoToR2(params: {
  file: File;
  slot: R2PhotoSlot;
  fetchImpl?: typeof fetch;
}): Promise<R2UploadedPhotoResult> {
  const fetchFn = params.fetchImpl ?? fetch;
  const compressed = await compressImageForUpload(params.file);
  const accessToken = await getAccessTokenOrThrow();

  // Paso 1: solicitar URL firmada temporal al Worker
  const presignRes = await fetchFn(buildApiEndpoint('/api/photos/presign'), {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${accessToken}`,
      'Content-Type': 'application/json',
      Accept: 'application/json',
    },
    body: JSON.stringify({
      slot: params.slot,
      contentType: compressed.contentType,
      sizeBytes: compressed.sizeBytes,
    }),
  });

  if (!presignRes.ok) {
    throw new Error(
      await parseErrorMessage(
        presignRes,
        'No se pudo preparar la subida segura de la fotografía'
      )
    );
  }

  const presignData = (await presignRes.json()) as PresignResponsePayload;
  if (!presignData?.uploadUrl || !presignData?.key) {
    throw new Error('Respuesta incompleta del servidor al generar URL firmada.');
  }

  // Paso 2: subida directa de los bytes desde el navegador al bucket privado R2
  const putHeaders = new Headers(presignData.requiredHeaders);
  if (!putHeaders.has('Content-Type')) {
    putHeaders.set('Content-Type', compressed.contentType);
  }

  const r2UploadRes = await fetchFn(presignData.uploadUrl, {
    method: 'PUT',
    headers: putHeaders,
    body: compressed.blob,
  });

  if (!r2UploadRes.ok) {
    throw new Error(
      `No se pudo completar la subida directa a Cloudflare R2 (HTTP ${r2UploadRes.status}).`
    );
  }

  // Paso 3: confirmar el objeto en el Worker mediante PHOTOS_BUCKET.head(key)
  const confirmRes = await fetchFn(buildApiEndpoint('/api/photos/confirm'), {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${accessToken}`,
      'Content-Type': 'application/json',
      Accept: 'application/json',
    },
    body: JSON.stringify({ key: presignData.key }),
  });

  if (!confirmRes.ok) {
    throw new Error(
      await parseErrorMessage(
        confirmRes,
        'La fotografía se subió pero no superó la verificación del servidor'
      )
    );
  }

  const confirmData = (await confirmRes.json()) as ConfirmResponsePayload;
  const canonicalUrl = confirmData.canonicalUrl || presignData.canonicalUrl;

  return {
    key: presignData.key,
    slot: params.slot,
    canonicalUrl,
    contentType: confirmData.contentType || compressed.contentType,
    sizeBytes: confirmData.size || compressed.sizeBytes,
    originalSizeBytes: compressed.originalSizeBytes,
    wasCompressed: compressed.wasCompressed,
    fileName: compressed.fileName,
  };
}

/**
 * Resuelve una referencia de fotografía privada (`favorite` o `proud`) obteniendo una
 * URL temporal firmada GET (TTL 5 min) autorizada por el servidor.
 * - Si la URL no es una foto privada gestionada en R2, se devuelve tal cual.
 * - Cachea el resultado en memoria del cliente hasta 30 s antes de expirar.
 */
export async function resolvePrivateR2PhotoUrl(params: {
  reference: string;
  matchId?: string | null;
  forceRefresh?: boolean;
  fetchImpl?: typeof fetch;
}): Promise<string> {
  const parsed = parseManagedR2PhotoReference(params.reference);
  if (!parsed || !parsed.isPrivate) {
    return params.reference;
  }

  const normalizedMatchId = params.matchId?.trim() || '';
  const cacheKey = `${parsed.key}::${normalizedMatchId}`;
  const nowMs = Date.now();

  if (!params.forceRefresh) {
    const cached = privateUrlCache.get(cacheKey);
    if (cached && cached.expiresAtMs - PRIVATE_URL_REFRESH_BUFFER_MS > nowMs) {
      return cached.url;
    }

    const inFlight = inFlightPrivateUrlRequests.get(cacheKey);
    if (inFlight) {
      return inFlight;
    }
  }

  const fetchFn = params.fetchImpl ?? fetch;
  const requestPromise = (async () => {
    const accessToken = await getAccessTokenOrThrow();
    const res = await fetchFn(buildApiEndpoint('/api/photos/private-url'), {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${accessToken}`,
        'Content-Type': 'application/json',
        Accept: 'application/json',
      },
      body: JSON.stringify({
        key: parsed.key,
        ...(normalizedMatchId ? { matchId: normalizedMatchId } : {}),
      }),
    });

    if (!res.ok) {
      throw new Error(
        await parseErrorMessage(
          res,
          'No se pudo autorizar el acceso a esta fotografía privada'
        )
      );
    }

    const data = (await res.json()) as PrivateUrlResponsePayload;
    if (!data?.url) {
      throw new Error('El servidor no devolvió una URL temporal válida.');
    }

    const parsedExpiry = Date.parse(data.expiresAt);
    const expiresAtMs = Number.isFinite(parsedExpiry)
      ? parsedExpiry
      : Date.now() + (data.expiresIn || 300) * 1000;

    privateUrlCache.set(cacheKey, {
      url: data.url,
      expiresAtMs,
    });

    return data.url;
  })();

  inFlightPrivateUrlRequests.set(cacheKey, requestPromise);
  try {
    return await requestPromise;
  } finally {
    inFlightPrivateUrlRequests.delete(cacheKey);
  }
}

/**
 * Elimina de R2 un conjunto de claves/URLs pertenecientes al usuario autenticado
 * mediante `DELETE /api/photos/object` (en lotes de hasta 50).
 */
export async function deleteR2Photos(
  keysOrUrls: readonly string[],
  fetchImpl: typeof fetch = fetch
): Promise<number> {
  const uniqueKeys = Array.from(
    new Set(
      keysOrUrls
        .map((item) => parseManagedR2PhotoReference(item)?.key ?? null)
        .filter((k): k is string => Boolean(k))
    )
  );
  if (uniqueKeys.length === 0) return 0;

  const accessToken = await getAccessTokenOrThrow();
  let deletedTotal = 0;

  for (let i = 0; i < uniqueKeys.length; i += MAX_BATCH_DELETE) {
    const batch = uniqueKeys.slice(i, i + MAX_BATCH_DELETE);
    const res = await fetchImpl(buildApiEndpoint('/api/photos/object'), {
      method: 'DELETE',
      headers: {
        Authorization: `Bearer ${accessToken}`,
        'Content-Type': 'application/json',
        Accept: 'application/json',
      },
      body: JSON.stringify({ keys: batch }),
    });

    if (!res.ok) {
      throw new Error(
        await parseErrorMessage(
          res,
          'No se pudieron eliminar las fotografías en Cloudflare R2'
        )
      );
    }

    const data = (await res.json()) as { deletedCount?: number };
    deletedTotal += typeof data?.deletedCount === 'number' ? data.deletedCount : batch.length;

    // Invalidar cualquier URL temporal cacheada para claves borradas
    for (const deletedKey of batch) {
      for (const cacheKey of privateUrlCache.keys()) {
        if (cacheKey.startsWith(`${deletedKey}::`)) {
          privateUrlCache.delete(cacheKey);
        }
      }
    }
  }

  return deletedTotal;
}

/**
 * Elimina todas las fotografías del usuario autenticado almacenadas en Cloudflare R2
 * antes de eliminar definitivamente la cuenta.
 */
export async function deleteAllOwnR2AccountPhotos(
  fetchImpl: typeof fetch = fetch
): Promise<number> {
  const accessToken = await getAccessTokenOrThrow();
  let deletedTotal = 0;

  for (let attempt = 0; attempt < MAX_ACCOUNT_DELETE_CALLS; attempt++) {
    const res = await fetchImpl(buildApiEndpoint('/api/photos/account'), {
      method: 'DELETE',
      headers: {
        Authorization: `Bearer ${accessToken}`,
        Accept: 'application/json',
      },
    });

    if (!res.ok) {
      throw new Error(
        await parseErrorMessage(
          res,
          'No se pudieron limpiar las fotografías de tu cuenta en R2'
        )
      );
    }

    const data = (await res.json()) as {
      deletedCount?: number;
      truncated?: boolean;
    };
    deletedTotal += typeof data?.deletedCount === 'number' ? data.deletedCount : 0;
    if (!data?.truncated) {
      break;
    }
  }

  clearPrivatePhotoUrlCache();
  return deletedTotal;
}
