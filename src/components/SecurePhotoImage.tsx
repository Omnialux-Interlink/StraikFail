import React, { useEffect, useState } from 'react';
import {
  isManagedPrivateR2PhotoUrl,
  resolvePrivateR2PhotoUrl,
} from '../lib/photoStorageClient';

export interface SecurePhotoImageProps {
  src: string;
  alt: string;
  matchId?: string | null;
  className?: string;
}

/**
 * Renderiza fotografías públicas/de galería directamente y resuelve de forma transparente
 * las fotografías privadas de R2 (`/api/photos/private/...`) mediante una URL temporal
 * firmada autorizada en servidor (`POST /api/photos/private-url`).
 */
export const SecurePhotoImage: React.FC<SecurePhotoImageProps> = ({
  src,
  alt,
  matchId,
  className = 'w-full h-full object-cover',
}) => {
  const needsPrivateResolution = isManagedPrivateR2PhotoUrl(src);
  const [resolvedUrl, setResolvedUrl] = useState<string | null>(() =>
    needsPrivateResolution ? null : src
  );
  const [failed, setFailed] = useState(false);
  const [retryToken, setRetryToken] = useState(0);

  useEffect(() => {
    if (!needsPrivateResolution) {
      setResolvedUrl(src);
      setFailed(false);
      return;
    }

    let isActive = true;
    setFailed(false);
    setResolvedUrl(null);

    void resolvePrivateR2PhotoUrl({
      reference: src,
      matchId,
      forceRefresh: retryToken > 0,
    })
      .then((signedUrl) => {
        if (isActive) {
          setResolvedUrl(signedUrl);
          setFailed(false);
        }
      })
      .catch(() => {
        if (isActive) {
          setResolvedUrl(null);
          setFailed(true);
        }
      });

    return () => {
      isActive = false;
    };
  }, [src, matchId, needsPrivateResolution, retryToken]);

  if (failed) {
    return (
      <div
        role="img"
        aria-label={alt}
        className="w-full h-full flex items-center justify-center bg-[#0F0F13] px-3 text-center text-[11px] text-[#8B8B99]"
      >
        Fotografía privada no disponible
      </div>
    );
  }

  if (!resolvedUrl) {
    return (
      <div
        aria-label={alt}
        className="w-full h-full flex items-center justify-center bg-[#0F0F13] text-[11px] font-mono text-[#8B8B99]"
      >
        Cargando fotografía...
      </div>
    );
  }

  return (
    <img
      src={resolvedUrl}
      alt={alt}
      referrerPolicy="no-referrer"
      className={className}
      onError={() => {
        // Si la URL temporal firmada expiró mientras la pestaña estaba abierta, reintentar una sola vez
        if (needsPrivateResolution && retryToken === 0) {
          setRetryToken(1);
        } else {
          setFailed(true);
        }
      }}
    />
  );
};
