import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { supabase } from '../lib/supabase';
import {
  STRAIK_STAGE_NUMBERS,
  buildStageReward,
  fetchRevealedSecretsForStage,
  fetchRevealedStraikPlans,
  loadOrCreateStraikExperience,
  loadOwnStraikPlanProposal,
  mergeReward,
  normalizeStraikExperience,
  persistSharedStraikExperience,
  savePrivateStageSecret,
  saveStraikPlanProposal,
} from '../lib/straikExperienceUtils';
import {
  WordTetrisGameState,
  createInitialWordTetrisGameState,
} from '../lib/wordTetrisEngine';
import {
  AssociationPrivatePlayerState,
  ImageWordAssociationGameState,
  createInitialAssociationGameState,
  ensurePrivatePlayerState,
} from '../lib/imageWordAssociationEngine';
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
  buildSharedChoiceSummary,
  createInitialSharedChoiceState,
  isSharedChoiceGameId,
  normalizeSelectedPair,
  resolvePhase1Pairs,
  resolvePhase2Tiebreak,
  resolveSinglePlayerPairFallback,
} from '../lib/sharedChoiceEngine';
import { getProgressiveUnlockStatuses } from '../components/StraikUnlockablesVault';
import { MatchRecord } from '../types/models';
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

interface UseStraikExperienceParams {
  match: MatchRecord;
  currentUserId: string;
  onShowSnackbar: (message: string, type?: 'info' | 'error') => void;
}

const getErrorMessage = (error: unknown, fallback: string): string => {
  if (
    error &&
    typeof error === 'object' &&
    'message' in error &&
    typeof (error as { message?: unknown }).message === 'string' &&
    (error as { message: string }).message.trim().length > 0
  ) {
    return (error as { message: string }).message;
  }
  return fallback;
};

export function useStraikExperience({
  match,
  currentUserId,
  onShowSnackbar,
}: UseStraikExperienceParams) {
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

  // Borradores privados locales por etapa (solo se persisten en `straik_stage_secrets` con RLS por usuario)
  const [stage1PieceNames, setStage1PieceNames] = useState<
    Record<string, string>
  >({});
  const [stage2PrivateState, setStage2PrivateState] =
    useState<AssociationPrivatePlayerState | null>(null);
  const [stage3PrivateState, setStage3PrivateState] =
    useState<ImpostorPrivatePlayerState | null>(null);

  const autoRevealGuardRef = useRef<Set<string>>(new Set());
  const stage2PrivateSyncKeyRef = useRef<string>('');
  const stage3PrivateSyncKeyRef = useRef<string>('');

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

  // Carga inicial y ciclo de vida autónomo del canal Realtime filtrado por `match_id`
  useEffect(() => {
    let isActive = true;
    autoRevealGuardRef.current.clear();
    stage2PrivateSyncKeyRef.current = '';
    stage3PrivateSyncKeyRef.current = '';
    setLoading(true);
    setPartnerInRoom(false);
    setEditingPlanInline(false);
    setRevealedPlans({});

    const bootstrap = async () => {
      try {
        const [result, ownPlan] = await Promise.all([
          loadOrCreateStraikExperience(matchId, currentUserId),
          loadOwnStraikPlanProposal(matchId, currentUserId),
        ]);
        if (!isActive) return;

        setExperience(result.experience);
        setOwnSecrets(result.ownSecrets);
        setOwnPlanProposal(ownPlan);
        setPlanDraftText(ownPlan?.plan_text || '');
        setViewedStage(result.experience.current_stage);
        hydrateDraftsFromSecrets(result.ownSecrets);

        if (result.experience.stage_results['4']?.revealed) {
          try {
            const plans = await fetchRevealedStraikPlans(matchId, ownPlan);
            if (isActive) {
              setRevealedPlans(plans);
            }
          } catch (planErr) {
            if (isActive) {
              onShowSnackbar(
                getErrorMessage(
                  planErr,
                  'No se pudieron cargar los planes desbloqueados.'
                ),
                'error'
              );
            }
          }
        }
      } catch (err) {
        if (isActive) {
          onShowSnackbar(
            getErrorMessage(
              err,
              'No se pudo cargar la experiencia compartida de este Straik.'
            ),
            'error'
          );
        }
      } finally {
        if (isActive) {
          setLoading(false);
        }
      }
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

    return () => {
      isActive = false;
      void channel.untrack();
      supabase.removeChannel(channel);
    };
  }, [
    matchId,
    currentUserId,
    partnerId,
    hydrateDraftsFromSecrets,
    onShowSnackbar,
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
      return createInitialSharedChoiceState(exp.seed, stageNum);
    },
    []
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
        revealedSecrets: Record<
          string,
          Stage4PrivateSecret | Stage5PrivateSecret
        >;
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
        status: stageNum === 5 ? 'completed' : exp.status,
        stage_results: {
          ...exp.stage_results,
          [stageKey]: nextStageResult,
        },
        unlocked_rewards: mergeReward(exp.unlocked_rewards, reward),
        updated_at: now,
      };

      const saved = await persistSharedStraikExperience(nextExperience);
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

      try {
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
        if (
          phase1Outcome.status === 'tiebreak_needed' &&
          phase1Outcome.tiedPair
        ) {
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

          const saved = await persistSharedStraikExperience(nextExperience);
          setExperience(saved);
          onShowSnackbar(
            '¡Elegisteis exactamente el mismo par! Escoged 1 de esos 2 juegos para desempatar.'
          );
          return saved;
        }

        return exp;
      } catch (err) {
        onShowSnackbar(
          getErrorMessage(
            err,
            'No se pudo resolver la primera votación compartida.'
          ),
          'error'
        );
        return exp;
      }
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

      try {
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
          score:
            tiebreakOutcome.resolutionMode === 'tiebreak_unanimous' ? 300 : 250,
          summary,
          revealedSecrets: typedSecrets,
        });

        onShowSnackbar(
          stageNum === 5
            ? '¡Desempate resuelto y Etapa 5 completada! Contactos externos desbloqueados.'
            : '¡Desempate resuelto! Propuestas de plan personalizadas desbloqueadas.'
        );
        return saved;
      } catch (err) {
        onShowSnackbar(
          getErrorMessage(err, 'No se pudo resolver el desempate.'),
          'error'
        );
        return exp;
      }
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
    void fetchRevealedStraikPlans(matchId, ownPlanProposal)
      .then((plans) => {
        if (isActive) {
          setRevealedPlans(plans);
        }
      })
      .catch((err) => {
        if (isActive) {
          onShowSnackbar(
            getErrorMessage(
              err,
              'No se pudieron sincronizar los planes revelados.'
            ),
            'error'
          );
        }
      });
    return () => {
      isActive = false;
    };
  }, [isStage4Revealed, matchId, ownPlanProposal, onShowSnackbar]);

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
      const proposal = await saveStraikPlanProposal(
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

      const persisted = await persistSharedStraikExperience(nextExperience);
      setExperience(persisted);

      onShowSnackbar(
        `Plan privado guardado solo para tu Straik con ${match.partner.full_name}.`
      );
    } catch (err) {
      onShowSnackbar(
        getErrorMessage(err, 'No se pudo guardar tu propuesta de plan.'),
        'error'
      );
    } finally {
      setSavingPlan(false);
    }
  };

  // Auto-resolución en tiempo real de las Etapas 4 y 5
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
  // ETAPA 1: TETRIS DE PALABRAS PRIVADAS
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

      const record = await savePrivateStageSecret(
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

      const persisted = await persistSharedStraikExperience(nextExperience);
      setExperience(persisted);

      onShowSnackbar(
        nextGameState.phase === 'playing'
          ? '¡Ambos habéis nombrado las piezas! Comienza la partida sobre el tablero validado.'
          : `Tus 3 nombres secretos están protegidos. Esperando a ${match.partner.full_name}.`
      );
    } catch (err) {
      onShowSnackbar(
        getErrorMessage(err, 'No se pudieron guardar tus palabras secretas.'),
        'error'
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

      const persisted = await persistSharedStraikExperience(nextExperience);
      setExperience(persisted);
    } catch (err) {
      onShowSnackbar(
        getErrorMessage(err, 'No se pudo sincronizar la jugada en el tablero.'),
        'error'
      );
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

      const persisted = await persistSharedStraikExperience(nextExperience);
      setExperience(persisted);

      onShowSnackbar(
        outcome === 'won'
          ? '¡Tablero completado en equipo! Foto favorita desbloqueada y Etapa 2 lista.'
          : 'Partida registrada como derrota conjunta. Foto favorita desbloqueada y Etapa 2 habilitada.'
      );
    } catch (err) {
      onShowSnackbar(
        getErrorMessage(err, 'No se pudo finalizar la Etapa 1.'),
        'error'
      );
    } finally {
      setSubmitting(false);
    }
  };

  // ============================================================================
  // ETAPA 2: ASOCIACIÓN DE IMÁGENES Y PALABRAS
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
      const record = await savePrivateStageSecret(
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

    const persisted = await persistSharedStraikExperience(nextExperience);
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
    } catch (err) {
      onShowSnackbar(
        getErrorMessage(err, 'No se pudo enviar tu palabra pista.'),
        'error'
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
      onShowSnackbar(
        'Fotografía seleccionada. Revelando el resultado de la ronda...'
      );
    } catch (err) {
      onShowSnackbar(
        getErrorMessage(err, 'No se pudo registrar tu elección de fotografía.'),
        'error'
      );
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
    } catch (err) {
      onShowSnackbar(
        getErrorMessage(err, 'No se pudo actualizar el resultado de la ronda.'),
        'error'
      );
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
    } catch (err) {
      onShowSnackbar(
        getErrorMessage(err, 'No se pudo avanzar a la siguiente ronda.'),
        'error'
      );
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

      const persisted = await persistSharedStraikExperience(nextExperience);
      setExperience(persisted);

      onShowSnackbar(
        outcome === 'won'
          ? '¡Etapa 2 completada! Foto de logro personal desbloqueada y Etapa 3 habilitada.'
          : 'Etapa 2 registrada. Foto de logro personal desbloqueada y Etapa 3 lista sin bloqueo.'
      );
    } catch (err) {
      onShowSnackbar(
        getErrorMessage(err, 'No se pudo finalizar la Etapa 2.'),
        'error'
      );
    } finally {
      setSubmitting(false);
    }
  };

  // ============================================================================
  // ETAPA 3: EL IMPOSTOR (10 FIGURAS + 2 DE 7 PALABRAS)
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

      const record = await savePrivateStageSecret(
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

    const persisted = await persistSharedStraikExperience(nextExperience);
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
    } catch (err) {
      onShowSnackbar(
        getErrorMessage(err, 'No se pudieron enviar las dos palabras pista.'),
        'error'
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
    } catch (err) {
      onShowSnackbar(
        getErrorMessage(err, 'No se pudo enviar tu acusación.'),
        'error'
      );
    } finally {
      setSubmitting(false);
    }
  };

  const handleStage3ResolveTurn = async (nextGameState: ImpostorGameState) => {
    if (!experience || submitting) return;
    setSubmitting(true);
    try {
      await persistStage3SharedState(nextGameState);
    } catch (err) {
      onShowSnackbar(
        getErrorMessage(err, 'No se pudo resolver el turno actual.'),
        'error'
      );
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
    } catch (err) {
      onShowSnackbar(
        getErrorMessage(err, 'No se pudo iniciar el Turno 2.'),
        'error'
      );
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

      const persisted = await persistSharedStraikExperience(nextExperience);
      setExperience(persisted);

      onShowSnackbar(
        outcome === 'won'
          ? '¡Etapa 3 completada! Obra cultural favorita desbloqueada y Etapa 4 lista.'
          : 'Etapa 3 registrada. Obra cultural favorita desbloqueada y Etapa 4 habilitada sin bloqueo.'
      );
    } catch (err) {
      onShowSnackbar(
        getErrorMessage(err, 'No se pudo finalizar la Etapa 3.'),
        'error'
      );
    } finally {
      setSubmitting(false);
    }
  };

  // ============================================================================
  // ETAPAS 4 Y 5: ELECCIÓN COMPARTIDA (2 DE 3 JUEGOS + DESEMPATE)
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

      const record = await savePrivateStageSecret(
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

      const persisted = await persistSharedStraikExperience(updatedExperience);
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
    } catch (err) {
      onShowSnackbar(
        getErrorMessage(err, 'No se pudo guardar tu elección secreta.'),
        'error'
      );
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

      const record = await savePrivateStageSecret(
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

      const persisted = await persistSharedStraikExperience(updatedExperience);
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
    } catch (err) {
      onShowSnackbar(
        getErrorMessage(err, 'No se pudo guardar tu voto de desempate.'),
        'error'
      );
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
    } catch (err) {
      onShowSnackbar(
        getErrorMessage(err, 'No se pudo cerrar la etapa.'),
        'error'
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
    } catch (err) {
      onShowSnackbar(
        getErrorMessage(err, 'No se pudo cerrar la etapa sin bloqueo.'),
        'error'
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

      const persisted = await persistSharedStraikExperience(nextExperience);
      setExperience(persisted);
      setViewedStage(nextStage);

      if (isFinalStage) {
        onShowSnackbar('¡Recorrido de 5 etapas completado!');
      } else {
        onShowSnackbar(`Etapa ${nextStage} desbloqueada.`);
      }
    } catch (err) {
      onShowSnackbar(
        getErrorMessage(err, 'No se pudo avanzar a la siguiente etapa.'),
        'error'
      );
    } finally {
      setSubmitting(false);
    }
  };

  // ============================================================================
  // ESTADOS DERIVADOS DETERMINISTAS POR ETAPA (USANDO `experience.seed` DIRECTO)
  // ============================================================================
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
      experience.seed,
      match.user1_id,
      match.user2_id
    );
  }, [experience, match.user1_id, match.user2_id]);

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
      experience.seed,
      match.user1_id,
      match.user2_id
    );
  }, [experience, match.user1_id, match.user2_id]);

  const playerSlot: 0 | 1 = match.user1_id === currentUserId ? 0 : 1;

  const ensuredStage2Private = useMemo(() => {
    if (!stage2GameState) return null;
    return ensurePrivatePlayerState(
      stage2GameState,
      playerSlot,
      currentUserId,
      stage2PrivateState
    );
  }, [stage2GameState, playerSlot, currentUserId, stage2PrivateState]);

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
    void persistStage2PrivatePlayerState(ensuredStage2Private.state, false).catch(
      (err) => {
        onShowSnackbar(
          getErrorMessage(
            err,
            'No se pudo sincronizar tu mano secreta de Etapa 2.'
          ),
          'error'
        );
      }
    );
  }, [
    experience,
    stage2GameState,
    ensuredStage2Private,
    viewedStage,
    matchId,
    persistStage2PrivatePlayerState,
    onShowSnackbar,
  ]);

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
      experience.seed,
      match.user1_id,
      match.user2_id
    );
  }, [experience, match.user1_id, match.user2_id]);

  const ensuredStage3Private = useMemo(() => {
    if (!stage3GameState) return null;
    return ensureImpostorPrivatePlayerState(
      stage3GameState,
      playerSlot,
      currentUserId,
      stage3PrivateState
    );
  }, [stage3GameState, playerSlot, currentUserId, stage3PrivateState]);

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
    void persistStage3PrivatePlayerState(ensuredStage3Private.state, false).catch(
      (err) => {
        onShowSnackbar(
          getErrorMessage(
            err,
            'No se pudo sincronizar tu asignación secreta de Etapa 3.'
          ),
          'error'
        );
      }
    );
  }, [
    experience,
    stage3GameState,
    ensuredStage3Private,
    viewedStage,
    matchId,
    persistStage3PrivatePlayerState,
    onShowSnackbar,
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

  return {
    experience,
    ownSecrets,
    ownPlanProposal,
    planDraftText,
    setPlanDraftText,
    savingPlan,
    editingPlanInline,
    setEditingPlanInline,
    revealedPlans,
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
    handleStage2FinishGame,
    handleStage3PublishWords,
    handleStage3SubmitAccusation,
    handleStage3ResolveTurn,
    handleStage3StartTurn2,
    handleStage3FinishGame,
    handleSharedChoicePhase1Submit,
    handleSharedChoicePhase2Submit,
    handleSharedChoiceResolveWithoutWaiting,
    handleSharedChoiceCloseWithoutMatch,
    handleAdvanceToNextStage,
  };
}
