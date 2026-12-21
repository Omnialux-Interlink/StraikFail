import fs from 'node:fs';
import path from 'node:path';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { handleWorkerRequest } from '../../worker/index';
import { generateManagedPhotoKey, parseManagedPhotoKey } from '../../worker/photoKeys';
import { createPresignedR2PutUrl } from '../../worker/r2Presign';
import { resetInMemoryRateLimits } from '../../worker/rateLimit';
import { clearJwksCacheForTests } from '../../worker/supabaseAuth';
import type {
  WorkerCacheLike,
  WorkerEnv,
  WorkerExecutionContext,
  WorkerR2Bucket,
  WorkerR2Object,
  WorkerR2ObjectBody,
} from '../../worker/types';

const USER_A = '11111111-1111-4111-8111-111111111111';
const USER_B = '22222222-2222-4222-8222-222222222222';
const MATCH_1 = '33333333-3333-4333-8333-333333333333';
const SUPABASE_URL = 'https://straikfail-test.supabase.co';
const TEST_JWT_SECRET = 'super-secret-hs256-key-only-for-vitest-123456';
const TEST_R2_SECRET = 'r2-ultra-secret-test-key-never-leak-987654';
const FIXED_NOW = new Date('2026-06-15T12:00:00.000Z');
const FIXED_NOW_SEC = Math.floor(FIXED_NOW.getTime() / 1000);

const textEncoder = new TextEncoder();

function toBase64Url(bytes: Uint8Array): string {
  let binary = '';
  for (let i = 0; i < bytes.length; i++) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function encodeJsonBase64Url(obj: unknown): string {
  return toBase64Url(textEncoder.encode(JSON.stringify(obj)));
}

async function signHs256Jwt(
  payload: Record<string, unknown>,
  secret = TEST_JWT_SECRET
): Promise<string> {
  const headerPart = encodeJsonBase64Url({ alg: 'HS256', typ: 'JWT' });
  const payloadPart = encodeJsonBase64Url(payload);
  const key = await crypto.subtle.importKey(
    'raw',
    textEncoder.encode(secret),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign']
  );
  const sig = await crypto.subtle.sign(
    'HMAC',
    key,
    textEncoder.encode(`${headerPart}.${payloadPart}`)
  );
  return `${headerPart}.${payloadPart}.${toBase64Url(new Uint8Array(sig))}`;
}

async function createEs256KeyPairAndJwt(
  payload: Record<string, unknown>,
  kid = 'key-es256-1'
): Promise<{ token: string; publicJwk: JsonWebKey & { kid: string } }> {
  const keyPair = await crypto.subtle.generateKey(
    { name: 'ECDSA', namedCurve: 'P-256' },
    true,
    ['sign', 'verify']
  );
  const publicJwk = (await crypto.subtle.exportKey(
    'jwk',
    keyPair.publicKey
  )) as JsonWebKey & { kid: string };
  publicJwk.kid = kid;

  const headerPart = encodeJsonBase64Url({ alg: 'ES256', typ: 'JWT', kid });
  const payloadPart = encodeJsonBase64Url(payload);
  const sig = await crypto.subtle.sign(
    { name: 'ECDSA', hash: 'SHA-256' },
    keyPair.privateKey,
    textEncoder.encode(`${headerPart}.${payloadPart}`)
  );
  return {
    token: `${headerPart}.${payloadPart}.${toBase64Url(new Uint8Array(sig))}`,
    publicJwk,
  };
}

interface StoredR2Entry {
  bytes: Uint8Array;
  contentType: string;
  etag: string;
}

class InMemoryR2Bucket implements WorkerR2Bucket {
  public readonly store = new Map<string, StoredR2Entry>();
  public readonly getSpy = vi.fn();
  public readonly headSpy = vi.fn();
  public readonly deleteSpy = vi.fn();
  public readonly listSpy = vi.fn();
  public maxPageSize = 1000;

  putTestObject(key: string, bytes: Uint8Array, contentType: string): void {
    this.store.set(key, {
      bytes,
      contentType,
      etag: `etag-${key.slice(-12)}`,
    });
  }

  async head(key: string): Promise<WorkerR2Object | null> {
    this.headSpy(key);
    const entry = this.store.get(key);
    if (!entry) return null;
    return {
      key,
      size: entry.bytes.byteLength,
      etag: entry.etag,
      httpEtag: `"${entry.etag}"`,
      httpMetadata: { contentType: entry.contentType },
    };
  }

  async get(key: string): Promise<WorkerR2ObjectBody | null> {
    this.getSpy(key);
    const entry = this.store.get(key);
    if (!entry) return null;
    const copy = new Uint8Array(entry.bytes);
    return {
      key,
      size: copy.byteLength,
      etag: entry.etag,
      httpEtag: `"${entry.etag}"`,
      httpMetadata: { contentType: entry.contentType },
      body: new ReadableStream<Uint8Array>({
        start(controller) {
          controller.enqueue(copy);
          controller.close();
        },
      }),
      async arrayBuffer() {
        return copy.buffer;
      },
    };
  }

  async delete(keys: string | string[]): Promise<void> {
    const list = Array.isArray(keys) ? keys : [keys];
    this.deleteSpy(list);
    for (const k of list) {
      this.store.delete(k);
    }
  }

  async list(options?: {
    prefix?: string;
    cursor?: string;
    limit?: number;
  }) {
    this.listSpy(options);
    const prefix = options?.prefix ?? '';
    const limit = Math.min(options?.limit ?? 1000, this.maxPageSize);
    const allMatching = Array.from(this.store.entries())
      .filter(([k]) => k.startsWith(prefix))
      .sort(([a], [b]) => a.localeCompare(b));

    const filteredAfterCursor = options?.cursor
      ? allMatching.filter(([k]) => k > options.cursor!)
      : allMatching;
    const slice = filteredAfterCursor.slice(0, limit);
    const truncated = filteredAfterCursor.length > limit;
    const lastKey = slice[slice.length - 1]?.[0];

    return {
      objects: slice.map(([key, entry]) => ({
        key,
        size: entry.bytes.byteLength,
        etag: entry.etag,
        httpEtag: `"${entry.etag}"`,
        httpMetadata: { contentType: entry.contentType },
      })),
      truncated,
      cursor: truncated ? lastKey : undefined,
    };
  }
}

class InMemoryEdgeCache implements WorkerCacheLike {
  private readonly map = new Map<string, Response>();
  public readonly matchSpy = vi.fn();
  public readonly putSpy = vi.fn();
  public readonly deleteSpy = vi.fn();

  private keyOf(req: Request | string): string {
    return typeof req === 'string' ? req : req.url;
  }

  async match(req: Request | string): Promise<Response | undefined> {
    const k = this.keyOf(req);
    this.matchSpy(k);
    const found = this.map.get(k);
    return found ? found.clone() : undefined;
  }

  async put(req: Request | string, response: Response): Promise<void> {
    const k = this.keyOf(req);
    this.putSpy(k);
    this.map.set(k, response.clone());
  }

  async delete(req: Request | string): Promise<boolean> {
    const k = this.keyOf(req);
    this.deleteSpy(k);
    return this.map.delete(k);
  }
}

function createTestContext(): {
  ctx: WorkerExecutionContext;
  flushWaitUntil: () => Promise<void>;
} {
  const pending: Promise<unknown>[] = [];
  return {
    ctx: {
      waitUntil(promise: Promise<unknown>) {
        pending.push(promise);
      },
    },
    async flushWaitUntil() {
      await Promise.all(pending);
    },
  };
}

function createBaseEnv(bucket: InMemoryR2Bucket, overrides?: Partial<WorkerEnv>): WorkerEnv {
  return {
    ASSETS: {
      fetch: vi.fn(async () => new Response('<html>SPA</html>', { status: 200 })),
    },
    PHOTOS_BUCKET: bucket,
    SUPABASE_URL,
    SUPABASE_ANON_KEY: 'test-supabase-anon-key',
    SUPABASE_JWT_SECRET: TEST_JWT_SECRET,
    R2_ACCOUNT_ID: 'cf-account-123456',
    R2_BUCKET_NAME: 'red-social-fotografias',
    R2_ACCESS_KEY_ID: 'r2-access-key-test',
    R2_SECRET_ACCESS_KEY: TEST_R2_SECRET,
    ALLOWED_ORIGINS: 'https://app.straikfail.com',
    ...overrides,
  };
}

describe('Cloudflare Worker — Etapa 2: API segura y escalable de fotografías R2', () => {
  let bucket: InMemoryR2Bucket;
  let edgeCache: InMemoryEdgeCache;

  beforeEach(() => {
    bucket = new InMemoryR2Bucket();
    edgeCache = new InMemoryEdgeCache();
    clearJwksCacheForTests();
    resetInMemoryRateLimits();
  });

  it('expone /api/health y /api/photos/health sin filtrar secretos y delega rutas no-API a ASSETS', async () => {
    const env = createBaseEnv(bucket);
    const { ctx } = createTestContext();

    const healthRes = await handleWorkerRequest(
      new Request('https://straikfail.workers.dev/api/photos/health'),
      env,
      ctx,
      { edgeCache, now: () => FIXED_NOW }
    );
    expect(healthRes.status).toBe(200);
    const rawText = await healthRes.text();
    expect(rawText).not.toContain(TEST_R2_SECRET);
    expect(rawText).not.toContain(TEST_JWT_SECRET);

    const parsed = JSON.parse(rawText);
    expect(parsed.ok).toBe(true);
    expect(parsed.bucketPrivacy).toBe('private');
    expect(parsed.capabilities).toMatchObject({
      r2Binding: true,
      presignReady: true,
      supabaseAuthReady: true,
      privateUnlockAuthReady: true,
    });

    const spaRes = await handleWorkerRequest(
      new Request('https://straikfail.workers.dev/perfil'),
      env,
      ctx,
      { edgeCache }
    );
    expect(spaRes.status).toBe(200);
    expect(await spaRes.text()).toContain('SPA');
  });

  it('aplica CORS estricto sin comodín y rechaza orígenes no autorizados', async () => {
    const env = createBaseEnv(bucket);
    const { ctx } = createTestContext();

    const blockedRes = await handleWorkerRequest(
      new Request('https://straikfail.workers.dev/api/health', {
        headers: { Origin: 'https://evil-site.example' },
      }),
      env,
      ctx,
      { edgeCache }
    );
    expect(blockedRes.status).toBe(403);
    expect(blockedRes.headers.get('Access-Control-Allow-Origin')).toBeNull();

    const allowedRes = await handleWorkerRequest(
      new Request('https://straikfail.workers.dev/api/health', {
        headers: { Origin: 'https://app.straikfail.com' },
      }),
      env,
      ctx,
      { edgeCache }
    );
    expect(allowedRes.status).toBe(200);
    expect(allowedRes.headers.get('Access-Control-Allow-Origin')).toBe(
      'https://app.straikfail.com'
    );

    // El dominio definitivo de producción (straikfail.com y www.straikfail.com) debe estar permitido por defecto
    const defaultDomainEnv = createBaseEnv(bucket, { ALLOWED_ORIGINS: '' });
    for (const prodOrigin of [
      'https://straikfail.com',
      'https://www.straikfail.com',
    ]) {
      const prodRes = await handleWorkerRequest(
        new Request('https://straikfail.workers.dev/api/health', {
          headers: { Origin: prodOrigin },
        }),
        defaultDomainEnv,
        ctx,
        { edgeCache }
      );
      expect(prodRes.status).toBe(200);
      expect(prodRes.headers.get('Access-Control-Allow-Origin')).toBe(
        prodOrigin
      );
    }
  });

  it('verifica JWT asimétrico ES256 localmente con caché JWKS (1 sola consulta externa) y rechaza tokens inválidos', async () => {
    const { token, publicJwk } = await createEs256KeyPairAndJwt({
      sub: USER_A,
      role: 'authenticated',
      aud: 'authenticated',
      iss: `${SUPABASE_URL}/auth/v1`,
      exp: FIXED_NOW_SEC + 3600,
    });

    const mockFetch = vi.fn(async (input: RequestInfo | URL) => {
      const target = String(input);
      if (target === `${SUPABASE_URL}/auth/v1/.well-known/jwks.json`) {
        return new Response(JSON.stringify({ keys: [publicJwk] }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        });
      }
      return new Response('unexpected', { status: 500 });
    });

    const env = createBaseEnv(bucket, { SUPABASE_JWT_SECRET: '' });
    const { ctx } = createTestContext();

    // Dos peticiones consecutivas: JWKS debe consultarse solo 1 vez
    for (let i = 0; i < 2; i++) {
      const res = await handleWorkerRequest(
        new Request('https://straikfail.workers.dev/api/photos/presign', {
          method: 'POST',
          headers: {
            Authorization: `Bearer ${token}`,
            'Content-Type': 'application/json',
          },
          body: JSON.stringify({
            slot: 'gallery',
            contentType: 'image/webp',
            sizeBytes: 250_000,
          }),
        }),
        env,
        ctx,
        { fetchImpl: mockFetch, edgeCache, now: () => FIXED_NOW }
      );
      expect(res.status).toBe(200);
    }

    expect(mockFetch).toHaveBeenCalledTimes(1);

    // Token con alg=none debe rechazarse siempre
    const algNoneToken = `${encodeJsonBase64Url({ alg: 'none', typ: 'JWT' })}.${encodeJsonBase64Url({
      sub: USER_A,
      role: 'authenticated',
      exp: FIXED_NOW_SEC + 3600,
    })}.abc`;

    const rejectedNone = await handleWorkerRequest(
      new Request('https://straikfail.workers.dev/api/photos/presign', {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${algNoneToken}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          slot: 'gallery',
          contentType: 'image/webp',
          sizeBytes: 1000,
        }),
      }),
      env,
      ctx,
      { fetchImpl: mockFetch, edgeCache, now: () => FIXED_NOW }
    );
    expect(rejectedNone.status).toBe(401);

    // Token expirado debe rechazarse
    const expiredJwt = await signHs256Jwt({
      sub: USER_A,
      role: 'authenticated',
      iss: `${SUPABASE_URL}/auth/v1`,
      exp: FIXED_NOW_SEC - 120,
    });
    const rejectedExpired = await handleWorkerRequest(
      new Request('https://straikfail.workers.dev/api/photos/presign', {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${expiredJwt}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          slot: 'gallery',
          contentType: 'image/webp',
          sizeBytes: 1000,
        }),
      }),
      createBaseEnv(bucket),
      ctx,
      { edgeCache, now: () => FIXED_NOW }
    );
    expect(rejectedExpired.status).toBe(401);
  });

  it('genera URL firmada temporal AWS SigV4 válida para R2, firma content-type y rechaza MIME/tamaño/abuso', async () => {
    const token = await signHs256Jwt({
      sub: USER_A,
      role: 'authenticated',
      iss: `${SUPABASE_URL}/auth/v1`,
      exp: FIXED_NOW_SEC + 3600,
    });
    const env = createBaseEnv(bucket);
    const { ctx } = createTestContext();

    // Presign válido
    const res = await handleWorkerRequest(
      new Request('https://straikfail.workers.dev/api/photos/presign', {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${token}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          slot: 'gallery',
          contentType: 'image/webp',
          sizeBytes: 320_000,
        }),
      }),
      env,
      ctx,
      { edgeCache, now: () => FIXED_NOW }
    );

    expect(res.status).toBe(200);
    const data = await res.json();
    expect(data.method).toBe('PUT');
    expect(data.expiresIn).toBe(120);
    expect(data.requiredHeaders).toEqual({ 'Content-Type': 'image/webp' });
    expect(parseManagedPhotoKey(data.key)?.userId).toBe(USER_A);
    expect(data.canonicalUrl).toBe(
      `https://straikfail.workers.dev/api/photos/gallery/${data.key}`
    );

    const signedUrl = new URL(data.uploadUrl);
    expect(signedUrl.hostname).toBe('cf-account-123456.r2.cloudflarestorage.com');
    expect(signedUrl.pathname).toBe(`/red-social-fotografias/${data.key}`);
    expect(signedUrl.searchParams.get('X-Amz-Algorithm')).toBe(
      'AWS4-HMAC-SHA256'
    );
    expect(signedUrl.searchParams.get('X-Amz-SignedHeaders')).toBe(
      'content-type;host'
    );
    expect(signedUrl.searchParams.get('X-Amz-Expires')).toBe('120');
    expect(signedUrl.searchParams.get('X-Amz-Signature')).toMatch(
      /^[0-9a-f]{64}$/
    );

    // Determinismo de la firma SigV4 ante misma clave y fecha
    const repeat = await createPresignedR2PutUrl({
      credentials: {
        accountId: 'cf-account-123456',
        bucketName: 'red-social-fotografias',
        accessKeyId: 'r2-access-key-test',
        secretAccessKey: TEST_R2_SECRET,
      },
      key: data.key,
      contentType: 'image/webp',
      expiresInSeconds: 120,
      now: FIXED_NOW,
    });
    expect(repeat.url).toBe(data.uploadUrl);

    // Rechazo de SVG (XSS)
    const svgRes = await handleWorkerRequest(
      new Request('https://straikfail.workers.dev/api/photos/presign', {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${token}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          slot: 'gallery',
          contentType: 'image/svg+xml',
          sizeBytes: 5000,
        }),
      }),
      env,
      ctx,
      { edgeCache, now: () => FIXED_NOW }
    );
    expect(svgRes.status).toBe(415);

    // Rechazo de tamaño > 15 MB
    const oversizedRes = await handleWorkerRequest(
      new Request('https://straikfail.workers.dev/api/photos/presign', {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${token}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          slot: 'gallery',
          contentType: 'image/jpeg',
          sizeBytes: 20 * 1024 * 1024,
        }),
      }),
      env,
      ctx,
      { edgeCache, now: () => FIXED_NOW }
    );
    expect(oversizedRes.status).toBe(413);

    // Rate limiting nativo devuelve 429 con Retry-After
    const throttledEnv = createBaseEnv(bucket, {
      PHOTO_UPLOAD_RATE_LIMITER: {
        limit: vi.fn(async () => ({ success: false })),
      },
    });
    const throttledRes = await handleWorkerRequest(
      new Request('https://straikfail.workers.dev/api/photos/presign', {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${token}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          slot: 'gallery',
          contentType: 'image/webp',
          sizeBytes: 50_000,
        }),
      }),
      throttledEnv,
      ctx,
      { edgeCache, now: () => FIXED_NOW }
    );
    expect(throttledRes.status).toBe(429);
    expect(Number(throttledRes.headers.get('Retry-After'))).toBeGreaterThan(0);
  });

  it('confirma objetos válidos en R2, bloquea claves ajenas y purga objetos maliciosos en confirm', async () => {
    const tokenA = await signHs256Jwt({
      sub: USER_A,
      role: 'authenticated',
      iss: `${SUPABASE_URL}/auth/v1`,
      exp: FIXED_NOW_SEC + 3600,
    });
    const env = createBaseEnv(bucket);
    const { ctx } = createTestContext();

    const validKey = generateManagedPhotoKey({
      userId: USER_A,
      slot: 'gallery',
      contentType: 'image/webp',
      nowMs: FIXED_NOW.getTime(),
    });
    bucket.putTestObject(validKey, new Uint8Array([1, 2, 3, 4]), 'image/webp');

    const okRes = await handleWorkerRequest(
      new Request('https://straikfail.workers.dev/api/photos/confirm', {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${tokenA}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ key: validKey }),
      }),
      env,
      ctx,
      { edgeCache, now: () => FIXED_NOW }
    );
    expect(okRes.status).toBe(200);
    const okJson = await okRes.json();
    expect(okJson.confirmed).toBe(true);
    expect(okJson.size).toBe(4);

    // Usuario A intenta confirmar clave de Usuario B -> 403
    const otherKey = generateManagedPhotoKey({
      userId: USER_B,
      slot: 'gallery',
      contentType: 'image/webp',
      nowMs: FIXED_NOW.getTime(),
    });
    bucket.putTestObject(otherKey, new Uint8Array([1, 2, 3]), 'image/webp');
    const forbiddenRes = await handleWorkerRequest(
      new Request('https://straikfail.workers.dev/api/photos/confirm', {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${tokenA}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ key: otherKey }),
      }),
      env,
      ctx,
      { edgeCache, now: () => FIXED_NOW }
    );
    expect(forbiddenRes.status).toBe(403);

    // Archivo subido con Content-Type HTML -> Worker lo elimina de R2 y devuelve 415
    const rogueKey = generateManagedPhotoKey({
      userId: USER_A,
      slot: 'gallery',
      contentType: 'image/png',
      nowMs: FIXED_NOW.getTime(),
    });
    bucket.putTestObject(
      rogueKey,
      textEncoder.encode('<script>alert(1)</script>'),
      'text/html'
    );
    const rogueRes = await handleWorkerRequest(
      new Request('https://straikfail.workers.dev/api/photos/confirm', {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${tokenA}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ key: rogueKey }),
      }),
      env,
      ctx,
      { edgeCache, now: () => FIXED_NOW }
    );
    expect(rogueRes.status).toBe(415);
    expect(bucket.store.has(rogueKey)).toBe(false);
  });

  it('sirve fotos de galería con caché Edge y bloquea cualquier acceso a fotos privadas por /gallery/', async () => {
    const env = createBaseEnv(bucket);
    const { ctx, flushWaitUntil } = createTestContext();

    const galleryKey = generateManagedPhotoKey({
      userId: USER_A,
      slot: 'gallery',
      contentType: 'image/webp',
      nowMs: FIXED_NOW.getTime(),
    });
    bucket.putTestObject(
      galleryKey,
      new Uint8Array([82, 73, 70, 70]),
      'image/webp'
    );

    // Primera petición: MISS -> lee de R2 y escribe en Edge Cache
    const first = await handleWorkerRequest(
      new Request(
        `https://straikfail.workers.dev/api/photos/gallery/${galleryKey}`
      ),
      env,
      ctx,
      { edgeCache }
    );
    expect(first.status).toBe(200);
    expect(first.headers.get('Content-Type')).toBe('image/webp');
    expect(first.headers.get('Cache-Control')).toContain('immutable');
    expect(first.headers.get('X-Content-Type-Options')).toBe('nosniff');
    await flushWaitUntil();
    expect(bucket.getSpy).toHaveBeenCalledTimes(1);
    expect(edgeCache.putSpy).toHaveBeenCalledTimes(1);

    // Segunda petición: HIT de Edge Cache -> NO vuelve a leer de R2
    const second = await handleWorkerRequest(
      new Request(
        `https://straikfail.workers.dev/api/photos/gallery/${galleryKey}`
      ),
      env,
      ctx,
      { edgeCache }
    );
    expect(second.status).toBe(200);
    expect(bucket.getSpy).toHaveBeenCalledTimes(1);

    // Intentar servir una foto privada (`favorite`) desde /gallery/ -> 403 SIEMPRE
    const privateKey = generateManagedPhotoKey({
      userId: USER_A,
      slot: 'favorite',
      contentType: 'image/webp',
      nowMs: FIXED_NOW.getTime(),
    });
    bucket.putTestObject(privateKey, new Uint8Array([9, 9, 9]), 'image/webp');

    const blockedPrivateViaGallery = await handleWorkerRequest(
      new Request(
        `https://straikfail.workers.dev/api/photos/gallery/${privateKey}`
      ),
      env,
      ctx,
      { edgeCache }
    );
    expect(blockedPrivateViaGallery.status).toBe(403);
  });

  it('protege fotografías privadas (favorite/proud) con autorización real en servidor para dueño y pareja desbloqueada', async () => {
    const tokenOwner = await signHs256Jwt({
      sub: USER_A,
      role: 'authenticated',
      iss: `${SUPABASE_URL}/auth/v1`,
      exp: FIXED_NOW_SEC + 3600,
    });
    const tokenPartner = await signHs256Jwt({
      sub: USER_B,
      role: 'authenticated',
      iss: `${SUPABASE_URL}/auth/v1`,
      exp: FIXED_NOW_SEC + 3600,
    });
    const env = createBaseEnv(bucket);
    const { ctx } = createTestContext();

    const favKey = generateManagedPhotoKey({
      userId: USER_A,
      slot: 'favorite',
      contentType: 'image/webp',
      nowMs: FIXED_NOW.getTime(),
    });
    const otherPrivateKey = generateManagedPhotoKey({
      userId: USER_A,
      slot: 'proud',
      contentType: 'image/webp',
      nowMs: FIXED_NOW.getTime() + 1,
    });
    bucket.putTestObject(favKey, new Uint8Array([7, 7, 7]), 'image/webp');
    bucket.putTestObject(otherPrivateKey, new Uint8Array([8, 8, 8]), 'image/webp');

    // 1. Acceso anónimo directo -> 401
    const anonRes = await handleWorkerRequest(
      new Request(
        `https://straikfail.workers.dev/api/photos/private/${favKey}`
      ),
      env,
      ctx,
      { edgeCache, now: () => FIXED_NOW }
    );
    expect(anonRes.status).toBe(401);

    // 2. El dueño obtiene URL firmada GET sin consultar RPC
    const rpcSpy = vi.fn();
    const ownerRes = await handleWorkerRequest(
      new Request('https://straikfail.workers.dev/api/photos/private-url', {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${tokenOwner}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ key: favKey }),
      }),
      env,
      ctx,
      { fetchImpl: rpcSpy, edgeCache, now: () => FIXED_NOW }
    );
    expect(ownerRes.status).toBe(200);
    expect(rpcSpy).not.toHaveBeenCalled();
    const ownerData = await ownerRes.json();
    expect(ownerData.authorization).toBe('owner');
    expect(ownerData.expiresIn).toBe(300);
    expect(ownerData.url).toContain('X-Amz-Signature=');

    // 3. Pareja sin etapa 1 desbloqueada (favorite_photo_url = null) -> 403
    const lockedFetch = vi.fn(async () => {
      return new Response(
        JSON.stringify([
          {
            partner_id: USER_A,
            favorite_photo_url: null,
            proud_photo_url: null,
          },
        ]),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      );
    });
    const lockedRes = await handleWorkerRequest(
      new Request('https://straikfail.workers.dev/api/photos/private-url', {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${tokenPartner}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ key: favKey, matchId: MATCH_1 }),
      }),
      env,
      ctx,
      { fetchImpl: lockedFetch, edgeCache, now: () => FIXED_NOW }
    );
    expect(lockedRes.status).toBe(403);

    // 4. Pareja con etapa 1 desbloqueada -> 200 para favorite, pero 403 para proud (etapa 2 aún cerrada)
    const unlockedStage1Fetch = vi.fn(async () => {
      return new Response(
        JSON.stringify([
          {
            partner_id: USER_A,
            favorite_photo_url: `https://straikfail.workers.dev/api/photos/private/${favKey}`,
            proud_photo_url: null,
          },
        ]),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      );
    });

    const unlockedRes = await handleWorkerRequest(
      new Request('https://straikfail.workers.dev/api/photos/private-url', {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${tokenPartner}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ key: favKey, matchId: MATCH_1 }),
      }),
      env,
      ctx,
      { fetchImpl: unlockedStage1Fetch, edgeCache, now: () => FIXED_NOW }
    );
    expect(unlockedRes.status).toBe(200);
    const unlockedData = await unlockedRes.json();
    expect(unlockedData.authorization).toBe('unlocked-straik');
    expect(unlockedRes.headers.get('Cache-Control')).toBe('private, no-store');

    const stillLockedStage2 = await handleWorkerRequest(
      new Request('https://straikfail.workers.dev/api/photos/private-url', {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${tokenPartner}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ key: otherPrivateKey, matchId: MATCH_1 }),
      }),
      env,
      ctx,
      { fetchImpl: unlockedStage1Fetch, edgeCache, now: () => FIXED_NOW }
    );
    expect(stillLockedStage2.status).toBe(403);
  });

  it('impide borrar fotos ajenas y limpia paginadamente solo las fotos propias al eliminar cuenta', async () => {
    const tokenA = await signHs256Jwt({
      sub: USER_A,
      role: 'authenticated',
      iss: `${SUPABASE_URL}/auth/v1`,
      exp: FIXED_NOW_SEC + 3600,
    });
    const env = createBaseEnv(bucket);
    const { ctx, flushWaitUntil } = createTestContext();

    const keyA1 = generateManagedPhotoKey({
      userId: USER_A,
      slot: 'gallery',
      contentType: 'image/webp',
      nowMs: FIXED_NOW.getTime(),
    });
    const keyA2 = generateManagedPhotoKey({
      userId: USER_A,
      slot: 'favorite',
      contentType: 'image/webp',
      nowMs: FIXED_NOW.getTime() + 1,
    });
    const keyA3 = generateManagedPhotoKey({
      userId: USER_A,
      slot: 'proud',
      contentType: 'image/webp',
      nowMs: FIXED_NOW.getTime() + 2,
    });
    const keyB1 = generateManagedPhotoKey({
      userId: USER_B,
      slot: 'gallery',
      contentType: 'image/webp',
      nowMs: FIXED_NOW.getTime() + 3,
    });

    bucket.putTestObject(keyA1, new Uint8Array([1]), 'image/webp');
    bucket.putTestObject(keyA2, new Uint8Array([2]), 'image/webp');
    bucket.putTestObject(keyA3, new Uint8Array([3]), 'image/webp');
    bucket.putTestObject(keyB1, new Uint8Array([4]), 'image/webp');

    // Lote mezclado con clave ajena -> 403 y NO borra nada
    const crossUserDelete = await handleWorkerRequest(
      new Request('https://straikfail.workers.dev/api/photos/object', {
        method: 'DELETE',
        headers: {
          Authorization: `Bearer ${tokenA}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ keys: [keyA1, keyB1] }),
      }),
      env,
      ctx,
      { edgeCache, now: () => FIXED_NOW }
    );
    expect(crossUserDelete.status).toBe(403);
    expect(bucket.store.has(keyA1)).toBe(true);
    expect(bucket.store.has(keyB1)).toBe(true);

    // Borrado legítimo de objeto propio (aceptando URL canónica) + purga de Edge Cache
    const ownDelete = await handleWorkerRequest(
      new Request('https://straikfail.workers.dev/api/photos/object', {
        method: 'DELETE',
        headers: {
          Authorization: `Bearer ${tokenA}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          key: `https://straikfail.workers.dev/api/photos/gallery/${keyA1}`,
        }),
      }),
      env,
      ctx,
      { edgeCache, now: () => FIXED_NOW }
    );
    expect(ownDelete.status).toBe(200);
    await flushWaitUntil();
    expect(bucket.store.has(keyA1)).toBe(false);
    expect(edgeCache.deleteSpy).toHaveBeenCalledTimes(1);

    // Borrado completo de cuenta paginado (1 objeto por página para forzar paginación real)
    bucket.maxPageSize = 1;
    const accountDelete = await handleWorkerRequest(
      new Request('https://straikfail.workers.dev/api/photos/account', {
        method: 'DELETE',
        headers: {
          Authorization: `Bearer ${tokenA}`,
        },
      }),
      env,
      ctx,
      { edgeCache, now: () => FIXED_NOW }
    );
    expect(accountDelete.status).toBe(200);
    const accJson = await accountDelete.json();
    expect(accJson).toEqual({ deletedCount: 2, truncated: false });
    expect(bucket.store.has(keyA2)).toBe(false);
    expect(bucket.store.has(keyA3)).toBe(false);
    // El objeto del Usuario B sigue completamente intacto
    expect(bucket.store.has(keyB1)).toBe(true);
  });

  it('Etapa 5: valida wrangler.jsonc, política CORS de R2 (straikfail.com), plantillas de entorno y suite k6', () => {
    const rootDir = process.cwd();

    // 1. wrangler.jsonc: conserva Worker `straikfail` y binding R2 `PHOTOS_BUCKET` -> `red-social-fotografias`
    const wranglerRaw = fs.readFileSync(
      path.join(rootDir, 'wrangler.jsonc'),
      'utf8'
    );
    expect(wranglerRaw).toMatch(/"name"\s*:\s*"straikfail"/);
    expect(wranglerRaw).toMatch(/"main"\s*:\s*"worker\/index\.ts"/);
    expect(wranglerRaw).toMatch(/"keep_vars"\s*:\s*true/);
    expect(wranglerRaw).toMatch(/"binding"\s*:\s*"PHOTOS_BUCKET"/);
    expect(wranglerRaw).toMatch(/"bucket_name"\s*:\s*"red-social-fotografias"/);
    expect(wranglerRaw).toMatch(/"run_worker_first"\s*:\s*\[\s*"\/api\/\*"\s*\]/);
    expect(wranglerRaw).toMatch(/"enabled"\s*:\s*true/);

    // 2. cloudflare/r2-cors.json: sin comodín *, restringido a straikfail.com y www.straikfail.com
    const r2CorsRaw = fs.readFileSync(
      path.join(rootDir, 'cloudflare/r2-cors.json'),
      'utf8'
    );
    const r2Cors = JSON.parse(r2CorsRaw) as Array<{
      AllowedOrigins: string[];
      AllowedMethods: string[];
      AllowedHeaders: string[];
    }>;
    expect(Array.isArray(r2Cors)).toBe(true);
    expect(r2Cors[0].AllowedOrigins).toEqual([
      'https://straikfail.com',
      'https://www.straikfail.com',
    ]);
    expect(r2Cors[0].AllowedOrigins).not.toContain('*');
    expect(r2Cors[0].AllowedMethods).toEqual(
      expect.arrayContaining(['PUT', 'GET', 'HEAD'])
    );
    expect(r2Cors[0].AllowedHeaders).toContain('Content-Type');

    // 3. Plantillas de entorno sin secretos reales ni servicios de correo/Resend
    const envExample = fs.readFileSync(path.join(rootDir, '.env.example'), 'utf8');
    const devVarsExample = fs.readFileSync(
      path.join(rootDir, '.dev.vars.example'),
      'utf8'
    );
    expect(envExample).not.toMatch(/RESEND|SMTP|SECRET_ACCESS_KEY|JWT_SECRET/i);
    expect(devVarsExample).not.toMatch(/RESEND|SMTP/i);
    expect(devVarsExample).toContain('https://straikfail.com');
    expect(devVarsExample).toContain('red-social-fotografias');

    // 4. Suite k6 completa en /loadtests/
    const expectedLoadTests = [
      'loadtests/lib/config.js',
      'loadtests/01-auth-and-profile.k6.js',
      'loadtests/02-discovery-swipes-matches.k6.js',
      'loadtests/03-realtime-ws.k6.js',
      'loadtests/04-worker-and-r2-photos.k6.js',
      'loadtests/05-full-mixed-workload.k6.js',
      'loadtests/README.md',
    ];
    for (const relPath of expectedLoadTests) {
      const fullPath = path.join(rootDir, relPath);
      expect(fs.existsSync(fullPath)).toBe(true);
      const content = fs.readFileSync(fullPath, 'utf8');
      expect(content.length).toBeGreaterThan(200);
      expect(content).not.toMatch(/sb_secret_|service_role_key/i);
    }
  });
});
