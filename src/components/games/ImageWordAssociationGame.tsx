import React, { useEffect, useMemo, useRef, useState } from 'react';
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
  applyRoundResolution,
  computeAssociationScore,
  computeTargetCommitment,
  consumeClueWordInPrivateState,
  resolveVisiblePhotos,
} from '../../lib/imageWordAssociationEngine';

interface ImageWordAssociationGameProps {
  gameState: ImageWordAssociationGameState;
  privateState: AssociationPrivatePlayerState;
  currentUserId: string;
  partnerName: string;
  submitting: boolean;
  onPublishClue: (
    nextGameState: ImageWordAssociationGameState,
    nextPrivateState: AssociationPrivatePlayerState
  ) => Promise<void>;
  onSubmitGuess: (
    nextGameState: ImageWordAssociationGameState
  ) => Promise<void>;
  onResolveRound: (
    nextGameState: ImageWordAssociationGameState
  ) => Promise<void>;
  onAdvanceRound: (
    nextGameState: ImageWordAssociationGameState
  ) => Promise<void>;
  onFinishGame: (params: {
    outcome: 'won' | 'lost';
    summary: string;
    score: number;
    finalGameState: ImageWordAssociationGameState;
  }) => Promise<void>;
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

  return (
    <div
      className={`group relative rounded-xl overflow-hidden bg-[#0F0F13] border transition-all duration-150 flex flex-col ${
        isSecretTarget
          ? 'border-[#00E5FF] ring-2 ring-[#00E5FF]/50 shadow-[0_0_24px_rgba(0,229,255,0.22)]'
          : isSelectedGuess
            ? 'border-[#FF007F] ring-2 ring-[#FF007F]/50 shadow-[0_0_24px_rgba(255,0,127,0.25)]'
            : isInteractive
              ? 'border-[#2A2A35] hover:border-[#00E5FF]/80'
              : 'border-[#2A2A35]'
      }`}
    >
      <button
        type="button"
        disabled={!isInteractive}
        onClick={isInteractive ? onSelect : undefined}
        className={`relative aspect-[4/3] w-full overflow-hidden bg-[#14141C] text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#00E5FF] ${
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
            className={`w-full h-full object-cover transition-transform duration-200 ${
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
        <div className="pointer-events-none absolute inset-x-0 bottom-0 bg-gradient-to-t from-black/90 via-black/55 to-transparent pt-8 pb-2.5 px-3">
          <p className="text-xs font-bold text-white leading-snug line-clamp-2">
            {photo.title}
          </p>
          <p className="text-[11px] text-[#D1D1DC]/85 mt-0.5 truncate">
            #{slotIndex + 1} · {photo.year} · {photo.category}
          </p>
        </div>

        {/* Indicador exclusivo del emisor: fotografía asignada en secreto */}
        {isSecretTarget && (
          <div className="pointer-events-none absolute top-2 left-2 right-11 flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-[#0F0F13]/92 border border-[#00E5FF] text-[#00E5FF] text-[11px] font-bold shadow-lg">
            <Target className="w-3.5 h-3.5 shrink-0" />
            <span className="truncate">Tu foto secreta a señalar</span>
          </div>
        )}

        {/* Indicador del adivinador cuando marca una fotografía antes de confirmar */}
        {isSelectedGuess && !isSecretTarget && (
          <div className="pointer-events-none absolute top-2 left-2 right-11 flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-[#0F0F13]/92 border border-[#FF007F] text-[#FF007F] text-[11px] font-bold shadow-lg">
            <Check className="w-3.5 h-3.5 shrink-0" />
            <span className="truncate">Seleccionada</span>
          </div>
        )}
      </button>

      {/* Botón discreto de metadatos de autoría y licencia (accesible sin saturar la foto) */}
      <button
        type="button"
        onClick={(e) => {
          e.stopPropagation();
          onInspectCredits(photo);
        }}
        className="absolute top-2 right-2 w-8 h-8 rounded-lg bg-[#0F0F13]/85 border border-[#2A2A35] hover:border-[#00E5FF] text-[#D1D1DC] hover:text-[#00E5FF] flex items-center justify-center transition-colors cursor-pointer"
        title={`Créditos y licencia: ${photo.title}`}
        aria-label={`Ver créditos y licencia de ${photo.title}`}
      >
        <Info className="w-3.5 h-3.5" />
      </button>
    </div>
  );
};

export const ImageWordAssociationGame: React.FC<
  ImageWordAssociationGameProps
> = ({
  gameState,
  privateState,
  currentUserId,
  partnerName,
  submitting,
  onPublishClue,
  onSubmitGuess,
  onResolveRound,
  onAdvanceRound,
  onFinishGame,
}) => {
  const [selectedWord, setSelectedWord] = useState<string>('');
  const [selectedPhotoId, setSelectedPhotoId] = useState<string>('');
  const [creditsPhoto, setCreditsPhoto] =
    useState<HistoricalPhotoEntry | null>(null);
  const autoResolveGuardRef = useRef<string | null>(null);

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

  // Revelación automática instantánea por el emisor cuando el compañero envía su elección en vivo
  useEffect(() => {
    if (
      gameState.turnStep !== 'confirm_reveal' ||
      !isClueGiver ||
      !privateTargetAssignment ||
      !gameState.guessedPhotoId ||
      submitting
    ) {
      return;
    }

    const guardKey = `${gameState.roundNumber}:${gameState.guessedPhotoId}`;
    if (autoResolveGuardRef.current === guardKey) {
      return;
    }
    autoResolveGuardRef.current = guardKey;

    const resolvedState = applyRoundResolution(
      gameState,
      privateTargetAssignment.targetPhotoId
    );

    if (resolvedState.turnStep === 'finished') {
      const outcome: 'won' | 'lost' =
        resolvedState.outcome === 'won' ? 'won' : 'lost';
      const score = computeAssociationScore(
        resolvedState.hitsCount,
        resolvedState.completedRounds.length
      );
      void onFinishGame({
        outcome,
        summary:
          resolvedState.finishReason ||
          `Rondas completadas: ${resolvedState.hitsCount} de ${resolvedState.totalRounds} aciertos.`,
        score,
        finalGameState: resolvedState,
      });
    } else {
      void onResolveRound(resolvedState);
    }
  }, [
    gameState,
    isClueGiver,
    privateTargetAssignment,
    submitting,
    onFinishGame,
    onResolveRound,
  ]);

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
    if (
      !isClueGiver ||
      gameState.turnStep !== 'confirm_reveal' ||
      !privateTargetAssignment ||
      submitting
    ) {
      return;
    }

    const resolvedState = applyRoundResolution(
      gameState,
      privateTargetAssignment.targetPhotoId
    );

    if (resolvedState.turnStep === 'finished') {
      const outcome: 'won' | 'lost' =
        resolvedState.outcome === 'won' ? 'won' : 'lost';
      const score = computeAssociationScore(
        resolvedState.hitsCount,
        resolvedState.completedRounds.length
      );
      await onFinishGame({
        outcome,
        summary:
          resolvedState.finishReason ||
          `Rondas completadas: ${resolvedState.hitsCount} de ${resolvedState.totalRounds} aciertos.`,
        score,
        finalGameState: resolvedState,
      });
    } else {
      await onResolveRound(resolvedState);
    }
  };

  const handleStartNextRound = async () => {
    if (gameState.turnStep !== 'round_summary' || submitting) return;
    const nextState = advanceToNextAssociationRound(gameState);
    await onAdvanceRound(nextState);
  };

  const handleConcedeDefeat = async () => {
    if (submitting) return;
    const finalGameState: ImageWordAssociationGameState = {
      ...gameState,
      turnStep: 'finished',
      outcome: 'lost',
      finishReason: `Partida cerrada anticipadamente tras ${gameState.completedRounds.length} de ${gameState.totalRounds} rondas (${gameState.hitsCount} aciertos). Podéis avanzar a la Etapa 3 sin bloqueo.`,
    };
    await onFinishGame({
      outcome: 'lost',
      summary: finalGameState.finishReason || 'Partida cerrada como derrota.',
      score: computeAssociationScore(
        gameState.hitsCount,
        gameState.completedRounds.length
      ),
      finalGameState,
    });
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
      {/* Cabecera limpia de estado de ronda (sin píldoras decorativas) */}
      <div className="bg-[#0F0F13] border border-[#2A2A35] rounded-2xl p-4 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="space-y-0.5">
            <h3 className="text-sm sm:text-base font-bold text-white">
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

        {/* Barra de progreso de 6 rondas */}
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
                className={`h-2 rounded-full transition-colors ${
                  completed
                    ? completed.isHit
                      ? 'bg-[#00E5FF]'
                      : 'bg-[#FF007F]'
                    : isCurrent
                      ? 'bg-white/60'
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
      </div>

      {/* PANEL DE ACCIÓN DEL TURNO ACTUAL */}
      {gameState.turnStep === 'round_summary' && lastCompletedRound ? (
        <div
          className={`rounded-2xl border p-4 sm:p-5 space-y-4 ${
            lastCompletedRound.isHit
              ? 'bg-[#00E5FF]/8 border-[#00E5FF]/50'
              : 'bg-[#FF007F]/8 border-[#FF007F]/50'
          }`}
        >
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2.5">
              {lastCompletedRound.isHit ? (
                <CheckCircle2 className="w-5 h-5 text-[#00E5FF] shrink-0" />
              ) : (
                <XCircle className="w-5 h-5 text-[#FF007F] shrink-0" />
              )}
              <div>
                <h4 className="text-sm font-bold text-white">
                  {lastCompletedRound.isHit
                    ? `¡Acierto en la Ronda ${lastCompletedRound.roundNumber}!`
                    : `Ronda ${lastCompletedRound.roundNumber} resuelta sin coincidencia`}
                </h4>
                <p className="text-xs text-[#D1D1DC]">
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

            <button
              type="button"
              disabled={submitting}
              onClick={handleStartNextRound}
              className="min-h-[42px] px-5 py-2 rounded-full bg-[#00E5FF] text-[#0F0F13] font-extrabold text-xs flex items-center gap-1.5 cursor-pointer hover:opacity-95 transition-opacity whitespace-nowrap shrink-0 disabled:opacity-50"
            >
              <span>
                Pasar a la Ronda {gameState.roundNumber + 1} (cambian papeles)
              </span>
              <ArrowRight className="w-4 h-4" />
            </button>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
            {lastTargetPhoto && (
              <div className="rounded-xl bg-[#0F0F13] border border-[#2A2A35] p-3 flex items-center gap-3">
                <img
                  src={lastTargetPhoto.imageUrl}
                  alt={lastTargetPhoto.alt}
                  referrerPolicy="no-referrer"
                  className="w-16 h-12 rounded-lg object-cover shrink-0 bg-[#1A1A24]"
                />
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
              </div>
            )}

            {!lastCompletedRound.isHit && lastGuessedPhoto ? (
              <div className="rounded-xl bg-[#0F0F13] border border-[#2A2A35] p-3 flex items-center gap-3">
                <img
                  src={lastGuessedPhoto.imageUrl}
                  alt={lastGuessedPhoto.alt}
                  referrerPolicy="no-referrer"
                  className="w-16 h-12 rounded-lg object-cover shrink-0 bg-[#1A1A24]"
                />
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
              </div>
            ) : lastReplacementPhoto ? (
              <div className="rounded-xl bg-[#0F0F13] border border-[#2A2A35] p-3 flex items-center gap-3">
                <img
                  src={lastReplacementPhoto.imageUrl}
                  alt={lastReplacementPhoto.alt}
                  referrerPolicy="no-referrer"
                  className="w-16 h-12 rounded-lg object-cover shrink-0 bg-[#1A1A24]"
                />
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
              </div>
            ) : null}
          </div>
        </div>
      ) : gameState.turnStep === 'choose_clue' ? (
        isClueGiver ? (
          <div className="bg-[#0F0F13] border border-[#00E5FF]/45 rounded-2xl p-4 sm:p-5 space-y-4">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div className="space-y-1">
                <div className="flex items-center gap-2 text-xs font-bold text-[#00E5FF]">
                  <Target className="w-4 h-4 shrink-0" />
                  <span>Paso 1 · Elige 1 de tus 3 palabras secretas</span>
                </div>
                <p className="text-xs text-[#D1D1DC] leading-relaxed">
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
            <div className="space-y-2">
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
                    <button
                      key={word}
                      type="button"
                      disabled={submitting}
                      onClick={() => setSelectedWord(word)}
                      className={`min-h-[48px] px-4 py-3 rounded-xl border text-sm font-bold transition-all cursor-pointer flex items-center justify-between gap-2 ${
                        active
                          ? 'bg-[#00E5FF] text-[#0F0F13] border-[#00E5FF] shadow-[0_0_20px_rgba(0,229,255,0.3)]'
                          : 'bg-[#1A1A24] text-white border-[#2A2A35] hover:border-[#00E5FF]'
                      }`}
                    >
                      <span className="truncate">
                        {formatAssociationWord(word)}
                      </span>
                      {active ? (
                        <Check className="w-4 h-4 shrink-0" />
                      ) : (
                        <Sparkles className="w-3.5 h-3.5 text-[#8B8B99] shrink-0" />
                      )}
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
              <p className="text-[11px] text-[#8B8B99]">
                Al enviar, {partnerName} verá únicamente la palabra elegida y nunca tus otras 2 palabras ni cuál foto está marcada.
              </p>
              <button
                type="button"
                disabled={submitting || !selectedWord}
                onClick={handleConfirmClue}
                className="min-h-[44px] px-6 py-2.5 rounded-full bg-[#00E5FF] text-[#0F0F13] font-extrabold text-xs flex items-center gap-2 cursor-pointer shadow-[0_0_18px_rgba(0,229,255,0.35)] hover:opacity-95 transition-opacity whitespace-nowrap shrink-0 disabled:opacity-45"
              >
                <Send className="w-3.5 h-3.5" />
                <span>Enviar palabra pista</span>
              </button>
            </div>
          </div>
        ) : (
          <div className="bg-[#0F0F13] border border-[#2A2A35] rounded-2xl p-4 sm:p-5 space-y-3">
            <div className="flex items-start gap-3">
              <div className="w-9 h-9 rounded-xl bg-[#1A1A24] border border-[#2A2A35] flex items-center justify-center shrink-0">
                <Eye className="w-4 h-4 text-[#00E5FF]" />
              </div>
              <div className="space-y-1">
                <h4 className="text-sm font-bold text-white">
                  Esperando la palabra pista de {partnerName}
                </h4>
                <p className="text-xs text-[#8B8B99] leading-relaxed">
                  {partnerName} recibió en secreto una de las 6 fotografías de abajo y está eligiendo 1 de sus 3 palabras privadas para señalarla. Mientras tanto puedes explorar las 6 fotografías.
                </p>
              </div>
            </div>

            {/* Vista privada de tus propias 3 palabras reservadas para tu próximo turno */}
            <div className="pt-2 border-t border-[#2A2A35] flex flex-wrap items-center justify-between gap-2 text-xs">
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
          </div>
        )
      ) : gameState.turnStep === 'guess_photo' ? (
        isGuesser ? (
          <div className="bg-[#0F0F13] border border-[#FF007F]/50 rounded-2xl p-4 sm:p-5 space-y-3.5">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div className="space-y-1">
                <p className="text-xs font-semibold text-[#FF007F]">
                  Paso 2 · {partnerName} te envía esta palabra pista:
                </p>
                <p className="text-xl sm:text-2xl font-extrabold text-white tracking-tight">
                  «{formatAssociationWord(gameState.publishedClueWord || '')}»
                </p>
                <p className="text-xs text-[#8B8B99]">
                  Toca una de las 6 fotografías históricas de abajo que creas que corresponde a esta pista y confirma tu elección.
                </p>
              </div>

              <button
                type="button"
                disabled={submitting || !selectedPhotoId}
                onClick={handleConfirmGuess}
                className="min-h-[44px] px-6 py-2.5 rounded-full bg-[#FF007F] text-white font-extrabold text-xs flex items-center justify-center gap-2 cursor-pointer shadow-[0_0_20px_rgba(255,0,127,0.35)] hover:opacity-95 transition-opacity whitespace-nowrap shrink-0 disabled:opacity-45"
              >
                <Check className="w-4 h-4" />
                <span>Confirmar fotografía</span>
              </button>
            </div>
          </div>
        ) : (
          <div className="bg-[#0F0F13] border border-[#00E5FF]/40 rounded-2xl p-4 sm:p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="space-y-1">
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
          </div>
        )
      ) : gameState.turnStep === 'confirm_reveal' ? (
        <div className="bg-[#0F0F13] border border-[#00E5FF]/45 rounded-2xl p-4 sm:p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="space-y-1">
            <h4 className="text-sm font-bold text-white">
              {isClueGiver
                ? `${partnerName} ya eligió una fotografía`
                : 'Elección enviada · Revelando la fotografía señalada'}
            </h4>
            <p className="text-xs text-[#8B8B99]">
              {isClueGiver
                ? 'Verificando tu objetivo privado y actualizando la mesa con una nueva fotografía histórica...'
                : `Tu elección quedó registrada. Se revelará automáticamente en cuanto ${partnerName} sincronice esta ronda.`}
            </p>
          </div>
          {isClueGiver && (
            <button
              type="button"
              disabled={submitting}
              onClick={handleManualResolveRound}
              className="min-h-[42px] px-5 py-2 rounded-full bg-[#00E5FF] text-[#0F0F13] font-extrabold text-xs cursor-pointer whitespace-nowrap shrink-0 disabled:opacity-50"
            >
              Revelar resultado ahora
            </button>
          )}
        </div>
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
        <div className="bg-[#0F0F13] border border-[#2A2A35] rounded-2xl p-4 space-y-2.5">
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
                    <span className="text-[#D1D1DC] truncate max-w-[220px] sm:max-w-[300px]">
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
        </div>
      )}

      {/* PIE CON CONTROL NO BLOQUEANTE Y PRIVACIDAD */}
      <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
        <div className="flex items-center gap-2 text-[11px] text-[#8B8B99]">
          <ShieldCheck className="w-4 h-4 text-[#00E5FF] shrink-0" />
          <span>
            Tus palabras no elegidas y tu foto asignada permanecen cifradas en servidor con AES-256 hasta resolverse la ronda.
          </span>
        </div>

        <button
          type="button"
          disabled={
            submitting ||
            (gameState.completedRounds.length === 0 &&
              (!gameState.publishedClueWord ||
                gameState.turnStep === 'choose_clue'))
          }
          onClick={handleConcedeDefeat}
          title={
            gameState.completedRounds.length === 0 &&
            (!gameState.publishedClueWord ||
              gameState.turnStep === 'choose_clue')
              ? 'Jugad al menos una pista antes de poder cerrar la etapa'
              : undefined
          }
          className="min-h-[40px] px-4 py-2 rounded-full bg-[#0F0F13] border border-[#FF007F]/50 text-[#FF007F] hover:bg-[#FF007F] hover:text-white text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap shrink-0 disabled:opacity-45 disabled:cursor-not-allowed"
        >
          Cerrar partida y pasar a Etapa 3
        </button>
      </div>

      {/* MODAL LIGERO DE CRÉDITOS, AUTORÍA Y LICENCIA DE LA FOTOGRAFÍA */}
      {creditsPhoto && (
        <div
          className="fixed inset-0 z-50 bg-black/80 backdrop-blur-sm flex items-center justify-center p-4"
          onClick={() => setCreditsPhoto(null)}
          role="dialog"
          aria-modal="true"
          aria-label={`Créditos de ${creditsPhoto.title}`}
        >
          <div
            className="w-full max-w-lg bg-[#1A1A24] border border-[#2A2A35] rounded-2xl overflow-hidden shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="relative aspect-[16/10] bg-[#0F0F13]">
              <img
                src={creditsPhoto.imageUrl}
                alt={creditsPhoto.alt}
                referrerPolicy="no-referrer"
                className="w-full h-full object-contain bg-[#0F0F13]"
              />
              <button
                type="button"
                onClick={() => setCreditsPhoto(null)}
                className="absolute top-3 right-3 w-9 h-9 rounded-full bg-[#0F0F13]/90 border border-[#2A2A35] hover:border-[#00E5FF] text-white flex items-center justify-center cursor-pointer"
                aria-label="Cerrar ficha de fotografía"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="p-5 space-y-3 text-xs">
              <div>
                <p className="text-[#00E5FF] font-mono text-[11px]">
                  {creditsPhoto.category} · {creditsPhoto.year}
                </p>
                <h4 className="text-base font-bold text-white mt-0.5">
                  {creditsPhoto.title}
                </h4>
              </div>

              <div className="space-y-1.5 text-[#D1D1DC] border-t border-[#2A2A35] pt-3">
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

              <div className="flex items-center justify-between pt-2 border-t border-[#2A2A35]">
                <a
                  href={creditsPhoto.sourceUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="text-[#00E5FF] hover:underline font-semibold inline-flex items-center gap-1"
                >
                  <span>Ficha original en Wikimedia Commons</span>
                  <ExternalLink className="w-3.5 h-3.5" />
                </a>
                <button
                  type="button"
                  onClick={() => setCreditsPhoto(null)}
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
