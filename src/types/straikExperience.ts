import { WordTetrisGameState } from '../lib/wordTetrisEngine';
import {
  AssociationPrivatePlayerState,
  ImageWordAssociationGameState,
} from '../lib/imageWordAssociationEngine';
import {
  ImpostorGameState,
  ImpostorPrivatePlayerState,
} from '../lib/impostorGameEngine';
import {
  SharedChoiceGameId,
  SharedChoiceGameState,
} from '../lib/sharedChoiceEngine';

export type StraikStageNumber = 1 | 2 | 3 | 4 | 5;

export type StraikExperienceStatus = 'active' | 'completed';

export type StraikStageOutcome = 'pending' | 'won' | 'lost';

export type StraikStageId =
  | 'private_word_tetris'
  | 'image_word_association'
  | 'the_impostor'
  | 'first_shared_choice'
  | 'second_shared_choice';

export interface StraikStageMetadata {
  number: StraikStageNumber;
  id: StraikStageId;
  title: string;
  shortTitle: string;
  category: 'Minijuego' | 'Elección compartida';
  subtitle: string;
  privacyRule: string;
  rewardTitle: string;
  rewardDescription: string;
}

export interface StraikReward {
  id: string;
  stage: StraikStageNumber;
  title: string;
  description: string;
  tier: 'win' | 'resilience';
  unlocked_at: string;
}

export interface TetrisPieceTemplate {
  id: string;
  shape: 'I' | 'O' | 'T' | 'L' | 'Z';
  colorHex: string;
  promptHint: string;
  targetColumn: number;
}

export interface AssociationCardTemplate {
  id: string;
  title: string;
  visualTag: string;
  palette: [string, string];
  wordOptions: string[];
}

export interface ImpostorRoundTemplate {
  topic: string;
  innocentRole: string;
  impostorRole: string;
  cluePrompts: string[];
  suspectOptions: string[];
}

export interface SharedChoiceOption {
  id: string;
  title: string;
  description: string;
  vibeTag: string;
}

export interface SharedChoiceStageConfig {
  prompt: string;
  options: SharedChoiceOption[];
}

export interface StraikDeterministicConfig {
  seed: string;
  version: number;
  stage1: {
    pieces: TetrisPieceTemplate[];
    targetLines: number;
  };
  stage2: {
    cards: AssociationCardTemplate[];
    minMatchesToWin: number;
  };
  stage3: {
    round: ImpostorRoundTemplate;
    /** Índice determinista (0 = user1_id, 1 = user2_id) sin exponer la identidad en claro antes de revelar */
    impostorSlotParity: 0 | 1;
  };
  stage4: SharedChoiceStageConfig;
  stage5: SharedChoiceStageConfig;
}

/**
 * Datos privados por jugador y etapa.
 * Nunca se publican en `straik_experiences` ni se envían al compañero antes de revelarse.
 */
export interface Stage1PrivateSecret {
  kind: 'stage1';
  pieceNames: Record<string, string>;
  linesCleared: number;
  boardCompleted: boolean;
}

export interface Stage2PrivateSecret {
  kind: 'stage2';
  associations: Record<string, string>;
  /** Estado privado del jugador en la Etapa 2 (3 palabras secretas disjuntas y fotos asignadas en secreto) */
  playerState?: AssociationPrivatePlayerState;
}

export interface Stage3PrivateSecret {
  kind: 'stage3';
  assignedRole: 'innocent' | 'impostor';
  secretCharacter: string;
  privateClue: string;
  suspectedImpostor: 'partner' | 'self' | 'none';
  /** Estado privado de Etapa 3 (personaje secreto que quiere matar al otro + 7 palabras aleatorias del turno) */
  playerState?: ImpostorPrivatePlayerState;
}

export interface Stage4PrivateSecret {
  kind: 'stage4';
  phase?: 1 | 2;
  selectedPair?: [SharedChoiceGameId, SharedChoiceGameId];
  tiebreakPick?: SharedChoiceGameId;
  selectedOptionId?: string;
  privateNote?: string;
}

export interface Stage5PrivateSecret {
  kind: 'stage5';
  phase?: 1 | 2;
  selectedPair?: [SharedChoiceGameId, SharedChoiceGameId];
  tiebreakPick?: SharedChoiceGameId;
  selectedOptionId?: string;
  privateNote?: string;
}

export type StraikPrivateSecretPayload =
  | Stage1PrivateSecret
  | Stage2PrivateSecret
  | Stage3PrivateSecret
  | Stage4PrivateSecret
  | Stage5PrivateSecret;

export interface StraikPrivateSecretRecord {
  match_id: string;
  stage_number: StraikStageNumber;
  user_id: string;
  secret_payload: StraikPrivateSecretPayload;
  is_locked: boolean;
  is_revealed: boolean;
  updated_at: string;
}

/**
 * Estado público/compartido de una etapa dentro de `straik_experiences.stage_results`.
 * Contiene únicamente banderas de estado (`submitted_by`), resultado (`won`/`lost`)
 * y el resumen revelado SOLO cuando `revealed === true`.
 */
export interface StraikStageResult {
  stage: StraikStageNumber;
  outcome: StraikStageOutcome;
  /** Mapa user_id -> true cuando el jugador bloqueó su envío privado (sin revelar su contenido) */
  submitted_by: Record<string, boolean>;
  revealed: boolean;
  score: number;
  summary: string | null;
  revealed_secrets?: Record<string, StraikPrivateSecretPayload>;
  /** Estado sincronizado en tiempo real de la Etapa 1 (sin incluir nombres secretos antes de revelar) */
  game_state?: WordTetrisGameState;
  /** Estado sincronizado en tiempo real de la Etapa 2 (sin incluir palabras secretas no usadas ni foto objetivo antes de revelar) */
  association_state?: ImageWordAssociationGameState;
  /** Estado sincronizado en tiempo real de la Etapa 3 (sin incluir el personaje secreto ni las 7 palabras antes de revelar) */
  impostor_state?: ImpostorGameState;
  /** Estado sincronizado en tiempo real de las Etapas 4 y 5 (elección de 2 de 3 juegos + desempate) */
  shared_choice_state?: SharedChoiceGameState;
  completed_at: string | null;
}

export type StraikStageResultsMap = Record<
  `${StraikStageNumber}`,
  StraikStageResult
>;

export interface StraikPlanProposal {
  match_id: string;
  author_user_id: string;
  plan_text: string;
  is_revealed: boolean;
  updated_at: string;
}

export interface StraikExperienceRow {
  match_id: string;
  seed: string;
  config: StraikDeterministicConfig;
  current_stage: StraikStageNumber;
  status: StraikExperienceStatus;
  stage_results: StraikStageResultsMap;
  unlocked_rewards: StraikReward[];
  /** Bandera booleana user_id -> true indicando que el usuario ya guardó su plan para este Straik (sin exponer el texto) */
  plan_ready_by?: Record<string, boolean>;
  created_at: string;
  updated_at: string;
}

export interface StraikPresencePayload {
  user_id?: string;
  active_stage?: StraikStageNumber;
  updated_at?: string;
}
