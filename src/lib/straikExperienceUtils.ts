import { supabase } from './supabase';
import { hashStringToUint32 } from './randomUtils';
import {
  StraikDeterministicConfig,
  StraikExperienceRow,
  StraikPlanProposal,
  StraikPrivateSecretPayload,
  StraikPrivateSecretRecord,
  StraikStageMetadata,
  StraikStageNumber,
  StraikStageOutcome,
  StraikStageResult,
  StraikStageResultsMap,
} from '../types/straikExperience';

export const STRAIK_STAGE_NUMBERS: readonly StraikStageNumber[] = [
  1, 2, 3, 4, 5,
];

export const STRAIK_STAGES: readonly StraikStageMetadata[] = [
  {
    number: 1,
    id: 'private_word_tetris',
    title: 'Piezas y palabras',
    shortTitle: 'Piezas y palabras',
    category: 'Minijuego',
    subtitle:
      'Bautiza en privado tus piezas antes de encajarlas en la rejilla compartida.',
    privacyRule:
      'Tus nombres secretos permanecerán ocultos hasta que completéis esta etapa.',
    rewardTitle: 'Foto favorita desbloqueada',
    rewardDescription:
      'Revela la foto favorita guardada en el perfil permanente tras completar la Etapa 1.',
  },
  {
    number: 2,
    id: 'image_word_association',
    title: 'Asociación de imágenes y palabras',
    shortTitle: 'Asociación visual',
    category: 'Minijuego',
    subtitle:
      '6 rondas con fotografías históricas reales: señala una foto usando 1 de tus 3 palabras secretas y alternad papeles.',
    privacyRule:
      'Tus 3 palabras secretas y la fotografía que debes señalar nunca se revelan a tu Straik antes de su turno.',
    rewardTitle: 'Foto de logro personal desbloqueada',
    rewardDescription:
      'Revela la fotografía de orgullo, actuación, viaje o experiencia destacada tras la Etapa 2.',
  },
  {
    number: 3,
    id: 'the_impostor',
    title: 'El impostor',
    shortTitle: 'El impostor',
    category: 'Minijuego',
    subtitle:
      'Entre 10 figuras reconocibles se esconde el personaje que quiere matar al otro. Elige 2 de 7 palabras para avisarle e intercambiad papeles.',
    privacyRule:
      'Tu personaje secreto y tus 7 palabras aleatorias nunca se muestran a tu Straik hasta que corresponda en su turno.',
    rewardTitle: 'Obra cultural favorita desbloqueada',
    rewardDescription:
      'Revela la canción, videojuego, película o libro favorito del perfil tras la Etapa 3.',
  },
  {
    number: 4,
    id: 'first_shared_choice',
    title: 'Primera elección compartida',
    shortTitle: '1.ª elección',
    category: 'Elección compartida',
    subtitle:
      'Elegid en secreto 2 de los 3 minijuegos (con desempate si coincidís en el mismo par) y completad una nueva partida del minijuego ganador.',
    privacyRule:
      'Tus 2 juegos elegidos, tu voto de desempate y los datos secretos de la partida permanecen ocultos hasta completar la etapa.',
    rewardTitle: 'Propuesta de plan personalizada',
    rewardDescription:
      'Desbloquea el plan específico que cada uno propuso para quedar en este Straik.',
  },
  {
    number: 5,
    id: 'second_shared_choice',
    title: 'Segunda elección compartida',
    shortTitle: '2.ª elección',
    category: 'Elección compartida',
    subtitle:
      'Segunda votación secreta de 2 de los 3 minijuegos y partida final del juego ganador para cerrar la experiencia.',
    privacyRule:
      'Tu elección y los datos secretos de la partida final se mantienen privados hasta completar la Etapa 5.',
    rewardTitle: 'Contactos externos desbloqueados',
    rewardDescription:
      'Cierra las 5 etapas revelando vuestros enlaces y canales de contacto externos para continuar fuera de la app.',
  },
];

export const STRAIK_PLAN_SUGGESTIONS: readonly string[] = [
  'Tomar un café y charlar sobre nuestros proyectos y aficiones',
  'Quedar para una sesión musical, jam o concierto esta semana',
  'Hacer una ruta al aire libre, deporte o plan activo en la ciudad',
  'Visitar una exposición, taller creativo o tarde de juegos de mesa',
];

/**
 * Genera una semilla determinista compartida a partir del `match_id`.
 */
export function deriveStraikSeed(matchId: string): string {
  const hashHex = hashStringToUint32(`straikfail:${matchId}`)
    .toString(16)
    .padStart(8, '0');
  return `SF-${hashHex.toUpperCase()}`;
}

/**
 * Deriva la semilla de partida para cada etapa:
 * - Etapas 1, 2 y 3 conservan exactamente `baseSeed` (compatibilidad determinista total).
 * - Etapas 4 y 5 derivan una semilla independiente (`${baseSeed}:stage-${stageNumber}`)
 *   para que el minijuego ganador nunca repita tableros, fotografías ni personajes previos.
 */
export function deriveStageGameSeed(
  baseSeed: string,
  stageNumber: StraikStageNumber
): string {
  return stageNumber <= 3 ? baseSeed : `${baseSeed}:stage-${stageNumber}`;
}

export function createEmptyStageResults(): StraikStageResultsMap {
  const makeEmpty = (stage: StraikStageNumber): StraikStageResult => ({
    stage,
    outcome: 'pending',
    submitted_by: {},
    revealed: false,
    score: 0,
    summary: null,
    completed_at: null,
  });

  return {
    '1': makeEmpty(1),
    '2': makeEmpty(2),
    '3': makeEmpty(3),
    '4': makeEmpty(4),
    '5': makeEmpty(5),
  };
}

export function createInitialStraikExperience(
  matchId: string
): StraikExperienceRow {
  const seed = deriveStraikSeed(matchId);
  const now = new Date().toISOString();
  return {
    match_id: matchId,
    seed,
    config: { version: 2, seed },
    current_stage: 1,
    status: 'active',
    stage_results: createEmptyStageResults(),
    unlocked_rewards: [],
    plan_ready_by: {},
    created_at: now,
    updated_at: now,
  };
}

export function normalizeStraikExperience(
  raw: Partial<StraikExperienceRow> | null | undefined,
  matchId: string
): StraikExperienceRow {
  const fallback = createInitialStraikExperience(matchId);
  if (!raw) return fallback;

  const seed =
    typeof raw.seed === 'string' && raw.seed.trim() ? raw.seed : fallback.seed;
  const config: StraikDeterministicConfig =
    raw.config &&
    typeof raw.config === 'object' &&
    typeof raw.config.version === 'number'
      ? {
          seed:
            typeof raw.config.seed === 'string' && raw.config.seed.trim()
              ? raw.config.seed
              : seed,
          version: raw.config.version,
        }
      : { version: 2, seed };

  const stageResults = createEmptyStageResults();
  if (raw.stage_results && typeof raw.stage_results === 'object') {
    STRAIK_STAGE_NUMBERS.forEach((num) => {
      const key = `${num}` as `${StraikStageNumber}`;
      const incoming = raw.stage_results?.[key];
      if (incoming && typeof incoming === 'object') {
        const normalizedOutcome =
          incoming.outcome === 'won' ||
          incoming.outcome === 'lost' ||
          incoming.outcome === 'abandoned'
            ? incoming.outcome
            : 'pending';
        const normalizedResolutionType =
          incoming.resolution_type === 'completed' ||
          incoming.resolution_type === 'defeat' ||
          incoming.resolution_type === 'abandoned'
            ? incoming.resolution_type
            : normalizedOutcome === 'won'
            ? 'completed'
            : normalizedOutcome === 'lost'
            ? 'defeat'
            : normalizedOutcome === 'abandoned'
            ? 'abandoned'
            : undefined;
        stageResults[key] = {
          stage: num,
          outcome: normalizedOutcome,
          ...(normalizedResolutionType
            ? { resolution_type: normalizedResolutionType }
            : {}),
          submitted_by:
            incoming.submitted_by && typeof incoming.submitted_by === 'object'
              ? incoming.submitted_by
              : {},
          forfeit_requested_by:
            incoming.forfeit_requested_by &&
            typeof incoming.forfeit_requested_by === 'object'
              ? incoming.forfeit_requested_by
              : {},
          ...(Array.isArray(incoming.abandoned_by)
            ? {
                abandoned_by: incoming.abandoned_by.filter(
                  (id): id is string => typeof id === 'string'
                ),
              }
            : {}),
          revealed: Boolean(incoming.revealed),
          score: typeof incoming.score === 'number' ? incoming.score : 0,
          summary: typeof incoming.summary === 'string' ? incoming.summary : null,
          ...(incoming.revealed && incoming.revealed_secrets
            ? { revealed_secrets: incoming.revealed_secrets }
            : {}),
          ...(incoming.game_state && typeof incoming.game_state === 'object'
            ? { game_state: incoming.game_state }
            : {}),
          ...(incoming.association_state &&
          typeof incoming.association_state === 'object'
            ? { association_state: incoming.association_state }
            : {}),
          ...(incoming.impostor_state &&
          typeof incoming.impostor_state === 'object'
            ? { impostor_state: incoming.impostor_state }
            : {}),
          ...(incoming.shared_choice_state &&
          typeof incoming.shared_choice_state === 'object'
            ? { shared_choice_state: incoming.shared_choice_state }
            : {}),
          completed_at:
            typeof incoming.completed_at === 'string'
              ? incoming.completed_at
              : null,
        };
      }
    });
  }

  const rawStage = Number(raw.current_stage);
  const currentStage: StraikStageNumber =
    rawStage >= 1 && rawStage <= 5 ? (rawStage as StraikStageNumber) : 1;

  return {
    match_id: matchId,
    seed,
    config,
    current_stage: currentStage,
    status: raw.status === 'completed' ? 'completed' : 'active',
    stage_results: stageResults,
    unlocked_rewards: Array.isArray(raw.unlocked_rewards)
      ? raw.unlocked_rewards
      : [],
    plan_ready_by:
      raw.plan_ready_by && typeof raw.plan_ready_by === 'object'
        ? raw.plan_ready_by
        : {},
    created_at:
      typeof raw.created_at === 'string' ? raw.created_at : fallback.created_at,
    updated_at:
      typeof raw.updated_at === 'string' ? raw.updated_at : fallback.updated_at,
  };
}

export function getStageMetadata(stage: StraikStageNumber): StraikStageMetadata {
  return STRAIK_STAGES[stage - 1];
}

// ============================================================================
// PERSISTENCIA REMOTA EN SUPABASE (FUENTE ÚNICA DE VERDAD CON RLS ESTRICTA)
// ============================================================================

export interface LoadExperienceResult {
  experience: StraikExperienceRow;
  ownSecrets: Partial<Record<StraikStageNumber, StraikPrivateSecretRecord>>;
}

export async function loadOrCreateStraikExperience(
  matchId: string,
  _userId: string
): Promise<LoadExperienceResult> {
  const initial = createInitialStraikExperience(matchId);

  const [expRes, secretsRes] = await Promise.all([
    supabase.rpc('init_straik_experience', {
      p_match_id: matchId,
      p_seed: initial.seed,
      p_config: { version: 2, seed: initial.seed },
    }),
    supabase.rpc('get_own_straik_stage_secrets', {
      p_match_id: matchId,
    }),
  ]);

  if (expRes.error) {
    throw expRes.error;
  }
  if (secretsRes.error) {
    throw secretsRes.error;
  }

  const experience = normalizeStraikExperience(
    (expRes.data as Partial<StraikExperienceRow> | null) ?? initial,
    matchId
  );

  const ownSecrets: Partial<
    Record<StraikStageNumber, StraikPrivateSecretRecord>
  > = {};

  if (Array.isArray(secretsRes.data)) {
    (secretsRes.data as StraikPrivateSecretRecord[]).forEach((row) => {
      if (row.stage_number >= 1 && row.stage_number <= 5) {
        ownSecrets[row.stage_number] = row;
      }
    });
  }

  return {
    experience,
    ownSecrets,
  };
}

export async function savePrivateStageSecret(
  matchId: string,
  stageNumber: StraikStageNumber,
  userId: string,
  payload: StraikPrivateSecretPayload,
  isLocked: boolean
): Promise<StraikPrivateSecretRecord> {
  const now = new Date().toISOString();
  const { data, error } = await supabase.rpc('save_straik_stage_secret', {
    p_match_id: matchId,
    p_stage_number: stageNumber,
    p_secret_payload: payload,
    p_is_locked: isLocked,
  });

  if (error) {
    throw error;
  }

  const row = Array.isArray(data)
    ? (data[0] as StraikPrivateSecretRecord | undefined)
    : (data as StraikPrivateSecretRecord | null);

  return (
    row ?? {
      match_id: matchId,
      stage_number: stageNumber,
      user_id: userId,
      secret_payload: payload,
      is_locked: isLocked,
      is_revealed: false,
      updated_at: now,
    }
  );
}

/**
 * Marca de forma atómica `plan_ready_by[auth.uid()] = true` en `public.straik_experiences`
 * verificando en servidor que el llamante haya guardado primero su propuesta de plan.
 */
export async function markStraikPlanReady(
  matchId: string
): Promise<StraikExperienceRow> {
  const { data, error } = await supabase.rpc('mark_straik_plan_ready', {
    p_match_id: matchId,
  });

  if (error) {
    throw error;
  }

  return normalizeStraikExperience(
    data as Partial<StraikExperienceRow> | null,
    matchId
  );
}

/**
 * Actualiza únicamente el estado en curso de la etapa activa en PostgreSQL.
 * El servidor bloquea cualquier intento de forzar `revealed = true`, asignar
 * resultados/recompensas o cerrar la etapa fuera de `complete_straik_stage` /
 * `resolve_shared_choice_stage`.
 */
export async function patchStraikStageResult(
  matchId: string,
  stageNumber: StraikStageNumber,
  stageResult: StraikStageResult
): Promise<StraikExperienceRow> {
  const { data, error } = await supabase.rpc('patch_straik_stage_result', {
    p_match_id: matchId,
    p_stage_number: stageNumber,
    p_stage_result: stageResult,
  });

  if (error) {
    throw error;
  }

  return normalizeStraikExperience(
    data as Partial<StraikExperienceRow> | null,
    matchId
  );
}

/**
 * Finaliza y revela en servidor las Etapas 1 a 5 tras validar orden secuencial
 * y participación real de ambos jugadores, descifrando los secretos y otorgando
 * la recompensa correspondiente desde PostgreSQL.
 */
export async function completeStraikStage(
  matchId: string,
  stageNumber: StraikStageNumber,
  params: {
    outcome: Exclude<StraikStageOutcome, 'pending'>;
    score: number;
    summary: string;
    finalState: unknown;
  }
): Promise<StraikExperienceRow> {
  const { data, error } = await supabase.rpc('complete_straik_stage', {
    p_match_id: matchId,
    p_stage_number: stageNumber,
    p_outcome: params.outcome,
    p_score: params.score,
    p_summary: params.summary,
    p_final_state: params.finalState,
  });

  if (error) {
    throw error;
  }

  return normalizeStraikExperience(
    data as Partial<StraikExperienceRow> | null,
    matchId
  );
}

/**
 * Solicita, cancela o confirma el cierre por abandono consensuado de una partida activa (Etapas 1 a 5).
 * Solo finaliza la etapa cuando ambos participantes confirman en servidor (`outcome = 'abandoned'`).
 */
export async function requestStraikStageForfeit(
  matchId: string,
  stageNumber: StraikStageNumber,
  cancel = false
): Promise<StraikExperienceRow> {
  const { data, error } = await supabase.rpc('request_straik_stage_forfeit', {
    p_match_id: matchId,
    p_stage_number: stageNumber,
    p_cancel: cancel,
  });

  if (error) {
    throw error;
  }

  return normalizeStraikExperience(
    data as Partial<StraikExperienceRow> | null,
    matchId
  );
}

/**
 * Resuelve de forma 100% autoritativa en servidor las Etapas 4 y 5
 * (intersección 2 de 3, desempate reproducible, revelación de planes en Etapa 4
 * y cierre `status = 'completed'` en Etapa 5).
 */
export async function resolveSharedChoiceStage(
  matchId: string,
  stageNumber: 4 | 5
): Promise<StraikExperienceRow> {
  const { data, error } = await supabase.rpc('resolve_shared_choice_stage', {
    p_match_id: matchId,
    p_stage_number: stageNumber,
  });

  if (error) {
    throw error;
  }

  return normalizeStraikExperience(
    data as Partial<StraikExperienceRow> | null,
    matchId
  );
}

/**
 * Avanza `current_stage` (o cierra `status = 'completed'` en Etapa 5) de forma
 * estrictamente secuencial tras verificar la finalización de la etapa en servidor.
 */
export async function advanceStraikStage(
  matchId: string,
  fromStage: StraikStageNumber
): Promise<StraikExperienceRow> {
  const { data, error } = await supabase.rpc('advance_straik_stage', {
    p_match_id: matchId,
    p_from_stage: fromStage,
  });

  if (error) {
    throw error;
  }

  return normalizeStraikExperience(
    data as Partial<StraikExperienceRow> | null,
    matchId
  );
}

/**
 * Resuelve de forma autoritativa y asíncrona en servidor la ronda actual de la Etapa 2
 * descifrando el objetivo secreto del emisor y, si es la última ronda, cerrando la etapa.
 */
export async function resolveAssociationRoundOnServer(
  matchId: string
): Promise<StraikExperienceRow> {
  const { data, error } = await supabase.rpc('resolve_association_round', {
    p_match_id: matchId,
  });

  if (error) {
    throw error;
  }

  return normalizeStraikExperience(
    data as Partial<StraikExperienceRow> | null,
    matchId
  );
}

/**
 * Resuelve de forma autoritativa y asíncrona en servidor el turno actual de la Etapa 3
 * descifrando el personaje asesino secreto del emisor y, si es el último turno, cerrando la etapa.
 */
export async function resolveImpostorTurnOnServer(
  matchId: string
): Promise<StraikExperienceRow> {
  const { data, error } = await supabase.rpc('resolve_impostor_turn', {
    p_match_id: matchId,
  });

  if (error) {
    throw error;
  }

  return normalizeStraikExperience(
    data as Partial<StraikExperienceRow> | null,
    matchId
  );
}

// ============================================================================
// PROPUESTA DE PLAN PERSONALIZADA POR STRAIK (match_id, author_user_id)
// ============================================================================

export async function loadOwnStraikPlanProposal(
  matchId: string,
  authorUserId: string
): Promise<StraikPlanProposal | null> {
  const { data, error } = await supabase
    .from('straik_plan_proposals')
    .select('match_id, author_user_id, plan_text, is_revealed, updated_at')
    .eq('match_id', matchId)
    .eq('author_user_id', authorUserId)
    .maybeSingle();

  if (error) {
    throw error;
  }

  if (!data) {
    return null;
  }

  return {
    match_id: String(data.match_id),
    author_user_id: String(data.author_user_id),
    plan_text: String(data.plan_text || '').trim(),
    is_revealed: Boolean(data.is_revealed),
    updated_at: String(data.updated_at || new Date().toISOString()),
  };
}

export async function saveStraikPlanProposal(
  matchId: string,
  authorUserId: string,
  planText: string
): Promise<StraikPlanProposal> {
  const trimmed = planText.trim().slice(0, 240);
  const now = new Date().toISOString();

  const { data, error } = await supabase
    .from('straik_plan_proposals')
    .upsert(
      {
        match_id: matchId,
        author_user_id: authorUserId,
        plan_text: trimmed,
        is_revealed: false,
        updated_at: now,
      },
      { onConflict: 'match_id,author_user_id' }
    )
    .select('match_id, author_user_id, plan_text, is_revealed, updated_at')
    .maybeSingle();

  if (error) {
    throw error;
  }

  return data
    ? {
        match_id: String(data.match_id),
        author_user_id: String(data.author_user_id),
        plan_text: String(data.plan_text || trimmed).trim(),
        is_revealed: Boolean(data.is_revealed),
        updated_at: String(data.updated_at || now),
      }
    : {
        match_id: matchId,
        author_user_id: authorUserId,
        plan_text: trimmed,
        is_revealed: false,
        updated_at: now,
      };
}

/**
 * Desbloquea y lee las propuestas personalizadas de plan de ambos participantes para un Straik concreto
 * (únicamente cuando la Etapa 4 se ha resuelto).
 */
export async function fetchRevealedStraikPlans(
  matchId: string,
  ownPlan?: StraikPlanProposal | null
): Promise<Record<string, StraikPlanProposal>> {
  const map: Record<string, StraikPlanProposal> = {};
  if (ownPlan?.plan_text) {
    map[ownPlan.author_user_id] = {
      ...ownPlan,
      is_revealed: true,
    };
  }

  const { data, error } = await supabase.rpc('reveal_straik_plan_proposals', {
    p_match_id: matchId,
  });

  if (error) {
    throw error;
  }

  if (Array.isArray(data)) {
    (data as StraikPlanProposal[]).forEach((row) => {
      if (row.author_user_id && row.plan_text) {
        map[row.author_user_id] = {
          match_id: String(row.match_id || matchId),
          author_user_id: String(row.author_user_id),
          plan_text: String(row.plan_text).trim(),
          is_revealed: Boolean(row.is_revealed),
          updated_at: String(row.updated_at || new Date().toISOString()),
        };
      }
    });
  }

  return map;
}
