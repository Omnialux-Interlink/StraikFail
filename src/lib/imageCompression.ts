export const MAX_UPLOAD_PHOTO_BYTES = 15 * 1024 * 1024; // 15 MB límite duro
export const DEFAULT_MAX_PHOTO_DIMENSION = 1600;
export const DEFAULT_WEBP_QUALITY = 0.82;
export const DEFAULT_JPEG_FALLBACK_QUALITY = 0.84;

const ALLOWED_OUTPUT_MIMES = new Set([
  'image/webp',
  'image/jpeg',
  'image/png',
  'image/gif',
]);

export interface ImageCompressionOptions {
  maxDimension?: number;
  webpQuality?: number;
  jpegQuality?: number;
  maxBytes?: number;
}

export interface CompressedPhotoResult {
  blob: Blob;
  contentType: string;
  sizeBytes: number;
  originalSizeBytes: number;
  width: number;
  height: number;
  wasCompressed: boolean;
  fileName: string;
}

function normalizeMime(rawMime: string | undefined): string {
  const cleaned = (rawMime ?? '').split(';')[0]?.trim().toLowerCase() ?? '';
  return cleaned === 'image/jpg' ? 'image/jpeg' : cleaned;
}

function replaceFileExtension(name: string, nextExt: string): string {
  const safeBase = (name || 'photo')
    .replace(/\.[^/.]+$/, '')
    .replace(/[^a-zA-Z0-9._-]/g, '_')
    .slice(0, 80);
  return `${safeBase || 'photo'}.${nextExt}`;
}

export function computeScaledDimensions(
  width: number,
  height: number,
  maxDimension: number
): { width: number; height: number; scaled: boolean } {
  if (
    !Number.isFinite(width) ||
    !Number.isFinite(height) ||
    width <= 0 ||
    height <= 0
  ) {
    return { width: 0, height: 0, scaled: false };
  }

  const longest = Math.max(width, height);
  if (longest <= maxDimension) {
    return {
      width: Math.round(width),
      height: Math.round(height),
      scaled: false,
    };
  }

  const ratio = maxDimension / longest;
  return {
    width: Math.max(1, Math.round(width * ratio)),
    height: Math.max(1, Math.round(height * ratio)),
    scaled: true,
  };
}

function canvasToBlob(
  canvas: HTMLCanvasElement,
  mimeType: string,
  quality: number
): Promise<Blob | null> {
  return new Promise((resolve) => {
    try {
      canvas.toBlob((blob) => resolve(blob), mimeType, quality);
    } catch {
      resolve(null);
    }
  });
}

async function decodeImageSource(
  file: File
): Promise<{
  source: CanvasImageSource;
  width: number;
  height: number;
  cleanup: () => void;
} | null> {
  if (typeof createImageBitmap === 'function') {
    try {
      const bitmap = await createImageBitmap(file);
      return {
        source: bitmap,
        width: bitmap.width,
        height: bitmap.height,
        cleanup: () => {
          try {
            bitmap.close();
          } catch {
            // Ignorar si ya fue liberado
          }
        },
      };
    } catch {
      // Fallback a HTMLImageElement + ObjectURL
    }
  }

  if (
    typeof document === 'undefined' ||
    typeof URL === 'undefined' ||
    typeof URL.createObjectURL !== 'function'
  ) {
    return null;
  }

  const objectUrl = URL.createObjectURL(file);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.decoding = 'async';
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error('No se pudo decodificar la imagen'));
      el.src = objectUrl;
    });
    return {
      source: img,
      width: img.naturalWidth || img.width,
      height: img.naturalHeight || img.height,
      cleanup: () => URL.revokeObjectURL(objectUrl),
    };
  } catch {
    URL.revokeObjectURL(objectUrl);
    return null;
  }
}

/**
 * Optimiza fotografías en el navegador antes de subirlas a Cloudflare R2:
 * - Rechaza archivos no-imagen y SVG (prevención XSS).
 * - Conserva GIFs animados sin aplanarlos.
 * - Redimensiona a un máximo de 1600 px y codifica en WebP (calidad 0.82),
 *   con fallback automático a JPEG si el navegador no soporta codificación WebP.
 * - Si el resultado comprimido es más grande que un original ya ligero dentro de
 *   dimensiones permitidas, conserva el original más pequeño.
 */
export async function compressImageForUpload(
  file: File,
  options: ImageCompressionOptions = {}
): Promise<CompressedPhotoResult> {
  const originalMime = normalizeMime(file.type);
  const maxDimension = options.maxDimension ?? DEFAULT_MAX_PHOTO_DIMENSION;
  const webpQuality = options.webpQuality ?? DEFAULT_WEBP_QUALITY;
  const jpegQuality = options.jpegQuality ?? DEFAULT_JPEG_FALLBACK_QUALITY;
  const maxBytes = options.maxBytes ?? MAX_UPLOAD_PHOTO_BYTES;

  if (!originalMime.startsWith('image/') || originalMime === 'image/svg+xml') {
    throw new Error(
      'Formato de fotografía no permitido. Selecciona una imagen WebP, JPEG, PNG o GIF.'
    );
  }

  // Preservar GIFs (pueden ser animados) si están dentro del tamaño límite
  if (originalMime === 'image/gif') {
    if (file.size > maxBytes) {
      throw new Error(
        `El GIF "${file.name}" supera el límite máximo permitido de ${Math.floor(maxBytes / (1024 * 1024))} MB.`
      );
    }
    return {
      blob: file,
      contentType: 'image/gif',
      sizeBytes: file.size,
      originalSizeBytes: file.size,
      width: 0,
      height: 0,
      wasCompressed: false,
      fileName: replaceFileExtension(file.name, 'gif'),
    };
  }

  const decoded = await decodeImageSource(file);
  if (!decoded || typeof document === 'undefined') {
    if (!ALLOWED_OUTPUT_MIMES.has(originalMime)) {
      throw new Error(
        'No se pudo convertir esta imagen a WebP. Usa un archivo JPEG, PNG o WebP.'
      );
    }
    if (file.size > maxBytes) {
      throw new Error(
        `La imagen "${file.name}" supera el límite máximo permitido de ${Math.floor(maxBytes / (1024 * 1024))} MB.`
      );
    }
    const ext =
      originalMime === 'image/webp'
        ? 'webp'
        : originalMime === 'image/png'
          ? 'png'
          : 'jpg';
    return {
      blob: file,
      contentType: originalMime,
      sizeBytes: file.size,
      originalSizeBytes: file.size,
      width: 0,
      height: 0,
      wasCompressed: false,
      fileName: replaceFileExtension(file.name, ext),
    };
  }

  try {
    const target = computeScaledDimensions(
      decoded.width,
      decoded.height,
      maxDimension
    );

    const canvas = document.createElement('canvas');
    canvas.width = target.width || decoded.width;
    canvas.height = target.height || decoded.height;
    const ctx = canvas.getContext('2d');

    if (!ctx) {
      if (!ALLOWED_OUTPUT_MIMES.has(originalMime) || file.size > maxBytes) {
        throw new Error(
          'No se pudo procesar la fotografía en el navegador. Intenta con una imagen más ligera.'
        );
      }
      const ext =
        originalMime === 'image/webp'
          ? 'webp'
          : originalMime === 'image/png'
            ? 'png'
            : 'jpg';
      return {
        blob: file,
        contentType: originalMime,
        sizeBytes: file.size,
        originalSizeBytes: file.size,
        width: decoded.width,
        height: decoded.height,
        wasCompressed: false,
        fileName: replaceFileExtension(file.name, ext),
      };
    }

    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(decoded.source, 0, 0, canvas.width, canvas.height);

    // 1) Intentar codificación WebP (objetivo principal)
    let encodedBlob = await canvasToBlob(canvas, 'image/webp', webpQuality);
    let encodedMime = normalizeMime(encodedBlob?.type);

    // Algunos navegadores antiguos ignoran 'image/webp' y devuelven 'image/png'; caer a JPEG en ese caso
    if (!encodedBlob || encodedMime !== 'image/webp') {
      const jpegBlob = await canvasToBlob(canvas, 'image/jpeg', jpegQuality);
      if (jpegBlob && normalizeMime(jpegBlob.type) === 'image/jpeg') {
        encodedBlob = jpegBlob;
        encodedMime = 'image/jpeg';
      }
    }

    // Si no fue escalada y el original ya era un formato permitido más pequeño que la recompresión, usar el original
    if (
      !target.scaled &&
      ALLOWED_OUTPUT_MIMES.has(originalMime) &&
      (!encodedBlob || encodedBlob.size >= file.size)
    ) {
      if (file.size > maxBytes) {
        throw new Error(
          `La imagen "${file.name}" supera el límite máximo permitido de ${Math.floor(maxBytes / (1024 * 1024))} MB.`
        );
      }
      const ext =
        originalMime === 'image/webp'
          ? 'webp'
          : originalMime === 'image/png'
            ? 'png'
            : 'jpg';
      return {
        blob: file,
        contentType: originalMime,
        sizeBytes: file.size,
        originalSizeBytes: file.size,
        width: decoded.width,
        height: decoded.height,
        wasCompressed: false,
        fileName: replaceFileExtension(file.name, ext),
      };
    }

    if (!encodedBlob || !ALLOWED_OUTPUT_MIMES.has(encodedMime)) {
      throw new Error(
        'No se pudo comprimir la fotografía a un formato compatible.'
      );
    }

    if (encodedBlob.size > maxBytes) {
      throw new Error(
        `La fotografía comprimida sigue superando el límite máximo de ${Math.floor(maxBytes / (1024 * 1024))} MB.`
      );
    }

    const ext = encodedMime === 'image/webp' ? 'webp' : 'jpg';
    return {
      blob: encodedBlob,
      contentType: encodedMime,
      sizeBytes: encodedBlob.size,
      originalSizeBytes: file.size,
      width: canvas.width,
      height: canvas.height,
      wasCompressed: true,
      fileName: replaceFileExtension(file.name, ext),
    };
  } finally {
    decoded.cleanup();
  }
}
