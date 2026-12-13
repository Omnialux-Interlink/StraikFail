import React, { useEffect, useMemo, useState } from 'react';
import {
  Check,
  CheckCircle2,
  Grid,
  History,
  Lock,
  RotateCw,
  Send,
  ShieldCheck,
  Sparkles,
  XCircle,
} from 'lucide-react';
import {
  GridCoord,
  PolyominoDefinition,
  WordTetrisGameState,
  WordTetrisPlacement,
  coordKey,
  evaluateBoardAfterPlacement,
  getLegalPlacementsForPiece,
  getOccupiedCellKeys,
  getPlacedCellsIfValid,
  resolveMatchPolyominoes,
  resolveSmartAnchorPlacement,
  rotateCells,
} from '../../lib/wordTetrisEngine';

interface PrivateWordTetrisGameProps {
  gameState: WordTetrisGameState;
  currentUserId: string;
  partnerId: string;
  partnerName: string;
  ownPieceNames: Record<string, string>;
  submitting: boolean;
  onSavePrivateNames: (
    pieceNames: Record<string, string>,
    nextGameState: WordTetrisGameState
  ) => Promise<void>;
  onUpdateGameState: (nextGameState: WordTetrisGameState) => Promise<void>;
  onFinishGame: (params: {
    outcome: 'won' | 'lost';
    summary: string;
    score: number;
    finalGameState: WordTetrisGameState;
  }) => Promise<void>;
}

const EXAMPLE_PLACEHOLDERS = [
  'Ej. martillo',
  'Ej. lechuga',
  'Ej. rayo',
] as const;

interface PolyominoPreviewProps {
  piece: PolyominoDefinition;
  rotation?: 0 | 90 | 180 | 270;
  cellSize?: number;
}

const PolyominoPreview: React.FC<PolyominoPreviewProps> = ({
  piece,
  rotation = 0,
  cellSize = 16,
}) => {
  const cells = useMemo(
    () => rotateCells(piece.cells, rotation),
    [piece.cells, rotation]
  );

  const { rows, cols, cellSet } = useMemo(() => {
    let maxR = 0;
    let maxC = 0;
    const set = new Set<string>();
    for (const [r, c] of cells) {
      if (r > maxR) maxR = r;
      if (c > maxC) maxC = c;
      set.add(coordKey(r, c));
    }
    return { rows: maxR + 1, cols: maxC + 1, cellSet: set };
  }, [cells]);

  return (
    <div
      className="inline-grid gap-[3px] p-1.5 rounded-lg bg-[#0F0F13] border border-[#2A2A35]"
      style={{
        gridTemplateColumns: `repeat(${cols}, ${cellSize}px)`,
        gridTemplateRows: `repeat(${rows}, ${cellSize}px)`,
      }}
      aria-label={`Pieza de ${piece.size} cuadrados`}
    >
      {Array.from({ length: rows * cols }).map((_, idx) => {
        const r = Math.floor(idx / cols);
        const c = idx % cols;
        const filled = cellSet.has(coordKey(r, c));
        return (
          <span
            key={idx}
            className="rounded-[3px] block"
            style={
              filled
                ? {
                    backgroundColor: piece.colorHex,
                    boxShadow: `0 0 8px ${piece.colorHex}55`,
                  }
                : {
                    backgroundColor: 'transparent',
                  }
            }
          />
        );
      })}
    </div>
  );
};

export const PrivateWordTetrisGame: React.FC<PrivateWordTetrisGameProps> = ({
  gameState,
  currentUserId,
  partnerId,
  partnerName,
  ownPieceNames,
  submitting,
  onSavePrivateNames,
  onUpdateGameState,
  onFinishGame,
}) => {
  const pieces = useMemo(
    () => resolveMatchPolyominoes(gameState.pieceIds),
    [gameState.pieceIds]
  );

  const pieceById = useMemo(() => {
    const map = new Map<string, PolyominoDefinition>();
    pieces.forEach((p) => map.set(p.id, p));
    return map;
  }, [pieces]);

  // Borrador local de los 3 nombres privados en fase `naming`
  const [nameDrafts, setNameDrafts] = useState<Record<string, string>>(() => ({
    ...ownPieceNames,
  }));

  // Estado local de interacción del turno (solo del jugador activo)
  const [selectedAssignPieceId, setSelectedAssignPieceId] =
    useState<string>('');
  const [rotation, setRotation] = useState<0 | 90 | 180 | 270>(0);
  const [selectedPlacement, setSelectedPlacement] = useState<{
    anchorRow: number;
    anchorCol: number;
    cells: GridCoord[];
  } | null>(null);
  const [hoveredPlacement, setHoveredPlacement] = useState<{
    anchorRow: number;
    anchorCol: number;
    cells: GridCoord[];
  } | null>(null);
  const [namingError, setNamingError] = useState<string | null>(null);

  useEffect(() => {
    if (Object.keys(ownPieceNames).length > 0) {
      setNameDrafts((prev) => ({
        ...ownPieceNames,
        ...prev,
      }));
    }
  }, [ownPieceNames]);

  // Reiniciar controles locales al cambiar de turno o paso
  useEffect(() => {
    setSelectedAssignPieceId('');
    setRotation(0);
    setSelectedPlacement(null);
    setHoveredPlacement(null);
  }, [gameState.turnNumber, gameState.turnStep, gameState.assignedPieceId]);

  // Atajo de teclado 'R' para rotar en escritorio durante colocación
  const isRequester = gameState.requesterId === currentUserId;
  const isResponder = gameState.responderId === currentUserId;
  const canPlaceNow =
    gameState.phase === 'playing' &&
    gameState.turnStep === 'place_piece' &&
    isRequester &&
    Boolean(gameState.assignedPieceId);

  useEffect(() => {
    if (!canPlaceNow) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'r' || event.key === 'R') {
        setRotation((prev) => (((prev + 90) % 360) as 0 | 90 | 180 | 270));
        setSelectedPlacement(null);
        setHoveredPlacement(null);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [canPlaceNow]);

  const targetCellSet = useMemo(() => {
    const set = new Set<string>();
    gameState.board.targetCells.forEach(([r, c]) => set.add(coordKey(r, c)));
    return set;
  }, [gameState.board.targetCells]);

  const occupiedKeys = useMemo(
    () => getOccupiedCellKeys(gameState.placements),
    [gameState.placements]
  );

  const cellOwnerMap = useMemo(() => {
    const map = new Map<
      string,
      { colorHex: string; turnNumber: number; pieceId: string }
    >();
    gameState.placements.forEach((pl) => {
      const piece = pieceById.get(pl.pieceId);
      const colorHex = piece?.colorHex || '#00E5FF';
      pl.cells.forEach(([r, c]) => {
        map.set(coordKey(r, c), {
          colorHex,
          turnNumber: pl.turnNumber,
          pieceId: pl.pieceId,
        });
      });
    });
    return map;
  }, [gameState.placements, pieceById]);

  const assignedPiece = useMemo(
    () =>
      gameState.assignedPieceId
        ? pieceById.get(gameState.assignedPieceId) ?? null
        : null,
    [gameState.assignedPieceId, pieceById]
  );

  const legalPlacementsForAssigned = useMemo(() => {
    if (!assignedPiece) return [];
    return getLegalPlacementsForPiece(
      gameState.board,
      occupiedKeys,
      assignedPiece,
      targetCellSet
    );
  }, [assignedPiece, gameState.board, occupiedKeys, targetCellSet]);

  const activePreviewCells = useMemo(() => {
    const source = selectedPlacement || hoveredPlacement;
    const set = new Set<string>();
    source?.cells.forEach(([r, c]) => set.add(coordKey(r, c)));
    return set;
  }, [selectedPlacement, hoveredPlacement]);

  const hasNamedSelf = Boolean(gameState.namedBy[currentUserId]);
  const hasNamedPartner = Boolean(gameState.namedBy[partnerId]);

  const totalTargetCells = gameState.board.targetCells.length;
  const filledTargetCells = occupiedKeys.size;
  const progressPercent =
    totalTargetCells > 0
      ? Math.round((filledTargetCells / totalTargetCells) * 100)
      : 0;

  // ============================================================================
  // ACCIÓN 1: GUARDAR LOS 3 NOMBRES PRIVADOS (FASE `naming`)
  // ============================================================================
  const handleSubmitPrivateNames = async (
    e: React.FormEvent<HTMLFormElement>
  ) => {
    e.preventDefault();
    if (submitting) return;

    const cleaned: Record<string, string> = {};
    const normalizedSet = new Set<string>();

    for (const piece of pieces) {
      const word = (nameDrafts[piece.id] || '').trim();
      if (!word) {
        setNamingError('Asigna un nombre secreto a cada una de las 3 piezas.');
        return;
      }
      const lower = word.toLowerCase();
      if (normalizedSet.has(lower)) {
        setNamingError('Usa 3 palabras distintas para evitar confusiones.');
        return;
      }
      normalizedSet.add(lower);
      cleaned[piece.id] = word;
    }

    setNamingError(null);
    const nextNamedBy = {
      ...gameState.namedBy,
      [currentUserId]: true,
    };
    const bothNamed = Boolean(nextNamedBy[currentUserId] && nextNamedBy[partnerId]);

    const nextGameState: WordTetrisGameState = {
      ...gameState,
      namedBy: nextNamedBy,
      phase: bothNamed ? 'playing' : 'naming',
    };

    await onSavePrivateNames(cleaned, nextGameState);
  };

  // ============================================================================
  // ACCIÓN 2: PEDIR UNA PIEZA USANDO LA PALABRA SECRETA PROPIA (`request_word`)
  // ============================================================================
  const handleRequestWord = async (word: string) => {
    if (submitting || !isRequester || gameState.turnStep !== 'request_word') {
      return;
    }

    const nextGameState: WordTetrisGameState = {
      ...gameState,
      turnStep: 'interpret_assign',
      requestedWord: word,
      assignedPieceId: null,
    };

    await onUpdateGameState(nextGameState);
  };

  // ============================================================================
  // ACCIÓN 3: EL COMPAÑERO INTERPRETA LA PALABRA Y ASIGNA UNA PIEZA (`interpret_assign`)
  // ============================================================================
  const handleConfirmAssignPiece = async () => {
    if (
      submitting ||
      !isResponder ||
      gameState.turnStep !== 'interpret_assign' ||
      !selectedAssignPieceId ||
      !gameState.requestedWord
    ) {
      return;
    }

    const chosenPiece = pieceById.get(selectedAssignPieceId);
    if (!chosenPiece) return;

    const legalMoves = getLegalPlacementsForPiece(
      gameState.board,
      occupiedKeys,
      chosenPiece,
      targetCellSet
    );

    // Si la pieza asignada a partir de la interpretación NO cabe en ningún hueco -> Derrota conjunta
    if (legalMoves.length === 0) {
      const reason = `La pieza de ${chosenPiece.size} cuadrados asignada tras interpretar «${gameState.requestedWord}» no cabe en ningún hueco disponible del tablero.`;
      const finalGameState: WordTetrisGameState = {
        ...gameState,
        phase: 'finished',
        assignedPieceId: chosenPiece.id,
        outcome: 'lost',
        finishReason: reason,
        turnHistory: [
          ...gameState.turnHistory,
          {
            turnNumber: gameState.turnNumber,
            requesterId: gameState.requesterId,
            responderId: gameState.responderId,
            requestedWord: gameState.requestedWord,
            assignedPieceId: chosenPiece.id,
            placed: false,
            reason,
          },
        ],
      };

      await onFinishGame({
        outcome: 'lost',
        summary: `${reason} Derrota conjunta registrada: podéis avanzar a la Etapa 2 sin bloqueo.`,
        score: filledTargetCells * 15,
        finalGameState,
      });
      return;
    }

    const nextGameState: WordTetrisGameState = {
      ...gameState,
      turnStep: 'place_piece',
      assignedPieceId: chosenPiece.id,
    };

    await onUpdateGameState(nextGameState);
  };

  // ============================================================================
  // ACCIÓN 4: COLOCAR LA PIEZA ASIGNADA EN EL TABLERO (`place_piece`)
  // ============================================================================
  const handleConfirmPlacement = async (placementOverride?: {
    anchorRow: number;
    anchorCol: number;
    cells: GridCoord[];
  }) => {
    const target = placementOverride || selectedPlacement;
    if (
      submitting ||
      !canPlaceNow ||
      !assignedPiece ||
      !target ||
      !gameState.requestedWord
    ) {
      return;
    }

    const verifiedCells = getPlacedCellsIfValid(
      gameState.board,
      occupiedKeys,
      assignedPiece,
      rotation,
      target.anchorRow,
      target.anchorCol,
      targetCellSet
    );
    if (!verifiedCells) return;

    const newPlacement: WordTetrisPlacement = {
      id: `turn-${gameState.turnNumber}-${Date.now()}`,
      turnNumber: gameState.turnNumber,
      pieceId: assignedPiece.id,
      rotation,
      anchorRow: target.anchorRow,
      anchorCol: target.anchorCol,
      cells: verifiedCells,
      placedBy: currentUserId,
      requestedWord: gameState.requestedWord,
    };

    const nextPlacements = [...gameState.placements, newPlacement];
    const nextHistory = [
      ...gameState.turnHistory,
      {
        turnNumber: gameState.turnNumber,
        requesterId: gameState.requesterId,
        responderId: gameState.responderId,
        requestedWord: gameState.requestedWord,
        assignedPieceId: assignedPiece.id,
        placed: true,
      },
    ];

    const evaluation = evaluateBoardAfterPlacement(
      gameState.board,
      nextPlacements,
      pieces
    );

    if (evaluation.status === 'won' || evaluation.status === 'lost') {
      const finalGameState: WordTetrisGameState = {
        ...gameState,
        phase: 'finished',
        placements: nextPlacements,
        turnHistory: nextHistory,
        outcome: evaluation.status,
        finishReason: evaluation.reason,
      };

      const score =
        evaluation.status === 'won'
          ? 300 + Math.max(0, 120 - gameState.turnNumber * 10)
          : (totalTargetCells - evaluation.remainingCells) * 15;

      await onFinishGame({
        outcome: evaluation.status,
        summary:
          evaluation.reason ||
          (evaluation.status === 'won'
            ? '¡Tablero completado en equipo!'
            : 'El tablero quedó sin continuación posible.'),
        score,
        finalGameState,
      });
      return;
    }

    // Siguiente turno alterno
    const nextGameState: WordTetrisGameState = {
      ...gameState,
      placements: nextPlacements,
      turnHistory: nextHistory,
      turnNumber: gameState.turnNumber + 1,
      requesterId: gameState.responderId,
      responderId: gameState.requesterId,
      turnStep: 'request_word',
      requestedWord: null,
      assignedPieceId: null,
    };

    await onUpdateGameState(nextGameState);
  };

  const handleCellClick = (row: number, col: number) => {
    if (!canPlaceNow || !assignedPiece) return;
    const resolved = resolveSmartAnchorPlacement(
      gameState.board,
      occupiedKeys,
      assignedPiece,
      rotation,
      row,
      col,
      targetCellSet
    );
    if (!resolved) return;

    // Si ya estaba preseleccionada esta misma posición, confirmar directamente al segundo toque
    if (
      selectedPlacement &&
      selectedPlacement.anchorRow === resolved.anchorRow &&
      selectedPlacement.anchorCol === resolved.anchorCol
    ) {
      void handleConfirmPlacement(resolved);
      return;
    }

    setSelectedPlacement(resolved);
  };

  const handleCellHover = (row: number, col: number) => {
    if (!canPlaceNow || !assignedPiece) return;
    const resolved = resolveSmartAnchorPlacement(
      gameState.board,
      occupiedKeys,
      assignedPiece,
      rotation,
      row,
      col,
      targetCellSet
    );
    setHoveredPlacement(resolved);
  };

  const handleConcedeDefeat = async () => {
    if (submitting) return;
    const reason =
      'Partida cerrada como derrota conjunta. Vuestros vocabularios se revelan y podéis avanzar a la Etapa 2 sin bloqueo.';
    const finalGameState: WordTetrisGameState = {
      ...gameState,
      phase: 'finished',
      outcome: 'lost',
      finishReason: reason,
    };
    await onFinishGame({
      outcome: 'lost',
      summary: reason,
      score: filledTargetCells * 10,
      finalGameState,
    });
  };

  // ============================================================================
  // RENDER FASE 1: ASIGNACIÓN DE NOMBRES PRIVADOS (`naming`)
  // ============================================================================
  if (gameState.phase === 'naming') {
    return (
      <div className="space-y-5">
        <div className="bg-[#0F0F13] border border-[#2A2A35] rounded-2xl p-4 space-y-2">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2 text-xs font-bold text-[#00E5FF]">
              <Lock className="w-4 h-4 shrink-0" />
              <span>Fase 1 de 2 · Bautiza tus 3 piezas en secreto</span>
            </div>
            <span className="font-mono text-[10px] text-[#8B8B99]">
              3 A 7 CUADRADOS · SEMILLA COMPARTIDA
            </span>
          </div>
          <p className="text-xs text-[#8B8B99] leading-relaxed">
            Ambos veis exactamente las mismas 3 piezas geométricas. Inventa un nombre personal para cada una (por ejemplo «martillo», «lechuga», «rayo»). {partnerName} no verá tus palabras: durante la partida solo recibirá la palabra que pidas y tendrá que intuir a qué pieza te refieres.
          </p>
        </div>

        {hasNamedSelf ? (
          <div className="bg-[#0F0F13] border border-[#00E5FF]/45 rounded-2xl p-5 space-y-4">
            <div className="flex items-center gap-2.5">
              <CheckCircle2 className="w-5 h-5 text-[#00E5FF] shrink-0" />
              <div>
                <h4 className="text-sm font-bold text-white">
                  Tus 3 nombres privados están guardados y ocultos
                </h4>
                <p className="text-xs text-[#8B8B99]">
                  {hasNamedPartner
                    ? 'Ambos habéis terminado. Preparando tablero validado...'
                    : `Esperando a que ${partnerName} asigne sus 3 nombres secretos para revelar el tablero común.`}
                </p>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              {pieces.map((piece) => (
                <div
                  key={piece.id}
                  className="rounded-xl bg-[#1A1A24] border border-[#2A2A35] p-3 flex flex-col items-center gap-2.5 text-center"
                >
                  <PolyominoPreview piece={piece} cellSize={15} />
                  <div>
                    <p className="text-xs font-bold text-[#00E5FF]">
                      «{ownPieceNames[piece.id] || nameDrafts[piece.id] || '—'}»
                    </p>
                    <p className="text-[10px] font-mono text-[#8B8B99]">
                      {piece.size} cuadrados · Solo visible para ti
                    </p>
                  </div>
                </div>
              ))}
            </div>

            <div className="flex flex-wrap items-center justify-end gap-2 pt-1">
              <button
                type="button"
                disabled={submitting}
                onClick={handleConcedeDefeat}
                className="min-h-[40px] px-4 py-2 rounded-full bg-[#1A1A24] border border-[#FF007F]/50 text-[#FF007F] hover:bg-[#FF007F] hover:text-white text-xs font-semibold transition-colors cursor-pointer disabled:opacity-50"
              >
                Cerrar como derrota y pasar a Etapa 2
              </button>
            </div>
          </div>
        ) : (
          <form onSubmit={handleSubmitPrivateNames} className="space-y-4">
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              {pieces.map((piece, idx) => (
                <div
                  key={piece.id}
                  className="rounded-2xl bg-[#0F0F13] border border-[#2A2A35] p-4 flex flex-col justify-between gap-3"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-bold text-white">
                      Pieza {idx + 1}
                    </span>
                    <span
                      className="text-[10px] font-mono font-bold px-2 py-0.5 rounded-full bg-[#1A1A24] border border-[#2A2A35]"
                      style={{ color: piece.colorHex }}
                    >
                      {piece.size} cuadros
                    </span>
                  </div>

                  <div className="flex items-center justify-center py-2 min-h-[84px]">
                    <PolyominoPreview piece={piece} cellSize={16} />
                  </div>

                  <div>
                    <label className="block text-[11px] text-[#8B8B99] mb-1">
                      Tu nombre secreto
                    </label>
                    <input
                      type="text"
                      required
                      maxLength={24}
                      value={nameDrafts[piece.id] || ''}
                      onChange={(e) => {
                        setNamingError(null);
                        setNameDrafts((prev) => ({
                          ...prev,
                          [piece.id]: e.target.value,
                        }));
                      }}
                      placeholder={EXAMPLE_PLACEHOLDERS[idx]}
                      className="w-full bg-transparent border-0 border-b border-[#2A2A35] focus:border-[#00E5FF] focus:outline-none py-1.5 text-sm text-white transition-colors"
                    />
                  </div>
                </div>
              ))}
            </div>

            {namingError && (
              <p className="text-xs text-[#FF007F] font-semibold">
                {namingError}
              </p>
            )}

            <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
              <button
                type="button"
                disabled={submitting}
                onClick={handleConcedeDefeat}
                className="min-h-[42px] px-4 py-2 rounded-full bg-[#0F0F13] border border-[#FF007F]/50 text-[#FF007F] hover:bg-[#FF007F] hover:text-white text-xs font-semibold transition-colors cursor-pointer disabled:opacity-50"
              >
                Registrar derrota y pasar a Etapa 2
              </button>

              <button
                type="submit"
                disabled={submitting}
                className="min-h-[44px] px-6 py-2.5 rounded-full bg-[#00E5FF] text-[#0F0F13] font-extrabold text-xs flex items-center gap-2 cursor-pointer shadow-[0_0_18px_rgba(0,229,255,0.35)] disabled:opacity-45"
              >
                <Lock className="w-3.5 h-3.5" />
                <span>
                  {submitting
                    ? 'Guardando vocabulario...'
                    : 'Confirmar mis 3 nombres secretos'}
                </span>
              </button>
            </div>
          </form>
        )}
      </div>
    );
  }

  // ============================================================================
  // RENDER FASE 2: PARTIDA EN DIRECTO POR TURNOS (`playing`)
  // ============================================================================
  return (
    <div className="space-y-4">
      {/* Cabecera de estado del turno y progreso del tablero */}
      <div className="bg-[#0F0F13] border border-[#2A2A35] rounded-2xl p-4 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Grid className="w-4 h-4 text-[#00E5FF]" />
            <span className="text-xs font-bold text-white">
              Turno {gameState.turnNumber} · {filledTargetCells}/{totalTargetCells} cuadros ({progressPercent}%)
            </span>
          </div>
          <span className="text-[10px] font-mono px-2.5 py-0.5 rounded-full bg-[#1A1A24] border border-[#2A2A35] text-[#00E5FF]">
            Tablero validado · {gameState.board.solutionCount >= 2 ? 'Múltiples soluciones' : 'Resoluble'}
          </span>
        </div>

        {/* Barra de progreso visual */}
        <div className="w-full h-1.5 rounded-full bg-[#1A1A24] overflow-hidden">
          <div
            className="h-full bg-gradient-to-r from-[#00E5FF] to-[#FF007F] transition-all duration-300"
            style={{ width: `${progressPercent}%` }}
          />
        </div>

        {/* Instrucción clara del sub-paso actual */}
        <div className="rounded-xl bg-[#1A1A24] border border-[#2A2A35] px-3.5 py-2.5 text-xs text-[#D1D1DC] leading-relaxed">
          {gameState.turnStep === 'request_word' ? (
            isRequester ? (
              <span>
                <strong className="text-[#00E5FF]">Tu turno de pedir:</strong> elige una de tus 3 palabras secretas para solicitar la pieza que necesitas encajar.
              </span>
            ) : (
              <span>
                <strong className="text-[#FF007F]">Turno de {partnerName}:</strong> está eligiendo una palabra de su vocabulario secreto para pedirte una pieza...
              </span>
            )
          ) : gameState.turnStep === 'interpret_assign' ? (
            isResponder ? (
              <span>
                <strong className="text-[#00E5FF]">¡Interpreta la pista!</strong> {partnerName} te pide{' '}
                <strong className="text-white">«{gameState.requestedWord}»</strong>. Elige cuál de las 3 piezas crees que significa esa palabra.
              </span>
            ) : (
              <span>
                Has pedido <strong className="text-[#00E5FF]">«{gameState.requestedWord}»</strong>. Esperando a que {partnerName} interprete tu palabra y te asigne una pieza...
              </span>
            )
          ) : isRequester ? (
            <span>
              <strong className="text-[#00E5FF]">¡A colocar!</strong> {partnerName} interpretó{' '}
              <strong className="text-white">«{gameState.requestedWord}»</strong> y te asignó esta pieza. Solo puedes colocar la pieza asignada.
            </span>
          ) : (
            <span>
              Has asignado una pieza a {partnerName} tras su petición{' '}
              <strong className="text-white">«{gameState.requestedWord}»</strong>. Esperando a que la coloque en el tablero...
            </span>
          )}
        </div>
      </div>

      {/* Layout principal: Tablero 6x6 + Panel de turno */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-start">
        {/* TABLERO COMPARTIDO 6x6 */}
        <div className="lg:col-span-6 bg-[#0F0F13] border border-[#2A2A35] rounded-2xl p-4 space-y-3">
          <div className="flex items-center justify-between text-[11px] text-[#8B8B99]">
            <span className="font-semibold text-white">Tablero compartido</span>
            {canPlaceNow && (
              <span className="font-mono text-[#00E5FF]">
                Rotación {rotation}°
              </span>
            )}
          </div>

          <div
            className="grid gap-1.5 mx-auto max-w-[290px] sm:max-w-[320px] select-none touch-manipulation"
            style={{
              gridTemplateColumns: `repeat(${gameState.board.cols}, minmax(0, 1fr))`,
            }}
            onMouseLeave={() => setHoveredPlacement(null)}
          >
            {Array.from({
              length: gameState.board.rows * gameState.board.cols,
            }).map((_, idx) => {
              const r = Math.floor(idx / gameState.board.cols);
              const c = idx % gameState.board.cols;
              const key = coordKey(r, c);
              const isTarget = targetCellSet.has(key);
              const placedInfo = cellOwnerMap.get(key);
              const isPreview = activePreviewCells.has(key);

              if (!isTarget) {
                return (
                  <div
                    key={key}
                    className="aspect-square rounded-lg bg-[#0B0B0F] border border-[#2A2A35]/25"
                    aria-hidden="true"
                  />
                );
              }

              return (
                <button
                  key={key}
                  type="button"
                  disabled={!canPlaceNow || Boolean(placedInfo)}
                  onMouseEnter={() => handleCellHover(r, c)}
                  onClick={() => handleCellClick(r, c)}
                  className={`aspect-square rounded-lg border transition-all flex items-center justify-center text-[10px] font-mono font-bold ${
                    placedInfo
                      ? 'border-white/25 text-[#0F0F13] cursor-default'
                      : isPreview
                        ? 'border-[#00E5FF] scale-[1.03] cursor-pointer'
                        : canPlaceNow
                          ? 'bg-[#1A1A24] border-[#2A2A35] hover:border-[#00E5FF] cursor-pointer'
                          : 'bg-[#1A1A24] border-[#2A2A35] cursor-default'
                  }`}
                  style={
                    placedInfo
                      ? {
                          backgroundColor: placedInfo.colorHex,
                          boxShadow: `inset 0 0 0 1px rgba(255,255,255,0.2)`,
                        }
                      : isPreview && assignedPiece
                        ? {
                            backgroundColor: `${assignedPiece.colorHex}55`,
                            boxShadow: `0 0 14px ${assignedPiece.colorHex}55`,
                          }
                        : undefined
                  }
                  aria-label={`Celda fila ${r + 1} columna ${c + 1}`}
                >
                  {placedInfo ? `T${placedInfo.turnNumber}` : ''}
                </button>
              );
            })}
          </div>

          {canPlaceNow && assignedPiece && (
            <div className="flex flex-wrap items-center justify-center gap-2 pt-1">
              <button
                type="button"
                onClick={() => {
                  setRotation((prev) => (((prev + 90) % 360) as 0 | 90 | 180 | 270));
                  setSelectedPlacement(null);
                  setHoveredPlacement(null);
                }}
                className="min-h-[40px] px-4 py-2 rounded-full bg-[#1A1A24] border border-[#00E5FF] text-[#00E5FF] hover:bg-[#00E5FF] hover:text-[#0F0F13] text-xs font-bold flex items-center gap-1.5 transition-colors cursor-pointer"
              >
                <RotateCw className="w-3.5 h-3.5" />
                <span>Rotar 90°</span>
              </button>

              <button
                type="button"
                disabled={submitting || !selectedPlacement}
                onClick={() => void handleConfirmPlacement()}
                className="min-h-[40px] px-5 py-2 rounded-full bg-[#00E5FF] text-[#0F0F13] font-extrabold text-xs flex items-center gap-1.5 shadow-[0_0_16px_rgba(0,229,255,0.35)] cursor-pointer disabled:opacity-40"
              >
                <Check className="w-3.5 h-3.5" />
                <span>Confirmar colocación</span>
              </button>
            </div>
          )}
        </div>

        {/* PANEL INTERACTIVO DEL TURNO ACTUAL */}
        <div className="lg:col-span-6 space-y-4">
          {/* Sub-paso A: El jugador activo pide una pieza con su palabra secreta */}
          {gameState.turnStep === 'request_word' && isRequester && (
            <div className="bg-[#0F0F13] border border-[#00E5FF]/40 rounded-2xl p-4 space-y-3">
              <div className="flex items-center justify-between gap-2">
                <p className="text-xs font-bold text-white flex items-center gap-1.5">
                  <Send className="w-3.5 h-3.5 text-[#00E5FF]" />
                  <span>Pide una pieza con tu palabra secreta</span>
                </p>
                <span className="text-[10px] font-mono text-[#8B8B99]">
                  SOLO SE ENVÍA LA PALABRA
                </span>
              </div>

              <div className="space-y-2.5">
                {pieces.map((piece) => {
                  const secretWord = ownPieceNames[piece.id] || piece.label;
                  const fitsCount = getLegalPlacementsForPiece(
                    gameState.board,
                    occupiedKeys,
                    piece,
                    targetCellSet
                  ).length;

                  return (
                    <button
                      key={piece.id}
                      type="button"
                      disabled={submitting}
                      onClick={() => void handleRequestWord(secretWord)}
                      className="w-full p-3 rounded-xl bg-[#1A1A24] border border-[#2A2A35] hover:border-[#00E5FF] transition-all flex items-center justify-between gap-3 text-left cursor-pointer disabled:opacity-50"
                    >
                      <div className="flex items-center gap-3 min-w-0">
                        <PolyominoPreview piece={piece} cellSize={12} />
                        <div className="min-w-0">
                          <p className="text-sm font-extrabold text-white truncate">
                            «{secretWord}»
                          </p>
                          <p className="text-[11px] text-[#8B8B99]">
                            {piece.size} cuadros ·{' '}
                            {fitsCount > 0
                              ? `${fitsCount} encajes posibles`
                              : 'Sin hueco actual'}
                          </p>
                        </div>
                      </div>
                      <span className="px-3 py-1.5 rounded-full bg-[#00E5FF] text-[#0F0F13] text-[11px] font-extrabold shrink-0">
                        Pedir
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          {/* Sub-paso B: El compañero recibe la palabra y elige qué pieza asignar */}
          {gameState.turnStep === 'interpret_assign' && isResponder && (
            <div className="bg-[#0F0F13] border border-[#FF007F]/50 rounded-2xl p-4 space-y-3.5">
              <div className="space-y-1">
                <p className="text-[11px] font-mono uppercase text-[#FF007F]">
                  Palabra recibida de {partnerName}
                </p>
                <p className="text-xl font-extrabold text-white">
                  «{gameState.requestedWord}»
                </p>
                <p className="text-xs text-[#8B8B99]">
                  Elige qué pieza crees que corresponde a esa palabra en el vocabulario de {partnerName}. Solo podrá usar la pieza que le asignes.
                </p>
              </div>

              <div className="grid grid-cols-3 gap-2">
                {pieces.map((piece, idx) => {
                  const selected = selectedAssignPieceId === piece.id;
                  return (
                    <button
                      key={piece.id}
                      type="button"
                      onClick={() => setSelectedAssignPieceId(piece.id)}
                      className={`p-3 rounded-xl border flex flex-col items-center justify-between gap-2 transition-all cursor-pointer ${
                        selected
                          ? 'bg-[#FF007F]/15 border-[#FF007F] shadow-[0_0_16px_rgba(255,0,127,0.28)]'
                          : 'bg-[#1A1A24] border-[#2A2A35] hover:border-[#00E5FF]'
                      }`}
                    >
                      <span className="text-[10px] font-mono text-[#8B8B99]">
                        Pieza {idx + 1}
                      </span>
                      <div className="min-h-[60px] flex items-center justify-center">
                        <PolyominoPreview piece={piece} cellSize={12} />
                      </div>
                      <span className="text-[10px] font-bold text-white">
                        {piece.size} cuadros
                      </span>
                    </button>
                  );
                })}
              </div>

              <button
                type="button"
                disabled={submitting || !selectedAssignPieceId}
                onClick={() => void handleConfirmAssignPiece()}
                className="w-full min-h-[44px] px-5 py-2.5 rounded-full bg-[#FF007F] text-white font-extrabold text-xs flex items-center justify-center gap-2 shadow-[0_0_18px_rgba(255,0,127,0.35)] cursor-pointer disabled:opacity-45"
              >
                <Sparkles className="w-4 h-4" />
                <span>Asignar pieza interpretada a {partnerName}</span>
              </button>
            </div>
          )}

          {/* Sub-paso C: El solicitante coloca EXCLUSIVAMENTE la pieza asignada */}
          {gameState.turnStep === 'place_piece' &&
            isRequester &&
            assignedPiece && (
              <div className="bg-[#0F0F13] border border-[#00E5FF]/45 rounded-2xl p-4 space-y-3">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-bold text-white">
                    Pieza asignada para «{gameState.requestedWord}»
                  </span>
                  <span className="text-[10px] font-mono text-[#00E5FF]">
                    {legalPlacementsForAssigned.length} posiciones válidas
                  </span>
                </div>

                <div className="rounded-xl bg-[#1A1A24] border border-[#2A2A35] p-4 flex items-center justify-between gap-4">
                  <PolyominoPreview
                    piece={assignedPiece}
                    rotation={rotation}
                    cellSize={18}
                  />
                  <div className="space-y-1 text-xs text-[#8B8B99] flex-1">
                    <p className="text-white font-bold">
                      {assignedPiece.size} cuadrados · Rotación {rotation}°
                    </p>
                    <p>
                      Toca una casilla del tablero para previsualizar el encaje y pulsa de nuevo (o en &ldquo;Confirmar colocación&rdquo;) para fijarla.
                    </p>
                    <p className="text-[11px] text-[#00E5FF] flex items-center gap-1">
                      <ShieldCheck className="w-3.5 h-3.5 shrink-0" />
                      <span>
                        Regla activa: solo puedes usar esta pieza asignada.
                      </span>
                    </p>
                  </div>
                </div>
              </div>
            )}

          {/* Vista de espera cuando le toca actuar al compañero */}
          {((gameState.turnStep === 'request_word' && !isRequester) ||
            (gameState.turnStep === 'interpret_assign' && !isResponder) ||
            (gameState.turnStep === 'place_piece' && !isRequester)) && (
            <div className="bg-[#0F0F13] border border-[#2A2A35] rounded-2xl p-5 text-center space-y-2">
              <div className="w-10 h-10 rounded-full bg-[#1A1A24] border border-[#00E5FF]/50 flex items-center justify-center mx-auto">
                <Lock className="w-4 h-4 text-[#00E5FF]" />
              </div>
              <p className="text-xs font-bold text-white">
                Esperando jugada de {partnerName}
              </p>
              <p className="text-[11px] text-[#8B8B99] leading-relaxed">
                El tablero y los turnos se sincronizan en tiempo real en cuanto {partnerName} confirme su acción.
              </p>
            </div>
          )}

          {/* Historial de turnos para deducir vocabularios en vivo */}
          {gameState.turnHistory.length > 0 && (
            <div className="bg-[#0F0F13] border border-[#2A2A35] rounded-2xl p-3.5 space-y-2">
              <div className="flex items-center gap-1.5 text-[11px] font-bold text-[#8B8B99]">
                <History className="w-3.5 h-3.5 text-[#00E5FF]" />
                <span>Historial de interpretaciones</span>
              </div>
              <div className="max-h-36 overflow-y-auto space-y-1.5 pr-1">
                {[...gameState.turnHistory].reverse().map((entry) => {
                  const whoAsked =
                    entry.requesterId === currentUserId ? 'Tú' : partnerName;
                  const piece = pieceById.get(entry.assignedPieceId);
                  return (
                    <div
                      key={`log-${entry.turnNumber}`}
                      className="px-2.5 py-1.5 rounded-lg bg-[#1A1A24] border border-[#2A2A35] flex items-center justify-between gap-2 text-[11px]"
                    >
                      <span className="text-[#D1D1DC] truncate">
                        <strong className="text-white">T{entry.turnNumber}</strong>{' '}
                        · {whoAsked} pidió{' '}
                        <strong className="text-[#00E5FF]">
                          «{entry.requestedWord}»
                        </strong>{' '}
                        → {piece ? `${piece.size} cuadros` : 'pieza'}
                      </span>
                      {entry.placed ? (
                        <CheckCircle2 className="w-3.5 h-3.5 text-[#00E5FF] shrink-0" />
                      ) : (
                        <XCircle className="w-3.5 h-3.5 text-[#FF007F] shrink-0" />
                      )}
                    </div>
                  );
                })}
              </div>
            </div>
          )}

          {/* Opción no bloqueante para cerrar en derrota */}
          <div className="flex justify-end">
            <button
              type="button"
              disabled={submitting}
              onClick={handleConcedeDefeat}
              className="min-h-[38px] px-4 py-1.5 rounded-full bg-[#0F0F13] border border-[#FF007F]/50 text-[#FF007F] hover:bg-[#FF007F] hover:text-white text-xs font-semibold transition-colors cursor-pointer disabled:opacity-50"
            >
              Cerrar partida como derrota y avanzar
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
