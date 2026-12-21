import React from 'react';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { renderHook, act, waitFor, cleanup } from '@testing-library/react';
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
} from '../lib/imageWordAssociationEngine';
import {
  applyImpostorCharacterGuess,
  createInitialImpostorGameState,
} from '../lib/impostorGameEngine';
import { createInitialSharedChoiceState } from '../lib/sharedChoiceEngine';

const {
  mockRpc,
  mockFrom,
  mockChannel,
  mockRemoveChannel,
  mockChannelInstance,
  mockPlanMaybeSingle,
  mockPlanUpsert,
  mockPlanUpsertMaybeSingle,
} = vi.hoisted(() => {
  const mockRpc = vi.fn();
  const mockRemoveChannel = vi.fn();
  const mockPlanMaybeSingle = vi.fn();
  const mockPlanUpsertMaybeSingle = vi.fn();
  const mockPlanUpsert = vi.fn();

  const mockChannelInstance = {
    on: vi.fn(),
    subscribe: vi.fn(),
    track: vi.fn(),
    untrack: vi.fn(),
    presenceState: vi.fn(),
  };

  const mockChannel = vi.fn(() => mockChannelInstance);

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
        upsert: mockPlanUpsert,
      };
    }
    throw new Error(`Tabla no mockeada en test: ${table}`);
  });

  return {
    mockRpc,
    mockFrom,
    mockChannel,
    mockRemoveChannel,
    mockChannelInstance,
    mockPlanMaybeSingle,
    mockPlanUpsert,
    mockPlanUpsertMaybeSingle,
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

const MATCH_ID = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const USER_ID = '11111111-1111-4111-8111-111111111111';
const PARTNER_ID = '22222222-2222-4222-8222-222222222222';

const baseMatch: MatchRecord = {
  id: MATCH_ID,
  user1_id: USER_ID,
  user2_id: PARTNER_ID,
  created_at: '2026-05-01T10:00:00.000Z',
  partner: {
    id: PARTNER_ID,
    full_name: 'Elena',
    bio: 'Bajista y fotógrafa analógica',
    level: 'Avanzado',
    city_id: 1,
    city_name: 'Madrid',
    instruments: ['Bajo'],
    genres: ['Indie'],
    media_urls: [],
    disciplines_profile: [],
  },
};

function makeFakeFormEvent(): React.FormEvent<HTMLFormElement> {
  return {
    preventDefault: vi.fn(),
  } as unknown as React.FormEvent<HTMLFormElement>;
}

describe('useStraikExperience integración con mocks de Supabase', () => {
  beforeEach(() => {
    vi.clearAllMocks();

    mockChannelInstance.on.mockReturnValue(mockChannelInstance);
    mockChannelInstance.track.mockResolvedValue('ok');
    mockChannelInstance.untrack.mockResolvedValue('ok');
    mockChannelInstance.presenceState.mockReturnValue({});
    mockChannelInstance.subscribe.mockImplementation(
      (callback?: (status: string) => void) => {
        if (callback) {
          void Promise.resolve().then(() => callback('SUBSCRIBED'));
        }
        return mockChannelInstance;
      }
    );

    mockPlanMaybeSingle.mockResolvedValue({ data: null, error: null });
    mockPlanUpsertMaybeSingle.mockResolvedValue({ data: null, error: null });
    mockPlanUpsert.mockImplementation(() => ({
      select: vi.fn(() => ({
        maybeSingle: mockPlanUpsertMaybeSingle,
      })),
    }));
  });

  afterEach(() => {
    cleanup();
  });

  it('1. carga inicial (bootstrap) invoca init_straik_experience y get_own_straik_stage_secrets sin consultar recompensas ni planes revelados', async () => {
    const initialExp = createInitialStraikExperience(MATCH_ID);
    const onShowSnackbar = vi.fn();

    mockRpc.mockImplementation(async (fnName: string) => {
      if (fnName === 'init_straik_experience') {
        return { data: initialExp, error: null };
      }
      if (fnName === 'get_own_straik_stage_secrets') {
        return { data: [], error: null };
      }
      throw new Error(`RPC inesperada en bootstrap: ${fnName}`);
    });

    const { result, unmount } = renderHook(() =>
      useStraikExperience({
        match: baseMatch,
        currentUserId: USER_ID,
        onShowSnackbar,
      })
    );

    await waitFor(() => {
      expect(result.current.loading).toBe(false);
    });

    expect(mockRpc).toHaveBeenCalledWith('init_straik_experience', {
      p_match_id: MATCH_ID,
      p_seed: initialExp.seed,
      p_config: { version: 2, seed: initialExp.seed },
    });
    expect(mockRpc).toHaveBeenCalledWith('get_own_straik_stage_secrets', {
      p_match_id: MATCH_ID,
    });

    expect(result.current.viewedStage).toBe(1);
    expect(result.current.needsPreGamePlanSetup).toBe(true);
    expect(result.current.unlockedPartnerRewards).toBeNull();
    expect(result.current.revealedPlans).toEqual({});

    const rpcNames = mockRpc.mock.calls.map(([name]) => name);
    expect(rpcNames).not.toContain('get_straik_unlocked_profile_rewards');
    expect(rpcNames).not.toContain('reveal_straik_plan_proposals');
    expect(mockChannel).toHaveBeenCalledWith(
      `straik-experience-${MATCH_ID}`,
      expect.any(Object)
    );

    unmount();
    expect(mockChannelInstance.untrack).toHaveBeenCalled();
    expect(mockRemoveChannel).toHaveBeenCalledWith(mockChannelInstance);
  });

  it('2. handleSaveStraikPlan valida longitud mínima (<4) sin llamar a Supabase y persiste + marca listo cuando es válido', async () => {
    const initialExp = createInitialStraikExperience(MATCH_ID);
    const updatedExp: StraikExperienceRow = {
      ...initialExp,
      plan_ready_by: { [USER_ID]: true },
    };
    const savedProposal: StraikPlanProposal = {
      match_id: MATCH_ID,
      author_user_id: USER_ID,
      plan_text: 'Tomar un café y ensayar esta semana',
      is_revealed: false,
      updated_at: '2026-05-02T12:00:00.000Z',
    };
    const onShowSnackbar = vi.fn();

    mockRpc.mockImplementation(async (fnName: string) => {
      if (fnName === 'init_straik_experience') {
        return { data: initialExp, error: null };
      }
      if (fnName === 'get_own_straik_stage_secrets') {
        return { data: [], error: null };
      }
      if (fnName === 'mark_straik_plan_ready') {
        return { data: updatedExp, error: null };
      }
      throw new Error(`RPC inesperada: ${fnName}`);
    });

    mockPlanUpsertMaybeSingle.mockResolvedValue({
      data: savedProposal,
      error: null,
    });

    const { result } = renderHook(() =>
      useStraikExperience({
        match: baseMatch,
        currentUserId: USER_ID,
        onShowSnackbar,
      })
    );

    await waitFor(() => {
      expect(result.current.loading).toBe(false);
    });

    // Intento con menos de 4 caracteres
    act(() => {
      result.current.setPlanDraftText('abc');
    });

    await act(async () => {
      await result.current.handleSaveStraikPlan(makeFakeFormEvent());
    });

    expect(onShowSnackbar).toHaveBeenCalledWith(
      expect.stringMatching(/al menos 4 caracteres/i),
      'error'
    );
    expect(mockPlanUpsert).not.toHaveBeenCalled();
    expect(mockRpc).not.toHaveBeenCalledWith(
      'mark_straik_plan_ready',
      expect.anything()
    );

    // Intento con propuesta válida
    act(() => {
      result.current.setPlanDraftText('  Tomar un café y ensayar esta semana  ');
    });

    await act(async () => {
      await result.current.handleSaveStraikPlan(makeFakeFormEvent());
    });

    expect(mockPlanUpsert).toHaveBeenCalledWith(
      expect.objectContaining({
        match_id: MATCH_ID,
        author_user_id: USER_ID,
        plan_text: 'Tomar un café y ensayar esta semana',
        is_revealed: false,
      }),
      { onConflict: 'match_id,author_user_id' }
    );
    expect(mockRpc).toHaveBeenCalledWith('mark_straik_plan_ready', {
      p_match_id: MATCH_ID,
    });
    expect(result.current.ownPlanProposal).toEqual(savedProposal);
    expect(result.current.needsPreGamePlanSetup).toBe(false);
    expect(result.current.savingPlan).toBe(false);
  });

  it('3. handleStage1FinishGame llama a complete_straik_stage, desbloquea la foto favorita del compañero y libera submitting', async () => {
    const initialExp = createInitialStraikExperience(MATCH_ID);
    const finalStage1State = createInitialWordTetrisGameState(
      initialExp.seed,
      USER_ID,
      PARTNER_ID
    );
    const completedStage1Exp: StraikExperienceRow = {
      ...initialExp,
      stage_results: {
        ...initialExp.stage_results,
        '1': {
          ...initialExp.stage_results['1'],
          outcome: 'won',
          revealed: true,
          score: 300,
          summary: '¡Tablero completado!',
          game_state: finalStage1State,
          completed_at: '2026-05-02T12:15:00.000Z',
        },
      },
    };
    const partnerFavUrl = 'https://cdn.straikfail.test/elena-favorite.jpg';
    const onShowSnackbar = vi.fn();

    mockRpc.mockImplementation(async (fnName: string) => {
      if (fnName === 'init_straik_experience') {
        return { data: initialExp, error: null };
      }
      if (fnName === 'get_own_straik_stage_secrets') {
        return { data: [], error: null };
      }
      if (fnName === 'complete_straik_stage') {
        return { data: completedStage1Exp, error: null };
      }
      if (fnName === 'get_straik_unlocked_profile_rewards') {
        return {
          data: [
            {
              partner_id: PARTNER_ID,
              favorite_photo_url: partnerFavUrl,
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
        match: baseMatch,
        currentUserId: USER_ID,
        onShowSnackbar,
      })
    );

    await waitFor(() => {
      expect(result.current.loading).toBe(false);
    });

    await act(async () => {
      await result.current.handleStage1FinishGame({
        outcome: 'won',
        summary: '¡Tablero completado!',
        score: 300,
        finalGameState: finalStage1State,
      });
    });

    expect(mockRpc).toHaveBeenCalledWith('complete_straik_stage', {
      p_match_id: MATCH_ID,
      p_stage_number: 1,
      p_outcome: 'won',
      p_score: 300,
      p_summary: '¡Tablero completado!',
      p_final_state: finalStage1State,
    });
    expect(mockRpc).toHaveBeenCalledWith('get_straik_unlocked_profile_rewards', {
      p_match_id: MATCH_ID,
    });
    expect(result.current.unlockedPartnerRewards).toEqual({
      partner_id: PARTNER_ID,
      favorite_photo_url: partnerFavUrl,
      proud_photo_url: null,
      proud_photo_caption: null,
      favorite_cultural_work: null,
      external_contacts: null,
    });
    expect(result.current.submitting).toBe(false);
  });

  it('4. handleSharedChoicePhase1Submit en Etapa 4 abre playing_winner con planes bloqueados y solo los revela al completar la partida ganadora', async () => {
    const baseExp = createInitialStraikExperience(MATCH_ID);
    const initialStage4Choice = {
      ...createInitialSharedChoiceState(baseExp.seed, 4),
      phase: 'pick_two' as const,
      phase1SubmittedBy: { [PARTNER_ID]: true },
      phase2SubmittedBy: {},
    };

    const stage4ReadyExp: StraikExperienceRow = {
      ...baseExp,
      current_stage: 4,
      stage_results: {
        ...baseExp.stage_results,
        '1': { ...baseExp.stage_results['1'], outcome: 'won', revealed: true },
        '2': { ...baseExp.stage_results['2'], outcome: 'won', revealed: true },
        '3': { ...baseExp.stage_results['3'], outcome: 'won', revealed: true },
        '4': {
          ...baseExp.stage_results['4'],
          submitted_by: { [PARTNER_ID]: true },
          shared_choice_state: initialStage4Choice,
        },
      },
    };

    const playingWinnerStage4Exp: StraikExperienceRow = {
      ...stage4ReadyExp,
      stage_results: {
        ...stage4ReadyExp.stage_results,
        '4': {
          ...stage4ReadyExp.stage_results['4'],
          outcome: 'pending',
          revealed: false,
          submitted_by: {},
          shared_choice_state: {
            ...initialStage4Choice,
            phase: 'playing_winner',
            phase1SubmittedBy: { [PARTNER_ID]: true, [USER_ID]: true },
            winningGameId: 'the_impostor',
            resolutionMode: 'unique_overlap',
          },
        },
      },
    };

    const finalStage4ImpostorState = {
      ...createInitialImpostorGameState(
        deriveStageGameSeed(baseExp.seed, 4),
        USER_ID,
        PARTNER_ID
      ),
      turnStep: 'finished' as const,
      outcome: 'won' as const,
      hitsCount: 2,
    };

    const completedStage4Exp: StraikExperienceRow = {
      ...playingWinnerStage4Exp,
      stage_results: {
        ...playingWinnerStage4Exp.stage_results,
        '4': {
          ...playingWinnerStage4Exp.stage_results['4'],
          outcome: 'won',
          resolution_type: 'completed',
          revealed: true,
          score: 360,
          summary: '¡Partida de El impostor en Etapa 4 completada!',
          impostor_state: finalStage4ImpostorState,
          shared_choice_state: {
            ...playingWinnerStage4Exp.stage_results['4'].shared_choice_state!,
            phase: 'resolved',
          },
          completed_at: '2026-05-02T13:15:00.000Z',
        },
      },
    };

    const ownPlan: StraikPlanProposal = {
      match_id: MATCH_ID,
      author_user_id: USER_ID,
      plan_text: 'Jam acústica en el parque',
      is_revealed: false,
      updated_at: '2026-05-02T10:00:00.000Z',
    };
    const partnerPlan: StraikPlanProposal = {
      match_id: MATCH_ID,
      author_user_id: PARTNER_ID,
      plan_text: 'Ruta fotográfica al atardecer por el centro',
      is_revealed: true,
      updated_at: '2026-05-02T10:05:00.000Z',
    };

    const onShowSnackbar = vi.fn();
    mockPlanMaybeSingle.mockResolvedValue({ data: ownPlan, error: null });

    mockRpc.mockImplementation(async (fnName: string, params?: Record<string, unknown>) => {
      if (fnName === 'init_straik_experience') {
        return { data: stage4ReadyExp, error: null };
      }
      if (fnName === 'get_own_straik_stage_secrets') {
        return { data: [], error: null };
      }
      if (fnName === 'get_straik_unlocked_profile_rewards') {
        return {
          data: [
            {
              partner_id: PARTNER_ID,
              favorite_photo_url: 'https://cdn.straikfail.test/fav.jpg',
              proud_photo_url: 'https://cdn.straikfail.test/proud.jpg',
              proud_photo_caption: 'Concierto',
              favorite_cultural_work: { category: 'Álbum', title: 'Kind of Blue' },
              external_contacts: null,
            },
          ],
          error: null,
        };
      }
      if (fnName === 'save_straik_stage_secret') {
        return {
          data: [
            {
              match_id: MATCH_ID,
              stage_number: 4,
              user_id: USER_ID,
              secret_payload: params?.p_secret_payload,
              is_locked: Boolean(params?.p_is_locked),
              is_revealed: false,
              updated_at: '2026-05-02T12:59:00.000Z',
            },
          ],
          error: null,
        };
      }
      if (fnName === 'resolve_shared_choice_stage') {
        return { data: playingWinnerStage4Exp, error: null };
      }
      if (fnName === 'complete_straik_stage') {
        return { data: completedStage4Exp, error: null };
      }
      if (fnName === 'reveal_straik_plan_proposals') {
        return {
          data: [{ ...ownPlan, is_revealed: true }, partnerPlan],
          error: null,
        };
      }
      throw new Error(`RPC inesperada: ${fnName}`);
    });

    const { result } = renderHook(() =>
      useStraikExperience({
        match: baseMatch,
        currentUserId: USER_ID,
        onShowSnackbar,
      })
    );

    await waitFor(() => {
      expect(result.current.loading).toBe(false);
    });

    await act(async () => {
      await result.current.handleSharedChoicePhase1Submit(4, [
        'private_word_tetris',
        'the_impostor',
      ]);
    });

    expect(mockRpc).toHaveBeenCalledWith('save_straik_stage_secret', {
      p_match_id: MATCH_ID,
      p_stage_number: 4,
      p_secret_payload: {
        kind: 'stage4',
        phase: 1,
        selectedPair: ['private_word_tetris', 'the_impostor'],
      },
      p_is_locked: true,
    });
    expect(mockRpc).not.toHaveBeenCalledWith(
      'patch_straik_stage_result',
      expect.anything()
    );
    expect(mockRpc).toHaveBeenCalledWith('resolve_shared_choice_stage', {
      p_match_id: MATCH_ID,
      p_stage_number: 4,
    });

    // Tras resolver la votación, entra en playing_winner con planes AÚN BLOQUEADOS y semilla derivada de Etapa 4
    expect(
      result.current.experience?.stage_results['4'].shared_choice_state?.phase
    ).toBe('playing_winner');
    expect(result.current.experience?.stage_results['4'].revealed).toBe(false);
    expect(result.current.activePlayableGame).toBe('the_impostor');
    expect(result.current.activeImpostorState?.seed).toBe(`${baseExp.seed}:stage-4`);
    expect(mockRpc).not.toHaveBeenCalledWith(
      'reveal_straik_plan_proposals',
      expect.anything()
    );
    expect(result.current.revealedPlans).toEqual({});

    // Solo al completar la partida ganadora de Etapa 4 se revela la etapa y se desbloquean los planes
    await act(async () => {
      await result.current.handleImpostorFinishGame(4, {
        outcome: 'won',
        summary: '¡Partida de El impostor en Etapa 4 completada!',
        score: 360,
        finalGameState: finalStage4ImpostorState,
      });
    });

    expect(mockRpc).toHaveBeenCalledWith('complete_straik_stage', {
      p_match_id: MATCH_ID,
      p_stage_number: 4,
      p_outcome: 'won',
      p_score: 360,
      p_summary: '¡Partida de El impostor en Etapa 4 completada!',
      p_final_state: finalStage4ImpostorState,
    });
    expect(mockRpc).toHaveBeenCalledWith('reveal_straik_plan_proposals', {
      p_match_id: MATCH_ID,
    });

    await waitFor(() => {
      expect(result.current.revealedPlans[PARTNER_ID]?.plan_text).toBe(
        partnerPlan.plan_text
      );
      expect(result.current.revealedPlans[USER_ID]?.plan_text).toBe(
        ownPlan.plan_text
      );
    });
    expect(result.current.submitting).toBe(false);
  });

  it('5. handleAdvanceToNextStage invoca advance_straik_stage y sincroniza current_stage y viewedStage', async () => {
    const baseExp = createInitialStraikExperience(MATCH_ID);
    const stage1DoneExp: StraikExperienceRow = {
      ...baseExp,
      current_stage: 1,
      stage_results: {
        ...baseExp.stage_results,
        '1': { ...baseExp.stage_results['1'], outcome: 'won', revealed: true },
      },
    };
    const stage2ActiveExp: StraikExperienceRow = {
      ...stage1DoneExp,
      current_stage: 2,
    };
    const onShowSnackbar = vi.fn();

    mockRpc.mockImplementation(async (fnName: string) => {
      if (fnName === 'init_straik_experience') {
        return { data: stage1DoneExp, error: null };
      }
      if (fnName === 'get_own_straik_stage_secrets') {
        return { data: [], error: null };
      }
      if (fnName === 'get_straik_unlocked_profile_rewards') {
        return { data: [], error: null };
      }
      if (fnName === 'advance_straik_stage') {
        return { data: stage2ActiveExp, error: null };
      }
      if (fnName === 'save_straik_stage_secret') {
        // Sincronización automática de mano privada de Etapa 2 al entrar en Etapa 2
        return {
          data: [
            {
              match_id: MATCH_ID,
              stage_number: 2,
              user_id: USER_ID,
              secret_payload: { kind: 'stage2' },
              is_locked: false,
              is_revealed: false,
              updated_at: '2026-05-02T14:00:00.000Z',
            },
          ],
          error: null,
        };
      }
      throw new Error(`RPC inesperada: ${fnName}`);
    });

    const { result } = renderHook(() =>
      useStraikExperience({
        match: baseMatch,
        currentUserId: USER_ID,
        onShowSnackbar,
      })
    );

    await waitFor(() => {
      expect(result.current.loading).toBe(false);
    });

    expect(result.current.viewedStage).toBe(1);

    await act(async () => {
      await result.current.handleAdvanceToNextStage(1);
    });

    expect(mockRpc).toHaveBeenCalledWith('advance_straik_stage', {
      p_match_id: MATCH_ID,
      p_from_stage: 1,
    });
    expect(result.current.experience?.current_stage).toBe(2);
    expect(result.current.viewedStage).toBe(2);
    expect(result.current.submitting).toBe(false);
  });

  it('6. resiliencia ante errores de RPC en complete_straik_stage y advance_straik_stage: muestra snackbar de error, no lanza excepción y restaura submitting', async () => {
    const initialExp = createInitialStraikExperience(MATCH_ID);
    const finalStage1State = createInitialWordTetrisGameState(
      initialExp.seed,
      USER_ID,
      PARTNER_ID
    );
    const onShowSnackbar = vi.fn();

    mockRpc.mockImplementation(async (fnName: string) => {
      if (fnName === 'init_straik_experience') {
        return { data: initialExp, error: null };
      }
      if (fnName === 'get_own_straik_stage_secrets') {
        return { data: [], error: null };
      }
      if (fnName === 'complete_straik_stage') {
        return {
          data: null,
          error: { message: 'La Etapa 1 requiere ambos jugadores listos' },
        };
      }
      if (fnName === 'advance_straik_stage') {
        throw new Error('La Etapa 1 aún no está completada en servidor');
      }
      throw new Error(`RPC inesperada: ${fnName}`);
    });

    const { result } = renderHook(() =>
      useStraikExperience({
        match: baseMatch,
        currentUserId: USER_ID,
        onShowSnackbar,
      })
    );

    await waitFor(() => {
      expect(result.current.loading).toBe(false);
    });

    await expect(
      act(async () => {
        await result.current.handleStage1FinishGame({
          outcome: 'won',
          summary: 'Intento fallido',
          score: 100,
          finalGameState: finalStage1State,
        });
      })
    ).resolves.not.toThrow();

    expect(onShowSnackbar).toHaveBeenCalledWith(
      'La Etapa 1 requiere ambos jugadores listos',
      'error'
    );
    expect(result.current.submitting).toBe(false);

    await expect(
      act(async () => {
        await result.current.handleAdvanceToNextStage(1);
      })
    ).resolves.not.toThrow();

    expect(onShowSnackbar).toHaveBeenCalledWith(
      'La Etapa 1 aún no está completada en servidor',
      'error'
    );
    expect(result.current.submitting).toBe(false);
    expect(result.current.experience?.current_stage).toBe(1);
    expect(result.current.viewedStage).toBe(1);
  });

  it('7. handleStage2SubmitGuess persiste confirm_reveal y resuelve de inmediato en servidor vía resolve_association_round', async () => {
    const baseExp = createInitialStraikExperience(MATCH_ID);
    const initialAssoc = createInitialAssociationGameState(
      baseExp.seed,
      PARTNER_ID,
      USER_ID
    );
    const guessStepState = {
      ...initialAssoc,
      turnStep: 'guess_photo' as const,
      publishedClueWord: 'horizonte',
      targetCommitment: 'commit-r1',
    };
    const confirmRevealState = applyPhotoGuess(
      guessStepState,
      initialAssoc.visiblePhotoIds[0]
    );

    const stage2ActiveExp: StraikExperienceRow = {
      ...baseExp,
      current_stage: 2,
      stage_results: {
        ...baseExp.stage_results,
        '1': { ...baseExp.stage_results['1'], outcome: 'won', revealed: true },
        '2': {
          ...baseExp.stage_results['2'],
          association_state: guessStepState,
        },
      },
    };

    const patchedConfirmExp: StraikExperienceRow = {
      ...stage2ActiveExp,
      stage_results: {
        ...stage2ActiveExp.stage_results,
        '2': {
          ...stage2ActiveExp.stage_results['2'],
          association_state: confirmRevealState,
        },
      },
    };

    const resolvedRoundExp: StraikExperienceRow = {
      ...patchedConfirmExp,
      stage_results: {
        ...patchedConfirmExp.stage_results,
        '2': {
          ...patchedConfirmExp.stage_results['2'],
          association_state: {
            ...confirmRevealState,
            turnStep: 'round_summary',
            hitsCount: 1,
            completedRounds: [
              {
                roundNumber: 1,
                clueGiverId: PARTNER_ID,
                guesserId: USER_ID,
                clueWord: 'horizonte',
                targetPhotoId: initialAssoc.visiblePhotoIds[0],
                guessedPhotoId: initialAssoc.visiblePhotoIds[0],
                isHit: true,
                replacedSlotIndex: 0,
                replacementPhotoId: initialAssoc.deckPhotoIds[0],
              },
            ],
          },
        },
      },
    };

    const onShowSnackbar = vi.fn();
    mockRpc.mockImplementation(async (fnName: string) => {
      if (fnName === 'init_straik_experience') return { data: stage2ActiveExp, error: null };
      if (fnName === 'get_own_straik_stage_secrets') return { data: [], error: null };
      if (fnName === 'get_straik_unlocked_profile_rewards') return { data: [], error: null };
      if (fnName === 'save_straik_stage_secret') return { data: [], error: null };
      if (fnName === 'patch_straik_stage_result') return { data: patchedConfirmExp, error: null };
      if (fnName === 'resolve_association_round') return { data: resolvedRoundExp, error: null };
      throw new Error(`RPC inesperada: ${fnName}`);
    });

    const { result } = renderHook(() =>
      useStraikExperience({
        match: baseMatch,
        currentUserId: USER_ID,
        onShowSnackbar,
      })
    );

    await waitFor(() => expect(result.current.loading).toBe(false));

    await act(async () => {
      await result.current.handleStage2SubmitGuess(confirmRevealState);
    });

    expect(mockRpc).toHaveBeenCalledWith(
      'patch_straik_stage_result',
      expect.objectContaining({
        p_match_id: MATCH_ID,
        p_stage_number: 2,
      })
    );
    expect(mockRpc).toHaveBeenCalledWith('resolve_association_round', {
      p_match_id: MATCH_ID,
    });
    expect(
      result.current.experience?.stage_results['2'].association_state?.turnStep
    ).toBe('round_summary');
    expect(
      result.current.experience?.stage_results['2'].association_state?.hitsCount
    ).toBe(1);
    expect(result.current.submitting).toBe(false);
  });

  it('8. handleStage3SubmitAccusation persiste confirm_reveal, resuelve vía resolve_impostor_turn y desbloquea recompensa al cerrar la etapa', async () => {
    const baseExp = createInitialStraikExperience(MATCH_ID);
    const initialImp = createInitialImpostorGameState(
      baseExp.seed,
      PARTNER_ID,
      USER_ID
    );
    const turn2GuessState = {
      ...initialImp,
      turnNumber: 2 as const,
      turnStep: 'guess_character' as const,
      publishedWords: ['bruma', 'corona'] as [string, string],
      characterCommitment: 'commit-t2',
    };
    const confirmRevealState = applyImpostorCharacterGuess(
      turn2GuessState,
      initialImp.visibleCharacterIds[0]
    );

    const stage3ActiveExp: StraikExperienceRow = {
      ...baseExp,
      current_stage: 3,
      stage_results: {
        ...baseExp.stage_results,
        '1': { ...baseExp.stage_results['1'], outcome: 'won', revealed: true },
        '2': { ...baseExp.stage_results['2'], outcome: 'won', revealed: true },
        '3': {
          ...baseExp.stage_results['3'],
          impostor_state: turn2GuessState,
        },
      },
    };

    const patchedConfirmExp: StraikExperienceRow = {
      ...stage3ActiveExp,
      stage_results: {
        ...stage3ActiveExp.stage_results,
        '3': {
          ...stage3ActiveExp.stage_results['3'],
          impostor_state: confirmRevealState,
        },
      },
    };

    const closedStage3Exp: StraikExperienceRow = {
      ...patchedConfirmExp,
      stage_results: {
        ...patchedConfirmExp.stage_results,
        '3': {
          ...patchedConfirmExp.stage_results['3'],
          outcome: 'won',
          resolution_type: 'completed',
          revealed: true,
          score: 480,
          summary: '¡Doble supervivencia!',
          impostor_state: {
            ...confirmRevealState,
            turnStep: 'finished',
            outcome: 'won',
            hitsCount: 2,
          },
          completed_at: '2026-05-02T15:00:00.000Z',
        },
      },
    };

    const onShowSnackbar = vi.fn();
    mockRpc.mockImplementation(async (fnName: string) => {
      if (fnName === 'init_straik_experience') return { data: stage3ActiveExp, error: null };
      if (fnName === 'get_own_straik_stage_secrets') return { data: [], error: null };
      if (fnName === 'save_straik_stage_secret') return { data: [], error: null };
      if (fnName === 'patch_straik_stage_result') return { data: patchedConfirmExp, error: null };
      if (fnName === 'resolve_impostor_turn') return { data: closedStage3Exp, error: null };
      if (fnName === 'get_straik_unlocked_profile_rewards') {
        return {
          data: [
            {
              partner_id: PARTNER_ID,
              favorite_photo_url: 'https://cdn.straikfail.test/fav.jpg',
              proud_photo_url: 'https://cdn.straikfail.test/proud.jpg',
              proud_photo_caption: 'Concierto',
              favorite_cultural_work: { category: 'Libro', title: 'Rayuela' },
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
        match: baseMatch,
        currentUserId: USER_ID,
        onShowSnackbar,
      })
    );

    await waitFor(() => expect(result.current.loading).toBe(false));

    await act(async () => {
      await result.current.handleStage3SubmitAccusation(confirmRevealState);
    });

    expect(mockRpc).toHaveBeenCalledWith('resolve_impostor_turn', {
      p_match_id: MATCH_ID,
    });
    expect(result.current.experience?.stage_results['3'].revealed).toBe(true);
    expect(result.current.experience?.stage_results['3'].outcome).toBe('won');
    expect(
      result.current.unlockedPartnerRewards?.favorite_cultural_work?.title
    ).toBe('Rayuela');
    expect(result.current.submitting).toBe(false);
  });

  it('9. el efecto de recuperación idempotente resuelve en servidor un estado residual confirm_reveal al recargar Etapa 2', async () => {
    const baseExp = createInitialStraikExperience(MATCH_ID);
    const initialAssoc = createInitialAssociationGameState(
      baseExp.seed,
      PARTNER_ID,
      USER_ID
    );
    const residualConfirmState = applyPhotoGuess(
      {
        ...initialAssoc,
        turnStep: 'guess_photo' as const,
        publishedClueWord: 'brisa',
        targetCommitment: 'commit-r1',
      },
      initialAssoc.visiblePhotoIds[1]
    );

    const stuckExp: StraikExperienceRow = {
      ...baseExp,
      current_stage: 2,
      stage_results: {
        ...baseExp.stage_results,
        '1': { ...baseExp.stage_results['1'], outcome: 'won', revealed: true },
        '2': {
          ...baseExp.stage_results['2'],
          association_state: residualConfirmState,
        },
      },
    };

    const recoveredExp: StraikExperienceRow = {
      ...stuckExp,
      stage_results: {
        ...stuckExp.stage_results,
        '2': {
          ...stuckExp.stage_results['2'],
          association_state: {
            ...residualConfirmState,
            turnStep: 'round_summary',
            hitsCount: 1,
          },
        },
      },
    };

    mockRpc.mockImplementation(async (fnName: string) => {
      if (fnName === 'init_straik_experience') return { data: stuckExp, error: null };
      if (fnName === 'get_own_straik_stage_secrets') return { data: [], error: null };
      if (fnName === 'get_straik_unlocked_profile_rewards') return { data: [], error: null };
      if (fnName === 'save_straik_stage_secret') return { data: [], error: null };
      if (fnName === 'resolve_association_round') return { data: recoveredExp, error: null };
      throw new Error(`RPC inesperada: ${fnName}`);
    });

    const { result } = renderHook(() =>
      useStraikExperience({
        match: baseMatch,
        currentUserId: USER_ID,
        onShowSnackbar: vi.fn(),
      })
    );

    await waitFor(() => {
      expect(
        result.current.experience?.stage_results['2'].association_state?.turnStep
      ).toBe('round_summary');
    });

    const resolveCalls = mockRpc.mock.calls.filter(
      ([name]) => name === 'resolve_association_round'
    );
    expect(resolveCalls).toHaveLength(1);
  });

  it('9b. Etapa 4 cuando ambos eligen exactamente los mismos 2 juegos: abre tiebreak_one, pasa a playing_winner y revela planes solo tras terminar la partida', async () => {
    const baseExp = createInitialStraikExperience(MATCH_ID);
    const initialStage4Choice = {
      ...createInitialSharedChoiceState(baseExp.seed, 4),
      phase1SubmittedBy: { [PARTNER_ID]: true },
    };

    const stage4ReadyExp: StraikExperienceRow = {
      ...baseExp,
      current_stage: 4,
      stage_results: {
        ...baseExp.stage_results,
        '1': { ...baseExp.stage_results['1'], outcome: 'won', revealed: true },
        '2': { ...baseExp.stage_results['2'], outcome: 'won', revealed: true },
        '3': { ...baseExp.stage_results['3'], outcome: 'won', revealed: true },
        '4': {
          ...baseExp.stage_results['4'],
          submitted_by: { [PARTNER_ID]: true },
          shared_choice_state: initialStage4Choice,
        },
      },
    };

    const tiebreakStage4Exp: StraikExperienceRow = {
      ...stage4ReadyExp,
      stage_results: {
        ...stage4ReadyExp.stage_results,
        '4': {
          ...stage4ReadyExp.stage_results['4'],
          outcome: 'pending',
          revealed: false,
          submitted_by: { [PARTNER_ID]: true, [USER_ID]: true },
          shared_choice_state: {
            ...initialStage4Choice,
            phase: 'tiebreak_one',
            phase1SubmittedBy: { [PARTNER_ID]: true, [USER_ID]: true },
            phase1RevealedPairs: {
              [USER_ID]: ['private_word_tetris', 'the_impostor'],
              [PARTNER_ID]: ['private_word_tetris', 'the_impostor'],
            },
            tiedPair: ['private_word_tetris', 'the_impostor'],
            phase2SubmittedBy: {},
          },
        },
      },
    };

    const playingAfterTiebreakExp: StraikExperienceRow = {
      ...tiebreakStage4Exp,
      stage_results: {
        ...tiebreakStage4Exp.stage_results,
        '4': {
          ...tiebreakStage4Exp.stage_results['4'],
          outcome: 'pending',
          revealed: false,
          submitted_by: {},
          shared_choice_state: {
            ...tiebreakStage4Exp.stage_results['4'].shared_choice_state!,
            phase: 'playing_winner',
            phase2SubmittedBy: { [PARTNER_ID]: true, [USER_ID]: true },
            phase2RevealedPicks: {
              [USER_ID]: 'the_impostor',
              [PARTNER_ID]: 'the_impostor',
            },
            winningGameId: 'the_impostor',
            resolutionMode: 'tiebreak_unanimous',
          },
        },
      },
    };

    const resolvedAfterMatchExp: StraikExperienceRow = {
      ...playingAfterTiebreakExp,
      stage_results: {
        ...playingAfterTiebreakExp.stage_results,
        '4': {
          ...playingAfterTiebreakExp.stage_results['4'],
          outcome: 'abandoned',
          resolution_type: 'abandoned',
          revealed: true,
          score: 0,
          summary: 'Partida de Etapa 4 cerrada por acuerdo mutuo.',
          shared_choice_state: {
            ...playingAfterTiebreakExp.stage_results['4'].shared_choice_state!,
            phase: 'resolved',
          },
          completed_at: '2026-05-10T12:15:00.000Z',
        },
      },
    };

    const ownPlan: StraikPlanProposal = {
      match_id: MATCH_ID,
      author_user_id: USER_ID,
      plan_text: 'Tarde de estudio y grabación acústica',
      is_revealed: false,
      updated_at: '2026-05-10T10:00:00.000Z',
    };
    const partnerPlan: StraikPlanProposal = {
      match_id: MATCH_ID,
      author_user_id: PARTNER_ID,
      plan_text: 'Exposición de fotografía y café tranquilo',
      is_revealed: true,
      updated_at: '2026-05-10T10:05:00.000Z',
    };

    const onShowSnackbar = vi.fn();
    mockPlanMaybeSingle.mockResolvedValue({ data: ownPlan, error: null });

    let resolveCallCount = 0;
    mockRpc.mockImplementation(async (fnName: string, params?: Record<string, unknown>) => {
      if (fnName === 'init_straik_experience') {
        return { data: stage4ReadyExp, error: null };
      }
      if (fnName === 'get_own_straik_stage_secrets') {
        return { data: [], error: null };
      }
      if (fnName === 'get_straik_unlocked_profile_rewards') {
        return { data: [], error: null };
      }
      if (fnName === 'save_straik_stage_secret') {
        return {
          data: [
            {
              match_id: MATCH_ID,
              stage_number: 4,
              user_id: USER_ID,
              secret_payload: params?.p_secret_payload,
              is_locked: Boolean(params?.p_is_locked),
              is_revealed: false,
              updated_at: '2026-05-10T11:59:00.000Z',
            },
          ],
          error: null,
        };
      }
      if (fnName === 'resolve_shared_choice_stage') {
        resolveCallCount += 1;
        return {
          data: resolveCallCount === 1 ? tiebreakStage4Exp : playingAfterTiebreakExp,
          error: null,
        };
      }
      if (fnName === 'request_straik_stage_forfeit') {
        return { data: resolvedAfterMatchExp, error: null };
      }
      if (fnName === 'reveal_straik_plan_proposals') {
        return {
          data: [{ ...ownPlan, is_revealed: true }, partnerPlan],
          error: null,
        };
      }
      throw new Error(`RPC inesperada: ${fnName}`);
    });

    const { result } = renderHook(() =>
      useStraikExperience({
        match: baseMatch,
        currentUserId: USER_ID,
        onShowSnackbar,
      })
    );

    await waitFor(() => {
      expect(result.current.loading).toBe(false);
    });

    // Fase 1: ambos eligen el mismo par -> debe abrir tiebreak_one sin atascarse en pick_two
    await act(async () => {
      await result.current.handleSharedChoicePhase1Submit(4, [
        'private_word_tetris',
        'the_impostor',
      ]);
    });

    expect(
      result.current.experience?.stage_results['4'].shared_choice_state?.phase
    ).toBe('tiebreak_one');
    expect(
      result.current.experience?.stage_results['4'].shared_choice_state?.tiedPair
    ).toEqual(['private_word_tetris', 'the_impostor']);
    expect(result.current.experience?.stage_results['4'].revealed).toBe(false);
    expect(onShowSnackbar).toHaveBeenCalledWith(
      '¡Elegisteis exactamente el mismo par! Escoged 1 de esos 2 juegos para desempatar.',
      undefined
    );

    // Fase 2: enviar voto de desempate -> abre playing_winner (etapa aún NO revelada y planes bloqueados)
    await act(async () => {
      await result.current.handleSharedChoicePhase2Submit(4, 'the_impostor');
    });

    expect(
      result.current.experience?.stage_results['4'].shared_choice_state?.phase
    ).toBe('playing_winner');
    expect(
      result.current.experience?.stage_results['4'].shared_choice_state?.winningGameId
    ).toBe('the_impostor');
    expect(result.current.experience?.stage_results['4'].revealed).toBe(false);
    expect(result.current.revealedPlans).toEqual({});

    // Cerrar la partida activa de Etapa 4 (por ejemplo mediante abandono mutuo) revela Etapa 4 y desbloquea planes
    await act(async () => {
      await result.current.handleRequestStageForfeit(4, false);
    });

    expect(
      result.current.experience?.stage_results['4'].shared_choice_state?.phase
    ).toBe('resolved');
    expect(result.current.experience?.stage_results['4'].revealed).toBe(true);
    await waitFor(() => {
      expect(result.current.revealedPlans[PARTNER_ID]?.plan_text).toBe(
        partnerPlan.plan_text
      );
    });
  });

  it('10. handleStage1SavePrivateNames sincroniza con servidor tras save_straik_stage_secret sin llamar a patch_straik_stage_result', async () => {
    const initialExp = createInitialStraikExperience(MATCH_ID);
    const localNextState = {
      ...createInitialWordTetrisGameState(initialExp.seed, USER_ID, PARTNER_ID),
      namedBy: { [USER_ID]: true },
      phase: 'naming' as const,
    };

    // El servidor ya había registrado al compañero concurrentemente y al bloquear nuestro secreto promueve a `playing`
    const serverUpdatedExp: StraikExperienceRow = {
      ...initialExp,
      stage_results: {
        ...initialExp.stage_results,
        '1': {
          ...initialExp.stage_results['1'],
          submitted_by: { [PARTNER_ID]: true, [USER_ID]: true },
          game_state: {
            namedBy: { [PARTNER_ID]: true, [USER_ID]: true },
            phase: 'playing',
          } as unknown as ReturnType<typeof createInitialWordTetrisGameState>,
        },
      },
    };

    const pieceNames = {
      p0: 'Sol',
      p1: 'Luna',
      p2: 'Estrella',
    };
    let secretSaved = false;
    const onShowSnackbar = vi.fn();

    mockRpc.mockImplementation(async (fnName: string) => {
      if (fnName === 'init_straik_experience') {
        return { data: secretSaved ? serverUpdatedExp : initialExp, error: null };
      }
      if (fnName === 'get_own_straik_stage_secrets') {
        return {
          data: secretSaved
            ? [
                {
                  match_id: MATCH_ID,
                  stage_number: 1,
                  user_id: USER_ID,
                  secret_payload: { kind: 'stage1', pieceNames },
                  is_locked: true,
                  is_revealed: false,
                  updated_at: '2026-05-02T12:00:00.000Z',
                },
              ]
            : [],
          error: null,
        };
      }
      if (fnName === 'save_straik_stage_secret') {
        secretSaved = true;
        return {
          data: {
            match_id: MATCH_ID,
            stage_number: 1,
            user_id: USER_ID,
            secret_payload: { kind: 'stage1', pieceNames },
            is_locked: true,
            is_revealed: false,
            updated_at: '2026-05-02T12:00:00.000Z',
          },
          error: null,
        };
      }
      throw new Error(`RPC inesperada: ${fnName}`);
    });

    const { result } = renderHook(() =>
      useStraikExperience({
        match: baseMatch,
        currentUserId: USER_ID,
        onShowSnackbar,
      })
    );

    await waitFor(() => {
      expect(result.current.loading).toBe(false);
    });

    await act(async () => {
      await result.current.handleStage1SavePrivateNames(
        pieceNames,
        localNextState
      );
    });

    expect(mockRpc).toHaveBeenCalledWith('save_straik_stage_secret', {
      p_match_id: MATCH_ID,
      p_stage_number: 1,
      p_secret_payload: { kind: 'stage1', pieceNames },
      p_is_locked: true,
    });
    expect(mockRpc).not.toHaveBeenCalledWith(
      'patch_straik_stage_result',
      expect.anything()
    );
    expect(result.current.stage1GameState?.phase).toBe('playing');
    expect(result.current.stage1GameState?.namedBy).toEqual({
      [PARTNER_ID]: true,
      [USER_ID]: true,
    });
    expect(result.current.stage1GameState?.pieceIds).toHaveLength(3);
    expect(onShowSnackbar).toHaveBeenCalledWith(
      '¡Ambos habéis nombrado las piezas! Comienza la partida sobre el tablero validado.'
    );
  });

  it('11. deriveStageGameSeed mantiene semilla base en Etapas 1-3 y deriva semillas distintas en Etapas 4 y 5', () => {
    const baseSeed = 'SF-1234ABCD';
    expect(deriveStageGameSeed(baseSeed, 1)).toBe(baseSeed);
    expect(deriveStageGameSeed(baseSeed, 2)).toBe(baseSeed);
    expect(deriveStageGameSeed(baseSeed, 3)).toBe(baseSeed);
    expect(deriveStageGameSeed(baseSeed, 4)).toBe(`${baseSeed}:stage-4`);
    expect(deriveStageGameSeed(baseSeed, 5)).toBe(`${baseSeed}:stage-5`);

    const s2 = createInitialAssociationGameState(
      deriveStageGameSeed(baseSeed, 2),
      USER_ID,
      PARTNER_ID
    );
    const s4 = createInitialAssociationGameState(
      deriveStageGameSeed(baseSeed, 4),
      USER_ID,
      PARTNER_ID
    );
    const s5 = createInitialAssociationGameState(
      deriveStageGameSeed(baseSeed, 5),
      USER_ID,
      PARTNER_ID
    );

    expect(s4.visiblePhotoIds).not.toEqual(s2.visiblePhotoIds);
    expect(s5.visiblePhotoIds).not.toEqual(s4.visiblePhotoIds);
  });
});
