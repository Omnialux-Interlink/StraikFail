import React from 'react';
import { Flag, Handshake, RotateCcw } from 'lucide-react';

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
      <div className="w-full rounded-xl bg-amber-500/12 border border-amber-400/50 px-3.5 py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="flex items-start gap-2.5 text-xs text-amber-100">
          <Handshake className="w-4 h-4 text-amber-300 shrink-0 mt-0.5" />
          <p className="leading-relaxed">
            <strong className="text-white">{partnerName}</strong> propone cerrar la Etapa {stageNumber} por abandono consensuado para avanzar a la Etapa {nextStage}.
          </p>
        </div>
        <button
          type="button"
          disabled={submitting}
          onClick={() => void onRequestForfeit(false)}
          className="min-h-[38px] px-4 py-1.5 rounded-full bg-amber-400 text-[#0F0F13] hover:opacity-90 text-xs font-extrabold transition-opacity cursor-pointer whitespace-nowrap shrink-0 disabled:opacity-50"
        >
          Confirmar abandono y avanzar
        </button>
      </div>
    );
  }

  if (ownRequested && !partnerRequested) {
    return (
      <div className="w-full rounded-xl bg-[#0F0F13] border border-amber-400/45 px-3.5 py-2.5 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
        <div className="flex items-center gap-2 text-xs text-amber-200">
          <Flag className="w-3.5 h-3.5 text-amber-300 shrink-0" />
          <span>
            Has propuesto abandonar la Etapa {stageNumber}. Esperando confirmación de {partnerName}...
          </span>
        </div>
        <button
          type="button"
          disabled={submitting}
          onClick={() => void onRequestForfeit(true)}
          className="min-h-[34px] px-3.5 py-1 rounded-full bg-[#1A1A24] border border-[#2A2A35] hover:border-amber-300/60 text-xs font-semibold text-[#D1D1DC] hover:text-white flex items-center justify-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap shrink-0 disabled:opacity-50"
        >
          <RotateCcw className="w-3 h-3" />
          <span>Cancelar solicitud</span>
        </button>
      </div>
    );
  }

  return (
    <button
      type="button"
      disabled={submitting || disabled}
      onClick={() => void onRequestForfeit(false)}
      title={
        disabled && disabledReason
          ? disabledReason
          : 'Requiere confirmación de ambos participantes para cerrar por abandono y avanzar'
      }
      className="min-h-[38px] px-4 py-1.5 rounded-full bg-[#0F0F13] border border-[#FF007F]/50 text-[#FF007F] hover:bg-[#FF007F] hover:text-white text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap shrink-0 disabled:opacity-45 disabled:cursor-not-allowed"
    >
      Proponer abandono y avanzar
    </button>
  );
};
