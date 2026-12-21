export type PhotoSlot = 'gallery' | 'favorite' | 'proud';

export const DEFAULT_R2_BUCKET_NAME = 'red-social-fotografias';
export const MAX_PHOTO_SIZE_BYTES = 15 * 1024 * 1024; // 15 MB límite duro de seguridad
export const MIN_PHOTO_SIZE_BYTES = 1;
export const MAX_BATCH_DELETE_KEYS = 50;

export const ALLOWED_IMAGE_MIME_TO_EXT: Readonly<Record<string, string>> = {
  'image/webp': 'webp',
  'image/jpeg': 'jpg',
  'image/png': 'png',
  'image/gif': 'gif',
};

export const ALLOWED_EXT_TO_IMAGE_MIME: Readonly<Record<string, string>> = {
  webp: 'image/webp',
  jpg: 'image/jpeg',
  png: 'image/png',
  gif: 'image/gif',
};

const UUID_REGEX =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const MANAGED_PHOTO_KEY_REGEX =
  /^users\/([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})\/(gallery|favorite|proud)\/(\d{13}_[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.(webp|jpg|png|gif))$/;

export interface ParsedManagedPhotoKey {
  key: string;
  userId: string;
  slot: PhotoSlot;
  filename: string;
  extension: 'webp' | 'jpg' | 'png' | 'gif';
  expectedContentType: string;
}

export function isValidUuid(value: unknown): value is string {
  return typeof value === 'string' && UUID_REGEX.test(value.trim());
}

export function isValidPhotoSlot(value: unknown): value is PhotoSlot {
  return value === 'gallery' || value === 'favorite' || value === 'proud';
}

export function isPrivatePhotoSlot(slot: PhotoSlot): boolean {
  return slot === 'favorite' || slot === 'proud';
}

export function normalizeAllowedImageMime(rawMime: unknown): string | null {
  if (typeof rawMime !== 'string') return null;
  const cleaned = rawMime.split(';')[0]?.trim().toLowerCase() ?? '';
  if (cleaned === 'image/jpg') return 'image/jpeg';
  return Object.prototype.hasOwnProperty.call(
    ALLOWED_IMAGE_MIME_TO_EXT,
    cleaned
  )
    ? cleaned
    : null;
}

export function generateManagedPhotoKey(params: {
  userId: string;
  slot: PhotoSlot;
  contentType: string;
  nowMs?: number;
  uuid?: string;
}): string {
  const normalizedUserId = params.userId.trim().toLowerCase();
  if (!isValidUuid(normalizedUserId)) {
    throw new Error('Identificador de usuario inválido para clave R2');
  }
  if (!isValidPhotoSlot(params.slot)) {
    throw new Error('Slot de fotografía inválido');
  }
  const normalizedMime = normalizeAllowedImageMime(params.contentType);
  if (!normalizedMime) {
    throw new Error('Tipo MIME de imagen no permitido');
  }
  const ext = ALLOWED_IMAGE_MIME_TO_EXT[normalizedMime];
  const timestamp = String(params.nowMs ?? Date.now()).padStart(13, '0');
  const randomId = (params.uuid ?? crypto.randomUUID()).toLowerCase();
  return `users/${normalizedUserId}/${params.slot}/${timestamp}_${randomId}.${ext}`;
}

export function parseManagedPhotoKey(
  rawKey: unknown
): ParsedManagedPhotoKey | null {
  if (typeof rawKey !== 'string') return null;
  const trimmed = rawKey.trim();
  if (
    !trimmed ||
    trimmed.length > 256 ||
    trimmed.includes('..') ||
    trimmed.includes('\\') ||
    trimmed.includes('//')
  ) {
    return null;
  }

  const match = MANAGED_PHOTO_KEY_REGEX.exec(trimmed);
  if (!match) return null;

  const [, userId, slot, filename, ext] = match;
  const typedExt = ext as 'webp' | 'jpg' | 'png' | 'gif';
  const expectedContentType = ALLOWED_EXT_TO_IMAGE_MIME[typedExt];
  if (!expectedContentType) return null;

  return {
    key: trimmed,
    userId: userId.toLowerCase(),
    slot: slot as PhotoSlot,
    filename,
    extension: typedExt,
    expectedContentType,
  };
}

export function buildCanonicalPhotoUrl(
  origin: string,
  parsedKey: ParsedManagedPhotoKey
): string {
  const normalizedOrigin = origin.replace(/\/+$/, '');
  const prefix =
    parsedKey.slot === 'gallery'
      ? '/api/photos/gallery/'
      : '/api/photos/private/';
  return `${normalizedOrigin}${prefix}${parsedKey.key}`;
}

/**
 * Extrae y valida una clave R2 gestionada a partir de:
 * - una clave directa (`users/<uuid>/<slot>/...`)
 * - una ruta interna (`/api/photos/gallery/users/...` o `/api/photos/private/users/...`)
 * - una URL completa (`https://.../api/photos/gallery/users/...` o `/private/users/...`)
 */
export function extractManagedPhotoKeyFromReference(
  reference: unknown
): ParsedManagedPhotoKey | null {
  if (typeof reference !== 'string') return null;
  const trimmed = reference.trim();
  if (!trimmed) return null;

  const direct = parseManagedPhotoKey(trimmed);
  if (direct) return direct;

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

  const prefixes = ['/api/photos/gallery/', '/api/photos/private/'];
  for (const prefix of prefixes) {
    if (pathname.startsWith(prefix)) {
      const candidate = decodePathSafely(pathname.slice(prefix.length));
      if (!candidate) return null;
      const parsed = parseManagedPhotoKey(candidate);
      if (!parsed) return null;
      // Garantizar coherencia entre el prefijo y el slot
      if (prefix === '/api/photos/gallery/' && parsed.slot !== 'gallery') {
        return null;
      }
      if (
        prefix === '/api/photos/private/' &&
        !isPrivatePhotoSlot(parsed.slot)
      ) {
        return null;
      }
      return parsed;
    }
  }

  return null;
}

export function decodePathSafely(rawSegment: string): string | null {
  try {
    return decodeURIComponent(rawSegment);
  } catch {
    return null;
  }
}
