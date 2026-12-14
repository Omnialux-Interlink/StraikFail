import React, { useEffect, useMemo, useState } from 'react';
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
  applyImpostorWordsSelection,
  computeCharacterCommitment,
  recordChosenWordsInPrivateState,
  resolveVisibleImpostorCharacters,
} from '../../lib/impostorGameEngine';
import { GothicFrame } from '../GothicFrame';
import {
  GothicButton,
  GothicDivider,
  GothicIconButton,
  GothicPanel,
} from '../GothicPrimitives';
import { MutualForfeitControl } from './MutualForfeitControl';

interface ImpostorGameProps {
  gameState: ImpostorGameState;
  privateState: ImpostorPrivatePlayerState;
  currentUserId: string;
  partnerId: string;
  partnerName: string;
  forfeitRequestedBy?: Record<string, boolean>;
  submitting: boolean;
  onPublishWords: (
    nextGameState: ImpostorGameState,
    nextPrivateState: ImpostorPrivatePlayerState
  ) => Promise<void>;
  onSubmitAccusation: (nextGameState: ImpostorGameState) => Promise<void>;
  onResolveTurn: () => Promise<void>;
  onStartTurn2: (nextGameState: ImpostorGameState) => Promise<void>;
  onRequestForfeit: (cancel?: boolean) => Promise<void>;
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

  const cardStroke = isSecretAssigned
    ? 'var(--accent-cyan)'
    : isSelectedSuspect
      ? 'var(--accent-pink)'
      : 'var(--border-subtle)';

  const cardGlow = isSecretAssigned
    ? 'cyan-soft'
    : isSelectedSuspect
      ? 'pink-soft'
      : 'none';

  return (
    <GothicFrame
      variant="ogiveCard"
      clipContent
      fill="var(--bg-primary)"
      stroke={cardStroke}
      strokeWidth={isSecretAssigned || isSelectedSuspect ? 1.75 : 1.25}
      glow={cardGlow}
      className={`group relative gothic-transition flex flex-col ${
        isInteractive ? 'gothic-interactive' : ''
      }`}
      contentClassName="relative flex flex-col w-full"
    >
      <button
        type="button"
        disabled={!isInteractive}
        onClick={isInteractive ? onSelect : undefined}
        className={`relative aspect-[3/4] w-full overflow-hidden bg-[#14141C] text-left focus-visible:outline-2 focus-visible:outline-[#00E5FF] ${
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
            className={`w-full h-full object-cover object-top gothic-transition ${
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
        <div className="pointer-events-none absolute inset-x-0 bottom-0 bg-gradient-to-t from-black/92 via-black/60 to-transparent pt-10 pb-3 pl-3.5 pr-12">
          <p className="text-xs font-bold text-white leading-tight line-clamp-2">
            {character.name}
          </p>
          <p className="text-[10px] text-[#E5E5F0]/85 mt-0.5 truncate">
            #{slotIndex + 1} · {character.eraOrOrigin}
          </p>
        </div>

        {/* Marcador estrictamente privado para el emisor en su turno */}
        {isSecretAssigned && (
          <GothicFrame
            as="span"
            variant="naveta"
            fill="rgba(15, 15, 19, 0.92)"
            stroke="var(--accent-cyan)"
            strokeWidth={1.25}
            tip={6}
            sagita={1.5}
            className="pointer-events-none absolute top-9 left-1/2 -translate-x-1/2 max-w-[88%] text-[#00E5FF]"
            contentClassName="flex items-center gap-1 px-[16px] py-0.5 text-[10px] font-bold leading-none"
          >
            <Skull className="w-3 h-3 shrink-0" />
            <span className="truncate">Tu asesino secreto</span>
          </GothicFrame>
        )}

        {/* Marcador del adivinador cuando señala un sospechoso antes de confirmar */}
        {isSelectedSuspect && !isSecretAssigned && (
          <GothicFrame
            as="span"
            variant="naveta"
            fill="var(--accent-pink)"
            stroke="var(--accent-pink)"
            strokeWidth={1.25}
            tip={6}
            sagita={1.5}
            className="pointer-events-none absolute top-9 left-1/2 -translate-x-1/2 max-w-[88%] text-white"
            contentClassName="flex items-center gap-1 px-[16px] py-0.5 text-[10px] font-bold leading-none"
          >
            <Check className="w-3 h-3 shrink-0" />
            <span className="truncate">Acusado</span>
          </GothicFrame>
        )}
      </button>

      {/* Botón discreto de ficha biográfica y créditos */}
      <GothicIconButton
        size="sm"
        tone="default"
        onClick={(e) => {
          e.stopPropagation();
          onInspect(character);
        }}
        className="absolute bottom-2.5 right-2.5 z-20"
        title={`Ficha de ${character.name}`}
        aria-label={`Ver ficha y licencia de ${character.name}`}
      >
        <Info className="w-3.5 h-3.5" />
      </GothicIconButton>
    </GothicFrame>
  );
};

export const ImpostorGame: React.FC<ImpostorGameProps> = ({
  gameState,
  privateState,
  currentUserId,
  partnerId,
  partnerName,
  forfeitRequestedBy,
  submitting,
  onPublishWords,
  onSubmitAccusation,
  onResolveTurn,
  onStartTurn2,
  onRequestForfeit,
}) => {
  const [selectedWords, setSelectedWords] = useState<string[]>([]);
  const [selectedSuspectId, setSelectedSuspectId] = useState<string>('');
  const [hideSecretCard, setHideSecretCard] = useState<boolean>(false);
  const [inspectedCharacter, setInspectedCharacter] =
    useState<ImpostorCharacterEntry | null>(null);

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
    if (gameState.turnStep !== 'confirm_reveal' || submitting) {
      return;
    }

    await onResolveTurn();
  };

  const handleProceedToTurn2 = async () => {
    if (gameState.turnStep !== 'turn_summary' || submitting) return;
    const nextState = advanceToImpostorTurn2(gameState);
    await onStartTurn2(nextState);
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
      {/* Cabecera de turno y progreso */}
      <GothicPanel
        fill="var(--bg-primary)"
        stroke="var(--border-subtle)"
        contentClassName="p-6 space-y-3"
      >
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="space-y-0.5 min-w-0">
            <h3 className="font-display text-base sm:text-lg font-bold text-white">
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

        {/* Barra geométrica de 2 turnos */}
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
                className={`h-2 gothic-transition ${
                  done
                    ? done.isHit
                      ? 'bg-[#00E5FF]'
                      : 'bg-[#FF007F]'
                    : isCurrent
                      ? 'bg-white/65'
                      : 'bg-[#2A2A35]'
                }`}
              />
            );
          })}
        </div>
      </GothicPanel>

      {/* ZONA INTERACTIVA DEL TURNO ACTUAL */}
      {gameState.turnStep === 'turn_summary' && lastCompletedTurn ? (
        <GothicPanel
          fill={
            lastCompletedTurn.isHit
              ? 'rgba(0, 229, 255, 0.08)'
              : 'rgba(255, 0, 127, 0.08)'
          }
          stroke={
            lastCompletedTurn.isHit
              ? 'rgba(0, 229, 255, 0.5)'
              : 'rgba(255, 0, 127, 0.5)'
          }
          contentClassName="p-6 space-y-4"
        >
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2.5 min-w-0">
              {lastCompletedTurn.isHit ? (
                <CheckCircle2 className="w-5 h-5 text-[#00E5FF] shrink-0" />
              ) : (
                <XCircle className="w-5 h-5 text-[#FF007F] shrink-0" />
              )}
              <div className="min-w-0">
                <h4 className="text-sm font-bold text-white">
                  {lastCompletedTurn.isHit
                    ? '¡Asesino desenmascarado en el Turno 1!'
                    : 'El asesino logró escapar en el Turno 1'}
                </h4>
                <p className="text-xs text-[#E5E5F0]">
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

            <GothicButton
              type="button"
              variant="primary"
              size="md"
              disabled={submitting}
              onClick={handleProceedToTurn2}
              className="shrink-0"
            >
              <span>Cambiar papeles · Empezar Turno 2</span>
              <ArrowRight className="w-4 h-4" />
            </GothicButton>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
            {lastSecretChar && (
              <GothicPanel
                fill="var(--bg-primary)"
                stroke="var(--border-subtle)"
                cornerRadius={8}
                contentClassName="p-4 flex items-center gap-3"
              >
                <GothicFrame
                  variant="adQuadratum"
                  clipContent
                  fill="var(--bg-surface)"
                  stroke="var(--accent-cyan)"
                  strokeWidth={1}
                  className="w-14 h-14 shrink-0"
                  contentClassName="w-full h-full"
                >
                  <img
                    src={lastSecretChar.imageUrl}
                    alt={lastSecretChar.alt}
                    referrerPolicy="no-referrer"
                    className="w-full h-full object-cover object-top"
                  />
                </GothicFrame>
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
              </GothicPanel>
            )}

            {!lastCompletedTurn.isHit && lastGuessedChar && (
              <GothicPanel
                fill="var(--bg-primary)"
                stroke="var(--border-subtle)"
                cornerRadius={8}
                contentClassName="p-4 flex items-center gap-3"
              >
                <GothicFrame
                  variant="adQuadratum"
                  clipContent
                  fill="var(--bg-surface)"
                  stroke="var(--accent-pink)"
                  strokeWidth={1}
                  className="w-14 h-14 shrink-0"
                  contentClassName="w-full h-full"
                >
                  <img
                    src={lastGuessedChar.imageUrl}
                    alt={lastGuessedChar.alt}
                    referrerPolicy="no-referrer"
                    className="w-full h-full object-cover object-top"
                  />
                </GothicFrame>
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
              </GothicPanel>
            )}
          </div>
        </GothicPanel>
      ) : gameState.turnStep === 'choose_words' ? (
        isClueGiver && privateTurnAssignment ? (
          <GothicPanel
            fill="var(--bg-primary)"
            stroke="rgba(0, 229, 255, 0.45)"
            contentClassName="p-6 space-y-4"
          >
            {/* Tarjeta del personaje secreto asignado con el rol de asesino */}
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div className="flex items-start gap-3 min-w-0">
                <GothicFrame
                  variant="adQuadratum"
                  fill="var(--bg-surface)"
                  stroke="rgba(0, 229, 255, 0.5)"
                  strokeWidth={1.25}
                  className="w-10 h-10 shrink-0"
                  contentClassName="w-full h-full p-[18%] flex items-center justify-center"
                >
                  <Skull className="w-5 h-5 text-[#00E5FF]" />
                </GothicFrame>
                <div className="space-y-0.5 min-w-0">
                  <p className="text-xs font-bold text-[#00E5FF]">
                    Tu personaje secreto · «Quiere matar a {partnerName}»
                  </p>
                  {hideSecretCard ? (
                    <p className="text-xs text-[#8B8B99]">
                      Identidad oculta temporalmente en pantalla. Pulsa «Mostrar» para verla.
                    </p>
                  ) : secretCharacter ? (
                    <>
                      <p className="font-display text-lg font-bold text-white">
                        {secretCharacter.name}
                      </p>
                      <p className="text-xs text-[#E5E5F0]">
                        {secretCharacter.roleTag} · {secretCharacter.eraOrOrigin}
                      </p>
                    </>
                  ) : null}
                </div>
              </div>

              <GothicButton
                type="button"
                variant="secondary"
                size="xs"
                onClick={() => setHideSecretCard((prev) => !prev)}
                className="shrink-0"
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
              </GothicButton>
            </div>

            <GothicDivider />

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
                    <GothicButton
                      key={word}
                      type="button"
                      variant={isSelected ? 'primary' : 'secondary'}
                      size="md"
                      fullWidth
                      disabled={submitting}
                      onClick={() => handleToggleWord(word)}
                      contentClassName="justify-between"
                    >
                      <span className="truncate">
                        {formatAssociationWord(word)}
                      </span>
                      {isSelected ? (
                        <span className="font-mono text-[10px] font-extrabold shrink-0">
                          #{selectedIdx + 1}
                        </span>
                      ) : (
                        <Sparkles className="w-3.5 h-3.5 text-[#8B8B99] shrink-0" />
                      )}
                    </GothicButton>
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

              <GothicButton
                type="button"
                variant="primary"
                size="md"
                disabled={
                  submitting || selectedWords.length !== IMPOSTOR_WORDS_TO_SELECT
                }
                onClick={handleSendTwoWords}
                className="shrink-0"
              >
                <Send className="w-3.5 h-3.5" />
                <span>Enviar mis 2 palabras</span>
              </GothicButton>
            </div>
          </GothicPanel>
        ) : (
          <GothicPanel
            fill="var(--bg-primary)"
            stroke="var(--border-subtle)"
            contentClassName="p-6 flex items-start gap-3"
          >
            <GothicFrame
              variant="adQuadratum"
              fill="var(--bg-surface)"
              stroke="var(--border-subtle)"
              strokeWidth={1.25}
              className="w-10 h-10 shrink-0"
              contentClassName="w-full h-full p-[18%] flex items-center justify-center"
            >
              <ShieldAlert className="w-5 h-5 text-[#FF007F]" />
            </GothicFrame>
            <div className="space-y-1 min-w-0">
              <h4 className="text-sm font-bold text-white">
                {partnerName} sabe quién quiere matarte...
              </h4>
              <p className="text-xs text-[#8B8B99] leading-relaxed">
                Está revisando en secreto sus 7 palabras aleatorias para enviarte exactamente 2 pistas que te ayuden a identificar al culpable entre los 10 sospechosos de abajo.
              </p>
            </div>
          </GothicPanel>
        )
      ) : gameState.turnStep === 'guess_character' ? (
        isGuesser ? (
          <GothicPanel
            fill="var(--bg-primary)"
            stroke="rgba(255, 0, 127, 0.5)"
            contentClassName="p-6 space-y-4"
          >
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div className="space-y-1.5 min-w-0">
                <p className="text-xs font-semibold text-[#FF007F]">
                  {partnerName} te envía estas 2 palabras clave para salvarte:
                </p>
                <div className="flex flex-wrap items-center gap-3">
                  {(gameState.publishedWords || []).map((w, idx) => (
                    <span
                      key={`${w}-${idx}`}
                      className="font-display text-xl sm:text-2xl font-bold text-white tracking-tight"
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

              <GothicButton
                type="button"
                variant="destructive"
                size="md"
                glow="pink-strong"
                disabled={submitting || !selectedSuspectId}
                onClick={handleConfirmAccusation}
                className="shrink-0"
              >
                <Check className="w-4 h-4" />
                <span>Acusar a este personaje</span>
              </GothicButton>
            </div>
          </GothicPanel>
        ) : (
          <GothicPanel
            fill="var(--bg-primary)"
            stroke="rgba(0, 229, 255, 0.45)"
            contentClassName="p-6 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
          >
            <div className="space-y-1 min-w-0">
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
          </GothicPanel>
        )
      ) : gameState.turnStep === 'confirm_reveal' ? (
        <GothicPanel
          fill="var(--bg-primary)"
          stroke="rgba(0, 229, 255, 0.45)"
          contentClassName="p-6 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
        >
          <div className="space-y-1 min-w-0">
            <h4 className="text-sm font-bold text-white">
              {isClueGiver
                ? `${partnerName} ya señaló a un sospechoso`
                : 'Acusación enviada · Revelando identidad del asesino'}
            </h4>
            <p className="text-xs text-[#8B8B99]">
              Contrastando la acusación con el personaje secreto en servidor...
            </p>
          </div>
          <GothicButton
            type="button"
            variant="primary"
            size="md"
            disabled={submitting}
            onClick={handleManualResolve}
            className="shrink-0"
          >
            Revelar identidad ahora
          </GothicButton>
        </GothicPanel>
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
        <GothicPanel
          fill="var(--bg-primary)"
          stroke="var(--border-subtle)"
          contentClassName="p-6 space-y-2.5"
        >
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
                    <span className="text-[#E5E5F0]">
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
        </GothicPanel>
      )}

      {/* PIE NO BLOQUEANTE + REGLA DE PRIVACIDAD */}
      <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
        <div className="flex items-center gap-2 text-[11px] text-[#8B8B99]">
          <ShieldCheck className="w-4 h-4 text-[#00E5FF] shrink-0" />
          <span>
            Tu personaje secreto y las 5 palabras descartadas permanecerán ocultos hasta la revelación.
          </span>
        </div>

        <MutualForfeitControl
          stageNumber={3}
          currentUserId={currentUserId}
          partnerId={partnerId}
          partnerName={partnerName}
          forfeitRequestedBy={forfeitRequestedBy}
          submitting={submitting}
          onRequestForfeit={onRequestForfeit}
        />
      </div>

      {/* MODAL LIGERO DE FICHA Y LICENCIA DE LA FIGURA */}
      {inspectedCharacter && (
        <div
          className="fixed inset-0 z-50 gothic-modal-backdrop overflow-y-auto flex items-center justify-center p-4"
          onClick={() => setInspectedCharacter(null)}
          role="dialog"
          aria-modal="true"
          aria-label={`Ficha de ${inspectedCharacter.name}`}
        >
          <GothicFrame
            variant="escociaPanel"
            clipContent
            fill="var(--bg-surface)"
            stroke="var(--border-subtle)"
            strokeWidth={1.25}
            cornerRadius={14}
            className="w-full max-w-md my-auto shadow-2xl"
            contentClassName="w-full"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="relative h-64 bg-[#0F0F13]">
              <img
                src={inspectedCharacter.imageUrl}
                alt={inspectedCharacter.alt}
                referrerPolicy="no-referrer"
                className="w-full h-full object-contain bg-[#0F0F13]"
              />
              <GothicIconButton
                size="sm"
                tone="default"
                onClick={() => setInspectedCharacter(null)}
                className="absolute top-5 right-5"
                aria-label="Cerrar ficha"
              >
                <X className="w-4 h-4" />
              </GothicIconButton>
            </div>
            <div className="p-6 space-y-3.5 text-xs">
              <div>
                <p className="text-[#00E5FF] font-mono text-[11px]">
                  {inspectedCharacter.category} · {inspectedCharacter.eraOrOrigin}
                </p>
                <h4 className="font-display text-lg font-bold text-white mt-0.5">
                  {inspectedCharacter.name}
                </h4>
                <p className="text-[#E5E5F0] mt-1">
                  {inspectedCharacter.roleTag}
                </p>
              </div>

              <GothicDivider />

              <div className="space-y-1 text-[#8B8B99]">
                <p>Autoría / archivo: {inspectedCharacter.author}</p>
                <p>
                  Fuente: {inspectedCharacter.source} · Licencia:{' '}
                  {inspectedCharacter.license}
                </p>
              </div>

              <GothicDivider />

              <div className="flex items-center justify-between gap-2">
                <a
                  href={inspectedCharacter.sourceUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="text-[#00E5FF] hover:underline font-semibold inline-flex items-center gap-1"
                >
                  <span>Ver archivo en Wikimedia Commons</span>
                  <ExternalLink className="w-3.5 h-3.5" />
                </a>
                <GothicButton
                  type="button"
                  variant="secondary"
                  size="xs"
                  onClick={() => setInspectedCharacter(null)}
                >
                  Cerrar
                </GothicButton>
              </div>
            </div>
          </GothicFrame>
        </div>
      )}
    </div>
  );
};
