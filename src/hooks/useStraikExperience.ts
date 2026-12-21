import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { supabase } from '../lib/supabase';
import {
  STRAIK_STAGE_NUMBERS,
  advanceStraikStage,
  completeStraikStage,
  deriveStageGameSeed,
  fetchRevealedStraikPlans,
  loadOrCreateStraikExperience,
  loadOwnStraikPlanProposal,
  markStraikPlanReady,
  normalizeStraikExperience,
  patchStraikStageResult,
  requestStraikStageForfeit,
  resolveAssociationRoundOnServer,
  resolveImpostorTurnOnServer,
  resolveSharedChoiceStage,
  savePrivateStageSecret,
  saveStraikPlanProposal,
} from '../lib/straikExperienceUtils';
import {
  fetchStraikUnlockedPartnerRewards,
  getErrorMessage,
} from '../lib/profileUtils';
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
  createInitialSharedChoiceState,
  getSharedChoiceGameById,
} from '../lib/sharedChoiceEngine';
import { getProgressiveUnlockStatuses } from '../components/StraikUnlockablesVault';
import { MatchRecord, UnlockedPartnerProfileRewards } from '../types/models';
import {
  Stage4PrivateSecret,
  Stage5PrivateSecret,
  StraikExperienceRow,
  StraikPlanProposal,
  StraikPresencePayload,
  StraikPrivateSecretPayload,
  StraikPrivateSecretRecord,
  StraikStageNumber,
  StraikStageOutcome,
  StraikStageResult,
} from '../types/straikExperience';

interface UseStraikExperienceParams {
  match: MatchRecord;
  currentUserId: string;
  onShowSnackbar: (message: string, type?: 'info' | 'error') => void;
}

export function getActivePlayableGameForStage(
  exp: StraikExperienceRow | null,
  stageNum: StraikStageNumber
): SharedChoiceGameId | null {
  if (stageNum === 1) return 'private_word_tetris';
  if (stageNum === 2) return 'image_word_association';
  if (stageNum === 3) return 'the_impostor';
  if (!exp) return null;
  const stageKey = `${stageNum}` as '4' | '5';
  const choice = exp.stage_results[stageKey]?.shared_choice_state;
  if (choice?.phase === 'playing_winner' && choice.winningGameId) {
    return choice.winningGameId;
  }
  return null;
}

function getStageCompletionSnackbar(
  stageNum: StraikStageNumber,
  outcome: StraikStageOutcome
): string {
  if (stageNum === 1) {
    return outcome === 'won'
      ? '¡Tablero completado en equipo! Foto favorita desbloqueada y Etapa 2 lista.'
      : 'Partida registrada como derrota conjunta. Foto favorita desbloqueada y Etapa 2 habilitada.';
  }
  if (stageNum === 2) {
    return outcome === 'won'
      ? '¡Etapa 2 completada! Foto de logro personal desbloqueada y Etapa 3 habilitada.'
      : 'Etapa 2 registrada. Foto de logro personal desbloqueada y Etapa 3 lista sin bloqueo.';
  }
  if (stageNum === 3) {
    return outcome === 'won'
      ? '¡Etapa 3 completada! Obra cultural favorita desbloqueada y Etapa 4 lista.'
      : 'Etapa 3 registrada. Obra cultural favorita desbloqueada y Etapa 4 habilitada sin bloqueo.';
  }
  if (stageNum === 4) {
    return outcome === 'won'
      ? '¡Etapa 4 completada! Propuestas de plan personalizadas desbloqueadas y Etapa 5 lista.'
      : 'Etapa 4 registrada. Propuestas de plan personalizadas desbloqueadas y Etapa 5 habilitada sin bloqueo.';
  }
  return outcome === 'won'
    ? '¡Etapa 5 completada! Experiencia cerrada y contactos externos desbloqueados.'
    : 'Etapa 5 registrada. Experiencia cerrada y contactos externos desbloqueados.';
}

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
  const [unlockedPartnerRewards, setUnlockedPartnerRewards] =
    useState<UnlockedPartnerProfileRewards | null>(null);
  const [loading, setLoading] = useState<boolean>(true);
  const [submitting, setSubmitting] = useState<boolean>(false);
  const [viewedStage, setViewedStage] = useState<StraikStageNumber>(1);
  const [partnerInRoom, setPartnerInRoom] = useState<boolean>(false);

  // Borradores privados locales indexados por etapa (1..5; solo se persisten en `straik_stage_secrets` con RLS por usuario)
  const [pieceNamesByStage, setPieceNamesByStage] = useState<
    Partial<Record<StraikStageNumber, Record<string, string>>>
  >({});
  const [associationPrivateByStage, setAssociationPrivateByStage] = useState<
    Partial<Record<StraikStageNumber, AssociationPrivatePlayerState>>
  >({});
  const [impostorPrivateByStage, setImpostorPrivateByStage] = useState<
    Partial<Record<StraikStageNumber, ImpostorPrivatePlayerState>>
  >({});

  const autoRevealGuardRef = useRef<Set<string>>(new Set());
  const associationPrivateSyncKeyRef = useRef<string>('');
  const impostorPrivateSyncKeyRef = useRef<string>('');
  // Bloqueo síncrono para evitar disparos duplicados por doble clic rápido antes de que React re-renderice `submitting`
  const inFlightActionRef = useRef<boolean>(false);
  const ownSecretsRef = useRef(ownSecrets);
  ownSecretsRef.current = ownSecrets;
  const ownPlanProposalRef = useRef<StraikPlanProposal | null>(ownPlanProposal);
  ownPlanProposalRef.current = ownPlanProposal;
  const onShowSnackbarRef = useRef(onShowSnackbar);
  onShowSnackbarRef.current = onShowSnackbar;
  const notifySnackbar = useCallback(
    (message: string, type?: 'info' | 'error') => {
      onShowSnackbarRef.current(message, type);
    },
    []
  );

  const matchId = match.id;
  const partnerId = match.partner.id;

  const hydrateDraftsFromSecrets = useCallback(
    (secrets: Partial<Record<StraikStageNumber, StraikPrivateSecretRecord>>) => {
      const nextPieceNames: Partial<
        Record<StraikStageNumber, Record<string, string>>
      > = {};
      const nextAssociation: Partial<
        Record<StraikStageNumber, AssociationPrivatePlayerState>
      > = {};
      const nextImpostor: Partial<
        Record<StraikStageNumber, ImpostorPrivatePlayerState>
      > = {};

      STRAIK_STAGE_NUMBERS.forEach((stageNum) => {
        const payload = secrets[stageNum]?.secret_payload;
        if (!payload) return;

        if (payload.kind === 'stage1') {
          nextPieceNames[1] = payload.pieceNames || {};
        } else if (payload.kind === 'stage2' && payload.playerState) {
          nextAssociation[2] = payload.playerState;
        } else if (payload.kind === 'stage3' && payload.playerState) {
          nextImpostor[3] = payload.playerState;
        } else if (payload.kind === 'stage4' || payload.kind === 'stage5') {
          if (payload.pieceNames) {
            nextPieceNames[stageNum] = payload.pieceNames;
          }
          if (payload.playerState) {
            if ('currentHand' in payload.playerState) {
              nextAssociation[stageNum] = payload.playerState;
            } else if ('turns' in payload.playerState) {
              nextImpostor[stageNum] = payload.playerState;
            }
          }
        }
      });

      setPieceNamesByStage(nextPieceNames);
      setAssociationPrivateByStage(nextAssociation);
      setImpostorPrivateByStage(nextImpostor);
    },
    []
  );

  const buildStageSecretPayload = useCallback(
    (
      stageNum: StraikStageNumber,
      fields:
        | { pieceNames: Record<string, string> }
        | {
            playerState:
              | AssociationPrivatePlayerState
              | ImpostorPrivatePlayerState;
          }
    ): StraikPrivateSecretPayload => {
      if (stageNum === 1 && 'pieceNames' in fields) {
        return { kind: 'stage1', pieceNames: fields.pieceNames };
      }
      if (stageNum === 2 && 'playerState' in fields) {
        return {
          kind: 'stage2',
          playerState: fields.playerState as AssociationPrivatePlayerState,
        };
      }
      if (stageNum === 3 && 'playerState' in fields) {
        return {
          kind: 'stage3',
          playerState: fields.playerState as ImpostorPrivatePlayerState,
        };
      }

      const existingOwn = ownSecretsRef.current[stageNum]?.secret_payload;
      const preservedVote =
        existingOwn &&
        (existingOwn.kind === 'stage4' || existingOwn.kind === 'stage5')
          ? {
              ...(existingOwn.phase ? { phase: existingOwn.phase } : {}),
              ...(existingOwn.selectedPair
                ? { selectedPair: existingOwn.selectedPair }
                : {}),
              ...(existingOwn.tiebreakPick
                ? { tiebreakPick: existingOwn.tiebreakPick }
                : {}),
            }
          : {};

      if (stageNum === 4) {
        return {
          kind: 'stage4',
          ...preservedVote,
          ...fields,
        };
      }

      return {
        kind: 'stage5',
        ...preservedVote,
        ...fields,
      };
    },
    []
  );

  const refreshRewardsAfterStageClose = useCallback(
    async (stageNum: StraikStageNumber) => {
      if (stageNum === 4) {
        try {
          const plans = await fetchRevealedStraikPlans(
            matchId,
            ownPlanProposalRef.current
          );
          setRevealedPlans(plans);
        } catch {
          // Se reintentará mediante el efecto reactivo de planes revelados
        }
        return;
      }

      try {
        const rewards = await fetchStraikUnlockedPartnerRewards(matchId);
        setUnlockedPartnerRewards(rewards);
      } catch {
        // Se reintentará mediante el efecto reactivo de recompensas
      }
    },
    [matchId]
  );

  // Carga inicial y ciclo de vida autónomo del canal Realtime filtrado por `match_id`
  useEffect(() => {
    let isActive = true;
    autoRevealGuardRef.current.clear();
    associationPrivateSyncKeyRef.current = '';
    impostorPrivateSyncKeyRef.current = '';
    setLoading(true);
    setPartnerInRoom(false);
    setEditingPlanInline(false);
    setRevealedPlans({});
    setUnlockedPartnerRewards(null);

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
              notifySnackbar(
                getErrorMessage(
                  planErr,
                  'No se pudieron cargar los planes desbloqueados.'
                ),
                'error'
              );
            }
          }
        }

        const hasAnyUnlockedProfileReward =
          Boolean(result.experience.stage_results['1']?.revealed) ||
          Boolean(result.experience.stage_results['2']?.revealed) ||
          Boolean(result.experience.stage_results['3']?.revealed) ||
          Boolean(result.experience.stage_results['5']?.revealed) ||
          result.experience.status === 'completed';

        if (hasAnyUnlockedProfileReward) {
          try {
            const rewards = await fetchStraikUnlockedPartnerRewards(matchId);
            if (isActive) {
              setUnlockedPartnerRewards(rewards);
            }
          } catch {
            // El efecto reactivo reintentará al sincronizar cambios de etapa
          }
        }
      } catch (err) {
        if (isActive) {
          notifySnackbar(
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
    notifySnackbar,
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

  // Resolver en servidor la votación de las Etapas 4 o 5 (pasa a `tiebreak_one` o `playing_winner` sin cerrar la etapa aún)
  const resolveSharedChoiceOnServer = useCallback(
    async (
      exp: StraikExperienceRow,
      stageNum: 4 | 5
    ): Promise<StraikExperienceRow> => {
      const stageKey = `${stageNum}` as '4' | '5';
      if (exp.stage_results[stageKey]?.revealed) return exp;

      const prevPhase = getSharedChoiceStateFor(exp, stageNum).phase;
      if (prevPhase === 'playing_winner') return exp;

      try {
        const saved = await resolveSharedChoiceStage(matchId, stageNum);
        setExperience(saved);

        const nextStageResult = saved.stage_results[stageKey];
        const nextPhase = nextStageResult?.shared_choice_state?.phase;

        if (nextStageResult?.revealed) {
          autoRevealGuardRef.current.add(`${matchId}:${stageNum}:p1`);
          autoRevealGuardRef.current.add(`${matchId}:${stageNum}:p2`);
          await refreshRewardsAfterStageClose(stageNum);
          notifySnackbar(
            stageNum === 4
              ? '¡Etapa 4 resuelta! Propuestas de plan personalizadas desbloqueadas.'
              : '¡Etapa 5 completada! Experiencia cerrada y contactos externos desbloqueados.'
          );
        } else if (nextPhase === 'playing_winner') {
          autoRevealGuardRef.current.add(`${matchId}:${stageNum}:p1`);
          autoRevealGuardRef.current.add(`${matchId}:${stageNum}:p2`);
          const winningGameTitle =
            getSharedChoiceGameById(
              nextStageResult?.shared_choice_state?.winningGameId
            )?.title || 'Juego elegido';
          notifySnackbar(
            `¡Juego elegido: «${winningGameTitle}»! Completad la partida para desbloquear la recompensa de la Etapa ${stageNum}.`
          );
        } else if (
          prevPhase !== 'tiebreak_one' &&
          nextPhase === 'tiebreak_one'
        ) {
          autoRevealGuardRef.current.add(`${matchId}:${stageNum}:p1`);
          notifySnackbar(
            '¡Elegisteis exactamente el mismo par! Escoged 1 de esos 2 juegos para desempatar.'
          );
        }

        return saved;
      } catch (err) {
        notifySnackbar(
          getErrorMessage(
            err,
            'No se pudo resolver la votación compartida en servidor.'
          ),
          'error'
        );
        return exp;
      }
    },
    [
      getSharedChoiceStateFor,
      matchId,
      notifySnackbar,
      refreshRewardsAfterStageClose,
    ]
  );

  // Sincronizar planes revelados cuando la Etapa 4 pasa a estar resuelta (localmente o por Realtime)
  const isStage4Revealed = Boolean(experience?.stage_results['4']?.revealed);
  useEffect(() => {
    if (!isStage4Revealed) return;
    let isActive = true;
    void fetchRevealedStraikPlans(matchId, ownPlanProposalRef.current)
      .then((plans) => {
        if (isActive) {
          setRevealedPlans(plans);
        }
      })
      .catch((err) => {
        if (isActive) {
          notifySnackbar(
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
  }, [isStage4Revealed, matchId, notifySnackbar]);

  // Sincronizar recompensas progresivas del perfil del compañero (Etapas 1, 2, 3 y 5) exclusivamente vía RPC segura
  const unlockedProfileRewardSignature = useMemo(() => {
    if (!experience) return '';
    const s1 = Boolean(experience.stage_results['1']?.revealed);
    const s2 = Boolean(experience.stage_results['2']?.revealed);
    const s3 = Boolean(experience.stage_results['3']?.revealed);
    const s5 =
      experience.status === 'completed' ||
      Boolean(experience.stage_results['5']?.revealed);
    if (!s1 && !s2 && !s3 && !s5) return '';
    return `${s1 ? 1 : 0}-${s2 ? 1 : 0}-${s3 ? 1 : 0}-${s5 ? 1 : 0}`;
  }, [experience]);

  useEffect(() => {
    if (!unlockedProfileRewardSignature) return;
    let isActive = true;
    void fetchStraikUnlockedPartnerRewards(matchId)
      .then((rewards) => {
        if (isActive) {
          setUnlockedPartnerRewards(rewards);
        }
      })
      .catch((err) => {
        if (isActive) {
          notifySnackbar(
            getErrorMessage(
              err,
              'No se pudieron cargar los desbloqueos del perfil del compañero.'
            ),
            'error'
          );
        }
      });
    return () => {
      isActive = false;
    };
  }, [unlockedProfileRewardSignature, matchId, notifySnackbar]);

  // Guardar la propuesta personalizada de plan estrictamente para `(match_id, currentUserId)`
  const handleSaveStraikPlan = async (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const cleaned = planDraftText.trim();
    if (!experience || savingPlan) return;
    if (experience.stage_results['4']?.revealed) {
      setEditingPlanInline(false);
      onShowSnackbar(
        'La Etapa 4 ya ha sido revelada; tu propuesta de plan quedó bloqueada.',
        'error'
      );
      return;
    }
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

      const persisted = await markStraikPlanReady(matchId);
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

  // Auto-resolución en tiempo real de las votaciones de las Etapas 4 y 5 en servidor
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
        void resolveSharedChoiceOnServer(experience, stageNum);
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
        void resolveSharedChoiceOnServer(experience, stageNum);
      }
    }
  }, [
    experience,
    match.user1_id,
    match.user2_id,
    matchId,
    resolveSharedChoiceOnServer,
  ]);

  // ============================================================================
  // MINIJUEGO 1: PIEZAS Y PALABRAS (ETAPA 1 Y PARTIDA GANADORA DE ETAPAS 4/5)
  // ============================================================================
  const handleWordTetrisSavePrivateNames = async (
    stageNum: StraikStageNumber,
    pieceNames: Record<string, string>,
    nextGameState: WordTetrisGameState
  ) => {
    if (!experience || submitting) return;
    setSubmitting(true);
    try {
      const secretPayload = buildStageSecretPayload(stageNum, { pieceNames });

      // `save_straik_stage_secret(..., true)` sincroniza atómicamente `submitted_by`, `namedBy` y `phase = 'playing'`
      const record = await savePrivateStageSecret(
        matchId,
        stageNum,
        currentUserId,
        secretPayload,
        true
      );

      setOwnSecrets((prev) => ({ ...prev, [stageNum]: record }));
      setPieceNamesByStage((prev) => ({ ...prev, [stageNum]: pieceNames }));

      // Sincronizar el estado local con la fila actualizada en servidor sin sobrescribir con datos del closure anterior
      const { experience: freshExperience, ownSecrets: freshSecrets } =
        await loadOrCreateStraikExperience(matchId, currentUserId);
      setExperience(freshExperience);
      setOwnSecrets((prev) => ({
        ...prev,
        ...freshSecrets,
        [stageNum]: record,
      }));

      const stageKey = `${stageNum}` as `${StraikStageNumber}`;
      const serverStage = freshExperience.stage_results[stageKey];
      const serverNamedBy: Record<string, boolean> = {
        ...(serverStage?.submitted_by ?? {}),
        ...(serverStage?.game_state?.namedBy ?? {}),
      };
      const bothNamed =
        Boolean(serverNamedBy[match.user1_id]) &&
        Boolean(serverNamedBy[match.user2_id]);
      const resolvedPhase =
        serverStage?.game_state?.phase ??
        (bothNamed ? 'playing' : nextGameState.phase);

      onShowSnackbar(
        resolvedPhase === 'playing'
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

  const handleWordTetrisUpdateGameState = async (
    stageNum: StraikStageNumber,
    nextGameState: WordTetrisGameState
  ) => {
    if (!experience || submitting) return;
    setSubmitting(true);
    try {
      const stageKey = `${stageNum}` as `${StraikStageNumber}`;
      const persisted = await patchStraikStageResult(matchId, stageNum, {
        ...experience.stage_results[stageKey],
        game_state: nextGameState,
      });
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

  const handleWordTetrisFinishGame = async (
    stageNum: StraikStageNumber,
    {
      outcome,
      summary,
      score,
      finalGameState,
    }: {
      outcome: 'won' | 'lost';
      summary: string;
      score: number;
      finalGameState: WordTetrisGameState;
    }
  ) => {
    if (!experience || submitting || inFlightActionRef.current) return;
    inFlightActionRef.current = true;
    setSubmitting(true);
    try {
      const persisted = await completeStraikStage(matchId, stageNum, {
        outcome,
        score,
        summary,
        finalState: finalGameState,
      });
      setExperience(persisted);
      await refreshRewardsAfterStageClose(stageNum);
      onShowSnackbar(getStageCompletionSnackbar(stageNum, outcome));
    } catch (err) {
      onShowSnackbar(
        getErrorMessage(err, `No se pudo finalizar la Etapa ${stageNum}.`),
        'error'
      );
    } finally {
      inFlightActionRef.current = false;
      setSubmitting(false);
    }
  };

  // Alias compatibles con la interfaz previa de Etapa 1
  const handleStage1SavePrivateNames = (
    pieceNames: Record<string, string>,
    nextGameState: WordTetrisGameState
  ) => handleWordTetrisSavePrivateNames(1, pieceNames, nextGameState);

  const handleStage1UpdateGameState = (nextGameState: WordTetrisGameState) =>
    handleWordTetrisUpdateGameState(1, nextGameState);

  const handleStage1FinishGame = (params: {
    outcome: 'won' | 'lost';
    summary: string;
    score: number;
    finalGameState: WordTetrisGameState;
  }) => handleWordTetrisFinishGame(1, params);

  // ============================================================================
  // MINIJUEGO 2: ASOCIACIÓN DE IMÁGENES Y PALABRAS (ETAPA 2 Y ETAPAS 4/5)
  // ============================================================================
  const persistAssociationPrivatePlayerState = useCallback(
    async (
      stageNum: StraikStageNumber,
      nextPrivate: AssociationPrivatePlayerState,
      isLocked: boolean
    ): Promise<StraikPrivateSecretRecord> => {
      const payload = buildStageSecretPayload(stageNum, {
        playerState: nextPrivate,
      });
      const record = await savePrivateStageSecret(
        matchId,
        stageNum,
        currentUserId,
        payload,
        isLocked
      );
      setOwnSecrets((prev) => ({ ...prev, [stageNum]: record }));
      setAssociationPrivateByStage((prev) => ({
        ...prev,
        [stageNum]: nextPrivate,
      }));
      return record;
    },
    [buildStageSecretPayload, currentUserId, matchId]
  );

  const persistAssociationSharedState = async (
    stageNum: StraikStageNumber,
    nextAssociationState: ImageWordAssociationGameState
  ): Promise<StraikExperienceRow | null> => {
    if (!experience) return null;
    const stageKey = `${stageNum}` as `${StraikStageNumber}`;
    const persisted = await patchStraikStageResult(matchId, stageNum, {
      ...experience.stage_results[stageKey],
      association_state: nextAssociationState,
    });
    setExperience(persisted);
    return persisted;
  };

  const resolveAssociationRoundServerSide = useCallback(
    async (stageNum: StraikStageNumber): Promise<StraikExperienceRow> => {
      const resolved = await resolveAssociationRoundOnServer(matchId);
      setExperience(resolved);

      const stageKey = `${stageNum}` as `${StraikStageNumber}`;
      const updatedStage = resolved.stage_results[stageKey];
      if (updatedStage?.revealed) {
        await refreshRewardsAfterStageClose(stageNum);
        notifySnackbar(
          getStageCompletionSnackbar(stageNum, updatedStage.outcome)
        );
      }

      return resolved;
    },
    [matchId, notifySnackbar, refreshRewardsAfterStageClose]
  );

  // Fallback idempotente: resuelve en servidor cualquier estado residual `'confirm_reveal'` en Asociación (Etapas 2, 4 o 5)
  useEffect(() => {
    if (!experience) return;
    const stageNum = experience.current_stage;
    if (getActivePlayableGameForStage(experience, stageNum) !== 'image_word_association') {
      return;
    }

    const stageKey = `${stageNum}` as `${StraikStageNumber}`;
    const stageResult = experience.stage_results[stageKey];
    if (stageResult.revealed) return;

    const assoc = stageResult.association_state;
    if (!assoc || assoc.turnStep !== 'confirm_reveal' || !assoc.guessedPhotoId) {
      return;
    }

    const guardKey = `${matchId}:stage${stageNum}:assoc:r${assoc.roundNumber}`;
    if (autoRevealGuardRef.current.has(guardKey)) return;
    autoRevealGuardRef.current.add(guardKey);

    void resolveAssociationRoundServerSide(stageNum).catch((err) => {
      autoRevealGuardRef.current.delete(guardKey);
      notifySnackbar(
        getErrorMessage(
          err,
          `No se pudo resolver en servidor la ronda pendiente de la Etapa ${stageNum}.`
        ),
        'error'
      );
    });
  }, [experience, matchId, resolveAssociationRoundServerSide, notifySnackbar]);

  const handleAssociationPublishClue = async (
    stageNum: StraikStageNumber,
    nextGameState: ImageWordAssociationGameState,
    nextPrivateState: AssociationPrivatePlayerState
  ) => {
    if (!experience || submitting) return;
    setSubmitting(true);
    try {
      await persistAssociationPrivatePlayerState(stageNum, nextPrivateState, false);
      await persistAssociationSharedState(stageNum, nextGameState);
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

  const handleAssociationSubmitGuess = async (
    stageNum: StraikStageNumber,
    nextGameState: ImageWordAssociationGameState
  ) => {
    if (!experience || submitting || inFlightActionRef.current) return;
    inFlightActionRef.current = true;
    setSubmitting(true);
    const guardKey = `${matchId}:stage${stageNum}:assoc:r${nextGameState.roundNumber}`;
    autoRevealGuardRef.current.add(guardKey);
    try {
      await persistAssociationSharedState(stageNum, nextGameState);
      const resolved = await resolveAssociationRoundServerSide(stageNum);

      const stageKey = `${stageNum}` as `${StraikStageNumber}`;
      const updatedStage = resolved.stage_results[stageKey];
      if (!updatedStage?.revealed) {
        const completed = updatedStage?.association_state?.completedRounds || [];
        const latest = completed[completed.length - 1];
        onShowSnackbar(
          latest?.isHit
            ? `¡Acierto en la Ronda ${latest.roundNumber}!`
            : 'Ronda resuelta. Revisa la fotografía señalada para continuar.'
        );
      }
    } catch (err) {
      autoRevealGuardRef.current.delete(guardKey);
      onShowSnackbar(
        getErrorMessage(
          err,
          'No se pudo registrar y resolver tu elección de fotografía.'
        ),
        'error'
      );
    } finally {
      inFlightActionRef.current = false;
      setSubmitting(false);
    }
  };

  const handleAssociationResolveRound = async (stageNum: StraikStageNumber) => {
    if (!experience || submitting || inFlightActionRef.current) return;
    inFlightActionRef.current = true;
    setSubmitting(true);
    try {
      await resolveAssociationRoundServerSide(stageNum);
    } catch (err) {
      onShowSnackbar(
        getErrorMessage(err, 'No se pudo resolver la ronda en servidor.'),
        'error'
      );
    } finally {
      inFlightActionRef.current = false;
      setSubmitting(false);
    }
  };

  const handleAssociationAdvanceRound = async (
    stageNum: StraikStageNumber,
    nextGameState: ImageWordAssociationGameState
  ) => {
    if (!experience || submitting) return;
    setSubmitting(true);
    try {
      await persistAssociationSharedState(stageNum, nextGameState);
    } catch (err) {
      onShowSnackbar(
        getErrorMessage(err, 'No se pudo avanzar a la siguiente ronda.'),
        'error'
      );
    } finally {
      setSubmitting(false);
    }
  };

  const handleAssociationFinishGame = async (
    stageNum: StraikStageNumber,
    {
      outcome,
      summary,
      score,
      finalGameState,
    }: {
      outcome: 'won' | 'lost';
      summary: string;
      score: number;
      finalGameState: ImageWordAssociationGameState;
    }
  ) => {
    if (!experience || submitting || inFlightActionRef.current) return;
    inFlightActionRef.current = true;
    setSubmitting(true);
    try {
      const currentPrivate = associationPrivateByStage[stageNum];
      if (currentPrivate) {
        await persistAssociationPrivatePlayerState(stageNum, currentPrivate, true);
      }

      const persisted = await completeStraikStage(matchId, stageNum, {
        outcome,
        score,
        summary,
        finalState: finalGameState,
      });
      setExperience(persisted);
      await refreshRewardsAfterStageClose(stageNum);
      onShowSnackbar(getStageCompletionSnackbar(stageNum, outcome));
    } catch (err) {
      onShowSnackbar(
        getErrorMessage(err, `No se pudo finalizar la Etapa ${stageNum}.`),
        'error'
      );
    } finally {
      inFlightActionRef.current = false;
      setSubmitting(false);
    }
  };

  // Alias compatibles con la interfaz previa de Etapa 2
  const handleStage2PublishClue = (
    nextGameState: ImageWordAssociationGameState,
    nextPrivateState: AssociationPrivatePlayerState
  ) => handleAssociationPublishClue(2, nextGameState, nextPrivateState);

  const handleStage2SubmitGuess = (
    nextGameState: ImageWordAssociationGameState
  ) => handleAssociationSubmitGuess(2, nextGameState);

  const handleStage2ResolveRound = () => handleAssociationResolveRound(2);

  const handleStage2AdvanceRound = (
    nextGameState: ImageWordAssociationGameState
  ) => handleAssociationAdvanceRound(2, nextGameState);

  const handleStage2FinishGame = (params: {
    outcome: 'won' | 'lost';
    summary: string;
    score: number;
    finalGameState: ImageWordAssociationGameState;
  }) => handleAssociationFinishGame(2, params);

  // ============================================================================
  // MINIJUEGO 3: EL IMPOSTOR (ETAPA 3 Y PARTIDA GANADORA DE ETAPAS 4/5)
  // ============================================================================
  const persistImpostorPrivatePlayerState = useCallback(
    async (
      stageNum: StraikStageNumber,
      nextPrivate: ImpostorPrivatePlayerState,
      isLocked: boolean
    ): Promise<StraikPrivateSecretRecord> => {
      const payload = buildStageSecretPayload(stageNum, {
        playerState: nextPrivate,
      });

      const record = await savePrivateStageSecret(
        matchId,
        stageNum,
        currentUserId,
        payload,
        isLocked
      );
      setOwnSecrets((prev) => ({ ...prev, [stageNum]: record }));
      setImpostorPrivateByStage((prev) => ({
        ...prev,
        [stageNum]: nextPrivate,
      }));
      return record;
    },
    [buildStageSecretPayload, currentUserId, matchId]
  );

  const persistImpostorSharedState = async (
    stageNum: StraikStageNumber,
    nextImpostorState: ImpostorGameState
  ): Promise<StraikExperienceRow | null> => {
    if (!experience) return null;
    const stageKey = `${stageNum}` as `${StraikStageNumber}`;
    const persisted = await patchStraikStageResult(matchId, stageNum, {
      ...experience.stage_results[stageKey],
      impostor_state: nextImpostorState,
    });
    setExperience(persisted);
    return persisted;
  };

  const resolveImpostorTurnServerSide = useCallback(
    async (stageNum: StraikStageNumber): Promise<StraikExperienceRow> => {
      const resolved = await resolveImpostorTurnOnServer(matchId);
      setExperience(resolved);

      const stageKey = `${stageNum}` as `${StraikStageNumber}`;
      const updatedStage = resolved.stage_results[stageKey];
      if (updatedStage?.revealed) {
        await refreshRewardsAfterStageClose(stageNum);
        notifySnackbar(
          getStageCompletionSnackbar(stageNum, updatedStage.outcome)
        );
      }

      return resolved;
    },
    [matchId, notifySnackbar, refreshRewardsAfterStageClose]
  );

  // Fallback idempotente: resuelve en servidor cualquier estado residual `'confirm_reveal'` en El impostor (Etapas 3, 4 o 5)
  useEffect(() => {
    if (!experience) return;
    const stageNum = experience.current_stage;
    if (getActivePlayableGameForStage(experience, stageNum) !== 'the_impostor') {
      return;
    }

    const stageKey = `${stageNum}` as `${StraikStageNumber}`;
    const stageResult = experience.stage_results[stageKey];
    if (stageResult.revealed) return;

    const imp = stageResult.impostor_state;
    if (!imp || imp.turnStep !== 'confirm_reveal' || !imp.guessedCharacterId) {
      return;
    }

    const guardKey = `${matchId}:stage${stageNum}:imp:t${imp.turnNumber}`;
    if (autoRevealGuardRef.current.has(guardKey)) return;
    autoRevealGuardRef.current.add(guardKey);

    void resolveImpostorTurnServerSide(stageNum).catch((err) => {
      autoRevealGuardRef.current.delete(guardKey);
      notifySnackbar(
        getErrorMessage(
          err,
          `No se pudo resolver en servidor el turno pendiente de la Etapa ${stageNum}.`
        ),
        'error'
      );
    });
  }, [experience, matchId, resolveImpostorTurnServerSide, notifySnackbar]);

  const handleImpostorPublishWords = async (
    stageNum: StraikStageNumber,
    nextGameState: ImpostorGameState,
    nextPrivateState: ImpostorPrivatePlayerState
  ) => {
    if (!experience || submitting) return;
    setSubmitting(true);
    try {
      await persistImpostorPrivatePlayerState(stageNum, nextPrivateState, false);
      await persistImpostorSharedState(stageNum, nextGameState);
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

  const handleImpostorSubmitAccusation = async (
    stageNum: StraikStageNumber,
    nextGameState: ImpostorGameState
  ) => {
    if (!experience || submitting || inFlightActionRef.current) return;
    inFlightActionRef.current = true;
    setSubmitting(true);
    const guardKey = `${matchId}:stage${stageNum}:imp:t${nextGameState.turnNumber}`;
    autoRevealGuardRef.current.add(guardKey);
    try {
      await persistImpostorSharedState(stageNum, nextGameState);
      const resolved = await resolveImpostorTurnServerSide(stageNum);

      const stageKey = `${stageNum}` as `${StraikStageNumber}`;
      const updatedStage = resolved.stage_results[stageKey];
      if (!updatedStage?.revealed) {
        const completed = updatedStage?.impostor_state?.completedTurns || [];
        const latest = completed[completed.length - 1];
        onShowSnackbar(
          latest?.isHit
            ? '¡Asesino desenmascarado! Listos para cambiar papeles en el Turno 2.'
            : 'El asesino logró escapar en este turno. Cambiad papeles para el Turno 2.'
        );
      }
    } catch (err) {
      autoRevealGuardRef.current.delete(guardKey);
      onShowSnackbar(
        getErrorMessage(err, 'No se pudo enviar y resolver tu acusación.'),
        'error'
      );
    } finally {
      inFlightActionRef.current = false;
      setSubmitting(false);
    }
  };

  const handleImpostorResolveTurn = async (stageNum: StraikStageNumber) => {
    if (!experience || submitting || inFlightActionRef.current) return;
    inFlightActionRef.current = true;
    setSubmitting(true);
    try {
      await resolveImpostorTurnServerSide(stageNum);
    } catch (err) {
      onShowSnackbar(
        getErrorMessage(err, 'No se pudo resolver el turno actual en servidor.'),
        'error'
      );
    } finally {
      inFlightActionRef.current = false;
      setSubmitting(false);
    }
  };

  const handleImpostorStartTurn2 = async (
    stageNum: StraikStageNumber,
    nextGameState: ImpostorGameState
  ) => {
    if (!experience || submitting) return;
    setSubmitting(true);
    try {
      await persistImpostorSharedState(stageNum, nextGameState);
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

  const handleImpostorFinishGame = async (
    stageNum: StraikStageNumber,
    {
      outcome,
      summary,
      score,
      finalGameState,
    }: {
      outcome: 'won' | 'lost';
      summary: string;
      score: number;
      finalGameState: ImpostorGameState;
    }
  ) => {
    if (!experience || submitting || inFlightActionRef.current) return;
    inFlightActionRef.current = true;
    setSubmitting(true);
    try {
      const currentPrivate = impostorPrivateByStage[stageNum];
      if (currentPrivate) {
        await persistImpostorPrivatePlayerState(stageNum, currentPrivate, true);
      }

      const persisted = await completeStraikStage(matchId, stageNum, {
        outcome,
        score,
        summary,
        finalState: finalGameState,
      });
      setExperience(persisted);
      await refreshRewardsAfterStageClose(stageNum);
      onShowSnackbar(getStageCompletionSnackbar(stageNum, outcome));
    } catch (err) {
      onShowSnackbar(
        getErrorMessage(err, `No se pudo finalizar la Etapa ${stageNum}.`),
        'error'
      );
    } finally {
      inFlightActionRef.current = false;
      setSubmitting(false);
    }
  };

  // Alias compatibles con la interfaz previa de Etapa 3
  const handleStage3PublishWords = (
    nextGameState: ImpostorGameState,
    nextPrivateState: ImpostorPrivatePlayerState
  ) => handleImpostorPublishWords(3, nextGameState, nextPrivateState);

  const handleStage3SubmitAccusation = (nextGameState: ImpostorGameState) =>
    handleImpostorSubmitAccusation(3, nextGameState);

  const handleStage3ResolveTurn = () => handleImpostorResolveTurn(3);

  const handleStage3StartTurn2 = (nextGameState: ImpostorGameState) =>
    handleImpostorStartTurn2(3, nextGameState);

  const handleStage3FinishGame = (params: {
    outcome: 'won' | 'lost';
    summary: string;
    score: number;
    finalGameState: ImpostorGameState;
  }) => handleImpostorFinishGame(3, params);

  // ============================================================================
  // CIERRE CONSENSUADO POR ABANDONO (PARTIDAS ACTIVAS EN ETAPAS 1 A 5)
  // ============================================================================
  const handleRequestStageForfeit = async (
    stageNum: StraikStageNumber,
    cancel = false
  ) => {
    if (!experience || submitting || inFlightActionRef.current) return;
    inFlightActionRef.current = true;
    setSubmitting(true);
    try {
      const persisted = await requestStraikStageForfeit(
        matchId,
        stageNum,
        cancel
      );
      setExperience(persisted);

      const stageKey = `${stageNum}` as `${StraikStageNumber}`;
      const updatedStage = persisted.stage_results[stageKey];

      if (updatedStage?.revealed) {
        await refreshRewardsAfterStageClose(stageNum);

        if (stageNum === 4) {
          onShowSnackbar(
            'Etapa 4 cerrada por acuerdo mutuo de abandono. Propuestas de plan desbloqueadas y paso listo a la Etapa 5.'
          );
        } else if (stageNum === 5) {
          onShowSnackbar(
            'Etapa 5 cerrada por acuerdo mutuo de abandono. Experiencia completada y contactos externos desbloqueados.'
          );
        } else {
          onShowSnackbar(
            `Etapa ${stageNum} cerrada por acuerdo mutuo de abandono. Recompensa desbloqueada y paso listo a la Etapa ${stageNum + 1}.`
          );
        }
      } else if (cancel) {
        onShowSnackbar('Solicitud de cierre por abandono retirada.');
      } else {
        onShowSnackbar(
          `Has propuesto cerrar la Etapa ${stageNum} por abandono. Esperando confirmación de ${match.partner.full_name}.`
        );
      }
    } catch (err) {
      onShowSnackbar(
        getErrorMessage(
          err,
          `No se pudo gestionar la solicitud de abandono en la Etapa ${stageNum}.`
        ),
        'error'
      );
    } finally {
      inFlightActionRef.current = false;
      setSubmitting(false);
    }
  };

  // ============================================================================
  // ETAPAS 4 Y 5: ELECCIÓN COMPARTIDA (2 DE 3 JUEGOS + DESEMPATE EN SERVIDOR)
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

      // `save_straik_stage_secret(..., true)` actualiza atómicamente `submitted_by` y `phase1SubmittedBy` en servidor
      const record = await savePrivateStageSecret(
        matchId,
        stageNum,
        currentUserId,
        payload,
        true
      );
      setOwnSecrets((prev) => ({ ...prev, [stageNum]: record }));

      const stageKey = `${stageNum}` as '4' | '5';
      const saved = await resolveSharedChoiceOnServer(experience, stageNum);
      const updatedStage = saved.stage_results[stageKey];
      const updatedPhase = updatedStage?.shared_choice_state?.phase;

      if (
        !updatedStage?.revealed &&
        updatedPhase !== 'tiebreak_one' &&
        updatedPhase !== 'playing_winner'
      ) {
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
      const existingOwn = ownSecretsRef.current[stageNum]?.secret_payload;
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

      // `save_straik_stage_secret(..., true)` actualiza atómicamente `phase2SubmittedBy` en servidor
      const record = await savePrivateStageSecret(
        matchId,
        stageNum,
        currentUserId,
        payload,
        true
      );
      setOwnSecrets((prev) => ({ ...prev, [stageNum]: record }));

      const stageKey = `${stageNum}` as '4' | '5';
      const saved = await resolveSharedChoiceOnServer(experience, stageNum);
      const updatedStage = saved.stage_results[stageKey];
      const updatedPhase = updatedStage?.shared_choice_state?.phase;

      if (!updatedStage?.revealed && updatedPhase !== 'playing_winner') {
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

  // Avanzar a la siguiente etapa (permitido tras victoria, derrota real o abandono consensuado)
  const handleAdvanceToNextStage = async (fromStage: StraikStageNumber) => {
    if (!experience || submitting || inFlightActionRef.current) return;
    inFlightActionRef.current = true;
    setSubmitting(true);
    try {
      const isFinalStage = fromStage === 5;
      const persisted = await advanceStraikStage(matchId, fromStage);
      setExperience(persisted);
      setViewedStage(persisted.current_stage);

      if (isFinalStage || persisted.status === 'completed') {
        onShowSnackbar('¡Recorrido de 5 etapas completado!');
      } else {
        onShowSnackbar(`Etapa ${persisted.current_stage} desbloqueada.`);
      }
    } catch (err) {
      onShowSnackbar(
        getErrorMessage(err, 'No se pudo avanzar a la siguiente etapa.'),
        'error'
      );
    } finally {
      inFlightActionRef.current = false;
      setSubmitting(false);
    }
  };

  // ============================================================================
  // ESTADOS DERIVADOS DETERMINISTAS POR ETAPA (SEMILLA DERIVADA EN ETAPAS 4 Y 5)
  // ============================================================================
  const activeStageKey = `${viewedStage}` as `${StraikStageNumber}`;
  const activeStageResult: StraikStageResult | null = experience
    ? experience.stage_results[activeStageKey]
    : null;

  const activePlayableGame = useMemo(
    () => getActivePlayableGameForStage(experience, viewedStage),
    [experience, viewedStage]
  );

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

  const buildWordTetrisStateForStage = useCallback(
    (
      exp: StraikExperienceRow,
      stageNum: StraikStageNumber
    ): WordTetrisGameState => {
      const stageKey = `${stageNum}` as `${StraikStageNumber}`;
      const stageResult = exp.stage_results[stageKey];
      const existing = stageResult?.game_state;
      const mergedNamedBy: Record<string, boolean> = {
        ...(stageResult?.submitted_by ?? {}),
        ...(existing?.namedBy ?? {}),
      };
      const bothNamed =
        Boolean(mergedNamedBy[match.user1_id]) &&
        Boolean(mergedNamedBy[match.user2_id]);

      if (
        existing &&
        Array.isArray(existing.pieceIds) &&
        existing.pieceIds.length === 3 &&
        existing.board &&
        Array.isArray(existing.board.targetCells)
      ) {
        return {
          ...existing,
          namedBy: mergedNamedBy,
          phase:
            existing.phase === 'finished' || existing.phase === 'playing'
              ? existing.phase
              : bothNamed
                ? 'playing'
                : existing.phase,
        };
      }

      const stageSeed = deriveStageGameSeed(exp.seed, stageNum);
      const base = createInitialWordTetrisGameState(
        stageSeed,
        match.user1_id,
        match.user2_id
      );
      return {
        ...base,
        namedBy: mergedNamedBy,
        phase:
          existing?.phase === 'finished' || existing?.phase === 'playing'
            ? existing.phase
            : bothNamed
              ? 'playing'
              : base.phase,
      };
    },
    [match.user1_id, match.user2_id]
  );

  const buildAssociationStateForStage = useCallback(
    (
      exp: StraikExperienceRow,
      stageNum: StraikStageNumber
    ): ImageWordAssociationGameState => {
      const stageKey = `${stageNum}` as `${StraikStageNumber}`;
      const existing = exp.stage_results[stageKey]?.association_state;
      if (
        existing &&
        Array.isArray(existing.visiblePhotoIds) &&
        existing.visiblePhotoIds.length === 6 &&
        typeof existing.roundNumber === 'number'
      ) {
        return existing;
      }
      const stageSeed = deriveStageGameSeed(exp.seed, stageNum);
      return createInitialAssociationGameState(
        stageSeed,
        match.user1_id,
        match.user2_id
      );
    },
    [match.user1_id, match.user2_id]
  );

  const buildImpostorStateForStage = useCallback(
    (
      exp: StraikExperienceRow,
      stageNum: StraikStageNumber
    ): ImpostorGameState => {
      const stageKey = `${stageNum}` as `${StraikStageNumber}`;
      const existing = exp.stage_results[stageKey]?.impostor_state;
      if (
        existing &&
        Array.isArray(existing.visibleCharacterIds) &&
        existing.visibleCharacterIds.length === 10 &&
        (existing.turnNumber === 1 || existing.turnNumber === 2)
      ) {
        return existing;
      }
      const stageSeed = deriveStageGameSeed(exp.seed, stageNum);
      return createInitialImpostorGameState(
        stageSeed,
        match.user1_id,
        match.user2_id
      );
    },
    [match.user1_id, match.user2_id]
  );

  const playerSlot: 0 | 1 = match.user1_id === currentUserId ? 0 : 1;

  // Estados específicos de Etapas 1-3 (mantenidos para compatibilidad directa)
  const stage1PieceNames = useMemo(
    () => pieceNamesByStage[1] ?? {},
    [pieceNamesByStage]
  );

  const stage1GameState = useMemo<WordTetrisGameState | null>(() => {
    if (!experience) return null;
    return buildWordTetrisStateForStage(experience, 1);
  }, [buildWordTetrisStateForStage, experience]);

  const stage2GameState = useMemo<ImageWordAssociationGameState | null>(() => {
    if (!experience) return null;
    return buildAssociationStateForStage(experience, 2);
  }, [buildAssociationStateForStage, experience]);

  const ensuredStage2Private = useMemo(() => {
    if (!stage2GameState) return null;
    return ensurePrivatePlayerState(
      stage2GameState,
      playerSlot,
      currentUserId,
      associationPrivateByStage[2] ?? null
    );
  }, [associationPrivateByStage, currentUserId, playerSlot, stage2GameState]);

  const stage3GameState = useMemo<ImpostorGameState | null>(() => {
    if (!experience) return null;
    return buildImpostorStateForStage(experience, 3);
  }, [buildImpostorStateForStage, experience]);

  const ensuredStage3Private = useMemo(() => {
    if (!stage3GameState) return null;
    return ensureImpostorPrivatePlayerState(
      stage3GameState,
      playerSlot,
      currentUserId,
      impostorPrivateByStage[3] ?? null
    );
  }, [currentUserId, impostorPrivateByStage, playerSlot, stage3GameState]);

  // Estados generalizados para la etapa actualmente visible (`viewedStage`: 1..5)
  const activeWordTetrisPieceNames = useMemo(
    () => pieceNamesByStage[viewedStage] ?? {},
    [pieceNamesByStage, viewedStage]
  );

  const activeWordTetrisState = useMemo<WordTetrisGameState | null>(() => {
    if (!experience || activePlayableGame !== 'private_word_tetris') return null;
    return viewedStage === 1
      ? stage1GameState
      : buildWordTetrisStateForStage(experience, viewedStage);
  }, [
    activePlayableGame,
    buildWordTetrisStateForStage,
    experience,
    stage1GameState,
    viewedStage,
  ]);

  const activeAssociationState =
    useMemo<ImageWordAssociationGameState | null>(() => {
      if (!experience || activePlayableGame !== 'image_word_association') {
        return null;
      }
      return viewedStage === 2
        ? stage2GameState
        : buildAssociationStateForStage(experience, viewedStage);
    }, [
      activePlayableGame,
      buildAssociationStateForStage,
      experience,
      stage2GameState,
      viewedStage,
    ]);

  const activeEnsuredAssociationPrivate = useMemo(() => {
    if (!activeAssociationState) return null;
    if (viewedStage === 2) return ensuredStage2Private;
    return ensurePrivatePlayerState(
      activeAssociationState,
      playerSlot,
      currentUserId,
      associationPrivateByStage[viewedStage] ?? null
    );
  }, [
    activeAssociationState,
    associationPrivateByStage,
    currentUserId,
    ensuredStage2Private,
    playerSlot,
    viewedStage,
  ]);

  // Sincronización automática del estado privado de Asociación (Etapa 2 o partida ganadora de Etapas 4/5)
  useEffect(() => {
    if (
      !experience ||
      activePlayableGame !== 'image_word_association' ||
      !activeAssociationState ||
      !activeEnsuredAssociationPrivate ||
      experience.stage_results[activeStageKey]?.revealed
    ) {
      return;
    }
    if (!activeEnsuredAssociationPrivate.changed) return;

    const syncKey = `${matchId}:stage${viewedStage}:${activeAssociationState.roundNumber}:${activeAssociationState.turnStep}:${activeEnsuredAssociationPrivate.state.currentHand.join(',')}:${activeEnsuredAssociationPrivate.state.assignedTargetsByRound[String(activeAssociationState.roundNumber)]?.targetPhotoId || ''}`;
    if (associationPrivateSyncKeyRef.current === syncKey) return;
    associationPrivateSyncKeyRef.current = syncKey;

    setAssociationPrivateByStage((prev) => ({
      ...prev,
      [viewedStage]: activeEnsuredAssociationPrivate.state,
    }));
    void persistAssociationPrivatePlayerState(
      viewedStage,
      activeEnsuredAssociationPrivate.state,
      false
    ).catch((err) => {
      notifySnackbar(
        getErrorMessage(
          err,
          `No se pudo sincronizar tu mano secreta de Etapa ${viewedStage}.`
        ),
        'error'
      );
    });
  }, [
    activeAssociationState,
    activeEnsuredAssociationPrivate,
    activePlayableGame,
    activeStageKey,
    experience,
    matchId,
    notifySnackbar,
    persistAssociationPrivatePlayerState,
    viewedStage,
  ]);

  const activeImpostorState = useMemo<ImpostorGameState | null>(() => {
    if (!experience || activePlayableGame !== 'the_impostor') return null;
    return viewedStage === 3
      ? stage3GameState
      : buildImpostorStateForStage(experience, viewedStage);
  }, [
    activePlayableGame,
    buildImpostorStateForStage,
    experience,
    stage3GameState,
    viewedStage,
  ]);

  const activeEnsuredImpostorPrivate = useMemo(() => {
    if (!activeImpostorState) return null;
    if (viewedStage === 3) return ensuredStage3Private;
    return ensureImpostorPrivatePlayerState(
      activeImpostorState,
      playerSlot,
      currentUserId,
      impostorPrivateByStage[viewedStage] ?? null
    );
  }, [
    activeImpostorState,
    currentUserId,
    ensuredStage3Private,
    impostorPrivateByStage,
    playerSlot,
    viewedStage,
  ]);

  // Sincronización automática del estado privado de El impostor (Etapa 3 o partida ganadora de Etapas 4/5)
  useEffect(() => {
    if (
      !experience ||
      activePlayableGame !== 'the_impostor' ||
      !activeImpostorState ||
      !activeEnsuredImpostorPrivate ||
      experience.stage_results[activeStageKey]?.revealed
    ) {
      return;
    }
    if (!activeEnsuredImpostorPrivate.changed) return;

    const tAssign =
      activeEnsuredImpostorPrivate.state.turns[
        String(activeImpostorState.turnNumber)
      ] ||
      activeEnsuredImpostorPrivate.state.turns['1'] ||
      activeEnsuredImpostorPrivate.state.turns['2'];
    const syncKey = `${matchId}:stage${viewedStage}:${activeImpostorState.turnNumber}:${activeImpostorState.turnStep}:${tAssign?.secretCharacterId || ''}:${tAssign?.words7?.join(',') || ''}`;
    if (impostorPrivateSyncKeyRef.current === syncKey) return;
    impostorPrivateSyncKeyRef.current = syncKey;

    setImpostorPrivateByStage((prev) => ({
      ...prev,
      [viewedStage]: activeEnsuredImpostorPrivate.state,
    }));
    void persistImpostorPrivatePlayerState(
      viewedStage,
      activeEnsuredImpostorPrivate.state,
      false
    ).catch((err) => {
      notifySnackbar(
        getErrorMessage(
          err,
          `No se pudo sincronizar tu asignación secreta de Etapa ${viewedStage}.`
        ),
        'error'
      );
    });
  }, [
    activeEnsuredImpostorPrivate,
    activeImpostorState,
    activePlayableGame,
    activeStageKey,
    experience,
    matchId,
    notifySnackbar,
    persistImpostorPrivatePlayerState,
    viewedStage,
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

  const abandonedCount = useMemo(() => {
    if (!experience) return 0;
    return STRAIK_STAGE_NUMBERS.filter(
      (num) =>
        experience.stage_results[`${num}` as `${StraikStageNumber}`]
          ?.outcome === 'abandoned'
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
    activePlayableGame,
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
    handleAssociationFinishGame,
    handleImpostorPublishWords,
    handleImpostorSubmitAccusation,
    handleImpostorResolveTurn,
    handleImpostorStartTurn2,
    handleImpostorFinishGame,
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
    handleRequestStageForfeit,
    handleSharedChoicePhase1Submit,
    handleSharedChoicePhase2Submit,
    handleAdvanceToNextStage,
  };
}
