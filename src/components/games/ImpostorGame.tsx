import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowRight,
  Check,
  CheckCircle2,
  ExternalLink,
  Eye,
  EyeOff,
  History,
  Info,
  Lock,
  Send,
  ShieldAlert,
  ShieldCheck,
  Skull,
  Sparkles,
  User,
  X,
  XCircle,
} from 'lucide-react';
import {
  IMPOSTOR_CHARACTERS_CATALOG,
  ImpostorCharacterEntry,
  getImpostorCharacterById,
} from '../../data/impostorCharactersCatalog';
import {
  ASSOCIATION_WORDS_CATALOG,
  formatAssociationWord,
} from '../../data/associationWordsCatalog';
import {
  IMPOSTOR_WORDS_PER_TURN,
  IMPOSTOR_WORDS_TO_SELECT,
  ImpostorGameState,
  ImpostorPrivatePlayerState,
  advanceToImpostorTurn2,
  applyImpostorCharacterGuess,
  applyImpostorTurnResolution,
  applyImpostorWordsSelection,
  computeCharacterCommitment,
  computeImpostorScore,
  recordChosenWordsInPrivateState,
  resolveVisibleImpostorCharacters,
} from '../../lib/impostorGameEngine';

interface ImpostorGameProps {
  gameState: ImpostorGameState;
  privateState: ImpostorPrivatePlayerState;
  currentUserId: string;
  partnerName: string;
  submitting: boolean;
  onPublishWords: (
    nextGameState: ImpostorGameState,
    nextPrivateState: ImpostorPrivatePlayerState
  ) => Promise<void>;
  onSubmitAccusation: (nextGameState: ImpostorGameState) => Promise<void>;
  onResolveTurn: (nextGameState: ImpostorGameState) => Promise<void>;
  onStartTurn2: (nextGameState: ImpostorGameState) => Promise<void>;
  onFinishGame: (params: {
    outcome: 'won' | 'lost';
    summary: string;
    score: number;
    finalGameState: ImpostorGameState;
  }) => Promise<void>;
}

interface CharacterCardProps {
  character: ImpostorCharacterEntry;
  slotIndex: number;
  isSecretAssigned: boolean;
  isSelectedSuspect: boolean;
  isInteractive: boolean;
  onSelect?: () => void;
  onInspect: (character: ImpostorCharacterEntry) => void;
}

const ImpostorCharacterCard: React.FC<CharacterCardProps> = ({
  character,
  slotIndex,
  isSecretAssigned,
  isSelectedSuspect,
  isInteractive,
  onSelect,
  onInspect,
}) => {
  const [loaded, setLoaded] = useState(false);
  const [errored, setErrored] = useState(false);

  useEffect(() => {
    setLoaded(false);
    setErrored(false);
  }, [character.id]);

  return (
    <div
      className={`group relative rounded-xl overflow-hidden bg-[#0F0F13] border transition-all duration-150 flex flex-col ${
        isSecretAssigned
          ? 'border-[#00E5FF] ring-2 ring-[#00E5FF]/50 shadow-[0_0_22px_rgba(0,229,255,0.22)]'
          : isSelectedSuspect
            ? 'border-[#FF007F] ring-2 ring-[#FF007F]/55 shadow-[0_0_22px_rgba(255,0,127,0.25)]'
            : isInteractive
              ? 'border-[#2A2A35] hover:border-[#FF007F]/80'
              : 'border-[#2A2A35]'
      }`}
    >
      <button
        type="button"
        disabled={!isInteractive}
        onClick={isInteractive ? onSelect : undefined}
        className={`relative aspect-[3/4] w-full overflow-hidden bg-[#14141C] text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#00E5FF] ${
          isInteractive ? 'cursor-pointer' : 'cursor-default'
        }`}
        aria-label={
          isInteractive
            ? `Acusar a ${character.name}`
            : `Sospechoso ${slotIndex + 1}: ${character.name}`
        }
      >
        {!loaded && !errored && (
          <div className="absolute inset-0 bg-[#1A1A24] animate-pulse flex items-center justify-center">
            <User className="w-6 h-6 text-[#2A2A35]" />
          </div>
        )}

        {!errored ? (
          <img
            src={character.imageUrl}
            alt={character.alt}
            loading="lazy"
            decoding="async"
            referrerPolicy="no-referrer"
            onLoad={() => setLoaded(true)}
            onError={() => setErrored(true)}
            className={`w-full h-full object-cover object-top transition-transform duration-200 ${
              loaded ? 'opacity-100' : 'opacity-0'
            } ${isInteractive ? 'group-hover:scale-[1.03]' : ''}`}
          />
        ) : (
          <div className="w-full h-full p-3 flex flex-col items-center justify-center text-center bg-gradient-to-b from-[#1A1A24] to-[#0F0F13] gap-1.5">
            <User className="w-6 h-6 text-[#8B8B99]" />
            <p className="text-xs font-bold text-white leading-snug">
              {character.name}
            </p>
            <p className="text-[10px] text-[#8B8B99]">
              {character.eraOrOrigin}
            </p>
          </div>
        )}

        {/* Scrim de contraste medido para legibilidad del nombre */}
        <div className="pointer-events-none absolute inset-x-0 bottom-0 bg-gradient-to-t from-black/92 via-black/60 to-transparent pt-10 pb-2.5 px-2.5">
          <p className="text-xs font-bold text-white leading-tight line-clamp-2">
            {character.name}
          </p>
          <p className="text-[10px] text-[#D1D1DC]/85 mt-0.5 truncate">
            #{slotIndex + 1} · {character.eraOrOrigin}
          </p>
        </div>

        {/* Marcador estrictamente privado para el emisor en su turno */}
        {isSecretAssigned && (
          <div className="pointer-events-none absolute top-2 left-2 right-10 flex items-center gap-1 px-2 py-1 rounded-lg bg-[#0F0F13]/92 border border-[#00E5FF] text-[#00E5FF] text-[10px] font-bold shadow-lg">
            <Skull className="w-3 h-3 shrink-0" />
            <span className="truncate">Tu asesino secreto</span>
          </div>
        )}

        {/* Marcador del adivinador cuando señala un sospechoso antes de confirmar */}
        {isSelectedSuspect && !isSecretAssigned && (
          <div className="pointer-events-none absolute top-2 left-2 right-10 flex items-center gap-1 px-2 py-1 rounded-lg bg-[#0F0F13]/92 border border-[#FF007F] text-[#FF007F] text-[10px] font-bold shadow-lg">
            <Check className="w-3 h-3 shrink-0" />
            <span className="truncate">Acusado</span>
          </div>
        )}
      </button>

      {/* Botón discreto de ficha biográfica y créditos */}
      <button
        type="button"
        onClick={(e) => {
          e.stopPropagation();
          onInspect(character);
        }}
        className="absolute top-2 right-2 w-7 h-7 rounded-lg bg-[#0F0F13]/85 border border-[#2A2A35] hover:border-[#00E5FF] text-[#D1D1DC] hover:text-[#00E5FF] flex items-center justify-center transition-colors cursor-pointer"
        title={`Ficha de ${character.name}`}
        aria-label={`Ver ficha y licencia de ${character.name}`}
      >
        <Info className="w-3.5 h-3.5" />
      </button>
    </div>
  );
};

export const ImpostorGame: React.FC<ImpostorGameProps> = ({
  gameState,
  privateState,
  currentUserId,
  partnerName,
  submitting,
  onPublishWords,
  onSubmitAccusation,
  onResolveTurn,
  onStartTurn2,
  onFinishGame,
}) => {
  const [selectedWords, setSelectedWords] = useState<string[]>([]);
  const [selectedSuspectId, setSelectedSuspectId] = useState<string>('');
  const [hideSecretCard, setHideSecretCard] = useState<boolean>(false);
  const [inspectedCharacter, setInspectedCharacter] =
    useState<ImpostorCharacterEntry | null>(null);
  const autoResolveGuardRef = useRef<string | null>(null);

  const visibleCharacters = useMemo(
    () => resolveVisibleImpostorCharacters(gameState.visibleCharacterIds),
    [gameState.visibleCharacterIds]
  );

  const isClueGiver = gameState.clueGiverId === currentUserId;
  const isGuesser = gameState.guesserId === currentUserId;

  const activeTurnKey = String(gameState.turnNumber);
  const privateTurnAssignment = isClueGiver
    ? privateState.turns[activeTurnKey] || null
    : null;

  const secretCharacter = privateTurnAssignment
    ? getImpostorCharacterById(privateTurnAssignment.secretCharacterId) || null
    : null;

  // Reiniciar selecciones locales al cambiar de turno o fase
  useEffect(() => {
    setSelectedWords([]);
    setSelectedSuspectId('');
    setHideSecretCard(false);
  }, [gameState.turnNumber, gameState.turnStep]);

  // Revelación automática instantánea por el emisor cuando el compañero acusa en vivo
  useEffect(() => {
    if (
      gameState.turnStep !== 'confirm_reveal' ||
      !isClueGiver ||
      !privateTurnAssignment ||
      !gameState.guessedCharacterId ||
      submitting
    ) {
      return;
    }

    const guardKey = `${gameState.turnNumber}:${gameState.guessedCharacterId}`;
    if (autoResolveGuardRef.current === guardKey) {
      return;
    }
    autoResolveGuardRef.current = guardKey;

    const resolvedState = applyImpostorTurnResolution(
      gameState,
      privateTurnAssignment.secretCharacterId
    );

    if (resolvedState.turnStep === 'finished') {
      const outcome: 'won' | 'lost' =
        resolvedState.outcome === 'won' ? 'won' : 'lost';
      const score = computeImpostorScore(
        resolvedState.hitsCount,
        resolvedState.completedTurns.length
      );
      void onFinishGame({
        outcome,
        summary:
          resolvedState.finishReason ||
          `Turnos completados: ${resolvedState.hitsCount} de ${resolvedState.totalTurns} personajes desenmascarados.`,
        score,
        finalGameState: resolvedState,
      });
    } else {
      void onResolveTurn(resolvedState);
    }
  }, [
    gameState,
    isClueGiver,
    privateTurnAssignment,
    submitting,
    onFinishGame,
    onResolveTurn,
  ]);

  const handleToggleWord = (word: string) => {
    if (submitting) return;
    setSelectedWords((prev) => {
      if (prev.includes(word)) {
        return prev.filter((w) => w !== word);
      }
      if (prev.length >= IMPOSTOR_WORDS_TO_SELECT) {
        return [prev[1], word];
      }
      return [...prev, word];
    });
  };

  const handleSendTwoWords = async () => {
    if (
      !isClueGiver ||
      gameState.turnStep !== 'choose_words' ||
      selectedWords.length !== IMPOSTOR_WORDS_TO_SELECT ||
      !privateTurnAssignment ||
      submitting
    ) {
      return;
    }

    const pair: [string, string] = [selectedWords[0], selectedWords[1]];
    const commitment = computeCharacterCommitment(
      gameState.seed,
      gameState.turnNumber,
      privateTurnAssignment.secretCharacterId,
      privateTurnAssignment.nonce
    );

    const nextGameState = applyImpostorWordsSelection(
      gameState,
      pair,
      commitment
    );
    const nextPrivateState = recordChosenWordsInPrivateState(
      privateState,
      gameState.turnNumber,
      pair
    );

    await onPublishWords(nextGameState, nextPrivateState);
  };

  const handleConfirmAccusation = async () => {
    if (
      !isGuesser ||
      gameState.turnStep !== 'guess_character' ||
      !selectedSuspectId ||
      submitting
    ) {
      return;
    }

    const nextGameState = applyImpostorCharacterGuess(
      gameState,
      selectedSuspectId
    );
    await onSubmitAccusation(nextGameState);
  };

  const handleManualResolve = async () => {
    if (
      !isClueGiver ||
      gameState.turnStep !== 'confirm_reveal' ||
      !privateTurnAssignment ||
      submitting
    ) {
      return;
    }

    const resolvedState = applyImpostorTurnResolution(
      gameState,
      privateTurnAssignment.secretCharacterId
    );

    if (resolvedState.turnStep === 'finished') {
      const outcome: 'won' | 'lost' =
        resolvedState.outcome === 'won' ? 'won' : 'lost';
      const score = computeImpostorScore(
        resolvedState.hitsCount,
        resolvedState.completedTurns.length
      );
      await onFinishGame({
        outcome,
        summary:
          resolvedState.finishReason ||
          `Turnos completados: ${resolvedState.hitsCount} de ${resolvedState.totalTurns} personajes desenmascarados.`,
        score,
        finalGameState: resolvedState,
      });
    } else {
      await onResolveTurn(resolvedState);
    }
  };

  const handleProceedToTurn2 = async () => {
    if (gameState.turnStep !== 'turn_summary' || submitting) return;
    const nextState = advanceToImpostorTurn2(gameState);
    await onStartTurn2(nextState);
  };

  const handleConcedeDefeat = async () => {
    if (submitting) return;
    const finalGameState: ImpostorGameState = {
      ...gameState,
      turnStep: 'finished',
      outcome: 'lost',
      finishReason: `Partida cerrada anticipadamente (${gameState.hitsCount} de ${gameState.totalTurns} desenmascarados). El recorrido avanza a la Etapa 4 sin bloqueo.`,
    };
    await onFinishGame({
      outcome: 'lost',
      summary: finalGameState.finishReason || 'Partida cerrada como derrota.',
      score: computeImpostorScore(
        gameState.hitsCount,
        gameState.completedTurns.length
      ),
      finalGameState,
    });
  };

  const lastCompletedTurn =
    gameState.completedTurns.length > 0
      ? gameState.completedTurns[gameState.completedTurns.length - 1]
      : null;

  const lastSecretChar = lastCompletedTurn
    ? getImpostorCharacterById(lastCompletedTurn.secretCharacterId) || null
    : null;
  const lastGuessedChar = lastCompletedTurn
    ? getImpostorCharacterById(lastCompletedTurn.guessedCharacterId) || null
    : null;

  return (
    <div className="space-y-5">
      {/* Cabecera de turno y progreso (sin píldoras decorativas) */}
      <div className="bg-[#0F0F13] border border-[#2A2A35] rounded-2xl p-4 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="space-y-0.5">
            <h3 className="text-sm sm:text-base font-bold text-white">
              Turno {gameState.turnNumber} de {gameState.totalTurns} ·{' '}
              {isClueGiver
                ? `Avisa a ${partnerName} con 2 palabras`
                : `Descubre qué personaje quiere matarte`}
            </h3>
            <p className="text-xs text-[#8B8B99] tabular-nums">
              {gameState.hitsCount}/{gameState.totalTurns} desenmascarados ·{' '}
              {visibleCharacters.length} figuras visibles (de{' '}
              {IMPOSTOR_CHARACTERS_CATALOG.length}) · {IMPOSTOR_WORDS_PER_TURN}{' '}
              palabras aleatorias por turno (catálogo de{' '}
              {ASSOCIATION_WORDS_CATALOG.length})
            </p>
          </div>
          <div className="text-xs font-mono tabular-nums text-[#00E5FF]">
            {gameState.turnNumber === 1 ? '1.ª ronda' : '2.ª ronda · papeles cambiados'}
          </div>
        </div>

        {/* Barra de 2 turnos */}
        <div
          className="grid grid-cols-2 gap-2"
          aria-label={`Progreso de turnos: ${gameState.completedTurns.length} de 2`}
        >
          {([1, 2] as const).map((tNum) => {
            const done = gameState.completedTurns.find(
              (t) => t.turnNumber === tNum
            );
            const isCurrent = gameState.turnNumber === tNum;
            return (
              <div
                key={tNum}
                className={`h-2 rounded-full transition-colors ${
                  done
                    ? done.isHit
                      ? 'bg-[#00E5FF]'
                      : 'bg-[#FF007F]'
                    : isCurrent
                      ? 'bg-white/60'
                      : 'bg-[#2A2A35]'
                }`}
              />
            );
          })}
        </div>
      </div>

      {/* ZONA INTERACTIVA DEL TURNO ACTUAL */}
      {gameState.turnStep === 'turn_summary' && lastCompletedTurn ? (
        <div
          className={`rounded-2xl border p-4 sm:p-5 space-y-4 ${
            lastCompletedTurn.isHit
              ? 'bg-[#00E5FF]/8 border-[#00E5FF]/50'
              : 'bg-[#FF007F]/8 border-[#FF007F]/50'
          }`}
        >
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2.5">
              {lastCompletedTurn.isHit ? (
                <CheckCircle2 className="w-5 h-5 text-[#00E5FF] shrink-0" />
              ) : (
                <XCircle className="w-5 h-5 text-[#FF007F] shrink-0" />
              )}
              <div>
                <h4 className="text-sm font-bold text-white">
                  {lastCompletedTurn.isHit
                    ? '¡Asesino desenmascarado en el Turno 1!'
                    : 'El asesino logró escapar en el Turno 1'}
                </h4>
                <p className="text-xs text-[#D1D1DC]">
                  Pistas enviadas:{' '}
                  <strong className="text-white">
                    «{formatAssociationWord(lastCompletedTurn.chosenWords[0])}»
                  </strong>{' '}
                  y{' '}
                  <strong className="text-white">
                    «{formatAssociationWord(lastCompletedTurn.chosenWords[1])}»
                  </strong>
                </p>
              </div>
            </div>

            <button
              type="button"
              disabled={submitting}
              onClick={handleProceedToTurn2}
              className="min-h-[44px] px-5 py-2.5 rounded-full bg-[#00E5FF] text-[#0F0F13] font-extrabold text-xs flex items-center gap-1.5 cursor-pointer hover:opacity-95 transition-opacity whitespace-nowrap shrink-0 disabled:opacity-50"
            >
              <span>Cambiar papeles · Empezar Turno 2</span>
              <ArrowRight className="w-4 h-4" />
            </button>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
            {lastSecretChar && (
              <div className="rounded-xl bg-[#0F0F13] border border-[#2A2A35] p-3 flex items-center gap-3">
                <img
                  src={lastSecretChar.imageUrl}
                  alt={lastSecretChar.alt}
                  referrerPolicy="no-referrer"
                  className="w-12 h-16 rounded-lg object-cover object-top shrink-0 bg-[#1A1A24]"
                />
                <div className="min-w-0">
                  <p className="text-[11px] font-semibold text-[#00E5FF]">
                    Personaje secreto que quería matar al otro
                  </p>
                  <p className="font-bold text-white truncate">
                    {lastSecretChar.name}
                  </p>
                  <p className="text-[11px] text-[#8B8B99] truncate">
                    {lastSecretChar.roleTag}
                  </p>
                </div>
              </div>
            )}

            {!lastCompletedTurn.isHit && lastGuessedChar && (
              <div className="rounded-xl bg-[#0F0F13] border border-[#2A2A35] p-3 flex items-center gap-3">
                <img
                  src={lastGuessedChar.imageUrl}
                  alt={lastGuessedChar.alt}
                  referrerPolicy="no-referrer"
                  className="w-12 h-16 rounded-lg object-cover object-top shrink-0 bg-[#1A1A24]"
                />
                <div className="min-w-0">
                  <p className="text-[11px] font-semibold text-[#FF007F]">
                    Personaje acusado por error
                  </p>
                  <p className="font-bold text-white truncate">
                    {lastGuessedChar.name}
                  </p>
                  <p className="text-[11px] text-[#8B8B99] truncate">
                    {lastGuessedChar.eraOrOrigin}
                  </p>
                </div>
              </div>
            )}
          </div>
        </div>
      ) : gameState.turnStep === 'choose_words' ? (
        isClueGiver && privateTurnAssignment ? (
          <div className="bg-[#0F0F13] border border-[#00E5FF]/45 rounded-2xl p-4 sm:p-5 space-y-4">
            {/* Tarjeta del personaje secreto asignado con el rol de asesino */}
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-3 border-b border-[#2A2A35]">
              <div className="flex items-start gap-3">
                <div className="w-10 h-10 rounded-xl bg-[#1A1A24] border border-[#00E5FF]/50 flex items-center justify-center shrink-0">
                  <Skull className="w-5 h-5 text-[#00E5FF]" />
                </div>
                <div className="space-y-0.5">
                  <p className="text-xs font-bold text-[#00E5FF]">
                    Tu personaje secreto · «Quiere matar a {partnerName}»
                  </p>
                  {hideSecretCard ? (
                    <p className="text-xs text-[#8B8B99]">
                      Identidad oculta temporalmente en pantalla. Pulsa «Mostrar» para verla.
                    </p>
                  ) : secretCharacter ? (
                    <>
                      <p className="text-base font-extrabold text-white">
                        {secretCharacter.name}
                      </p>
                      <p className="text-xs text-[#D1D1DC]">
                        {secretCharacter.roleTag} · {secretCharacter.eraOrOrigin}
                      </p>
                    </>
                  ) : null}
                </div>
              </div>

              <button
                type="button"
                onClick={() => setHideSecretCard((prev) => !prev)}
                className="min-h-[38px] px-3.5 py-1.5 rounded-full bg-[#1A1A24] border border-[#2A2A35] hover:border-[#00E5FF] text-xs font-semibold text-[#D1D1DC] hover:text-white flex items-center gap-1.5 cursor-pointer whitespace-nowrap shrink-0"
              >
                {hideSecretCard ? (
                  <>
                    <Eye className="w-3.5 h-3.5 text-[#00E5FF]" />
                    <span>Mostrar</span>
                  </>
                ) : (
                  <>
                    <EyeOff className="w-3.5 h-3.5 text-[#8B8B99]" />
                    <span>Ocultar</span>
                  </>
                )}
              </button>
            </div>

            {/* Selección de 2 de las 7 palabras aleatorias */}
            <div className="space-y-2.5">
              <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                <span className="font-semibold text-white">
                  Elige exactamente 2 de estas 7 palabras aleatorias para avisar a{' '}
                  {partnerName}:
                </span>
                <span className="font-mono tabular-nums text-[#00E5FF]">
                  {selectedWords.length}/{IMPOSTOR_WORDS_TO_SELECT} elegidas
                </span>
              </div>
              <p className="text-[11px] text-[#8B8B99] leading-relaxed">
                Puedes apoyarte en referencias históricas, conexiones culturales, semejanzas físicas, juegos de palabras o asociaciones creativas. Las otras 5 palabras nunca se muestran.
              </p>

              <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-2">
                {privateTurnAssignment.words7.map((word) => {
                  const selectedIdx = selectedWords.indexOf(word);
                  const isSelected = selectedIdx >= 0;
                  return (
                    <button
                      key={word}
                      type="button"
                      disabled={submitting}
                      onClick={() => handleToggleWord(word)}
                      className={`min-h-[46px] px-3.5 py-2.5 rounded-xl border text-xs sm:text-sm font-bold transition-all cursor-pointer flex items-center justify-between gap-2 ${
                        isSelected
                          ? 'bg-[#00E5FF] text-[#0F0F13] border-[#00E5FF] shadow-[0_0_18px_rgba(0,229,255,0.28)]'
                          : 'bg-[#1A1A24] text-white border-[#2A2A35] hover:border-[#00E5FF]'
                      }`}
                    >
                      <span className="truncate">
                        {formatAssociationWord(word)}
                      </span>
                      {isSelected ? (
                        <span className="w-5 h-5 rounded-full bg-[#0F0F13] text-[#00E5FF] text-[10px] font-mono flex items-center justify-center shrink-0">
                          {selectedIdx + 1}
                        </span>
                      ) : (
                        <Sparkles className="w-3.5 h-3.5 text-[#8B8B99] shrink-0" />
                      )}
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
              <div className="flex items-center gap-1.5 text-[11px] text-[#8B8B99]">
                <Lock className="w-3.5 h-3.5 text-[#00E5FF] shrink-0" />
                <span>
                  {partnerName} solo verá las 2 palabras elegidas, nunca al personaje asignado.
                </span>
              </div>

              <button
                type="button"
                disabled={
                  submitting || selectedWords.length !== IMPOSTOR_WORDS_TO_SELECT
                }
                onClick={handleSendTwoWords}
                className="min-h-[44px] px-6 py-2.5 rounded-full bg-[#00E5FF] text-[#0F0F13] font-extrabold text-xs flex items-center gap-2 cursor-pointer shadow-[0_0_18px_rgba(0,229,255,0.35)] hover:opacity-95 transition-opacity whitespace-nowrap shrink-0 disabled:opacity-45"
              >
                <Send className="w-3.5 h-3.5" />
                <span>Enviar mis 2 palabras</span>
              </button>
            </div>
          </div>
        ) : (
          <div className="bg-[#0F0F13] border border-[#2A2A35] rounded-2xl p-4 sm:p-5 flex items-start gap-3">
            <div className="w-10 h-10 rounded-xl bg-[#1A1A24] border border-[#2A2A35] flex items-center justify-center shrink-0">
              <ShieldAlert className="w-5 h-5 text-[#FF007F]" />
            </div>
            <div className="space-y-1">
              <h4 className="text-sm font-bold text-white">
                {partnerName} sabe quién quiere matarte...
              </h4>
              <p className="text-xs text-[#8B8B99] leading-relaxed">
                Está revisando en secreto sus 7 palabras aleatorias para enviarte exactamente 2 pistas que te ayuden a identificar al culpable entre los 10 sospechosos de abajo.
              </p>
            </div>
          </div>
        )
      ) : gameState.turnStep === 'guess_character' ? (
        isGuesser ? (
          <div className="bg-[#0F0F13] border border-[#FF007F]/50 rounded-2xl p-4 sm:p-5 space-y-4">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div className="space-y-1.5">
                <p className="text-xs font-semibold text-[#FF007F]">
                  {partnerName} te envía estas 2 palabras clave para salvarte:
                </p>
                <div className="flex flex-wrap items-center gap-3">
                  {(gameState.publishedWords || []).map((w, idx) => (
                    <span
                      key={`${w}-${idx}`}
                      className="text-lg sm:text-xl font-extrabold text-white tracking-tight"
                    >
                      «{formatAssociationWord(w)}»
                      {idx === 0 && (
                        <span className="text-[#8B8B99] font-normal ml-3">
                          +
                        </span>
                      )}
                    </span>
                  ))}
                </div>
                <p className="text-xs text-[#8B8B99]">
                  Señala abajo cuál de los 10 personajes crees que es el asesino secreto y confirma tu acusación.
                </p>
              </div>

              <button
                type="button"
                disabled={submitting || !selectedSuspectId}
                onClick={handleConfirmAccusation}
                className="min-h-[44px] px-6 py-2.5 rounded-full bg-[#FF007F] text-white font-extrabold text-xs flex items-center justify-center gap-2 cursor-pointer shadow-[0_0_20px_rgba(255,0,127,0.35)] hover:opacity-95 transition-opacity whitespace-nowrap shrink-0 disabled:opacity-45"
              >
                <Check className="w-4 h-4" />
                <span>Acusar a este personaje</span>
              </button>
            </div>
          </div>
        ) : (
          <div className="bg-[#0F0F13] border border-[#00E5FF]/40 rounded-2xl p-4 sm:p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="space-y-1">
              <p className="text-xs font-bold text-[#00E5FF]">
                Tus 2 palabras enviadas:{' '}
                {(gameState.publishedWords || [])
                  .map((w) => `«${formatAssociationWord(w)}»`)
                  .join(' y ')}
              </p>
              <p className="text-xs text-[#8B8B99] leading-relaxed">
                {partnerName} está analizando los 10 sospechosos para descubrir
                {secretCharacter ? ` que se trata de ${secretCharacter.name}` : ' al culpable'}.
                El turno se resolverá automáticamente en cuanto acuse.
              </p>
            </div>
            <span className="text-xs font-mono text-[#8B8B99] shrink-0">
              Esperando acusación...
            </span>
          </div>
        )
      ) : gameState.turnStep === 'confirm_reveal' ? (
        <div className="bg-[#0F0F13] border border-[#00E5FF]/45 rounded-2xl p-4 sm:p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="space-y-1">
            <h4 className="text-sm font-bold text-white">
              {isClueGiver
                ? `${partnerName} ya señaló a un sospechoso`
                : 'Acusación enviada · Revelando identidad del asesino'}
            </h4>
            <p className="text-xs text-[#8B8B99]">
              {isClueGiver
                ? 'Contrastando la acusación con tu personaje secreto...'
                : `Tu acusación está guardada. Se revelará automáticamente en cuanto ${partnerName} sincronice el turno.`}
            </p>
          </div>
          {isClueGiver && (
            <button
              type="button"
              disabled={submitting}
              onClick={handleManualResolve}
              className="min-h-[42px] px-5 py-2 rounded-full bg-[#00E5FF] text-[#0F0F13] font-extrabold text-xs cursor-pointer whitespace-nowrap shrink-0 disabled:opacity-50"
            >
              Revelar identidad ahora
            </button>
          )}
        </div>
      ) : null}

      {/* TABLERO COMPARTIDO DE 10 FIGURAS RECONOCIBLES */}
      <div className="space-y-2.5">
        <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-[#8B8B99]">
          <span className="font-semibold text-white">
            Los 10 sospechosos visibles para ambos
          </span>
          <span>
            Pulsa{' '}
            <Info className="w-3.5 h-3.5 inline align-text-bottom text-[#00E5FF]" />{' '}
            en cualquier tarjeta para ver contexto y licencia
          </span>
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-3">
          {visibleCharacters.map((character, idx) => {
            const isSecretAssigned = Boolean(
              isClueGiver &&
                !hideSecretCard &&
                (gameState.turnStep === 'choose_words' ||
                  gameState.turnStep === 'guess_character' ||
                  gameState.turnStep === 'confirm_reveal') &&
                privateTurnAssignment?.secretCharacterId === character.id
            );
            const isInteractive = Boolean(
              isGuesser &&
                gameState.turnStep === 'guess_character' &&
                !submitting
            );
            const isSelectedSuspect = Boolean(
              isGuesser &&
                gameState.turnStep === 'guess_character' &&
                selectedSuspectId === character.id
            );

            return (
              <ImpostorCharacterCard
                key={character.id}
                character={character}
                slotIndex={idx}
                isSecretAssigned={isSecretAssigned}
                isSelectedSuspect={isSelectedSuspect}
                isInteractive={isInteractive}
                onSelect={() => setSelectedSuspectId(character.id)}
                onInspect={(entry) => setInspectedCharacter(entry)}
              />
            );
          })}
        </div>
      </div>

      {/* HISTORIAL DE TURNOS RESUELTOS */}
      {gameState.completedTurns.length > 0 && (
        <div className="bg-[#0F0F13] border border-[#2A2A35] rounded-2xl p-4 space-y-2.5">
          <div className="flex items-center justify-between gap-2">
            <h4 className="text-xs font-bold text-white flex items-center gap-1.5">
              <History className="w-3.5 h-3.5 text-[#00E5FF]" />
              <span>
                Turnos resueltos ({gameState.completedTurns.length}/
                {gameState.totalTurns})
              </span>
            </h4>
            <span className="text-xs font-mono tabular-nums text-[#8B8B99]">
              {gameState.hitsCount}/{gameState.totalTurns} aciertos
            </span>
          </div>

          <div className="divide-y divide-[#2A2A35]">
            {gameState.completedTurns.map((turn) => {
              const target = getImpostorCharacterById(turn.secretCharacterId);
              const giverLabel =
                turn.clueGiverId === currentUserId ? 'Tú' : partnerName;
              return (
                <div
                  key={turn.turnNumber}
                  className="py-2 flex flex-wrap items-center justify-between gap-2 text-xs"
                >
                  <div className="min-w-0 flex flex-wrap items-center gap-1.5">
                    <span className="font-mono tabular-nums text-[#8B8B99]">
                      T{turn.turnNumber}
                    </span>
                    <span className="text-[#8B8B99]">{giverLabel}:</span>
                    <strong className="text-white">
                      «{formatAssociationWord(turn.chosenWords[0])}» + «
                      {formatAssociationWord(turn.chosenWords[1])}»
                    </strong>
                    <span className="text-[#8B8B99]">→</span>
                    <span className="text-[#D1D1DC]">
                      {target?.name || turn.secretCharacterId}
                    </span>
                  </div>
                  <span
                    className={`font-semibold whitespace-nowrap ${
                      turn.isHit ? 'text-[#00E5FF]' : 'text-[#FF007F]'
                    }`}
                  >
                    {turn.isHit ? 'Desenmascarado' : 'Escapó'}
                  </span>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* PIE NO BLOQUEANTE + REGLA DE PRIVACIDAD */}
      <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
        <div className="flex items-center gap-2 text-[11px] text-[#8B8B99]">
          <ShieldCheck className="w-4 h-4 text-[#00E5FF] shrink-0" />
          <span>
            Tu personaje secreto y las 5 palabras descartadas se protegen cifrados en servidor con AES-256 hasta la revelación.
          </span>
        </div>

        <button
          type="button"
          disabled={
            submitting ||
            (gameState.completedTurns.length === 0 &&
              ((gameState.publishedWords?.length ?? 0) < 2 ||
                gameState.turnStep === 'choose_words'))
          }
          onClick={handleConcedeDefeat}
          title={
            gameState.completedTurns.length === 0 &&
            ((gameState.publishedWords?.length ?? 0) < 2 ||
              gameState.turnStep === 'choose_words')
              ? 'Jugad al menos una pista antes de poder cerrar la etapa'
              : undefined
          }
          className="min-h-[40px] px-4 py-2 rounded-full bg-[#0F0F13] border border-[#FF007F]/50 text-[#FF007F] hover:bg-[#FF007F] hover:text-white text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap shrink-0 disabled:opacity-45 disabled:cursor-not-allowed"
        >
          Cerrar partida y pasar a Etapa 4
        </button>
      </div>

      {/* MODAL LIGERO DE FICHA Y LICENCIA DE LA FIGURA */}
      {inspectedCharacter && (
        <div
          className="fixed inset-0 z-50 bg-black/80 backdrop-blur-sm flex items-center justify-center p-4"
          onClick={() => setInspectedCharacter(null)}
          role="dialog"
          aria-modal="true"
          aria-label={`Ficha de ${inspectedCharacter.name}`}
        >
          <div
            className="w-full max-w-md bg-[#1A1A24] border border-[#2A2A35] rounded-2xl overflow-hidden shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="relative h-64 bg-[#0F0F13]">
              <img
                src={inspectedCharacter.imageUrl}
                alt={inspectedCharacter.alt}
                referrerPolicy="no-referrer"
                className="w-full h-full object-contain bg-[#0F0F13]"
              />
              <button
                type="button"
                onClick={() => setInspectedCharacter(null)}
                className="absolute top-3 right-3 w-9 h-9 rounded-full bg-[#0F0F13]/90 border border-[#2A2A35] hover:border-[#00E5FF] text-white flex items-center justify-center cursor-pointer"
                aria-label="Cerrar ficha"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="p-5 space-y-3 text-xs">
              <div>
                <p className="text-[#00E5FF] font-mono text-[11px]">
                  {inspectedCharacter.category} · {inspectedCharacter.eraOrOrigin}
                </p>
                <h4 className="text-base font-bold text-white mt-0.5">
                  {inspectedCharacter.name}
                </h4>
                <p className="text-[#D1D1DC] mt-1">
                  {inspectedCharacter.roleTag}
                </p>
              </div>
              <div className="space-y-1 text-[#8B8B99] border-t border-[#2A2A35] pt-3">
                <p>Autoría / archivo: {inspectedCharacter.author}</p>
                <p>
                  Fuente: {inspectedCharacter.source} · Licencia:{' '}
                  {inspectedCharacter.license}
                </p>
              </div>
              <div className="flex items-center justify-between pt-2 border-t border-[#2A2A35]">
                <a
                  href={inspectedCharacter.sourceUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="text-[#00E5FF] hover:underline font-semibold inline-flex items-center gap-1"
                >
                  <span>Ver archivo en Wikimedia Commons</span>
                  <ExternalLink className="w-3.5 h-3.5" />
                </a>
                <button
                  type="button"
                  onClick={() => setInspectedCharacter(null)}
                  className="min-h-[36px] px-4 py-1.5 rounded-full bg-[#0F0F13] border border-[#2A2A35] hover:border-[#00E5FF] text-white font-semibold cursor-pointer"
                >
                  Cerrar
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
