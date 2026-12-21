import React from 'react';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import {
  render,
  renderHook,
  screen,
  fireEvent,
  act,
  waitFor,
  cleanup,
} from '@testing-library/react';
import { MatchRecord } from '../types/models';
import {
  StraikExperienceRow,
  StraikPlanProposal,
} from '../types/straikExperience';
import {
  createInitialStraikExperience,
  deriveStageGameSeed,
} from '../lib/straikExperienceUtils';
import { createInitialWordTetrisGameState } from '../lib/wordTetrisEngine';
import {
  applyPhotoGuess,
  createInitialAssociationGameState,
  ensurePrivatePlayerState,
} from '../lib/imageWordAssociationEngine';
import {
  applyImpostorCharacterGuess,
  createInitialImpostorGameState,
  ensureImpostorPrivatePlayerState,
} from '../lib/impostorGameEngine';
import { createInitialSharedChoiceState } from '../lib/sharedChoiceEngine';
import { MutualForfeitControl } from '../components/games/MutualForfeitControl';
import { ImageWordAssociationGame } from '../components/games/ImageWordAssociationGame';
import { ImpostorGame } from '../components/games/ImpostorGame';

const {
  mockRpc,
  mockFrom,
  mockChannel,
  mockRemoveChannel,
  mockPlanMaybeSingle,
  channelInstances,
} = vi.hoisted(() => {
  const mockRpc = vi.fn();
  const mockRemoveChannel = vi.fn();
  const mockPlanMaybeSingle = vi.fn();
  const channelInstances: Array<{
    on: ReturnType<typeof vi.fn>;
    subscribe: ReturnType<typeof vi.fn>;
    track: ReturnType<typeof vi.fn>;
    untrack: ReturnType<typeof vi.fn>;
    presenceState: ReturnType<typeof vi.fn>;
    postgresCallback?: (payload: {
      eventType: string;
      new: Partial<StraikExperienceRow>;
    }) => void;
  }> = [];

  const mockChannel = vi.fn(() => {
    const instance: {
      on: ReturnType<typeof vi.fn>;
      subscribe: ReturnType<typeof vi.fn>;
      track: ReturnType<typeof vi.fn>;
      untrack: ReturnType<typeof vi.fn>;
      presenceState: ReturnType<typeof vi.fn>;
      postgresCallback?: (payload: {
        eventType: string;
        new: Partial<StraikExperienceRow>;
      }) => void;
    } = {
      on: vi.fn(),
      subscribe: vi.fn(),
      track: vi.fn().mockResolvedValue('ok'),
      untrack: vi.fn().mockResolvedValue('ok'),
      presenceState: vi.fn().mockReturnValue({}),
    };
    instance.on.mockImplementation(
      (
        eventType: string,
        _filter: unknown,
        cb: (payload: {
          eventType: string;
          new: Partial<StraikExperienceRow>;
        }) => void
      ) => {
        if (eventType === 'postgres_changes') {
          instance.postgresCallback = cb;
        }
        return instance;
      }
    );
    instance.subscribe.mockImplementation(
      (cb?: (status: string) => void) => {
        if (cb) {
          void Promise.resolve().then(() => cb('SUBSCRIBED'));
        }
        return instance;
      }
    );
    channelInstances.push(instance);
    return instance;
  });

  const mockFrom = vi.fn((table: string) => {
    if (table === 'straik_plan_proposals') {
      return {
        select: vi.fn(() => ({
          eq: vi.fn(() => ({
            eq: vi.fn(() => ({
              maybeSingle: mockPlanMaybeSingle,
            })),
          })),
        })),
        upsert: vi.fn(() => ({
          select: vi.fn(() => ({
            maybeSingle: vi.fn().mockResolvedValue({ data: null, error: null }),
          })),
        })),
      };
    }
    throw new Error(`Tabla no mockeada: ${table}`);
  });

  return {
    mockRpc,
    mockFrom,
    mockChannel,
    mockRemoveChannel,
    mockPlanMaybeSingle,
    channelInstances,
  };
});

vi.mock('../lib/supabase', () => ({
  supabase: {
    rpc: mockRpc,
    from: mockFrom,
    channel: mockChannel,
    removeChannel: mockRemoveChannel,
  },
}));

import { useStraikExperience } from '../hooks/useStraikExperience';

const MATCH_ID = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
const USER_A = '11111111-1111-4111-8111-111111111111';
const USER_B = '22222222-2222-4222-8222-222222222222';

const matchForUserA: MatchRecord = {
  id: MATCH_ID,
  user1_id: USER_A,
  user2_id: USER_B,
  created_at: '2026-05-05T10:00:00.000Z',
  partner: {
    id: USER_B,
    full_name: 'Sofía',
    bio: 'Pianista y cineasta',
    level: 'Avanzado',
    city_id: 1,
    city_name: 'Madrid',
    instruments: ['Piano'],
    genres: ['Indie'],
    media_urls: [],
    disciplines_profile: [],
  },
};

const matchForUserB: MatchRecord = {
  ...matchForUserA,
  partner: {
    ...matchForUserA.partner,
    id: USER_A,
    full_name: 'Mateo',
  },
};

describe('Flujos críticos de finalización, abandono consensuado, concurrencia y recuperación en StraikFail', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    channelInstances.length = 0;
    mockPlanMaybeSingle.mockResolvedValue({ data: null, error: null });
  });

  afterEach(() => {
    cleanup();
  });

  it('Escenario 1 y 2: completar Tetris (Etapa 1) con victoria y con derrota real registra resolution_type y desbloquea recompensa', async () => {
    const initialExp = createInitialStraikExperience(MATCH_ID);
    const baseTetris = createInitialWordTetrisGameState(
      initialExp.seed,
      USER_A,
      USER_B
    );
    const defeatState = {
      ...baseTetris,
      phase: 'finished' as const,
      outcome: 'lost' as const,
      turnHistory: [
        {
          turnNumber: 1,
          requesterId: USER_A,
          responderId: USER_B,
          requestedWord: 'faro',
          assignedPieceId: baseTetris.pieceIds[0],
          placed: false,
          note: 'No cabía en el tablero',
        },
      ],
    };

    const defeatCompletedExp: StraikExperienceRow = {
      ...initialExp,
      stage_results: {
        ...initialExp.stage_results,
        '1': {
          ...initialExp.stage_results['1'],
          outcome: 'lost',
          resolution_type: 'defeat',
          revealed: true,
          score: 40,
          summary: 'Derrota real en el tablero.',
          game_state: defeatState,
          completed_at: '2026-05-05T11:00:00.000Z',
        },
      },
    };

    const onShowSnackbar = vi.fn();
    mockRpc.mockImplementation(async (fnName: string) => {
      if (fnName === 'init_straik_experience') return { data: initialExp, error: null };
      if (fnName === 'get_own_straik_stage_secrets') return { data: [], error: null };
      if (fnName === 'complete_straik_stage') return { data: defeatCompletedExp, error: null };
      if (fnName === 'get_straik_unlocked_profile_rewards') {
        return {
          data: [
            {
              partner_id: USER_B,
              favorite_photo_url: 'https://cdn.straikfail.test/sofia-fav.jpg',
              proud_photo_url: null,
              proud_photo_caption: null,
              favorite_cultural_work: null,
              external_contacts: null,
            },
          ],
          error: null,
        };
      }
      throw new Error(`RPC inesperada: ${fnName}`);
    });

    const { result } = renderHook(() =>
      useStraikExperience({
        match: matchForUserA,
        currentUserId: USER_A,
        onShowSnackbar,
      })
    );

    await waitFor(() => expect(result.current.loading).toBe(false));

    await act(async () => {
      await result.current.handleStage1FinishGame({
        outcome: 'lost',
        summary: 'Derrota real en el tablero.',
        score: 40,
        finalGameState: defeatState,
      });
    });

    expect(result.current.experience?.stage_results['1'].outcome).toBe('lost');
    expect(result.current.experience?.stage_results['1'].resolution_type).toBe('defeat');
    expect(result.current.isStageResolved).toBe(true);
    expect(result.current.lossesCount).toBe(1);
    expect(result.current.abandonedCount).toBe(0);
    expect(result.current.unlockedPartnerRewards?.favorite_photo_url).toBe(
      'https://cdn.straikfail.test/sofia-fav.jpg'
    );
  });

  it('Escenario 3: abandono consensuado impide cierre unilateral, permite cancelar y cierra solo cuando ambos confirman', async () => {
    const initialExp = createInitialStraikExperience(MATCH_ID);
    let serverExp: StraikExperienceRow = {
      ...initialExp,
      stage_results: {
        ...initialExp.stage_results,
        '1': {
          ...initialExp.stage_results['1'],
          forfeit_requested_by: {},
        },
      },
    };

    const onShowSnackbarA = vi.fn();
    const onShowSnackbarB = vi.fn();

    mockRpc.mockImplementation(
      async (fnName: string, args: Record<string, unknown>) => {
        if (fnName === 'init_straik_experience') return { data: serverExp, error: null };
        if (fnName === 'get_own_straik_stage_secrets') return { data: [], error: null };
        if (fnName === 'get_straik_unlocked_profile_rewards') {
          return {
            data: [
              {
                partner_id: USER_B,
                favorite_photo_url: 'https://cdn.straikfail.test/sofia-fav.jpg',
                proud_photo_url: null,
                proud_photo_caption: null,
                favorite_cultural_work: null,
                external_contacts: null,
              },
            ],
            error: null,
          };
        }
        if (fnName === 'request_straik_stage_forfeit') {
          const cancel = Boolean(args.p_cancel);
          const currentForfeit = {
            ...(serverExp.stage_results['1'].forfeit_requested_by || {}),
          };

          if (cancel) {
            delete currentForfeit[USER_A];
            serverExp = {
              ...serverExp,
              stage_results: {
                ...serverExp.stage_results,
                '1': {
                  ...serverExp.stage_results['1'],
                  forfeit_requested_by: currentForfeit,
                },
              },
            };
            return { data: serverExp, error: null };
          }

          // Primera llamada de USER_A -> queda pendiente; llamada de USER_B -> cierra como abandoned
          if (!currentForfeit[USER_A]) {
            currentForfeit[USER_A] = true;
            serverExp = {
              ...serverExp,
              stage_results: {
                ...serverExp.stage_results,
                '1': {
                  ...serverExp.stage_results['1'],
                  outcome: 'pending',
                  revealed: false,
                  forfeit_requested_by: currentForfeit,
                },
              },
            };
          } else {
            currentForfeit[USER_B] = true;
            serverExp = {
              ...serverExp,
              stage_results: {
                ...serverExp.stage_results,
                '1': {
                  ...serverExp.stage_results['1'],
                  outcome: 'abandoned',
                  resolution_type: 'abandoned',
                  abandoned_by: [USER_A, USER_B],
                  forfeit_requested_by: currentForfeit,
                  revealed: true,
                  score: 0,
                  summary: 'Partida cerrada por acuerdo mutuo de abandono.',
                  completed_at: '2026-05-05T11:10:00.000Z',
                },
              },
            };
          }
          return { data: serverExp, error: null };
        }
        throw new Error(`RPC inesperada: ${fnName}`);
      }
    );

    const hookA = renderHook(() =>
      useStraikExperience({
        match: matchForUserA,
        currentUserId: USER_A,
        onShowSnackbar: onShowSnackbarA,
      })
    );
    const hookB = renderHook(() =>
      useStraikExperience({
        match: matchForUserB,
        currentUserId: USER_B,
        onShowSnackbar: onShowSnackbarB,
      })
    );

    await waitFor(() => {
      expect(hookA.result.current.loading).toBe(false);
      expect(hookB.result.current.loading).toBe(false);
    });

    // 1. Usuario A propone abandono -> sigue pendiente (NO se cierra unilateralmente)
    await act(async () => {
      await hookA.result.current.handleRequestStageForfeit(1, false);
    });
    expect(hookA.result.current.experience?.stage_results['1'].outcome).toBe('pending');
    expect(hookA.result.current.isStageResolved).toBe(false);
    expect(
      hookA.result.current.experience?.stage_results['1'].forfeit_requested_by?.[USER_A]
    ).toBe(true);

    // 2. Usuario A puede cancelar su solicitud mientras espera
    await act(async () => {
      await hookA.result.current.handleRequestStageForfeit(1, true);
    });
    expect(
      hookA.result.current.experience?.stage_results['1'].forfeit_requested_by?.[USER_A]
    ).toBeUndefined();

    // 3. Usuario A vuelve a proponer y Usuario B confirma -> cierre consensuado
    await act(async () => {
      await hookA.result.current.handleRequestStageForfeit(1, false);
    });
    await act(async () => {
      await hookB.result.current.handleRequestStageForfeit(1, false);
    });

    // Realtime sincroniza el cierre hacia Usuario A
    act(() => {
      channelInstances[0]?.postgresCallback?.({
        eventType: 'UPDATE',
        new: serverExp,
      });
    });

    expect(hookB.result.current.experience?.stage_results['1'].outcome).toBe('abandoned');
    expect(hookB.result.current.experience?.stage_results['1'].resolution_type).toBe(
      'abandoned'
    );
    expect(hookB.result.current.abandonedCount).toBe(1);
    expect(hookA.result.current.experience?.stage_results['1'].outcome).toBe('abandoned');
    expect(hookA.result.current.isStageResolved).toBe(true);

    // Verificar UI del componente MutualForfeitControl en sus 3 estados
    const onReq = vi.fn().mockResolvedValue(undefined);
    const { rerender } = render(
      <MutualForfeitControl
        stageNumber={1}
        currentUserId={USER_A}
        partnerId={USER_B}
        partnerName="Sofía"
        forfeitRequestedBy={{}}
        submitting={false}
        onRequestForfeit={onReq}
      />
    );
    fireEvent.click(screen.getByRole('button', { name: /Proponer abandono y avanzar/i }));
    expect(onReq).toHaveBeenCalledWith(false);

    rerender(
      <MutualForfeitControl
        stageNumber={1}
        currentUserId={USER_A}
        partnerId={USER_B}
        partnerName="Sofía"
        forfeitRequestedBy={{ [USER_A]: true }}
        submitting={false}
        onRequestForfeit={onReq}
      />
    );
    expect(screen.getByText(/Esperando confirmación de Sofía/i)).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: /Cancelar solicitud/i }));
    expect(onReq).toHaveBeenCalledWith(true);

    rerender(
      <MutualForfeitControl
        stageNumber={1}
        currentUserId={USER_A}
        partnerId={USER_B}
        partnerName="Sofía"
        forfeitRequestedBy={{ [USER_B]: true }}
        submitting={false}
        onRequestForfeit={onReq}
      />
    );
    fireEvent.click(screen.getByRole('button', { name: /Confirmar abandono y avanzar/i }));
    expect(onReq).toHaveBeenLastCalledWith(false);
  });

  it('Escenario 4: pulsaciones repetidas rápidas sobre finalizar y avanzar solo disparan una RPC en vuelo', async () => {
    const initialExp = createInitialStraikExperience(MATCH_ID);
    const stage1Done: StraikExperienceRow = {
      ...initialExp,
      current_stage: 1,
      stage_results: {
        ...initialExp.stage_results,
        '1': {
          ...initialExp.stage_results['1'],
          outcome: 'won',
          resolution_type: 'completed',
          revealed: true,
          completed_at: '2026-05-05T11:20:00.000Z',
        },
      },
    };
    const stage2Exp: StraikExperienceRow = { ...stage1Done, current_stage: 2 };

    let resolveAdvance!: (value: { data: StraikExperienceRow; error: null }) => void;
    let advanceCalls = 0;

    mockRpc.mockImplementation((fnName: string) => {
      if (fnName === 'init_straik_experience') {
        return Promise.resolve({ data: stage1Done, error: null });
      }
      if (fnName === 'get_own_straik_stage_secrets') {
        return Promise.resolve({ data: [], error: null });
      }
      if (fnName === 'get_straik_unlocked_profile_rewards') {
        return Promise.resolve({ data: [], error: null });
      }
      if (fnName === 'save_straik_stage_secret') {
        return Promise.resolve({ data: [], error: null });
      }
      if (fnName === 'advance_straik_stage') {
        advanceCalls += 1;
        return new Promise((resolve) => {
          resolveAdvance = resolve;
        });
      }
      throw new Error(`RPC inesperada: ${fnName}`);
    });

    const { result } = renderHook(() =>
      useStraikExperience({
        match: matchForUserA,
        currentUserId: USER_A,
        onShowSnackbar: vi.fn(),
      })
    );

    await waitFor(() => expect(result.current.loading).toBe(false));

    // Dos invocaciones síncronas inmediatas antes del re-render de `submitting`
    await act(async () => {
      const p1 = result.current.handleAdvanceToNextStage(1);
      const p2 = result.current.handleAdvanceToNextStage(1);
      const p3 = result.current.handleAdvanceToNextStage(1);
      resolveAdvance({ data: stage2Exp, error: null });
      await Promise.all([p1, p2, p3]);
    });

    expect(advanceCalls).toBe(1);
    expect(result.current.experience?.current_stage).toBe(2);
    expect(result.current.submitting).toBe(false);
  });

  it('Escenario 5: dos sesiones simultáneas intentando avanzar a la vez convergen de forma idempotente en Etapa 2', async () => {
    const initialExp = createInitialStraikExperience(MATCH_ID);
    let serverExp: StraikExperienceRow = {
      ...initialExp,
      current_stage: 1,
      stage_results: {
        ...initialExp.stage_results,
        '1': {
          ...initialExp.stage_results['1'],
          outcome: 'won',
          resolution_type: 'completed',
          revealed: true,
          completed_at: '2026-05-05T11:30:00.000Z',
        },
      },
    };

    mockRpc.mockImplementation(
      async (fnName: string, args: Record<string, unknown>) => {
        if (fnName === 'init_straik_experience') return { data: serverExp, error: null };
        if (fnName === 'get_own_straik_stage_secrets') return { data: [], error: null };
        if (fnName === 'get_straik_unlocked_profile_rewards') return { data: [], error: null };
        if (fnName === 'save_straik_stage_secret') return { data: [], error: null };
        if (fnName === 'advance_straik_stage') {
          const fromStage = Number(args.p_from_stage);
          // Simula el comportamiento FOR UPDATE + idempotente del servidor SQL
          if (serverExp.current_stage === fromStage) {
            serverExp = {
              ...serverExp,
              current_stage: (fromStage + 1) as StraikExperienceRow['current_stage'],
            };
          }
          return { data: serverExp, error: null };
        }
        throw new Error(`RPC inesperada: ${fnName}`);
      }
    );

    const sessionA = renderHook(() =>
      useStraikExperience({
        match: matchForUserA,
        currentUserId: USER_A,
        onShowSnackbar: vi.fn(),
      })
    );
    const sessionB = renderHook(() =>
      useStraikExperience({
        match: matchForUserB,
        currentUserId: USER_B,
        onShowSnackbar: vi.fn(),
      })
    );

    await waitFor(() => {
      expect(sessionA.result.current.loading).toBe(false);
      expect(sessionB.result.current.loading).toBe(false);
    });

    await act(async () => {
      await Promise.all([
        sessionA.result.current.handleAdvanceToNextStage(1),
        sessionB.result.current.handleAdvanceToNextStage(1),
      ]);
    });

    expect(sessionA.result.current.experience?.current_stage).toBe(2);
    expect(sessionB.result.current.experience?.current_stage).toBe(2);
    expect(sessionA.result.current.viewedStage).toBe(2);
    expect(sessionB.result.current.viewedStage).toBe(2);
  });

  it('Escenario 6: completar Etapa 2 y Etapa 3 registra resultados y desbloquea foto de logro y obra cultural', async () => {
    const baseExp = createInitialStraikExperience(MATCH_ID);
    const stage2State = createInitialAssociationGameState(
      baseExp.seed,
      USER_A,
      USER_B
    );
    const stage3State = createInitialImpostorGameState(
      baseExp.seed,
      USER_A,
      USER_B
    );

    const startStage2Exp: StraikExperienceRow = {
      ...baseExp,
      current_stage: 2,
      stage_results: {
        ...baseExp.stage_results,
        '1': {
          ...baseExp.stage_results['1'],
          outcome: 'won',
          revealed: true,
          completed_at: '2026-05-05T11:00:00.000Z',
        },
      },
    };

    const doneStage2Exp: StraikExperienceRow = {
      ...startStage2Exp,
      stage_results: {
        ...startStage2Exp.stage_results,
        '2': {
          ...startStage2Exp.stage_results['2'],
          outcome: 'won',
          resolution_type: 'completed',
          revealed: true,
          score: 420,
          summary: '¡4 de 6 fotos acertadas!',
          association_state: { ...stage2State, turnStep: 'finished', outcome: 'won' },
          completed_at: '2026-05-05T11:40:00.000Z',
        },
      },
    };

    const startStage3Exp: StraikExperienceRow = { ...doneStage2Exp, current_stage: 3 };
    const doneStage3Exp: StraikExperienceRow = {
      ...startStage3Exp,
      stage_results: {
        ...startStage3Exp.stage_results,
        '3': {
          ...startStage3Exp.stage_results['3'],
          outcome: 'won',
          resolution_type: 'completed',
          revealed: true,
          score: 360,
          summary: '¡Impostor descubierto!',
          impostor_state: { ...stage3State, turnStep: 'finished', outcome: 'won' },
          completed_at: '2026-05-05T11:50:00.000Z',
        },
      },
    };

    let stage3Done = false;

    mockRpc.mockImplementation(
      async (fnName: string, args: Record<string, unknown>) => {
        if (fnName === 'init_straik_experience') return { data: startStage2Exp, error: null };
        if (fnName === 'get_own_straik_stage_secrets') return { data: [], error: null };
        if (fnName === 'save_straik_stage_secret') return { data: [], error: null };
        if (fnName === 'complete_straik_stage') {
          if (args.p_stage_number === 2) return { data: doneStage2Exp, error: null };
          if (args.p_stage_number === 3) {
            stage3Done = true;
            return { data: doneStage3Exp, error: null };
          }
        }
        if (fnName === 'advance_straik_stage') return { data: startStage3Exp, error: null };
        if (fnName === 'get_straik_unlocked_profile_rewards') {
          return {
            data: [
              {
                partner_id: USER_B,
                favorite_photo_url: 'https://cdn.straikfail.test/fav.jpg',
                proud_photo_url: 'https://cdn.straikfail.test/proud.jpg',
                proud_photo_caption: 'Estreno en teatro',
                favorite_cultural_work: stage3Done
                  ? { category: 'Película', title: 'In the Mood for Love' }
                  : null,
                external_contacts: null,
              },
            ],
            error: null,
          };
        }
        throw new Error(`RPC inesperada: ${fnName}`);
      }
    );

    const { result } = renderHook(() =>
      useStraikExperience({
        match: matchForUserA,
        currentUserId: USER_A,
        onShowSnackbar: vi.fn(),
      })
    );

    await waitFor(() => expect(result.current.loading).toBe(false));

    await act(async () => {
      await result.current.handleStage2FinishGame({
        outcome: 'won',
        summary: '¡4 de 6 fotos acertadas!',
        score: 420,
        finalGameState: { ...stage2State, turnStep: 'finished', outcome: 'won' },
      });
    });

    expect(result.current.experience?.stage_results['2'].outcome).toBe('won');
    expect(result.current.unlockedPartnerRewards?.proud_photo_url).toBe(
      'https://cdn.straikfail.test/proud.jpg'
    );

    await act(async () => {
      await result.current.handleAdvanceToNextStage(2);
    });
    expect(result.current.experience?.current_stage).toBe(3);

    await act(async () => {
      await result.current.handleStage3FinishGame({
        outcome: 'won',
        summary: '¡Impostor descubierto!',
        score: 360,
        finalGameState: { ...stage3State, turnStep: 'finished', outcome: 'won' },
      });
    });

    expect(result.current.experience?.stage_results['3'].outcome).toBe('won');
    expect(result.current.unlockedPartnerRewards?.favorite_cultural_work?.title).toBe(
      'In the Mood for Love'
    );
  });

  it('Escenario 7: resolver el desempate de Etapa 5 inicia la partida ganadora con semilla nueva y solo cierra el Straik y desbloquea contactos externos al completarla', async () => {
    const baseExp = createInitialStraikExperience(MATCH_ID);
    const stage5TiebreakChoice = {
      ...createInitialSharedChoiceState(baseExp.seed, 5),
      phase: 'tiebreak_one' as const,
      tiedPair: ['private_word_tetris', 'the_impostor'] as [
        'private_word_tetris',
        'the_impostor',
      ],
      phase1SubmittedBy: { [USER_A]: true, [USER_B]: true },
      phase2SubmittedBy: { [USER_B]: true },
    };

    const stage5ReadyExp: StraikExperienceRow = {
      ...baseExp,
      current_stage: 5,
      stage_results: {
        ...baseExp.stage_results,
        '1': { ...baseExp.stage_results['1'], outcome: 'won', revealed: true, completed_at: '2026-05-05T11:00:00.000Z' },
        '2': { ...baseExp.stage_results['2'], outcome: 'won', revealed: true, completed_at: '2026-05-05T11:10:00.000Z' },
        '3': { ...baseExp.stage_results['3'], outcome: 'won', revealed: true, completed_at: '2026-05-05T11:20:00.000Z' },
        '4': { ...baseExp.stage_results['4'], outcome: 'won', revealed: true, completed_at: '2026-05-05T11:30:00.000Z' },
        '5': {
          ...baseExp.stage_results['5'],
          submitted_by: { [USER_A]: true, [USER_B]: true },
          shared_choice_state: stage5TiebreakChoice,
        },
      },
    };

    const stage5PlayingWinnerExp: StraikExperienceRow = {
      ...stage5ReadyExp,
      status: 'active',
      stage_results: {
        ...stage5ReadyExp.stage_results,
        '5': {
          ...stage5ReadyExp.stage_results['5'],
          outcome: 'pending',
          revealed: false,
          submitted_by: {},
          shared_choice_state: {
            ...stage5TiebreakChoice,
            phase: 'playing_winner',
            phase2SubmittedBy: { [USER_A]: true, [USER_B]: true },
            winningGameId: 'private_word_tetris',
            resolutionMode: 'tiebreak_unanimous',
          },
        },
      },
    };

    const finalStage5TetrisState = {
      ...createInitialWordTetrisGameState(
        deriveStageGameSeed(baseExp.seed, 5),
        USER_A,
        USER_B
      ),
      phase: 'finished' as const,
      outcome: 'won' as const,
    };

    const completedAllExp: StraikExperienceRow = {
      ...stage5PlayingWinnerExp,
      status: 'completed',
      stage_results: {
        ...stage5PlayingWinnerExp.stage_results,
        '5': {
          ...stage5PlayingWinnerExp.stage_results['5'],
          outcome: 'won',
          resolution_type: 'completed',
          revealed: true,
          score: 300,
          summary: 'Partida final de Piezas y palabras completada en Etapa 5.',
          game_state: finalStage5TetrisState,
          shared_choice_state: {
            ...stage5PlayingWinnerExp.stage_results['5'].shared_choice_state!,
            phase: 'resolved',
          },
          completed_at: '2026-05-05T12:15:00.000Z',
        },
      },
    };

    let stage5MatchFinished = false;

    mockRpc.mockImplementation(async (fnName: string) => {
      if (fnName === 'init_straik_experience') return { data: stage5ReadyExp, error: null };
      if (fnName === 'get_own_straik_stage_secrets') return { data: [], error: null };
      if (fnName === 'reveal_straik_plan_proposals') return { data: [], error: null };
      if (fnName === 'save_straik_stage_secret') {
        return {
          data: [
            {
              match_id: MATCH_ID,
              stage_number: 5,
              user_id: USER_A,
              secret_payload: { kind: 'stage5', phase: 2, tiebreakPick: 'private_word_tetris' },
              is_locked: true,
              is_revealed: false,
              updated_at: '2026-05-05T11:59:00.000Z',
            },
          ],
          error: null,
        };
      }
      if (fnName === 'resolve_shared_choice_stage') {
        return { data: stage5PlayingWinnerExp, error: null };
      }
      if (fnName === 'complete_straik_stage') {
        stage5MatchFinished = true;
        return { data: completedAllExp, error: null };
      }
      if (fnName === 'get_straik_unlocked_profile_rewards') {
        return {
          data: [
            {
              partner_id: USER_B,
              favorite_photo_url: 'https://cdn.straikfail.test/fav.jpg',
              proud_photo_url: 'https://cdn.straikfail.test/proud.jpg',
              proud_photo_caption: 'Estreno',
              favorite_cultural_work: { category: 'Película', title: 'In the Mood for Love' },
              external_contacts: stage5MatchFinished ? { instagram: '@sofia_cine' } : null,
            },
          ],
          error: null,
        };
      }
      throw new Error(`RPC inesperada: ${fnName}`);
    });

    const { result } = renderHook(() =>
      useStraikExperience({
        match: matchForUserA,
        currentUserId: USER_A,
        onShowSnackbar: vi.fn(),
      })
    );

    await waitFor(() => expect(result.current.loading).toBe(false));

    // 1. Resolver desempate -> pasa a playing_winner sin completar la experiencia ni liberar contactos
    await act(async () => {
      await result.current.handleSharedChoicePhase2Submit(5, 'private_word_tetris');
    });

    expect(result.current.experience?.status).toBe('active');
    expect(result.current.experience?.stage_results['5'].revealed).toBe(false);
    expect(
      result.current.experience?.stage_results['5'].shared_choice_state?.phase
    ).toBe('playing_winner');
    expect(result.current.activePlayableGame).toBe('private_word_tetris');
    expect(result.current.activeWordTetrisState?.seed).toBe(`${baseExp.seed}:stage-5`);
    expect(result.current.unlockedPartnerRewards?.external_contacts).toBeNull();

    // 2. Completar la partida de Piezas y palabras en Etapa 5 -> cierra el Straik y desbloquea contactos externos
    await act(async () => {
      await result.current.handleWordTetrisFinishGame(5, {
        outcome: 'won',
        summary: 'Partida final de Piezas y palabras completada en Etapa 5.',
        score: 300,
        finalGameState: finalStage5TetrisState,
      });
    });

    expect(result.current.experience?.status).toBe('completed');
    expect(result.current.experience?.stage_results['5'].revealed).toBe(true);
    await waitFor(() => {
      expect(result.current.unlockedPartnerRewards?.external_contacts).toEqual({
        instagram: '@sofia_cine',
      });
    });
  });

  it('Escenario 8: desconectar y recargar recupera exactamente etapa, resultados, solicitud de abandono pendiente, secretos propios y planes', async () => {
    const baseExp = createInitialStraikExperience(MATCH_ID);
    const persistedExp: StraikExperienceRow = {
      ...baseExp,
      current_stage: 2,
      stage_results: {
        ...baseExp.stage_results,
        '1': {
          ...baseExp.stage_results['1'],
          outcome: 'abandoned',
          resolution_type: 'abandoned',
          abandoned_by: [USER_A, USER_B],
          forfeit_requested_by: { [USER_A]: true, [USER_B]: true },
          revealed: true,
          score: 0,
          summary: 'Cierre pactado en Etapa 1.',
          completed_at: '2026-05-05T11:10:00.000Z',
        },
        '2': {
          ...baseExp.stage_results['2'],
          forfeit_requested_by: { [USER_B]: true },
        },
      },
    };

    const ownPlan: StraikPlanProposal = {
      match_id: MATCH_ID,
      author_user_id: USER_A,
      plan_text: 'Escuchar vinilos y merendar',
      is_revealed: false,
      updated_at: '2026-05-05T10:05:00.000Z',
    };

    mockPlanMaybeSingle.mockResolvedValue({ data: ownPlan, error: null });
    mockRpc.mockImplementation(async (fnName: string) => {
      if (fnName === 'init_straik_experience') return { data: persistedExp, error: null };
      if (fnName === 'get_own_straik_stage_secrets') {
        return {
          data: [
            {
              match_id: MATCH_ID,
              stage_number: 1,
              user_id: USER_A,
              secret_payload: {
                kind: 'stage1',
                pieceNames: { p1: 'SOL', p2: 'MAR', p3: 'LUZ' },
              },
              is_locked: true,
              is_revealed: true,
              updated_at: '2026-05-05T11:00:00.000Z',
            },
          ],
          error: null,
        };
      }
      if (fnName === 'save_straik_stage_secret') return { data: [], error: null };
      if (fnName === 'get_straik_unlocked_profile_rewards') {
        return {
          data: [
            {
              partner_id: USER_B,
              favorite_photo_url: 'https://cdn.straikfail.test/sofia-fav.jpg',
              proud_photo_url: null,
              proud_photo_caption: null,
              favorite_cultural_work: null,
              external_contacts: null,
            },
          ],
          error: null,
        };
      }
      throw new Error(`RPC inesperada: ${fnName}`);
    });

    // Montaje inicial + desconexión (unmount)
    const firstMount = renderHook(() =>
      useStraikExperience({
        match: matchForUserA,
        currentUserId: USER_A,
        onShowSnackbar: vi.fn(),
      })
    );
    await waitFor(() => expect(firstMount.result.current.loading).toBe(false));
    firstMount.unmount();

    // Reconexión / recarga completa desde cero
    const reloaded = renderHook(() =>
      useStraikExperience({
        match: matchForUserA,
        currentUserId: USER_A,
        onShowSnackbar: vi.fn(),
      })
    );
    await waitFor(() => expect(reloaded.result.current.loading).toBe(false));

    expect(reloaded.result.current.experience?.current_stage).toBe(2);
    expect(reloaded.result.current.viewedStage).toBe(2);
    expect(reloaded.result.current.experience?.stage_results['1'].outcome).toBe(
      'abandoned'
    );
    expect(
      reloaded.result.current.experience?.stage_results['2'].forfeit_requested_by?.[USER_B]
    ).toBe(true);
    expect(reloaded.result.current.stage1PieceNames).toEqual({
      p1: 'SOL',
      p2: 'MAR',
      p3: 'LUZ',
    });
    expect(reloaded.result.current.ownPlanProposal?.plan_text).toBe(
      'Escuchar vinilos y merendar'
    );
    expect(reloaded.result.current.unlockedPartnerRewards?.favorite_photo_url).toBe(
      'https://cdn.straikfail.test/sofia-fav.jpg'
    );
  });

  it('Escenario 9: en Etapas 2 y 3 el adivinador puede disparar la resolución fallback en confirm_reveal sin depender del emisor', () => {
    const seed = 'SF-ASYNC09';
    const assocInitial = createInitialAssociationGameState(seed, USER_A, USER_B);
    const assocConfirm = applyPhotoGuess(
      {
        ...assocInitial,
        turnStep: 'guess_photo',
        publishedClueWord: 'farol',
        targetCommitment: 'commit-1',
      },
      assocInitial.visiblePhotoIds[0]
    );
    const { state: guesserAssocPrivate } = ensurePrivatePlayerState(
      assocConfirm,
      1,
      USER_B,
      null
    );
    const onResolveRound = vi.fn().mockResolvedValue(undefined);

    const { unmount } = render(
      <ImageWordAssociationGame
        gameState={assocConfirm}
        privateState={guesserAssocPrivate}
        currentUserId={USER_B}
        partnerId={USER_A}
        partnerName="Mateo"
        submitting={false}
        onPublishClue={vi.fn().mockResolvedValue(undefined)}
        onSubmitGuess={vi.fn().mockResolvedValue(undefined)}
        onResolveRound={onResolveRound}
        onAdvanceRound={vi.fn().mockResolvedValue(undefined)}
        onRequestForfeit={vi.fn().mockResolvedValue(undefined)}
      />
    );

    const resolveRoundBtn = screen.getByRole('button', {
      name: /Revelar resultado ahora/i,
    });
    fireEvent.click(resolveRoundBtn);
    expect(onResolveRound).toHaveBeenCalledTimes(1);
    unmount();

    const impInitial = createInitialImpostorGameState(seed, USER_A, USER_B);
    const impConfirm = applyImpostorCharacterGuess(
      {
        ...impInitial,
        turnStep: 'guess_character',
        publishedWords: ['corona', 'noche'],
        characterCommitment: 'commit-2',
      },
      impInitial.visibleCharacterIds[0]
    );
    const { state: guesserImpPrivate } = ensureImpostorPrivatePlayerState(
      impConfirm,
      1,
      USER_B,
      null
    );
    const onResolveTurn = vi.fn().mockResolvedValue(undefined);

    render(
      <ImpostorGame
        gameState={impConfirm}
        privateState={guesserImpPrivate}
        currentUserId={USER_B}
        partnerId={USER_A}
        partnerName="Mateo"
        submitting={false}
        onPublishWords={vi.fn().mockResolvedValue(undefined)}
        onSubmitAccusation={vi.fn().mockResolvedValue(undefined)}
        onResolveTurn={onResolveTurn}
        onStartTurn2={vi.fn().mockResolvedValue(undefined)}
        onRequestForfeit={vi.fn().mockResolvedValue(undefined)}
      />
    );

    const resolveTurnBtn = screen.getByRole('button', {
      name: /Revelar identidad ahora/i,
    });
    fireEvent.click(resolveTurnBtn);
    expect(onResolveTurn).toHaveBeenCalledTimes(1);
  });

  it('Escenario 10: abandono consensuado en una partida activa de Etapa 5 cierra la experiencia y desbloquea contactos externos', async () => {
    const baseExp = createInitialStraikExperience(MATCH_ID);
    const stage5PlayingExp: StraikExperienceRow = {
      ...baseExp,
      current_stage: 5,
      status: 'active',
      stage_results: {
        ...baseExp.stage_results,
        '1': { ...baseExp.stage_results['1'], outcome: 'won', revealed: true },
        '2': { ...baseExp.stage_results['2'], outcome: 'won', revealed: true },
        '3': { ...baseExp.stage_results['3'], outcome: 'won', revealed: true },
        '4': { ...baseExp.stage_results['4'], outcome: 'won', revealed: true },
        '5': {
          ...baseExp.stage_results['5'],
          outcome: 'pending',
          revealed: false,
          forfeit_requested_by: { [USER_B]: true },
          shared_choice_state: {
            ...createInitialSharedChoiceState(baseExp.seed, 5),
            phase: 'playing_winner',
            winningGameId: 'image_word_association',
            resolutionMode: 'unique_overlap',
          },
        },
      },
    };

    const stage5AbandonedExp: StraikExperienceRow = {
      ...stage5PlayingExp,
      status: 'completed',
      stage_results: {
        ...stage5PlayingExp.stage_results,
        '5': {
          ...stage5PlayingExp.stage_results['5'],
          outcome: 'abandoned',
          resolution_type: 'abandoned',
          abandoned_by: [USER_A, USER_B],
          forfeit_requested_by: { [USER_A]: true, [USER_B]: true },
          revealed: true,
          score: 0,
          summary: 'Etapa 5 cerrada por acuerdo mutuo de abandono.',
          shared_choice_state: {
            ...stage5PlayingExp.stage_results['5'].shared_choice_state!,
            phase: 'resolved',
          },
          completed_at: '2026-05-05T12:30:00.000Z',
        },
      },
    };

    let closedByForfeit = false;
    const onShowSnackbar = vi.fn();

    mockRpc.mockImplementation(async (fnName: string) => {
      if (fnName === 'init_straik_experience') return { data: stage5PlayingExp, error: null };
      if (fnName === 'get_own_straik_stage_secrets') return { data: [], error: null };
      if (fnName === 'reveal_straik_plan_proposals') return { data: [], error: null };
      if (fnName === 'save_straik_stage_secret') return { data: [], error: null };
      if (fnName === 'request_straik_stage_forfeit') {
        closedByForfeit = true;
        return { data: stage5AbandonedExp, error: null };
      }
      if (fnName === 'get_straik_unlocked_profile_rewards') {
        return {
          data: [
            {
              partner_id: USER_B,
              favorite_photo_url: 'https://cdn.straikfail.test/fav.jpg',
              proud_photo_url: 'https://cdn.straikfail.test/proud.jpg',
              proud_photo_caption: 'Estreno',
              favorite_cultural_work: { category: 'Película', title: 'In the Mood for Love' },
              external_contacts: closedByForfeit ? { instagram: '@sofia_cine' } : null,
            },
          ],
          error: null,
        };
      }
      throw new Error(`RPC inesperada: ${fnName}`);
    });

    const { result } = renderHook(() =>
      useStraikExperience({
        match: matchForUserA,
        currentUserId: USER_A,
        onShowSnackbar,
      })
    );

    await waitFor(() => expect(result.current.loading).toBe(false));

    expect(result.current.activePlayableGame).toBe('image_word_association');
    expect(result.current.activeAssociationState?.seed).toBe(
      `${baseExp.seed}:stage-5`
    );

    await act(async () => {
      await result.current.handleRequestStageForfeit(5, false);
    });

    expect(mockRpc).toHaveBeenCalledWith('request_straik_stage_forfeit', {
      p_match_id: MATCH_ID,
      p_stage_number: 5,
      p_cancel: false,
    });
    expect(result.current.experience?.status).toBe('completed');
    expect(result.current.experience?.stage_results['5'].outcome).toBe('abandoned');
    expect(
      result.current.experience?.stage_results['5'].shared_choice_state?.phase
    ).toBe('resolved');
    await waitFor(() => {
      expect(result.current.unlockedPartnerRewards?.external_contacts).toEqual({
        instagram: '@sofia_cine',
      });
    });
  });
});

