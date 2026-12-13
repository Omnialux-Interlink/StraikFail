/**
 * Motor determinista para las Etapas 4 ("Primera elección compartida") y
 * 5 ("Segunda elección compartida") de StraikFailMusik.
 *
 * Dinámica idéntica en ambas etapas sobre los 3 minijuegos:
 * 1. Cada participante elige en secreto 2 de los 3 juegos (siempre existe >= 1 coincidencia).
 * 2. Si el par elegido difiere, la intersección tiene exactamente 1 juego y ese gana de inmediato.
 * 3. Si ambos eligen exactamente el mismo par de 2 juegos, se abre una segunda elección
 *    privada entre esas 2 opciones:
 *    - Si vuelven a coincidir en el mismo juego, se selecciona ese juego.
 *    - Si eligen juegos distintos, el sistema decide aleatoriamente entre ambos de forma
 *      determinista y reproducible a partir de `seed`, `stageNumber` y el par empatado.
 */

export type SharedChoiceGameId =
  | 'private_word_tetris'
  | 'image_word_association'
  | 'the_impostor';

export interface SharedChoiceGameDefinition {
  id: SharedChoiceGameId;
  stageNumber: 1 | 2 | 3;
  code: string;
  title: string;
  shortTitle: string;
  description: string;
  accentHex: '#00E5FF' | '#FF007F';
}

export const SHARED_CHOICE_GAMES: readonly SharedChoiceGameDefinition[] = [
  {
    id: 'private_word_tetris',
    stageNumber: 1,
    code: 'JUEGO 01',
    title: 'Tetris de palabras privadas',
    shortTitle: 'Tetris privado',
    description:
      'Poliominós cooperativos con vuestro vocabulario secreto sobre el tablero compartido.',
    accentHex: '#00E5FF',
  },
  {
    id: 'image_word_association',
    stageNumber: 2,
    code: 'JUEGO 02',
    title: 'Asociación de imágenes y palabras',
    shortTitle: 'Asociación visual',
    description:
      'Fotografías históricas reales conectadas por pistas de una sola palabra.',
    accentHex: '#FF007F',
  },
  {
    id: 'the_impostor',
    stageNumber: 3,
    code: 'JUEGO 03',
    title: 'El impostor',
    shortTitle: 'El impostor',
    description:
      '10 figuras reconocibles y 2 palabras clave para delatar al personaje oculto.',
    accentHex: '#00E5FF',
  },
] as const;

const GAME_ORDER: readonly SharedChoiceGameId[] = [
  'private_word_tetris',
  'image_word_association',
  'the_impostor',
];

export type SharedChoicePhase = 'pick_two' | 'tiebreak_one' | 'resolved';

export type SharedChoiceResolutionMode =
  | 'unique_overlap'
  | 'tiebreak_unanimous'
  | 'tiebreak_random'
  | 'manual_close';

export interface SharedChoiceGameState {
  stageNumber: 4 | 5;
  seed: string;
  phase: SharedChoicePhase;
  /** Banderas booleanas user_id -> true cuando el usuario bloqueó su par en Fase 1 */
  phase1SubmittedBy: Record<string, boolean>;
  /** Pares revelados únicamente cuando ambos bloquearon Fase 1 */
  phase1RevealedPairs?: Record<string, [SharedChoiceGameId, SharedChoiceGameId]>;
  /** Par empatado de 2 juegos cuando ambos eligieron exactamente los mismos 2 */
  tiedPair?: [SharedChoiceGameId, SharedChoiceGameId];
  /** Banderas booleanas user_id -> true cuando el usuario bloqueó su desempate en Fase 2 */
  phase2SubmittedBy: Record<string, boolean>;
  /** Elecciones de Fase 2 reveladas únicamente cuando ambos bloquearon Fase 2 */
  phase2RevealedPicks?: Record<string, SharedChoiceGameId>;
  /** Juego final seleccionado */
  winningGameId?: SharedChoiceGameId;
  resolutionMode?: SharedChoiceResolutionMode;
  resolutionSummary?: string;
  resolvedAt?: string;
}

export interface SharedChoicePhase1Resolution {
  status: 'resolved' | 'tiebreak_needed';
  winningGameId?: SharedChoiceGameId;
  resolutionMode?: 'unique_overlap';
  tiedPair?: [SharedChoiceGameId, SharedChoiceGameId];
}

export interface SharedChoicePhase2Resolution {
  winningGameId: SharedChoiceGameId;
  resolutionMode: 'tiebreak_unanimous' | 'tiebreak_random';
}

function hashFnv1a32(input: string): number {
  let hash = 0x811c9dc5;
  for (let i = 0; i < input.length; i++) {
    hash ^= input.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193);
  }
  return hash >>> 0;
}

function mulberry32Next(seedInt: number): number {
  let state = (seedInt + 0x6d2b79f5) >>> 0;
  let t = Math.imul(state ^ (state >>> 15), 1 | state);
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
}

export function isSharedChoiceGameId(value: unknown): value is SharedChoiceGameId {
  return (
    value === 'private_word_tetris' ||
    value === 'image_word_association' ||
    value === 'the_impostor'
  );
}

export function getSharedChoiceGameById(
  id: SharedChoiceGameId | string | undefined | null
): SharedChoiceGameDefinition | null {
  if (!id) return null;
  return SHARED_CHOICE_GAMES.find((game) => game.id === id) || null;
}

export function canonicalizeGamePair(
  a: SharedChoiceGameId,
  b: SharedChoiceGameId
): [SharedChoiceGameId, SharedChoiceGameId] {
  const indexA = GAME_ORDER.indexOf(a);
  const indexB = GAME_ORDER.indexOf(b);
  return indexA <= indexB ? [a, b] : [b, a];
}

export function normalizeSelectedPair(
  raw: unknown
): [SharedChoiceGameId, SharedChoiceGameId] | null {
  if (!Array.isArray(raw)) return null;
  const unique = Array.from(new Set(raw.filter(isSharedChoiceGameId)));
  if (unique.length !== 2) return null;
  return canonicalizeGamePair(unique[0], unique[1]);
}

export function createInitialSharedChoiceState(
  seed: string,
  stageNumber: 4 | 5
): SharedChoiceGameState {
  return {
    stageNumber,
    seed,
    phase: 'pick_two',
    phase1SubmittedBy: {},
    phase2SubmittedBy: {},
  };
}

/**
 * Resuelve la Fase 1 comparando los pares de 2 juegos elegidos por cada participante.
 * Por el principio del palomar (2 pares de 2 elementos sobre 3 juegos),
 * la intersección SIEMPRE tiene tamaño 1 (ganador único) o tamaño 2 (mismo par exacto -> desempate).
 */
export function resolvePhase1Pairs(
  pair1: readonly [SharedChoiceGameId, SharedChoiceGameId],
  pair2: readonly [SharedChoiceGameId, SharedChoiceGameId]
): SharedChoicePhase1Resolution {
  const norm1 = canonicalizeGamePair(pair1[0], pair1[1]);
  const norm2 = canonicalizeGamePair(pair2[0], pair2[1]);

  const set2 = new Set<SharedChoiceGameId>(norm2);
  const overlap = norm1.filter((gameId) => set2.has(gameId));

  if (overlap.length === 1) {
    return {
      status: 'resolved',
      winningGameId: overlap[0],
      resolutionMode: 'unique_overlap',
    };
  }

  // Intersección exacta de 2 juegos: ambos eligieron exactamente el mismo par
  return {
    status: 'tiebreak_needed',
    tiedPair: canonicalizeGamePair(norm1[0], norm1[1]),
  };
}

/**
 * Resuelve la Fase 2 (desempate entre las 2 opciones empatadas):
 * - Si ambos eligen el mismo juego, gana ese juego (`tiebreak_unanimous`).
 * - Si eligen juegos distintos, decide de forma aleatoria reproducible (`tiebreak_random`)
 *   mediante hash determinista derivado de `seed`, `stageNumber` y el par empatado.
 */
export function resolvePhase2Tiebreak(
  seed: string,
  stageNumber: 4 | 5,
  tiedPair: readonly [SharedChoiceGameId, SharedChoiceGameId],
  pick1: SharedChoiceGameId,
  pick2: SharedChoiceGameId
): SharedChoicePhase2Resolution {
  const canonicalPair = canonicalizeGamePair(tiedPair[0], tiedPair[1]);

  const validPick1 = canonicalPair.includes(pick1) ? pick1 : canonicalPair[0];
  const validPick2 = canonicalPair.includes(pick2) ? pick2 : canonicalPair[1];

  if (validPick1 === validPick2) {
    return {
      winningGameId: validPick1,
      resolutionMode: 'tiebreak_unanimous',
    };
  }

  const hashInput = `straikfailmusik:shared-choice-tiebreak:v1:${seed}:stage-${stageNumber}:${canonicalPair[0]}:${canonicalPair[1]}`;
  const roll = mulberry32Next(hashFnv1a32(hashInput));
  const winningIndex = roll < 0.5 ? 0 : 1;

  return {
    winningGameId: canonicalPair[winningIndex],
    resolutionMode: 'tiebreak_random',
  };
}

/**
 * Selección reproducible cuando un jugador resuelve manualmente sin esperar al compañero.
 */
export function resolveSinglePlayerPairFallback(
  seed: string,
  stageNumber: 4 | 5,
  pair: readonly [SharedChoiceGameId, SharedChoiceGameId]
): SharedChoiceGameId {
  const canonicalPair = canonicalizeGamePair(pair[0], pair[1]);
  const hashInput = `straikfailmusik:shared-choice-solo:v1:${seed}:stage-${stageNumber}:${canonicalPair[0]}:${canonicalPair[1]}`;
  const roll = mulberry32Next(hashFnv1a32(hashInput));
  return canonicalPair[roll < 0.5 ? 0 : 1];
}

export function buildSharedChoiceSummary(
  stageNumber: 4 | 5,
  resolutionMode: SharedChoiceResolutionMode,
  winningGameId?: SharedChoiceGameId
): string {
  const gameTitle =
    getSharedChoiceGameById(winningGameId)?.title || 'Juego elegido';
  const stageLabel =
    stageNumber === 4
      ? 'Primera elección compartida'
      : 'Segunda elección compartida';

  if (resolutionMode === 'unique_overlap') {
    return `${stageLabel} resuelta por coincidencia única: «${gameTitle}» fue el juego común entre vuestros dos pares.`;
  }

  if (resolutionMode === 'tiebreak_unanimous') {
    return `${stageLabel} resuelta por unanimidad en el desempate: ambos elegisteis «${gameTitle}» entre las dos opciones empatadas.`;
  }

  if (resolutionMode === 'tiebreak_random') {
    return `${stageLabel} resuelta por sorteo reproducible de desempate: como elegisteis opciones distintas en la segunda ronda, el sistema seleccionó «${gameTitle}».`;
  }

  return `${stageLabel} cerrada sin bloqueo. Juego asignado: «${gameTitle}».`;
}
