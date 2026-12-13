import React, { useEffect, useMemo } from 'react';
import { motion, AnimatePresence, useReducedMotion } from 'motion/react';
import { Sparkles, Compass, Zap, Volume2 } from 'lucide-react';
import { MatchRecord, MusicianProfile } from '../types/models';
import {
  formatProfileDisciplinesSummary,
  getPrimaryImageUrl,
  getSharedDisciplineHighlights,
} from '../lib/profileUtils';

interface MatchCelebrationModalProps {
  match: MatchRecord | null;
  currentProfile: MusicianProfile | null;
  onStartExperience: (match: MatchRecord) => void;
  onKeepExploring: () => void;
}

interface WebkitWindow extends Window {
  webkitAudioContext?: typeof AudioContext;
}

/**
 * Sintetiza un acorde armónico potente tipo "Studio Drop / Chord" usando Web Audio API
 * y devuelve una función de limpieza para cerrar el contexto de audio sin fugas de memoria.
 */
export function playMatchStudioChord(): () => void {
  let ctx: AudioContext | null = null;
  let closeTimerId: number | null = null;

  try {
    const AudioCtx =
      window.AudioContext || (window as WebkitWindow).webkitAudioContext;
    if (!AudioCtx) {
      return () => {};
    }

    ctx = new AudioCtx();
    if (ctx.state === 'suspended') {
      ctx.resume().catch(() => {});
    }

    const now = ctx.currentTime;

    // 1. Sub-bass impact drop
    const subOsc = ctx.createOscillator();
    const subGain = ctx.createGain();
    subOsc.type = 'sine';
    subOsc.frequency.setValueAtTime(110, now);
    subOsc.frequency.exponentialRampToValueAtTime(44, now + 0.65);
    subGain.gain.setValueAtTime(0.001, now);
    subGain.gain.linearRampToValueAtTime(0.32, now + 0.03);
    subGain.gain.exponentialRampToValueAtTime(0.001, now + 1.4);
    subOsc.connect(subGain);
    subGain.connect(ctx.destination);
    subOsc.start(now);
    subOsc.stop(now + 1.45);

    // 2. Acorde armónico brillante de sintetizador (C4, E4, G4, B4, D5, G5)
    const chordFreqs = [261.63, 329.63, 392.0, 493.88, 587.33, 783.99];
    const activeCtx = ctx;
    chordFreqs.forEach((freq, idx) => {
      const osc = activeCtx.createOscillator();
      const filter = activeCtx.createBiquadFilter();
      const gain = activeCtx.createGain();

      osc.type = idx % 2 === 0 ? 'sawtooth' : 'triangle';
      const startOffset = idx * 0.035;
      osc.frequency.setValueAtTime(freq * 0.996, now + startOffset);
      osc.frequency.exponentialRampToValueAtTime(
        freq,
        now + startOffset + 0.12
      );

      filter.type = 'lowpass';
      filter.frequency.setValueAtTime(400, now + startOffset);
      filter.frequency.exponentialRampToValueAtTime(
        3800,
        now + startOffset + 0.25
      );
      filter.frequency.exponentialRampToValueAtTime(
        900,
        now + startOffset + 1.8
      );

      gain.gain.setValueAtTime(0.0001, now + startOffset);
      gain.gain.linearRampToValueAtTime(0.09, now + startOffset + 0.06);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + startOffset + 1.9);

      osc.connect(filter);
      filter.connect(gain);
      gain.connect(activeCtx.destination);

      osc.start(now + startOffset);
      osc.stop(now + startOffset + 1.95);
    });

    closeTimerId = window.setTimeout(() => {
      if (ctx && ctx.state !== 'closed') {
        ctx.close().catch(() => {});
      }
    }, 2400);
  } catch {
    // Manejo seguro si el navegador bloquea el AudioContext sin gesto previo
  }

  return () => {
    if (closeTimerId !== null) {
      window.clearTimeout(closeTimerId);
    }
    if (ctx && ctx.state !== 'closed') {
      ctx.close().catch(() => {});
    }
  };
}

export const MatchCelebrationModal: React.FC<MatchCelebrationModalProps> = ({
  match,
  currentProfile,
  onStartExperience,
  onKeepExploring,
}) => {
  const prefersReducedMotion = useReducedMotion();

  useEffect(() => {
    if (!match) return;
    const cleanupAudio = playMatchStudioChord();
    return cleanupAudio;
  }, [match]);

  // Ráfaga acotada de partículas deterministas (solo transform/opacity en GPU)
  const particles = useMemo(
    () =>
      Array.from({ length: 12 }, (_, i) => ({
        id: i,
        left: `${(i * 41 + 7) % 94}%`,
        delay: (i % 6) * 0.14,
        duration: 1.9 + (i % 4) * 0.35,
        size: 5 + (i % 3) * 2,
        isCyan: i % 2 === 0,
      })),
    []
  );

  // Barras de ecualizador optimizadas con scaleY (sin reflows de layout)
  const eqBars = useMemo(
    () =>
      Array.from({ length: 14 }, (_, i) => ({
        id: i,
        peakScale: 0.35 + ((i * 29) % 65) / 100,
        duration: 0.5 + (i % 4) * 0.12,
        isCyan: i % 3 !== 0,
      })),
    []
  );

  const myAvatarUrl = getPrimaryImageUrl(currentProfile?.media_urls);
  const partnerAvatarUrl = getPrimaryImageUrl(match?.partner.media_urls);
  const myDisciplinesLabel = useMemo(
    () =>
      formatProfileDisciplinesSummary(currentProfile, 2) ||
      currentProfile?.cities_spain?.name ||
      'Tu perfil',
    [currentProfile]
  );
  const partnerDisciplinesLabel = useMemo(
    () =>
      formatProfileDisciplinesSummary(match?.partner, 2) ||
      match?.partner.city_name ||
      'Straik',
    [match?.partner]
  );
  const sharedHighlights = useMemo(
    () => getSharedDisciplineHighlights(currentProfile, match?.partner, 3),
    [currentProfile, match?.partner]
  );

  return (
    <AnimatePresence>
      {match && (
        <motion.div
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.22 }}
          className="fixed inset-0 z-50 bg-[#0F0F13]/92 backdrop-blur-sm flex items-center justify-center p-4 overflow-hidden"
        >
          {/* ONDAS EXPANSIVAS DE NEÓN EN CIAN (#00E5FF) Y MAGENTA (#FF007F) */}
          {!prefersReducedMotion && (
            <div className="pointer-events-none absolute inset-0 flex items-center justify-center overflow-hidden">
              {[0, 1].map((ringIdx) => (
                <motion.div
                  key={`ring-cyan-${ringIdx}`}
                  initial={{ scale: 0.35, opacity: 0.7 }}
                  animate={{ scale: 2.4, opacity: 0 }}
                  transition={{
                    duration: 2.2,
                    repeat: 2,
                    delay: ringIdx * 0.85,
                    ease: 'easeOut',
                  }}
                  className="absolute w-72 h-72 rounded-full border-2 border-[#00E5FF] shadow-[0_0_24px_rgba(0,229,255,0.55)] will-change-transform"
                />
              ))}
              <motion.div
                key="ring-pink-0"
                initial={{ scale: 0.4, opacity: 0.6 }}
                animate={{ scale: 2.2, opacity: 0 }}
                transition={{
                  duration: 2.2,
                  repeat: 2,
                  delay: 0.42,
                  ease: 'easeOut',
                }}
                className="absolute w-72 h-72 rounded-full border-2 border-[#FF007F] shadow-[0_0_24px_rgba(255,0,127,0.5)] will-change-transform"
              />
            </div>
          )}

          {/* RÁFAGA DE PARTÍCULAS Y DESTELLOS LUMINOSOS (FINITA PARA CUIDAR GPU/BATERÍA) */}
          {!prefersReducedMotion && (
            <div className="pointer-events-none absolute inset-0 overflow-hidden">
              {particles.map((p) => (
                <motion.span
                  key={p.id}
                  style={{
                    left: p.left,
                    width: p.size,
                    height: p.size,
                  }}
                  initial={{ y: -20, opacity: 0, scale: 0.5 }}
                  animate={{
                    y: ['0vh', '102vh'],
                    opacity: [0, 0.95, 0.8, 0],
                    scale: [0.6, 1.15, 0.8],
                  }}
                  transition={{
                    duration: p.duration,
                    repeat: 1,
                    delay: p.delay,
                    ease: 'linear',
                  }}
                  className={`absolute top-0 rounded-full will-change-transform ${
                    p.isCyan ? 'bg-[#00E5FF]' : 'bg-[#FF007F]'
                  }`}
                />
              ))}
            </div>
          )}

          {/* BARRAS DE ECUALIZADOR DE AUDIO ANIMADAS EN GPU (scaleY, SIN REFLOW) */}
          <div className="pointer-events-none absolute bottom-0 inset-x-0 h-40 flex items-end justify-center gap-2 px-4 opacity-30">
            {eqBars.map((bar) => (
              <motion.div
                key={bar.id}
                initial={{ scaleY: 0.22 }}
                animate={
                  prefersReducedMotion
                    ? { scaleY: bar.peakScale * 0.7 }
                    : {
                        scaleY: [0.2, bar.peakScale, 0.28],
                      }
                }
                transition={
                  prefersReducedMotion
                    ? { duration: 0.3 }
                    : {
                        duration: bar.duration,
                        repeat: 5,
                        repeatType: 'mirror',
                        ease: 'easeInOut',
                      }
                }
                className={`w-3 sm:w-4 h-full origin-bottom rounded-t-full will-change-transform ${
                  bar.isCyan
                    ? 'bg-gradient-to-t from-[#00E5FF]/20 to-[#00E5FF]'
                    : 'bg-gradient-to-t from-[#FF007F]/20 to-[#FF007F]'
                }`}
              />
            ))}
          </div>

          {/* TARJETA CENTRAL CON ANIMACIÓN ELÁSTICA */}
          <motion.div
            initial={
              prefersReducedMotion
                ? { opacity: 0 }
                : { scale: 0.72, opacity: 0, y: 24 }
            }
            animate={{ scale: 1, opacity: 1, y: 0 }}
            exit={
              prefersReducedMotion ? { opacity: 0 } : { scale: 0.9, opacity: 0 }
            }
            transition={{
              type: 'spring',
              stiffness: 260,
              damping: 20,
            }}
            className="relative z-10 w-full max-w-lg bg-[#1A1A24]/95 border border-[#2A2A35] rounded-[24px] p-7 sm:p-9 text-center shadow-[0_0_56px_rgba(0,229,255,0.22)] space-y-7"
          >
            {/* Insignia sonora superior */}
            <div className="inline-flex items-center gap-2 px-4 py-1.5 rounded-full bg-[#0F0F13] border border-[#2A2A35] text-xs font-mono text-[#00E5FF]">
              <Volume2 className="w-3.5 h-3.5 text-[#FF007F]" />
              <span>¡ES UN STRAIK! · AFINIDAD CONFIRMADA</span>
            </div>

            {/* Título gigante con degradado brillante entre #00E5FF y #FF007F */}
            <div className="space-y-2">
              <motion.h2
                initial={prefersReducedMotion ? { opacity: 0 } : { scale: 0.85 }}
                animate={
                  prefersReducedMotion
                    ? { opacity: 1 }
                    : { scale: [0.88, 1.05, 1] }
                }
                transition={{ duration: 0.5, ease: 'easeOut' }}
                className="text-3xl sm:text-4xl font-extrabold tracking-tight bg-gradient-to-r from-[#00E5FF] via-white to-[#FF007F] bg-clip-text text-transparent"
              >
                ¡CONEXIÓN STRAIK!
              </motion.h2>
              <p className="text-sm text-[#8B8B99]">
                Tú y <strong className="text-white">{match.partner.full_name}</strong> habéis conectado en StraikFail.
              </p>
              {sharedHighlights.length > 0 && (
                <div className="flex flex-wrap items-center justify-center gap-1.5 pt-1">
                  {sharedHighlights.map((item) => (
                    <span
                      key={`shared-${item.id}`}
                      className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full bg-[#0F0F13] border border-[#00E5FF]/45 text-[11px] font-semibold text-white"
                    >
                      <span aria-hidden="true">{item.icon}</span>
                      <span>{item.label}</span>
                    </span>
                  ))}
                </div>
              )}
            </div>

            {/* AVATARES DE AMBOS PARTICIPANTES UNIDOS POR UN PULSO DE ENERGÍA */}
            <div className="flex items-center justify-center gap-4 sm:gap-6 py-2">
              {/* Participante 1 (Usuario actual) */}
              <div className="flex flex-col items-center gap-2 w-32">
                <div className="relative w-24 h-24 sm:w-28 sm:h-28 rounded-full p-1 bg-gradient-to-tr from-[#00E5FF] to-[#FF007F] shadow-[0_0_24px_rgba(0,229,255,0.4)]">
                  <div className="w-full h-full rounded-full bg-[#0F0F13] overflow-hidden flex items-center justify-center">
                    {myAvatarUrl ? (
                      <img
                        src={myAvatarUrl}
                        alt={currentProfile?.full_name || 'Tú'}
                        referrerPolicy="no-referrer"
                        className="w-full h-full object-cover"
                      />
                    ) : (
                      <Sparkles className="w-9 h-9 text-[#00E5FF]" />
                    )}
                  </div>
                </div>
                <p className="text-xs font-bold text-white truncate w-full">
                  {currentProfile?.full_name || 'Tú'}
                </p>
                <p className="text-[11px] text-[#00E5FF] truncate w-full">
                  {myDisciplinesLabel}
                </p>
              </div>

              {/* Pulso de energía central */}
              <div className="relative flex items-center justify-center">
                <motion.div
                  animate={
                    prefersReducedMotion
                      ? undefined
                      : {
                          scale: [1, 1.2, 1],
                          rotate: [0, 10, -10, 0],
                        }
                  }
                  transition={{
                    duration: 1.3,
                    repeat: 2,
                    ease: 'easeInOut',
                  }}
                  className="w-12 h-12 rounded-full bg-gradient-to-r from-[#00E5FF] to-[#FF007F] flex items-center justify-center shadow-[0_0_20px_rgba(255,0,127,0.55)] will-change-transform"
                >
                  <Zap className="w-6 h-6 text-[#0F0F13] fill-current" />
                </motion.div>
              </div>

              {/* Participante 2 (Partner del Straik) */}
              <div className="flex flex-col items-center gap-2 w-32">
                <div className="relative w-24 h-24 sm:w-28 sm:h-28 rounded-full p-1 bg-gradient-to-bl from-[#FF007F] to-[#00E5FF] shadow-[0_0_24px_rgba(255,0,127,0.4)]">
                  <div className="w-full h-full rounded-full bg-[#0F0F13] overflow-hidden flex items-center justify-center">
                    {partnerAvatarUrl ? (
                      <img
                        src={partnerAvatarUrl}
                        alt={match.partner.full_name}
                        referrerPolicy="no-referrer"
                        className="w-full h-full object-cover"
                      />
                    ) : (
                      <Sparkles className="w-9 h-9 text-[#FF007F]" />
                    )}
                  </div>
                </div>
                <p className="text-xs font-bold text-white truncate w-full">
                  {match.partner.full_name}
                </p>
                <p className="text-[11px] text-[#FF007F] truncate w-full">
                  {partnerDisciplinesLabel}
                </p>
              </div>
            </div>

            {/* BOTONES DE ACCIÓN */}
            <div className="flex flex-col gap-3 pt-2">
              <button
                type="button"
                onClick={() => onStartExperience(match)}
                className="w-full min-h-[50px] px-6 py-3.5 rounded-full bg-[#00E5FF] text-[#0F0F13] font-extrabold text-sm flex items-center justify-center gap-2.5 shadow-[0_0_30px_rgba(0,229,255,0.6)] hover:opacity-95 transition-opacity cursor-pointer"
              >
                <Sparkles className="w-4 h-4 fill-current" />
                <span>Iniciar experiencia de 5 etapas</span>
              </button>

              <button
                type="button"
                onClick={onKeepExploring}
                className="w-full min-h-[46px] px-6 py-3 rounded-full bg-[#0F0F13] border border-[#2A2A35] hover:border-[#00E5FF] text-white font-semibold text-xs flex items-center justify-center gap-2 transition-colors cursor-pointer"
              >
                <Compass className="w-4 h-4 text-[#00E5FF]" />
                <span>Seguir explorando</span>
              </button>
            </div>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
};

