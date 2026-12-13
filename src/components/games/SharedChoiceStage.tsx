import React, { useEffect, useState } from 'react';
import {
  Check,
  Dices,
  Lock,
  Sparkles,
  Swords,
} from 'lucide-react';
import {
  SHARED_CHOICE_GAMES,
  SharedChoiceGameId,
  SharedChoiceGameState,
  canonicalizeGamePair,
  getSharedChoiceGameById,
} from '../../lib/sharedChoiceEngine';

interface SharedChoiceStageProps {
  stageNumber: 4 | 5;
  gameState: SharedChoiceGameState;
  currentUserId: string;
  partnerId: string;
  partnerName: string;
  ownSavedPair?: [SharedChoiceGameId, SharedChoiceGameId] | null;
  ownSavedTiebreakPick?: SharedChoiceGameId | null;
  submitting: boolean;
  onSubmitPhase1Pair: (
    pair: [SharedChoiceGameId, SharedChoiceGameId]
  ) => Promise<void> | void;
  onSubmitPhase2Tiebreak: (pick: SharedChoiceGameId) => Promise<void> | void;
  onResolveWithoutWaiting: () => Promise<void> | void;
  onCloseWithoutMatch: () => Promise<void> | void;
}

export const SharedChoiceStage: React.FC<SharedChoiceStageProps> = ({
  stageNumber,
  gameState,
  currentUserId,
  partnerId,
  partnerName,
  ownSavedPair,
  ownSavedTiebreakPick,
  submitting,
  onSubmitPhase1Pair,
  onSubmitPhase2Tiebreak,
  onResolveWithoutWaiting,
  onCloseWithoutMatch,
}) => {
  const [selectedPairDraft, setSelectedPairDraft] = useState<
    SharedChoiceGameId[]
  >(() => (ownSavedPair ? [...ownSavedPair] : []));
  const [tiebreakDraft, setTiebreakDraft] = useState<SharedChoiceGameId | null>(
    () => ownSavedTiebreakPick ?? null
  );

  // Sincronizar selección local si cambia la etapa o se restauran secretos guardados
  useEffect(() => {
    if (ownSavedPair && ownSavedPair.length === 2) {
      setSelectedPairDraft([...ownSavedPair]);
    } else if (!gameState.phase1SubmittedBy[currentUserId]) {
      setSelectedPairDraft([]);
    }
  }, [stageNumber, ownSavedPair, gameState.phase1SubmittedBy, currentUserId]);

  useEffect(() => {
    if (ownSavedTiebreakPick) {
      setTiebreakDraft(ownSavedTiebreakPick);
    } else if (!gameState.phase2SubmittedBy[currentUserId]) {
      setTiebreakDraft(null);
    }
  }, [
    stageNumber,
    ownSavedTiebreakPick,
    gameState.phase2SubmittedBy,
    currentUserId,
  ]);

  const ownPhase1Locked = Boolean(gameState.phase1SubmittedBy[currentUserId]);
  const partnerPhase1Locked = Boolean(gameState.phase1SubmittedBy[partnerId]);
  const ownPhase2Locked = Boolean(gameState.phase2SubmittedBy[currentUserId]);
  const partnerPhase2Locked = Boolean(gameState.phase2SubmittedBy[partnerId]);

  const handleTogglePhase1Game = (gameId: SharedChoiceGameId) => {
    if (ownPhase1Locked || submitting) return;
    setSelectedPairDraft((prev) => {
      if (prev.includes(gameId)) {
        return prev.filter((item) => item !== gameId);
      }
      if (prev.length >= 2) {
        return [prev[1], gameId];
      }
      return [...prev, gameId];
    });
  };

  const handleConfirmPhase1 = () => {
    if (selectedPairDraft.length !== 2 || submitting) return;
    const canonical = canonicalizeGamePair(
      selectedPairDraft[0],
      selectedPairDraft[1]
    );
    void onSubmitPhase1Pair(canonical);
  };

  const handleConfirmPhase2 = () => {
    if (!tiebreakDraft || submitting) return;
    void onSubmitPhase2Tiebreak(tiebreakDraft);
  };

  // ============================================================================
  // FASE 2: SEGUNDA ELECCIÓN DE DESEMPATE (CUANDO AMBOS ELIGIERON EL MISMO PAR)
  // ============================================================================
  if (gameState.phase === 'tiebreak_one' && gameState.tiedPair) {
    const tiedGames = gameState.tiedPair
      .map((id) => getSharedChoiceGameById(id))
      .filter((item): item is NonNullable<typeof item> => Boolean(item));

    if (ownPhase2Locked) {
      const ownChosen = getSharedChoiceGameById(ownSavedTiebreakPick);
      return (
        <div className="bg-[#0F0F13] border border-[#FF007F]/50 rounded-2xl p-6 text-center space-y-4">
          <div className="w-12 h-12 rounded-full bg-[#1A1A24] border border-[#FF007F] flex items-center justify-center mx-auto">
            <Lock className="w-5 h-5 text-[#FF007F]" />
          </div>
          <div className="space-y-1.5">
            <p className="text-[11px] font-mono uppercase tracking-wider text-[#FF007F]">
              Desempate privado bloqueado
            </p>
            <h4 className="text-sm sm:text-base font-bold text-white">
              {partnerPhase2Locked
                ? 'Ambos habéis elegido. Resolviendo el juego ganador...'
                : `Esperando la decisión final de ${partnerName}`}
            </h4>
            {ownChosen && (
              <p className="text-xs text-[#D1D1DC]">
                Tu elección secreta de desempate:{' '}
                <strong className="text-[#00E5FF]">{ownChosen.title}</strong>
              </p>
            )}
            <p className="text-xs text-[#8B8B99] max-w-md mx-auto leading-relaxed">
              Si coincidís en el mismo juego, ese quedará seleccionado. Si elegís juegos distintos, el sistema desempatará de forma aleatoria reproducible entre ambos.
            </p>
          </div>
          <div className="flex flex-wrap items-center justify-center gap-2.5 pt-2">
            <button
              type="button"
              disabled={submitting}
              onClick={() => void onResolveWithoutWaiting()}
              className="min-h-[42px] px-5 py-2 rounded-full bg-[#00E5FF] text-[#0F0F13] font-bold text-xs cursor-pointer hover:opacity-90 transition-opacity disabled:opacity-50"
            >
              Resolver ahora sin esperar
            </button>
          </div>
        </div>
      );
    }

    return (
      <div className="space-y-4">
        <div className="rounded-2xl bg-[#FF007F]/10 border border-[#FF007F]/50 p-4 space-y-2">
          <div className="flex items-center gap-2 text-xs font-bold text-[#FF007F]">
            <Swords className="w-4 h-4 shrink-0" />
            <span>
              ¡Mismo par exacto! Desempate entre vuestras 2 opciones comunes
            </span>
          </div>
          <p className="text-xs text-[#D1D1DC] leading-relaxed">
            Tanto tú como {partnerName} elegisteis exactamente el mismo par de juegos. Selecciona ahora en secreto{' '}
            <strong className="text-white">1 de estas 2 opciones</strong>. Si coincidís, gana esa; si elegís distinto, el sistema sorteará de forma reproducible entre ambas.
          </p>
          {partnerPhase2Locked && (
            <p className="text-[11px] font-semibold text-emerald-300">
              {partnerName} ya bloqueó su voto secreto de desempate.
            </p>
          )}
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          {tiedGames.map((game) => {
            const isSelected = tiebreakDraft === game.id;
            return (
              <button
                key={game.id}
                type="button"
                disabled={submitting}
                onClick={() => setTiebreakDraft(game.id)}
                className={`text-left p-4 rounded-2xl border transition-all cursor-pointer space-y-2 ${
                  isSelected
                    ? 'bg-[#FF007F]/12 border-[#FF007F] shadow-[0_0_22px_rgba(255,0,127,0.22)]'
                    : 'bg-[#0F0F13] border-[#2A2A35] hover:border-[#FF007F]/60'
                }`}
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="font-mono text-[10px] font-bold text-[#8B8B99]">
                    {game.code}
                  </span>
                  <span
                    className={`w-5 h-5 rounded-full border flex items-center justify-center ${
                      isSelected
                        ? 'bg-[#FF007F] border-[#FF007F] text-white'
                        : 'border-[#2A2A35] text-transparent'
                    }`}
                  >
                    <Check className="w-3 h-3" />
                  </span>
                </div>
                <p className="text-sm font-bold text-white">{game.title}</p>
                <p className="text-xs text-[#8B8B99] leading-relaxed">
                  {game.description}
                </p>
              </button>
            );
          })}
        </div>

        <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
          <div className="flex items-center gap-2 text-[11px] text-[#8B8B99]">
            <Dices className="w-4 h-4 text-[#00E5FF] shrink-0" />
            <span>Desempate 1 de 2 · Privado hasta que ambos confirméis</span>
          </div>
          <button
            type="button"
            disabled={submitting || !tiebreakDraft}
            onClick={handleConfirmPhase2}
            className="min-h-[44px] px-6 py-2.5 rounded-full bg-[#FF007F] text-white font-extrabold text-xs flex items-center gap-2 cursor-pointer shadow-[0_0_20px_rgba(255,0,127,0.35)] hover:opacity-95 transition-opacity disabled:opacity-45"
          >
            <Lock className="w-3.5 h-3.5" />
            <span>Confirmar voto de desempate</span>
          </button>
        </div>
      </div>
    );
  }

  // ============================================================================
  // FASE 1: ESPERA TRAS BLOQUEAR EL PAR DE 2 JUEGOS
  // ============================================================================
  if (ownPhase1Locked) {
    const lockedGames = (ownSavedPair || [])
      .map((id) => getSharedChoiceGameById(id))
      .filter((item): item is NonNullable<typeof item> => Boolean(item));

    return (
      <div className="bg-[#0F0F13] border border-[#00E5FF]/40 rounded-2xl p-6 text-center space-y-4">
        <div className="w-12 h-12 rounded-full bg-[#1A1A24] border border-[#00E5FF] flex items-center justify-center mx-auto">
          <Lock className="w-5 h-5 text-[#00E5FF]" />
        </div>
        <div className="space-y-1.5">
          <h4 className="text-sm sm:text-base font-bold text-white">
            Tus 2 juegos están bloqueados en secreto
          </h4>
          {lockedGames.length === 2 && (
            <p className="text-xs text-[#D1D1DC]">
              Tu par secreto:{' '}
              <strong className="text-[#00E5FF]">{lockedGames[0].title}</strong>{' '}
              y{' '}
              <strong className="text-[#00E5FF]">{lockedGames[1].title}</strong>
            </p>
          )}
          <p className="text-xs text-[#8B8B99] max-w-md mx-auto leading-relaxed">
            {partnerPhase1Locked
              ? `Ambos habéis enviado vuestro par en la Etapa ${stageNumber}. Comparando coincidencias en tiempo real...`
              : `${partnerName} no puede ver tus 2 juegos elegidos. Cuando envíe su par, si tenéis 1 coincidencia se elegirá automáticamente; si coinciden los 2, pasaréis al desempate.`}
          </p>
        </div>
        <div className="flex flex-wrap items-center justify-center gap-2.5 pt-2">
          <button
            type="button"
            disabled={submitting}
            onClick={() => void onResolveWithoutWaiting()}
            className="min-h-[42px] px-5 py-2 rounded-full bg-[#00E5FF] text-[#0F0F13] font-bold text-xs cursor-pointer hover:opacity-90 transition-opacity disabled:opacity-50"
          >
            Resolver ahora sin esperar
          </button>
          <button
            type="button"
            disabled={submitting}
            onClick={() => void onCloseWithoutMatch()}
            className="min-h-[42px] px-4 py-2 rounded-full bg-[#1A1A24] border border-[#FF007F]/60 text-[#FF007F] hover:bg-[#FF007F] hover:text-white font-semibold text-xs transition-colors cursor-pointer disabled:opacity-50"
          >
            {stageNumber === 5
              ? 'Cerrar Etapa 5 y finalizar'
              : 'Cerrar sin bloqueo y pasar a Etapa 5'}
          </button>
        </div>
      </div>
    );
  }

  // ============================================================================
  // FASE 1: SELECCIONAR EN SECRETO 2 DE LOS 3 JUEGOS
  // ============================================================================
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <p className="text-sm font-bold text-white">
            Elige en secreto 2 de los 3 minijuegos
          </p>
          <p className="text-xs text-[#8B8B99] mt-0.5">
            Al elegir 2 sobre 3, siempre habrá al menos un juego en común con {partnerName}. Si coincidís en los mismos 2, abriréis un desempate entre ambos.
          </p>
        </div>
        <span className="font-mono text-xs font-bold text-[#00E5FF] shrink-0">
          {selectedPairDraft.length}/2 seleccionados
        </span>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
        {SHARED_CHOICE_GAMES.map((game) => {
          const isSelected = selectedPairDraft.includes(game.id);
          return (
            <button
              key={game.id}
              type="button"
              disabled={submitting}
              onClick={() => handleTogglePhase1Game(game.id)}
              className={`text-left p-4 rounded-2xl border transition-all cursor-pointer flex flex-col justify-between gap-3 ${
                isSelected
                  ? 'bg-[#00E5FF]/12 border-[#00E5FF] shadow-[0_0_20px_rgba(0,229,255,0.2)]'
                  : 'bg-[#0F0F13] border-[#2A2A35] hover:border-[#00E5FF]/60'
              }`}
            >
              <div className="space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <span className="font-mono text-[10px] font-bold text-[#8B8B99]">
                    {game.code}
                  </span>
                  <span
                    className={`w-5 h-5 rounded-full border flex items-center justify-center transition-colors ${
                      isSelected
                        ? 'bg-[#00E5FF] border-[#00E5FF] text-[#0F0F13]'
                        : 'border-[#2A2A35] text-transparent'
                    }`}
                  >
                    <Check className="w-3 h-3" />
                  </span>
                </div>
                <p className="text-sm font-bold text-white leading-snug">
                  {game.title}
                </p>
                <p className="text-xs text-[#8B8B99] leading-relaxed">
                  {game.description}
                </p>
              </div>
              <span
                className={`text-[11px] font-mono font-bold ${
                  isSelected ? 'text-[#00E5FF]' : 'text-[#8B8B99]'
                }`}
              >
                {isSelected ? 'Seleccionado' : 'Pulsa para elegir'}
              </span>
            </button>
          );
        })}
      </div>

      <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
        <button
          type="button"
          disabled={submitting}
          onClick={() => void onCloseWithoutMatch()}
          className="min-h-[42px] px-4 py-2 rounded-full bg-[#0F0F13] border border-[#FF007F]/50 text-[#FF007F] hover:bg-[#FF007F] hover:text-white text-xs font-semibold transition-colors cursor-pointer disabled:opacity-50"
        >
          {stageNumber === 5
            ? 'Cerrar etapa y finalizar'
            : 'Saltar sin bloqueo a Etapa 5'}
        </button>

        <button
          type="button"
          disabled={submitting || selectedPairDraft.length !== 2}
          onClick={handleConfirmPhase1}
          className="min-h-[44px] px-6 py-2.5 rounded-full bg-[#00E5FF] text-[#0F0F13] font-extrabold text-xs flex items-center gap-2 cursor-pointer shadow-[0_0_18px_rgba(0,229,255,0.35)] hover:opacity-95 transition-opacity disabled:opacity-45"
        >
          <Sparkles className="w-3.5 h-3.5" />
          <span>Confirmar mis 2 juegos en secreto</span>
        </button>
      </div>
    </div>
  );
};
