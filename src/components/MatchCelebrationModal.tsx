import React, { useEffect, useMemo } from 'react';
import { motion, AnimatePresence, useReducedMotion } from 'motion/react';
import { Sparkles, Compass, Zap, Volume2 } from 'lucide-react';
import { MatchRecord, UserProfile } from '../types/models';
import {
  formatProfileDisciplinesSummary,
  getPrimaryImageUrl,
} from '../lib/profileUtils';
import { buildAdQuadratumPath } from '../lib/gothicGeometry';
import { GothicFrame } from './GothicFrame';
import {
  GothicBadge,
  GothicButton,
  GothicDivider,
} from './GothicPrimitives';

interface MatchCelebrationModalProps {
  match: MatchRecord | null;
  currentProfile: UserProfile | null;
  onStartExperience: (match: MatchRecord) => void;
  onKeepExploring: () => void;
}

interface WebkitWindow extends Window {
  webkitAudioContext?: typeof AudioContext;
}

/**
 * Sintetiza un acorde armónico de celebración para nuevos Straiks usando Web Audio API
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

  const shockwavePath = useMemo(() => buildAdQuadratumPath(288, 2), []);
  const particlePath = useMemo(() => buildAdQuadratumPath(10, 0.6), []);

  // Ráfaga acotada de partículas geométricas deterministas (solo transform/opacity en GPU)
  const particles = useMemo(
    () =>
      Array.from({ length: 12 }, (_, i) => ({
        id: i,
        left: `${(i * 41 + 7) % 94}%`,
        delay: (i % 6) * 0.14,
        duration: 1.9 + (i % 4) * 0.35,
        size: 7 + (i % 3) * 2,
        isCyan: i % 2 === 0,
      })),
    []
  );

  // Agujas de ecualizador gótico animadas con scaleY (sin reflows de layout)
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

  return (
    <AnimatePresence>
      {match && (
        <motion.div
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.18, ease: [0.22, 1, 0.36, 1] }}
          className="fixed inset-0 z-50 gothic-modal-backdrop flex items-center justify-center p-4 overflow-y-auto"
        >
          {/* ONDAS EXPANSIVAS AD QUADRATUM EN CIAN (#00E5FF) Y MAGENTA (#FF007F) */}
          {!prefersReducedMotion && (
            <div className="pointer-events-none fixed inset-0 flex items-center justify-center overflow-hidden">
              {[0, 1].map((ringIdx) => (
                <motion.svg
                  key={`ring-cyan-${ringIdx}`}
                  width={288}
                  height={288}
                  viewBox="0 0 288 288"
                  aria-hidden="true"
                  initial={{ scale: 0.4, opacity: 0.7 }}
                  animate={{ scale: 2.3, opacity: 0 }}
                  transition={{
                    duration: 2.1,
                    repeat: 2,
                    delay: ringIdx * 0.85,
                    ease: [0.22, 1, 0.36, 1],
                  }}
                  className="absolute w-72 h-72 overflow-visible will-change-transform drop-shadow-[0_0_20px_rgba(0,229,255,0.5)]"
                >
                  <path
                    d={shockwavePath}
                    fill="none"
                    stroke="#00E5FF"
                    strokeWidth={1.75}
                  />
                </motion.svg>
              ))}
              <motion.svg
                key="ring-pink-0"
                width={288}
                height={288}
                viewBox="0 0 288 288"
                aria-hidden="true"
                initial={{ scale: 0.45, opacity: 0.6 }}
                animate={{ scale: 2.15, opacity: 0 }}
                transition={{
                  duration: 2.1,
                  repeat: 2,
                  delay: 0.42,
                  ease: [0.22, 1, 0.36, 1],
                }}
                className="absolute w-72 h-72 overflow-visible will-change-transform drop-shadow-[0_0_20px_rgba(255,0,127,0.45)]"
              >
                <path
                  d={shockwavePath}
                  fill="none"
                  stroke="#FF007F"
                  strokeWidth={1.75}
                />
              </motion.svg>
            </div>
          )}

          {/* RÁFAGA DE PARTÍCULAS AD QUADRATUM (FINITA PARA CUIDAR GPU/BATERÍA) */}
          {!prefersReducedMotion && (
            <div className="pointer-events-none fixed inset-0 overflow-hidden">
              {particles.map((p) => (
                <motion.svg
                  key={p.id}
                  width={p.size}
                  height={p.size}
                  viewBox="0 0 10 10"
                  aria-hidden="true"
                  style={{ left: p.left }}
                  initial={{ y: -20, opacity: 0 }}
                  animate={{
                    y: ['0vh', '102vh'],
                    opacity: [0, 0.95, 0.8, 0],
                  }}
                  transition={{
                    duration: p.duration,
                    repeat: 1,
                    delay: p.delay,
                    ease: 'linear',
                  }}
                  className="absolute top-0 overflow-visible will-change-transform"
                >
                  <path
                    d={particlePath}
                    fill={p.isCyan ? '#00E5FF' : '#FF007F'}
                  />
                </motion.svg>
              ))}
            </div>
          )}

          {/* AGUJAS DE ECUALIZADOR GÓTICO ANIMADAS EN GPU (scaleY, SIN REFLOW) */}
          <div className="pointer-events-none fixed bottom-0 inset-x-0 h-40 flex items-end justify-center gap-2 px-4 opacity-30">
            {eqBars.map((bar) => (
              <motion.div
                key={bar.id}
                initial={{ scaleY: 0.22 }}
                animate={
                  prefersReducedMotion
                    ? { scaleY: bar.peakScale * 0.7 }
                    : { scaleY: [0.2, bar.peakScale, 0.28] }
                }
                transition={
                  prefersReducedMotion
                    ? { duration: 0.18 }
                    : {
                        duration: bar.duration,
                        repeat: 5,
                        repeatType: 'mirror',
                        ease: 'easeInOut',
                      }
                }
                style={{
                  clipPath: 'polygon(50% 0%, 100% 16%, 100% 100%, 0% 100%, 0% 16%)',
                }}
                className={`w-3 sm:w-4 h-full origin-bottom will-change-transform ${
                  bar.isCyan
                    ? 'bg-gradient-to-t from-[#00E5FF]/20 to-[#00E5FF]'
                    : 'bg-gradient-to-t from-[#FF007F]/20 to-[#FF007F]'
                }`}
              />
            ))}
          </div>

          {/* TARJETA HERO OGIVAL CON TRANSICIÓN SECA GÓTICA */}
          <motion.div
            initial={
              prefersReducedMotion
                ? { opacity: 0 }
                : { opacity: 0, y: 16 }
            }
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: 8 }}
            transition={{
              duration: 0.18,
              ease: [0.22, 1, 0.36, 1],
            }}
            className="relative z-10 w-full max-w-lg my-auto"
          >
            <GothicFrame
              variant="ogiveCard"
              fill="var(--bg-surface)"
              stroke="var(--accent-cyan)"
              strokeWidth={1.25}
              glow="cyan-soft"
              className="w-full"
              contentClassName="px-6 sm:px-9 pb-7 sm:pb-9 pt-16 sm:pt-20 text-center space-y-5 sm:space-y-6"
            >
              {/* Insignia sonora superior */}
              <div className="flex justify-center">
                <GothicBadge tone="surface" className="font-mono text-[#00E5FF] max-w-full">
                  <Volume2 className="w-3.5 h-3.5 text-[#FF007F] shrink-0" />
                  <span className="truncate">¡ES UN STRAIK! · AFINIDAD CONFIRMADA</span>
                </GothicBadge>
              </div>

              {/* Título monumental en Cormorant Garamond */}
              <div className="space-y-2">
                <h2 className="font-display text-3xl sm:text-4xl font-bold tracking-wide leading-tight bg-gradient-to-r from-[#00E5FF] via-white to-[#FF007F] bg-clip-text text-transparent">
                  ¡CONEXIÓN STRAIK!
                </h2>
                <p className="text-sm text-[#8B8B99]">
                  Jugad, colaborad y conoceos.
                </p>
              </div>

              {/* AVATARES AD QUADRATUM CON CLIPPATH UNIDOS POR UN NODO DE ENERGÍA */}
              <div className="flex items-center justify-center gap-3 sm:gap-6 py-2">
                {/* Participante 1 (Usuario actual) */}
                <div className="flex flex-col items-center gap-2 flex-1 min-w-0 max-w-[132px]">
                  <GothicFrame
                    variant="adQuadratum"
                    fill="var(--bg-primary)"
                    stroke="var(--accent-cyan)"
                    strokeWidth={1.5}
                    glow="cyan-soft"
                    clipContent
                    className="w-20 h-20 sm:w-28 sm:h-28 shrink-0"
                    contentClassName="w-full h-full flex items-center justify-center"
                  >
                    {myAvatarUrl ? (
                      <img
                        src={myAvatarUrl}
                        alt={currentProfile?.full_name || 'Tú'}
                        referrerPolicy="no-referrer"
                        className="w-full h-full object-cover"
                      />
                    ) : (
                      <Sparkles className="w-8 h-8 sm:w-9 sm:h-9 text-[#00E5FF]" />
                    )}
                  </GothicFrame>
                  <p className="text-xs font-bold text-white truncate w-full">
                    {currentProfile?.full_name || 'Tú'}
                  </p>
                  <p className="text-[11px] text-[#00E5FF] truncate w-full">
                    {myDisciplinesLabel}
                  </p>
                </div>

                {/* Pulso de energía central Ad Quadratum */}
                <div className="relative flex items-center justify-center shrink-0">
                  <GothicFrame
                    variant="adQuadratum"
                    fill="var(--accent-cyan)"
                    stroke="var(--accent-cyan)"
                    strokeWidth={1.25}
                    glow="cyan-strong"
                    className="w-11 h-11 sm:w-12 sm:h-12"
                    contentClassName="w-full h-full flex items-center justify-center p-[18%]"
                  >
                    <Zap className="w-5 h-5 sm:w-6 sm:h-6 text-[#0F0F13] fill-current" />
                  </GothicFrame>
                </div>

                {/* Participante 2 (Partner del Straik) */}
                <div className="flex flex-col items-center gap-2 flex-1 min-w-0 max-w-[132px]">
                  <GothicFrame
                    variant="adQuadratum"
                    fill="var(--bg-primary)"
                    stroke="var(--accent-pink)"
                    strokeWidth={1.5}
                    glow="pink-soft"
                    clipContent
                    className="w-20 h-20 sm:w-28 sm:h-28 shrink-0"
                    contentClassName="w-full h-full flex items-center justify-center"
                  >
                    {partnerAvatarUrl ? (
                      <img
                        src={partnerAvatarUrl}
                        alt={match.partner.full_name}
                        referrerPolicy="no-referrer"
                        className="w-full h-full object-cover"
                      />
                    ) : (
                      <Sparkles className="w-8 h-8 sm:w-9 sm:h-9 text-[#FF007F]" />
                    )}
                  </GothicFrame>
                  <p className="text-xs font-bold text-white truncate w-full">
                    {match.partner.full_name}
                  </p>
                  <p className="text-[11px] text-[#FF007F] truncate w-full">
                    {partnerDisciplinesLabel}
                  </p>
                </div>
              </div>

              <GothicDivider accent />

              {/* BOTONES DE ACCIÓN NAVETA */}
              <div className="flex flex-col gap-3">
                <GothicButton
                  type="button"
                  variant="primary"
                  size="lg"
                  glow="cyan-strong"
                  fullWidth
                  onClick={() => onStartExperience(match)}
                >
                  <Sparkles className="w-4 h-4 fill-current" />
                  <span>Iniciar experiencia de 5 etapas</span>
                </GothicButton>

                <GothicButton
                  type="button"
                  variant="secondary"
                  size="md"
                  fullWidth
                  onClick={onKeepExploring}
                >
                  <Compass className="w-4 h-4 text-[#00E5FF]" />
                  <span>Seguir explorando</span>
                </GothicButton>
              </div>
            </GothicFrame>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
};
