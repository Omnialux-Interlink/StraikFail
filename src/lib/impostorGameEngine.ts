import {
  IMPOSTOR_CHARACTERS_CATALOG,
  ImpostorCharacterEntry,
  getImpostorCharacterById,
} from '../data/impostorCharactersCatalog';
import { ASSOCIATION_WORDS_CATALOG } from '../data/associationWordsCatalog';

export const IMPOSTOR_VISIBLE_CHARACTERS_COUNT = 10;
export const IMPOSTOR_WORDS_PER_TURN = 7;
export const IMPOSTOR_WORDS_TO_SELECT = 2;
export const IMPOSTOR_TOTAL_TURNS = 2;

export type ImpostorTurnStep =
  | 'choose_words'
  | 'guess_character'
  | 'confirm_reveal'
  | 'turn_summary'
  | 'finished';

export interface ImpostorCompletedTurn {
  turnNumber: 1 | 2;
  clueGiverId: string;
  guesserId: string;
  chosenWords: [string, string];
  secretCharacterId: string;
  guessedCharacterId: string;
  isHit: boolean;
}

/**
 * Estado público/compartido de la Etapa 3 guardado en `straik_experiences.stage_results['3'].impostor_state`.
 *
 * REGLA ESTRICTA DE PRIVACIDAD:
 * - Nunca almacena el `secretCharacterId` del turno activo antes de que el compañero confirme su acusación.
 * - Nunca almacena las 7 palabras aleatorias del emisor ni sus 2 palabras elegidas antes de publicarlas.
 * - Solo publica las 2 palabras elegidas (`publishedWords`) cuando el emisor pasa al paso `guess_character`.
 */
export interface ImpostorGameState {
  version: 1;
  seed: string;
  totalTurns: 2;
  turnNumber: 1 | 2;
  /** 10 figuras reconocibles visibles para ambos participantes */
  visibleCharacterIds: string[];
  clueGiverId: string;
  guesserId: string;
  turnStep: ImpostorTurnStep;
  /** Únicamente las 2 palabras seleccionadas por el emisor cuando ya las envió */
  publishedWords: [string, string] | null;
  /** Compromiso hash salado del personaje secreto (impide manipulación sin revelar quién es) */
  characterCommitment: string | null;
  guessedCharacterId: string | null;
  completedTurns: ImpostorCompletedTurn[];
  hitsCount: number;
  outcome: 'pending' | 'won' | 'lost' | 'abandoned';
  finishReason: string | null;
}

export interface ImpostorPrivateTurnAssignment {
  secretCharacterId: string;
  nonce: string;
  /** Lista privada de 7 palabras aleatorias entregadas al emisor en su turno */
  words7: string[];
  /** Las 2 palabras elegidas (guardadas localmente tras enviar, reveladas al cerrar etapa) */
  chosenWords?: [string, string];
}

export interface ImpostorPrivatePlayerState {
  playerSlot: 0 | 1;
  privateSalt: string;
  /** Asignación privada indexada por turno ('1' o '2') solo para el turno en el que este jugador es emisor */
  turns: Record<string, ImpostorPrivateTurnAssignment>;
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

function generatePrivateHex(bytes = 8): string {
  const parts: string[] = [];
  const words = Math.ceil(bytes / 4);
  for (let i = 0; i < words; i++) {
    parts.push(secureRandomUint32().toString(16).padStart(8, '0'));
  }
  return parts.join('').slice(0, bytes * 2);
}

/**
 * Crea el estado compartido inicial de la Etapa 3 ("El impostor") a partir de la semilla común.
 * Selecciona 10 figuras reconocibles variadas (equilibrando categorías) del catálogo.
 */
export function createInitialImpostorGameState(
  seed: string,
  user1Id: string,
  user2Id: string
): ImpostorGameState {
  const rng = createMulberry32(
    hashStringToUint32(`straik-stage3-figures:${seed}`)
  );
  const shuffled = deterministicShuffle(IMPOSTOR_CHARACTERS_CATALOG, rng);

  // Garantizar variedad entre categorías (al menos 1 de cada categoría disponible) + completar hasta 10
  const selected: ImpostorCharacterEntry[] = [];
  const usedIds = new Set<string>();
  const seenCategories = new Set<string>();

  for (const fig of shuffled) {
    if (selected.length >= IMPOSTOR_VISIBLE_CHARACTERS_COUNT) break;
    if (!seenCategories.has(fig.category)) {
      seenCategories.add(fig.category);
      selected.push(fig);
      usedIds.add(fig.id);
    }
  }

  for (const fig of shuffled) {
    if (selected.length >= IMPOSTOR_VISIBLE_CHARACTERS_COUNT) break;
    if (!usedIds.has(fig.id)) {
      selected.push(fig);
      usedIds.add(fig.id);
    }
  }

  const ordered10 = deterministicShuffle(selected, rng).map((f) => f.id);

  return {
    version: 1,
    seed,
    totalTurns: 2,
    turnNumber: 1,
    visibleCharacterIds: ordered10,
    clueGiverId: user1Id,
    guesserId: user2Id,
    turnStep: 'choose_words',
    publishedWords: null,
    characterCommitment: null,
    guessedCharacterId: null,
    completedTurns: [],
    hitsCount: 0,
    outcome: 'pending',
    finishReason: null,
  };
}

/**
 * Bolsa disjunta de palabras del catálogo de >1.200 palabras para Etapa 3,
 * garantizando que los 7 términos de Turno 1 y Turno 2 nunca se solapen.
 */
export function getDisjointImpostorWordPool(
  seed: string,
  playerSlot: 0 | 1
): string[] {
  const rng = createMulberry32(
    hashStringToUint32(`straik-stage3-words:${seed}`)
  );
  const shuffled = deterministicShuffle(ASSOCIATION_WORDS_CATALOG, rng);
  const pool: string[] = [];
  for (let i = 0; i < shuffled.length; i++) {
    if (i % 2 === playerSlot) {
      pool.push(shuffled[i]);
    }
  }
  return pool;
}

function drawRandomWordsFromPool(
  pool: readonly string[],
  count: number
): string[] {
  const candidates = [...pool];
  const picked: string[] = [];
  while (picked.length < count && candidates.length > 0) {
    const idx = secureRandomUint32() % candidates.length;
    const [word] = candidates.splice(idx, 1);
    picked.push(word);
  }
  return picked;
}

/**
 * Asegura la asignación privada del jugador (personaje secreto que quiere matar al otro jugador
 * + lista de 7 palabras aleatorias) únicamente cuando corresponde a su turno como emisor.
 * Nunca expone estos datos en `straik_experiences`.
 */
export function ensureImpostorPrivatePlayerState(
  gameState: ImpostorGameState,
  playerSlot: 0 | 1,
  currentUserId: string,
  existing?: Partial<ImpostorPrivatePlayerState> | null
): { state: ImpostorPrivatePlayerState; changed: boolean } {
  let changed = false;
  const privateSalt =
    existing?.privateSalt && existing.privateSalt.length >= 8
      ? existing.privateSalt
      : ((changed = true), generatePrivateHex(8));

  const turns: Record<string, ImpostorPrivateTurnAssignment> = {
    ...(existing?.turns || {}),
  };

  // Asignar personaje secreto + 7 palabras aleatorias para el turno propio de este jugador
  // Turno 1 corresponde a slot 0 (user1_id) o al clueGiverId actual si ya estamos en su turno
  const myTurnNumber: 1 | 2 | null =
    gameState.clueGiverId === currentUserId
      ? gameState.turnNumber
      : gameState.turnNumber === 1 && gameState.guesserId === currentUserId
        ? 2
        : null;

  if (myTurnNumber !== null) {
    const key = String(myTurnNumber);
    const currentAssign = turns[key];
    const alreadyRevealedIds = new Set(
      gameState.completedTurns.map((t) => t.secretCharacterId)
    );

    const needsAssignment =
      !currentAssign ||
      !gameState.visibleCharacterIds.includes(currentAssign.secretCharacterId) ||
      !Array.isArray(currentAssign.words7) ||
      currentAssign.words7.length !== IMPOSTOR_WORDS_PER_TURN ||
      (myTurnNumber === gameState.turnNumber &&
        gameState.turnStep === 'choose_words' &&
        alreadyRevealedIds.has(currentAssign.secretCharacterId));

    if (needsAssignment) {
      const eligibleChars = gameState.visibleCharacterIds.filter(
        (id) => !alreadyRevealedIds.has(id)
      );
      const charPool =
        eligibleChars.length > 0 ? eligibleChars : gameState.visibleCharacterIds;
      const pickedChar =
        charPool[secureRandomUint32() % charPool.length] ||
        IMPOSTOR_CHARACTERS_CATALOG[0].id;

      const wordPool = getDisjointImpostorWordPool(gameState.seed, playerSlot);
      const words7 = drawRandomWordsFromPool(wordPool, IMPOSTOR_WORDS_PER_TURN);

      turns[key] = {
        secretCharacterId: pickedChar,
        nonce: generatePrivateHex(8),
        words7,
      };
      changed = true;
    }
  }

  return {
    state: {
      playerSlot,
      privateSalt,
      turns,
    },
    changed,
  };
}

export function computeCharacterCommitment(
  seed: string,
  turnNumber: 1 | 2,
  secretCharacterId: string,
  nonce: string
): string {
  const h1 = hashStringToUint32(
    `${seed}|t${turnNumber}|${secretCharacterId}|${nonce}|imp1`
  )
    .toString(16)
    .padStart(8, '0');
  const h2 = hashStringToUint32(
    `${nonce}|${secretCharacterId}|t${turnNumber}|${seed}|imp2`
  )
    .toString(16)
    .padStart(8, '0');
  return `imp-${h1}${h2}`;
}

/**
 * Paso 1 del turno: el emisor publica únicamente sus 2 palabras seleccionadas (nunca el personaje ni las otras 5 palabras).
 */
export function applyImpostorWordsSelection(
  gameState: ImpostorGameState,
  chosenWords: [string, string],
  characterCommitment: string
): ImpostorGameState {
  return {
    ...gameState,
    turnStep: 'guess_character',
    publishedWords: [chosenWords[0].trim(), chosenWords[1].trim()],
    characterCommitment,
    guessedCharacterId: null,
  };
}

export function recordChosenWordsInPrivateState(
  privateState: ImpostorPrivatePlayerState,
  turnNumber: 1 | 2,
  chosenWords: [string, string]
): ImpostorPrivatePlayerState {
  const key = String(turnNumber);
  const existing = privateState.turns[key];
  if (!existing) return privateState;
  return {
    ...privateState,
    turns: {
      ...privateState.turns,
      [key]: {
        ...existing,
        chosenWords,
      },
    },
  };
}

/**
 * Paso 2 del turno: el compañero acusa a 1 de los 10 personajes visibles.
 */
export function applyImpostorCharacterGuess(
  gameState: ImpostorGameState,
  guessedCharacterId: string
): ImpostorGameState {
  return {
    ...gameState,
    turnStep: 'confirm_reveal',
    guessedCharacterId,
  };
}

/**
 * Paso 3 del turno: se revela quién era el personaje asesino secreto y si fue desenmascarado.
 * Tras el Turno 1 pasa a `turn_summary` para cambiar papeles; tras el Turno 2 finaliza la etapa.
 */
export function applyImpostorTurnResolution(
  gameState: ImpostorGameState,
  secretCharacterId: string
): ImpostorGameState {
  if (!gameState.guessedCharacterId || !gameState.publishedWords) {
    return gameState;
  }

  // Idempotencia: no duplicar si este turno ya se cerró
  if (
    gameState.completedTurns.some((t) => t.turnNumber === gameState.turnNumber)
  ) {
    return gameState;
  }

  const isHit = gameState.guessedCharacterId === secretCharacterId;
  const nextHitsCount = gameState.hitsCount + (isHit ? 1 : 0);

  const completedTurn: ImpostorCompletedTurn = {
    turnNumber: gameState.turnNumber,
    clueGiverId: gameState.clueGiverId,
    guesserId: gameState.guesserId,
    chosenWords: gameState.publishedWords,
    secretCharacterId,
    guessedCharacterId: gameState.guessedCharacterId,
    isHit,
  };

  const completedTurns = [...gameState.completedTurns, completedTurn];
  const isFinalTurn = gameState.turnNumber >= gameState.totalTurns;

  if (isFinalTurn) {
    const outcome: 'won' | 'lost' = nextHitsCount >= 1 ? 'won' : 'lost';
    const finishReason =
      nextHitsCount === 2
        ? '¡Doble supervivencia! Ambos identificasteis con exactitud al personaje asesino usando solo 2 palabras.'
        : nextHitsCount === 1
          ? '¡Misión superada! Desenmascarasteis a 1 de los 2 personajes secretos y desbloqueáis la Etapa 4.'
          : 'Los dos asesinos lograron ocultarse entre los 10 sospechosos. Derrota registrada sin bloqueo hacia la Etapa 4.';

    return {
      ...gameState,
      completedTurns,
      hitsCount: nextHitsCount,
      turnStep: 'finished',
      outcome,
      finishReason,
    };
  }

  return {
    ...gameState,
    completedTurns,
    hitsCount: nextHitsCount,
    turnStep: 'turn_summary',
  };
}

/**
 * Intercambia los papeles (`clueGiverId <-> guesserId`) para el Turno 2 sobre los mismos 10 personajes.
 */
export function advanceToImpostorTurn2(
  gameState: ImpostorGameState
): ImpostorGameState {
  if (gameState.turnNumber >= 2) {
    return {
      ...gameState,
      turnStep: 'finished',
    };
  }

  return {
    ...gameState,
    turnNumber: 2,
    clueGiverId: gameState.guesserId,
    guesserId: gameState.clueGiverId,
    turnStep: 'choose_words',
    publishedWords: null,
    characterCommitment: null,
    guessedCharacterId: null,
  };
}

export function resolveVisibleImpostorCharacters(
  visibleCharacterIds: readonly string[]
): ImpostorCharacterEntry[] {
  return visibleCharacterIds
    .map((id) => getImpostorCharacterById(id))
    .filter((entry): entry is ImpostorCharacterEntry => Boolean(entry));
}

export function computeImpostorScore(
  hitsCount: number,
  completedTurnsCount: number
): number {
  return hitsCount * 200 + completedTurnsCount * 40;
}
