export type GridCoord = readonly [number, number];

export interface PolyominoDefinition {
  id: string;
  label: string;
  size: number;
  cells: readonly GridCoord[];
  colorHex: string;
}

export interface WordTetrisBoard {
  rows: number;
  cols: number;
  /** Celdas activas del tablero objetivo (true = debe rellenarse, false = muro fuera del tablero) */
  targetCells: GridCoord[];
  solutionCount: number;
}

export interface WordTetrisPlacement {
  id: string;
  turnNumber: number;
  pieceId: string;
  rotation: 0 | 90 | 180 | 270;
  anchorRow: number;
  anchorCol: number;
  cells: GridCoord[];
  placedBy: string;
  requestedWord: string;
}

export interface WordTetrisTurnLog {
  turnNumber: number;
  requesterId: string;
  responderId: string;
  requestedWord: string;
  assignedPieceId: string;
  placed: boolean;
  reason?: string;
}

export type WordTetrisPhase = 'naming' | 'playing' | 'finished';
export type WordTetrisTurnStep =
  | 'request_word'
  | 'interpret_assign'
  | 'place_piece';

export interface WordTetrisGameState {
  version: number;
  seed: string;
  pieceIds: [string, string, string];
  board: WordTetrisBoard;
  phase: WordTetrisPhase;
  /** Solo banderas booleanas por user_id (nunca incluye los nombres secretos) */
  namedBy: Record<string, boolean>;
  turnNumber: number;
  requesterId: string;
  responderId: string;
  turnStep: WordTetrisTurnStep;
  /** Únicamente la palabra solicitada en el turno actual */
  requestedWord: string | null;
  /** Pieza asignada por el compañero tras interpretar `requestedWord` */
  assignedPieceId: string | null;
  placements: WordTetrisPlacement[];
  turnHistory: WordTetrisTurnLog[];
  outcome: 'pending' | 'won' | 'lost';
  finishReason: string | null;
}

export interface SolvabilityResult {
  solvable: boolean;
  solutionCount: number;
  checkedNodes: number;
  timedOut: boolean;
}

/**
 * Repertorio finito de 15 poliominós (3 a 7 cuadrados conectados ortogonalmente por sus lados).
 */
export const POLYOMINO_REPERTOIRE: readonly PolyominoDefinition[] = [
  // Tamaño 3 (Triominós)
  {
    id: 'tri-barra',
    label: 'Barra 3',
    size: 3,
    cells: [
      [0, 0],
      [0, 1],
      [0, 2],
    ],
    colorHex: '#00E5FF',
  },
  {
    id: 'tri-escuadra',
    label: 'Escuadra 3',
    size: 3,
    cells: [
      [0, 0],
      [1, 0],
      [1, 1],
    ],
    colorHex: '#00E5FF',
  },
  // Tamaño 4 (Tetrominós)
  {
    id: 'tet-bloque',
    label: 'Cuadro 4',
    size: 4,
    cells: [
      [0, 0],
      [0, 1],
      [1, 0],
      [1, 1],
    ],
    colorHex: '#00E5FF',
  },
  {
    id: 'tet-te',
    label: 'Forma T',
    size: 4,
    cells: [
      [0, 0],
      [0, 1],
      [0, 2],
      [1, 1],
    ],
    colorHex: '#FF007F',
  },
  {
    id: 'tet-zeta',
    label: 'Zigzag 4',
    size: 4,
    cells: [
      [0, 0],
      [0, 1],
      [1, 1],
      [1, 2],
    ],
    colorHex: '#FF007F',
  },
  {
    id: 'tet-ele',
    label: 'Forma L',
    size: 4,
    cells: [
      [0, 0],
      [1, 0],
      [2, 0],
      [2, 1],
    ],
    colorHex: '#A78BFA',
  },
  // Tamaño 5 (Pentominós)
  {
    id: 'pent-cruz',
    label: 'Cruz 5',
    size: 5,
    cells: [
      [0, 1],
      [1, 0],
      [1, 1],
      [1, 2],
      [2, 1],
    ],
    colorHex: '#FF007F',
  },
  {
    id: 'pent-copa',
    label: 'Copa U',
    size: 5,
    cells: [
      [0, 0],
      [0, 2],
      [1, 0],
      [1, 1],
      [1, 2],
    ],
    colorHex: '#A78BFA',
  },
  {
    id: 'pent-bandera',
    label: 'Bloque P',
    size: 5,
    cells: [
      [0, 0],
      [0, 1],
      [1, 0],
      [1, 1],
      [2, 0],
    ],
    colorHex: '#00E5FF',
  },
  {
    id: 'pent-escalera',
    label: 'Escalera W',
    size: 5,
    cells: [
      [0, 0],
      [1, 0],
      [1, 1],
      [2, 1],
      [2, 2],
    ],
    colorHex: '#FF007F',
  },
  {
    id: 'pent-gancho',
    label: 'Gancho F',
    size: 5,
    cells: [
      [0, 1],
      [0, 2],
      [1, 0],
      [1, 1],
      [2, 1],
    ],
    colorHex: '#A78BFA',
  },
  // Tamaño 6 (Hexominós)
  {
    id: 'hex-modulo',
    label: 'Módulo 6',
    size: 6,
    cells: [
      [0, 0],
      [0, 1],
      [0, 2],
      [1, 0],
      [1, 1],
      [1, 2],
    ],
    colorHex: '#A78BFA',
  },
  {
    id: 'hex-arco',
    label: 'Arco 6',
    size: 6,
    cells: [
      [0, 0],
      [0, 1],
      [0, 2],
      [1, 0],
      [1, 2],
      [2, 0],
    ],
    colorHex: '#FF007F',
  },
  {
    id: 'hex-martillo',
    label: 'Martillo 6',
    size: 6,
    cells: [
      [0, 0],
      [0, 1],
      [0, 2],
      [1, 1],
      [2, 1],
      [2, 2],
    ],
    colorHex: '#00E5FF',
  },
  // Tamaño 7 (Heptominós)
  {
    id: 'hep-corona',
    label: 'Corona 7',
    size: 7,
    cells: [
      [0, 0],
      [0, 2],
      [1, 0],
      [1, 1],
      [1, 2],
      [2, 0],
      [2, 2],
    ],
    colorHex: '#A78BFA',
  },
  {
    id: 'hep-rayo',
    label: 'Rayo 7',
    size: 7,
    cells: [
      [0, 0],
      [0, 1],
      [1, 1],
      [1, 2],
      [2, 2],
      [2, 3],
      [3, 3],
    ],
    colorHex: '#FF007F',
  },
];

const PIECE_SLOT_COLORS: readonly [string, string, string] = [
  '#00E5FF',
  '#FF007F',
  '#A78BFA',
];

export const BOARD_ROWS = 6;
export const BOARD_COLS = 6;

function hashStringUint32(input: string): number {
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

export function coordKey(row: number, col: number): string {
  return `${row},${col}`;
}

export function normalizeCells(cells: readonly GridCoord[]): GridCoord[] {
  if (cells.length === 0) return [];
  let minR = Infinity;
  let minC = Infinity;
  for (const [r, c] of cells) {
    if (r < minR) minR = r;
    if (c < minC) minC = c;
  }
  return cells
    .map(([r, c]) => [r - minR, c - minC] as GridCoord)
    .sort((a, b) => (a[0] !== b[0] ? a[0] - b[0] : a[1] - b[1]));
}

/**
 * Comprueba que todos los cuadrados de un poliominó están conectados ortogonalmente por sus lados.
 */
export function isOrthogonallyConnected(cells: readonly GridCoord[]): boolean {
  if (cells.length === 0) return false;
  const set = new Set(cells.map(([r, c]) => coordKey(r, c)));
  const visited = new Set<string>();
  const queue: GridCoord[] = [cells[0]];
  visited.add(coordKey(cells[0][0], cells[0][1]));

  const dirs: readonly GridCoord[] = [
    [1, 0],
    [-1, 0],
    [0, 1],
    [0, -1],
  ];

  while (queue.length > 0) {
    const [r, c] = queue.shift()!;
    for (const [dr, dc] of dirs) {
      const key = coordKey(r + dr, c + dc);
      if (set.has(key) && !visited.has(key)) {
        visited.add(key);
        queue.push([r + dr, c + dc]);
      }
    }
  }

  return visited.size === set.size;
}

export function rotateCells(
  cells: readonly GridCoord[],
  rotation: 0 | 90 | 180 | 270
): GridCoord[] {
  let current = normalizeCells(cells);
  const steps = rotation / 90;
  for (let s = 0; s < steps; s++) {
    // Rotación horaria 90°: (r, c) -> (c, -r)
    current = normalizeCells(current.map(([r, c]) => [c, -r] as GridCoord));
  }
  return current;
}

export function getUniquePieceOrientations(
  cells: readonly GridCoord[]
): Array<{ rotation: 0 | 90 | 180 | 270; cells: GridCoord[] }> {
  const seen = new Set<string>();
  const result: Array<{ rotation: 0 | 90 | 180 | 270; cells: GridCoord[] }> = [];
  const rotations: readonly (0 | 90 | 180 | 270)[] = [0, 90, 180, 270];

  for (const rot of rotations) {
    const rotated = rotateCells(cells, rot);
    const sig = rotated.map(([r, c]) => `${r}:${c}`).join('|');
    if (!seen.has(sig)) {
      seen.add(sig);
      result.push({ rotation: rot, cells: rotated });
    }
  }
  return result;
}

export function getPolyominoById(
  pieceId: string,
  slotIndex?: number
): PolyominoDefinition | undefined {
  const found = POLYOMINO_REPERTOIRE.find((p) => p.id === pieceId);
  if (!found) return undefined;
  if (typeof slotIndex === 'number' && slotIndex >= 0 && slotIndex < 3) {
    return {
      ...found,
      colorHex: PIECE_SLOT_COLORS[slotIndex],
    };
  }
  return found;
}

export function resolveMatchPolyominoes(
  pieceIds: readonly [string, string, string]
): [PolyominoDefinition, PolyominoDefinition, PolyominoDefinition] {
  const fallback = [
    POLYOMINO_REPERTOIRE[0],
    POLYOMINO_REPERTOIRE[3],
    POLYOMINO_REPERTOIRE[7],
  ];
  const resolved = pieceIds.map((id, idx) => {
    const found = POLYOMINO_REPERTOIRE.find((p) => p.id === id) || fallback[idx];
    return {
      ...found,
      colorHex: PIECE_SLOT_COLORS[idx],
    };
  });
  return [resolved[0], resolved[1], resolved[2]];
}

/**
 * Selecciona 3 piezas distintas (entre 3 y 7 cuadrados) de forma determinista y reproducible
 * a partir de una semilla compartida (`match_id` + partida), equilibrando tamaños para favorecer
 * tableros con múltiples soluciones y bajo coste computacional.
 */
export function selectDeterministicPieces(
  seed: string
): [PolyominoDefinition, PolyominoDefinition, PolyominoDefinition] {
  const rng = createMulberry32(hashStringUint32(`pieces:${seed}`));

  const smallPool = POLYOMINO_REPERTOIRE.filter((p) => p.size <= 4);
  const mediumPool = POLYOMINO_REPERTOIRE.filter(
    (p) => p.size >= 4 && p.size <= 5
  );
  const largePool = POLYOMINO_REPERTOIRE.filter((p) => p.size >= 5);

  const pick1 = smallPool[Math.floor(rng() * smallPool.length)];
  const mediumFiltered = mediumPool.filter((p) => p.id !== pick1.id);
  const pick2 = mediumFiltered[Math.floor(rng() * mediumFiltered.length)];
  const largeFiltered = largePool.filter(
    (p) => p.id !== pick1.id && p.id !== pick2.id
  );
  const pick3 = largeFiltered[Math.floor(rng() * largeFiltered.length)];

  return [
    { ...pick1, colorHex: PIECE_SLOT_COLORS[0] },
    { ...pick2, colorHex: PIECE_SLOT_COLORS[1] },
    { ...pick3, colorHex: PIECE_SLOT_COLORS[2] },
  ];
}

function buildTargetCellSet(
  board: Pick<WordTetrisBoard, 'targetCells'>
): Set<string> {
  const set = new Set<string>();
  for (const [r, c] of board.targetCells) {
    set.add(coordKey(r, c));
  }
  return set;
}

/**
 * Auxiliar interno: valida una orientación relativa contra los límites del tablero,
 * las celdas objetivo (`targetSet`) y las celdas ya ocupadas (`occupiedKeys`).
 */
function validateOrientationPlacement(
  rows: number,
  cols: number,
  targetSet: ReadonlySet<string>,
  occupiedKeys: ReadonlySet<string>,
  relativeCells: readonly GridCoord[],
  anchorRow: number,
  anchorCol: number
): GridCoord[] | null {
  const placed: GridCoord[] = [];
  for (const [dr, dc] of relativeCells) {
    const r = anchorRow + dr;
    const c = anchorCol + dc;
    if (r < 0 || r >= rows || c < 0 || c >= cols) {
      return null;
    }
    const key = coordKey(r, c);
    if (!targetSet.has(key) || occupiedKeys.has(key)) {
      return null;
    }
    placed.push([r, c]);
  }
  return placed;
}

/**
 * Comprueba si una pieza con una rotación dada cabe en el tablero a partir de (anchorRow, anchorCol).
 */
export function getPlacedCellsIfValid(
  board: WordTetrisBoard,
  occupiedKeys: ReadonlySet<string>,
  piece: PolyominoDefinition,
  rotation: 0 | 90 | 180 | 270,
  anchorRow: number,
  anchorCol: number,
  targetCellSet?: ReadonlySet<string>
): GridCoord[] | null {
  const targetSet = targetCellSet ?? buildTargetCellSet(board);
  const rotated = rotateCells(piece.cells, rotation);
  return validateOrientationPlacement(
    board.rows,
    board.cols,
    targetSet,
    occupiedKeys,
    rotated,
    anchorRow,
    anchorCol
  );
}

/**
 * Lista todas las colocaciones legales posibles de una pieza concreta en el estado actual del tablero.
 */
export function getLegalPlacementsForPiece(
  board: WordTetrisBoard,
  occupiedKeys: ReadonlySet<string>,
  piece: PolyominoDefinition,
  targetCellSet?: ReadonlySet<string>
): Array<{
  rotation: 0 | 90 | 180 | 270;
  anchorRow: number;
  anchorCol: number;
  cells: GridCoord[];
}> {
  const targetSet = targetCellSet ?? buildTargetCellSet(board);
  const orientations = getUniquePieceOrientations(piece.cells);
  const placements: Array<{
    rotation: 0 | 90 | 180 | 270;
    anchorRow: number;
    anchorCol: number;
    cells: GridCoord[];
  }> = [];

  for (const orient of orientations) {
    for (let r = 0; r < board.rows; r++) {
      for (let c = 0; c < board.cols; c++) {
        const cells = validateOrientationPlacement(
          board.rows,
          board.cols,
          targetSet,
          occupiedKeys,
          orient.cells,
          r,
          c
        );
        if (cells) {
          placements.push({
            rotation: orient.rotation,
            anchorRow: r,
            anchorCol: c,
            cells,
          });
        }
      }
    }
  }

  return placements;
}

/**
 * Busca la colocación válida más cercana cuando el jugador toca o pasa el ratón por una celda del tablero
 * con una pieza y rotación determinadas (mejora notablemente la ergonomía táctil en móvil).
 */
export function resolveSmartAnchorPlacement(
  board: WordTetrisBoard,
  occupiedKeys: ReadonlySet<string>,
  piece: PolyominoDefinition,
  rotation: 0 | 90 | 180 | 270,
  tappedRow: number,
  tappedCol: number,
  targetCellSet?: ReadonlySet<string>
): { anchorRow: number; anchorCol: number; cells: GridCoord[] } | null {
  const targetSet = targetCellSet ?? buildTargetCellSet(board);
  const rotated = rotateCells(piece.cells, rotation);

  // 1) Intento directo usando la celda tocada como ancla (0,0) de la pieza
  const direct = validateOrientationPlacement(
    board.rows,
    board.cols,
    targetSet,
    occupiedKeys,
    rotated,
    tappedRow,
    tappedCol
  );
  if (direct) {
    return { anchorRow: tappedRow, anchorCol: tappedCol, cells: direct };
  }

  // 2) Intento por cualquier celda de la pieza que cubra exactamente (tappedRow, tappedCol)
  for (const [dr, dc] of rotated) {
    const anchorRow = tappedRow - dr;
    const anchorCol = tappedCol - dc;
    const candidate = validateOrientationPlacement(
      board.rows,
      board.cols,
      targetSet,
      occupiedKeys,
      rotated,
      anchorRow,
      anchorCol
    );
    if (candidate) {
      return { anchorRow, anchorCol, cells: candidate };
    }
  }

  return null;
}

/**
 * Validador exacto de resolubilidad (backtracking con poda por componentes conexas y heurística MRV + bitmasks).
 * Comprueba en pocos milisegundos si las celdas vacías del tablero pueden cubrirse exactamente con las 3 piezas
 * disponibles y cuántas soluciones distintas existen (hasta `maxSolutions`).
 */
export function validateBoardSolvability(
  board: Pick<WordTetrisBoard, 'rows' | 'cols' | 'targetCells'>,
  pieces: readonly PolyominoDefinition[],
  occupiedKeys: ReadonlySet<string> = new Set(),
  options?: { maxSolutions?: number; maxNodes?: number }
): SolvabilityResult {
  const maxSolutions = options?.maxSolutions ?? 3;
  const maxNodes = options?.maxNodes ?? 6000;

  const remaining: GridCoord[] = board.targetCells.filter(
    ([r, c]) => !occupiedKeys.has(coordKey(r, c))
  );

  if (remaining.length === 0) {
    return { solvable: true, solutionCount: 1, checkedNodes: 1, timedOut: false };
  }

  if (pieces.length === 0) {
    return { solvable: false, solutionCount: 0, checkedNodes: 1, timedOut: false };
  }

  const minPieceSize = Math.min(...pieces.map((p) => p.cells.length));
  if (remaining.length < minPieceSize) {
    return { solvable: false, solutionCount: 0, checkedNodes: 1, timedOut: false };
  }

  // Mapa rápido coord -> índice 0..N-1 para representar estados con BigInt bitmask (soporta cualquier tamaño)
  const indexByKey = new Map<string, number>();
  remaining.forEach(([r, c], idx) => {
    indexByKey.set(coordKey(r, c), idx);
  });

  // Poda inicial: si alguna componente conexa de huecos tiene menos celdas que la pieza más pequeña, es irresoluble
  const visitedComp = new Uint8Array(remaining.length);
  const dirs: readonly GridCoord[] = [
    [1, 0],
    [-1, 0],
    [0, 1],
    [0, -1],
  ];
  for (let i = 0; i < remaining.length; i++) {
    if (visitedComp[i]) continue;
    let compSize = 0;
    const queue = [i];
    visitedComp[i] = 1;
    while (queue.length > 0) {
      const curr = queue.pop()!;
      compSize += 1;
      const [r, c] = remaining[curr];
      for (const [dr, dc] of dirs) {
        const neighborIdx = indexByKey.get(coordKey(r + dr, c + dc));
        if (neighborIdx !== undefined && !visitedComp[neighborIdx]) {
          visitedComp[neighborIdx] = 1;
          queue.push(neighborIdx);
        }
      }
    }
    if (compSize < minPieceSize) {
      return { solvable: false, solutionCount: 0, checkedNodes: 1, timedOut: false };
    }
  }

  // Precomputar todas las colocaciones posibles (deduplicadas por conjunto de celdas cubiertas)
  const placementMasks: bigint[] = [];
  const placementsByCell: number[][] = Array.from(
    { length: remaining.length },
    () => []
  );
  const seenPlacementSig = new Set<string>();

  for (let pIdx = 0; pIdx < pieces.length; pIdx++) {
    const piece = pieces[pIdx];
    const orientations = getUniquePieceOrientations(piece.cells);

    for (const orient of orientations) {
      for (let r = 0; r < board.rows; r++) {
        for (let c = 0; c < board.cols; c++) {
          let mask = 0n;
          const coveredIndices: number[] = [];
          let valid = true;

          for (const [dr, dc] of orient.cells) {
            const idx = indexByKey.get(coordKey(r + dr, c + dc));
            if (idx === undefined) {
              valid = false;
              break;
            }
            mask |= 1n << BigInt(idx);
            coveredIndices.push(idx);
          }

          if (!valid) continue;
          const sig = `${pIdx}:${mask.toString(16)}`;
          if (seenPlacementSig.has(sig)) continue;
          seenPlacementSig.add(sig);

          const placementId = placementMasks.length;
          placementMasks.push(mask);
          for (const cellIdx of coveredIndices) {
            placementsByCell[cellIdx].push(placementId);
          }
        }
      }
    }
  }

  // Si alguna celda vacía no puede ser cubierta por ninguna pieza, el tablero es inmediatamente irresoluble
  for (let i = 0; i < remaining.length; i++) {
    if (placementsByCell[i].length === 0) {
      return { solvable: false, solutionCount: 0, checkedNodes: 1, timedOut: false };
    }
  }

  const fullMask = (1n << BigInt(remaining.length)) - 1n;
  let solutionCount = 0;
  let checkedNodes = 0;
  let timedOut = false;

  const backtrack = (usedMask: bigint) => {
    if (solutionCount >= maxSolutions) return;
    if (checkedNodes >= maxNodes) {
      timedOut = true;
      return;
    }
    checkedNodes += 1;

    if (usedMask === fullMask) {
      solutionCount += 1;
      return;
    }

    // Heurística MRV: elegir la celda vacía con el menor número de colocaciones válidas restantes
    let bestCell = -1;
    let bestCandidates: number[] | null = null;
    let bestCount = Infinity;

    for (let i = 0; i < remaining.length; i++) {
      if ((usedMask & (1n << BigInt(i))) !== 0n) continue;
      const list = placementsByCell[i];
      let validCount = 0;
      for (let k = 0; k < list.length; k++) {
        if ((usedMask & placementMasks[list[k]]) === 0n) {
          validCount += 1;
          if (validCount >= bestCount) break;
        }
      }
      if (validCount === 0) {
        return; // Poda inmediata
      }
      if (validCount < bestCount) {
        bestCount = validCount;
        bestCell = i;
        bestCandidates = list;
        if (validCount === 1) break;
      }
    }

    if (bestCell === -1 || !bestCandidates) return;

    for (let k = 0; k < bestCandidates.length; k++) {
      const pMask = placementMasks[bestCandidates[k]];
      if ((usedMask & pMask) !== 0n) continue;
      backtrack(usedMask | pMask);
      if (solutionCount >= maxSolutions || timedOut) return;
    }
  };

  backtrack(0n);

  return {
    solvable: solutionCount > 0,
    solutionCount,
    checkedNodes,
    timedOut,
  };
}

/**
 * Genera de forma reproducible un tablero compacto (6x6) y comprueba mediante `validateBoardSolvability`
 * que existe al menos una solución válida (preferiblemente múltiples soluciones >= 2).
 */
export function generateValidatedSolvableBoard(
  seed: string,
  pieces: readonly [PolyominoDefinition, PolyominoDefinition, PolyominoDefinition]
): WordTetrisBoard {
  const rng = createMulberry32(hashStringUint32(`board:${seed}`));
  const orientationsByPiece = pieces.map((p) =>
    getUniquePieceOrientations(p.cells)
  );

  let bestBoard: WordTetrisBoard | null = null;

  for (let attempt = 0; attempt < 24; attempt++) {
    const occupied = new Set<string>();
    const targetCells: GridCoord[] = [];
    // Objetivo de 4 piezas (entre ~15 y 22 cuadrados) para partidas ágiles y tácticas
    const targetPieceCount = attempt < 16 ? 4 : 3;

    // Garantizar variedad empezando con una permutación de las 3 piezas
    const pieceOrder = [0, 1, 2, Math.floor(rng() * 3)];
    for (let i = pieceOrder.length - 1; i > 0; i--) {
      const j = Math.floor(rng() * (i + 1));
      [pieceOrder[i], pieceOrder[j]] = [pieceOrder[j], pieceOrder[i]];
    }

    for (let step = 0; step < targetPieceCount; step++) {
      const pieceIdx = pieceOrder[step % pieceOrder.length];
      const orients = orientationsByPiece[pieceIdx];
      const candidates: GridCoord[][] = [];

      for (const orient of orients) {
        for (let r = 0; r < BOARD_ROWS; r++) {
          for (let c = 0; c < BOARD_COLS; c++) {
            let valid = true;
            let touchesExisting = occupied.size === 0;
            const cells: GridCoord[] = [];

            for (const [dr, dc] of orient.cells) {
              const nr = r + dr;
              const nc = c + dc;
              if (nr < 0 || nr >= BOARD_ROWS || nc < 0 || nc >= BOARD_COLS) {
                valid = false;
                break;
              }
              const key = coordKey(nr, nc);
              if (occupied.has(key)) {
                valid = false;
                break;
              }
              if (!touchesExisting) {
                if (
                  occupied.has(coordKey(nr + 1, nc)) ||
                  occupied.has(coordKey(nr - 1, nc)) ||
                  occupied.has(coordKey(nr, nc + 1)) ||
                  occupied.has(coordKey(nr, nc - 1))
                ) {
                  touchesExisting = true;
                }
              }
              cells.push([nr, nc]);
            }

            if (valid && touchesExisting) {
              candidates.push(cells);
            }
          }
        }
      }

      if (candidates.length === 0) break;

      // Preferir posiciones compactas cerca del centro para generar tableros con múltiples soluciones
      candidates.sort((a, b) => {
        const score = (list: GridCoord[]) => {
          let s = 0;
          for (const [r, c] of list) {
            s += Math.abs(r - 2.5) + Math.abs(c - 2.5);
          }
          return s;
        };
        return score(a) - score(b);
      });

      const topSlice = Math.max(1, Math.min(8, candidates.length));
      const chosen = candidates[Math.floor(rng() * topSlice)];
      for (const cell of chosen) {
        const key = coordKey(cell[0], cell[1]);
        occupied.add(key);
        targetCells.push(cell);
      }
    }

    if (targetCells.length < 10) continue;

    // Centrar la silueta dentro de la rejilla 6x6
    const normalized = normalizeCells(targetCells);
    let maxR = 0;
    let maxC = 0;
    for (const [r, c] of normalized) {
      if (r > maxR) maxR = r;
      if (c > maxC) maxC = c;
    }
    const offsetR = Math.floor((BOARD_ROWS - (maxR + 1)) / 2);
    const offsetC = Math.floor((BOARD_COLS - (maxC + 1)) / 2);
    const centered: GridCoord[] = normalized.map(([r, c]) => [
      r + offsetR,
      c + offsetC,
    ]);

    const candidateBoard: WordTetrisBoard = {
      rows: BOARD_ROWS,
      cols: BOARD_COLS,
      targetCells: centered,
      solutionCount: 0,
    };

    const validation = validateBoardSolvability(candidateBoard, pieces, new Set(), {
      maxSolutions: 4,
      maxNodes: 4000,
    });

    if (!validation.solvable) {
      continue;
    }

    candidateBoard.solutionCount = validation.solutionCount;

    if (
      !bestBoard ||
      candidateBoard.solutionCount > bestBoard.solutionCount ||
      (candidateBoard.solutionCount === bestBoard.solutionCount &&
        candidateBoard.targetCells.length > bestBoard.targetCells.length)
    ) {
      bestBoard = candidateBoard;
    }

    if (candidateBoard.solutionCount >= 2 && candidateBoard.targetCells.length >= 14) {
      return candidateBoard;
    }
  }

  if (bestBoard) {
    return bestBoard;
  }

  // Respaldo determinista garantizado: 2 copias de la primera pieza colocadas en paralelo
  const fallbackCells: GridCoord[] = [
    ...pieces[0].cells.map(([r, c]) => [r + 1, c + 1] as GridCoord),
  ];
  const fallbackValidation = validateBoardSolvability(
    { rows: BOARD_ROWS, cols: BOARD_COLS, targetCells: fallbackCells },
    pieces
  );
  return {
    rows: BOARD_ROWS,
    cols: BOARD_COLS,
    targetCells: fallbackCells,
    solutionCount: Math.max(1, fallbackValidation.solutionCount),
  };
}

/**
 * Crea el estado inicial compartido de la Etapa 1 a partir de `match_id`, `seed` y los dos jugadores.
 */
export function createInitialWordTetrisGameState(
  seed: string,
  user1Id: string,
  user2Id: string
): WordTetrisGameState {
  const pieces = selectDeterministicPieces(seed);
  const board = generateValidatedSolvableBoard(seed, pieces);

  return {
    version: 1,
    seed,
    pieceIds: [pieces[0].id, pieces[1].id, pieces[2].id],
    board,
    phase: 'naming',
    namedBy: {},
    turnNumber: 1,
    requesterId: user1Id,
    responderId: user2Id,
    turnStep: 'request_word',
    requestedWord: null,
    assignedPieceId: null,
    placements: [],
    turnHistory: [],
    outcome: 'pending',
    finishReason: null,
  };
}

export function getOccupiedCellKeys(
  placements: readonly WordTetrisPlacement[]
): Set<string> {
  const set = new Set<string>();
  for (const placement of placements) {
    for (const [r, c] of placement.cells) {
      set.add(coordKey(r, c));
    }
  }
  return set;
}

/**
 * Evalúa tras una colocación si el tablero está completo (victoria conjunta)
 * o si ya no es posible continuar (derrota conjunta).
 */
export function evaluateBoardAfterPlacement(
  board: WordTetrisBoard,
  placements: readonly WordTetrisPlacement[],
  pieces: readonly PolyominoDefinition[]
): {
  status: 'continue' | 'won' | 'lost';
  remainingCells: number;
  reason: string | null;
} {
  const occupied = getOccupiedCellKeys(placements);
  const remainingCells = board.targetCells.filter(
    ([r, c]) => !occupied.has(coordKey(r, c))
  ).length;

  if (remainingCells === 0) {
    return {
      status: 'won',
      remainingCells: 0,
      reason:
        '¡Tablero completado! Habéis coordinado vuestros vocabularios privados hasta encajar cada hueco.',
    };
  }

  const anyLegalMove = pieces.some(
    (piece) => getLegalPlacementsForPiece(board, occupied, piece).length > 0
  );

  if (!anyLegalMove) {
    return {
      status: 'lost',
      remainingCells,
      reason:
        'Ninguna de las 3 piezas disponibles cabe en los huecos restantes del tablero.',
    };
  }

  const solvability = validateBoardSolvability(board, pieces, occupied, {
    maxSolutions: 1,
    maxNodes: 5000,
  });

  if (!solvability.solvable && !solvability.timedOut) {
    return {
      status: 'lost',
      remainingCells,
      reason:
        'Quedaron huecos imposibles de completar con las 3 piezas disponibles.',
    };
  }

  return {
    status: 'continue',
    remainingCells,
    reason: null,
  };
}
