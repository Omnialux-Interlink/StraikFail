import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  CalendarHeart,
  Check,
  Copy,
  ExternalLink,
  Film,
  Image as ImageIcon,
  Link2,
  Lock,
  Sparkles,
  Trophy,
  Unlock,
} from 'lucide-react';
import {
  formatExternalContactChannels,
  formatProfileDisciplinesSummary,
} from '../lib/profileUtils';
import {
  MatchPartner,
  UnlockedPartnerProfileRewards,
  UserProfile,
} from '../types/models';
import {
  StraikExperienceRow,
  StraikPlanProposal,
  StraikStageNumber,
} from '../types/straikExperience';
import { GothicFrame } from './GothicFrame';
import {
  GothicButton,
  GothicDivider,
  GothicIconButton,
  GothicPanel,
} from './GothicPrimitives';
import { SecurePhotoImage } from './SecurePhotoImage';

export interface ProgressiveUnlockStatus {
  stage: StraikStageNumber;
  label: string;
  scopeLabel: string;
  unlocked: boolean;
}

/**
 * Calcula de forma estricta qué hitos progresivos (1 a 5) están desbloqueados
 * para un `match_id` concreto, garantizando que ningún dato personal se exponga
 * antes de completar su etapa correspondiente.
 */
export function getProgressiveUnlockStatuses(
  experience: StraikExperienceRow
): ProgressiveUnlockStatus[] {
  const stageRevealed = (num: StraikStageNumber): boolean => {
    if (num === 5) {
      return (
        experience.status === 'completed' ||
        Boolean(experience.stage_results['5']?.revealed)
      );
    }
    return Boolean(experience.stage_results[`${num}`]?.revealed);
  };

  return [
    {
      stage: 1,
      label: 'Foto favorita',
      scopeLabel: 'Perfil permanente',
      unlocked: stageRevealed(1),
    },
    {
      stage: 2,
      label: 'Foto de logro o experiencia',
      scopeLabel: 'Perfil permanente',
      unlocked: stageRevealed(2),
    },
    {
      stage: 3,
      label: 'Obra cultural favorita',
      scopeLabel: 'Perfil permanente',
      unlocked: stageRevealed(3),
    },
    {
      stage: 4,
      label: 'Propuesta de plan del Straik',
      scopeLabel: 'Exclusivo de este Straik',
      unlocked: stageRevealed(4),
    },
    {
      stage: 5,
      label: 'Contactos externos',
      scopeLabel: 'Cierre fuera de la app',
      unlocked: stageRevealed(5),
    },
  ];
}

interface StraikUnlockablesVaultProps {
  experience: StraikExperienceRow;
  currentUserId: string;
  currentProfile: UserProfile | null;
  partner: MatchPartner;
  ownPlanProposal: StraikPlanProposal | null;
  revealedPlans: Record<string, StraikPlanProposal>;
  /** Recompensas del perfil del compañero obtenidas vía RPC segura solo para etapas realmente completadas. */
  partnerUnlockedRewards?: UnlockedPartnerProfileRewards | null;
  /** Si se indica `onlyStage`, muestra solo la tarjeta de esa etapa (únicamente si ya está desbloqueada). */
  onlyStage?: StraikStageNumber;
  onOpenProfileEditor: () => void;
  onShowSnackbar?: (message: string, type?: 'info' | 'error') => void;
}

export const StraikUnlockablesVault: React.FC<StraikUnlockablesVaultProps> = ({
  experience,
  currentUserId,
  currentProfile,
  partner,
  ownPlanProposal,
  revealedPlans,
  partnerUnlockedRewards,
  onlyStage,
  onOpenProfileEditor,
  onShowSnackbar,
}) => {
  const [copiedKey, setCopiedKey] = useState<string | null>(null);
  const copyTimerRef = useRef<number | null>(null);
  const statuses = getProgressiveUnlockStatuses(experience);

  const partnerDisciplineSummary = useMemo(
    () =>
      formatProfileDisciplinesSummary(partner, 3, {
        includeLevel: true,
      }),
    [partner]
  );

  useEffect(() => {
    return () => {
      if (copyTimerRef.current !== null) {
        window.clearTimeout(copyTimerRef.current);
      }
    };
  }, []);

  const handleCopyContact = async (key: string, value: string) => {
    try {
      await navigator.clipboard.writeText(value);
      setCopiedKey(key);
      onShowSnackbar?.('Contacto copiado al portapapeles.');
      if (copyTimerRef.current !== null) {
        window.clearTimeout(copyTimerRef.current);
      }
      copyTimerRef.current = window.setTimeout(() => {
        setCopiedKey((curr) => (curr === key ? null : curr));
        copyTimerRef.current = null;
      }, 1800);
    } catch {
      onShowSnackbar?.('No se pudo copiar automáticamente.', 'error');
    }
  };

  const renderUnlockedStageCard = (stageNum: StraikStageNumber) => {
    if (stageNum === 1) {
      const ownPhoto = currentProfile?.favorite_photo_url || null;
      const partnerPhoto =
        partnerUnlockedRewards?.favorite_photo_url ?? null;
      return (
        <GothicPanel
          fill="var(--bg-primary)"
          stroke="var(--accent-cyan)"
          contentClassName="p-6 space-y-3"
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2 text-xs font-bold text-[#00E5FF] min-w-0">
              <ImageIcon className="w-4 h-4 shrink-0" />
              <span className="truncate">Desbloqueo Etapa 1 · Foto favorita</span>
            </div>
            <span className="text-[10px] font-mono text-[#8B8B99] shrink-0">
              PERFIL PERMANENTE
            </span>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            {[
              {
                label: partner.full_name,
                badge: 'STRAIK',
                url: partnerPhoto,
                isMe: false,
              },
              {
                label: 'Tú',
                badge: 'TU PERFIL',
                url: ownPhoto,
                isMe: true,
              },
            ].map((item) => (
              <GothicPanel
                key={`unlock-s1-${item.label}`}
                fill="var(--bg-surface)"
                cornerRadius={10}
                contentClassName="p-5 space-y-3 flex flex-col"
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-bold text-white truncate min-w-0">
                    {item.label}
                  </span>
                  <span
                    className={`text-[10px] font-mono shrink-0 ${
                      item.isMe ? 'text-[#00E5FF]' : 'text-[#FF007F]'
                    }`}
                  >
                    {item.badge}
                  </span>
                </div>
                {item.url ? (
                  <GothicFrame
                    variant="ogiveCard"
                    fill="var(--bg-media)"
                    stroke="var(--border-subtle)"
                    strokeWidth={1}
                    clipContent
                    className="h-44 w-full"
                    contentClassName="w-full h-full"
                  >
                    <SecurePhotoImage
                      src={item.url}
                      matchId={item.isMe ? undefined : experience.match_id}
                      alt={`Foto favorita de ${item.label}`}
                      className="w-full h-full object-cover"
                    />
                  </GothicFrame>
                ) : (
                  <div className="h-32 p-3 flex flex-col items-center justify-center text-center gap-2 text-xs text-[#8B8B99]">
                    <span>
                      {item.isMe
                        ? 'Aún no has guardado tu foto favorita en tu perfil.'
                        : `${partner.full_name} aún no ha añadido su foto favorita.`}
                    </span>
                    {item.isMe && (
                      <GothicButton
                        type="button"
                        variant="surface-cyan"
                        size="xs"
                        onClick={onOpenProfileEditor}
                      >
                        Añadir en mi perfil
                      </GothicButton>
                    )}
                  </div>
                )}
              </GothicPanel>
            ))}
          </div>
        </GothicPanel>
      );
    }

    if (stageNum === 2) {
      const ownPhoto = currentProfile?.proud_photo_url || null;
      const ownCaption = currentProfile?.proud_photo_caption || null;
      const partnerPhoto = partnerUnlockedRewards?.proud_photo_url ?? null;
      const partnerCaption =
        partnerUnlockedRewards?.proud_photo_caption ?? null;
      return (
        <GothicPanel
          fill="var(--bg-primary)"
          stroke="var(--accent-pink)"
          contentClassName="p-6 space-y-3"
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2 text-xs font-bold text-[#FF007F] min-w-0">
              <Trophy className="w-4 h-4 shrink-0" />
              <span className="truncate">Desbloqueo Etapa 2 · Foto de logro o experiencia</span>
            </div>
            <span className="text-[10px] font-mono text-[#8B8B99] shrink-0">
              PERFIL PERMANENTE
            </span>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            {[
              {
                label: partner.full_name,
                badge: 'STRAIK',
                url: partnerPhoto,
                caption: partnerCaption,
                isMe: false,
              },
              {
                label: 'Tú',
                badge: 'TU PERFIL',
                url: ownPhoto,
                caption: ownCaption,
                isMe: true,
              },
            ].map((item) => (
              <GothicPanel
                key={`unlock-s2-${item.label}`}
                fill="var(--bg-surface)"
                cornerRadius={10}
                contentClassName="p-5 space-y-3 flex flex-col"
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-bold text-white truncate min-w-0">
                    {item.label}
                  </span>
                  <span
                    className={`text-[10px] font-mono shrink-0 ${
                      item.isMe ? 'text-[#00E5FF]' : 'text-[#FF007F]'
                    }`}
                  >
                    {item.badge}
                  </span>
                </div>
                {item.url ? (
                  <>
                    <GothicFrame
                      variant="ogiveCard"
                      fill="var(--bg-media)"
                      stroke="var(--border-subtle)"
                      strokeWidth={1}
                      clipContent
                      className="h-44 w-full"
                      contentClassName="w-full h-full"
                    >
                      <SecurePhotoImage
                        src={item.url}
                        matchId={item.isMe ? undefined : experience.match_id}
                        alt={`Foto de logro personal de ${item.label}`}
                        className="w-full h-full object-cover"
                      />
                    </GothicFrame>
                    {item.caption && (
                      <p className="text-[11px] text-[#D1D1DC]">
                        {item.caption}
                      </p>
                    )}
                  </>
                ) : (
                  <div className="h-32 p-3 flex flex-col items-center justify-center text-center gap-2 text-xs text-[#8B8B99]">
                    <span>
                      {item.isMe
                        ? 'Aún no has guardado tu foto de logro o experiencia.'
                        : `${partner.full_name} aún no ha añadido esta foto.`}
                    </span>
                    {item.isMe && (
                      <GothicButton
                        type="button"
                        variant="surface-pink"
                        size="xs"
                        onClick={onOpenProfileEditor}
                      >
                        Añadir en mi perfil
                      </GothicButton>
                    )}
                  </div>
                )}
              </GothicPanel>
            ))}
          </div>
        </GothicPanel>
      );
    }

    if (stageNum === 3) {
      const ownWork = currentProfile?.favorite_cultural_work || null;
      const partnerWork =
        partnerUnlockedRewards?.favorite_cultural_work ?? null;
      return (
        <GothicPanel
          fill="var(--bg-primary)"
          stroke="var(--accent-cyan)"
          contentClassName="p-6 space-y-3"
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2 text-xs font-bold text-[#00E5FF] min-w-0">
              <Film className="w-4 h-4 shrink-0" />
              <span className="truncate">Desbloqueo Etapa 3 · Obra cultural favorita</span>
            </div>
            <span className="text-[10px] font-mono text-[#8B8B99] shrink-0">
              PERFIL PERMANENTE
            </span>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            {[
              {
                label: partner.full_name,
                badge: 'STRAIK',
                work: partnerWork,
                isMe: false,
              },
              {
                label: 'Tú',
                badge: 'TU PERFIL',
                work: ownWork,
                isMe: true,
              },
            ].map((item) => (
              <GothicPanel
                key={`unlock-s3-${item.label}`}
                fill="var(--bg-surface)"
                cornerRadius={10}
                contentClassName="p-5 space-y-2"
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-bold text-white truncate min-w-0">
                    {item.label}
                  </span>
                  <span
                    className={`text-[10px] font-mono shrink-0 ${
                      item.isMe ? 'text-[#00E5FF]' : 'text-[#FF007F]'
                    }`}
                  >
                    {item.badge}
                  </span>
                </div>
                {item.work ? (
                  <div className="space-y-1">
                    <span className="text-[10px] font-mono uppercase tracking-wider text-[#00E5FF]">
                      {item.work.category}
                    </span>
                    <p className="text-sm font-bold text-white">
                      {item.work.title}
                    </p>
                    {item.work.note && (
                      <p className="text-xs text-[#D1D1DC] italic">
                        &ldquo;{item.work.note}&rdquo;
                      </p>
                    )}
                  </div>
                ) : (
                  <div className="space-y-2 text-xs text-[#8B8B99]">
                    <p>
                      {item.isMe
                        ? 'Aún no has guardado tu obra cultural favorita.'
                        : `${partner.full_name} aún no ha configurado su obra cultural favorita.`}
                    </p>
                    {item.isMe && (
                      <GothicButton
                        type="button"
                        variant="surface-cyan"
                        size="xs"
                        onClick={onOpenProfileEditor}
                      >
                        Añadir en mi perfil
                      </GothicButton>
                    )}
                  </div>
                )}
              </GothicPanel>
            ))}
          </div>
        </GothicPanel>
      );
    }

    if (stageNum === 4) {
      const ownPlan = revealedPlans[currentUserId] || ownPlanProposal;
      const partnerPlan = revealedPlans[partner.id] || null;
      return (
        <GothicPanel
          fill="var(--bg-primary)"
          stroke="var(--accent-pink)"
          contentClassName="p-6 space-y-3"
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2 text-xs font-bold text-[#FF007F] min-w-0">
              <CalendarHeart className="w-4 h-4 shrink-0" />
              <span className="truncate">Desbloqueo Etapa 4 · Propuesta de plan de este Straik</span>
            </div>
            <span className="text-[10px] font-mono text-[#8B8B99] shrink-0">
              EXCLUSIVO DE ESTE STRAIK
            </span>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <GothicPanel
              fill="var(--bg-surface)"
              cornerRadius={10}
              contentClassName="p-5 space-y-1.5"
            >
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-bold text-white truncate min-w-0">
                  Plan de {partner.full_name}
                </span>
                <span className="text-[10px] font-mono text-[#FF007F] shrink-0">
                  STRAIK
                </span>
              </div>
              <p className="text-xs sm:text-sm text-[#D1D1DC] leading-relaxed">
                {partnerPlan?.plan_text
                  ? `"${partnerPlan.plan_text}"`
                  : `${partner.full_name} todavía no ha escrito su propuesta de plan para este Straik.`}
              </p>
            </GothicPanel>
            <GothicPanel
              fill="var(--bg-surface)"
              cornerRadius={10}
              contentClassName="p-5 space-y-1.5"
            >
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-bold text-white truncate min-w-0">
                  Tu plan propuesto
                </span>
                <span className="text-[10px] font-mono text-[#00E5FF] shrink-0">TÚ</span>
              </div>
              <p className="text-xs sm:text-sm text-[#D1D1DC] leading-relaxed">
                {ownPlan?.plan_text
                  ? `"${ownPlan.plan_text}"`
                  : 'No escribiste un plan previo para este Straik.'}
              </p>
            </GothicPanel>
          </div>
        </GothicPanel>
      );
    }

    // Etapa 5: Contacto externo para cerrar el recorrido y continuar fuera de la app
    const partnerChannels = formatExternalContactChannels(
      partnerUnlockedRewards?.external_contacts ?? null
    );
    const ownChannels = formatExternalContactChannels(
      currentProfile?.external_contacts
    );

    return (
      <GothicPanel
        fill="var(--bg-primary)"
        stroke="var(--accent-cyan)"
        glow="cyan-soft"
        contentClassName="p-6 space-y-3"
      >
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2 text-xs font-bold text-[#00E5FF] min-w-0">
            <Link2 className="w-4 h-4 shrink-0" />
            <span>
              Desbloqueo Etapa 5 · Contacto externo para seguir fuera de la app
            </span>
          </div>
          <span className="text-[10px] font-mono text-[#00E5FF] shrink-0">
            CIERRE DEL RECORRIDO
          </span>
        </div>

        <p className="text-xs text-[#8B8B99] leading-relaxed">
          Al completar las 5 etapas, se revelan vuestros canales de contacto externos para coordinar el encuentro fuera de StraikFail.
        </p>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          {[
            {
              label: `Contacto de ${partner.full_name}`,
              badge: 'STRAIK',
              channels: partnerChannels,
              isMe: false,
            },
            {
              label: 'Tus canales visibles',
              badge: 'TU PERFIL',
              channels: ownChannels,
              isMe: true,
            },
          ].map((block) => (
            <GothicPanel
              key={`unlock-s5-${block.badge}`}
              fill="var(--bg-surface)"
              cornerRadius={10}
              contentClassName="p-5 space-y-2.5"
            >
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-bold text-white truncate min-w-0">
                  {block.label}
                </span>
                <span
                  className={`text-[10px] font-mono shrink-0 ${
                    block.isMe ? 'text-[#00E5FF]' : 'text-[#FF007F]'
                  }`}
                >
                  {block.badge}
                </span>
              </div>

              {block.channels.length > 0 ? (
                <div className="space-y-2">
                  {block.channels.map((ch) => {
                    const copyId = `${block.badge}-${ch.key}`;
                    const isCopied = copiedKey === copyId;
                    return (
                      <GothicPanel
                        key={copyId}
                        fill="var(--bg-primary)"
                        cornerRadius={8}
                        contentClassName="px-4 py-3 flex items-center justify-between gap-2"
                      >
                        <div className="min-w-0">
                          <p className="text-[10px] font-mono uppercase tracking-wider text-[#8B8B99]">
                            {ch.platformLabel}
                          </p>
                          <p className="text-xs font-semibold text-white truncate">
                            {ch.displayValue}
                          </p>
                        </div>
                        <div className="flex items-center gap-1.5 shrink-0">
                          <GothicIconButton
                            size="sm"
                            onClick={() =>
                              void handleCopyContact(copyId, ch.displayValue)
                            }
                            title={`Copiar ${ch.platformLabel}`}
                            aria-label={`Copiar ${ch.platformLabel}`}
                          >
                            {isCopied ? (
                              <Check className="w-3.5 h-3.5 text-emerald-400" />
                            ) : (
                              <Copy className="w-3.5 h-3.5" />
                            )}
                          </GothicIconButton>
                          {ch.href && (
                            <GothicFrame
                              variant="naveta"
                              fill="var(--accent-cyan)"
                              stroke="var(--accent-cyan)"
                              strokeWidth={1}
                              tip={7}
                              sagita={1.5}
                              className="gothic-interactive gothic-btn-primary gothic-transition shrink-0"
                              contentClassName="flex items-center"
                            >
                              <a
                                href={ch.href}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="min-h-[32px] px-[18px] py-1 text-[#0F0F13] font-bold text-[11px] leading-none whitespace-nowrap flex items-center gap-1"
                              >
                                <span>Abrir</span>
                                <ExternalLink className="w-3 h-3 shrink-0" />
                              </a>
                            </GothicFrame>
                          )}
                        </div>
                      </GothicPanel>
                    );
                  })}
                </div>
              ) : (
                <div className="space-y-2 text-xs text-[#8B8B99]">
                  <p>
                    {block.isMe
                      ? 'Aún no has configurado enlaces o canales externos (Instagram, WhatsApp, Telegram u otro).'
                      : `${partner.full_name} aún no ha añadido sus enlaces de contacto externo en su perfil.`}
                  </p>
                  {block.isMe && (
                    <GothicButton
                      type="button"
                      variant="surface-cyan"
                      size="xs"
                      onClick={onOpenProfileEditor}
                    >
                      Añadir contactos en mi perfil
                    </GothicButton>
                  )}
                </div>
              )}
            </GothicPanel>
          ))}
        </div>
      </GothicPanel>
    );
  };

  // Modo tarjeta individual (inline al resolver una etapa)
  if (onlyStage) {
    const targetStatus = statuses.find((item) => item.stage === onlyStage);
    if (!targetStatus?.unlocked) return null;
    return renderUnlockedStageCard(onlyStage);
  }

  // Modo bóveda completa persistente por `match_id` (Etapas 1 a 5)
  const unlockedCount = statuses.filter((s) => s.unlocked).length;

  return (
    <GothicPanel
      fill="var(--bg-primary)"
      stroke="var(--accent-cyan)"
      contentClassName="p-6 space-y-4"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="space-y-0.5 min-w-0">
          <h4 className="font-display text-base font-bold text-white flex items-center gap-2">
            <Sparkles className="w-4 h-4 text-[#00E5FF] shrink-0" />
            <span>
              Desbloqueos progresivos de este Straik ({unlockedCount}/5)
            </span>
          </h4>
          {partnerDisciplineSummary && (
            <p className="text-[11px] text-[#8B8B99] truncate">
              {partner.full_name}: {partnerDisciplineSummary}
            </p>
          )}
        </div>
        <span className="text-[11px] font-mono text-[#8B8B99] shrink-0">
          Persistente por conexión
        </span>
      </div>

      <GothicDivider />

      {/* Mapa de estado de los 5 hitos */}
      <div className="grid grid-cols-1 sm:grid-cols-5 gap-2">
        {statuses.map((item) => (
          <GothicPanel
            key={`vault-status-${item.stage}`}
            fill={item.unlocked ? 'var(--bg-surface)' : 'var(--bg-cell-inactive)'}
            stroke={item.unlocked ? 'var(--accent-cyan)' : 'var(--border-subtle)'}
            cornerRadius={6}
            className={item.unlocked ? '' : 'opacity-75'}
            contentClassName="px-3.5 py-3.5 flex items-center justify-between sm:flex-col sm:items-start gap-1"
          >
            <div className="flex items-center gap-1.5">
              {item.unlocked ? (
                <Unlock className="w-3.5 h-3.5 text-[#00E5FF] shrink-0" />
              ) : (
                <Lock className="w-3.5 h-3.5 text-[#8B8B99] shrink-0" />
              )}
              <span className="font-mono text-[10px] font-bold text-[#8B8B99] whitespace-nowrap">
                ETAPA {item.stage}
              </span>
            </div>
            <p className="text-[11px] font-semibold text-white leading-tight">
              {item.label}
            </p>
          </GothicPanel>
        ))}
      </div>

      {unlockedCount === 0 ? (
        <p className="text-xs text-[#8B8B99]">
          Completa cada etapa (con victoria o derrota) para desbloquear progresivamente la foto favorita, la foto de logro, la obra cultural, la propuesta de plan y los contactos externos.
        </p>
      ) : (
        <div className="space-y-3">
          {statuses.map((item) =>
            item.unlocked ? (
              <div key={`vault-card-${item.stage}`}>
                {renderUnlockedStageCard(item.stage)}
              </div>
            ) : (
              <GothicPanel
                key={`vault-locked-${item.stage}`}
                fill="var(--bg-surface)"
                cornerRadius={8}
                className="opacity-75"
                contentClassName="px-5 py-3.5 flex items-center justify-between gap-2 text-xs text-[#8B8B99]"
              >
                <div className="flex items-center gap-2 min-w-0">
                  <Lock className="w-3.5 h-3.5 text-[#8B8B99] shrink-0" />
                  <span className="truncate">
                    <strong className="text-white">Etapa {item.stage}:</strong>{' '}
                    {item.label}
                  </span>
                </div>
                <span className="font-mono text-[10px] shrink-0">
                  Bloqueado hasta completar Etapa {item.stage}
                </span>
              </GothicPanel>
            )
          )}
        </div>
      )}
    </GothicPanel>
  );
};
