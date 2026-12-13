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

const SHARED_STORAGE_PREFIX = 'straik_exp_shared_v1:';
const PRIVATE_STORAGE_PREFIX = 'straik_exp_private_v1:';
const PLAN_STORAGE_PREFIX = 'straik_plan_v1:';

interface SupabaseLikeError {
  code?: string;
  message?: string;
}

export function isExperienceSchemaMissingError(
  error: SupabaseLikeError | null | undefined
): boolean {
  if (!error) return false;
  const msg = (error.message || '').toLowerCase();
  return (
    error.code === '42P01' ||
    error.code === 'PGRST205' ||
    error.code === 'PGRST202' ||
    error.code === '42883' ||
    msg.includes('could not find the table') ||
    msg.includes('could not find the function') ||
    (msg.includes('relation') && msg.includes('does not exist')) ||
    (msg.includes('function') && msg.includes('does not exist'))
  );
}

export function isMissingColumnError(
  error: SupabaseLikeError | null | undefined
): boolean {
  if (!error) return false;
  const msg = (error.message || '').toLowerCase();
  return (
    error.code === '42703' ||
    error.code === 'PGRST204' ||
    (msg.includes('column') && msg.includes('does not exist')) ||
    msg.includes('could not find the')
  );
}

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
    id: 'piece-synth',
    shape: 'I',
    colorHex: '#00E5FF',
    promptHint: 'Una palabra que defina tu sonido base',
  },
  {
    id: 'piece-pulse',
    shape: 'T',
    colorHex: '#FF007F',
    promptHint: 'Una sensación que buscas en un ensayo',
  },
  {
    id: 'piece-groove',
    shape: 'L',
    colorHex: '#38BDF8',
    promptHint: 'Un instrumento o textura que te hipnotiza',
  },
  {
    id: 'piece-hook',
    shape: 'O',
    colorHex: '#F472B6',
    promptHint: 'Una palabra secreta para el estribillo',
  },
  {
    id: 'piece-drop',
    shape: 'Z',
    colorHex: '#22D3EE',
    promptHint: 'Un giro inesperado en directo',
  },
];

const ASSOCIATION_CARD_POOL: readonly AssociationCardTemplate[] = [
  {
    id: 'card-neon-studio',
    title: 'Cabina Neón 02:00 AM',
    visualTag: 'Sinte analógico · luz fría · silencio previo al REC',
    palette: ['#00E5FF', '#1E1B4B'],
    wordOptions: ['Hipnótico', 'Crudo', 'Nocturno', 'Eléctrico'],
  },
  {
    id: 'card-garage-amp',
    title: 'Amplificador al 11',
    visualTag: 'Válvulas calientes · cables trenzados · energía pura',
    palette: ['#FF007F', '#3B0764'],
    wordOptions: ['Distorsión', 'Pulso', 'Catarsis', 'Sudor'],
  },
  {
    id: 'card-rain-acoustic',
    title: 'Acústica tras la lluvia',
    visualTag: 'Cuerdas limpias · madera húmeda · voz cercana',
    palette: ['#06B6D4', '#0F172A'],
    wordOptions: ['Íntimo', 'Melancolía', 'Brisa', 'Raíz'],
  },
  {
    id: 'card-rooftop-jam',
    title: 'Azotea al atardecer',
    visualTag: 'Horizonte urbano · percusión viva · improvisación',
    palette: ['#EC4899', '#1E293B'],
    wordOptions: ['Libertad', 'Groove', 'Horizonte', 'Chispa'],
  },
  {
    id: 'card-vinyl-loop',
    title: 'Vinilo en bucle',
    visualTag: 'Aguja girando · crujido cálido · sample en loop',
    palette: ['#38BDF8', '#311042'],
    wordOptions: ['Nostalgia', 'Ritual', 'Loop', 'Terciopelo'],
  },
];

const IMPOSTOR_ROUND_POOL: readonly ImpostorRoundTemplate[] = [
  {
    topic: 'Escena de festival en directo',
    innocentRole: 'Prueba de sonido en escenario principal',
    impostorRole: 'Improvisación callejera en el metro',
    cluePrompts: [
      'Describe en una frase corta cómo suena el primer minuto.',
      'Menciona qué nunca puede faltar en ese momento.',
    ],
    suspectOptions: [
      'Creo que mi Straik es el impostor',
      'Sospecho que yo soy el impostor',
      'Ambos encajamos en la misma escena',
    ],
  },
  {
    topic: 'Grabación de un primer single',
    innocentRole: 'Toma única en directo con toda la banda',
    impostorRole: 'Producción electrónica nocturna con auriculares',
    cluePrompts: [
      'Escribe una pista breve sobre la energía de la sala.',
      '¿Qué detalle delataría tu método de trabajo?',
    ],
    suspectOptions: [
      'Creo que mi Straik es el impostor',
      'Sospecho que yo soy el impostor',
      'Ambos encajamos en la misma escena',
    ],
  },
  {
    topic: 'Ritual antes de tocar',
    innocentRole: 'Afinar en círculo y marcar el tempo',
    impostorRole: 'Cambiar el setlist cinco minutos antes',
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
    id: 'jam-improvisada',
    title: 'Jam improvisada de 60 min',
    description: 'Enchufar instrumentos, marcar un pulso y dejar que salgan riffs sin guion.',
    vibeTag: 'Espontáneo',
  },
  {
    id: 'intercambio-maquetas',
    title: 'Intercambio de maquetas y stems',
    description: 'Compartir una idea cruda de 30 segundos y remezclarla antes de verse.',
    vibeTag: 'Laboratorio',
  },
  {
    id: 'version-reimaginada',
    title: 'Reinterpretar un clásico',
    description: 'Tomar un tema conocido y llevarlo al terreno sonoro de ambos.',
    vibeTag: 'Complicidad',
  },
  {
    id: 'sesion-acustica',
    title: 'Sesión acústica minimalista',
    description: 'Voz, armonía limpia y cero artificios para probar química real.',
    vibeTag: 'Orgánico',
  },
];

const STAGE5_OPTIONS: readonly SharedChoiceOption[] = [
  {
    id: 'reservar-local',
    title: 'Reservar local de ensayo esta semana',
    description: 'Poner fecha real y probar tres ideas en sala.',
    vibeTag: 'Acción directa',
  },
  {
    id: 'grabar-demo',
    title: 'Grabar una demo corta de 1 minuto',
    description: 'Cerrar un loop o estribillo conjunto para escuchar cómo empastáis.',
    vibeTag: 'Estudio',
  },
  {
    id: 'cafe-referencias',
    title: 'Quedada con playlist de referencias',
    description: 'Compartir influencias, equipo y objetivos antes de enchufar amplis.',
    vibeTag: 'Estrategia',
  },
  {
    id: 'open-mic',
    title: 'Preparar un tema para micro abierto',
    description: 'Un objetivo concreto con público para estrenar la conexión.',
    vibeTag: 'Escenario',
  },
];

/**
 * Genera una semilla determinista compartida a partir del `match_id`.
 */
export function deriveStraikSeed(matchId: string): string {
  const hashHex = hashStringToUint32(`straikfailmusik:${matchId}`)
    .toString(16)
    .padStart(8, '0');
  return `SFM-${hashHex.toUpperCase()}`;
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
          ? `¡Sinestesia confirmada! Coincidisteis en ${matchesCount} de ${config.stage2.cards.length} escenas sonoras.`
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
// RESPALDO LOCAL SINCRONIZADO POR match_id Y user_id (SIN MEZCLAR SECRETOS)
// ============================================================================

export function readLocalSharedExperience(
  matchId: string
): StraikExperienceRow | null {
  try {
    const raw = window.localStorage.getItem(
      `${SHARED_STORAGE_PREFIX}${matchId}`
    );
    if (!raw) return null;
    return normalizeStraikExperience(JSON.parse(raw), matchId);
  } catch {
    return null;
  }
}

export function writeLocalSharedExperience(exp: StraikExperienceRow): void {
  try {
    window.localStorage.setItem(
      `${SHARED_STORAGE_PREFIX}${exp.match_id}`,
      JSON.stringify(exp)
    );
  } catch {
    // Ignorar límites de almacenamiento local
  }
}

export function readLocalPrivateSecrets(
  matchId: string,
  userId: string
): Partial<Record<StraikStageNumber, StraikPrivateSecretRecord>> {
  try {
    const raw = window.localStorage.getItem(
      `${PRIVATE_STORAGE_PREFIX}${matchId}:${userId}`
    );
    if (!raw) return {};
    const parsed = JSON.parse(raw) as Partial<
      Record<StraikStageNumber, StraikPrivateSecretRecord>
    >;
    return parsed && typeof parsed === 'object' ? parsed : {};
  } catch {
    return {};
  }
}

export function writeLocalPrivateSecret(
  record: StraikPrivateSecretRecord
): void {
  try {
    const current = readLocalPrivateSecrets(record.match_id, record.user_id);
    current[record.stage_number] = record;
    window.localStorage.setItem(
      `${PRIVATE_STORAGE_PREFIX}${record.match_id}:${record.user_id}`,
      JSON.stringify(current)
    );
  } catch {
    // Ignorar límites de almacenamiento local
  }
}

export function readLocalStraikPlan(
  matchId: string,
  authorUserId: string
): StraikPlanProposal | null {
  try {
    const raw = window.localStorage.getItem(
      `${PLAN_STORAGE_PREFIX}${matchId}:${authorUserId}`
    );
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<StraikPlanProposal>;
    if (
      typeof parsed.plan_text !== 'string' ||
      !parsed.plan_text.trim()
    ) {
      return null;
    }
    return {
      match_id: matchId,
      author_user_id: authorUserId,
      plan_text: parsed.plan_text.trim(),
      is_revealed: Boolean(parsed.is_revealed),
      updated_at:
        typeof parsed.updated_at === 'string'
          ? parsed.updated_at
          : new Date().toISOString(),
    };
  } catch {
    return null;
  }
}

export function writeLocalStraikPlan(proposal: StraikPlanProposal): void {
  try {
    window.localStorage.setItem(
      `${PLAN_STORAGE_PREFIX}${proposal.match_id}:${proposal.author_user_id}`,
      JSON.stringify(proposal)
    );
  } catch {
    // Ignorar límites de almacenamiento local
  }
}

export function clearLocalStraikExperience(
  matchId: string,
  userId?: string | null
): void {
  try {
    window.localStorage.removeItem(`${SHARED_STORAGE_PREFIX}${matchId}`);
    if (userId) {
      window.localStorage.removeItem(
        `${PRIVATE_STORAGE_PREFIX}${matchId}:${userId}`
      );
      window.localStorage.removeItem(
        `${PLAN_STORAGE_PREFIX}${matchId}:${userId}`
      );
    }
  } catch {
    // Ignorar errores de storage
  }
}

// ============================================================================
// PERSISTENCIA REMOTA EN SUPABASE (CON RESPALDO LOCAL Y PRIVACIDAD ESTRICTA)
// ============================================================================

export interface LoadExperienceResult {
  experience: StraikExperienceRow;
  ownSecrets: Partial<Record<StraikStageNumber, StraikPrivateSecretRecord>>;
  usingLocalFallback: boolean;
}

export async function loadOrCreateStraikExperience(
  matchId: string,
  userId: string
): Promise<LoadExperienceResult> {
  const localShared = readLocalSharedExperience(matchId);
  const localSecrets = readLocalPrivateSecrets(matchId, userId);

  try {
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

    if (
      isExperienceSchemaMissingError(expRes.error) ||
      isExperienceSchemaMissingError(secretsRes.error)
    ) {
      const fallback = localShared || createInitialStraikExperience(matchId);
      writeLocalSharedExperience(fallback);
      return {
        experience: fallback,
        ownSecrets: localSecrets,
        usingLocalFallback: true,
      };
    }

    if (expRes.error) {
      throw expRes.error;
    }

    let experience: StraikExperienceRow;
    if (expRes.data) {
      experience = normalizeStraikExperience(
        expRes.data as Partial<StraikExperienceRow>,
        matchId
      );
    } else {
      const initial = localShared || createInitialStraikExperience(matchId);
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
          },
          { onConflict: 'match_id', ignoreDuplicates: true }
        )
        .select('*')
        .maybeSingle();

      if (insertError && isExperienceSchemaMissingError(insertError)) {
        writeLocalSharedExperience(initial);
        return {
          experience: initial,
          ownSecrets: localSecrets,
          usingLocalFallback: true,
        };
      }

      if (inserted) {
        experience = normalizeStraikExperience(
          inserted as Partial<StraikExperienceRow>,
          matchId
        );
      } else {
        // Si el otro jugador insertó en paralelo, leemos la fila canónica recién creada
        const { data: refetched } = await supabase
          .from('straik_experiences')
          .select('*')
          .eq('match_id', matchId)
          .maybeSingle();
        experience = normalizeStraikExperience(
          (refetched as Partial<StraikExperienceRow> | null) ?? initial,
          matchId
        );
      }
    }

    const ownSecrets: Partial<
      Record<StraikStageNumber, StraikPrivateSecretRecord>
    > = { ...localSecrets };

    if (!secretsRes.error && Array.isArray(secretsRes.data)) {
      (secretsRes.data as StraikPrivateSecretRecord[]).forEach((row) => {
        if (row.stage_number >= 1 && row.stage_number <= 5) {
          ownSecrets[row.stage_number] = row;
          writeLocalPrivateSecret(row);
        }
      });
    }

    writeLocalSharedExperience(experience);
    return {
      experience,
      ownSecrets,
      usingLocalFallback: false,
    };
  } catch {
    const fallback = localShared || createInitialStraikExperience(matchId);
    writeLocalSharedExperience(fallback);
    return {
      experience: fallback,
      ownSecrets: localSecrets,
      usingLocalFallback: true,
    };
  }
}

export async function savePrivateStageSecret(
  matchId: string,
  stageNumber: StraikStageNumber,
  userId: string,
  payload: StraikPrivateSecretPayload,
  isLocked: boolean
): Promise<{ record: StraikPrivateSecretRecord; syncedRemotely: boolean }> {
  const now = new Date().toISOString();
  const record: StraikPrivateSecretRecord = {
    match_id: matchId,
    stage_number: stageNumber,
    user_id: userId,
    secret_payload: payload,
    is_locked: isLocked,
    is_revealed: false,
    updated_at: now,
  };

  writeLocalPrivateSecret(record);

  try {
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
      if (isExperienceSchemaMissingError(error)) {
        return { record, syncedRemotely: false };
      }
      throw error;
    }

    const persisted = (data as StraikPrivateSecretRecord | null) ?? record;
    writeLocalPrivateSecret(persisted);
    return { record: persisted, syncedRemotely: true };
  } catch {
    return { record, syncedRemotely: false };
  }
}

export async function persistSharedStraikExperience(
  experience: StraikExperienceRow
): Promise<{ experience: StraikExperienceRow; syncedRemotely: boolean }> {
  const updated: StraikExperienceRow = {
    ...experience,
    updated_at: new Date().toISOString(),
  };

  writeLocalSharedExperience(updated);

  try {
    const upsertRow: Record<string, unknown> = {
      match_id: updated.match_id,
      seed: updated.seed,
      config: updated.config,
      current_stage: updated.current_stage,
      status: updated.status,
      stage_results: updated.stage_results,
      unlocked_rewards: updated.unlocked_rewards,
      plan_ready_by: updated.plan_ready_by || {},
      updated_at: updated.updated_at,
    };

    let { data, error } = await supabase
      .from('straik_experiences')
      .upsert(upsertRow, { onConflict: 'match_id' })
      .select('*')
      .maybeSingle();

    if (error && isMissingColumnError(error)) {
      const legacyRow = { ...upsertRow };
      delete legacyRow.plan_ready_by;
      const retry = await supabase
        .from('straik_experiences')
        .upsert(legacyRow, { onConflict: 'match_id' })
        .select('*')
        .maybeSingle();
      data = retry.data;
      error = retry.error;
    }

    if (error) {
      if (isExperienceSchemaMissingError(error)) {
        return { experience: updated, syncedRemotely: false };
      }
      throw error;
    }

    const normalized = normalizeStraikExperience(
      (data as Partial<StraikExperienceRow> | null) ?? updated,
      updated.match_id
    );
    const merged: StraikExperienceRow = {
      ...normalized,
      plan_ready_by: {
        ...(updated.plan_ready_by || {}),
        ...(normalized.plan_ready_by || {}),
      },
    };
    writeLocalSharedExperience(merged);
    return { experience: merged, syncedRemotely: true };
  } catch {
    return { experience: updated, syncedRemotely: false };
  }
}

/**
 * Solicita a PostgreSQL revelar los secretos de la etapa (vía RPC `reveal_straik_stage` con RLS estricta)
 * y devuelve únicamente los secretos autorizados una vez desbloqueada la revelación.
 */
export async function fetchRevealedSecretsForStage(
  matchId: string,
  stageNumber: StraikStageNumber,
  allowPartial: boolean,
  ownLocalSecret?: StraikPrivateSecretRecord | null
): Promise<Record<string, StraikPrivateSecretPayload>> {
  const result: Record<string, StraikPrivateSecretPayload> = {};
  if (ownLocalSecret?.secret_payload) {
    result[ownLocalSecret.user_id] = ownLocalSecret.secret_payload;
  }

  try {
    const { data, error } = await supabase.rpc('reveal_straik_stage', {
      p_match_id: matchId,
      p_stage_number: stageNumber,
      p_allow_partial: allowPartial,
    });

    if (error || !Array.isArray(data)) {
      return result;
    }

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

    return result;
  } catch {
    return result;
  }
}

// ============================================================================
// PROPUESTA DE PLAN PERSONALIZADA POR STRAIK (match_id, author_user_id)
// ============================================================================

export async function loadOwnStraikPlanProposal(
  matchId: string,
  authorUserId: string
): Promise<{ proposal: StraikPlanProposal | null; usingLocalFallback: boolean }> {
  const localPlan = readLocalStraikPlan(matchId, authorUserId);

  try {
    const { data, error } = await supabase
      .from('straik_plan_proposals')
      .select('match_id, author_user_id, plan_text, is_revealed, updated_at')
      .eq('match_id', matchId)
      .eq('author_user_id', authorUserId)
      .maybeSingle();

    if (error) {
      if (isExperienceSchemaMissingError(error)) {
        return { proposal: localPlan, usingLocalFallback: true };
      }
      throw error;
    }

    if (data) {
      const normalized: StraikPlanProposal = {
        match_id: String(data.match_id),
        author_user_id: String(data.author_user_id),
        plan_text: String(data.plan_text || '').trim(),
        is_revealed: Boolean(data.is_revealed),
        updated_at: String(data.updated_at || new Date().toISOString()),
      };
      writeLocalStraikPlan(normalized);
      return { proposal: normalized, usingLocalFallback: false };
    }

    return { proposal: localPlan, usingLocalFallback: false };
  } catch {
    return { proposal: localPlan, usingLocalFallback: true };
  }
}

export async function saveStraikPlanProposal(
  matchId: string,
  authorUserId: string,
  planText: string
): Promise<{ proposal: StraikPlanProposal; syncedRemotely: boolean }> {
  const trimmed = planText.trim().slice(0, 240);
  const now = new Date().toISOString();
  const localRecord: StraikPlanProposal = {
    match_id: matchId,
    author_user_id: authorUserId,
    plan_text: trimmed,
    is_revealed: false,
    updated_at: now,
  };

  // Siempre guardar estrictamente bajo (match_id, author_user_id) sin afectar a otros Straiks
  writeLocalStraikPlan(localRecord);

  try {
    const { data, error } = await supabase
      .from('straik_plan_proposals')
      .upsert(
        {
          match_id: matchId,
          author_user_id: authorUserId,
          plan_text: trimmed,
          updated_at: now,
        },
        { onConflict: 'match_id,author_user_id' }
      )
      .select('match_id, author_user_id, plan_text, is_revealed, updated_at')
      .maybeSingle();

    if (error) {
      if (isExperienceSchemaMissingError(error)) {
        return { proposal: localRecord, syncedRemotely: false };
      }
      throw error;
    }

    const persisted: StraikPlanProposal = data
      ? {
          match_id: String(data.match_id),
          author_user_id: String(data.author_user_id),
          plan_text: String(data.plan_text || trimmed).trim(),
          is_revealed: Boolean(data.is_revealed),
          updated_at: String(data.updated_at || now),
        }
      : localRecord;

    writeLocalStraikPlan(persisted);
    return { proposal: persisted, syncedRemotely: true };
  } catch {
    return { proposal: localRecord, syncedRemotely: false };
  }
}

/**
 * Desbloquea y lee las propuestas personalizadas de plan de ambos participantes para un Straik concreto
 * (únicamente cuando la Etapa 4 se ha resuelto).
 */
export async function fetchRevealedStraikPlans(
  matchId: string,
  ownLocalPlan?: StraikPlanProposal | null
): Promise<Record<string, StraikPlanProposal>> {
  const map: Record<string, StraikPlanProposal> = {};
  if (ownLocalPlan?.plan_text) {
    map[ownLocalPlan.author_user_id] = {
      ...ownLocalPlan,
      is_revealed: true,
    };
  }

  try {
    const { data, error } = await supabase.rpc(
      'reveal_straik_plan_proposals',
      {
        p_match_id: matchId,
      }
    );

    if (!error && Array.isArray(data)) {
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
      return map;
    }

    // Respaldo de lectura directa si ya fueron reveladas y la RPC no existe todavía
    const { data: selectData } = await supabase
      .from('straik_plan_proposals')
      .select('match_id, author_user_id, plan_text, is_revealed, updated_at')
      .eq('match_id', matchId);

    if (Array.isArray(selectData)) {
      (selectData as StraikPlanProposal[]).forEach((row) => {
        if (row.author_user_id && row.plan_text && row.is_revealed) {
          map[row.author_user_id] = {
            match_id: String(row.match_id || matchId),
            author_user_id: String(row.author_user_id),
            plan_text: String(row.plan_text).trim(),
            is_revealed: true,
            updated_at: String(row.updated_at || new Date().toISOString()),
          };
        }
      });
    }

    return map;
  } catch {
    return map;
  }
}
