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
import { buildAdQuadratumPath } from '../lib/gothicGeometry';
import { useStraikExperience } from '../hooks/useStraikExperience';
import { GothicFrame } from './GothicFrame';
import {
  GothicBadge,
  GothicButton,
  GothicDivider,
  GothicIconButton,
  GothicOnlineDot,
  GothicPanel,
} from './GothicPrimitives';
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
  const stageDotPath = useMemo(() => buildAdQuadratumPath(8, 0.5), []);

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
    activeWordTetrisPieceNames,
    activeWordTetrisState,
    activeAssociationState,
    activeEnsuredAssociationPrivate,
    activeImpostorState,
    activeEnsuredImpostorPrivate,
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
    handleWordTetrisSavePrivateNames,
    handleWordTetrisUpdateGameState,
    handleWordTetrisFinishGame,
    handleAssociationPublishClue,
    handleAssociationSubmitGuess,
    handleAssociationResolveRound,
    handleAssociationAdvanceRound,
    handleImpostorPublishWords,
    handleImpostorSubmitAccusation,
    handleImpostorResolveTurn,
    handleImpostorStartTurn2,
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

      const outcomeFill =
        activeStageResult.outcome === 'won'
          ? 'rgba(0, 229, 255, 0.08)'
          : activeStageResult.outcome === 'abandoned'
            ? 'rgba(245, 158, 11, 0.1)'
            : 'rgba(255, 0, 127, 0.08)';
      const outcomeStroke =
        activeStageResult.outcome === 'won'
          ? 'rgba(0, 229, 255, 0.5)'
          : activeStageResult.outcome === 'abandoned'
            ? 'rgba(251, 191, 36, 0.5)'
            : 'rgba(255, 0, 127, 0.45)';

      return (
        <div className="space-y-4">
          <GothicPanel
            fill={outcomeFill}
            stroke={outcomeStroke}
            contentClassName="p-6 space-y-3"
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
              <GothicBadge tone="cyan">
                <span className="font-mono">+{activeStageResult.score} pts</span>
              </GothicBadge>
            </div>
            <p className="text-xs sm:text-sm text-[#E5E5F0] leading-relaxed">
              {activeStageResult.summary}
            </p>
          </GothicPanel>

          {/* Revelación controlada de los datos que antes eran privados */}
          {revealedEntries.length > 0 && (
            <GothicPanel
              fill="var(--bg-primary)"
              stroke="var(--border-subtle)"
              contentClassName="p-6 space-y-3"
            >
              <div className="flex items-center gap-2 text-xs font-bold text-[#00E5FF]">
                <Unlock className="w-4 h-4" />
                <span>Datos privados revelados al cerrar la etapa</span>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                {revealedEntries.map(([uid, payload]) => {
                  const isMe = uid === currentUserId;
                  const playerLabel = isMe ? 'Tú' : match.partner.full_name;

                  return (
                    <GothicPanel
                      key={uid}
                      fill="var(--bg-surface)"
                      stroke="var(--border-subtle)"
                      cornerRadius={10}
                      contentClassName="p-5 space-y-2.5"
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
                                  <GothicBadge key={pieceId} tone="surface">
                                    {poly && (
                                      <span className="text-[10px] font-mono text-[#00E5FF]">
                                        {poly.label}
                                      </span>
                                    )}
                                    <span className="text-white">«{word}»</span>
                                  </GothicBadge>
                                );
                              }
                            )}
                          </div>
                        </div>
                      )}

                      {payload.kind === 'stage2' && (
                        <div className="space-y-2 text-xs text-[#8B8B99]">
                          {payload.playerState &&
                          payload.playerState.playedClues.length > 0 ? (
                            payload.playerState.playedClues.map((clue) => {
                              const photo = getHistoricalPhotoById(
                                clue.targetPhotoId
                              );
                              return (
                                <GothicPanel
                                  key={`s2-clue-${clue.roundNumber}`}
                                  fill="var(--bg-primary)"
                                  stroke="var(--border-subtle)"
                                  cornerRadius={8}
                                  contentClassName="px-4 py-3 space-y-0.5"
                                >
                                  <div className="flex items-center justify-between gap-2">
                                    <span className="font-mono text-[10px] text-[#00E5FF]">
                                      Ronda {clue.roundNumber}
                                    </span>
                                    <strong className="text-white">
                                      «{formatAssociationWord(clue.chosenWord)}»
                                    </strong>
                                  </div>
                                  <p className="text-[11px] text-[#E5E5F0] truncate">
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
                                </GothicPanel>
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
                        <div className="space-y-2 text-xs text-[#8B8B99]">
                          {payload.playerState &&
                          Object.keys(payload.playerState.turns).length > 0 ? (
                            Object.entries(payload.playerState.turns).map(
                              ([turnNum, turnData]) => {
                                const fig = getImpostorCharacterById(
                                  turnData.secretCharacterId
                                );
                                return (
                                  <GothicPanel
                                    key={`s3-turn-${turnNum}`}
                                    fill="var(--bg-primary)"
                                    stroke="var(--border-subtle)"
                                    cornerRadius={8}
                                    contentClassName="px-4 py-3 space-y-1"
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
                                      <p className="text-[11px] text-[#E5E5F0]">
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
                                  </GothicPanel>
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
                        <div className="space-y-2.5 text-xs text-[#8B8B99]">
                          {Array.isArray(payload.selectedPair) &&
                          payload.selectedPair.length === 2 ? (
                            <div className="space-y-1.5">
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
                            </div>
                          ) : (
                            <p className="text-white font-semibold">
                              Elección registrada
                            </p>
                          )}

                          {payload.pieceNames &&
                            Object.keys(payload.pieceNames).length > 0 && (
                              <div className="space-y-1.5 pt-2 border-t border-[#2A2A35]">
                                <p className="text-[11px] text-[#8B8B99]">
                                  Vocabulario secreto de la partida:
                                </p>
                                <div className="flex flex-wrap gap-1.5 pt-0.5">
                                  {Object.entries(payload.pieceNames).map(
                                    ([pieceId, word]) => {
                                      const poly = getPolyominoById(pieceId);
                                      return (
                                        <GothicBadge
                                          key={`${uid}-s45-piece-${pieceId}`}
                                          tone="surface"
                                        >
                                          {poly && (
                                            <span className="text-[10px] font-mono text-[#00E5FF]">
                                              {poly.label}
                                            </span>
                                          )}
                                          <span className="text-white">
                                            «{word}»
                                          </span>
                                        </GothicBadge>
                                      );
                                    }
                                  )}
                                </div>
                              </div>
                            )}

                          {payload.playerState &&
                            'playedClues' in payload.playerState &&
                            payload.playerState.playedClues.length > 0 && (
                              <div className="space-y-1.5 pt-2 border-t border-[#2A2A35]">
                                <p className="text-[11px] text-[#8B8B99]">
                                  Pistas secretas de la partida:
                                </p>
                                {payload.playerState.playedClues.map((clue) => {
                                  const photo = getHistoricalPhotoById(
                                    clue.targetPhotoId
                                  );
                                  return (
                                    <GothicPanel
                                      key={`${uid}-s45-clue-${clue.roundNumber}`}
                                      fill="var(--bg-primary)"
                                      stroke="var(--border-subtle)"
                                      cornerRadius={8}
                                      contentClassName="px-4 py-3 space-y-0.5"
                                    >
                                      <div className="flex items-center justify-between gap-2">
                                        <span className="font-mono text-[10px] text-[#00E5FF]">
                                          Ronda {clue.roundNumber}
                                        </span>
                                        <strong className="text-white">
                                          «{formatAssociationWord(clue.chosenWord)}»
                                        </strong>
                                      </div>
                                      <p className="text-[11px] text-[#E5E5F0] truncate">
                                        {photo?.title || clue.targetPhotoId}
                                      </p>
                                    </GothicPanel>
                                  );
                                })}
                              </div>
                            )}

                          {payload.playerState &&
                            'turns' in payload.playerState &&
                            Object.keys(payload.playerState.turns).length > 0 && (
                              <div className="space-y-1.5 pt-2 border-t border-[#2A2A35]">
                                <p className="text-[11px] text-[#8B8B99]">
                                  Asignación secreta de la partida:
                                </p>
                                {Object.entries(payload.playerState.turns).map(
                                  ([turnNum, turnData]) => {
                                    const fig = getImpostorCharacterById(
                                      turnData.secretCharacterId
                                    );
                                    return (
                                      <GothicPanel
                                        key={`${uid}-s45-turn-${turnNum}`}
                                        fill="var(--bg-primary)"
                                        stroke="var(--border-subtle)"
                                        cornerRadius={8}
                                        contentClassName="px-4 py-3 space-y-1"
                                      >
                                        <div className="flex items-center justify-between gap-2">
                                          <span className="font-mono text-[10px] text-[#FF007F]">
                                            Turno {turnNum} · Personaje asesino
                                          </span>
                                          <strong className="text-white truncate">
                                            {fig?.name ||
                                              turnData.secretCharacterId}
                                          </strong>
                                        </div>
                                        {turnData.chosenWords && (
                                          <p className="text-[11px] text-[#E5E5F0]">
                                            2 palabras elegidas:{' '}
                                            <strong className="text-[#00E5FF]">
                                              «
                                              {formatAssociationWord(
                                                turnData.chosenWords[0]
                                              )}
                                              »
                                            </strong>{' '}
                                            y{' '}
                                            <strong className="text-[#00E5FF]">
                                              «
                                              {formatAssociationWord(
                                                turnData.chosenWords[1]
                                              )}
                                              »
                                            </strong>
                                          </p>
                                        )}
                                      </GothicPanel>
                                    );
                                  }
                                )}
                              </div>
                            )}
                        </div>
                      )}
                    </GothicPanel>
                  );
                })}
              </div>
            </GothicPanel>
          )}

          {/* Resultado destacado del juego ganador en Etapas 4 y 5 */}
          {(viewedStage === 4 || viewedStage === 5) &&
            activeStageResult.shared_choice_state?.winningGameId && (
              <GothicPanel
                fill="var(--bg-primary)"
                stroke="rgba(0, 229, 255, 0.45)"
                contentClassName="p-6 flex flex-wrap items-center justify-between gap-3"
              >
                <div className="space-y-0.5 min-w-0">
                  <p className="text-[10px] font-mono uppercase tracking-wider text-[#00E5FF]">
                    Juego seleccionado en la Etapa {viewedStage}
                  </p>
                  <p className="font-display text-lg font-bold text-white">
                    {getSharedChoiceGameById(
                      activeStageResult.shared_choice_state.winningGameId
                    )?.title ||
                      activeStageResult.shared_choice_state.winningGameId}
                  </p>
                </div>
                {activeStageResult.shared_choice_state.resolutionMode && (
                  <GothicBadge tone="surface">
                    {activeStageResult.shared_choice_state.resolutionMode ===
                      'tiebreak_random' && (
                      <Dices className="w-3.5 h-3.5 text-[#FF007F]" />
                    )}
                    <span className="font-mono text-[11px]">
                      {(
                        {
                          unique_overlap: 'Coincidencia única (2 de 3)',
                          tiebreak_unanimous: 'Desempate unánime',
                          tiebreak_random: 'Desempate aleatorio',
                        } as Record<SharedChoiceResolutionMode, string>
                      )[activeStageResult.shared_choice_state.resolutionMode]}
                    </span>
                  </GothicBadge>
                )}
              </GothicPanel>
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
            <GothicButton
              type="button"
              variant="primary"
              size="lg"
              fullWidth
              glow="cyan-strong"
              disabled={submitting}
              onClick={() => handleAdvanceToNextStage(viewedStage)}
            >
              <span>
                {viewedStage === 5
                  ? 'Completar experiencia de 5 etapas'
                  : `Continuar a la Etapa ${viewedStage + 1}`}
              </span>
              <ChevronRight className="w-4 h-4" />
            </GothicButton>
          )}
        </div>
      );
    }

    const stageLoadingFallback = (
      <GothicPanel
        fill="var(--bg-primary)"
        stroke="var(--border-subtle)"
        contentClassName="flex items-center justify-center min-h-[260px] p-8"
      >
        <Loader2 className="w-7 h-7 text-[#00E5FF] animate-spin" />
      </GothicPanel>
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

    // ETAPAS 4 Y 5: ELECCIÓN COMPARTIDA -> PARTIDA ACTIVA DEL MINIJUEGO GANADOR
    if (viewedStage === 4 || viewedStage === 5) {
      const choiceState = getSharedChoiceStateFor(experience, viewedStage);

      if (choiceState.phase === 'playing_winner' && choiceState.winningGameId) {
        const winningGameMeta = getSharedChoiceGameById(
          choiceState.winningGameId
        );
        const resolutionModeLabels: Record<SharedChoiceResolutionMode, string> = {
          unique_overlap: 'Coincidencia única (2 de 3)',
          tiebreak_unanimous: 'Desempate unánime',
          tiebreak_random: 'Desempate aleatorio',
        };

        return (
          <div className="space-y-4">
            <GothicPanel
              fill="rgba(0, 229, 255, 0.08)"
              stroke="rgba(0, 229, 255, 0.45)"
              contentClassName="p-5 space-y-2.5"
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="space-y-0.5 min-w-0">
                  <p className="text-[10px] font-mono uppercase tracking-wider text-[#00E5FF]">
                    Etapa {viewedStage} · Minijuego ganador en curso
                  </p>
                  <h3 className="font-display text-lg font-bold text-white">
                    {winningGameMeta?.title || choiceState.winningGameId}
                  </h3>
                </div>
                {choiceState.resolutionMode && (
                  <GothicBadge tone="surface">
                    {choiceState.resolutionMode === 'tiebreak_random' && (
                      <Dices className="w-3.5 h-3.5 text-[#FF007F]" />
                    )}
                    <span className="font-mono text-[11px]">
                      {resolutionModeLabels[choiceState.resolutionMode]}
                    </span>
                  </GothicBadge>
                )}
              </div>
              <p className="text-xs text-[#E5E5F0] leading-relaxed">
                {viewedStage === 4
                  ? 'Completad esta nueva partida para desbloquear vuestras propuestas de plan personalizadas y avanzar a la Etapa 5.'
                  : 'Completad esta partida final para cerrar el recorrido de 5 etapas y desbloquear vuestros contactos externos.'}
              </p>
            </GothicPanel>

            {choiceState.winningGameId === 'private_word_tetris' &&
              activeWordTetrisState && (
                <Suspense fallback={stageLoadingFallback}>
                  <PrivateWordTetrisGame
                    gameState={activeWordTetrisState}
                    currentUserId={currentUserId}
                    partnerId={partnerId}
                    partnerName={match.partner.full_name}
                    ownPieceNames={activeWordTetrisPieceNames}
                    forfeitRequestedBy={activeStageResult.forfeit_requested_by}
                    submitting={submitting}
                    onSavePrivateNames={(names, nextState) =>
                      handleWordTetrisSavePrivateNames(
                        viewedStage,
                        names,
                        nextState
                      )
                    }
                    onUpdateGameState={(nextState) =>
                      handleWordTetrisUpdateGameState(viewedStage, nextState)
                    }
                    onFinishGame={(params) =>
                      handleWordTetrisFinishGame(viewedStage, params)
                    }
                    onRequestForfeit={(cancel) =>
                      handleRequestStageForfeit(viewedStage, cancel)
                    }
                  />
                </Suspense>
              )}

            {choiceState.winningGameId === 'image_word_association' &&
              activeAssociationState &&
              activeEnsuredAssociationPrivate && (
                <Suspense fallback={stageLoadingFallback}>
                  <ImageWordAssociationGame
                    gameState={activeAssociationState}
                    privateState={activeEnsuredAssociationPrivate.state}
                    currentUserId={currentUserId}
                    partnerId={partnerId}
                    partnerName={match.partner.full_name}
                    forfeitRequestedBy={activeStageResult.forfeit_requested_by}
                    submitting={submitting}
                    onPublishClue={(nextState, nextPrivate) =>
                      handleAssociationPublishClue(
                        viewedStage,
                        nextState,
                        nextPrivate
                      )
                    }
                    onSubmitGuess={(nextState) =>
                      handleAssociationSubmitGuess(viewedStage, nextState)
                    }
                    onResolveRound={() =>
                      handleAssociationResolveRound(viewedStage)
                    }
                    onAdvanceRound={(nextState) =>
                      handleAssociationAdvanceRound(viewedStage, nextState)
                    }
                    onRequestForfeit={(cancel) =>
                      handleRequestStageForfeit(viewedStage, cancel)
                    }
                  />
                </Suspense>
              )}

            {choiceState.winningGameId === 'the_impostor' &&
              activeImpostorState &&
              activeEnsuredImpostorPrivate && (
                <Suspense fallback={stageLoadingFallback}>
                  <ImpostorGame
                    gameState={activeImpostorState}
                    privateState={activeEnsuredImpostorPrivate.state}
                    currentUserId={currentUserId}
                    partnerId={partnerId}
                    partnerName={match.partner.full_name}
                    forfeitRequestedBy={activeStageResult.forfeit_requested_by}
                    submitting={submitting}
                    onPublishWords={(nextState, nextPrivate) =>
                      handleImpostorPublishWords(
                        viewedStage,
                        nextState,
                        nextPrivate
                      )
                    }
                    onSubmitAccusation={(nextState) =>
                      handleImpostorSubmitAccusation(viewedStage, nextState)
                    }
                    onResolveTurn={() => handleImpostorResolveTurn(viewedStage)}
                    onStartTurn2={(nextState) =>
                      handleImpostorStartTurn2(viewedStage, nextState)
                    }
                    onRequestForfeit={(cancel) =>
                      handleRequestStageForfeit(viewedStage, cancel)
                    }
                  />
                </Suspense>
              )}
          </div>
        );
      }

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
      <div className="shrink-0 z-30 w-full px-5 sm:px-6 py-3.5 bg-[#0F0F13] border-b border-[#2A2A35] flex items-center justify-between gap-2">
        <div className="flex items-center gap-2 sm:gap-3 min-w-0 flex-1">
          <GothicIconButton
            size="sm"
            tone="default"
            onClick={onBackMobile}
            className="md:hidden"
            aria-label="Volver a la lista de Straiks"
          >
            <ArrowLeft className="w-4 h-4" />
          </GothicIconButton>

          <button
            type="button"
            onClick={() => onOpenPartnerProfile(match.partner)}
            className="flex items-center gap-2.5 sm:gap-3 min-w-0 flex-1 text-left group cursor-pointer focus-visible:outline-2 focus-visible:outline-[#00E5FF]"
            title={`Ver perfil de ${match.partner.full_name}`}
          >
            <div className="relative shrink-0">
              <GothicFrame
                variant="adQuadratum"
                clipContent
                fill="var(--bg-surface)"
                stroke="var(--border-subtle)"
                strokeWidth={1.25}
                className="w-10 h-10 gothic-transition"
                contentClassName="w-full h-full flex items-center justify-center"
              >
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
              </GothicFrame>
              {isPartnerOnline && (
                <span
                  className="absolute -bottom-0.5 -right-0.5 inline-flex"
                  title="Activo ahora"
                  aria-label="Usuario activo ahora"
                >
                  <GothicOnlineDot online size={10} />
                </span>
              )}
            </div>
            <div className="min-w-0 flex-1">
              <h3 className="font-display text-base sm:text-lg font-bold text-white group-hover:text-[#00E5FF] gothic-transition truncate">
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
          <GothicButton
            type="button"
            variant={showRewardsPanel ? 'primary' : 'secondary'}
            size="sm"
            onClick={() => setShowRewardsPanel((prev) => !prev)}
            title="Desbloqueos progresivos de este Straik"
          >
            <Award className="w-3.5 h-3.5 shrink-0" />
            <span className="font-mono">{unlockedMilestonesCount}/5</span>
          </GothicButton>

          <GothicButton
            type="button"
            variant="surface-cyan"
            size="sm"
            onClick={() => onOpenPartnerProfile(match.partner)}
          >
            <Eye className="w-3.5 h-3.5 shrink-0" />
            <span className="hidden sm:inline">Ver perfil</span>
          </GothicButton>

          <GothicButton
            type="button"
            variant="danger"
            size="sm"
            onClick={() => onRequestBlockUser(match)}
            title={`Bloquear a ${match.partner.full_name}`}
            aria-label="Bloquear usuario"
          >
            <Ban className="w-3.5 h-3.5 shrink-0" />
            <span className="hidden lg:inline">Bloquear usuario</span>
          </GothicButton>

          <div ref={menuRef} className="relative">
            <GothicIconButton
              size="sm"
              tone="default"
              onClick={() => setMenuOpen((prev) => !prev)}
              aria-expanded={menuOpen}
              aria-haspopup="menu"
              aria-label="Opciones del Straik"
            >
              <MoreVertical className="w-4 h-4" />
            </GothicIconButton>

            {menuOpen && (
              <GothicPanel
                fill="var(--bg-surface)"
                stroke="var(--border-subtle)"
                cornerRadius={8}
                className="absolute right-0 mt-2 w-52 shadow-2xl z-40"
                contentClassName="px-2 py-3 space-y-0.5"
              >
                <button
                  type="button"
                  onClick={() => {
                    setMenuOpen(false);
                    onUnmatch(match.id);
                  }}
                  className="w-full text-left px-4 py-2.5 text-xs font-semibold text-white hover:bg-[#20202C] gothic-transition cursor-pointer"
                >
                  Deshacer Straik
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setMenuOpen(false);
                    onRequestBlockUser(match);
                  }}
                  className="w-full text-left px-4 py-2.5 text-xs font-semibold text-[#EF4444] hover:bg-[#20202C] flex items-center gap-2 gothic-transition cursor-pointer"
                >
                  <Ban className="w-3.5 h-3.5 shrink-0" />
                  <span>Bloquear usuario</span>
                </button>
              </GothicPanel>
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
          <GothicPanel
            fill="var(--bg-primary)"
            stroke="var(--border-subtle)"
            className="w-full max-w-xl shadow-2xl"
            contentClassName="p-6 space-y-5"
          >
            <div className="space-y-2.5">
              <GothicBadge tone="pink">
                <CalendarHeart className="w-3.5 h-3.5" />
                <span className="font-mono text-[10px]">
                  ANTES DE EMPEZAR · PLAN EXCLUSIVO DE ESTE STRAIK
                </span>
              </GothicBadge>
              <h2 className="font-display text-xl sm:text-2xl font-bold text-white">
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
                    <GothicBadge key={`plan-affinity-${item.id}`} tone="cyan">
                      {item.icon && <span aria-hidden="true">{item.icon}</span>}
                      <span className="text-white">{item.label}</span>
                    </GothicBadge>
                  ))}
                </div>
              )}
            </div>

            <form onSubmit={handleSaveStraikPlan} className="space-y-4">
              <div className="space-y-2">
                <GothicFrame
                  variant="escociaPanel"
                  fill="var(--bg-field)"
                  stroke="var(--border-subtle)"
                  cornerRadius={10}
                  className="gothic-field w-full"
                  contentClassName="p-5"
                >
                  <textarea
                    rows={3}
                    maxLength={240}
                    value={planDraftText}
                    onChange={(e) => setPlanDraftText(e.target.value)}
                    placeholder={`Ej. Tomar un café en ${match.partner.city_name || 'tu ciudad'} y organizar una quedada o actividad juntos...`}
                    className="w-full bg-transparent border-0 focus:outline-none text-sm text-white placeholder:text-[#8B8B99] resize-none"
                  />
                </GothicFrame>
                <div className="flex items-center justify-between text-[11px] text-[#8B8B99]">
                  <span>Privado hasta la Etapa 4 · No afecta a tus otros Straiks</span>
                  <span className="font-mono">{planDraftText.length}/240</span>
                </div>
              </div>

              <div className="space-y-2">
                <p className="text-[11px] font-semibold text-[#8B8B99]">
                  Inspiración rápida (opcional):
                </p>
                <div className="flex flex-wrap gap-2">
                  {STRAIK_PLAN_SUGGESTIONS.map((suggestion) => (
                    <GothicButton
                      key={suggestion}
                      type="button"
                      variant="secondary"
                      size="xs"
                      onClick={() => setPlanDraftText(suggestion)}
                      className="text-left"
                    >
                      {suggestion}
                    </GothicButton>
                  ))}
                </div>
              </div>

              <GothicButton
                type="submit"
                variant="primary"
                size="lg"
                fullWidth
                glow="cyan-strong"
                disabled={savingPlan || planDraftText.trim().length < 4}
              >
                <Sparkles className="w-4 h-4" />
                <span>
                  {savingPlan
                    ? 'Guardando plan...'
                    : 'Guardar plan y comenzar Etapa 1'}
                </span>
              </GothicButton>
            </form>

            {missingProfileUnlockablesCount > 0 && (
              <GothicPanel
                fill="var(--bg-surface)"
                stroke="var(--border-subtle)"
                cornerRadius={8}
                contentClassName="px-4 py-3.5 flex flex-wrap items-center justify-between gap-2 text-[11px] text-[#8B8B99]"
              >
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
              </GothicPanel>
            )}
          </GothicPanel>
        </div>
      ) : (
        <div className="flex-1 min-h-0 overflow-y-auto px-4 sm:px-6 py-4 space-y-5">
          {/* Barra compacta del plan personalizado exclusivo de este Straik */}
          {!isStage4Revealed && (
            <GothicPanel
              fill="var(--bg-primary)"
              stroke="var(--border-subtle)"
              cornerRadius={10}
              contentClassName="px-5 py-4 space-y-3"
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2 min-w-0">
                  <CalendarHeart className="w-4 h-4 text-[#FF007F] shrink-0" />
                  <p className="text-xs text-[#E5E5F0] truncate">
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
                    <GothicBadge tone="online">
                      <span className="font-mono text-[10px]">
                        {match.partner.full_name} ya guardó su plan
                      </span>
                    </GothicBadge>
                  )}
                  <GothicButton
                    type="button"
                    variant="surface-cyan"
                    size="xs"
                    onClick={() => {
                      setPlanDraftText(ownPlanProposal?.plan_text || '');
                      setEditingPlanInline((prev) => !prev);
                    }}
                  >
                    <Edit3 className="w-3 h-3" />
                    <span>{ownPlanProposal ? 'Editar plan' : 'Añadir plan'}</span>
                  </GothicButton>
                </div>
              </div>

              {editingPlanInline && (
                <>
                  <GothicDivider />
                  <form
                    onSubmit={handleSaveStraikPlan}
                    className="flex flex-col sm:flex-row gap-2.5 items-stretch sm:items-center"
                  >
                    <GothicFrame
                      variant="escociaPanel"
                      fill="var(--bg-field)"
                      stroke="var(--border-subtle)"
                      cornerRadius={8}
                      className="gothic-field flex-1"
                      contentClassName="px-4 py-2.5"
                    >
                      <input
                        type="text"
                        maxLength={240}
                        value={planDraftText}
                        onChange={(e) => setPlanDraftText(e.target.value)}
                        placeholder={`Propuesta de plan solo para ${match.partner.full_name}...`}
                        className="w-full bg-transparent border-0 focus:outline-none text-xs text-white placeholder:text-[#8B8B99]"
                      />
                    </GothicFrame>
                    <div className="flex items-center gap-2 shrink-0">
                      <GothicButton
                        type="button"
                        variant="secondary"
                        size="xs"
                        onClick={() => setEditingPlanInline(false)}
                      >
                        Cancelar
                      </GothicButton>
                      <GothicButton
                        type="submit"
                        variant="primary"
                        size="xs"
                        disabled={savingPlan || planDraftText.trim().length < 4}
                      >
                        {savingPlan ? 'Guardando...' : 'Guardar'}
                      </GothicButton>
                    </div>
                  </form>
                </>
              )}
            </GothicPanel>
          )}

          {/* Barra de progreso de 5 etapas */}
          <GothicPanel
            fill="var(--bg-primary)"
            stroke="var(--border-subtle)"
            contentClassName="p-6 space-y-3"
          >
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
                <GothicBadge tone="cyan">
                  <span className="font-mono text-[10px]">
                    Semilla {experience.seed}
                  </span>
                </GothicBadge>
                <span className="tabular-nums">{totalScore} pts</span>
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
                  <GothicFrame
                    key={stageMeta.id}
                    as="button"
                    type="button"
                    disabled={!isUnlocked}
                    onClick={() => setViewedStage(stageMeta.number)}
                    variant="escociaPanel"
                    cornerRadius={6}
                    fill={
                      isViewed
                        ? 'var(--bg-surface)'
                        : isUnlocked
                          ? 'rgba(26, 26, 36, 0.6)'
                          : 'var(--bg-primary)'
                    }
                    stroke={
                      isViewed
                        ? 'var(--accent-cyan)'
                        : isUnlocked
                          ? 'var(--border-subtle)'
                          : 'rgba(42, 42, 53, 0.6)'
                    }
                    glow={isViewed ? 'cyan-soft' : 'none'}
                    className={`gothic-transition text-left w-full focus-visible:outline-2 focus-visible:outline-[#00E5FF] ${
                      isUnlocked
                        ? 'gothic-interactive cursor-pointer'
                        : 'opacity-45 cursor-not-allowed'
                    }`}
                    contentClassName="px-3.5 py-2.5 flex flex-col gap-1 w-full"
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
                        <svg
                          width={8}
                          height={8}
                          viewBox="0 0 8 8"
                          aria-hidden="true"
                          className="shrink-0 overflow-visible"
                        >
                          <path d={stageDotPath} fill="var(--accent-cyan)" />
                        </svg>
                      )}
                    </div>
                    <span className="text-[10px] sm:text-[11px] font-semibold text-white truncate">
                      {stageMeta.shortTitle}
                    </span>
                  </GothicFrame>
                );
              })}
            </div>
          </GothicPanel>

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
            <GothicFrame
              variant="ogiveCard"
              fill="rgba(0, 229, 255, 0.08)"
              stroke="rgba(0, 229, 255, 0.55)"
              strokeWidth={1.5}
              glow="cyan-soft"
              contentClassName="pt-[56px] px-6 pb-6 space-y-3"
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2.5 min-w-0">
                  <Trophy className="w-5 h-5 text-[#00E5FF]" />
                  <h3 className="font-display text-lg sm:text-xl font-bold text-white">
                    ¡Experiencia de 5 etapas completada!
                  </h3>
                </div>
                <span className="font-mono text-xs font-bold text-[#00E5FF] tabular-nums">
                  {winsCount} victorias · {lossesCount} derrotas
                  {abandonedCount > 0 ? ` · ${abandonedCount} abandonos` : ''} · {totalScore} pts
                </span>
              </div>
              <p className="text-xs text-[#E5E5F0] leading-relaxed">
                Habéis completado los tres minijuegos y las dos elecciones compartidas con {match.partner.full_name}. Ya tenéis desbloqueados todos los contenidos progresivos y los contactos externos para seguir fuera de la app.
              </p>
              <div className="flex flex-wrap items-center gap-2 pt-1">
                <GothicButton
                  type="button"
                  variant="primary"
                  size="sm"
                  onClick={() => setShowRewardsPanel(true)}
                >
                  <Sparkles className="w-3.5 h-3.5" />
                  <span>Ver todos los desbloqueos (5/5)</span>
                </GothicButton>
              </div>
            </GothicFrame>
          )}

          {/* Tarjeta principal de la etapa seleccionada */}
          <GothicPanel
            fill="var(--bg-surface)"
            stroke="var(--border-subtle)"
            contentClassName="p-6 space-y-5"
          >
            <div className="space-y-3">
              <div className="space-y-1.5">
                <div className="flex flex-wrap items-center gap-2">
                  <GothicBadge tone="cyan">
                    <span className="font-mono text-[10px] uppercase tracking-wider">
                      Etapa {activeStageMeta.number} · {activeStageMeta.category}
                    </span>
                  </GothicBadge>
                  {isPartnerSubmitted && !isStageResolved && (
                    <GothicBadge tone="online">
                      <Check className="w-3 h-3" />
                      <span>{match.partner.full_name} ya bloqueó su jugada</span>
                    </GothicBadge>
                  )}
                </div>
                <h2 className="font-display text-xl sm:text-2xl font-bold text-white">
                  {activeStageMeta.title}
                </h2>
                <p className="text-xs text-[#8B8B99] leading-relaxed">
                  {activeStageMeta.subtitle}
                </p>
              </div>
              <GothicDivider />
            </div>

            <GothicPanel
              fill="var(--bg-primary)"
              stroke="var(--border-subtle)"
              cornerRadius={8}
              contentClassName="px-4 py-3.5 flex items-center gap-2.5 text-[11px] text-[#8B8B99]"
            >
              <ShieldCheck className="w-4 h-4 text-[#00E5FF] shrink-0" />
              <span>{activeStageMeta.privacyRule}</span>
            </GothicPanel>

            {renderStageInteractiveBody()}
          </GothicPanel>
        </div>
      )}
    </div>
  );
};
