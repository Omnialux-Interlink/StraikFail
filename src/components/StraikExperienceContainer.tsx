import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { RealtimeChannel } from '@supabase/supabase-js';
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
import { supabase } from '../lib/supabase';
import {
  formatExternalContactChannels,
  formatProfileDisciplinesSummary,
  getPrimaryImageUrl,
  getSharedDisciplineHighlights,
} from '../lib/profileUtils';
import {
  STRAIK_PLAN_SUGGESTIONS,
  STRAIK_STAGES,
  STRAIK_STAGE_NUMBERS,
  buildStageReward,
  fetchRevealedSecretsForStage,
  fetchRevealedStraikPlans,
  getStageMetadata,
  loadOrCreateStraikExperience,
  loadOwnStraikPlanProposal,
  mergeReward,
  normalizeStraikExperience,
  persistSharedStraikExperience,
  savePrivateStageSecret,
  saveStraikPlanProposal,
  writeLocalSharedExperience,
} from '../lib/straikExperienceUtils';
import {
  WordTetrisGameState,
  createInitialWordTetrisGameState,
  getPolyominoById,
} from '../lib/wordTetrisEngine';
import {
  AssociationPrivatePlayerState,
  ImageWordAssociationGameState,
  createInitialAssociationGameState,
  ensurePrivatePlayerState,
} from '../lib/imageWordAssociationEngine';
import { getHistoricalPhotoById } from '../data/historicalPhotosCatalog';
import { getImpostorCharacterById } from '../data/impostorCharactersCatalog';
import { formatAssociationWord } from '../data/associationWordsCatalog';
import {
  ImpostorGameState,
  ImpostorPrivatePlayerState,
  createInitialImpostorGameState,
  ensureImpostorPrivatePlayerState,
} from '../lib/impostorGameEngine';
import {
  SharedChoiceGameId,
  SharedChoiceGameState,
  SharedChoiceResolutionMode,
  buildSharedChoiceSummary,
  createInitialSharedChoiceState,
  getSharedChoiceGameById,
  isSharedChoiceGameId,
  normalizeSelectedPair,
  resolvePhase1Pairs,
  resolvePhase2Tiebreak,
  resolveSinglePlayerPairFallback,
} from '../lib/sharedChoiceEngine';
import { PrivateWordTetrisGame } from './games/PrivateWordTetrisGame';
import { ImageWordAssociationGame } from './games/ImageWordAssociationGame';
import { ImpostorGame } from './games/ImpostorGame';
import { SharedChoiceStage } from './games/SharedChoiceStage';
import {
  StraikUnlockablesVault,
  getProgressiveUnlockStatuses,
} from './StraikUnlockablesVault';
import { MatchRecord, MusicianProfile } from '../types/models';
import {
  Stage1PrivateSecret,
  Stage2PrivateSecret,
  Stage3PrivateSecret,
  Stage4PrivateSecret,
  Stage5PrivateSecret,
  StraikExperienceRow,
  StraikPlanProposal,
  StraikPresencePayload,
  StraikPrivateSecretRecord,
  StraikStageNumber,
  StraikStageResult,
} from '../types/straikExperience';

interface StraikExperienceContainerProps {
  match: MatchRecord;
  currentUserId: string;
  currentProfile: MusicianProfile | null;
  isPartnerOnline: boolean;
  onBackMobile: () => void;
  onOpenPartnerProfile: (partner: MatchRecord['partner']) => void;
  onOpenProfileEditor: () => void;
  onUnmatch: (matchId: string) => void;
  onRequestBlockUser: (match: MatchRecord) => void;
  onShowSnackbar: (message: string, type?: 'info' | 'error') => void;
  channelRef: React.MutableRefObject<RealtimeChannel | null>;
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
  channelRef,
}) => {
  const [experience, setExperience] = useState<StraikExperienceRow | null>(
    null
  );
  const [ownSecrets, setOwnSecrets] = useState<
    Partial<Record<StraikStageNumber, StraikPrivateSecretRecord>>
  >({});
  const [ownPlanProposal, setOwnPlanProposal] =
    useState<StraikPlanProposal | null>(null);
  const [planDraftText, setPlanDraftText] = useState<string>('');
  const [savingPlan, setSavingPlan] = useState<boolean>(false);
  const [editingPlanInline, setEditingPlanInline] = useState<boolean>(false);
  const [revealedPlans, setRevealedPlans] = useState<
    Record<string, StraikPlanProposal>
  >({});
  const [loading, setLoading] = useState<boolean>(true);
  const [submitting, setSubmitting] = useState<boolean>(false);
  const [viewedStage, setViewedStage] = useState<StraikStageNumber>(1);
  const [partnerInRoom, setPartnerInRoom] = useState<boolean>(false);
  const [menuOpen, setMenuOpen] = useState<boolean>(false);
  const [showRewardsPanel, setShowRewardsPanel] = useState<boolean>(false);

  // Borradores privados locales por etapa (nunca salen de la sesión hasta bloquearse en `straik_stage_secrets`)
  const [stage1PieceNames, setStage1PieceNames] = useState<
    Record<string, string>
  >({});

  const [stage2PrivateState, setStage2PrivateState] =
    useState<AssociationPrivatePlayerState | null>(null);

  const [stage3PrivateState, setStage3PrivateState] =
    useState<ImpostorPrivatePlayerState | null>(null);

  const autoRevealGuardRef = useRef<Set<string>>(new Set());
  const matchId = match.id;
  const partnerId = match.partner.id;

  const hydrateDraftsFromSecrets = useCallback(
    (secrets: Partial<Record<StraikStageNumber, StraikPrivateSecretRecord>>) => {
      const s1 = secrets[1]?.secret_payload;
      if (s1 && s1.kind === 'stage1') {
        setStage1PieceNames(s1.pieceNames || {});
      } else {
        setStage1PieceNames({});
      }

      const s2 = secrets[2]?.secret_payload;
      if (s2 && s2.kind === 'stage2' && s2.playerState) {
        setStage2PrivateState(s2.playerState);
      } else {
        setStage2PrivateState(null);
      }

      const s3 = secrets[3]?.secret_payload;
      if (s3 && s3.kind === 'stage3' && s3.playerState) {
        setStage3PrivateState(s3.playerState);
      } else {
        setStage3PrivateState(null);
      }
    },
    []
  );

  // Carga inicial y suscripción Realtime filtrada estrictamente por `match_id`
  useEffect(() => {
    let isActive = true;
    autoRevealGuardRef.current.clear();
    stage2PrivateSyncKeyRef.current = '';
    stage3PrivateSyncKeyRef.current = '';
    setLoading(true);
    setMenuOpen(false);
    setPartnerInRoom(false);
    setEditingPlanInline(false);
    setRevealedPlans({});

    const bootstrap = async () => {
      const [result, planResult] = await Promise.all([
        loadOrCreateStraikExperience(matchId, currentUserId),
        loadOwnStraikPlanProposal(matchId, currentUserId),
      ]);
      if (!isActive) return;

      setExperience(result.experience);
      setOwnSecrets(result.ownSecrets);
      setOwnPlanProposal(planResult.proposal);
      setPlanDraftText(planResult.proposal?.plan_text || '');
      setViewedStage(result.experience.current_stage);
      hydrateDraftsFromSecrets(result.ownSecrets);

      if (result.experience.stage_results['4']?.revealed) {
        const plans = await fetchRevealedStraikPlans(
          matchId,
          planResult.proposal
        );
        if (isActive) {
          setRevealedPlans(plans);
        }
      }

      setLoading(false);
    };

    void bootstrap();

    const channel = supabase.channel(`straik-experience-${matchId}`, {
      config: {
        presence: {
          key: currentUserId,
        },
      },
    });

    const syncRoomPresence = () => {
      if (!isActive) return;
      const state = channel.presenceState<StraikPresencePayload>();
      let partnerActive = false;
      Object.entries(state).forEach(([key, entries]) => {
        if (key === partnerId) {
          partnerActive = true;
        }
        if (Array.isArray(entries)) {
          entries.forEach((entry) => {
            if (entry?.user_id === partnerId) {
              partnerActive = true;
            }
          });
        }
      });
      setPartnerInRoom(partnerActive);
    };

    channel
      .on('presence', { event: 'sync' }, syncRoomPresence)
      .on('presence', { event: 'join' }, syncRoomPresence)
      .on('presence', { event: 'leave' }, syncRoomPresence)
      .on(
        'postgres_changes',
        {
          event: '*',
          schema: 'public',
          table: 'straik_experiences',
          filter: `match_id=eq.${matchId}`,
        },
        (payload) => {
          if (!isActive) return;
          if (payload.eventType === 'INSERT' || payload.eventType === 'UPDATE') {
            const incoming = normalizeStraikExperience(
              payload.new as Partial<StraikExperienceRow>,
              matchId
            );
            writeLocalSharedExperience(incoming);
            setExperience((prev) => {
              if (prev && incoming.current_stage > prev.current_stage) {
                setViewedStage(incoming.current_stage);
              }
              return incoming;
            });
          }
        }
      )
      .subscribe(async (status) => {
        if (status === 'SUBSCRIBED' && isActive) {
          await channel.track({
            user_id: currentUserId,
            active_stage: 1,
            updated_at: new Date().toISOString(),
          });
        }
      });

    channelRef.current = channel;

    return () => {
      isActive = false;
      if (channelRef.current === channel) {
        channelRef.current = null;
      }
      void channel.untrack();
      supabase.removeChannel(channel);
    };
  }, [
    matchId,
    currentUserId,
    partnerId,
    channelRef,
    hydrateDraftsFromSecrets,
  ]);

  // Helper para leer o inicializar el estado compartido de las Etapas 4 y 5
  const getSharedChoiceStateFor = useCallback(
    (exp: StraikExperienceRow, stageNum: 4 | 5): SharedChoiceGameState => {
      const stageKey = `${stageNum}` as '4' | '5';
      const existing = exp.stage_results[stageKey]?.shared_choice_state;
      if (
        existing &&
        existing.stageNumber === stageNum &&
        existing.phase1SubmittedBy &&
        existing.phase2SubmittedBy
      ) {
        return existing;
      }
      return createInitialSharedChoiceState(`${matchId}:${exp.seed}`, stageNum);
    },
    [matchId]
  );

  // Finalizar Etapa 4 o 5 con resultado persistente y desbloqueos correspondientes
  const finalizeSharedChoiceStage = useCallback(
    async (
      exp: StraikExperienceRow,
      stageNum: 4 | 5,
      params: {
        finalChoiceState: SharedChoiceGameState;
        outcome: 'won' | 'lost';
        score: number;
        summary: string;
        revealedSecrets: Record<string, Stage4PrivateSecret | Stage5PrivateSecret>;
      }
    ): Promise<StraikExperienceRow> => {
      const stageKey = `${stageNum}` as '4' | '5';
      const existingResult = exp.stage_results[stageKey];
      const reward = buildStageReward(stageNum, params.outcome);
      const now = new Date().toISOString();

      const nextStageResult: StraikStageResult = {
        ...existingResult,
        stage: stageNum,
        outcome: params.outcome,
        submitted_by: {
          ...existingResult.submitted_by,
          ...params.finalChoiceState.phase1SubmittedBy,
          [currentUserId]: true,
        },
        revealed: true,
        score: params.score,
        summary: params.summary,
        revealed_secrets: params.revealedSecrets,
        shared_choice_state: params.finalChoiceState,
        completed_at: now,
      };

      const nextExperience: StraikExperienceRow = {
        ...exp,
        // Al completarse la Etapa 5 se cierra la experiencia de cinco etapas y se desbloquean los contactos externos
        status: stageNum === 5 ? 'completed' : exp.status,
        stage_results: {
          ...exp.stage_results,
          [stageKey]: nextStageResult,
        },
        unlocked_rewards: mergeReward(exp.unlocked_rewards, reward),
        updated_at: now,
      };

      const { experience: saved } =
        await persistSharedStraikExperience(nextExperience);
      setExperience(saved);

      if (stageNum === 4) {
        const plans = await fetchRevealedStraikPlans(matchId, ownPlanProposal);
        setRevealedPlans(plans);
      }

      return saved;
    },
    [currentUserId, matchId, ownPlanProposal]
  );

  // Resolver Fase 1 de Etapa 4 o 5 cuando ambos participantes bloquearon sus 2 juegos
  const resolveSharedChoicePhase1 = useCallback(
    async (
      exp: StraikExperienceRow,
      stageNum: 4 | 5,
      localSecretOverride?: StraikPrivateSecretRecord | null
    ) => {
      const stageKey = `${stageNum}` as '4' | '5';
      const stageRes = exp.stage_results[stageKey];
      if (stageRes.revealed) return exp;

      const currentChoiceState = getSharedChoiceStateFor(exp, stageNum);
      if (currentChoiceState.phase !== 'pick_two') return exp;

      const ownSecret = localSecretOverride ?? ownSecrets[stageNum] ?? null;
      const revealedSecrets = await fetchRevealedSecretsForStage(
        matchId,
        stageNum,
        false,
        ownSecret
      );

      const s1 = revealedSecrets[match.user1_id];
      const s2 = revealedSecrets[match.user2_id];
      const pair1 =
        s1 && (s1.kind === 'stage4' || s1.kind === 'stage5')
          ? normalizeSelectedPair(s1.selectedPair)
          : null;
      const pair2 =
        s2 && (s2.kind === 'stage4' || s2.kind === 'stage5')
          ? normalizeSelectedPair(s2.selectedPair)
          : null;

      if (!pair1 || !pair2) {
        return exp;
      }

      const phase1Outcome = resolvePhase1Pairs(pair1, pair2);
      const revealedPairs: Record<
        string,
        [SharedChoiceGameId, SharedChoiceGameId]
      > = {
        [match.user1_id]: pair1,
        [match.user2_id]: pair2,
      };

      // Caso A: pares distintos -> intersección exacta de 1 juego -> etapa resuelta al instante
      if (
        phase1Outcome.status === 'resolved' &&
        phase1Outcome.winningGameId
      ) {
        const now = new Date().toISOString();
        const summary = buildSharedChoiceSummary(
          stageNum,
          'unique_overlap',
          phase1Outcome.winningGameId
        );
        const finalChoiceState: SharedChoiceGameState = {
          ...currentChoiceState,
          phase: 'resolved',
          phase1SubmittedBy: {
            [match.user1_id]: true,
            [match.user2_id]: true,
          },
          phase1RevealedPairs: revealedPairs,
          winningGameId: phase1Outcome.winningGameId,
          resolutionMode: 'unique_overlap',
          resolutionSummary: summary,
          resolvedAt: now,
        };

        const typedSecrets: Record<
          string,
          Stage4PrivateSecret | Stage5PrivateSecret
        > = {};
        if (s1 && (s1.kind === 'stage4' || s1.kind === 'stage5')) {
          typedSecrets[match.user1_id] = s1;
        }
        if (s2 && (s2.kind === 'stage4' || s2.kind === 'stage5')) {
          typedSecrets[match.user2_id] = s2;
        }

        const saved = await finalizeSharedChoiceStage(exp, stageNum, {
          finalChoiceState,
          outcome: 'won',
          score: 300,
          summary,
          revealedSecrets: typedSecrets,
        });

        onShowSnackbar(
          stageNum === 5
            ? '¡Etapa 5 completada! Experiencia cerrada y contactos externos desbloqueados.'
            : '¡Etapa 4 resuelta! Propuestas de plan personalizadas desbloqueadas.'
        );
        return saved;
      }

      // Caso B: ambos eligieron exactamente el mismo par de 2 juegos -> abrir Fase 2 de desempate
      if (phase1Outcome.status === 'tiebreak_needed' && phase1Outcome.tiedPair) {
        const nextChoiceState: SharedChoiceGameState = {
          ...currentChoiceState,
          phase: 'tiebreak_one',
          phase1SubmittedBy: {
            [match.user1_id]: true,
            [match.user2_id]: true,
          },
          phase1RevealedPairs: revealedPairs,
          tiedPair: phase1Outcome.tiedPair,
          phase2SubmittedBy: {},
        };

        const nextExperience: StraikExperienceRow = {
          ...exp,
          stage_results: {
            ...exp.stage_results,
            [stageKey]: {
              ...stageRes,
              shared_choice_state: nextChoiceState,
            },
          },
          updated_at: new Date().toISOString(),
        };

        const { experience: saved } =
          await persistSharedStraikExperience(nextExperience);
        setExperience(saved);
        onShowSnackbar(
          '¡Elegisteis exactamente el mismo par! Escoged 1 de esos 2 juegos para desempatar.'
        );
        return saved;
      }

      return exp;
    },
    [
      finalizeSharedChoiceStage,
      getSharedChoiceStateFor,
      match.user1_id,
      match.user2_id,
      matchId,
      onShowSnackbar,
      ownSecrets,
    ]
  );

  // Resolver Fase 2 (desempate entre 2 opciones) cuando ambos participantes bloquearon su voto
  const resolveSharedChoicePhase2 = useCallback(
    async (
      exp: StraikExperienceRow,
      stageNum: 4 | 5,
      localSecretOverride?: StraikPrivateSecretRecord | null
    ) => {
      const stageKey = `${stageNum}` as '4' | '5';
      const stageRes = exp.stage_results[stageKey];
      if (stageRes.revealed) return exp;

      const currentChoiceState = getSharedChoiceStateFor(exp, stageNum);
      if (
        currentChoiceState.phase !== 'tiebreak_one' ||
        !currentChoiceState.tiedPair
      ) {
        return exp;
      }

      const ownSecret = localSecretOverride ?? ownSecrets[stageNum] ?? null;
      const revealedSecrets = await fetchRevealedSecretsForStage(
        matchId,
        stageNum,
        false,
        ownSecret
      );

      const s1 = revealedSecrets[match.user1_id];
      const s2 = revealedSecrets[match.user2_id];
      const pick1 =
        s1 && (s1.kind === 'stage4' || s1.kind === 'stage5')
          ? s1.tiebreakPick
          : undefined;
      const pick2 =
        s2 && (s2.kind === 'stage4' || s2.kind === 'stage5')
          ? s2.tiebreakPick
          : undefined;

      if (!isSharedChoiceGameId(pick1) || !isSharedChoiceGameId(pick2)) {
        return exp;
      }

      const tiebreakOutcome = resolvePhase2Tiebreak(
        currentChoiceState.seed,
        stageNum,
        currentChoiceState.tiedPair,
        pick1,
        pick2
      );

      const now = new Date().toISOString();
      const summary = buildSharedChoiceSummary(
        stageNum,
        tiebreakOutcome.resolutionMode,
        tiebreakOutcome.winningGameId
      );

      const finalChoiceState: SharedChoiceGameState = {
        ...currentChoiceState,
        phase: 'resolved',
        phase2SubmittedBy: {
          [match.user1_id]: true,
          [match.user2_id]: true,
        },
        phase2RevealedPicks: {
          [match.user1_id]: pick1,
          [match.user2_id]: pick2,
        },
        winningGameId: tiebreakOutcome.winningGameId,
        resolutionMode: tiebreakOutcome.resolutionMode,
        resolutionSummary: summary,
        resolvedAt: now,
      };

      const typedSecrets: Record<
        string,
        Stage4PrivateSecret | Stage5PrivateSecret
      > = {};
      if (s1 && (s1.kind === 'stage4' || s1.kind === 'stage5')) {
        typedSecrets[match.user1_id] = s1;
      }
      if (s2 && (s2.kind === 'stage4' || s2.kind === 'stage5')) {
        typedSecrets[match.user2_id] = s2;
      }

      const saved = await finalizeSharedChoiceStage(exp, stageNum, {
        finalChoiceState,
        outcome: 'won',
        score: tiebreakOutcome.resolutionMode === 'tiebreak_unanimous' ? 300 : 250,
        summary,
        revealedSecrets: typedSecrets,
      });

      onShowSnackbar(
        stageNum === 5
          ? '¡Desempate resuelto y Etapa 5 completada! Contactos externos desbloqueados.'
          : '¡Desempate resuelto! Propuestas de plan personalizadas desbloqueadas.'
      );
      return saved;
    },
    [
      finalizeSharedChoiceStage,
      getSharedChoiceStateFor,
      match.user1_id,
      match.user2_id,
      matchId,
      onShowSnackbar,
      ownSecrets,
    ]
  );

  // Sincronizar planes revelados cuando la Etapa 4 pasa a estar resuelta (localmente o por Realtime)
  const isStage4Revealed = Boolean(experience?.stage_results['4']?.revealed);
  useEffect(() => {
    if (!isStage4Revealed) return;
    let isActive = true;
    void fetchRevealedStraikPlans(matchId, ownPlanProposal).then((plans) => {
      if (isActive) {
        setRevealedPlans(plans);
      }
    });
    return () => {
      isActive = false;
    };
  }, [isStage4Revealed, matchId, ownPlanProposal]);

  // Guardar la propuesta personalizada de plan estrictamente para `(match_id, currentUserId)`
  const handleSaveStraikPlan = async (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const cleaned = planDraftText.trim();
    if (!experience || savingPlan) return;
    if (cleaned.length < 4) {
      onShowSnackbar(
        'Escribe una propuesta breve de al menos 4 caracteres para este Straik.',
        'error'
      );
      return;
    }

    setSavingPlan(true);
    try {
      const { proposal } = await saveStraikPlanProposal(
        matchId,
        currentUserId,
        cleaned
      );
      setOwnPlanProposal(proposal);
      setPlanDraftText(proposal.plan_text);
      setEditingPlanInline(false);

      const nextExperience: StraikExperienceRow = {
        ...experience,
        plan_ready_by: {
          ...(experience.plan_ready_by || {}),
          [currentUserId]: true,
        },
        updated_at: new Date().toISOString(),
      };

      const { experience: persisted } =
        await persistSharedStraikExperience(nextExperience);
      setExperience(persisted);

      onShowSnackbar(
        `Plan privado guardado solo para tu Straik con ${match.partner.full_name}.`
      );
    } finally {
      setSavingPlan(false);
    }
  };

  // Auto-resolución en tiempo real de las Etapas 4 y 5 (Fase 1 -> coincidencia única o desempate; Fase 2 -> resolución final)
  useEffect(() => {
    if (!experience) return;
    const stageNum = experience.current_stage;
    if (stageNum !== 4 && stageNum !== 5) return;

    const stageKey = `${stageNum}` as '4' | '5';
    const result = experience.stage_results[stageKey];
    if (result.revealed) return;

    const choiceState = result.shared_choice_state;
    if (!choiceState) return;

    if (choiceState.phase === 'pick_two') {
      const bothP1 =
        Boolean(choiceState.phase1SubmittedBy[match.user1_id]) &&
        Boolean(choiceState.phase1SubmittedBy[match.user2_id]);
      const guardKey = `${matchId}:${stageNum}:p1`;
      if (bothP1 && !autoRevealGuardRef.current.has(guardKey)) {
        autoRevealGuardRef.current.add(guardKey);
        void resolveSharedChoicePhase1(experience, stageNum);
      }
      return;
    }

    if (choiceState.phase === 'tiebreak_one') {
      const bothP2 =
        Boolean(choiceState.phase2SubmittedBy[match.user1_id]) &&
        Boolean(choiceState.phase2SubmittedBy[match.user2_id]);
      const guardKey = `${matchId}:${stageNum}:p2`;
      if (bothP2 && !autoRevealGuardRef.current.has(guardKey)) {
        autoRevealGuardRef.current.add(guardKey);
        void resolveSharedChoicePhase2(experience, stageNum);
      }
    }
  }, [
    experience,
    match.user1_id,
    match.user2_id,
    matchId,
    resolveSharedChoicePhase1,
    resolveSharedChoicePhase2,
  ]);

  // ============================================================================
  // MANEJADORES ESPECÍFICOS DE LA ETAPA 1 (TETRIS DE PALABRAS PRIVADAS)
  // ============================================================================
  const handleStage1SavePrivateNames = async (
    pieceNames: Record<string, string>,
    nextGameState: WordTetrisGameState
  ) => {
    if (!experience || submitting) return;
    setSubmitting(true);
    try {
      const secretPayload: Stage1PrivateSecret = {
        kind: 'stage1',
        pieceNames,
        linesCleared: 0,
        boardCompleted: false,
      };

      const { record } = await savePrivateStageSecret(
        matchId,
        1,
        currentUserId,
        secretPayload,
        true
      );

      setOwnSecrets((prev) => ({ ...prev, 1: record }));
      setStage1PieceNames(pieceNames);

      const nextExperience: StraikExperienceRow = {
        ...experience,
        stage_results: {
          ...experience.stage_results,
          '1': {
            ...experience.stage_results['1'],
            game_state: nextGameState,
          },
        },
        updated_at: new Date().toISOString(),
      };

      const { experience: persisted } =
        await persistSharedStraikExperience(nextExperience);
      setExperience(persisted);

      onShowSnackbar(
        nextGameState.phase === 'playing'
          ? '¡Ambos habéis nombrado las piezas! Comienza la partida sobre el tablero validado.'
          : `Tus 3 nombres secretos están protegidos. Esperando a ${match.partner.full_name}.`
      );
    } finally {
      setSubmitting(false);
    }
  };

  const handleStage1UpdateGameState = async (
    nextGameState: WordTetrisGameState
  ) => {
    if (!experience || submitting) return;
    setSubmitting(true);
    try {
      const nextExperience: StraikExperienceRow = {
        ...experience,
        stage_results: {
          ...experience.stage_results,
          '1': {
            ...experience.stage_results['1'],
            game_state: nextGameState,
          },
        },
        updated_at: new Date().toISOString(),
      };

      const { experience: persisted } =
        await persistSharedStraikExperience(nextExperience);
      setExperience(persisted);
    } finally {
      setSubmitting(false);
    }
  };

  const handleStage1FinishGame = async ({
    outcome,
    summary,
    score,
    finalGameState,
  }: {
    outcome: 'won' | 'lost';
    summary: string;
    score: number;
    finalGameState: WordTetrisGameState;
  }) => {
    if (!experience || submitting) return;
    setSubmitting(true);
    try {
      const revealedSecrets = await fetchRevealedSecretsForStage(
        matchId,
        1,
        true,
        ownSecrets[1] ?? null
      );

      const reward = buildStageReward(1, outcome);
      const now = new Date().toISOString();

      const nextStage1Result: StraikStageResult = {
        ...experience.stage_results['1'],
        stage: 1,
        outcome,
        submitted_by: {
          ...experience.stage_results['1'].submitted_by,
          [match.user1_id]: Boolean(finalGameState.namedBy[match.user1_id]),
          [match.user2_id]: Boolean(finalGameState.namedBy[match.user2_id]),
        },
        revealed: true,
        score,
        summary,
        revealed_secrets: revealedSecrets,
        game_state: finalGameState,
        completed_at: now,
      };

      const nextExperience: StraikExperienceRow = {
        ...experience,
        stage_results: {
          ...experience.stage_results,
          '1': nextStage1Result,
        },
        unlocked_rewards: mergeReward(experience.unlocked_rewards, reward),
        updated_at: now,
      };

      const { experience: persisted } =
        await persistSharedStraikExperience(nextExperience);
      setExperience(persisted);

      onShowSnackbar(
        outcome === 'won'
          ? '¡Tablero completado en equipo! Foto favorita desbloqueada y Etapa 2 lista.'
          : 'Partida registrada como derrota conjunta. Foto favorita desbloqueada y Etapa 2 habilitada.'
      );
    } finally {
      setSubmitting(false);
    }
  };

  // ============================================================================
  // MANEJADORES ESPECÍFICOS DE LA ETAPA 2 (ASOCIACIÓN DE IMÁGENES Y PALABRAS)
  // ============================================================================
  const persistStage2PrivatePlayerState = useCallback(
    async (
      nextPrivate: AssociationPrivatePlayerState,
      isLocked: boolean
    ): Promise<StraikPrivateSecretRecord> => {
      const associationsMap: Record<string, string> = {};
      nextPrivate.playedClues.forEach((item) => {
        associationsMap[`r${item.roundNumber}:${item.targetPhotoId}`] =
          item.chosenWord;
      });
      const payload: Stage2PrivateSecret = {
        kind: 'stage2',
        associations: associationsMap,
        playerState: nextPrivate,
      };
      const { record } = await savePrivateStageSecret(
        matchId,
        2,
        currentUserId,
        payload,
        isLocked
      );
      setOwnSecrets((prev) => ({ ...prev, 2: record }));
      setStage2PrivateState(nextPrivate);
      return record;
    },
    [matchId, currentUserId]
  );

  const persistStage2SharedState = async (
    nextAssociationState: ImageWordAssociationGameState
  ): Promise<StraikExperienceRow | null> => {
    if (!experience) return null;
    const nextExperience: StraikExperienceRow = {
      ...experience,
      stage_results: {
        ...experience.stage_results,
        '2': {
          ...experience.stage_results['2'],
          association_state: nextAssociationState,
        },
      },
      updated_at: new Date().toISOString(),
    };

    const { experience: persisted } =
      await persistSharedStraikExperience(nextExperience);
    setExperience(persisted);
    return persisted;
  };

  const handleStage2PublishClue = async (
    nextGameState: ImageWordAssociationGameState,
    nextPrivateState: AssociationPrivatePlayerState
  ) => {
    if (!experience || submitting) return;
    setSubmitting(true);
    try {
      await persistStage2PrivatePlayerState(nextPrivateState, false);
      await persistStage2SharedState(nextGameState);
      onShowSnackbar(
        `Palabra pista «${formatAssociationWord(nextGameState.publishedClueWord || '')}» enviada a ${match.partner.full_name}.`
      );
    } finally {
      setSubmitting(false);
    }
  };

  const handleStage2SubmitGuess = async (
    nextGameState: ImageWordAssociationGameState
  ) => {
    if (!experience || submitting) return;
    setSubmitting(true);
    try {
      await persistStage2SharedState(nextGameState);
      onShowSnackbar('Fotografía seleccionada. Revelando el resultado de la ronda...');
    } finally {
      setSubmitting(false);
    }
  };

  const handleStage2ResolveRound = async (
    nextGameState: ImageWordAssociationGameState
  ) => {
    if (!experience || submitting) return;
    setSubmitting(true);
    try {
      await persistStage2SharedState(nextGameState);
    } finally {
      setSubmitting(false);
    }
  };

  const handleStage2AdvanceRound = async (
    nextGameState: ImageWordAssociationGameState
  ) => {
    if (!experience || submitting) return;
    setSubmitting(true);
    try {
      await persistStage2SharedState(nextGameState);
    } finally {
      setSubmitting(false);
    }
  };

  const handleStage2FinishGame = async ({
    outcome,
    summary,
    score,
    finalGameState,
  }: {
    outcome: 'won' | 'lost';
    summary: string;
    score: number;
    finalGameState: ImageWordAssociationGameState;
  }) => {
    if (!experience || submitting) return;
    setSubmitting(true);
    try {
      let ownRecord = ownSecrets[2] ?? null;
      if (stage2PrivateState) {
        ownRecord = await persistStage2PrivatePlayerState(
          stage2PrivateState,
          true
        );
      }

      const revealedSecrets = await fetchRevealedSecretsForStage(
        matchId,
        2,
        true,
        ownRecord
      );

      const reward = buildStageReward(2, outcome);
      const now = new Date().toISOString();

      const nextStage2Result: StraikStageResult = {
        ...experience.stage_results['2'],
        stage: 2,
        outcome,
        submitted_by: {
          ...experience.stage_results['2'].submitted_by,
          [match.user1_id]: true,
          [match.user2_id]: true,
        },
        revealed: true,
        score,
        summary,
        revealed_secrets: revealedSecrets,
        association_state: finalGameState,
        completed_at: now,
      };

      const nextExperience: StraikExperienceRow = {
        ...experience,
        stage_results: {
          ...experience.stage_results,
          '2': nextStage2Result,
        },
        unlocked_rewards: mergeReward(experience.unlocked_rewards, reward),
        updated_at: now,
      };

      const { experience: persisted } =
        await persistSharedStraikExperience(nextExperience);
      setExperience(persisted);

      onShowSnackbar(
        outcome === 'won'
          ? '¡Etapa 2 completada! Foto de logro personal desbloqueada y Etapa 3 habilitada.'
          : 'Etapa 2 registrada. Foto de logro personal desbloqueada y Etapa 3 lista sin bloqueo.'
      );
    } finally {
      setSubmitting(false);
    }
  };

  // ============================================================================
  // MANEJADORES ESPECÍFICOS DE LA ETAPA 3 (EL IMPOSTOR · 10 FIGURAS + 2/7 PALABRAS)
  // ============================================================================
  const persistStage3PrivatePlayerState = useCallback(
    async (
      nextPrivate: ImpostorPrivatePlayerState,
      isLocked: boolean
    ): Promise<StraikPrivateSecretRecord> => {
      const ownTurn = nextPrivate.turns['1'] || nextPrivate.turns['2'];
      const charName = ownTurn
        ? getImpostorCharacterById(ownTurn.secretCharacterId)?.name ||
          ownTurn.secretCharacterId
        : '';
      const clueSummary = ownTurn?.chosenWords
        ? ownTurn.chosenWords.map((w) => formatAssociationWord(w)).join(' + ')
        : '';

      const payload: Stage3PrivateSecret = {
        kind: 'stage3',
        assignedRole: 'impostor',
        secretCharacter: charName,
        privateClue: clueSummary,
        suspectedImpostor: 'partner',
        playerState: nextPrivate,
      };

      const { record } = await savePrivateStageSecret(
        matchId,
        3,
        currentUserId,
        payload,
        isLocked
      );
      setOwnSecrets((prev) => ({ ...prev, 3: record }));
      setStage3PrivateState(nextPrivate);
      return record;
    },
    [matchId, currentUserId]
  );

  const persistStage3SharedState = async (
    nextImpostorState: ImpostorGameState
  ): Promise<StraikExperienceRow | null> => {
    if (!experience) return null;
    const nextExperience: StraikExperienceRow = {
      ...experience,
      stage_results: {
        ...experience.stage_results,
        '3': {
          ...experience.stage_results['3'],
          impostor_state: nextImpostorState,
        },
      },
      updated_at: new Date().toISOString(),
    };

    const { experience: persisted } =
      await persistSharedStraikExperience(nextExperience);
    setExperience(persisted);
    return persisted;
  };

  const handleStage3PublishWords = async (
    nextGameState: ImpostorGameState,
    nextPrivateState: ImpostorPrivatePlayerState
  ) => {
    if (!experience || submitting) return;
    setSubmitting(true);
    try {
      await persistStage3PrivatePlayerState(nextPrivateState, false);
      await persistStage3SharedState(nextGameState);
      const words = nextGameState.publishedWords || [];
      onShowSnackbar(
        `Palabras «${formatAssociationWord(words[0] || '')}» y «${formatAssociationWord(words[1] || '')}» enviadas a ${match.partner.full_name}.`
      );
    } finally {
      setSubmitting(false);
    }
  };

  const handleStage3SubmitAccusation = async (
    nextGameState: ImpostorGameState
  ) => {
    if (!experience || submitting) return;
    setSubmitting(true);
    try {
      await persistStage3SharedState(nextGameState);
      onShowSnackbar('Acusación enviada. Revelando al personaje secreto...');
    } finally {
      setSubmitting(false);
    }
  };

  const handleStage3ResolveTurn = async (nextGameState: ImpostorGameState) => {
    if (!experience || submitting) return;
    setSubmitting(true);
    try {
      await persistStage3SharedState(nextGameState);
    } finally {
      setSubmitting(false);
    }
  };

  const handleStage3StartTurn2 = async (nextGameState: ImpostorGameState) => {
    if (!experience || submitting) return;
    setSubmitting(true);
    try {
      await persistStage3SharedState(nextGameState);
      onShowSnackbar('Papeles intercambiados: comienza el Turno 2.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleStage3FinishGame = async ({
    outcome,
    summary,
    score,
    finalGameState,
  }: {
    outcome: 'won' | 'lost';
    summary: string;
    score: number;
    finalGameState: ImpostorGameState;
  }) => {
    if (!experience || submitting) return;
    setSubmitting(true);
    try {
      let ownRecord = ownSecrets[3] ?? null;
      if (stage3PrivateState) {
        ownRecord = await persistStage3PrivatePlayerState(
          stage3PrivateState,
          true
        );
      }

      const revealedSecrets = await fetchRevealedSecretsForStage(
        matchId,
        3,
        true,
        ownRecord
      );

      const reward = buildStageReward(3, outcome);
      const now = new Date().toISOString();

      const nextStage3Result: StraikStageResult = {
        ...experience.stage_results['3'],
        stage: 3,
        outcome,
        submitted_by: {
          ...experience.stage_results['3'].submitted_by,
          [match.user1_id]: true,
          [match.user2_id]: true,
        },
        revealed: true,
        score,
        summary,
        revealed_secrets: revealedSecrets,
        impostor_state: finalGameState,
        completed_at: now,
      };

      const nextExperience: StraikExperienceRow = {
        ...experience,
        stage_results: {
          ...experience.stage_results,
          '3': nextStage3Result,
        },
        unlocked_rewards: mergeReward(experience.unlocked_rewards, reward),
        updated_at: now,
      };

      const { experience: persisted } =
        await persistSharedStraikExperience(nextExperience);
      setExperience(persisted);

      onShowSnackbar(
        outcome === 'won'
          ? '¡Etapa 3 completada! Obra cultural favorita desbloqueada y Etapa 4 lista.'
          : 'Etapa 3 registrada. Obra cultural favorita desbloqueada y Etapa 4 habilitada sin bloqueo.'
      );
    } finally {
      setSubmitting(false);
    }
  };

  // ============================================================================
  // MANEJADORES ESPECÍFICOS DE LAS ETAPAS 4 Y 5 (ELECCIÓN COMPARTIDA 2 DE 3 + DESEMPATE)
  // ============================================================================
  const handleSharedChoicePhase1Submit = async (
    stageNum: 4 | 5,
    pair: [SharedChoiceGameId, SharedChoiceGameId]
  ) => {
    if (!experience || submitting) return;
    setSubmitting(true);
    try {
      const payload: Stage4PrivateSecret | Stage5PrivateSecret =
        stageNum === 4
          ? {
              kind: 'stage4',
              phase: 1,
              selectedPair: pair,
            }
          : {
              kind: 'stage5',
              phase: 1,
              selectedPair: pair,
            };

      const { record } = await savePrivateStageSecret(
        matchId,
        stageNum,
        currentUserId,
        payload,
        true
      );
      setOwnSecrets((prev) => ({ ...prev, [stageNum]: record }));

      const stageKey = `${stageNum}` as '4' | '5';
      const currentResult = experience.stage_results[stageKey];
      const currentChoiceState = getSharedChoiceStateFor(experience, stageNum);

      const nextPhase1Submitted = {
        ...currentChoiceState.phase1SubmittedBy,
        [currentUserId]: true,
      };
      const nextChoiceState: SharedChoiceGameState = {
        ...currentChoiceState,
        phase: 'pick_two',
        phase1SubmittedBy: nextPhase1Submitted,
      };

      const updatedExperience: StraikExperienceRow = {
        ...experience,
        stage_results: {
          ...experience.stage_results,
          [stageKey]: {
            ...currentResult,
            submitted_by: {
              ...currentResult.submitted_by,
              [currentUserId]: true,
            },
            shared_choice_state: nextChoiceState,
          },
        },
        updated_at: new Date().toISOString(),
      };

      const { experience: persisted } =
        await persistSharedStraikExperience(updatedExperience);
      setExperience(persisted);

      const bothReady =
        Boolean(nextPhase1Submitted[match.user1_id]) &&
        Boolean(nextPhase1Submitted[match.user2_id]);

      if (bothReady) {
        autoRevealGuardRef.current.add(`${matchId}:${stageNum}:p1`);
        await resolveSharedChoicePhase1(persisted, stageNum, record);
      } else {
        onShowSnackbar(
          `Tus 2 juegos secretos de la Etapa ${stageNum} están bloqueados. Esperando a ${match.partner.full_name}.`
        );
      }
    } finally {
      setSubmitting(false);
    }
  };

  const handleSharedChoicePhase2Submit = async (
    stageNum: 4 | 5,
    pick: SharedChoiceGameId
  ) => {
    if (!experience || submitting) return;
    setSubmitting(true);
    try {
      const existingOwn = ownSecrets[stageNum]?.secret_payload;
      const existingPair =
        existingOwn &&
        (existingOwn.kind === 'stage4' || existingOwn.kind === 'stage5')
          ? existingOwn.selectedPair
          : undefined;

      const payload: Stage4PrivateSecret | Stage5PrivateSecret =
        stageNum === 4
          ? {
              kind: 'stage4',
              phase: 2,
              ...(existingPair ? { selectedPair: existingPair } : {}),
              tiebreakPick: pick,
            }
          : {
              kind: 'stage5',
              phase: 2,
              ...(existingPair ? { selectedPair: existingPair } : {}),
              tiebreakPick: pick,
            };

      const { record } = await savePrivateStageSecret(
        matchId,
        stageNum,
        currentUserId,
        payload,
        true
      );
      setOwnSecrets((prev) => ({ ...prev, [stageNum]: record }));

      const stageKey = `${stageNum}` as '4' | '5';
      const currentResult = experience.stage_results[stageKey];
      const currentChoiceState = getSharedChoiceStateFor(experience, stageNum);

      const nextPhase2Submitted = {
        ...currentChoiceState.phase2SubmittedBy,
        [currentUserId]: true,
      };

      const nextChoiceState: SharedChoiceGameState = {
        ...currentChoiceState,
        phase2SubmittedBy: nextPhase2Submitted,
      };

      const updatedExperience: StraikExperienceRow = {
        ...experience,
        stage_results: {
          ...experience.stage_results,
          [stageKey]: {
            ...currentResult,
            shared_choice_state: nextChoiceState,
          },
        },
        updated_at: new Date().toISOString(),
      };

      const { experience: persisted } =
        await persistSharedStraikExperience(updatedExperience);
      setExperience(persisted);

      const bothReady =
        Boolean(nextPhase2Submitted[match.user1_id]) &&
        Boolean(nextPhase2Submitted[match.user2_id]);

      if (bothReady) {
        autoRevealGuardRef.current.add(`${matchId}:${stageNum}:p2`);
        await resolveSharedChoicePhase2(persisted, stageNum, record);
      } else {
        onShowSnackbar(
          `Tu voto de desempate en la Etapa ${stageNum} quedó bloqueado en secreto. Esperando a ${match.partner.full_name}.`
        );
      }
    } finally {
      setSubmitting(false);
    }
  };

  const handleSharedChoiceResolveWithoutWaiting = async (stageNum: 4 | 5) => {
    if (!experience || submitting) return;
    setSubmitting(true);
    try {
      const currentChoiceState = getSharedChoiceStateFor(experience, stageNum);
      const ownSecret = ownSecrets[stageNum] ?? null;
      const revealedSecretsRaw = await fetchRevealedSecretsForStage(
        matchId,
        stageNum,
        true,
        ownSecret
      );

      const typedSecrets: Record<
        string,
        Stage4PrivateSecret | Stage5PrivateSecret
      > = {};
      Object.entries(revealedSecretsRaw).forEach(([uid, payload]) => {
        if (payload.kind === 'stage4' || payload.kind === 'stage5') {
          typedSecrets[uid] = payload;
        }
      });

      const ownPayload = typedSecrets[currentUserId];
      const ownPair = normalizeSelectedPair(ownPayload?.selectedPair);
      const ownTiebreak = isSharedChoiceGameId(ownPayload?.tiebreakPick)
        ? ownPayload.tiebreakPick
        : null;

      let winningGameId: SharedChoiceGameId = 'private_word_tetris';
      if (ownTiebreak) {
        winningGameId = ownTiebreak;
      } else if (ownPair) {
        winningGameId = resolveSinglePlayerPairFallback(
          currentChoiceState.seed,
          stageNum,
          ownPair
        );
      }

      const now = new Date().toISOString();
      const summary = buildSharedChoiceSummary(
        stageNum,
        'manual_close',
        winningGameId
      );

      const finalChoiceState: SharedChoiceGameState = {
        ...currentChoiceState,
        phase: 'resolved',
        ...(ownPair
          ? {
              phase1RevealedPairs: {
                ...(currentChoiceState.phase1RevealedPairs || {}),
                [currentUserId]: ownPair,
              },
            }
          : {}),
        ...(ownTiebreak
          ? {
              phase2RevealedPicks: {
                ...(currentChoiceState.phase2RevealedPicks || {}),
                [currentUserId]: ownTiebreak,
              },
            }
          : {}),
        winningGameId,
        resolutionMode: 'manual_close',
        resolutionSummary: summary,
        resolvedAt: now,
      };

      await finalizeSharedChoiceStage(experience, stageNum, {
        finalChoiceState,
        outcome: 'won',
        score: 200,
        summary,
        revealedSecrets: typedSecrets,
      });

      onShowSnackbar(
        stageNum === 5
          ? 'Etapa 5 completada. Experiencia finalizada y contactos externos desbloqueados.'
          : 'Etapa 4 resuelta. Propuesta de plan desbloqueada.'
      );
    } finally {
      setSubmitting(false);
    }
  };

  const handleSharedChoiceCloseWithoutMatch = async (stageNum: 4 | 5) => {
    if (!experience || submitting) return;
    setSubmitting(true);
    try {
      const currentChoiceState = getSharedChoiceStateFor(experience, stageNum);
      const now = new Date().toISOString();
      const fallbackGame: SharedChoiceGameId =
        currentChoiceState.tiedPair?.[0] || 'private_word_tetris';
      const summary =
        stageNum === 5
          ? 'Segunda elección cerrada sin bloqueo. Se completan las 5 etapas y se revelan los contactos externos.'
          : 'Primera elección cerrada sin bloqueo. Se desbloquea la propuesta de plan y queda habilitada la Etapa 5.';

      const finalChoiceState: SharedChoiceGameState = {
        ...currentChoiceState,
        phase: 'resolved',
        winningGameId: fallbackGame,
        resolutionMode: 'manual_close',
        resolutionSummary: summary,
        resolvedAt: now,
      };

      await finalizeSharedChoiceStage(experience, stageNum, {
        finalChoiceState,
        outcome: 'lost',
        score: 0,
        summary,
        revealedSecrets: {},
      });

      onShowSnackbar(
        stageNum === 5
          ? 'Etapa 5 cerrada sin bloqueo. Contactos externos desbloqueados.'
          : 'Etapa 4 cerrada sin bloqueo. Ya puedes pasar a la Etapa 5.'
      );
    } finally {
      setSubmitting(false);
    }
  };

  // Avanzar a la siguiente etapa (permitido tanto tras victoria como tras derrota)
  const handleAdvanceToNextStage = async (fromStage: StraikStageNumber) => {
    if (!experience || submitting) return;
    setSubmitting(true);
    try {
      const isFinalStage = fromStage === 5;
      const nextStage: StraikStageNumber = isFinalStage
        ? 5
        : ((fromStage + 1) as StraikStageNumber);

      const nextExperience: StraikExperienceRow = {
        ...experience,
        current_stage: nextStage,
        status: isFinalStage ? 'completed' : 'active',
        updated_at: new Date().toISOString(),
      };

      const { experience: persisted } =
        await persistSharedStraikExperience(nextExperience);
      setExperience(persisted);
      setViewedStage(nextStage);

      if (isFinalStage) {
        onShowSnackbar('¡Recorrido de 5 etapas completado!');
      } else {
        onShowSnackbar(`Etapa ${nextStage} desbloqueada.`);
      }
    } finally {
      setSubmitting(false);
    }
  };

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
  const activeStageKey = `${viewedStage}` as `${StraikStageNumber}`;
  const activeStageResult: StraikStageResult | null = experience
    ? experience.stage_results[activeStageKey]
    : null;

  const isPartnerSubmitted = useMemo(() => {
    if (!activeStageResult) return false;
    if (viewedStage === 4 || viewedStage === 5) {
      const choice = activeStageResult.shared_choice_state;
      if (choice?.phase === 'tiebreak_one') {
        return Boolean(choice.phase2SubmittedBy?.[partnerId]);
      }
      if (choice?.phase === 'pick_two') {
        return Boolean(choice.phase1SubmittedBy?.[partnerId]);
      }
    }
    return Boolean(activeStageResult.submitted_by?.[partnerId]);
  }, [activeStageResult, partnerId, viewedStage]);
  const isStageResolved = Boolean(
    activeStageResult &&
      activeStageResult.revealed &&
      activeStageResult.outcome !== 'pending'
  );

  // Estado determinista y sincronizado de la Etapa 1 (Tetris de palabras privadas)
  const stage1GameState = useMemo<WordTetrisGameState | null>(() => {
    if (!experience) return null;
    const existing = experience.stage_results['1']?.game_state;
    if (
      existing &&
      Array.isArray(existing.pieceIds) &&
      existing.pieceIds.length === 3 &&
      existing.board &&
      Array.isArray(existing.board.targetCells)
    ) {
      return existing;
    }
    return createInitialWordTetrisGameState(
      `${matchId}:${experience.seed}`,
      match.user1_id,
      match.user2_id
    );
  }, [experience, matchId, match.user1_id, match.user2_id]);

  // Estado determinista y sincronizado de la Etapa 2 (Asociación de imágenes históricas y palabras secretas)
  const stage2GameState = useMemo<ImageWordAssociationGameState | null>(() => {
    if (!experience) return null;
    const existing = experience.stage_results['2']?.association_state;
    if (
      existing &&
      Array.isArray(existing.visiblePhotoIds) &&
      existing.visiblePhotoIds.length === 6 &&
      typeof existing.roundNumber === 'number'
    ) {
      return existing;
    }
    return createInitialAssociationGameState(
      `${matchId}:${experience.seed}`,
      match.user1_id,
      match.user2_id
    );
  }, [experience, matchId, match.user1_id, match.user2_id]);

  // Inicializar y persistir en privado (RLS `straik_stage_secrets`) las 3 palabras secretas disjuntas y la foto objetivo de Etapa 2
  const stage2PlayerSlot: 0 | 1 = match.user1_id === currentUserId ? 0 : 1;
  const ensuredStage2Private = useMemo(() => {
    if (!stage2GameState) return null;
    return ensurePrivatePlayerState(
      stage2GameState,
      stage2PlayerSlot,
      currentUserId,
      stage2PrivateState
    );
  }, [stage2GameState, stage2PlayerSlot, currentUserId, stage2PrivateState]);

  const stage2PrivateSyncKeyRef = useRef<string>('');
  useEffect(() => {
    if (
      !experience ||
      !stage2GameState ||
      !ensuredStage2Private ||
      viewedStage !== 2 ||
      experience.stage_results['2']?.revealed
    ) {
      return;
    }
    if (!ensuredStage2Private.changed) return;

    const syncKey = `${matchId}:${stage2GameState.roundNumber}:${stage2GameState.turnStep}:${ensuredStage2Private.state.currentHand.join(',')}:${ensuredStage2Private.state.assignedTargetsByRound[String(stage2GameState.roundNumber)]?.targetPhotoId || ''}`;
    if (stage2PrivateSyncKeyRef.current === syncKey) return;
    stage2PrivateSyncKeyRef.current = syncKey;

    setStage2PrivateState(ensuredStage2Private.state);
    void persistStage2PrivatePlayerState(ensuredStage2Private.state, false);
  }, [
    experience,
    stage2GameState,
    ensuredStage2Private,
    viewedStage,
    matchId,
    persistStage2PrivatePlayerState,
  ]);

  // Estado determinista y sincronizado de la Etapa 3 ("El impostor": 10 figuras reconocibles + 2 turnos)
  const stage3GameState = useMemo<ImpostorGameState | null>(() => {
    if (!experience) return null;
    const existing = experience.stage_results['3']?.impostor_state;
    if (
      existing &&
      Array.isArray(existing.visibleCharacterIds) &&
      existing.visibleCharacterIds.length === 10 &&
      (existing.turnNumber === 1 || existing.turnNumber === 2)
    ) {
      return existing;
    }
    return createInitialImpostorGameState(
      `${matchId}:${experience.seed}`,
      match.user1_id,
      match.user2_id
    );
  }, [experience, matchId, match.user1_id, match.user2_id]);

  // Inicializar y persistir en privado (RLS `straik_stage_secrets`) el personaje secreto + 7 palabras aleatorias de Etapa 3
  const ensuredStage3Private = useMemo(() => {
    if (!stage3GameState) return null;
    return ensureImpostorPrivatePlayerState(
      stage3GameState,
      stage2PlayerSlot,
      currentUserId,
      stage3PrivateState
    );
  }, [stage3GameState, stage2PlayerSlot, currentUserId, stage3PrivateState]);

  const stage3PrivateSyncKeyRef = useRef<string>('');
  useEffect(() => {
    if (
      !experience ||
      !stage3GameState ||
      !ensuredStage3Private ||
      viewedStage !== 3 ||
      experience.stage_results['3']?.revealed
    ) {
      return;
    }
    if (!ensuredStage3Private.changed) return;

    const tAssign =
      ensuredStage3Private.state.turns[String(stage3GameState.turnNumber)] ||
      ensuredStage3Private.state.turns['1'] ||
      ensuredStage3Private.state.turns['2'];
    const syncKey = `${matchId}:${stage3GameState.turnNumber}:${stage3GameState.turnStep}:${tAssign?.secretCharacterId || ''}:${tAssign?.words7?.join(',') || ''}`;
    if (stage3PrivateSyncKeyRef.current === syncKey) return;
    stage3PrivateSyncKeyRef.current = syncKey;

    setStage3PrivateState(ensuredStage3Private.state);
    void persistStage3PrivatePlayerState(ensuredStage3Private.state, false);
  }, [
    experience,
    stage3GameState,
    ensuredStage3Private,
    viewedStage,
    matchId,
    persistStage3PrivatePlayerState,
  ]);

  const totalScore = useMemo(() => {
    if (!experience) return 0;
    return STRAIK_STAGE_NUMBERS.reduce((sum, num) => {
      const k = `${num}` as `${StraikStageNumber}`;
      return sum + (experience.stage_results[k]?.score || 0);
    }, 0);
  }, [experience]);

  const winsCount = useMemo(() => {
    if (!experience) return 0;
    return STRAIK_STAGE_NUMBERS.filter(
      (num) =>
        experience.stage_results[`${num}` as `${StraikStageNumber}`]
          ?.outcome === 'won'
    ).length;
  }, [experience]);

  const lossesCount = useMemo(() => {
    if (!experience) return 0;
    return STRAIK_STAGE_NUMBERS.filter(
      (num) =>
        experience.stage_results[`${num}` as `${StraikStageNumber}`]
          ?.outcome === 'lost'
    ).length;
  }, [experience]);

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

  const unlockedMilestonesCount = useMemo(() => {
    if (!experience) return 0;
    return getProgressiveUnlockStatuses(experience).filter((item) => item.unlocked)
      .length;
  }, [experience]);

  const needsPreGamePlanSetup = Boolean(
    experience &&
      !ownPlanProposal &&
      experience.current_stage === 1 &&
      !experience.stage_results['1'].revealed &&
      !experience.stage_results['1'].submitted_by[currentUserId] &&
      !experience.stage_results['1'].game_state?.namedBy?.[currentUserId]
  );

  const renderStageInteractiveBody = () => {
    if (!experience || !activeStageResult) return null;

    // Si la etapa ya está revelada/resuelta, mostramos el resultado, los datos revelados y la recompensa desbloqueada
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
                : 'bg-[#FF007F]/8 border-[#FF007F]/45'
            }`}
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2.5">
                {activeStageResult.outcome === 'won' ? (
                  <Trophy className="w-5 h-5 text-[#00E5FF]" />
                ) : (
                  <Flag className="w-5 h-5 text-[#FF007F]" />
                )}
                <span className="text-sm font-bold text-white">
                  {activeStageResult.outcome === 'won'
                    ? `Etapa ${viewedStage} superada`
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
                            <p className="text-xs text-[#D1D1DC]">
                              Personaje asignado:{' '}
                              <strong className="text-white">
                                {payload.secretCharacter || '—'}
                              </strong>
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
                              {payload.selectedOptionId || 'Elección registrada'}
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
                          tiebreak_random: 'Desempate aleatorio reproducible',
                          manual_close: 'Resolución directa',
                        } as Record<SharedChoiceResolutionMode, string>
                      )[activeStageResult.shared_choice_state.resolutionMode]}
                    </span>
                  </span>
                )}
              </div>
            )}

          {/* Recompensa progresiva real de esta etapa (Etapas 1-3 perfil permanente, Etapa 4 plan del Straik, Etapa 5 contactos externos) */}
          <StraikUnlockablesVault
            experience={experience}
            currentUserId={currentUserId}
            currentProfile={currentProfile}
            partner={match.partner}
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

    // ========================================================================
    // ETAPA 1: TETRIS DE PALABRAS PRIVADAS (POLIOMINÓS 3–7 + TURNOS EN VIVO)
    // ========================================================================
    if (viewedStage === 1 && stage1GameState) {
      return (
        <PrivateWordTetrisGame
          gameState={stage1GameState}
          currentUserId={currentUserId}
          partnerId={partnerId}
          partnerName={match.partner.full_name}
          ownPieceNames={stage1PieceNames}
          submitting={submitting}
          onSavePrivateNames={handleStage1SavePrivateNames}
          onUpdateGameState={handleStage1UpdateGameState}
          onFinishGame={handleStage1FinishGame}
        />
      );
    }

    // ========================================================================
    // ETAPA 2: ASOCIACIÓN DE IMÁGENES Y PALABRAS (100 FOTOS HISTÓRICAS + 6 RONDAS)
    // ========================================================================
    if (viewedStage === 2 && stage2GameState && ensuredStage2Private) {
      return (
        <ImageWordAssociationGame
          gameState={stage2GameState}
          privateState={ensuredStage2Private.state}
          currentUserId={currentUserId}
          partnerName={match.partner.full_name}
          submitting={submitting}
          onPublishClue={handleStage2PublishClue}
          onSubmitGuess={handleStage2SubmitGuess}
          onResolveRound={handleStage2ResolveRound}
          onAdvanceRound={handleStage2AdvanceRound}
          onFinishGame={handleStage2FinishGame}
        />
      );
    }

    // ========================================================================
    // ETAPA 3: EL IMPOSTOR (10 FIGURAS RECONOCIBLES + 2 DE 7 PALABRAS + 2 TURNOS)
    // ========================================================================
    if (viewedStage === 3 && stage3GameState && ensuredStage3Private) {
      return (
        <ImpostorGame
          gameState={stage3GameState}
          privateState={ensuredStage3Private.state}
          currentUserId={currentUserId}
          partnerName={match.partner.full_name}
          submitting={submitting}
          onPublishWords={handleStage3PublishWords}
          onSubmitAccusation={handleStage3SubmitAccusation}
          onResolveTurn={handleStage3ResolveTurn}
          onStartTurn2={handleStage3StartTurn2}
          onFinishGame={handleStage3FinishGame}
        />
      );
    }

    // ========================================================================
    // ETAPAS 4 Y 5: PRIMERA Y SEGUNDA ELECCIÓN COMPARTIDA (2 DE 3 JUEGOS + DESEMPATE)
    // ========================================================================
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
          onResolveWithoutWaiting={() =>
            handleSharedChoiceResolveWithoutWaiting(viewedStage)
          }
          onCloseWithoutMatch={() =>
            handleSharedChoiceCloseWithoutMatch(viewedStage)
          }
        />
      );
    }

    return null;
  };

  return (
    <div className="flex flex-col h-full w-full overflow-hidden bg-[#1A1A24]">
      {/* Cabecera fija del Straik (conserva perfil, presencia, bloqueo y deshacer Straik) */}
      <div className="shrink-0 z-20 w-full px-3 sm:px-5 py-3 bg-[#0F0F13] border-b border-[#2A2A35] flex items-center justify-between gap-2">
        <div className="flex items-center gap-2 sm:gap-3 min-w-0 flex-1">
          <button
            type="button"
            onClick={onBackMobile}
            className="md:hidden w-9 h-9 rounded-full bg-[#1A1A24] border border-[#2A2A35] flex items-center justify-center text-white shrink-0 cursor-pointer"
            aria-label="Volver a la lista de straiks"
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

          <div className="relative">
            <button
              type="button"
              onClick={() => setMenuOpen((prev) => !prev)}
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
        /* PASO PREVIO BREVE POR STRAIK: Propuesta personalizada de plan exclusiva para este match_id */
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
          {/* Barra compacta del plan personalizado exclusivo de este Straik (editable antes de revelar Etapa 4) */}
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

          {/* Bóveda persistente de desbloqueos progresivos por match_id (Etapas 1 a 5) */}
          {showRewardsPanel && (
            <StraikUnlockablesVault
              experience={experience}
              currentUserId={currentUserId}
              currentProfile={currentProfile}
              partner={match.partner}
              ownPlanProposal={ownPlanProposal}
              revealedPlans={revealedPlans}
              onOpenProfileEditor={onOpenProfileEditor}
              onShowSnackbar={onShowSnackbar}
            />
          )}

          {/* Banner de recorrido finalizado cuando ya completaron las 5 etapas */}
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
                  {winsCount} victorias · {lossesCount} derrotas · {totalScore} pts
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

            {/* Regla explícita de privacidad de secretos */}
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
