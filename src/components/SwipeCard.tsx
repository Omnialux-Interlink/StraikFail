import React, { useState, useEffect, useCallback, useMemo, useRef } from 'react';
import {
  ChevronLeft,
  ChevronRight,
  Volume2,
  Sparkles,
  MapPin,
} from 'lucide-react';
import {
  DiscoveryFeedItem,
  MediaItem,
  SwipeDirection,
} from '../types/models';
import { isDisciplineWithoutLevel } from '../data/categoriesCatalog';
import { normalizeDisciplineSelections } from '../lib/profileUtils';

interface SwipeCardProps {
  profile: DiscoveryFeedItem;
  isPreview?: boolean;
  onSwipe?: (direction: SwipeDirection) => void;
}

const SWIPE_THRESHOLD_PX = 110;

export const SwipeCard: React.FC<SwipeCardProps> = ({
  profile,
  isPreview = false,
  onSwipe,
}) => {
  const [mediaIndex, setMediaIndex] = useState<number>(0);
  const [imgErrorMap, setImgErrorMap] = useState<Record<string, boolean>>({});
  const [dragX, setDragX] = useState<number>(0);
  const [isDragging, setIsDragging] = useState<boolean>(false);
  const [startX, setStartX] = useState<number | null>(null);
  const activePointerIdRef = useRef<number | null>(null);

  const mediaList: MediaItem[] = Array.isArray(profile.media_urls)
    ? profile.media_urls
    : [];
  const safeMediaIndex =
    mediaList.length > 0 ? Math.min(mediaIndex, mediaList.length - 1) : 0;
  const activeMedia: MediaItem | undefined = mediaList[safeMediaIndex];

  const ownDisciplines = useMemo(
    () => normalizeDisciplineSelections(profile.disciplines_profile, 'profile'),
    [profile.disciplines_profile]
  );

  const seekingDisciplines = useMemo(
    () =>
      isPreview
        ? normalizeDisciplineSelections(profile.seeking_disciplines, 'seeking')
        : [],
    [isPreview, profile.seeking_disciplines]
  );

  const hasStructuredDisciplines = ownDisciplines.length > 0;
  const hasLegacyInstruments =
    Array.isArray(profile.instruments) && profile.instruments.length > 0;
  const hasGenres = Array.isArray(profile.genres) && profile.genres.length > 0;
  const showHeaderLevel = Boolean(profile.level && !hasStructuredDisciplines);

  useEffect(() => {
    setMediaIndex(0);
    setDragX(0);
    setIsDragging(false);
    setStartX(null);
    activePointerIdRef.current = null;
  }, [profile.id]);

  useEffect(() => {
    if (mediaList.length > 0 && mediaIndex >= mediaList.length) {
      setMediaIndex(mediaList.length - 1);
    } else if (mediaList.length === 0 && mediaIndex !== 0) {
      setMediaIndex(0);
    }
  }, [mediaList.length, mediaIndex]);

  const resetGestureState = useCallback(() => {
    activePointerIdRef.current = null;
    setIsDragging(false);
    setStartX(null);
    setDragX(0);
  }, []);

  const handlePointerDown = useCallback(
    (e: React.PointerEvent<HTMLDivElement>) => {
      if (isPreview || !onSwipe) return;
      if ((e.target as HTMLElement).closest('button, video, audio')) return;
      activePointerIdRef.current = e.pointerId;
      setIsDragging(true);
      setStartX(e.clientX);
      setDragX(0);
      if (typeof e.currentTarget.setPointerCapture === 'function') {
        try {
          e.currentTarget.setPointerCapture(e.pointerId);
        } catch {
          // Algunos entornos de pruebas o navegadores rechazan pointerId sintéticos
        }
      }
    },
    [isPreview, onSwipe]
  );

  const handlePointerMove = useCallback(
    (e: React.PointerEvent<HTMLDivElement>) => {
      if (!isDragging || startX === null) return;
      if (
        activePointerIdRef.current !== null &&
        e.pointerId !== activePointerIdRef.current
      ) {
        return;
      }
      setDragX(e.clientX - startX);
    },
    [isDragging, startX]
  );

  const handlePointerUp = useCallback(
    (e: React.PointerEvent<HTMLDivElement>) => {
      if (!isDragging) return;
      if (
        activePointerIdRef.current !== null &&
        e.pointerId !== activePointerIdRef.current
      ) {
        return;
      }
      if (
        typeof e.currentTarget.hasPointerCapture === 'function' &&
        e.currentTarget.hasPointerCapture(e.pointerId) &&
        typeof e.currentTarget.releasePointerCapture === 'function'
      ) {
        try {
          e.currentTarget.releasePointerCapture(e.pointerId);
        } catch {
          // Ignorar si ya fue liberado
        }
      }

      const finalDragX = startX !== null ? e.clientX - startX : dragX;
      activePointerIdRef.current = null;
      setIsDragging(false);
      setStartX(null);

      if (finalDragX > SWIPE_THRESHOLD_PX && onSwipe) {
        onSwipe('like');
      } else if (finalDragX < -SWIPE_THRESHOLD_PX && onSwipe) {
        onSwipe('pass');
      } else {
        setDragX(0);
      }
    },
    [isDragging, startX, dragX, onSwipe]
  );

  const handlePointerCancel = useCallback(
    (e: React.PointerEvent<HTMLDivElement>) => {
      if (!isDragging && activePointerIdRef.current === null) return;
      if (
        activePointerIdRef.current !== null &&
        e.pointerId !== activePointerIdRef.current
      ) {
        return;
      }
      if (
        typeof e.currentTarget.hasPointerCapture === 'function' &&
        e.currentTarget.hasPointerCapture(e.pointerId) &&
        typeof e.currentTarget.releasePointerCapture === 'function'
      ) {
        try {
          e.currentTarget.releasePointerCapture(e.pointerId);
        } catch {
          // Ignorar si ya fue liberado
        }
      }
      resetGestureState();
    },
    [isDragging, resetGestureState]
  );

  const rotationDeg = dragX * 0.04;
  const likeOpacity = Math.min(Math.max(dragX / SWIPE_THRESHOLD_PX, 0), 1);
  const passOpacity = Math.min(Math.max(-dragX / SWIPE_THRESHOLD_PX, 0), 1);
  const mediaLabel =
    activeMedia?.name || activeMedia?.title || 'Archivo multimedia';
  const displayName = profile.full_name || 'Perfil';

  return (
    <div
      onPointerDown={handlePointerDown}
      onPointerMove={handlePointerMove}
      onPointerUp={handlePointerUp}
      onPointerCancel={handlePointerCancel}
      onLostPointerCapture={handlePointerCancel}
      style={{
        transform: `translate3d(${dragX}px, 0, 0) rotate(${rotationDeg}deg)`,
        transition: isDragging
          ? 'none'
          : 'transform 180ms cubic-bezier(0.16, 1, 0.3, 1)',
      }}
      className={`relative flex flex-col w-full h-full bg-[#1A1A24] rounded-[16px] border border-[#2A2A35] overflow-hidden select-none touch-pan-y ${
        !isPreview ? 'cursor-grab active:cursor-grabbing' : ''
      }`}
    >
      {/* Indicadores de arrastre Like (#00E5FF) / Pass (#FF007F) */}
      {!isPreview && likeOpacity > 0.08 && (
        <div
          style={{ opacity: likeOpacity }}
          className="pointer-events-none absolute top-6 left-6 z-30 px-4 py-1.5 rounded-full bg-[#0F0F13]/90 border-2 border-[#00E5FF] text-[#00E5FF] font-mono font-bold text-sm tracking-wider"
        >
          LIKE
        </div>
      )}
      {!isPreview && passOpacity > 0.08 && (
        <div
          style={{ opacity: passOpacity }}
          className="pointer-events-none absolute top-6 right-6 z-30 px-4 py-1.5 rounded-full bg-[#0F0F13]/90 border-2 border-[#FF007F] text-[#FF007F] font-mono font-bold text-sm tracking-wider"
        >
          PASS
        </div>
      )}

      {/* CARRUSEL MULTIMEDIA SUPERIOR */}
      <div className="relative h-[50%] min-h-[220px] w-full bg-[#0F0F13] overflow-hidden shrink-0">
        {mediaList.length === 0 ? (
          <div className="w-full h-full flex flex-col items-center justify-center text-[#8B8B99] p-6">
            <Sparkles className="w-11 h-11 text-[#00E5FF]/50 mb-3" />
            <span className="text-sm">Sin archivos multimedia</span>
          </div>
        ) : activeMedia?.type === 'video' ? (
          <div className="w-full h-full flex items-center justify-center bg-black">
            <video
              key={activeMedia.url}
              src={activeMedia.url}
              controls
              playsInline
              preload="metadata"
              className="w-full h-full object-contain"
            />
          </div>
        ) : activeMedia?.type === 'audio' ? (
          <div className="w-full h-full flex flex-col items-center justify-center bg-[#0F0F13] p-6">
            <div className="flex flex-col items-center gap-4 w-full max-w-xs">
              <div className="w-16 h-16 rounded-full bg-[#1A1A24] border border-[#00E5FF] flex items-center justify-center">
                <Volume2 className="w-7 h-7 text-[#00E5FF]" />
              </div>
              <p className="text-sm font-semibold text-white text-center truncate w-full">
                {mediaLabel}
              </p>
              <audio
                key={activeMedia.url}
                src={activeMedia.url}
                controls
                preload="metadata"
                className="w-full"
              />
            </div>
          </div>
        ) : activeMedia && !imgErrorMap[activeMedia.url] ? (
          <img
            src={activeMedia.url}
            alt={`${displayName} — ${mediaLabel}`}
            referrerPolicy="no-referrer"
            draggable={false}
            onError={() =>
              setImgErrorMap((prev) => ({ ...prev, [activeMedia.url]: true }))
            }
            className="w-full h-full object-cover"
          />
        ) : (
          <div className="w-full h-full flex flex-col items-center justify-center bg-[#0F0F13] text-[#8B8B99] p-6">
            <Sparkles className="w-11 h-11 text-[#00E5FF]/50 mb-3" />
            <span className="text-sm">{displayName}</span>
          </div>
        )}

        {/* Scrim de contraste medido */}
        <div className="pointer-events-none absolute inset-x-0 bottom-0 h-20 bg-gradient-to-t from-[#1A1A24] via-[#1A1A24]/50 to-transparent" />

        {/* Indicadores superiores del carrusel */}
        {mediaList.length > 1 && (
          <div className="absolute top-3 inset-x-4 flex items-center gap-1.5 z-20">
            {mediaList.map((m, idx) => (
              <button
                key={`${m.url}-${idx}`}
                type="button"
                aria-label={`Ver archivo multimedia ${idx + 1}`}
                onClick={(e) => {
                  e.stopPropagation();
                  setMediaIndex(idx);
                }}
                className="flex-1 py-2 cursor-pointer group"
              >
                <div
                  className={`h-1 rounded-full transition-colors ${
                    idx === safeMediaIndex
                      ? 'bg-[#00E5FF]'
                      : 'bg-white/25 group-hover:bg-white/50'
                  }`}
                />
              </button>
            ))}
          </div>
        )}

        {/* Controles laterales del carrusel */}
        {mediaList.length > 1 && (
          <>
            <button
              type="button"
              aria-label="Anterior multimedia"
              onClick={(e) => {
                e.stopPropagation();
                setMediaIndex(
                  (prev) => (prev - 1 + mediaList.length) % mediaList.length
                );
              }}
              className="absolute left-2.5 top-1/2 -translate-y-1/2 z-20 min-w-[44px] min-h-[44px] rounded-full bg-[#0F0F13]/75 border border-[#2A2A35] text-white flex items-center justify-center hover:border-[#00E5FF] transition-colors cursor-pointer"
            >
              <ChevronLeft className="w-5 h-5" />
            </button>
            <button
              type="button"
              aria-label="Siguiente multimedia"
              onClick={(e) => {
                e.stopPropagation();
                setMediaIndex((prev) => (prev + 1) % mediaList.length);
              }}
              className="absolute right-2.5 top-1/2 -translate-y-1/2 z-20 min-w-[44px] min-h-[44px] rounded-full bg-[#0F0F13]/75 border border-[#2A2A35] text-white flex items-center justify-center hover:border-[#00E5FF] transition-colors cursor-pointer"
            >
              <ChevronRight className="w-5 h-5" />
            </button>
          </>
        )}
      </div>

      {/* PANEL INFERIOR DE INFORMACIÓN DEL PERFIL */}
      <div className="flex-1 p-5 overflow-y-auto flex flex-col justify-between gap-4">
        <div className="space-y-3">
          <div className="flex items-start justify-between gap-3">
            <div className="min-w-0">
              <h2 className="text-xl font-bold text-white tracking-tight truncate">
                {displayName}
              </h2>
              <div className="flex items-center flex-wrap gap-1.5 text-sm text-[#8B8B99] mt-0.5">
                <MapPin className="w-3.5 h-3.5 text-[#00E5FF] shrink-0" />
                <span>{profile.city_name || 'Sin ciudad'}</span>
                {showHeaderLevel && profile.level && (
                  <>
                    <span aria-hidden="true">·</span>
                    <span className="text-white/90 font-medium">
                      {profile.level}
                    </span>
                  </>
                )}
              </div>
            </div>

            <div className="shrink-0 text-right">
              <span className="font-mono text-sm font-semibold text-[#00E5FF] tabular-nums">
                {typeof profile.distance_km === 'number' &&
                Number.isFinite(profile.distance_km)
                  ? `A ${profile.distance_km.toFixed(1)} km`
                  : 'España'}
              </span>
            </div>
          </div>

          {profile.bio && (
            <p className="text-sm text-white/90 leading-relaxed">
              {profile.bio}
            </p>
          )}
        </div>

        <div className="space-y-3 pt-2.5 border-t border-[#2A2A35]">
          {/* Disciplinas propias (con nivel si aplica o sin nivel en ramas como Estilos musicales / Cultura y expresión) + respaldo legacy */}
          <div>
            <p className="text-xs font-medium text-[#8B8B99] mb-1.5">
              {hasStructuredDisciplines ? 'Disciplinas' : 'Instrumentos'}
            </p>
            <div className="flex flex-wrap gap-1.5">
              {hasStructuredDisciplines ? (
                ownDisciplines.map((disc) => {
                  const withoutLevel = isDisciplineWithoutLevel(disc.id);
                  return (
                    <span
                      key={disc.id}
                      className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-semibold bg-[#00E5FF]/15 text-white border border-[#00E5FF]/45"
                    >
                      <span aria-hidden="true">{disc.icon}</span>
                      <span>{disc.label}</span>
                      {!withoutLevel && disc.level && (
                        <span className="font-mono text-[10px] font-bold px-1.5 py-0.5 rounded-full bg-[#00E5FF] text-[#0F0F13]">
                          {disc.level}
                        </span>
                      )}
                    </span>
                  );
                })
              ) : hasLegacyInstruments ? (
                profile.instruments.map((inst) => (
                  <span
                    key={inst}
                    className="px-3 py-1 rounded-full text-xs font-semibold bg-[#00E5FF] text-[#0F0F13]"
                  >
                    {inst}
                  </span>
                ))
              ) : (
                <span className="text-xs text-[#8B8B99]">Sin especificar</span>
              )}
            </div>
          </div>

          {/* Preferencias de "Qué busca" visibles exclusivamente en la vista previa del propio perfil */}
          {isPreview && seekingDisciplines.length > 0 && (
            <div>
              <p className="text-xs font-medium text-[#8B8B99] mb-1.5">
                Qué busca
              </p>
              <div className="flex flex-wrap gap-1.5">
                {seekingDisciplines.map((disc) => {
                  const withoutLevel = isDisciplineWithoutLevel(disc.id);
                  return (
                    <span
                      key={`seeking-${disc.id}`}
                      className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-medium bg-[#0F0F13] text-white border border-[#FF007F]/45"
                    >
                      <span aria-hidden="true">{disc.icon}</span>
                      <span>{disc.label}</span>
                      {!withoutLevel && disc.level && (
                        <span className="font-mono text-[10px] font-semibold px-1.5 py-0.5 rounded-full bg-[#FF007F]/20 text-[#FF007F] border border-[#FF007F]/40">
                          {disc.level}
                        </span>
                      )}
                    </span>
                  );
                })}
              </div>
            </div>
          )}

          {/* Géneros musicales legacy (solo como respaldo si el perfil aún no tiene disciplinas estructuradas) */}
          {!hasStructuredDisciplines && (hasGenres || hasLegacyInstruments) && (
            <div>
              <p className="text-xs font-medium text-[#8B8B99] mb-1.5">
                Géneros musicales
              </p>
              <div className="flex flex-wrap gap-1.5">
                {hasGenres ? (
                  profile.genres.map((genre) => (
                    <span
                      key={genre}
                      className="px-3 py-1 rounded-full text-xs font-medium bg-[#0F0F13] text-white border border-[#2A2A35]"
                    >
                      {genre}
                    </span>
                  ))
                ) : (
                  <span className="text-xs text-[#8B8B99]">Sin especificar</span>
                )}
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
