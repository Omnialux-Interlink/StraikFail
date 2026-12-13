import { describe, it, expect } from 'vitest';
import {
  createInitialWordTetrisGameState,
  getLegalPlacementsForPiece,
  isOrthogonallyConnected,
  resolveMatchPolyominoes,
  validateBoardSolvability,
} from '../lib/wordTetrisEngine';
import {
  ASSOCIATION_HAND_SIZE,
  ASSOCIATION_VISIBLE_PHOTOS_COUNT,
  applyClueSelection,
  applyPhotoGuess,
  applyRoundResolution,
  computeTargetCommitment,
  createInitialAssociationGameState,
  ensurePrivatePlayerState,
  getDisjointWordPoolForPlayer,
} from '../lib/imageWordAssociationEngine';
import {
  IMPOSTOR_VISIBLE_CHARACTERS_COUNT,
  applyImpostorCharacterGuess,
  applyImpostorTurnResolution,
  applyImpostorWordsSelection,
  computeCharacterCommitment,
  createInitialImpostorGameState,
  ensureImpostorPrivatePlayerState,
  getDisjointImpostorWordPool,
} from '../lib/impostorGameEngine';
import {
  resolvePhase1Pairs,
  resolvePhase2Tiebreak,
} from '../lib/sharedChoiceEngine';

describe('Motores de minijuegos de StraikFail', () => {
  describe('Etapa 1: Tetris de palabras privadas', () => {
    it('genera un tablero determinista, conexo y resoluble con 3 poliominós', () => {
      const stateA = createInitialWordTetrisGameState(
        'match-seed-001',
        'user-a',
        'user-b'
      );
      const stateB = createInitialWordTetrisGameState(
        'match-seed-001',
        'user-a',
        'user-b'
      );

      expect(stateA.pieceIds).toHaveLength(3);
      expect(stateA.pieceIds).toEqual(stateB.pieceIds);
      expect(stateA.board.targetCells).toEqual(stateB.board.targetCells);
      expect(isOrthogonallyConnected(stateA.board.targetCells)).toBe(true);
      expect(stateA.phase).toBe('naming');
      expect(stateA.outcome).toBe('pending');

      const pieces = resolveMatchPolyominoes(stateA.pieceIds);
      const solvability = validateBoardSolvability(stateA.board, pieces);
      expect(solvability.solvable).toBe(true);
      expect(solvability.solutionCount).toBeGreaterThanOrEqual(1);

      const firstLegal = getLegalPlacementsForPiece(
        stateA.board,
        new Set<string>(),
        pieces[0]
      );
      expect(firstLegal.length).toBeGreaterThan(0);
    });
  });

  describe('Etapa 2: Asociación de imágenes y palabras', () => {
    it('reparte pools disjuntos y completa una ronda verificando el compromiso hash', () => {
      const seed = 'match-seed-002';
      const game = createInitialAssociationGameState(seed, 'user-1', 'user-2');
      expect(game.visiblePhotoIds).toHaveLength(ASSOCIATION_VISIBLE_PHOTOS_COUNT);
      expect(game.turnStep).toBe('choose_clue');

      const pool0 = new Set(getDisjointWordPoolForPlayer(seed, 0));
      const pool1 = new Set(getDisjointWordPoolForPlayer(seed, 1));
      const overlap = [...pool0].filter((w) => pool1.has(w));
      expect(overlap).toHaveLength(0);

      const { state: privateState } = ensurePrivatePlayerState(
        game,
        0,
        'user-1',
        null
      );
      expect(privateState.currentHand).toHaveLength(ASSOCIATION_HAND_SIZE);
      const assignment = privateState.assignedTargetsByRound['1'];
      expect(assignment).toBeDefined();
      expect(game.visiblePhotoIds).toContain(assignment.targetPhotoId);

      const chosenWord = privateState.currentHand[0];
      const commitment = computeTargetCommitment(
        seed,
        1,
        assignment.targetPhotoId,
        assignment.nonce
      );

      const afterClue = applyClueSelection(game, chosenWord, commitment);
      expect(afterClue.turnStep).toBe('guess_photo');
      expect(afterClue.publishedClueWord).toBe(chosenWord);
      expect(afterClue.targetCommitment).toBe(commitment);

      const afterGuess = applyPhotoGuess(afterClue, assignment.targetPhotoId);
      expect(afterGuess.turnStep).toBe('confirm_reveal');

      const afterResolve = applyRoundResolution(
        afterGuess,
        assignment.targetPhotoId
      );
      expect(afterResolve.hitsCount).toBe(1);
      expect(afterResolve.completedRounds).toHaveLength(1);
      expect(afterResolve.completedRounds[0]?.isHit).toBe(true);
    });
  });

  describe('Etapa 3: El impostor', () => {
    it('genera 10 personajes visibles, palabras disjuntas y resuelve el turno 1', () => {
      const seed = 'match-seed-003';
      const game = createInitialImpostorGameState(seed, 'user-1', 'user-2');
      expect(game.visibleCharacterIds).toHaveLength(
        IMPOSTOR_VISIBLE_CHARACTERS_COUNT
      );
      expect(game.turnStep).toBe('choose_words');

      const pool0 = new Set(getDisjointImpostorWordPool(seed, 0));
      const pool1 = new Set(getDisjointImpostorWordPool(seed, 1));
      expect([...pool0].filter((w) => pool1.has(w))).toHaveLength(0);

      const { state: privateP1 } = ensureImpostorPrivatePlayerState(
        game,
        0,
        'user-1',
        null
      );
      const turn1 = privateP1.turns['1'];
      expect(turn1).toBeDefined();
      expect(turn1.words7).toHaveLength(7);

      const chosenPair: [string, string] = [turn1.words7[0], turn1.words7[1]];
      const commitment = computeCharacterCommitment(
        seed,
        1,
        turn1.secretCharacterId,
        turn1.nonce
      );

      const afterWords = applyImpostorWordsSelection(
        game,
        chosenPair,
        commitment
      );
      expect(afterWords.turnStep).toBe('guess_character');
      expect(afterWords.publishedWords).toEqual(chosenPair);

      const afterGuess = applyImpostorCharacterGuess(
        afterWords,
        turn1.secretCharacterId
      );
      expect(afterGuess.turnStep).toBe('confirm_reveal');

      const afterResolve = applyImpostorTurnResolution(
        afterGuess,
        turn1.secretCharacterId
      );
      expect(afterResolve.hitsCount).toBe(1);
      expect(afterResolve.completedTurns).toHaveLength(1);
    });
  });

  describe('Etapas 4 y 5: Elección compartida', () => {
    it('resuelve de inmediato cuando la intersección de ambos pares es única', () => {
      const result = resolvePhase1Pairs(
        ['private_word_tetris', 'image_word_association'],
        ['image_word_association', 'the_impostor']
      );
      expect(result.status).toBe('resolved');
      expect(result.winningGameId).toBe('image_word_association');
      expect(result.resolutionMode).toBe('unique_overlap');
    });

    it('abre desempate cuando ambos eligen exactamente el mismo par y desempata de forma determinista', () => {
      const phase1 = resolvePhase1Pairs(
        ['private_word_tetris', 'the_impostor'],
        ['the_impostor', 'private_word_tetris']
      );
      expect(phase1.status).toBe('tiebreak_needed');
      expect(phase1.tiedPair).toEqual(['private_word_tetris', 'the_impostor']);

      const unanimous = resolvePhase2Tiebreak(
        'seed-shared-4',
        4,
        phase1.tiedPair!,
        'the_impostor',
        'the_impostor'
      );
      expect(unanimous.winningGameId).toBe('the_impostor');
      expect(unanimous.resolutionMode).toBe('tiebreak_unanimous');

      const tiebreakA = resolvePhase2Tiebreak(
        'seed-shared-4',
        4,
        phase1.tiedPair!,
        'private_word_tetris',
        'the_impostor'
      );
      const tiebreakB = resolvePhase2Tiebreak(
        'seed-shared-4',
        4,
        phase1.tiedPair!,
        'private_word_tetris',
        'the_impostor'
      );
      expect(tiebreakA.resolutionMode).toBe('tiebreak_random');
      expect(tiebreakA.winningGameId).toBe(tiebreakB.winningGameId);
      expect(phase1.tiedPair).toContain(tiebreakA.winningGameId);
    });
  });
});
