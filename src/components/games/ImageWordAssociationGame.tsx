import React, { useEffect, useMemo, useState } from 'react';
import {
  ArrowRight,
  Camera,
  Check,
  CheckCircle2,
  ExternalLink,
  Eye,
  History,
  Info,
  Lock,
  Send,
  ShieldCheck,
  Sparkles,
  Target,
  X,
  XCircle,
} from 'lucide-react';
import {
  HISTORICAL_PHOTOS_CATALOG,
  HistoricalPhotoEntry,
  getHistoricalPhotoById,
} from '../../data/historicalPhotosCatalog';
import {
  ASSOCIATION_WORDS_CATALOG,
  formatAssociationWord,
} from '../../data/associationWordsCatalog';
import {
  ASSOCIATION_MIN_HITS_TO_WIN,
  AssociationPrivatePlayerState,
  ImageWordAssociationGameState,
  advanceToNextAssociationRound,
  applyClueSelection,
  applyPhotoGuess,
  computeTargetCommitment,
  consumeClueWordInPrivateState,
  resolveVisiblePhotos,
} from '../../lib/imageWordAssociationEngine';
import { GothicFrame } from '../GothicFrame';
import {
  GothicButton,
  GothicDivider,
  GothicIconButton,
  GothicPanel,
} from '../GothicPrimitives';
import { MutualForfeitControl } from './MutualForfeitControl';

interface ImageWordAssociationGameProps {
  gameState: ImageWordAssociationGameState;
  privateState: AssociationPrivatePlayerState;
  currentUserId: string;
  partnerId: string;
  partnerName: string;
  forfeitRequestedBy?: Record<string, boolean>;
  submitting: boolean;
  onPublishClue: (
    nextGameState: ImageWordAssociationGameState,
    nextPrivateState: AssociationPrivatePlayerState
  ) => Promise<void>;
  onSubmitGuess: (
    nextGameState: ImageWordAssociationGameState
  ) => Promise<void>;
  onResolveRound: () => Promise<void>;
  onAdvanceRound: (
    nextGameState: ImageWordAssociationGameState
  ) => Promise<void>;
  onRequestForfeit: (cancel?: boolean) => Promise<void>;
}

interface HistoricalPhotoCardProps {
  photo: HistoricalPhotoEntry;
  slotIndex: number;
  isSecretTarget: boolean;
  isSelectedGuess: boolean;
  isInteractive: boolean;
  onSelect?: () => void;
  onInspectCredits: (photo: HistoricalPhotoEntry) => void;
}

const HistoricalPhotoCard: React.FC<HistoricalPhotoCardProps> = ({
  photo,
  slotIndex,
  isSecretTarget,
  isSelectedGuess,
  isInteractive,
  onSelect,
  onInspectCredits,
}) => {
  const [loaded, setLoaded] = useState(false);
  const [errored, setErrored] = useState(false);

  useEffect(() => {
    setLoaded(false);
    setErrored(false);
  }, [photo.id]);

  const cardStroke = isSecretTarget
    ? 'var(--accent-cyan)'
    : isSelectedGuess
      ? 'var(--accent-pink)'
      : 'var(--border-subtle)';

  const cardGlow = isSecretTarget
    ? 'cyan-soft'
    : isSelectedGuess
      ? 'pink-soft'
      : 'none';

  return (
    <GothicFrame
      variant="escociaPanel"
      clipContent
      fill="var(--bg-primary)"
      stroke={cardStroke}
      strokeWidth={isSecretTarget || isSelectedGuess ? 1.75 : 1.25}
      cornerRadius={10}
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
        className={`relative aspect-[4/3] w-full overflow-hidden bg-[#14141C] text-left focus-visible:outline-2 focus-visible:outline-[#00E5FF] ${
          isInteractive ? 'cursor-pointer' : 'cursor-default'
        }`}
        aria-label={
          isInteractive
            ? `Seleccionar fotografía ${slotIndex + 1}: ${photo.title}`
            : `Fotografía ${slotIndex + 1}: ${photo.title}`
        }
      >
        {!loaded && !errored && (
          <div className="absolute inset-0 bg-[#1A1A24] animate-pulse flex items-center justify-center">
            <Camera className="w-5 h-5 text-[#2A2A35]" />
          </div>
        )}

        {!errored ? (
          <img
            src={photo.imageUrl}
            alt={photo.alt}
            loading="lazy"
            decoding="async"
            referrerPolicy="no-referrer"
            onLoad={() => setLoaded(true)}
            onError={() => setErrored(true)}
            className={`w-full h-full object-cover gothic-transition ${
              loaded ? 'opacity-100' : 'opacity-0'
            } ${isInteractive ? 'group-hover:scale-[1.03]' : ''}`}
          />
        ) : (
          <div className="w-full h-full p-4 flex flex-col items-center justify-center text-center bg-gradient-to-b from-[#1A1A24] to-[#0F0F13] gap-1.5">
            <Camera className="w-6 h-6 text-[#8B8B99]" />
            <p className="text-xs font-bold text-white leading-snug line-clamp-2">
              {photo.title}
            </p>
            <p className="text-[11px] text-[#8B8B99]">
              {photo.year} · {photo.author}
            </p>
          </div>
        )}

        {/* Scrim de contraste medido para legibilidad del pie de fotografía */}
        <div className="pointer-events-none absolute inset-x-0 bottom-0 bg-gradient-to-t from-black/90 via-black/55 to-transparent pt-8 pb-3.5 px-4">
          <p className="text-xs font-bold text-white leading-snug line-clamp-2">
            {photo.title}
          </p>
          <p className="text-[11px] text-[#E5E5F0]/85 mt-0.5 truncate">
            #{slotIndex + 1} · {photo.year} · {photo.category}
          </p>
        </div>

        {/* Indicador exclusivo del emisor: fotografía asignada en secreto */}
        {isSecretTarget && (
          <GothicFrame
            as="span"
            variant="naveta"
            fill="rgba(15, 15, 19, 0.92)"
            stroke="var(--accent-cyan)"
            strokeWidth={1.25}
            tip={7}
            sagita={1.5}
            className="pointer-events-none absolute top-3.5 left-3.5 max-w-[calc(100%-4.25rem)] text-[#00E5FF]"
            contentClassName="flex items-center gap-1.5 px-[18px] py-1 text-[11px] font-bold leading-none"
          >
            <Target className="w-3.5 h-3.5 shrink-0" />
            <span className="truncate">Tu foto secreta a señalar</span>
          </GothicFrame>
        )}

        {/* Indicador del adivinador cuando marca una fotografía antes de confirmar */}
        {isSelectedGuess && !isSecretTarget && (
          <GothicFrame
            as="span"
            variant="naveta"
            fill="var(--accent-pink)"
            stroke="var(--accent-pink)"
            strokeWidth={1.25}
            tip={7}
            sagita={1.5}
            className="pointer-events-none absolute top-3.5 left-3.5 max-w-[calc(100%-4.25rem)] text-white"
            contentClassName="flex items-center gap-1.5 px-[18px] py-1 text-[11px] font-bold leading-none"
          >
            <Check className="w-3.5 h-3.5 shrink-0" />
            <span className="truncate">Seleccionada</span>
          </GothicFrame>
        )}
      </button>

      {/* Botón discreto de metadatos de autoría y licencia */}
      <GothicIconButton
        size="sm"
        tone="default"
        onClick={(e) => {
          e.stopPropagation();
          onInspectCredits(photo);
        }}
        className="absolute top-3.5 right-3.5 z-20"
        title={`Créditos y licencia: ${photo.title}`}
        aria-label={`Ver créditos y licencia de ${photo.title}`}
      >
        <Info className="w-3.5 h-3.5" />
      </GothicIconButton>
    </GothicFrame>
  );
};

export const ImageWordAssociationGame: React.FC<
  ImageWordAssociationGameProps
> = ({
  gameState,
  privateState,
  currentUserId,
  partnerId,
  partnerName,
  forfeitRequestedBy,
  submitting,
  onPublishClue,
  onSubmitGuess,
  onResolveRound,
  onAdvanceRound,
  onRequestForfeit,
}) => {
  const [selectedWord, setSelectedWord] = useState<string>('');
  const [selectedPhotoId, setSelectedPhotoId] = useState<string>('');
  const [creditsPhoto, setCreditsPhoto] =
    useState<HistoricalPhotoEntry | null>(null);

  const visiblePhotos = useMemo(
    () => resolveVisiblePhotos(gameState.visiblePhotoIds),
    [gameState.visiblePhotoIds]
  );

  const isClueGiver = gameState.clueGiverId === currentUserId;
  const isGuesser = gameState.guesserId === currentUserId;

  const currentRoundKey = String(gameState.roundNumber);
  const privateTargetAssignment = isClueGiver
    ? privateState.assignedTargetsByRound[currentRoundKey] || null
    : null;

  const privateTargetPhoto = privateTargetAssignment
    ? getHistoricalPhotoById(privateTargetAssignment.targetPhotoId) || null
    : null;

  // Reiniciar selección local al avanzar de ronda o de sub-paso
  useEffect(() => {
    setSelectedWord('');
    setSelectedPhotoId('');
  }, [gameState.roundNumber, gameState.turnStep]);

  const handleConfirmClue = async () => {
    if (
      !isClueGiver ||
      gameState.turnStep !== 'choose_clue' ||
      !selectedWord ||
      !privateTargetAssignment ||
      submitting
    ) {
      return;
    }

    const commitment = computeTargetCommitment(
      gameState.seed,
      gameState.roundNumber,
      privateTargetAssignment.targetPhotoId,
      privateTargetAssignment.nonce
    );

    const nextGameState = applyClueSelection(
      gameState,
      selectedWord,
      commitment
    );
    const nextPrivateState = consumeClueWordInPrivateState(
      gameState,
      privateState,
      selectedWord,
      privateTargetAssignment.targetPhotoId
    );

    await onPublishClue(nextGameState, nextPrivateState);
  };

  const handleConfirmGuess = async () => {
    if (
      !isGuesser ||
      gameState.turnStep !== 'guess_photo' ||
      !selectedPhotoId ||
      submitting
    ) {
      return;
    }

    const nextGameState = applyPhotoGuess(gameState, selectedPhotoId);
    await onSubmitGuess(nextGameState);
  };

  const handleManualResolveRound = async () => {
    if (gameState.turnStep !== 'confirm_reveal' || submitting) {
      return;
    }

    await onResolveRound();
  };

  const handleStartNextRound = async () => {
    if (gameState.turnStep !== 'round_summary' || submitting) return;
    const nextState = advanceToNextAssociationRound(gameState);
    await onAdvanceRound(nextState);
  };

  const lastCompletedRound =
    gameState.completedRounds.length > 0
      ? gameState.completedRounds[gameState.completedRounds.length - 1]
      : null;

  const lastTargetPhoto = lastCompletedRound
    ? getHistoricalPhotoById(lastCompletedRound.targetPhotoId) || null
    : null;
  const lastGuessedPhoto = lastCompletedRound
    ? getHistoricalPhotoById(lastCompletedRound.guessedPhotoId) || null
    : null;
  const lastReplacementPhoto =
    lastCompletedRound?.replacementPhotoId
      ? getHistoricalPhotoById(lastCompletedRound.replacementPhotoId) || null
      : null;

  return (
    <div className="space-y-5">
      {/* Cabecera limpia de estado de ronda */}
      <GothicPanel
        fill="var(--bg-primary)"
        stroke="var(--border-subtle)"
        contentClassName="p-6 space-y-3"
      >
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="space-y-0.5 min-w-0">
            <h3 className="font-display text-base sm:text-lg font-bold text-white">
              Ronda {gameState.roundNumber} de {gameState.totalRounds} ·{' '}
              {isClueGiver
                ? 'Te toca dar la pista'
                : `Te toca adivinar la pista de ${partnerName}`}
            </h3>
            <p className="text-xs text-[#8B8B99] tabular-nums">
              {gameState.hitsCount} aciertos acumulados · Objetivo sugerido:{' '}
              {ASSOCIATION_MIN_HITS_TO_WIN}/{gameState.totalRounds} · Catálogo:{' '}
              {HISTORICAL_PHOTOS_CATALOG.length} fotos históricas y{' '}
              {ASSOCIATION_WORDS_CATALOG.length} palabras
            </p>
          </div>
          <div className="text-xs font-mono tabular-nums text-[#00E5FF]">
            {visiblePhotos.length} fotos en mesa
          </div>
        </div>

        {/* Barra geométrica de progreso de 6 rondas */}
        <div
          className="grid grid-cols-6 gap-1.5"
          aria-label={`Progreso de rondas: ${gameState.completedRounds.length} de ${gameState.totalRounds}`}
        >
          {Array.from({ length: gameState.totalRounds }).map((_, idx) => {
            const roundNum = idx + 1;
            const completed = gameState.completedRounds.find(
              (r) => r.roundNumber === roundNum
            );
            const isCurrent = roundNum === gameState.roundNumber;
            return (
              <div
                key={roundNum}
                className={`h-2 gothic-transition ${
                  completed
                    ? completed.isHit
                      ? 'bg-[#00E5FF]'
                      : 'bg-[#FF007F]'
                    : isCurrent
                      ? 'bg-white/65'
                      : 'bg-[#2A2A35]'
                }`}
                title={
                  completed
                    ? `Ronda ${roundNum}: ${completed.isHit ? 'Acierto' : 'Sin acierto'}`
                    : `Ronda ${roundNum}`
                }
              />
            );
          })}
        </div>
      </GothicPanel>

      {/* PANEL DE ACCIÓN DEL TURNO ACTUAL */}
      {gameState.turnStep === 'round_summary' && lastCompletedRound ? (
        <GothicPanel
          fill={
            lastCompletedRound.isHit
              ? 'rgba(0, 229, 255, 0.08)'
              : 'rgba(255, 0, 127, 0.08)'
          }
          stroke={
            lastCompletedRound.isHit
              ? 'rgba(0, 229, 255, 0.5)'
              : 'rgba(255, 0, 127, 0.5)'
          }
          contentClassName="p-6 space-y-4"
        >
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2.5 min-w-0">
              {lastCompletedRound.isHit ? (
                <CheckCircle2 className="w-5 h-5 text-[#00E5FF] shrink-0" />
              ) : (
                <XCircle className="w-5 h-5 text-[#FF007F] shrink-0" />
              )}
              <div className="min-w-0">
                <h4 className="text-sm font-bold text-white">
                  {lastCompletedRound.isHit
                    ? `¡Acierto en la Ronda ${lastCompletedRound.roundNumber}!`
                    : `Ronda ${lastCompletedRound.roundNumber} resuelta sin coincidencia`}
                </h4>
                <p className="text-xs text-[#E5E5F0]">
                  Palabra pista:{' '}
                  <strong className="text-white">
                    «{formatAssociationWord(lastCompletedRound.clueWord)}»
                  </strong>{' '}
                  ·{' '}
                  {lastCompletedRound.clueGiverId === currentUserId
                    ? 'Enviada por ti'
                    : `Enviada por ${partnerName}`}
                </p>
              </div>
            </div>

            <GothicButton
              type="button"
              variant="primary"
              size="md"
              disabled={submitting}
              onClick={handleStartNextRound}
              className="shrink-0"
            >
              <span>
                Pasar a la Ronda {gameState.roundNumber + 1} (cambian papeles)
              </span>
              <ArrowRight className="w-4 h-4" />
            </GothicButton>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
            {lastTargetPhoto && (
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
                    src={lastTargetPhoto.imageUrl}
                    alt={lastTargetPhoto.alt}
                    referrerPolicy="no-referrer"
                    className="w-full h-full object-cover"
                  />
                </GothicFrame>
                <div className="min-w-0">
                  <p className="text-[11px] font-semibold text-[#00E5FF]">
                    Fotografía señalada
                  </p>
                  <p className="font-bold text-white truncate">
                    {lastTargetPhoto.title}
                  </p>
                  <p className="text-[11px] text-[#8B8B99]">
                    {lastTargetPhoto.year} · {lastTargetPhoto.author}
                  </p>
                </div>
              </GothicPanel>
            )}

            {!lastCompletedRound.isHit && lastGuessedPhoto ? (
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
                    src={lastGuessedPhoto.imageUrl}
                    alt={lastGuessedPhoto.alt}
                    referrerPolicy="no-referrer"
                    className="w-full h-full object-cover"
                  />
                </GothicFrame>
                <div className="min-w-0">
                  <p className="text-[11px] font-semibold text-[#FF007F]">
                    Fotografía elegida
                  </p>
                  <p className="font-bold text-white truncate">
                    {lastGuessedPhoto.title}
                  </p>
                  <p className="text-[11px] text-[#8B8B99]">
                    {lastGuessedPhoto.year}
                  </p>
                </div>
              </GothicPanel>
            ) : lastReplacementPhoto ? (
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
                  stroke="var(--border-subtle)"
                  strokeWidth={1}
                  className="w-14 h-14 shrink-0"
                  contentClassName="w-full h-full"
                >
                  <img
                    src={lastReplacementPhoto.imageUrl}
                    alt={lastReplacementPhoto.alt}
                    referrerPolicy="no-referrer"
                    className="w-full h-full object-cover"
                  />
                </GothicFrame>
                <div className="min-w-0">
                  <p className="text-[11px] font-semibold text-[#8B8B99]">
                    Nueva fotografía en mesa (hueco #{lastCompletedRound.replacedSlotIndex + 1})
                  </p>
                  <p className="font-bold text-white truncate">
                    {lastReplacementPhoto.title}
                  </p>
                  <p className="text-[11px] text-[#8B8B99]">
                    {lastReplacementPhoto.year}
                  </p>
                </div>
              </GothicPanel>
            ) : null}
          </div>
        </GothicPanel>
      ) : gameState.turnStep === 'choose_clue' ? (
        isClueGiver ? (
          <GothicPanel
            fill="var(--bg-primary)"
            stroke="rgba(0, 229, 255, 0.45)"
            contentClassName="p-6 space-y-4"
          >
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div className="space-y-1 min-w-0">
                <div className="flex items-center gap-2 text-xs font-bold text-[#00E5FF]">
                  <Target className="w-4 h-4 shrink-0" />
                  <span>Paso 1 · Elige 1 de tus 3 palabras secretas</span>
                </div>
                <p className="text-xs text-[#E5E5F0] leading-relaxed">
                  El sistema te ha asignado en secreto la fotografía resaltada en cian
                  {privateTargetPhoto ? (
                    <>
                      {' '}
                      (
                      <strong className="text-white">
                        {privateTargetPhoto.title}
                      </strong>
                      )
                    </>
                  ) : null}
                  . Elige la palabra que mejor la sugiera —literal, metafórica, absurda o personal— para que {partnerName} la encuentre entre las 6.
                </p>
              </div>
            </div>

            {/* Las 3 palabras secretas del jugador actual (nunca expuestas al compañero) */}
            <div className="space-y-2.5">
              <div className="flex items-center justify-between text-[11px] text-[#8B8B99]">
                <span className="flex items-center gap-1.5">
                  <Lock className="w-3.5 h-3.5 text-[#00E5FF]" />
                  <span>
                    Tus 3 palabras secretas (solo tú las ves · distintas de las de {partnerName})
                  </span>
                </span>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                {privateState.currentHand.map((word) => {
                  const active = selectedWord === word;
                  return (
                    <GothicButton
                      key={word}
                      type="button"
                      variant={active ? 'primary' : 'secondary'}
                      size="lg"
                      fullWidth
                      disabled={submitting}
                      onClick={() => setSelectedWord(word)}
                      contentClassName="justify-between"
                    >
                      <span className="truncate">
                        {formatAssociationWord(word)}
                      </span>
                      {active ? (
                        <Check className="w-4 h-4 shrink-0" />
                      ) : (
                        <Sparkles className="w-3.5 h-3.5 text-[#8B8B99] shrink-0" />
                      )}
                    </GothicButton>
                  );
                })}
              </div>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
              <p className="text-[11px] text-[#8B8B99]">
                Al enviar, {partnerName} verá únicamente la palabra elegida y nunca tus otras 2 palabras ni cuál foto está marcada.
              </p>
              <GothicButton
                type="button"
                variant="primary"
                size="md"
                disabled={submitting || !selectedWord}
                onClick={handleConfirmClue}
                className="shrink-0"
              >
                <Send className="w-3.5 h-3.5" />
                <span>Enviar palabra pista</span>
              </GothicButton>
            </div>
          </GothicPanel>
        ) : (
          <GothicPanel
            fill="var(--bg-primary)"
            stroke="var(--border-subtle)"
            contentClassName="p-6 space-y-3"
          >
            <div className="flex items-start gap-3">
              <GothicFrame
                variant="adQuadratum"
                fill="var(--bg-surface)"
                stroke="var(--border-subtle)"
                strokeWidth={1.25}
                className="w-10 h-10 shrink-0"
                contentClassName="w-full h-full p-[18%] flex items-center justify-center"
              >
                <Eye className="w-4 h-4 text-[#00E5FF]" />
              </GothicFrame>
              <div className="space-y-1 min-w-0">
                <h4 className="text-sm font-bold text-white">
                  Esperando la palabra pista de {partnerName}
                </h4>
                <p className="text-xs text-[#8B8B99] leading-relaxed">
                  {partnerName} recibió en secreto una de las 6 fotografías de abajo y está eligiendo 1 de sus 3 palabras privadas para señalarla. Mientras tanto puedes explorar las 6 fotografías.
                </p>
              </div>
            </div>

            <GothicDivider />

            {/* Vista privada de tus propias 3 palabras reservadas para tu próximo turno */}
            <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
              <span className="text-[#8B8B99] flex items-center gap-1.5">
                <Lock className="w-3.5 h-3.5 text-[#00E5FF]" />
                <span>Tus 3 palabras secretas para tu siguiente turno:</span>
              </span>
              <span className="text-white font-semibold">
                {privateState.currentHand
                  .map((w) => formatAssociationWord(w))
                  .join(' · ')}
              </span>
            </div>
          </GothicPanel>
        )
      ) : gameState.turnStep === 'guess_photo' ? (
        isGuesser ? (
          <GothicPanel
            fill="var(--bg-primary)"
            stroke="rgba(255, 0, 127, 0.5)"
            contentClassName="p-6 space-y-3.5"
          >
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div className="space-y-1 min-w-0">
                <p className="text-xs font-semibold text-[#FF007F]">
                  Paso 2 · {partnerName} te envía esta palabra pista:
                </p>
                <p className="font-display text-2xl sm:text-3xl font-bold text-white tracking-tight">
                  «{formatAssociationWord(gameState.publishedClueWord || '')}»
                </p>
                <p className="text-xs text-[#8B8B99]">
                  Toca una de las 6 fotografías históricas de abajo que creas que corresponde a esta pista y confirma tu elección.
                </p>
              </div>

              <GothicButton
                type="button"
                variant="destructive"
                size="md"
                glow="pink-strong"
                disabled={submitting || !selectedPhotoId}
                onClick={handleConfirmGuess}
                className="shrink-0"
              >
                <Check className="w-4 h-4" />
                <span>Confirmar fotografía</span>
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
                Pista enviada: «
                {formatAssociationWord(gameState.publishedClueWord || '')}»
              </p>
              <p className="text-xs text-[#8B8B99] leading-relaxed">
                {partnerName} está observando las 6 fotografías para descubrir cuál le señalaste
                {privateTargetPhoto
                  ? ` (${privateTargetPhoto.title})`
                  : ''}
                . El resultado se revelará automáticamente en cuanto confirme.
              </p>
            </div>
            <div className="text-xs font-mono text-[#8B8B99] shrink-0">
              Esperando elección...
            </div>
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
                ? `${partnerName} ya eligió una fotografía`
                : 'Elección enviada · Revelando la fotografía señalada'}
            </h4>
            <p className="text-xs text-[#8B8B99]">
              Verificando el objetivo secreto en servidor y actualizando la mesa con una nueva fotografía histórica...
            </p>
          </div>
          <GothicButton
            type="button"
            variant="primary"
            size="md"
            disabled={submitting}
            onClick={handleManualResolveRound}
            className="shrink-0"
          >
            Revelar resultado ahora
          </GothicButton>
        </GothicPanel>
      ) : null}

      {/* GALERÍA PRINCIPAL DE 6 FOTOGRAFÍAS HISTÓRICAS VISIBLES */}
      <div className="space-y-2.5">
        <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-[#8B8B99]">
          <span className="font-semibold text-white">
            Mesa compartida · 6 fotografías históricas visibles
          </span>
          <span>
            Pulsa el icono{' '}
            <Info className="w-3.5 h-3.5 inline align-text-bottom text-[#00E5FF]" />{' '}
            en cualquier imagen para consultar autoría, fuente y licencia
          </span>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3.5">
          {visiblePhotos.map((photo, idx) => {
            const isSecretTarget = Boolean(
              isClueGiver &&
                (gameState.turnStep === 'choose_clue' ||
                  gameState.turnStep === 'guess_photo' ||
                  gameState.turnStep === 'confirm_reveal') &&
                privateTargetAssignment?.targetPhotoId === photo.id
            );
            const isInteractive = Boolean(
              isGuesser && gameState.turnStep === 'guess_photo' && !submitting
            );
            const isSelectedGuess = Boolean(
              isGuesser &&
                gameState.turnStep === 'guess_photo' &&
                selectedPhotoId === photo.id
            );

            return (
              <HistoricalPhotoCard
                key={`${photo.id}-${idx}`}
                photo={photo}
                slotIndex={idx}
                isSecretTarget={isSecretTarget}
                isSelectedGuess={isSelectedGuess}
                isInteractive={isInteractive}
                onSelect={() => setSelectedPhotoId(photo.id)}
                onInspectCredits={(entry) => setCreditsPhoto(entry)}
              />
            );
          })}
        </div>
      </div>

      {/* HISTORIAL DE RONDAS COMPLETADAS */}
      {gameState.completedRounds.length > 0 && (
        <GothicPanel
          fill="var(--bg-primary)"
          stroke="var(--border-subtle)"
          contentClassName="p-6 space-y-2.5"
        >
          <div className="flex items-center justify-between gap-2">
            <h4 className="text-xs font-bold text-white flex items-center gap-1.5">
              <History className="w-3.5 h-3.5 text-[#00E5FF]" />
              <span>
                Historial de rondas ({gameState.completedRounds.length}/
                {gameState.totalRounds})
              </span>
            </h4>
            <span className="text-xs font-mono tabular-nums text-[#8B8B99]">
              {gameState.hitsCount} aciertos
            </span>
          </div>

          <div className="divide-y divide-[#2A2A35]">
            {gameState.completedRounds.map((round) => {
              const target = getHistoricalPhotoById(round.targetPhotoId);
              const giverLabel =
                round.clueGiverId === currentUserId ? 'Tú' : partnerName;
              return (
                <div
                  key={round.roundNumber}
                  className="py-2 flex flex-wrap items-center justify-between gap-2 text-xs"
                >
                  <div className="min-w-0 flex items-center gap-2">
                    <span className="font-mono tabular-nums text-[#8B8B99]">
                      R{round.roundNumber}
                    </span>
                    <span className="text-[#8B8B99]">{giverLabel}:</span>
                    <strong className="text-white">
                      «{formatAssociationWord(round.clueWord)}»
                    </strong>
                    <span className="text-[#8B8B99] hidden sm:inline">→</span>
                    <span className="text-[#E5E5F0] truncate max-w-[220px] sm:max-w-[300px]">
                      {target?.title || round.targetPhotoId}
                    </span>
                  </div>
                  <span
                    className={`font-semibold whitespace-nowrap ${
                      round.isHit ? 'text-[#00E5FF]' : 'text-[#FF007F]'
                    }`}
                  >
                    {round.isHit ? 'Acierto' : 'Sin acierto'}
                  </span>
                </div>
              );
            })}
          </div>
        </GothicPanel>
      )}

      {/* PIE CON CONTROL NO BLOQUEANTE Y PRIVACIDAD */}
      <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
        <div className="flex items-center gap-2 text-[11px] text-[#8B8B99]">
          <ShieldCheck className="w-4 h-4 text-[#00E5FF] shrink-0" />
          <span>
            Tus palabras no elegidas y tu foto asignada permanecerán ocultas hasta que se resuelva la ronda.
          </span>
        </div>

        <MutualForfeitControl
          stageNumber={2}
          currentUserId={currentUserId}
          partnerId={partnerId}
          partnerName={partnerName}
          forfeitRequestedBy={forfeitRequestedBy}
          submitting={submitting}
          onRequestForfeit={onRequestForfeit}
        />
      </div>

      {/* MODAL LIGERO DE CRÉDITOS, AUTORÍA Y LICENCIA DE LA FOTOGRAFÍA */}
      {creditsPhoto && (
        <div
          className="fixed inset-0 z-50 gothic-modal-backdrop overflow-y-auto flex items-center justify-center p-4"
          onClick={() => setCreditsPhoto(null)}
          role="dialog"
          aria-modal="true"
          aria-label={`Créditos de ${creditsPhoto.title}`}
        >
          <GothicFrame
            variant="escociaPanel"
            clipContent
            fill="var(--bg-surface)"
            stroke="var(--border-subtle)"
            strokeWidth={1.25}
            cornerRadius={14}
            className="w-full max-w-lg my-auto shadow-2xl"
            contentClassName="w-full"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="relative aspect-[16/10] bg-[#0F0F13]">
              <img
                src={creditsPhoto.imageUrl}
                alt={creditsPhoto.alt}
                referrerPolicy="no-referrer"
                className="w-full h-full object-contain bg-[#0F0F13]"
              />
              <GothicIconButton
                size="sm"
                tone="default"
                onClick={() => setCreditsPhoto(null)}
                className="absolute top-5 right-5"
                aria-label="Cerrar ficha de fotografía"
              >
                <X className="w-4 h-4" />
              </GothicIconButton>
            </div>
            <div className="p-6 space-y-3.5 text-xs">
              <div>
                <p className="text-[#00E5FF] font-mono text-[11px]">
                  {creditsPhoto.category} · {creditsPhoto.year}
                </p>
                <h4 className="font-display text-lg font-bold text-white mt-0.5">
                  {creditsPhoto.title}
                </h4>
              </div>

              <GothicDivider />

              <div className="space-y-1.5 text-[#E5E5F0]">
                <p>
                  <span className="text-[#8B8B99]">Autoría:</span>{' '}
                  {creditsPhoto.author}
                </p>
                <p>
                  <span className="text-[#8B8B99]">Fuente:</span>{' '}
                  {creditsPhoto.source}
                </p>
                <p>
                  <span className="text-[#8B8B99]">Licencia:</span>{' '}
                  {creditsPhoto.license}
                </p>
                <p className="text-[#8B8B99] leading-relaxed">
                  {creditsPhoto.usageTerms}
                </p>
              </div>

              <GothicDivider />

              <div className="flex items-center justify-between gap-2">
                <a
                  href={creditsPhoto.sourceUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="text-[#00E5FF] hover:underline font-semibold inline-flex items-center gap-1"
                >
                  <span>Ficha original en Wikimedia Commons</span>
                  <ExternalLink className="w-3.5 h-3.5" />
                </a>
                <GothicButton
                  type="button"
                  variant="secondary"
                  size="xs"
                  onClick={() => setCreditsPhoto(null)}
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
