import {
  extractManagedPhotoKeyFromReference,
  isValidUuid,
  type PhotoSlot,
} from './photoKeys';
import type { WorkerEnv } from './types';

export interface AuthenticatedSupabaseUser {
  id: string;
  email?: string;
  role: string;
  token: string;
  verificationMode: 'jwks' | 'hs256-local' | 'auth-api';
}

export type AuthVerificationResult =
  | { ok: true; user: AuthenticatedSupabaseUser }
  | { ok: false; status: 401 | 503; error: string };

interface JwtHeader {
  alg?: string;
  kid?: string;
  typ?: string;
}

interface JwtPayload {
  sub?: string;
  email?: string;
  role?: string;
  aud?: string | string[];
  iss?: string;
  exp?: number;
  nbf?: number;
}

interface JwkWithMeta extends JsonWebKey {
  kid?: string;
  alg?: string;
  use?: string;
}

interface JwksCacheEntry {
  url: string;
  fetchedAtMs: number;
  keys: JwkWithMeta[];
}

const MAX_BEARER_TOKEN_LENGTH = 8192;
const CLOCK_SKEW_SECONDS = 30;
const JWKS_CACHE_TTL_MS = 10 * 60 * 1000; // 10 minutos por isolate

const textEncoder = new TextEncoder();
const textDecoder = new TextDecoder();

let jwksCache: JwksCacheEntry | null = null;

export function clearJwksCacheForTests(): void {
  jwksCache = null;
}

function normalizeSupabaseUrl(rawUrl: string | undefined): string | null {
  const cleaned = (rawUrl ?? '').trim().replace(/\/+$/, '');
  if (!cleaned) return null;
  try {
    const parsed = new URL(cleaned);
    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
      return null;
    }
    return parsed.origin + parsed.pathname.replace(/\/+$/, '');
  } catch {
    return null;
  }
}

export function extractBearerToken(request: Request): string | null {
  const header = request.headers.get('Authorization');
  if (!header) return null;
  const match = /^Bearer\s+([^\s]+)$/i.exec(header.trim());
  if (!match) return null;
  const token = match[1];
  if (!token || token.length > MAX_BEARER_TOKEN_LENGTH) return null;
  return token;
}

function base64UrlToUint8Array(base64Url: string): Uint8Array | null {
  if (!/^[A-Za-z0-9_-]+$/.test(base64Url)) return null;
  const padded = base64Url
    .replace(/-/g, '+')
    .replace(/_/g, '/')
    .padEnd(Math.ceil(base64Url.length / 4) * 4, '=');
  try {
    const binary = atob(padded);
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i++) {
      bytes[i] = binary.charCodeAt(i);
    }
    return bytes;
  } catch {
    return null;
  }
}

function decodeJwtPart<T>(segment: string): T | null {
  const bytes = base64UrlToUint8Array(segment);
  if (!bytes) return null;
  try {
    return JSON.parse(textDecoder.decode(bytes)) as T;
  } catch {
    return null;
  }
}

function validateJwtClaims(
  payload: JwtPayload,
  supabaseUrl: string | null,
  nowSeconds: number
): { ok: true; userId: string; role: string } | { ok: false; error: string } {
  if (!isValidUuid(payload.sub)) {
    return { ok: false, error: 'Token sin identificador de usuario válido' };
  }

  if (typeof payload.exp !== 'number' || !Number.isFinite(payload.exp)) {
    return { ok: false, error: 'Token sin expiración válida' };
  }
  if (payload.exp + CLOCK_SKEW_SECONDS < nowSeconds) {
    return { ok: false, error: 'Sesión expirada. Inicia sesión de nuevo.' };
  }

  if (
    typeof payload.nbf === 'number' &&
    Number.isFinite(payload.nbf) &&
    payload.nbf - CLOCK_SKEW_SECONDS > nowSeconds
  ) {
    return { ok: false, error: 'Token aún no vigente' };
  }

  const role = typeof payload.role === 'string' ? payload.role : '';
  const audMatches = Array.isArray(payload.aud)
    ? payload.aud.includes('authenticated')
    : payload.aud === 'authenticated';
  if (role !== 'authenticated' && !audMatches) {
    return { ok: false, error: 'Token sin rol autenticado válido' };
  }

  if (supabaseUrl && typeof payload.iss === 'string') {
    const expectedIss = `${supabaseUrl}/auth/v1`;
    if (payload.iss.replace(/\/+$/, '') !== expectedIss) {
      return { ok: false, error: 'Emisor de token no autorizado' };
    }
  }

  return {
    ok: true,
    userId: payload.sub.toLowerCase(),
    role: role || 'authenticated',
  };
}

async function fetchJwksKeys(
  supabaseUrl: string,
  forceRefresh: boolean,
  fetchImpl: typeof fetch
): Promise<JwkWithMeta[] | null> {
  const jwksUrl = `${supabaseUrl}/auth/v1/.well-known/jwks.json`;
  const now = Date.now();
  if (
    !forceRefresh &&
    jwksCache &&
    jwksCache.url === jwksUrl &&
    now - jwksCache.fetchedAtMs < JWKS_CACHE_TTL_MS
  ) {
    return jwksCache.keys;
  }

  try {
    const response = await fetchImpl(jwksUrl, {
      method: 'GET',
      headers: { Accept: 'application/json' },
    });
    if (!response.ok) return null;
    const data = (await response.json()) as { keys?: unknown };
    if (!Array.isArray(data?.keys)) return null;
    const keys = data.keys.filter(
      (entry): entry is JwkWithMeta =>
        Boolean(entry) && typeof entry === 'object'
    );
    jwksCache = {
      url: jwksUrl,
      fetchedAtMs: now,
      keys,
    };
    return keys;
  } catch {
    return null;
  }
}

async function verifyAsymmetricJwtWithJwk(params: {
  alg: string;
  jwk: JwkWithMeta;
  signingInput: Uint8Array;
  signature: Uint8Array;
}): Promise<boolean> {
  try {
    if (params.alg === 'ES256' && params.jwk.kty === 'EC') {
      const key = await crypto.subtle.importKey(
        'jwk',
        params.jwk,
        { name: 'ECDSA', namedCurve: 'P-256' },
        false,
        ['verify']
      );
      return await crypto.subtle.verify(
        { name: 'ECDSA', hash: 'SHA-256' },
        key,
        params.signature,
        params.signingInput
      );
    }

    if (params.alg === 'RS256' && params.jwk.kty === 'RSA') {
      const key = await crypto.subtle.importKey(
        'jwk',
        params.jwk,
        { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' },
        false,
        ['verify']
      );
      return await crypto.subtle.verify(
        { name: 'RSASSA-PKCS1-v1_5' },
        key,
        params.signature,
        params.signingInput
      );
    }

    return false;
  } catch {
    return false;
  }
}

async function verifyHs256Locally(params: {
  secret: string;
  signingInput: Uint8Array;
  signature: Uint8Array;
}): Promise<boolean> {
  try {
    const key = await crypto.subtle.importKey(
      'raw',
      textEncoder.encode(params.secret),
      { name: 'HMAC', hash: 'SHA-256' },
      false,
      ['verify']
    );
    return await crypto.subtle.verify(
      'HMAC',
      key,
      params.signature,
      params.signingInput
    );
  } catch {
    return false;
  }
}

async function verifyViaSupabaseAuthApi(params: {
  supabaseUrl: string;
  supabaseAnonKey: string;
  token: string;
  fetchImpl: typeof fetch;
}): Promise<AuthVerificationResult> {
  try {
    const response = await params.fetchImpl(
      `${params.supabaseUrl}/auth/v1/user`,
      {
        method: 'GET',
        headers: {
          apikey: params.supabaseAnonKey,
          Authorization: `Bearer ${params.token}`,
          Accept: 'application/json',
        },
      }
    );

    if (response.status === 401 || response.status === 403) {
      return { ok: false, status: 401, error: 'Token de sesión inválido o expirado' };
    }

    if (!response.ok) {
      return {
        ok: false,
        status: 503,
        error: 'No se pudo validar la sesión con Supabase Auth',
      };
    }

    const userData = (await response.json()) as {
      id?: unknown;
      email?: unknown;
      role?: unknown;
    };

    if (!isValidUuid(userData?.id)) {
      return { ok: false, status: 401, error: 'Usuario de sesión inválido' };
    }

    return {
      ok: true,
      user: {
        id: userData.id.toLowerCase(),
        email: typeof userData.email === 'string' ? userData.email : undefined,
        role:
          typeof userData.role === 'string' ? userData.role : 'authenticated',
        token: params.token,
        verificationMode: 'auth-api',
      },
    };
  } catch {
    return {
      ok: false,
      status: 503,
      error: 'Error de comunicación al verificar la sesión',
    };
  }
}

/**
 * Verifica el JWT de Supabase priorizando verificación criptográfica local:
 * 1) JWKS asimétrico (ES256 / RS256) con caché en memoria (0 ms a Supabase Auth por petición).
 * 2) HS256 local si `SUPABASE_JWT_SECRET` está configurado en el servidor.
 * 3) Fallback seguro a `GET ${SUPABASE_URL}/auth/v1/user` si el proyecto usa HS256 sin secreto local.
 * Nunca acepta `alg: "none"` ni tokens sin firma verificada.
 */
export async function verifySupabaseRequestAuth(
  request: Request,
  env: WorkerEnv,
  options?: { fetchImpl?: typeof fetch; nowSeconds?: number }
): Promise<AuthVerificationResult> {
  const token = extractBearerToken(request);
  if (!token) {
    return { ok: false, status: 401, error: 'Autenticación requerida' };
  }

  const supabaseUrl = normalizeSupabaseUrl(env.SUPABASE_URL);
  const supabaseAnonKey = (env.SUPABASE_ANON_KEY ?? '').trim();
  const jwtSecret = (env.SUPABASE_JWT_SECRET ?? '').trim();
  const fetchImpl = options?.fetchImpl ?? fetch;
  const nowSeconds = options?.nowSeconds ?? Math.floor(Date.now() / 1000);

  if (!supabaseUrl && !jwtSecret) {
    return {
      ok: false,
      status: 503,
      error: 'Autenticación de servidor no configurada (SUPABASE_URL)',
    };
  }

  const parts = token.split('.');
  if (parts.length !== 3) {
    return { ok: false, status: 401, error: 'Formato de token inválido' };
  }

  const [encodedHeader, encodedPayload, encodedSignature] = parts;
  const header = decodeJwtPart<JwtHeader>(encodedHeader);
  const payload = decodeJwtPart<JwtPayload>(encodedPayload);
  const signature = base64UrlToUint8Array(encodedSignature);

  if (!header || !payload || !signature || !header.alg) {
    return { ok: false, status: 401, error: 'Token malformado' };
  }

  const alg = header.alg.toUpperCase();
  if (alg === 'NONE') {
    return { ok: false, status: 401, error: 'Algoritmo de token no permitido' };
  }

  const claimsCheck = validateJwtClaims(payload, supabaseUrl, nowSeconds);
  if (!claimsCheck.ok) {
    return { ok: false, status: 401, error: claimsCheck.error };
  }

  const signingInput = textEncoder.encode(`${encodedHeader}.${encodedPayload}`);

  // 1) Verificación asimétrica local con JWKS (ES256 / RS256)
  if (alg === 'ES256' || alg === 'RS256') {
    if (!supabaseUrl) {
      return {
        ok: false,
        status: 503,
        error: 'SUPABASE_URL requerido para verificación JWKS',
      };
    }

    let keys = await fetchJwksKeys(supabaseUrl, false, fetchImpl);
    let candidateKeys =
      keys?.filter((k) => !header.kid || !k.kid || k.kid === header.kid) ?? [];

    // Si llega un kid rotado recientemente, refrescar JWKS una vez
    if (header.kid && candidateKeys.length === 0) {
      keys = await fetchJwksKeys(supabaseUrl, true, fetchImpl);
      candidateKeys =
        keys?.filter((k) => !k.kid || k.kid === header.kid) ?? [];
    }

    for (const jwk of candidateKeys) {
      const valid = await verifyAsymmetricJwtWithJwk({
        alg,
        jwk,
        signingInput,
        signature,
      });
      if (valid) {
        return {
          ok: true,
          user: {
            id: claimsCheck.userId,
            email:
              typeof payload.email === 'string' ? payload.email : undefined,
            role: claimsCheck.role,
            token,
            verificationMode: 'jwks',
          },
        };
      }
    }

    // Si no hubo claves JWKS disponibles por caída temporal de red, informar 503 en vez de falso 401
    if (!keys) {
      if (supabaseAnonKey) {
        return verifyViaSupabaseAuthApi({
          supabaseUrl,
          supabaseAnonKey,
          token,
          fetchImpl,
        });
      }
      return {
        ok: false,
        status: 503,
        error: 'No se pudieron obtener las claves públicas de autenticación',
      };
    }

    return { ok: false, status: 401, error: 'Firma de token inválida' };
  }

  // 2) Verificación HS256 (local si existe SUPABASE_JWT_SECRET; si no, fallback seguro a /auth/v1/user)
  if (alg === 'HS256') {
    if (jwtSecret) {
      const valid = await verifyHs256Locally({
        secret: jwtSecret,
        signingInput,
        signature,
      });
      if (!valid) {
        return { ok: false, status: 401, error: 'Firma de token inválida' };
      }
      return {
        ok: true,
        user: {
          id: claimsCheck.userId,
          email: typeof payload.email === 'string' ? payload.email : undefined,
          role: claimsCheck.role,
          token,
          verificationMode: 'hs256-local',
        },
      };
    }

    if (supabaseUrl && supabaseAnonKey) {
      return verifyViaSupabaseAuthApi({
        supabaseUrl,
        supabaseAnonKey,
        token,
        fetchImpl,
      });
    }

    return {
      ok: false,
      status: 503,
      error:
        'Configura SUPABASE_ANON_KEY o SUPABASE_JWT_SECRET en el servidor para tokens HS256',
    };
  }

  return { ok: false, status: 401, error: 'Algoritmo de token no soportado' };
}

export type PrivatePhotoAuthorizationResult =
  | { authorized: true; reason: 'owner' | 'unlocked-straik' }
  | { authorized: false; status: 400 | 403 | 503; error: string };

/**
 * Autorización real en servidor para fotografías privadas (`favorite` y `proud`):
 * - Si el solicitante es el dueño del objeto, acceso concedido sin consultar la BD.
 * - Si el solicitante es otro usuario, valida mediante la RPC autoritativa existente
 *   `public.get_straik_unlocked_profile_rewards(p_match_id)` que ambos pertenecen al Straik,
 *   no hay bloqueo bidireccional, la etapa correspondiente está desbloqueada y la URL
 *   desbloqueada coincide exactamente con la clave R2 solicitada.
 */
export async function verifyPrivatePhotoAccess(params: {
  requester: AuthenticatedSupabaseUser;
  ownerId: string;
  slot: PhotoSlot;
  key: string;
  matchId?: string | null;
  env: WorkerEnv;
  fetchImpl?: typeof fetch;
}): Promise<PrivatePhotoAuthorizationResult> {
  if (params.requester.id === params.ownerId.toLowerCase()) {
    return { authorized: true, reason: 'owner' };
  }

  if (params.slot !== 'favorite' && params.slot !== 'proud') {
    return {
      authorized: false,
      status: 403,
      error: 'Slot privado no autorizado',
    };
  }

  if (!isValidUuid(params.matchId)) {
    return {
      authorized: false,
      status: 403,
      error: 'Se requiere un Straik autorizado para acceder a esta fotografía privada',
    };
  }

  const supabaseUrl = normalizeSupabaseUrl(params.env.SUPABASE_URL);
  const supabaseAnonKey = (params.env.SUPABASE_ANON_KEY ?? '').trim();
  if (!supabaseUrl || !supabaseAnonKey) {
    return {
      authorized: false,
      status: 503,
      error:
        'Configuración de servidor incompleta para verificar permisos del Straik',
    };
  }

  const fetchImpl = params.fetchImpl ?? fetch;

  try {
    const rpcResponse = await fetchImpl(
      `${supabaseUrl}/rest/v1/rpc/get_straik_unlocked_profile_rewards`,
      {
        method: 'POST',
        headers: {
          apikey: supabaseAnonKey,
          Authorization: `Bearer ${params.requester.token}`,
          'Content-Type': 'application/json',
          Accept: 'application/json',
        },
        body: JSON.stringify({ p_match_id: params.matchId.trim() }),
      }
    );

    if (rpcResponse.status === 401 || rpcResponse.status === 403) {
      return {
        authorized: false,
        status: 403,
        error: 'No tienes permiso para ver esta fotografía privada',
      };
    }

    if (!rpcResponse.ok) {
      // Las excepciones RAISE EXCEPTION de la RPC ('No autorizado para este Straik') devuelven 400 en PostgREST
      if (rpcResponse.status === 400) {
        return {
          authorized: false,
          status: 403,
          error: 'No autorizado para este Straik',
        };
      }
      return {
        authorized: false,
        status: 503,
        error: 'No se pudo comprobar el desbloqueo en el servidor',
      };
    }

    const payload = (await rpcResponse.json()) as unknown;
    const rows = Array.isArray(payload) ? payload : payload ? [payload] : [];
    const rewardRow = rows[0] as
      | {
          partner_id?: unknown;
          favorite_photo_url?: unknown;
          proud_photo_url?: unknown;
        }
      | undefined;

    if (!rewardRow || !isValidUuid(rewardRow.partner_id)) {
      return {
        authorized: false,
        status: 403,
        error: 'Esta fotografía aún no está desbloqueada en tu Straik',
      };
    }

    if (rewardRow.partner_id.toLowerCase() !== params.ownerId.toLowerCase()) {
      return {
        authorized: false,
        status: 403,
        error: 'La fotografía no pertenece a la pareja de este Straik',
      };
    }

    const unlockedRef =
      params.slot === 'favorite'
        ? rewardRow.favorite_photo_url
        : rewardRow.proud_photo_url;

    const extracted = extractManagedPhotoKeyFromReference(unlockedRef);
    if (!extracted || extracted.key !== params.key) {
      return {
        authorized: false,
        status: 403,
        error: 'Esta fotografía privada aún no está desbloqueada',
      };
    }

    return { authorized: true, reason: 'unlocked-straik' };
  } catch {
    return {
      authorized: false,
      status: 503,
      error: 'Error de red al comprobar los permisos de la fotografía privada',
    };
  }
}
