import React, { Suspense, useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeft,
  Award,
  Ban,
  CalendarHeart,
  Check,
  CheckCircle2,
  ChevronRight,
  Dices,
  Edit3,
  Eye,
  Flag,
  Layers,
  Loader2,
  Lock,
  MoreVertical,
  ShieldCheck,
  Sparkles,
  Trophy,
  Unlock,
  XCircle,
} from 'lucide-react';
import {
  formatExternalContactChannels,
  formatProfileDisciplinesSummary,
  getPrimaryImageUrl,
  getSharedDisciplineHighlights,
} from '../lib/profileUtils';
import {
  STRAIK_PLAN_SUGGESTIONS,
  STRAIK_STAGES,
  getStageMetadata,
} from '../lib/straikExperienceUtils';
import { getPolyominoById } from '../lib/wordTetrisEngine';
import { getHistoricalPhotoById } from '../data/historicalPhotosCatalog';
import { getImpostorCharacterById } from '../data/impostorCharactersCatalog';
import { formatAssociationWord } from '../data/associationWordsCatalog';
import {
  SharedChoiceResolutionMode,
  getSharedChoiceGameById,
  isSharedChoiceGameId,
  normalizeSelectedPair,
} from '../lib/sharedChoiceEngine';
import { useStraikExperience } from '../hooks/useStraikExperience';
import { StraikUnlockablesVault } from './StraikUnlockablesVault';
import { MatchRecord, UserProfile } from '../types/models';
import { StraikStageNumber } from '../types/straikExperience';

const PrivateWordTetrisGame = React.lazy(() =>
  import('./games/PrivateWordTetrisGame').then((m) => ({
    default: m.PrivateWordTetrisGame,
  }))
);
const ImageWordAssociationGame = React.lazy(() =>
  import('./games/ImageWordAssociationGame').then((m) => ({
    default: m.ImageWordAssociationGame,
  }))
);
const ImpostorGame = React.lazy(() =>
  import('./games/ImpostorGame').then((m) => ({
    default: m.ImpostorGame,
  }))
);
const SharedChoiceStage = React.lazy(() =>
  import('./games/SharedChoiceStage').then((m) => ({
    default: m.SharedChoiceStage,
  }))
);

interface StraikExperienceContainerProps {
  match: MatchRecord;
  currentUserId: string;
  currentProfile: UserProfile | null;
  isPartnerOnline: boolean;
  onBackMobile: () => void;
  onOpenPartnerProfile: (partner: MatchRecord['partner']) => void;
  onOpenProfileEditor: () => void;
  onUnmatch: (matchId: string) => void;
  onRequestBlockUser: (match: MatchRecord) => void;
  onShowSnackbar: (message: string, type?: 'info' | 'error') => void;
}

export const StraikExperienceContainer: React.FC<
  StraikExperienceContainerProps
> = ({
  match,
  currentUserId,
  currentProfile,
  isPartnerOnline,
  onBackMobile,
  onOpenPartnerProfile,
  onOpenProfileEditor,
  onUnmatch,
  onRequestBlockUser,
  onShowSnackbar,
}) => {
  const [menuOpen, setMenuOpen] = useState<boolean>(false);
  const [showRewardsPanel, setShowRewardsPanel] = useState<boolean>(false);
  const menuRef = useRef<HTMLDivElement | null>(null);

  const partnerId = match.partner.id;

  useEffect(() => {
    setMenuOpen(false);
    setShowRewardsPanel(false);
  }, [match.id]);

  useEffect(() => {
    if (!menuOpen) return;

    const handlePointerDown = (event: PointerEvent) => {
      if (
        menuRef.current &&
        event.target instanceof Node &&
        !menuRef.current.contains(event.target)
      ) {
        setMenuOpen(false);
      }
    };

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setMenuOpen(false);
      }
    };

    document.addEventListener('pointerdown', handlePointerDown);
    window.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('pointerdown', handlePointerDown);
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [menuOpen]);

  const {
    experience,
    ownSecrets,
    ownPlanProposal,
    planDraftText,
    setPlanDraftText,
    savingPlan,
    editingPlanInline,
    setEditingPlanInline,
    revealedPlans,
    unlockedPartnerRewards,
    loading,
    submitting,
    viewedStage,
    setViewedStage,
    partnerInRoom,
    stage1PieceNames,
    stage1GameState,
    stage2GameState,
    ensuredStage2Private,
    stage3GameState,
    ensuredStage3Private,
    activeStageResult,
    isPartnerSubmitted,
    isStageResolved,
    isStage4Revealed,
    totalScore,
    winsCount,
    lossesCount,
    abandonedCount,
    unlockedMilestonesCount,
    needsPreGamePlanSetup,
    getSharedChoiceStateFor,
    handleSaveStraikPlan,
    handleStage1SavePrivateNames,
    handleStage1UpdateGameState,
    handleStage1FinishGame,
    handleStage2PublishClue,
    handleStage2SubmitGuess,
    handleStage2ResolveRound,
    handleStage2AdvanceRound,
    handleStage3PublishWords,
    handleStage3SubmitAccusation,
    handleStage3ResolveTurn,
    handleStage3StartTurn2,
    handleRequestStageForfeit,
    handleSharedChoicePhase1Submit,
    handleSharedChoicePhase2Submit,
    handleAdvanceToNextStage,
  } = useStraikExperience({
    match,
    currentUserId,
    onShowSnackbar,
  });

  const partnerAvatar = getPrimaryImageUrl(match.partner.media_urls);
  const partnerDisciplinesSummary = useMemo(
    () =>
      formatProfileDisciplinesSummary(match.partner, 3, {
        separator: ' · ',
      }),
    [match.partner]
  );
  const sharedDisciplineHighlights = useMemo(
    () => getSharedDisciplineHighlights(currentProfile, match.partner, 4),
    [currentProfile, match.partner]
  );

  const activeStageMeta = getStageMetadata(viewedStage);

  const missingProfileUnlockablesCount = useMemo(() => {
    let missing = 0;
    if (!currentProfile?.favorite_photo_url) missing += 1;
    if (!currentProfile?.proud_photo_url) missing += 1;
    if (!currentProfile?.favorite_cultural_work?.title) missing += 1;
    if (
      formatExternalContactChannels(currentProfile?.external_contacts)
        .length === 0
    ) {
      missing += 1;
    }
    return missing;
  }, [currentProfile]);

  const renderStageInteractiveBody = () => {
    if (!experience || !activeStageResult) return null;

    if (isStageResolved) {
      const revealedEntries = Object.entries(
        activeStageResult.revealed_secrets || {}
      );
      const canAdvance =
        experience.status !== 'completed' &&
        viewedStage === experience.current_stage;

      return (
        <div className="space-y-4">
          <div
            className={`rounded-2xl border p-5 space-y-3 ${
              activeStageResult.outcome === 'won'
                ? 'bg-[#00E5FF]/8 border-[#00E5FF]/50'
                : activeStageResult.outcome === 'abandoned'
                  ? 'bg-amber-500/10 border-amber-400/50'
                  : 'bg-[#FF007F]/8 border-[#FF007F]/45'
            }`}
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2.5">
                {activeStageResult.outcome === 'won' ? (
                  <Trophy className="w-5 h-5 text-[#00E5FF]" />
                ) : activeStageResult.outcome === 'abandoned' ? (
                  <Flag className="w-5 h-5 text-amber-300" />
                ) : (
                  <Flag className="w-5 h-5 text-[#FF007F]" />
                )}
                <span className="text-sm font-bold text-white">
                  {activeStageResult.outcome === 'won'
                    ? `Etapa ${viewedStage} superada`
                    : activeStageResult.outcome === 'abandoned'
                      ? `Etapa ${viewedStage} cerrada por abandono consensuado`
                      : `Etapa ${viewedStage} cerrada (derrota sin bloqueo)`}
                </span>
              </div>
              <span className="font-mono text-xs font-bold px-2.5 py-1 rounded-full bg-[#0F0F13] border border-[#2A2A35] text-[#00E5FF]">
                +{activeStageResult.score} pts
              </span>
            </div>
            <p className="text-xs sm:text-sm text-[#D1D1DC] leading-relaxed">
              {activeStageResult.summary}
            </p>
          </div>

          {/* Revelación controlada de los datos que antes eran privados */}
          {revealedEntries.length > 0 && (
            <div className="bg-[#0F0F13] border border-[#2A2A35] rounded-2xl p-4 space-y-3">
              <div className="flex items-center gap-2 text-xs font-bold text-[#00E5FF]">
                <Unlock className="w-4 h-4" />
                <span>Datos privados revelados al cerrar la etapa</span>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                {revealedEntries.map(([uid, payload]) => {
                  const isMe = uid === currentUserId;
                  const playerLabel = isMe ? 'Tú' : match.partner.full_name;

                  return (
                    <div
                      key={uid}
                      className="rounded-xl bg-[#1A1A24] border border-[#2A2A35] p-3.5 space-y-2"
                    >
                      <p className="text-xs font-bold text-white flex items-center justify-between">
                        <span>{playerLabel}</span>
                        <span
                          className={`text-[10px] font-mono ${
                            isMe ? 'text-[#00E5FF]' : 'text-[#FF007F]'
                          }`}
                        >
                          {isMe ? 'TU SECRETO' : 'STRAIK'}
                        </span>
                      </p>

                      {payload.kind === 'stage1' && (
                        <div className="space-y-1.5 text-xs text-[#8B8B99]">
                          <p className="text-[11px] text-[#8B8B99]">
                            Vocabulario secreto asignado a las piezas:
                          </p>
                          <div className="flex flex-wrap gap-1.5 pt-0.5">
                            {Object.entries(payload.pieceNames).map(
                              ([pieceId, word]) => {
                                const poly = getPolyominoById(pieceId);
                                return (
                                  <span
                                    key={pieceId}
                                    className="px-2.5 py-1 rounded-lg bg-[#0F0F13] border border-[#2A2A35] text-white text-[11px] flex items-center gap-1.5"
                                  >
                                    {poly && (
                                      <span className="text-[10px] font-mono text-[#00E5FF]">
                                        {poly.label}
                                      </span>
                                    )}
                                    <span>«{word}»</span>
                                  </span>
                                );
                              }
                            )}
                          </div>
                        </div>
                      )}

                      {payload.kind === 'stage2' && (
                        <div className="space-y-1.5 text-xs text-[#8B8B99]">
                          {payload.playerState &&
                          payload.playerState.playedClues.length > 0 ? (
                            payload.playerState.playedClues.map((clue) => {
                              const photo = getHistoricalPhotoById(
                                clue.targetPhotoId
                              );
                              return (
                                <div
                                  key={`s2-clue-${clue.roundNumber}`}
                                  className="rounded-lg bg-[#0F0F13] border border-[#2A2A35] px-2.5 py-2 space-y-0.5"
                                >
                                  <div className="flex items-center justify-between gap-2">
                                    <span className="font-mono text-[10px] text-[#00E5FF]">
                                      Ronda {clue.roundNumber}
                                    </span>
                                    <strong className="text-white">
                                      «{formatAssociationWord(clue.chosenWord)}»
                                    </strong>
                                  </div>
                                  <p className="text-[11px] text-[#D1D1DC] truncate">
                                    {photo?.title || clue.targetPhotoId}
                                  </p>
                                  {clue.otherSecretWords.length > 0 && (
                                    <p className="text-[10px] text-[#8B8B99]">
                                      Otras palabras en mano:{' '}
                                      {clue.otherSecretWords
                                        .map((w) => formatAssociationWord(w))
                                        .join(', ')}
                                    </p>
                                  )}
                                </div>
                              );
                            })
                          ) : (
                            <p className="text-[11px] text-[#8B8B99]">
                              Pistas secretas registradas en el historial de la partida.
                            </p>
                          )}
                        </div>
                      )}

                      {payload.kind === 'stage3' && (
                        <div className="space-y-1.5 text-xs text-[#8B8B99]">
                          {payload.playerState &&
                          Object.keys(payload.playerState.turns).length > 0 ? (
                            Object.entries(payload.playerState.turns).map(
                              ([turnNum, turnData]) => {
                                const fig = getImpostorCharacterById(
                                  turnData.secretCharacterId
                                );
                                return (
                                  <div
                                    key={`s3-turn-${turnNum}`}
                                    className="rounded-lg bg-[#0F0F13] border border-[#2A2A35] px-2.5 py-2 space-y-1"
                                  >
                                    <div className="flex items-center justify-between gap-2">
                                      <span className="font-mono text-[10px] text-[#FF007F]">
                                        Turno {turnNum} · Personaje asesino
                                      </span>
                                      <strong className="text-white truncate">
                                        {fig?.name || turnData.secretCharacterId}
                                      </strong>
                                    </div>
                                    {turnData.chosenWords && (
                                      <p className="text-[11px] text-[#D1D1DC]">
                                        2 palabras elegidas:{' '}
                                        <strong className="text-[#00E5FF]">
                                          «{formatAssociationWord(turnData.chosenWords[0])}»
                                        </strong>{' '}
                                        y{' '}
                                        <strong className="text-[#00E5FF]">
                                          «{formatAssociationWord(turnData.chosenWords[1])}»
                                        </strong>
                                      </p>
                                    )}
                                    <p className="text-[10px] text-[#8B8B99]">
                                      Lista de 7 palabras:{' '}
                                      {turnData.words7
                                        .map((w) => formatAssociationWord(w))
                                        .join(', ')}
                                    </p>
                                  </div>
                                );
                              }
                            )
                          ) : (
                            <p className="text-[11px] text-[#8B8B99]">
                              Asignación secreta registrada en el historial de la partida.
                            </p>
                          )}
                        </div>
                      )}

                      {(payload.kind === 'stage4' ||
                        payload.kind === 'stage5') && (
                        <div className="space-y-1.5 text-xs text-[#8B8B99]">
                          {Array.isArray(payload.selectedPair) &&
                          payload.selectedPair.length === 2 ? (
                            <>
                              <p className="text-[11px] text-[#8B8B99]">
                                Par de 2 juegos elegido en Fase 1:
                              </p>
                              <div className="space-y-1">
                                {payload.selectedPair.map((gid) => (
                                  <p
                                    key={`${uid}-pair-${gid}`}
                                    className="text-white font-semibold"
                                  >
                                    · {getSharedChoiceGameById(gid)?.title || gid}
                                  </p>
                                ))}
                              </div>
                              {payload.tiebreakPick && (
                                <p className="text-[11px] text-[#00E5FF] pt-1">
                                  Desempate elegido:{' '}
                                  <strong>
                                    {getSharedChoiceGameById(
                                      payload.tiebreakPick
                                    )?.title || payload.tiebreakPick}
                                  </strong>
                                </p>
                              )}
                            </>
                          ) : (
                            <p className="text-white font-semibold">
                              Elección registrada
                            </p>
                          )}
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            </div>
          )}

          {/* Resultado destacado del juego ganador en Etapas 4 y 5 */}
          {(viewedStage === 4 || viewedStage === 5) &&
            activeStageResult.shared_choice_state?.winningGameId && (
              <div className="bg-[#0F0F13] border border-[#00E5FF]/45 rounded-2xl p-4 flex flex-wrap items-center justify-between gap-3">
                <div className="space-y-0.5">
                  <p className="text-[10px] font-mono uppercase tracking-wider text-[#00E5FF]">
                    Juego seleccionado en la Etapa {viewedStage}
                  </p>
                  <p className="text-sm sm:text-base font-extrabold text-white">
                    {getSharedChoiceGameById(
                      activeStageResult.shared_choice_state.winningGameId
                    )?.title ||
                      activeStageResult.shared_choice_state.winningGameId}
                  </p>
                </div>
                {activeStageResult.shared_choice_state.resolutionMode && (
                  <span className="inline-flex items-center gap-1.5 text-[11px] font-mono text-[#D1D1DC] px-3 py-1 rounded-full bg-[#1A1A24] border border-[#2A2A35]">
                    {activeStageResult.shared_choice_state.resolutionMode ===
                      'tiebreak_random' && (
                      <Dices className="w-3.5 h-3.5 text-[#FF007F]" />
                    )}
                    <span>
                      {(
                        {
                          unique_overlap: 'Coincidencia única (2 de 3)',
                          tiebreak_unanimous: 'Desempate unánime',
                          tiebreak_random: 'Desempate aleatorio',
                        } as Record<SharedChoiceResolutionMode, string>
                      )[activeStageResult.shared_choice_state.resolutionMode]}
                    </span>
                  </span>
                )}
              </div>
            )}

          {/* Recompensa progresiva real de esta etapa */}
          <StraikUnlockablesVault
            experience={experience}
            currentUserId={currentUserId}
            currentProfile={currentProfile}
            partner={match.partner}
            partnerUnlockedRewards={unlockedPartnerRewards}
            ownPlanProposal={ownPlanProposal}
            revealedPlans={revealedPlans}
            onlyStage={viewedStage}
            onOpenProfileEditor={onOpenProfileEditor}
            onShowSnackbar={onShowSnackbar}
          />

          {canAdvance && (
            <button
              type="button"
              disabled={submitting}
              onClick={() => handleAdvanceToNextStage(viewedStage)}
              className="w-full min-h-[48px] px-6 py-3 rounded-full bg-[#00E5FF] text-[#0F0F13] font-extrabold text-sm flex items-center justify-center gap-2 shadow-[0_0_24px_rgba(0,229,255,0.35)] hover:opacity-95 transition-opacity cursor-pointer disabled:opacity-50"
            >
              <span>
                {viewedStage === 5
                  ? 'Completar experiencia de 5 etapas'
                  : `Continuar a la Etapa ${viewedStage + 1}`}
              </span>
              <ChevronRight className="w-4 h-4" />
            </button>
          )}
        </div>
      );
    }

    const stageLoadingFallback = (
      <div className="flex items-center justify-center min-h-[260px] rounded-2xl bg-[#0F0F13] border border-[#2A2A35] p-8">
        <Loader2 className="w-7 h-7 text-[#00E5FF] animate-spin" />
      </div>
    );

    // ETAPA 1: PIEZAS Y PALABRAS
    if (viewedStage === 1 && stage1GameState) {
      return (
        <Suspense fallback={stageLoadingFallback}>
          <PrivateWordTetrisGame
            gameState={stage1GameState}
            currentUserId={currentUserId}
            partnerId={partnerId}
            partnerName={match.partner.full_name}
            ownPieceNames={stage1PieceNames}
            forfeitRequestedBy={experience.stage_results['1'].forfeit_requested_by}
            submitting={submitting}
            onSavePrivateNames={handleStage1SavePrivateNames}
            onUpdateGameState={handleStage1UpdateGameState}
            onFinishGame={handleStage1FinishGame}
            onRequestForfeit={(cancel) => handleRequestStageForfeit(1, cancel)}
          />
        </Suspense>
      );
    }

    // ETAPA 2: ASOCIACIÓN DE IMÁGENES Y PALABRAS
    if (viewedStage === 2 && stage2GameState && ensuredStage2Private) {
      return (
        <Suspense fallback={stageLoadingFallback}>
          <ImageWordAssociationGame
            gameState={stage2GameState}
            privateState={ensuredStage2Private.state}
            currentUserId={currentUserId}
            partnerId={partnerId}
            partnerName={match.partner.full_name}
            forfeitRequestedBy={experience.stage_results['2'].forfeit_requested_by}
            submitting={submitting}
            onPublishClue={handleStage2PublishClue}
            onSubmitGuess={handleStage2SubmitGuess}
            onResolveRound={handleStage2ResolveRound}
            onAdvanceRound={handleStage2AdvanceRound}
            onRequestForfeit={(cancel) => handleRequestStageForfeit(2, cancel)}
          />
        </Suspense>
      );
    }

    // ETAPA 3: EL IMPOSTOR
    if (viewedStage === 3 && stage3GameState && ensuredStage3Private) {
      return (
        <Suspense fallback={stageLoadingFallback}>
          <ImpostorGame
            gameState={stage3GameState}
            privateState={ensuredStage3Private.state}
            currentUserId={currentUserId}
            partnerId={partnerId}
            partnerName={match.partner.full_name}
            forfeitRequestedBy={experience.stage_results['3'].forfeit_requested_by}
            submitting={submitting}
            onPublishWords={handleStage3PublishWords}
            onSubmitAccusation={handleStage3SubmitAccusation}
            onResolveTurn={handleStage3ResolveTurn}
            onStartTurn2={handleStage3StartTurn2}
            onRequestForfeit={(cancel) => handleRequestStageForfeit(3, cancel)}
          />
        </Suspense>
      );
    }

    // ETAPAS 4 Y 5: PRIMERA Y SEGUNDA ELECCIÓN COMPARTIDA
    if (viewedStage === 4 || viewedStage === 5) {
      const choiceState = getSharedChoiceStateFor(experience, viewedStage);
      const ownStageSecret = ownSecrets[viewedStage]?.secret_payload;
      const ownSavedPair =
        ownStageSecret &&
        (ownStageSecret.kind === 'stage4' || ownStageSecret.kind === 'stage5')
          ? normalizeSelectedPair(ownStageSecret.selectedPair)
          : null;
      const ownSavedTiebreakPick =
        ownStageSecret &&
        (ownStageSecret.kind === 'stage4' || ownStageSecret.kind === 'stage5') &&
        isSharedChoiceGameId(ownStageSecret.tiebreakPick)
          ? ownStageSecret.tiebreakPick
          : null;

      return (
        <Suspense fallback={stageLoadingFallback}>
          <SharedChoiceStage
            stageNumber={viewedStage}
            gameState={choiceState}
            currentUserId={currentUserId}
            partnerId={partnerId}
            partnerName={match.partner.full_name}
            ownSavedPair={ownSavedPair}
            ownSavedTiebreakPick={ownSavedTiebreakPick}
            submitting={submitting}
            onSubmitPhase1Pair={(pair) =>
              handleSharedChoicePhase1Submit(viewedStage, pair)
            }
            onSubmitPhase2Tiebreak={(pick) =>
              handleSharedChoicePhase2Submit(viewedStage, pick)
            }
          />
        </Suspense>
      );
    }

    return null;
  };

  return (
    <div className="flex flex-col h-full w-full overflow-hidden bg-[#1A1A24]">
      {/* Cabecera fija del Straik */}
      <div className="shrink-0 z-20 w-full px-3 sm:px-5 py-3 bg-[#0F0F13] border-b border-[#2A2A35] flex items-center justify-between gap-2">
        <div className="flex items-center gap-2 sm:gap-3 min-w-0 flex-1">
          <button
            type="button"
            onClick={onBackMobile}
            className="md:hidden w-9 h-9 rounded-full bg-[#1A1A24] border border-[#2A2A35] flex items-center justify-center text-white shrink-0 cursor-pointer"
            aria-label="Volver a la lista de Straiks"
          >
            <ArrowLeft className="w-4 h-4" />
          </button>

          <button
            type="button"
            onClick={() => onOpenPartnerProfile(match.partner)}
            className="flex items-center gap-2.5 sm:gap-3 min-w-0 flex-1 text-left group cursor-pointer"
            title={`Ver perfil de ${match.partner.full_name}`}
          >
            <div className="relative shrink-0">
              <div className="w-9 h-9 sm:w-10 sm:h-10 rounded-full bg-[#1A1A24] border border-[#2A2A35] group-hover:border-[#00E5FF] overflow-hidden flex items-center justify-center transition-colors">
                {partnerAvatar ? (
                  <img
                    src={partnerAvatar}
                    alt={match.partner.full_name}
                    referrerPolicy="no-referrer"
                    className="w-full h-full object-cover"
                  />
                ) : (
                  <span className="text-sm font-bold text-[#00E5FF]">
                    {(match.partner.full_name?.[0] || 'S').toUpperCase()}
                  </span>
                )}
              </div>
              {isPartnerOnline && (
                <span
                  className="absolute bottom-0 right-0 w-2.5 h-2.5 sm:w-3 sm:h-3 rounded-full bg-emerald-400 ring-2 ring-[#0F0F13] shadow-[0_0_8px_rgba(52,211,153,0.85)]"
                  title="Activo ahora"
                  aria-label="Usuario activo ahora"
                />
              )}
            </div>
            <div className="min-w-0 flex-1">
              <h3 className="text-sm sm:text-base font-bold text-white group-hover:text-[#00E5FF] transition-colors truncate">
                {match.partner.full_name}
              </h3>
              <p className="text-[11px] sm:text-xs text-[#8B8B99] truncate">
                {partnerInRoom ? (
                  <span className="text-[#00E5FF] font-semibold">
                    En la experiencia ahora ·{' '}
                  </span>
                ) : null}
                {match.partner.city_name}
                {partnerDisciplinesSummary
                  ? ` · ${partnerDisciplinesSummary}`
                  : ''}
              </p>
            </div>
          </button>
        </div>

        <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
          <button
            type="button"
            onClick={() => setShowRewardsPanel((prev) => !prev)}
            className={`min-h-[36px] sm:min-h-[38px] px-3 py-1.5 rounded-full border text-xs font-bold flex items-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap ${
              showRewardsPanel
                ? 'bg-[#00E5FF] text-[#0F0F13] border-[#00E5FF]'
                : 'bg-[#1A1A24] border-[#2A2A35] text-white hover:border-[#00E5FF]'
            }`}
            title="Desbloqueos progresivos de este Straik"
          >
            <Award className="w-3.5 h-3.5 shrink-0" />
            <span className="font-mono">{unlockedMilestonesCount}/5</span>
          </button>

          <button
            type="button"
            onClick={() => onOpenPartnerProfile(match.partner)}
            className="min-h-[36px] sm:min-h-[38px] px-3 sm:px-4 py-1.5 rounded-full bg-[#1A1A24] border border-[#00E5FF] text-[#00E5FF] hover:bg-[#00E5FF] hover:text-[#0F0F13] font-bold text-xs flex items-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap"
          >
            <Eye className="w-3.5 h-3.5 shrink-0" />
            <span className="hidden sm:inline">Ver perfil</span>
          </button>

          <button
            type="button"
            onClick={() => onRequestBlockUser(match)}
            className="min-h-[36px] sm:min-h-[38px] px-3 sm:px-3.5 py-1.5 rounded-full bg-[#1A1A24] border border-red-500/40 text-red-400 hover:bg-red-500/15 hover:border-red-500 hover:text-red-300 font-semibold text-xs flex items-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap"
            title={`Bloquear a ${match.partner.full_name}`}
            aria-label="Bloquear usuario"
          >
            <Ban className="w-3.5 h-3.5 shrink-0" />
            <span className="hidden lg:inline">Bloquear usuario</span>
          </button>

          <div ref={menuRef} className="relative">
            <button
              type="button"
              onClick={() => setMenuOpen((prev) => !prev)}
              aria-expanded={menuOpen}
              aria-haspopup="menu"
              className="w-9 h-9 sm:w-10 sm:h-10 rounded-full bg-[#1A1A24] border border-[#2A2A35] hover:border-[#00E5FF] flex items-center justify-center text-white cursor-pointer"
              aria-label="Opciones del Straik"
            >
              <MoreVertical className="w-4 h-4" />
            </button>

            {menuOpen && (
              <div className="absolute right-0 mt-2 w-52 bg-[#1A1A24] border border-[#2A2A35] rounded-xl shadow-2xl py-1.5 z-30">
                <button
                  type="button"
                  onClick={() => {
                    setMenuOpen(false);
                    onUnmatch(match.id);
                  }}
                  className="w-full text-left px-4 py-2.5 text-xs font-semibold text-white hover:bg-[#0F0F13] transition-colors cursor-pointer"
                >
                  Deshacer Straik
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setMenuOpen(false);
                    onRequestBlockUser(match);
                  }}
                  className="w-full text-left px-4 py-2.5 text-xs font-semibold text-red-400 hover:bg-[#0F0F13] flex items-center gap-2 transition-colors cursor-pointer"
                >
                  <Ban className="w-3.5 h-3.5 shrink-0" />
                  <span>Bloquear usuario</span>
                </button>
              </div>
            )}
          </div>
        </div>
      </div>

      {/* Cuerpo principal desplazable de la experiencia de 5 etapas */}
      {loading || !experience ? (
        <div className="flex-1 flex items-center justify-center p-8">
          <Loader2 className="w-7 h-7 text-[#00E5FF] animate-spin" />
        </div>
      ) : needsPreGamePlanSetup ? (
        <div className="flex-1 min-h-0 overflow-y-auto px-4 sm:px-6 py-6 flex items-start md:items-center justify-center">
          <div className="w-full max-w-xl bg-[#0F0F13] border border-[#2A2A35] rounded-2xl p-5 sm:p-6 space-y-5 shadow-2xl">
            <div className="space-y-2">
              <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-[#1A1A24] border border-[#FF007F]/45 text-[#FF007F] text-[11px] font-mono font-bold">
                <CalendarHeart className="w-3.5 h-3.5" />
                <span>ANTES DE EMPEZAR · PLAN EXCLUSIVO DE ESTE STRAIK</span>
              </div>
              <h2 className="text-lg sm:text-xl font-extrabold text-white">
                ¿Qué plan propondrías para quedar con {match.partner.full_name}?
              </h2>
              <p className="text-xs text-[#8B8B99] leading-relaxed">
                Escribe una idea breve pensada solo para esta conexión. Se guarda únicamente para este Straik y permanecerá secreta hasta desbloquearse tras la Etapa 4.
              </p>
              {sharedDisciplineHighlights.length > 0 && (
                <div className="flex flex-wrap items-center gap-1.5 pt-1">
                  <span className="text-[10px] font-mono uppercase tracking-wider text-[#00E5FF]">
                    Afinidad:
                  </span>
                  {sharedDisciplineHighlights.map((item) => (
                    <span
                      key={`plan-affinity-${item.id}`}
                      className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full bg-[#1A1A24] border border-[#00E5FF]/40 text-[11px] font-semibold text-white"
                    >
                      <span aria-hidden="true">{item.icon}</span>
                      <span>{item.label}</span>
                    </span>
                  ))}
                </div>
              )}
            </div>

            <form onSubmit={handleSaveStraikPlan} className="space-y-4">
              <div className="space-y-2">
                <textarea
                  rows={3}
                  maxLength={240}
                  value={planDraftText}
                  onChange={(e) => setPlanDraftText(e.target.value)}
                  placeholder={`Ej. Tomar un café en ${match.partner.city_name || 'tu ciudad'} y organizar una quedada o actividad juntos...`}
                  className="w-full rounded-xl bg-[#1A1A24] border border-[#2A2A35] focus:border-[#00E5FF] focus:outline-none p-3.5 text-sm text-white transition-colors resize-none"
                />
                <div className="flex items-center justify-between text-[11px] text-[#8B8B99]">
                  <span>Privado hasta la Etapa 4 · No afecta a tus otros Straiks</span>
                  <span className="font-mono">{planDraftText.length}/240</span>
                </div>
              </div>

              <div className="space-y-1.5">
                <p className="text-[11px] font-semibold text-[#8B8B99]">
                  Inspiración rápida (opcional):
                </p>
                <div className="flex flex-wrap gap-1.5">
                  {STRAIK_PLAN_SUGGESTIONS.map((suggestion) => (
                    <button
                      key={suggestion}
                      type="button"
                      onClick={() => setPlanDraftText(suggestion)}
                      className="px-3 py-1.5 rounded-full bg-[#1A1A24] border border-[#2A2A35] hover:border-[#00E5FF] text-[11px] text-[#D1D1DC] hover:text-white transition-colors cursor-pointer text-left"
                    >
                      {suggestion}
                    </button>
                  ))}
                </div>
              </div>

              <button
                type="submit"
                disabled={savingPlan || planDraftText.trim().length < 4}
                className="w-full min-h-[48px] px-6 py-3 rounded-full bg-[#00E5FF] text-[#0F0F13] font-extrabold text-sm flex items-center justify-center gap-2 shadow-[0_0_24px_rgba(0,229,255,0.35)] hover:opacity-95 transition-opacity cursor-pointer disabled:opacity-45"
              >
                <Sparkles className="w-4 h-4" />
                <span>
                  {savingPlan
                    ? 'Guardando plan...'
                    : 'Guardar plan y comenzar Etapa 1'}
                </span>
              </button>
            </form>

            {missingProfileUnlockablesCount > 0 && (
              <div className="rounded-xl bg-[#1A1A24] border border-[#2A2A35] px-3.5 py-2.5 flex flex-wrap items-center justify-between gap-2 text-[11px] text-[#8B8B99]">
                <span>
                  Aún tienes {missingProfileUnlockablesCount} dato(s) desbloqueable(s) sin configurar en tu perfil (fotos, obra cultural o contacto externo).
                </span>
                <button
                  type="button"
                  onClick={onOpenProfileEditor}
                  className="text-[#00E5FF] font-bold hover:underline cursor-pointer shrink-0"
                >
                  Configurar en Perfil
                </button>
              </div>
            )}
          </div>
        </div>
      ) : (
        <div className="flex-1 min-h-0 overflow-y-auto px-4 sm:px-6 py-4 space-y-5">
          {/* Barra compacta del plan personalizado exclusivo de este Straik */}
          {!isStage4Revealed && (
            <div className="bg-[#0F0F13] border border-[#2A2A35] rounded-2xl px-4 py-3 space-y-2.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2 min-w-0">
                  <CalendarHeart className="w-4 h-4 text-[#FF007F] shrink-0" />
                  <p className="text-xs text-[#D1D1DC] truncate">
                    {ownPlanProposal ? (
                      <>
                        <span className="font-bold text-white">
                          Tu plan para {match.partner.full_name}:
                        </span>{' '}
                        <span className="italic">
                          &ldquo;{ownPlanProposal.plan_text}&rdquo;
                        </span>
                      </>
                    ) : (
                      <span>
                        Aún no has guardado tu propuesta de plan para {match.partner.full_name}.
                      </span>
                    )}
                  </p>
                </div>
                <div className="flex items-center gap-2 shrink-0">
                  {experience.plan_ready_by?.[partnerId] && (
                    <span className="text-[10px] font-mono px-2 py-0.5 rounded-full bg-emerald-500/15 border border-emerald-400/40 text-emerald-300">
                      {match.partner.full_name} ya guardó su plan
                    </span>
                  )}
                  <button
                    type="button"
                    onClick={() => {
                      setPlanDraftText(ownPlanProposal?.plan_text || '');
                      setEditingPlanInline((prev) => !prev);
                    }}
                    className="px-3 py-1 rounded-full bg-[#1A1A24] border border-[#2A2A35] hover:border-[#00E5FF] text-[11px] font-semibold text-[#00E5FF] flex items-center gap-1 cursor-pointer"
                  >
                    <Edit3 className="w-3 h-3" />
                    <span>{ownPlanProposal ? 'Editar plan' : 'Añadir plan'}</span>
                  </button>
                </div>
              </div>

              {editingPlanInline && (
                <form
                  onSubmit={handleSaveStraikPlan}
                  className="pt-2 border-t border-[#2A2A35] flex flex-col sm:flex-row gap-2"
                >
                  <input
                    type="text"
                    maxLength={240}
                    value={planDraftText}
                    onChange={(e) => setPlanDraftText(e.target.value)}
                    placeholder={`Propuesta de plan solo para ${match.partner.full_name}...`}
                    className="flex-1 bg-[#1A1A24] border border-[#2A2A35] focus:border-[#00E5FF] focus:outline-none rounded-xl px-3 py-2 text-xs text-white"
                  />
                  <div className="flex items-center gap-2 shrink-0">
                    <button
                      type="button"
                      onClick={() => setEditingPlanInline(false)}
                      className="min-h-[36px] px-3 py-1.5 rounded-full bg-[#1A1A24] border border-[#2A2A35] text-[#8B8B99] text-xs font-semibold cursor-pointer"
                    >
                      Cancelar
                    </button>
                    <button
                      type="submit"
                      disabled={savingPlan || planDraftText.trim().length < 4}
                      className="min-h-[36px] px-4 py-1.5 rounded-full bg-[#00E5FF] text-[#0F0F13] text-xs font-bold cursor-pointer disabled:opacity-45"
                    >
                      {savingPlan ? 'Guardando...' : 'Guardar'}
                    </button>
                  </div>
                </form>
              )}
            </div>
          )}

          {/* Barra de progreso de 5 etapas */}
          <div className="bg-[#0F0F13] border border-[#2A2A35] rounded-2xl p-3.5 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <Layers className="w-4 h-4 text-[#00E5FF]" />
                <span className="text-xs font-bold text-white">
                  {experience.status === 'completed'
                    ? 'Recorrido de 5 etapas completado'
                    : `Conexión Straik · Etapa ${experience.current_stage} de 5`}
                </span>
              </div>
              <div className="flex items-center gap-2 text-[11px] font-mono text-[#8B8B99]">
                <span className="px-2 py-0.5 rounded-md bg-[#1A1A24] border border-[#2A2A35] text-[#00E5FF]">
                  Semilla {experience.seed}
                </span>
                <span>{totalScore} pts</span>
              </div>
            </div>

            <div className="grid grid-cols-5 gap-1.5 sm:gap-2">
              {STRAIK_STAGES.map((stageMeta) => {
                const key = `${stageMeta.number}` as `${StraikStageNumber}`;
                const res = experience.stage_results[key];
                const isUnlocked =
                  experience.status === 'completed' ||
                  stageMeta.number <= experience.current_stage;
                const isViewed = viewedStage === stageMeta.number;

                return (
                  <button
                    key={stageMeta.id}
                    type="button"
                    disabled={!isUnlocked}
                    onClick={() => setViewedStage(stageMeta.number)}
                    className={`px-2 py-2 rounded-xl border text-left transition-all flex flex-col gap-1 ${
                      isViewed
                        ? 'bg-[#1A1A24] border-[#00E5FF] shadow-[0_0_12px_rgba(0,229,255,0.2)]'
                        : isUnlocked
                          ? 'bg-[#1A1A24]/60 border-[#2A2A35] hover:border-[#00E5FF]/50 cursor-pointer'
                          : 'bg-[#0F0F13] border-[#2A2A35]/60 opacity-45 cursor-not-allowed'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-1">
                      <span className="font-mono text-[10px] font-bold text-[#8B8B99]">
                        E{stageMeta.number}
                      </span>
                      {res.outcome === 'won' ? (
                        <CheckCircle2 className="w-3.5 h-3.5 text-[#00E5FF] shrink-0" />
                      ) : res.outcome === 'lost' ? (
                        <XCircle className="w-3.5 h-3.5 text-[#FF007F] shrink-0" />
                      ) : res.outcome === 'abandoned' ? (
                        <Flag className="w-3.5 h-3.5 text-amber-300 shrink-0" />
                      ) : !isUnlocked ? (
                        <Lock className="w-3 h-3 text-[#8B8B99] shrink-0" />
                      ) : (
                        <span className="w-2 h-2 rounded-full bg-[#00E5FF] shrink-0" />
                      )}
                    </div>
                    <span className="text-[10px] sm:text-[11px] font-semibold text-white truncate">
                      {stageMeta.shortTitle}
                    </span>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Bóveda persistente de desbloqueos progresivos por match_id */}
          {showRewardsPanel && (
            <StraikUnlockablesVault
              experience={experience}
              currentUserId={currentUserId}
              currentProfile={currentProfile}
              partner={match.partner}
              partnerUnlockedRewards={unlockedPartnerRewards}
              ownPlanProposal={ownPlanProposal}
              revealedPlans={revealedPlans}
              onOpenProfileEditor={onOpenProfileEditor}
              onShowSnackbar={onShowSnackbar}
            />
          )}

          {/* Banner de recorrido finalizado */}
          {experience.status === 'completed' && (
            <div className="rounded-2xl bg-gradient-to-r from-[#00E5FF]/15 via-[#1A1A24] to-[#FF007F]/15 border border-[#00E5FF]/50 p-5 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2.5">
                  <Trophy className="w-5 h-5 text-[#00E5FF]" />
                  <h3 className="text-base font-extrabold text-white">
                    ¡Experiencia de 5 etapas completada!
                  </h3>
                </div>
                <span className="font-mono text-xs font-bold text-[#00E5FF]">
                  {winsCount} victorias · {lossesCount} derrotas
                  {abandonedCount > 0 ? ` · ${abandonedCount} abandonos` : ''} · {totalScore} pts
                </span>
              </div>
              <p className="text-xs text-[#D1D1DC] leading-relaxed">
                Habéis completado los tres minijuegos y las dos elecciones compartidas con {match.partner.full_name}. Ya tenéis desbloqueados todos los contenidos progresivos y los contactos externos para seguir fuera de la app.
              </p>
              <div className="flex flex-wrap items-center gap-2 pt-1">
                <button
                  type="button"
                  onClick={() => setShowRewardsPanel(true)}
                  className="min-h-[38px] px-4 py-1.5 rounded-full bg-[#00E5FF] text-[#0F0F13] font-bold text-xs flex items-center gap-1.5 cursor-pointer hover:opacity-90 transition-opacity"
                >
                  <Sparkles className="w-3.5 h-3.5" />
                  <span>Ver todos los desbloqueos (5/5)</span>
                </button>
              </div>
            </div>
          )}

          {/* Tarjeta principal de la etapa seleccionada */}
          <div className="bg-[#1A1A24] border border-[#2A2A35] rounded-2xl p-4 sm:p-5 space-y-5">
            <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3 border-b border-[#2A2A35] pb-4">
              <div className="space-y-1">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="font-mono text-[11px] font-bold uppercase tracking-wider px-2.5 py-0.5 rounded-full bg-[#0F0F13] border border-[#00E5FF]/40 text-[#00E5FF]">
                    Etapa {activeStageMeta.number} · {activeStageMeta.category}
                  </span>
                  {isPartnerSubmitted && !isStageResolved && (
                    <span className="text-[11px] font-semibold px-2.5 py-0.5 rounded-full bg-emerald-500/15 border border-emerald-400/40 text-emerald-300 flex items-center gap-1">
                      <Check className="w-3 h-3" />
                      <span>{match.partner.full_name} ya bloqueó su jugada</span>
                    </span>
                  )}
                </div>
                <h2 className="text-lg font-extrabold text-white">
                  {activeStageMeta.title}
                </h2>
                <p className="text-xs text-[#8B8B99] leading-relaxed">
                  {activeStageMeta.subtitle}
                </p>
              </div>
            </div>

            <div className="rounded-xl bg-[#0F0F13] border border-[#2A2A35] px-3.5 py-2.5 flex items-center gap-2.5 text-[11px] text-[#8B8B99]">
              <ShieldCheck className="w-4 h-4 text-[#00E5FF] shrink-0" />
              <span>{activeStageMeta.privacyRule}</span>
            </div>

            {renderStageInteractiveBody()}
          </div>
        </div>
      )}
    </div>
  );
};
