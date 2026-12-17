import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { supabase } from '../lib/supabase';
import {
  STRAIK_STAGE_NUMBERS,
  advanceStraikStage,
  completeStraikStage,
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
} from '../lib/sharedChoiceEngine';
import { getProgressiveUnlockStatuses } from '../components/StraikUnlockablesVault';
import { MatchRecord, UnlockedPartnerProfileRewards } from '../types/models';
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
  // Bloqueo síncrono para evitar disparos duplicados por doble clic rápido antes de que React re-renderice `submitting`
  const inFlightActionRef = useRef<boolean>(false);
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

  // Resolver en servidor las Etapas 4 o 5 cuando ambos participantes hayan bloqueado su decisión
  const resolveSharedChoiceOnServer = useCallback(
    async (
      exp: StraikExperienceRow,
      stageNum: 4 | 5
    ): Promise<StraikExperienceRow> => {
      const stageKey = `${stageNum}` as '4' | '5';
      if (exp.stage_results[stageKey]?.revealed) return exp;

      const prevPhase = getSharedChoiceStateFor(exp, stageNum).phase;

      try {
        const saved = await resolveSharedChoiceStage(matchId, stageNum);
        setExperience(saved);

        const nextStageResult = saved.stage_results[stageKey];
        const nextPhase = nextStageResult?.shared_choice_state?.phase;

        if (nextStageResult?.revealed) {
          autoRevealGuardRef.current.add(`${matchId}:${stageNum}:p1`);
          autoRevealGuardRef.current.add(`${matchId}:${stageNum}:p2`);
          if (stageNum === 4) {
            const plans = await fetchRevealedStraikPlans(
              matchId,
              ownPlanProposalRef.current
            );
            setRevealedPlans(plans);
            notifySnackbar(
              '¡Etapa 4 resuelta! Propuestas de plan personalizadas desbloqueadas.'
            );
          } else {
            try {
              const rewards = await fetchStraikUnlockedPartnerRewards(matchId);
              setUnlockedPartnerRewards(rewards);
            } catch {
              // Se reintentará mediante el efecto reactivo de recompensas
            }
            notifySnackbar(
              '¡Etapa 5 completada! Experiencia cerrada y contactos externos desbloqueados.'
            );
          }
        } else if (prevPhase !== 'tiebreak_one' && nextPhase === 'tiebreak_one') {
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
    [getSharedChoiceStateFor, matchId, notifySnackbar]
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

  // Auto-resolución en tiempo real de las Etapas 4 y 5 en servidor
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
      };

      // `save_straik_stage_secret(..., true)` sincroniza atómicamente `submitted_by`, `namedBy` y `phase = 'playing'`
      const record = await savePrivateStageSecret(
        matchId,
        1,
        currentUserId,
        secretPayload,
        true
      );

      setOwnSecrets((prev) => ({ ...prev, 1: record }));
      setStage1PieceNames(pieceNames);

      // Sincronizar el estado local con la fila actualizada en servidor sin sobrescribir con datos del closure anterior
      const { experience: freshExperience, ownSecrets: freshSecrets } =
        await loadOrCreateStraikExperience(matchId, currentUserId);
      setExperience(freshExperience);
      setOwnSecrets((prev) => ({ ...prev, ...freshSecrets, 1: record }));

      const serverStage1 = freshExperience.stage_results['1'];
      const serverNamedBy: Record<string, boolean> = {
        ...(serverStage1?.submitted_by ?? {}),
        ...(serverStage1?.game_state?.namedBy ?? {}),
      };
      const bothNamed =
        Boolean(serverNamedBy[match.user1_id]) &&
        Boolean(serverNamedBy[match.user2_id]);
      const resolvedPhase =
        serverStage1?.game_state?.phase ??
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

  const handleStage1UpdateGameState = async (
    nextGameState: WordTetrisGameState
  ) => {
    if (!experience || submitting) return;
    setSubmitting(true);
    try {
      const persisted = await patchStraikStageResult(matchId, 1, {
        ...experience.stage_results['1'],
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
    if (!experience || submitting || inFlightActionRef.current) return;
    inFlightActionRef.current = true;
    setSubmitting(true);
    try {
      const persisted = await completeStraikStage(matchId, 1, {
        outcome,
        score,
        summary,
        finalState: finalGameState,
      });
      setExperience(persisted);

      try {
        const rewards = await fetchStraikUnlockedPartnerRewards(matchId);
        setUnlockedPartnerRewards(rewards);
      } catch {
        // Se reintentará mediante el efecto reactivo
      }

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
      inFlightActionRef.current = false;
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
      const payload: Stage2PrivateSecret = {
        kind: 'stage2',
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
    const persisted = await patchStraikStageResult(matchId, 2, {
      ...experience.stage_results['2'],
      association_state: nextAssociationState,
    });
    setExperience(persisted);
    return persisted;
  };

  const resolveStage2RoundServerSide = useCallback(async (): Promise<StraikExperienceRow> => {
    const resolved = await resolveAssociationRoundOnServer(matchId);
    setExperience(resolved);

    const updatedStage = resolved.stage_results['2'];
    if (updatedStage?.revealed) {
      try {
        const rewards = await fetchStraikUnlockedPartnerRewards(matchId);
        setUnlockedPartnerRewards(rewards);
      } catch {
        // Se reintentará mediante el efecto reactivo
      }

      notifySnackbar(
        updatedStage.outcome === 'won'
          ? '¡Etapa 2 completada! Foto de logro personal desbloqueada y Etapa 3 habilitada.'
          : 'Etapa 2 registrada. Foto de logro personal desbloqueada y Etapa 3 lista sin bloqueo.'
      );
    }

    return resolved;
  }, [matchId, notifySnackbar]);

  // Fallback idempotente: resuelve en servidor cualquier estado residual `'confirm_reveal'` en Etapa 2
  useEffect(() => {
    if (!experience || experience.current_stage !== 2) return;
    const stage2Result = experience.stage_results['2'];
    if (stage2Result.revealed) return;

    const assoc = stage2Result.association_state;
    if (!assoc || assoc.turnStep !== 'confirm_reveal' || !assoc.guessedPhotoId) {
      return;
    }

    const guardKey = `${matchId}:stage2:r${assoc.roundNumber}`;
    if (autoRevealGuardRef.current.has(guardKey)) return;
    autoRevealGuardRef.current.add(guardKey);

    void resolveStage2RoundServerSide().catch((err) => {
      autoRevealGuardRef.current.delete(guardKey);
      notifySnackbar(
        getErrorMessage(
          err,
          'No se pudo resolver en servidor la ronda pendiente de la Etapa 2.'
        ),
        'error'
      );
    });
  }, [experience, matchId, resolveStage2RoundServerSide, notifySnackbar]);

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
    if (!experience || submitting || inFlightActionRef.current) return;
    inFlightActionRef.current = true;
    setSubmitting(true);
    const guardKey = `${matchId}:stage2:r${nextGameState.roundNumber}`;
    autoRevealGuardRef.current.add(guardKey);
    try {
      await persistStage2SharedState(nextGameState);
      const resolved = await resolveStage2RoundServerSide();

      const updatedStage = resolved.stage_results['2'];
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
        getErrorMessage(err, 'No se pudo registrar y resolver tu elección de fotografía.'),
        'error'
      );
    } finally {
      inFlightActionRef.current = false;
      setSubmitting(false);
    }
  };

  const handleStage2ResolveRound = async () => {
    if (!experience || submitting || inFlightActionRef.current) return;
    inFlightActionRef.current = true;
    setSubmitting(true);
    try {
      await resolveStage2RoundServerSide();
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
    if (!experience || submitting || inFlightActionRef.current) return;
    inFlightActionRef.current = true;
    setSubmitting(true);
    try {
      if (stage2PrivateState) {
        await persistStage2PrivatePlayerState(stage2PrivateState, true);
      }

      const persisted = await completeStraikStage(matchId, 2, {
        outcome,
        score,
        summary,
        finalState: finalGameState,
      });
      setExperience(persisted);

      try {
        const rewards = await fetchStraikUnlockedPartnerRewards(matchId);
        setUnlockedPartnerRewards(rewards);
      } catch {
        // Se reintentará mediante el efecto reactivo
      }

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
      inFlightActionRef.current = false;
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
      const payload: Stage3PrivateSecret = {
        kind: 'stage3',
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
    const persisted = await patchStraikStageResult(matchId, 3, {
      ...experience.stage_results['3'],
      impostor_state: nextImpostorState,
    });
    setExperience(persisted);
    return persisted;
  };

  const resolveStage3TurnServerSide = useCallback(async (): Promise<StraikExperienceRow> => {
    const resolved = await resolveImpostorTurnOnServer(matchId);
    setExperience(resolved);

    const updatedStage = resolved.stage_results['3'];
    if (updatedStage?.revealed) {
      try {
        const rewards = await fetchStraikUnlockedPartnerRewards(matchId);
        setUnlockedPartnerRewards(rewards);
      } catch {
        // Se reintentará mediante el efecto reactivo
      }

      notifySnackbar(
        updatedStage.outcome === 'won'
          ? '¡Etapa 3 completada! Obra cultural favorita desbloqueada y Etapa 4 lista.'
          : 'Etapa 3 registrada. Obra cultural favorita desbloqueada y Etapa 4 habilitada sin bloqueo.'
      );
    }

    return resolved;
  }, [matchId, notifySnackbar]);

  // Fallback idempotente: resuelve en servidor cualquier estado residual `'confirm_reveal'` en Etapa 3
  useEffect(() => {
    if (!experience || experience.current_stage !== 3) return;
    const stage3Result = experience.stage_results['3'];
    if (stage3Result.revealed) return;

    const imp = stage3Result.impostor_state;
    if (!imp || imp.turnStep !== 'confirm_reveal' || !imp.guessedCharacterId) {
      return;
    }

    const guardKey = `${matchId}:stage3:t${imp.turnNumber}`;
    if (autoRevealGuardRef.current.has(guardKey)) return;
    autoRevealGuardRef.current.add(guardKey);

    void resolveStage3TurnServerSide().catch((err) => {
      autoRevealGuardRef.current.delete(guardKey);
      notifySnackbar(
        getErrorMessage(
          err,
          'No se pudo resolver en servidor el turno pendiente de la Etapa 3.'
        ),
        'error'
      );
    });
  }, [experience, matchId, resolveStage3TurnServerSide, notifySnackbar]);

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
    if (!experience || submitting || inFlightActionRef.current) return;
    inFlightActionRef.current = true;
    setSubmitting(true);
    const guardKey = `${matchId}:stage3:t${nextGameState.turnNumber}`;
    autoRevealGuardRef.current.add(guardKey);
    try {
      await persistStage3SharedState(nextGameState);
      const resolved = await resolveStage3TurnServerSide();

      const updatedStage = resolved.stage_results['3'];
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

  const handleStage3ResolveTurn = async () => {
    if (!experience || submitting || inFlightActionRef.current) return;
    inFlightActionRef.current = true;
    setSubmitting(true);
    try {
      await resolveStage3TurnServerSide();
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
    if (!experience || submitting || inFlightActionRef.current) return;
    inFlightActionRef.current = true;
    setSubmitting(true);
    try {
      if (stage3PrivateState) {
        await persistStage3PrivatePlayerState(stage3PrivateState, true);
      }

      const persisted = await completeStraikStage(matchId, 3, {
        outcome,
        score,
        summary,
        finalState: finalGameState,
      });
      setExperience(persisted);

      try {
        const rewards = await fetchStraikUnlockedPartnerRewards(matchId);
        setUnlockedPartnerRewards(rewards);
      } catch {
        // Se reintentará mediante el efecto reactivo
      }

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
      inFlightActionRef.current = false;
      setSubmitting(false);
    }
  };

  // ============================================================================
  // CIERRE CONSENSUADO POR ABANDONO (ETAPAS 1, 2 Y 3)
  // ============================================================================
  const handleRequestStageForfeit = async (
    stageNum: 1 | 2 | 3,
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

      const stageKey = `${stageNum}` as '1' | '2' | '3';
      const updatedStage = persisted.stage_results[stageKey];

      if (updatedStage?.revealed) {
        try {
          const rewards = await fetchStraikUnlockedPartnerRewards(matchId);
          setUnlockedPartnerRewards(rewards);
        } catch {
          // Se reintentará mediante el efecto reactivo
        }

        onShowSnackbar(
          `Etapa ${stageNum} cerrada por acuerdo mutuo de abandono. Recompensa desbloqueada y paso listo a la Etapa ${stageNum + 1}.`
        );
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

      if (!updatedStage?.revealed && updatedPhase !== 'tiebreak_one') {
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

      if (!saved.stage_results[stageKey]?.revealed) {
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
    const stage1Result = experience.stage_results['1'];
    const existing = stage1Result?.game_state;
    const mergedNamedBy: Record<string, boolean> = {
      ...(stage1Result?.submitted_by ?? {}),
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

    const base = createInitialWordTetrisGameState(
      experience.seed,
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
        notifySnackbar(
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
    notifySnackbar,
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
        notifySnackbar(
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
    notifySnackbar,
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
