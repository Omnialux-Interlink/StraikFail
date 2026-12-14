import {
  HISTORICAL_PHOTOS_CATALOG,
  HistoricalPhotoEntry,
  getHistoricalPhotoById,
} from '../data/historicalPhotosCatalog';
import { ASSOCIATION_WORDS_CATALOG } from '../data/associationWordsCatalog';

export const ASSOCIATION_TOTAL_ROUNDS = 6;
export const ASSOCIATION_VISIBLE_PHOTOS_COUNT = 6;
export const ASSOCIATION_HAND_SIZE = 3;
export const ASSOCIATION_MIN_HITS_TO_WIN = 3;

export type AssociationTurnStep =
  | 'choose_clue'
  | 'guess_photo'
  | 'confirm_reveal'
  | 'round_summary'
  | 'finished';

export interface AssociationCompletedRound {
  roundNumber: number;
  clueGiverId: string;
  guesserId: string;
  clueWord: string;
  targetPhotoId: string;
  guessedPhotoId: string;
  isHit: boolean;
  replacedSlotIndex: number;
  replacementPhotoId: string | null;
}

/**
 * Estado público/compartido de la Etapa 2 guardado en `straik_experiences.stage_results['2'].association_state`.
 *
 * REGLA ESTRICTA DE PRIVACIDAD:
 * - Nunca almacena las 3 palabras secretas de ningún jugador.
 * - Nunca almacena el `targetPhotoId` en claro antes de que el adivinador confirme su elección.
 * - Solo publica la única palabra elegida (`publishedClueWord`) durante la ronda activa
 *   y el `targetPhotoId` únicamente cuando la ronda ya ha sido resuelta.
 */
export interface ImageWordAssociationGameState {
  version: 1;
  seed: string;
  totalRounds: number;
  roundNumber: number;
  /** Siempre 6 IDs visibles del catálogo de 100 fotografías históricas */
  visiblePhotoIds: string[];
  /** Cola determinista de fotografías de reemplazo del catálogo de 100 */
  deckPhotoIds: string[];
  nextDeckCursor: number;
  clueGiverId: string;
  guesserId: string;
  turnStep: AssociationTurnStep;
  publishedClueWord: string | null;
  /** Compromiso hash salado del objetivo secreto (no revela qué foto es antes de tiempo) */
  targetCommitment: string | null;
  guessedPhotoId: string | null;
  completedRounds: AssociationCompletedRound[];
  hitsCount: number;
  outcome: 'pending' | 'won' | 'lost' | 'abandoned';
  finishReason: string | null;
}

export interface AssociationPrivateTargetAssignment {
  targetPhotoId: string;
  nonce: string;
}

export interface AssociationPlayedClueRecord {
  roundNumber: number;
  targetPhotoId: string;
  chosenWord: string;
  otherSecretWords: string[];
}

export interface AssociationPrivatePlayerState {
  playerSlot: 0 | 1;
  privateSalt: string;
  /** Las 3 palabras secretas actuales del jugador (estrictamente privadas y disjuntas de las del compañero) */
  currentHand: string[];
  /** Historial de palabras ya repartidas a este jugador para no repetirlas */
  usedWords: string[];
  /** Fotografía asignada en secreto por el sistema en cada ronda en la que este jugador da pista */
  assignedTargetsByRound: Record<string, AssociationPrivateTargetAssignment>;
  /** Registro privado de las pistas emitidas (solo se revela al terminar las 6 rondas) */
  playedClues: AssociationPlayedClueRecord[];
}

function hashStringToUint32(input: string): number {
  let hash = 0x811c9dc5;
  for (let i = 0; i < input.length; i++) {
    hash ^= input.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193);
  }
  return hash >>> 0;
}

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

function secureRandomUint32(): number {
  if (
    typeof globalThis !== 'undefined' &&
    globalThis.crypto &&
    typeof globalThis.crypto.getRandomValues === 'function'
  ) {
    const arr = new Uint32Array(1);
    globalThis.crypto.getRandomValues(arr);
    return arr[0] >>> 0;
  }
  return Math.floor(Math.random() * 0xffffffff) >>> 0;
}

export function generatePrivateRandomHex(bytes = 8): string {
  const parts: string[] = [];
  const words = Math.ceil(bytes / 4);
  for (let i = 0; i < words; i++) {
    parts.push(secureRandomUint32().toString(16).padStart(8, '0'));
  }
  return parts.join('').slice(0, bytes * 2);
}

/**
 * Crea el estado compartido inicial de la Etapa 2 a partir de una semilla común (`match_id`).
 * Selecciona 6 fotografías visibles iniciales y prepara una cola de reemplazos únicos del catálogo de 100.
 */
export function createInitialAssociationGameState(
  seed: string,
  user1Id: string,
  user2Id: string
): ImageWordAssociationGameState {
  const rng = createMulberry32(
    hashStringToUint32(`straik-stage2-photos:${seed}`)
  );
  const allPhotoIds = HISTORICAL_PHOTOS_CATALOG.map((p) => p.id);
  const shuffled = deterministicShuffle(allPhotoIds, rng);

  const visiblePhotoIds = shuffled.slice(0, ASSOCIATION_VISIBLE_PHOTOS_COUNT);
  const deckPhotoIds = shuffled.slice(
    ASSOCIATION_VISIBLE_PHOTOS_COUNT,
    ASSOCIATION_VISIBLE_PHOTOS_COUNT + 24
  );

  return {
    version: 1,
    seed,
    totalRounds: ASSOCIATION_TOTAL_ROUNDS,
    roundNumber: 1,
    visiblePhotoIds,
    deckPhotoIds,
    nextDeckCursor: 0,
    clueGiverId: user1Id,
    guesserId: user2Id,
    turnStep: 'choose_clue',
    publishedClueWord: null,
    targetCommitment: null,
    guessedPhotoId: null,
    completedRounds: [],
    hitsCount: 0,
    outcome: 'pending',
    finishReason: null,
  };
}

/**
 * Divide el catálogo de >1.000 palabras en dos mitades estrictamente disjuntas (0 % de solapamiento),
 * garantizando que cada jugador reciba siempre palabras secretas distintas de las de su compañero.
 */
export function getDisjointWordPoolForPlayer(
  seed: string,
  playerSlot: 0 | 1
): string[] {
  const rng = createMulberry32(
    hashStringToUint32(`straik-stage2-words:${seed}`)
  );
  const shuffledWords = deterministicShuffle(ASSOCIATION_WORDS_CATALOG, rng);
  const pool: string[] = [];
  for (let i = 0; i < shuffledWords.length; i++) {
    if (i % 2 === playerSlot) {
      pool.push(shuffledWords[i]);
    }
  }
  return pool;
}

/**
 * Rellena la mano secreta de un jugador hasta 3 palabras distintas tomadas de su bolsa disjunta,
 * usando entropía privada local para que el compañero no pueda predecirlas.
 */
export function replenishPrivateWordHand(
  seed: string,
  playerSlot: 0 | 1,
  existingHand: readonly string[],
  usedWords: readonly string[],
  targetSize = ASSOCIATION_HAND_SIZE
): { hand: string[]; usedWords: string[] } {
  const pool = getDisjointWordPoolForPlayer(seed, playerSlot);
  const hand = Array.from(new Set(existingHand.filter(Boolean))).slice(
    0,
    targetSize
  );
  const usedSet = new Set<string>([...usedWords, ...hand]);

  const available = pool.filter((w) => !usedSet.has(w));
  const candidates = available.length >= targetSize - hand.length
    ? available
    : pool.filter((w) => !hand.includes(w));

  const mutableCandidates = [...candidates];
  while (hand.length < targetSize && mutableCandidates.length > 0) {
    const idx = secureRandomUint32() % mutableCandidates.length;
    const [picked] = mutableCandidates.splice(idx, 1);
    hand.push(picked);
    usedSet.add(picked);
  }

  return {
    hand,
    usedWords: Array.from(usedSet),
  };
}

/**
 * Asigna en secreto una de las 6 fotografías visibles al jugador que da la pista en esta ronda.
 * Es idempotente si ya existía una asignación válida para `roundNumber`.
 */
export function ensurePrivateTargetForRound(
  visiblePhotoIds: readonly string[],
  roundNumber: number,
  existing?: AssociationPrivateTargetAssignment | null
): AssociationPrivateTargetAssignment {
  if (
    existing &&
    existing.targetPhotoId &&
    visiblePhotoIds.includes(existing.targetPhotoId)
  ) {
    return existing;
  }

  const pickIndex =
    visiblePhotoIds.length > 0
      ? secureRandomUint32() % visiblePhotoIds.length
      : 0;
  const targetPhotoId =
    visiblePhotoIds[pickIndex] || HISTORICAL_PHOTOS_CATALOG[0].id;
  return {
    targetPhotoId,
    nonce: generatePrivateRandomHex(8),
  };
}

/**
 * Inicializa o sincroniza el estado privado de un jugador (3 palabras secretas disjuntas + objetivo
 * secreto si es su turno de dar pista). Este estado nunca se escribe en `straik_experiences`.
 */
export function ensurePrivatePlayerState(
  gameState: ImageWordAssociationGameState,
  playerSlot: 0 | 1,
  currentUserId: string,
  existing?: Partial<AssociationPrivatePlayerState> | null
): { state: AssociationPrivatePlayerState; changed: boolean } {
  let changed = false;
  const privateSalt =
    existing?.privateSalt && existing.privateSalt.length >= 8
      ? existing.privateSalt
      : ((changed = true), generatePrivateRandomHex(8));

  const existingHand = Array.isArray(existing?.currentHand)
    ? existing.currentHand
    : [];
  const existingUsed = Array.isArray(existing?.usedWords)
    ? existing.usedWords
    : [];

  let hand = [...existingHand];
  let usedWords = [...existingUsed];
  if (hand.length < ASSOCIATION_HAND_SIZE) {
    const replenished = replenishPrivateWordHand(
      gameState.seed,
      playerSlot,
      hand,
      usedWords,
      ASSOCIATION_HAND_SIZE
    );
    hand = replenished.hand;
    usedWords = replenished.usedWords;
    changed = true;
  }

  const assignedTargetsByRound: Record<
    string,
    AssociationPrivateTargetAssignment
  > = { ...(existing?.assignedTargetsByRound || {}) };

  const roundKey = String(gameState.roundNumber);
  if (
    gameState.clueGiverId === currentUserId &&
    gameState.turnStep === 'choose_clue'
  ) {
    const currentAssignment = assignedTargetsByRound[roundKey];
    const ensured = ensurePrivateTargetForRound(
      gameState.visiblePhotoIds,
      gameState.roundNumber,
      currentAssignment
    );
    if (
      !currentAssignment ||
      currentAssignment.targetPhotoId !== ensured.targetPhotoId ||
      currentAssignment.nonce !== ensured.nonce
    ) {
      assignedTargetsByRound[roundKey] = ensured;
      changed = true;
    }
  }

  const playedClues = Array.isArray(existing?.playedClues)
    ? existing.playedClues
    : [];

  return {
    state: {
      playerSlot,
      privateSalt,
      currentHand: hand,
      usedWords,
      assignedTargetsByRound,
      playedClues,
    },
    changed,
  };
}

/**
 * Compromiso criptográfico ligero (doble hash FNV-1a salado) para sellar el objetivo secreto
 * antes de que el compañero elija fotografía, sin revelar el ID de la foto.
 */
export function computeTargetCommitment(
  seed: string,
  roundNumber: number,
  targetPhotoId: string,
  nonce: string
): string {
  const h1 = hashStringToUint32(
    `${seed}|r${roundNumber}|${targetPhotoId}|${nonce}|a`
  )
    .toString(16)
    .padStart(8, '0');
  const h2 = hashStringToUint32(
    `${nonce}|${targetPhotoId}|r${roundNumber}|${seed}|b`
  )
    .toString(16)
    .padStart(8, '0');
  return `cmt-${h1}${h2}`;
}

/**
 * Paso 1 de la ronda: el jugador activo publica únicamente 1 de sus 3 palabras secretas.
 */
export function applyClueSelection(
  gameState: ImageWordAssociationGameState,
  chosenWord: string,
  targetCommitment: string
): ImageWordAssociationGameState {
  return {
    ...gameState,
    turnStep: 'guess_photo',
    publishedClueWord: chosenWord.trim(),
    targetCommitment,
    guessedPhotoId: null,
  };
}

/**
 * Consume la palabra usada por el jugador y repone 1 palabra secreta nueva desde su bolsa disjunta
 * para que siempre mantenga 3 palabras secretas en mano.
 */
export function consumeClueWordInPrivateState(
  gameState: ImageWordAssociationGameState,
  privateState: AssociationPrivatePlayerState,
  chosenWord: string,
  targetPhotoId: string
): AssociationPrivatePlayerState {
  const otherSecretWords = privateState.currentHand.filter(
    (w) => w !== chosenWord
  );
  const replenished = replenishPrivateWordHand(
    gameState.seed,
    privateState.playerSlot,
    otherSecretWords,
    privateState.usedWords,
    ASSOCIATION_HAND_SIZE
  );

  const nextPlayedClues: AssociationPlayedClueRecord[] = [
    ...privateState.playedClues.filter(
      (item) => item.roundNumber !== gameState.roundNumber
    ),
    {
      roundNumber: gameState.roundNumber,
      targetPhotoId,
      chosenWord,
      otherSecretWords,
    },
  ];

  return {
    ...privateState,
    currentHand: replenished.hand,
    usedWords: replenished.usedWords,
    playedClues: nextPlayedClues,
  };
}

/**
 * Paso 2 de la ronda: el compañero elige 1 de las 6 fotografías visibles.
 */
export function applyPhotoGuess(
  gameState: ImageWordAssociationGameState,
  guessedPhotoId: string
): ImageWordAssociationGameState {
  return {
    ...gameState,
    turnStep: 'confirm_reveal',
    guessedPhotoId,
  };
}

/**
 * Paso 3 de la ronda: se revela la fotografía señalada, se evalúa el acierto y se sustituye
 * la fotografía resuelta por una nueva del catálogo de 100 para mantener siempre 6 visibles.
 */
export function applyRoundResolution(
  gameState: ImageWordAssociationGameState,
  targetPhotoId: string
): ImageWordAssociationGameState {
  if (!gameState.guessedPhotoId || !gameState.publishedClueWord) {
    return gameState;
  }

  // Idempotencia: no duplicar si esta ronda ya se registró
  if (
    gameState.completedRounds.some(
      (r) => r.roundNumber === gameState.roundNumber
    )
  ) {
    return gameState;
  }

  const isHit = gameState.guessedPhotoId === targetPhotoId;
  const nextHitsCount = gameState.hitsCount + (isHit ? 1 : 0);

  // Sustituir la fotografía resuelta en su misma posición por otra nueva del catálogo (mantener siempre 6)
  const slotIndex = gameState.visiblePhotoIds.indexOf(targetPhotoId);
  const resolvedSlot = slotIndex >= 0 ? slotIndex : 0;
  const visibleSet = new Set(gameState.visiblePhotoIds);

  let nextCursor = gameState.nextDeckCursor;
  let replacementPhotoId: string | null = null;
  while (nextCursor < gameState.deckPhotoIds.length) {
    const candidate = gameState.deckPhotoIds[nextCursor];
    nextCursor += 1;
    if (!visibleSet.has(candidate)) {
      replacementPhotoId = candidate;
      break;
    }
  }

  // Respaldo de seguridad recorriendo el catálogo completo de 100 si se agotara la cola corta
  if (!replacementPhotoId) {
    const fallback = HISTORICAL_PHOTOS_CATALOG.find(
      (photo) => !visibleSet.has(photo.id)
    );
    replacementPhotoId = fallback ? fallback.id : targetPhotoId;
  }

  const nextVisiblePhotoIds = [...gameState.visiblePhotoIds];
  if (replacementPhotoId && resolvedSlot < nextVisiblePhotoIds.length) {
    nextVisiblePhotoIds[resolvedSlot] = replacementPhotoId;
  }

  const completedRound: AssociationCompletedRound = {
    roundNumber: gameState.roundNumber,
    clueGiverId: gameState.clueGiverId,
    guesserId: gameState.guesserId,
    clueWord: gameState.publishedClueWord,
    targetPhotoId,
    guessedPhotoId: gameState.guessedPhotoId,
    isHit,
    replacedSlotIndex: resolvedSlot,
    replacementPhotoId,
  };

  const completedRounds = [...gameState.completedRounds, completedRound];
  const isFinalRound = gameState.roundNumber >= gameState.totalRounds;

  if (isFinalRound) {
    const outcome: 'won' | 'lost' =
      nextHitsCount >= ASSOCIATION_MIN_HITS_TO_WIN ? 'won' : 'lost';
    const finishReason =
      outcome === 'won'
        ? `¡Sintonía visual lograda! Acertasteis ${nextHitsCount} de ${gameState.totalRounds} fotografías históricas con vuestras pistas privadas.`
        : `Acertasteis ${nextHitsCount} de ${gameState.totalRounds} fotografías históricas. Diferentes asociaciones, pero el recorrido avanza a la Etapa 3 sin bloqueo.`;

    return {
      ...gameState,
      visiblePhotoIds: nextVisiblePhotoIds,
      nextDeckCursor: nextCursor,
      completedRounds,
      hitsCount: nextHitsCount,
      turnStep: 'finished',
      outcome,
      finishReason,
    };
  }

  return {
    ...gameState,
    visiblePhotoIds: nextVisiblePhotoIds,
    nextDeckCursor: nextCursor,
    completedRounds,
    hitsCount: nextHitsCount,
    turnStep: 'round_summary',
  };
}

/**
 * Avanza de `round_summary` a la siguiente ronda alternando los papeles (`clueGiverId <-> guesserId`).
 */
export function advanceToNextAssociationRound(
  gameState: ImageWordAssociationGameState
): ImageWordAssociationGameState {
  if (gameState.roundNumber >= gameState.totalRounds) {
    return {
      ...gameState,
      turnStep: 'finished',
    };
  }

  return {
    ...gameState,
    roundNumber: gameState.roundNumber + 1,
    clueGiverId: gameState.guesserId,
    guesserId: gameState.clueGiverId,
    turnStep: 'choose_clue',
    publishedClueWord: null,
    targetCommitment: null,
    guessedPhotoId: null,
  };
}

export function resolveVisiblePhotos(
  visiblePhotoIds: readonly string[]
): HistoricalPhotoEntry[] {
  return visiblePhotoIds
    .map((id) => getHistoricalPhotoById(id))
    .filter((entry): entry is HistoricalPhotoEntry => Boolean(entry));
}

export function computeAssociationScore(
  hitsCount: number,
  completedRoundsCount: number
): number {
  return hitsCount * 120 + completedRoundsCount * 20;
}
