import { supabase } from './supabase';
import { MatchRecord } from '../types/models';
import {
  AssociationCardTemplate,
  ImpostorRoundTemplate,
  SharedChoiceOption,
  Stage1PrivateSecret,
  Stage2PrivateSecret,
  Stage3PrivateSecret,
  Stage4PrivateSecret,
  Stage5PrivateSecret,
  StraikDeterministicConfig,
  StraikExperienceRow,
  StraikPlanProposal,
  StraikPrivateSecretPayload,
  StraikPrivateSecretRecord,
  StraikReward,
  StraikStageMetadata,
  StraikStageNumber,
  StraikStageOutcome,
  StraikStageResult,
  StraikStageResultsMap,
  TetrisPieceTemplate,
} from '../types/straikExperience';

export const STRAIK_STAGE_NUMBERS: readonly StraikStageNumber[] = [
  1, 2, 3, 4, 5,
];

export const STRAIK_STAGES: readonly StraikStageMetadata[] = [
  {
    number: 1,
    id: 'private_word_tetris',
    title: 'Tetris de palabras privadas',
    shortTitle: 'Tetris privado',
    category: 'Minijuego',
    subtitle:
      'Bautiza en privado tus piezas antes de encajarlas en la rejilla compartida.',
    privacyRule:
      'Los nombres privados de tus piezas permanecen cifrados en tu vista hasta revelar la etapa.',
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
      'Elegid en secreto 2 de los 3 minijuegos. Si coincidís en un único juego, ese queda elegido; si elegís el mismo par exacto, pasaréis al desempate.',
    privacyRule:
      'Tus 2 juegos elegidos (y tu voto de desempate si aplica) permanecen ocultos hasta que ambos confirméis.',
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
      'Segunda votación secreta de 2 de los 3 minijuegos (con el mismo desempate si coincidís en el mismo par) para cerrar la experiencia.',
    privacyRule:
      'Tu elección final se mantiene privada hasta la revelación simultánea.',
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
 * Hash FNV-1a 32-bit determinista para derivar semillas reproducibles desde `match_id`.
 */
function hashStringToUint32(input: string): number {
  let hash = 0x811c9dc5;
  for (let i = 0; i < input.length; i++) {
    hash ^= input.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193);
  }
  return hash >>> 0;
}

/**
 * Generador pseudoaleatorio determinista Mulberry32.
 */
function createMulberry32(seedInt: number): () => number {
  let state = seedInt >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function deterministicShuffle<T>(items: readonly T[], rng: () => number): T[] {
  const copy = [...items];
  for (let i = copy.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [copy[i], copy[j]] = [copy[j], copy[i]];
  }
  return copy;
}

const TETRIS_PIECE_POOL: readonly Omit<TetrisPieceTemplate, 'targetColumn'>[] = [
  {
    id: 'piece-pulse',
    shape: 'I',
    colorHex: '#00E5FF',
    promptHint: 'Una palabra que defina tu energía',
  },
  {
    id: 'piece-ritual',
    shape: 'T',
    colorHex: '#FF007F',
    promptHint: 'Una sensación que buscas en un plan compartido',
  },
  {
    id: 'piece-flow',
    shape: 'L',
    colorHex: '#38BDF8',
    promptHint: 'Un detalle o actividad que te engancha',
  },
  {
    id: 'piece-spark',
    shape: 'O',
    colorHex: '#F472B6',
    promptHint: 'Una palabra secreta para romper el hielo',
  },
  {
    id: 'piece-twist',
    shape: 'Z',
    colorHex: '#22D3EE',
    promptHint: 'Un giro inesperado que te haría reír',
  },
];

const ASSOCIATION_CARD_POOL: readonly AssociationCardTemplate[] = [
  {
    id: 'card-neon-night',
    title: 'Luces de madrugada 02:00 AM',
    visualTag: 'Neón frío · ciudad en calma · instante previo a empezar',
    palette: ['#00E5FF', '#1E1B4B'],
    wordOptions: ['Hipnótico', 'Crudo', 'Nocturno', 'Eléctrico'],
  },
  {
    id: 'card-full-energy',
    title: 'Adrenalina al máximo',
    visualTag: 'Pulso acelerado · movimiento constante · energía pura',
    palette: ['#FF007F', '#3B0764'],
    wordOptions: ['Impulso', 'Pulso', 'Catarsis', 'Intensidad'],
  },
  {
    id: 'card-after-rain',
    title: 'Calma tras la lluvia',
    visualTag: 'Aire limpio · tierra húmeda · conversación cercana',
    palette: ['#06B6D4', '#0F172A'],
    wordOptions: ['Íntimo', 'Sereno', 'Brisa', 'Raíz'],
  },
  {
    id: 'card-rooftop-sunset',
    title: 'Azotea al atardecer',
    visualTag: 'Horizonte urbano · cielo abierto · improvisación',
    palette: ['#EC4899', '#1E293B'],
    wordOptions: ['Libertad', 'Ritmo', 'Horizonte', 'Chispa'],
  },
  {
    id: 'card-vintage-loop',
    title: 'Recuerdo en bucle',
    visualTag: 'Luz cálida · detalle analógico · instante repetido',
    palette: ['#38BDF8', '#311042'],
    wordOptions: ['Nostalgia', 'Ritual', 'Bucle', 'Cercanía'],
  },
];

const IMPOSTOR_ROUND_POOL: readonly ImpostorRoundTemplate[] = [
  {
    topic: 'Primer encuentro improvisado',
    innocentRole: 'Quedada espontánea en una plaza al atardecer',
    impostorRole: 'Escapada secreta sin avisar a nadie',
    cluePrompts: [
      'Describe en una frase corta cómo empieza el primer minuto.',
      'Menciona qué nunca puede faltar en ese momento.',
    ],
    suspectOptions: [
      'Creo que mi Straik es el impostor',
      'Sospecho que yo soy el impostor',
      'Ambos encajamos en la misma escena',
    ],
  },
  {
    topic: 'Reto creativo o deportivo en pareja',
    innocentRole: 'Sesión compartida con reglas claras desde el inicio',
    impostorRole: 'Improvisación total cambiando las normas sobre la marcha',
    cluePrompts: [
      'Escribe una pista breve sobre la energía del momento.',
      '¿Qué detalle delataría tu forma de participar?',
    ],
    suspectOptions: [
      'Creo que mi Straik es el impostor',
      'Sospecho que yo soy el impostor',
      'Ambos encajamos en la misma escena',
    ],
  },
  {
    topic: 'Ritual antes de empezar',
    innocentRole: 'Preparar todo con calma y marcar el ritmo',
    impostorRole: 'Cambiar el plan cinco minutos antes de salir',
    cluePrompts: [
      'Da una pista sobre el ambiente antes de empezar.',
      'Di una palabra clave que resuma ese ritual.',
    ],
    suspectOptions: [
      'Creo que mi Straik es el impostor',
      'Sospecho que yo soy el impostor',
      'Ambos encajamos en la misma escena',
    ],
  },
];

const STAGE4_OPTIONS: readonly SharedChoiceOption[] = [
  {
    id: 'sesion-improvisada',
    title: 'Sesión improvisada de 60 min',
    description: 'Quedar sin guion rígido y probar vuestra disciplina en común desde el minuto uno.',
    vibeTag: 'Espontáneo',
  },
  {
    id: 'intercambio-ideas',
    title: 'Intercambio de ideas y retos',
    description: 'Compartir una propuesta breve y darle una vuelta creativa antes de quedar.',
    vibeTag: 'Laboratorio',
  },
  {
    id: 'reto-compartido',
    title: 'Reto compartido por equipos',
    description: 'Elegir una actividad clásica y llevarla a vuestro propio terreno.',
    vibeTag: 'Complicidad',
  },
  {
    id: 'plan-tranquilo',
    title: 'Plan tranquilo sin artificios',
    description: 'Conversación real, ritmo pausado y cero presiones para comprobar afinidad.',
    vibeTag: 'Orgánico',
  },
];

const STAGE5_OPTIONS: readonly SharedChoiceOption[] = [
  {
    id: 'quedar-esta-semana',
    title: 'Poner fecha real esta semana',
    description: 'Elegir día, hora y lugar para llevar vuestra afinidad fuera de la pantalla.',
    vibeTag: 'Acción directa',
  },
  {
    id: 'proyecto-breve',
    title: 'Lanzar un mini reto de 1 día',
    description: 'Cerrar una primera actividad concreta para descubrir cómo encajáis.',
    vibeTag: 'En marcha',
  },
  {
    id: 'cafe-y-planes',
    title: 'Café y lluvia de planes',
    description: 'Compartir intereses, horarios y objetivos antes de organizar la primera sesión.',
    vibeTag: 'Estrategia',
  },
  {
    id: 'evento-abierto',
    title: 'Apuntarse a una actividad abierta',
    description: 'Un plan con ambiente compartido para estrenar vuestra conexión.',
    vibeTag: 'En directo',
  },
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
 * Genera la configuración determinista de las 5 etapas a partir de una semilla compartida.
 * Ambos participantes obtienen exactamente las mismas piezas, tarjetas, rondas y opciones.
 */
export function buildDeterministicStraikConfig(
  matchId: string,
  explicitSeed?: string
): StraikDeterministicConfig {
  const seed = explicitSeed || deriveStraikSeed(matchId);
  const rng = createMulberry32(hashStringToUint32(seed));

  const shuffledPieces = deterministicShuffle(TETRIS_PIECE_POOL, rng)
    .slice(0, 4)
    .map((piece, idx) => ({
      ...piece,
      targetColumn: (idx + Math.floor(rng() * 4)) % 4,
    }));

  const shuffledCards = deterministicShuffle(ASSOCIATION_CARD_POOL, rng).slice(
    0,
    3
  );

  const impostorIndex = Math.floor(rng() * IMPOSTOR_ROUND_POOL.length);
  const impostorRound = IMPOSTOR_ROUND_POOL[impostorIndex];
  const impostorSlotParity: 0 | 1 = rng() < 0.5 ? 0 : 1;

  const stage4Options = deterministicShuffle(STAGE4_OPTIONS, rng);
  const stage5Options = deterministicShuffle(STAGE5_OPTIONS, rng);

  return {
    seed,
    version: 1,
    stage1: {
      pieces: shuffledPieces,
      targetLines: 3,
    },
    stage2: {
      cards: shuffledCards,
      minMatchesToWin: 2,
    },
    stage3: {
      round: impostorRound,
      impostorSlotParity,
    },
    stage4: {
      prompt: '¿Cómo queréis inaugurar la química creativa de este Straik?',
      options: stage4Options,
    },
    stage5: {
      prompt: '¿Cuál debería ser el primer paso real después de este recorrido?',
      options: stage5Options,
    },
  };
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
    config: buildDeterministicStraikConfig(matchId, seed),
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
  const config =
    raw.config && raw.config.stage1 && raw.config.stage5
      ? raw.config
      : buildDeterministicStraikConfig(matchId, seed);

  const stageResults = createEmptyStageResults();
  if (raw.stage_results && typeof raw.stage_results === 'object') {
    STRAIK_STAGE_NUMBERS.forEach((num) => {
      const key = `${num}` as `${StraikStageNumber}`;
      const incoming = raw.stage_results?.[key];
      if (incoming && typeof incoming === 'object') {
        stageResults[key] = {
          stage: num,
          outcome:
            incoming.outcome === 'won' || incoming.outcome === 'lost'
              ? incoming.outcome
              : 'pending',
          submitted_by:
            incoming.submitted_by && typeof incoming.submitted_by === 'object'
              ? incoming.submitted_by
              : {},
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

/**
 * Resuelve de forma estrictamente privada el rol del jugador actual en la Etapa 3 ("El impostor").
 * Nunca expone el rol del compañero en la UI antes de la revelación.
 */
export function resolveOwnImpostorAssignment(
  match: MatchRecord,
  config: StraikDeterministicConfig,
  currentUserId: string
): { assignedRole: 'innocent' | 'impostor'; secretCharacter: string } {
  const playerSlot: 0 | 1 = match.user1_id === currentUserId ? 0 : 1;
  const isImpostor = playerSlot === config.stage3.impostorSlotParity;
  return {
    assignedRole: isImpostor ? 'impostor' : 'innocent',
    secretCharacter: isImpostor
      ? config.stage3.round.impostorRole
      : config.stage3.round.innocentRole,
  };
}

export function getStageMetadata(stage: StraikStageNumber): StraikStageMetadata {
  return STRAIK_STAGES[stage - 1];
}

export function buildStageReward(
  stage: StraikStageNumber,
  outcome: Exclude<StraikStageOutcome, 'pending'>
): StraikReward {
  const meta = getStageMetadata(stage);
  const now = new Date().toISOString();

  if (outcome === 'won') {
    return {
      id: `reward-stage-${stage}-win`,
      stage,
      title: meta.rewardTitle,
      description: meta.rewardDescription,
      tier: 'win',
      unlocked_at: now,
    };
  }

  return {
    id: `reward-stage-${stage}-resilience`,
    stage,
    title: `Pulso Libre · Etapa ${stage}`,
    description:
      'Aunque no hubo victoria en esta ronda, la conexión siguió adelante sin frenarse.',
    tier: 'resilience',
    unlocked_at: now,
  };
}

export function mergeReward(
  existing: readonly StraikReward[],
  reward: StraikReward
): StraikReward[] {
  const filtered = existing.filter((item) => item.stage !== reward.stage);
  return [...filtered, reward].sort((a, b) => a.stage - b.stage);
}

/**
 * Evalúa el resultado de una etapa a partir de los secretos revelados de ambos jugadores
 * (o de un único jugador si se resuelve anticipadamente o se registra derrota voluntaria).
 */
export function evaluateRevealedStage(
  stage: StraikStageNumber,
  config: StraikDeterministicConfig,
  secretsByUser: Record<string, StraikPrivateSecretPayload>,
  forcedOutcome?: Exclude<StraikStageOutcome, 'pending'>
): {
  outcome: Exclude<StraikStageOutcome, 'pending'>;
  score: number;
  summary: string;
} {
  const entries = Object.values(secretsByUser);

  if (forcedOutcome === 'lost') {
    return {
      outcome: 'lost',
      score: 0,
      summary:
        'Ronda cerrada como derrota táctica. El recorrido sigue desbloqueado para avanzar.',
    };
  }

  if (stage === 1) {
    const s1List = entries.filter(
      (p): p is Stage1PrivateSecret => p.kind === 'stage1'
    );
    const totalLines = s1List.reduce((acc, p) => acc + (p.linesCleared || 0), 0);
    const allCompleted =
      s1List.length > 0 &&
      s1List.every(
        (p) => p.boardCompleted && p.linesCleared >= config.stage1.targetLines
      );
    const outcome: 'won' | 'lost' = allCompleted ? 'won' : 'lost';
    return {
      outcome,
      score: totalLines * 100,
      summary: allCompleted
        ? `¡Tablero completado! Se encajaron ${totalLines} líneas y se revelaron vuestras palabras privadas.`
        : `Se completaron ${totalLines} líneas en el tablero. No se alcanzó el objetivo completo, pero ya podéis pasar a la Etapa 2.`,
    };
  }

  if (stage === 2) {
    const s2List = entries.filter(
      (p): p is Stage2PrivateSecret => p.kind === 'stage2'
    );
    if (s2List.length >= 2) {
      let matchesCount = 0;
      config.stage2.cards.forEach((card) => {
        const w1 = s2List[0].associations[card.id];
        const w2 = s2List[1].associations[card.id];
        if (w1 && w2 && w1 === w2) {
          matchesCount += 1;
        }
      });
      const won = matchesCount >= config.stage2.minMatchesToWin;
      return {
        outcome: won ? 'won' : 'lost',
        score: matchesCount * 150,
        summary: won
          ? `¡Conexión confirmada! Coincidisteis en ${matchesCount} de ${config.stage2.cards.length} escenas.`
          : `Coincidisteis en ${matchesCount} de ${config.stage2.cards.length} escenas. Diferentes miradas, pero la etapa avanza sin bloqueo.`,
      };
    }

    const soloCount = Object.keys(s2List[0]?.associations || {}).length;
    const won = soloCount >= config.stage2.cards.length;
    return {
      outcome: won ? 'won' : 'lost',
      score: soloCount * 100,
      summary: won
        ? 'Asociaciones registradas y reveladas. Listos para descubrir al impostor.'
        : 'Ronda cerrada parcialmente. Puedes avanzar directamente a la Etapa 3.',
    };
  }

  if (stage === 3) {
    const s3List = entries.filter(
      (p): p is Stage3PrivateSecret => p.kind === 'stage3'
    );
    if (s3List.length >= 2) {
      const correctVotes = s3List.filter((item) => {
        if (item.assignedRole === 'innocent') {
          return item.suspectedImpostor === 'partner';
        }
        return item.suspectedImpostor === 'self';
      }).length;
      const won = correctVotes >= 1;
      return {
        outcome: won ? 'won' : 'lost',
        score: correctVotes * 200,
        summary: won
          ? `¡Impostor desenmascarado! ${correctVotes} de 2 lecturas dieron en el clavo sobre el rol secreto.`
          : 'El impostor logró camuflarse esta vez. Derrota registrada, pero ya tenéis abierta la Etapa 4.',
      };
    }

    const solo = s3List[0];
    const soloCorrect =
      solo &&
      ((solo.assignedRole === 'innocent' &&
        solo.suspectedImpostor === 'partner') ||
        (solo.assignedRole === 'impostor' && solo.suspectedImpostor === 'self'));
    return {
      outcome: soloCorrect ? 'won' : 'lost',
      score: soloCorrect ? 180 : 0,
      summary: soloCorrect
        ? 'Buena lectura del rol secreto. Etapa resuelta y paso abierto a las elecciones compartidas.'
        : 'El impostor escapó sin ser detectado. Sin bloqueo: pasad a la Etapa 4.',
    };
  }

  if (stage === 4 || stage === 5) {
    const choiceList = entries.filter(
      (p): p is Stage4PrivateSecret | Stage5PrivateSecret =>
        p.kind === `stage${stage}`
    );
    const options =
      stage === 4 ? config.stage4.options : config.stage5.options;
    const labelOf = (optId?: string) =>
      optId ? options.find((o) => o.id === optId)?.title || optId : '—';

    if (choiceList.length >= 2) {
      const opt0 = choiceList[0].selectedOptionId;
      const opt1 = choiceList[1].selectedOptionId;
      const aligned = Boolean(opt0) && opt0 === opt1;
      return {
        outcome: aligned ? 'won' : 'lost',
        score: aligned ? 300 : 100,
        summary: aligned
          ? `¡Elección unánime! Ambos elegisteis "${labelOf(opt0)}".`
          : `Caminos complementarios: "${labelOf(opt0)}" y "${labelOf(opt1)}".`,
      };
    }

    const chosen = choiceList[0]?.selectedOptionId;
    return {
      outcome: chosen ? 'won' : 'lost',
      score: chosen ? 150 : 0,
      summary: chosen
        ? `Elección registrada: "${labelOf(chosen)}".`
        : 'Elección cerrada sin coincidencia. Podéis continuar sin bloqueo.',
    };
  }

  return {
    outcome: 'lost',
    score: 0,
    summary: 'Etapa cerrada.',
  };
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
  userId: string
): Promise<LoadExperienceResult> {
  const [expRes, secretsRes] = await Promise.all([
    supabase
      .from('straik_experiences')
      .select('*')
      .eq('match_id', matchId)
      .maybeSingle(),
    supabase
      .from('straik_stage_secrets')
      .select('*')
      .eq('match_id', matchId)
      .eq('user_id', userId),
  ]);

  if (expRes.error) {
    throw expRes.error;
  }
  if (secretsRes.error) {
    throw secretsRes.error;
  }

  let experience: StraikExperienceRow;
  if (expRes.data) {
    experience = normalizeStraikExperience(
      expRes.data as Partial<StraikExperienceRow>,
      matchId
    );
  } else {
    const initial = createInitialStraikExperience(matchId);
    const { data: inserted, error: insertError } = await supabase
      .from('straik_experiences')
      .upsert(
        {
          match_id: initial.match_id,
          seed: initial.seed,
          config: initial.config,
          current_stage: initial.current_stage,
          status: initial.status,
          stage_results: initial.stage_results,
          unlocked_rewards: initial.unlocked_rewards,
          plan_ready_by: initial.plan_ready_by || {},
        },
        { onConflict: 'match_id', ignoreDuplicates: true }
      )
      .select('*')
      .maybeSingle();

    if (insertError) {
      throw insertError;
    }

    if (inserted) {
      experience = normalizeStraikExperience(
        inserted as Partial<StraikExperienceRow>,
        matchId
      );
    } else {
      // Si el otro jugador insertó en paralelo, leemos la fila canónica recién creada
      const { data: refetched, error: refetchError } = await supabase
        .from('straik_experiences')
        .select('*')
        .eq('match_id', matchId)
        .maybeSingle();

      if (refetchError) {
        throw refetchError;
      }

      experience = normalizeStraikExperience(
        (refetched as Partial<StraikExperienceRow> | null) ?? initial,
        matchId
      );
    }
  }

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
  const { data, error } = await supabase
    .from('straik_stage_secrets')
    .upsert(
      {
        match_id: matchId,
        stage_number: stageNumber,
        user_id: userId,
        secret_payload: payload,
        is_locked: isLocked,
        is_revealed: false,
        updated_at: now,
      },
      { onConflict: 'match_id,stage_number,user_id' }
    )
    .select('*')
    .maybeSingle();

  if (error) {
    throw error;
  }

  return (
    (data as StraikPrivateSecretRecord | null) ?? {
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
 * sin sobrescribir cambios concurrentes del otro jugador ni de las etapas.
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
 * Fusiona de forma atómica (con bloqueo FOR UPDATE en PostgreSQL) únicamente el resultado
 * de una etapa concreta, su recompensa opcional y el cierre al completar la Etapa 5,
 * preservando `plan_ready_by`, otras etapas y envíos simultáneos del otro jugador.
 */
export async function patchStraikStageResult(
  matchId: string,
  stageNumber: StraikStageNumber,
  stageResult: StraikStageResult,
  options?: {
    reward?: StraikReward | null;
    markCompleted?: boolean;
  }
): Promise<StraikExperienceRow> {
  const { data, error } = await supabase.rpc('patch_straik_stage_result', {
    p_match_id: matchId,
    p_stage_number: stageNumber,
    p_stage_result: stageResult,
    p_reward: options?.reward ?? null,
    p_mark_completed: Boolean(options?.markCompleted),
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
 * Avanza `current_stage` (o cierra `status = 'completed'` en Etapa 5) de forma atómica y monótona.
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
 * Solicita a PostgreSQL revelar los secretos de la etapa (vía RPC `reveal_straik_stage` con RLS estricta)
 * y devuelve únicamente los secretos autorizados una vez desbloqueada la revelación.
 */
export async function fetchRevealedSecretsForStage(
  matchId: string,
  stageNumber: StraikStageNumber,
  allowPartial: boolean,
  ownSecret?: StraikPrivateSecretRecord | null
): Promise<Record<string, StraikPrivateSecretPayload>> {
  const result: Record<string, StraikPrivateSecretPayload> = {};
  if (ownSecret?.secret_payload) {
    result[ownSecret.user_id] = ownSecret.secret_payload;
  }

  const { data, error } = await supabase.rpc('reveal_straik_stage', {
    p_match_id: matchId,
    p_stage_number: stageNumber,
    p_allow_partial: allowPartial,
  });

  if (error) {
    throw error;
  }

  if (Array.isArray(data)) {
    (
      data as Array<{
        user_id: string;
        secret_payload: StraikPrivateSecretPayload;
        is_revealed: boolean;
      }>
    ).forEach((row) => {
      if (row.user_id && row.secret_payload && row.is_revealed) {
        result[row.user_id] = row.secret_payload;
      }
    });
  }

  return result;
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
