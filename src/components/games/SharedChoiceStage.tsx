import React, { useEffect, useState } from 'react';
import {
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
import { GothicFrame } from '../GothicFrame';
import {
  GothicButton,
  GothicCheckbox,
  GothicPanel,
  GothicRadio,
} from '../GothicPrimitives';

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
        <GothicPanel
          fill="var(--bg-primary)"
          stroke="rgba(255, 0, 127, 0.55)"
          contentClassName="p-6 text-center space-y-4"
        >
          <GothicFrame
            variant="adQuadratum"
            fill="var(--bg-surface)"
            stroke="var(--accent-pink)"
            strokeWidth={1.25}
            className="w-12 h-12 mx-auto"
            contentClassName="w-full h-full p-[18%] flex items-center justify-center"
          >
            <Lock className="w-5 h-5 text-[#FF007F]" />
          </GothicFrame>
          <div className="space-y-1.5">
            <p className="text-[11px] font-mono uppercase tracking-wider text-[#FF007F]">
              Desempate privado bloqueado
            </p>
            <h4 className="font-display text-base sm:text-lg font-bold text-white">
              {partnerPhase2Locked
                ? 'Ambos habéis elegido. Resolviendo el juego ganador...'
                : `Esperando la decisión final de ${partnerName}`}
            </h4>
            {ownChosen && (
              <p className="text-xs text-[#E5E5F0]">
                Tu elección secreta de desempate:{' '}
                <strong className="text-[#00E5FF]">{ownChosen.title}</strong>
              </p>
            )}
            <p className="text-xs text-[#8B8B99] max-w-md mx-auto leading-relaxed">
              Si coincidís en el mismo juego, ese quedará seleccionado. Si elegís juegos distintos, el desempate se resolverá de forma aleatoria en cuanto ambos hayáis votado.
            </p>
          </div>
        </GothicPanel>
      );
    }

    return (
      <div className="space-y-4">
        <GothicPanel
          fill="rgba(255, 0, 127, 0.1)"
          stroke="rgba(255, 0, 127, 0.55)"
          contentClassName="p-6 space-y-2"
        >
          <div className="flex items-center gap-2 text-xs font-bold text-[#FF007F]">
            <Swords className="w-4 h-4 shrink-0" />
            <span>
              ¡Mismo par exacto! Desempate entre vuestras 2 opciones comunes
            </span>
          </div>
          <p className="text-xs text-[#E5E5F0] leading-relaxed">
            Tanto tú como {partnerName} elegisteis exactamente el mismo par de juegos. Selecciona ahora en secreto{' '}
            <strong className="text-white">1 de estas 2 opciones</strong>. Si coincidís, gana esa; si elegís distinto, se decidirá de forma aleatoria entre ambas.
          </p>
          {partnerPhase2Locked && (
            <p className="text-[11px] font-semibold text-[#6EE7B7]">
              {partnerName} ya bloqueó su voto secreto de desempate.
            </p>
          )}
        </GothicPanel>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          {tiedGames.map((game) => {
            const isSelected = tiebreakDraft === game.id;
            return (
              <GothicPanel
                key={game.id}
                fill={isSelected ? 'rgba(255, 0, 127, 0.12)' : 'var(--bg-primary)'}
                stroke={isSelected ? 'var(--accent-pink)' : 'var(--border-subtle)'}
                glow={isSelected ? 'pink-soft' : 'none'}
                cornerRadius={12}
                className="gothic-interactive gothic-transition"
                contentClassName="p-0 h-full"
              >
                <button
                  type="button"
                  disabled={submitting}
                  onClick={() => setTiebreakDraft(game.id)}
                  className="w-full h-full text-left p-5 cursor-pointer space-y-2 focus-visible:outline-2 focus-visible:outline-[#00E5FF]"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-mono text-[10px] font-bold text-[#8B8B99]">
                      {game.code}
                    </span>
                    <GothicRadio decorative checked={isSelected} size={20} />
                  </div>
                  <p className="text-sm font-bold text-white">{game.title}</p>
                  <p className="text-xs text-[#8B8B99] leading-relaxed">
                    {game.description}
                  </p>
                </button>
              </GothicPanel>
            );
          })}
        </div>

        <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
          <div className="flex items-center gap-2 text-[11px] text-[#8B8B99]">
            <Dices className="w-4 h-4 text-[#00E5FF] shrink-0" />
            <span>Desempate 1 de 2 · Privado hasta que ambos confirméis</span>
          </div>
          <GothicButton
            type="button"
            variant="destructive"
            size="md"
            glow="pink-strong"
            disabled={submitting || !tiebreakDraft}
            onClick={handleConfirmPhase2}
          >
            <Lock className="w-3.5 h-3.5" />
            <span>Confirmar voto de desempate</span>
          </GothicButton>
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
      <GothicPanel
        fill="var(--bg-primary)"
        stroke="rgba(0, 229, 255, 0.45)"
        contentClassName="p-6 text-center space-y-4"
      >
        <GothicFrame
          variant="adQuadratum"
          fill="var(--bg-surface)"
          stroke="var(--accent-cyan)"
          strokeWidth={1.25}
          className="w-12 h-12 mx-auto"
          contentClassName="w-full h-full p-[18%] flex items-center justify-center"
        >
          <Lock className="w-5 h-5 text-[#00E5FF]" />
        </GothicFrame>
        <div className="space-y-1.5">
          <h4 className="font-display text-base sm:text-lg font-bold text-white">
            Tus 2 juegos están bloqueados en secreto
          </h4>
          {lockedGames.length === 2 && (
            <p className="text-xs text-[#E5E5F0]">
              Tu par secreto:{' '}
              <strong className="text-[#00E5FF]">{lockedGames[0].title}</strong>{' '}
              y{' '}
              <strong className="text-[#00E5FF]">{lockedGames[1].title}</strong>
            </p>
          )}
          <p className="text-xs text-[#8B8B99] max-w-md mx-auto leading-relaxed">
            {partnerPhase1Locked
              ? `Ambos habéis enviado vuestro par en la Etapa ${stageNumber}. Comprobando coincidencias...`
              : `${partnerName} no puede ver tus 2 juegos elegidos. Para proteger vuestros secretos y desbloqueos, la etapa se resolverá automáticamente en cuanto ${partnerName} confirme también su par.`}
          </p>
        </div>
      </GothicPanel>
    );
  }

  // ============================================================================
  // FASE 1: SELECCIONAR EN SECRETO 2 DE LOS 3 JUEGOS
  // ============================================================================
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="min-w-0">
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
            <GothicPanel
              key={game.id}
              fill={isSelected ? 'rgba(0, 229, 255, 0.12)' : 'var(--bg-primary)'}
              stroke={isSelected ? 'var(--accent-cyan)' : 'var(--border-subtle)'}
              glow={isSelected ? 'cyan-soft' : 'none'}
              cornerRadius={12}
              className="gothic-interactive gothic-transition"
              contentClassName="p-0 h-full"
            >
              <button
                type="button"
                disabled={submitting}
                onClick={() => handleTogglePhase1Game(game.id)}
                className="w-full h-full text-left p-5 cursor-pointer flex flex-col justify-between gap-3 focus-visible:outline-2 focus-visible:outline-[#00E5FF]"
              >
                <div className="space-y-2">
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-mono text-[10px] font-bold text-[#8B8B99]">
                      {game.code}
                    </span>
                    <GothicCheckbox decorative checked={isSelected} size={20} />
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
            </GothicPanel>
          );
        })}
      </div>

      <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
        <p className="text-[11px] text-[#8B8B99]">
          Ambos debéis bloquear vuestros 2 juegos en secreto para resolver la Etapa {stageNumber}.
        </p>

        <GothicButton
          type="button"
          variant="primary"
          size="md"
          disabled={submitting || selectedPairDraft.length !== 2}
          onClick={handleConfirmPhase1}
        >
          <Sparkles className="w-3.5 h-3.5" />
          <span>Confirmar mis 2 juegos en secreto</span>
        </GothicButton>
      </div>
    </div>
  );
};
