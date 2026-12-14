import React from 'react';
import { Flag, Handshake, RotateCcw } from 'lucide-react';
import { GothicFrame } from '../GothicFrame';
import { GothicButton, GothicPanel } from '../GothicPrimitives';

interface MutualForfeitControlProps {
  stageNumber: 1 | 2 | 3;
  currentUserId: string;
  partnerId: string;
  partnerName: string;
  forfeitRequestedBy?: Record<string, boolean>;
  submitting: boolean;
  disabled?: boolean;
  disabledReason?: string;
  onRequestForfeit: (cancel?: boolean) => Promise<void>;
}

/**
 * Control consensuado de cierre anticipado por abandono para partidas de 2 jugadores.
 * Ningún participante puede cerrar ni saltarse una etapa unilateralmente:
 * exige confirmación explícita de ambos participantes sincronizada en servidor.
 */
export const MutualForfeitControl: React.FC<MutualForfeitControlProps> = ({
  stageNumber,
  currentUserId,
  partnerId,
  partnerName,
  forfeitRequestedBy,
  submitting,
  disabled = false,
  disabledReason,
  onRequestForfeit,
}) => {
  const ownRequested = Boolean(forfeitRequestedBy?.[currentUserId]);
  const partnerRequested = Boolean(forfeitRequestedBy?.[partnerId]);
  const nextStage = stageNumber + 1;

  if (partnerRequested && !ownRequested) {
    return (
      <GothicPanel
        fill="rgba(245, 158, 11, 0.12)"
        stroke="rgba(251, 191, 36, 0.55)"
        cornerRadius={10}
        className="w-full"
        contentClassName="px-5 py-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
      >
        <div className="flex items-start gap-2.5 text-xs text-amber-100 min-w-0">
          <Handshake className="w-4 h-4 text-amber-300 shrink-0 mt-0.5" />
          <p className="leading-relaxed">
            <strong className="text-white">{partnerName}</strong> propone cerrar la Etapa {stageNumber} por abandono consensuado para avanzar a la Etapa {nextStage}.
          </p>
        </div>
        <GothicFrame
          as="button"
          type="button"
          disabled={submitting}
          onClick={() => void onRequestForfeit(false)}
          variant="naveta"
          tip={11}
          sagita={2}
          fill="#FBBF24"
          stroke="#FBBF24"
          strokeWidth={1.25}
          className="gothic-interactive gothic-transition inline-flex items-center justify-center whitespace-nowrap shrink-0 cursor-pointer text-[#0F0F13] hover:opacity-90 disabled:opacity-50"
          contentClassName="min-h-[38px] px-[24px] py-1.5 text-xs font-extrabold leading-none flex items-center justify-center"
        >
          Confirmar abandono y avanzar
        </GothicFrame>
      </GothicPanel>
    );
  }

  if (ownRequested && !partnerRequested) {
    return (
      <GothicPanel
        fill="var(--bg-primary)"
        stroke="rgba(251, 191, 36, 0.45)"
        cornerRadius={10}
        className="w-full"
        contentClassName="px-5 py-4 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5"
      >
        <div className="flex items-center gap-2 text-xs text-amber-200 min-w-0">
          <Flag className="w-3.5 h-3.5 text-amber-300 shrink-0" />
          <span>
            Has propuesto abandonar la Etapa {stageNumber}. Esperando confirmación de {partnerName}...
          </span>
        </div>
        <GothicButton
          type="button"
          variant="secondary"
          size="xs"
          disabled={submitting}
          onClick={() => void onRequestForfeit(true)}
          className="shrink-0"
        >
          <RotateCcw className="w-3 h-3" />
          <span>Cancelar solicitud</span>
        </GothicButton>
      </GothicPanel>
    );
  }

  return (
    <GothicButton
      type="button"
      variant="surface-pink"
      size="sm"
      disabled={submitting || disabled}
      onClick={() => void onRequestForfeit(false)}
      title={
        disabled && disabledReason
          ? disabledReason
          : 'Requiere confirmación de ambos participantes para cerrar por abandono y avanzar'
      }
      className="shrink-0"
    >
      Proponer abandono y avanzar
    </GothicButton>
  );
};
