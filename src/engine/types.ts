export type Sphere =
  | 'Leadership'
  | 'Tactics'
  | 'Spirit'
  | 'Lore'
  | 'Neutral'
  | 'Baggins'
  | 'Fellowship'
  | 'Encounter';

export type CardType =
  | 'Hero'
  | 'Ally'
  | 'Attachment'
  | 'Event'
  | 'Side Quest'
  | 'Treasure'
  | 'Enemy'
  | 'Location'
  | 'Treachery'
  | 'Objective'
  | 'Quest';

export type CardZone =
  | 'deck'
  | 'hand'
  | 'play'
  | 'discard'
  | 'staging'
  | 'activeLocation'
  | 'engaged'
  | 'shadow'
  | 'encounterDeck'
  | 'encounterDiscard'
  | 'quest'
  | 'victoryDisplay'
  | 'setAside'
  | 'removed';

export interface CardDefinition {
  code: string;
  id: string;
  name: string;
  baseName: string;
  sphere: Sphere;
  type: CardType;
  cost: number | 'X' | '-' | null;
  threatCost: number | null;
  willpower: number | null;
  attack: number | null;
  defense: number | null;
  hitPoints: number | null;
  threat?: number | null;
  engagementCost?: number | null;
  questPoints?: number | null;
  victoryPoints?: number | null;
  traits: string[];
  keywords: string[];
  unique: boolean;
  text: string;
  shadowText?: string;
  faqNotes?: string;
  set: string;
  cycle?: string;
  owned?: boolean;
  ownedCount?: number;
  scripted?: boolean;
  // Remote artwork URL (loaded only during active gameplay)
  imageUrl?: string;
  // Quest stage metadata
  stageNumber?: number;
  stageLetter?: string;
  setupText?: string;
}

export interface ScenarioSummary {
  slug: string;
  title: string;
  group: string;
  difficulty: string | null;
  isCampaign: boolean;
  isCoreScripted: boolean;
  scriptTier?: 'bespoke' | 'compiled';
}

export interface LoadedScenario {
  slug: string;
  title: string;
  group: string;
  difficulty: string | null;
  mode: 'normal' | 'easy' | 'nightmare';
  encounterSets: string[];
  quests: CardDefinition[];
  encounterCards: { card: CardDefinition; count: number }[];
  totalEncounterCount: number;
  sourceUrl: string;
}

export interface TokenCounts {
  resources: number;
  damage: number;
  progress: number;
  time: number;
  customCounters: Record<string, number>;
}

export interface CardInstance {
  instanceId: string;
  cardCode: string;
  ownerId: string; // 'p1' | 'p2' | 'encounter'
  controllerId: string;
  zone: CardZone;
  exhausted: boolean;
  committedToQuest: boolean;
  faceDown: boolean;
  attachedToId: string | null;
  engagedPlayerId: string | null;
  shadowCards: string[]; // instanceIds of shadow cards dealt to this enemy
  shadowOwnerEnemyId: string | null;
  tokens: TokenCounts;
  roundEnteredPlay: number;
  triggeredThisRound: number;
  triggeredThisPhase: number;
  attackedThisRound: boolean;
  sneakAttackReturnToHand?: boolean;
  beornShuffleAtPhaseEnd?: boolean;
  // Used for attachments like Caught in a Web
  conditionFromEncounter?: boolean;
  // Scenario Objective-Ally, Prisoner hero, and Orc Guard markers
  isObjectiveAlly?: boolean;
  isPrisoner?: boolean;
  isOrcGuard?: boolean;
}

export type ModifierDuration =
  | 'while_in_play'
  | 'end_of_attack'
  | 'end_of_phase'
  | 'end_of_round';

export type ModifierStat =
  | 'willpower'
  | 'attack'
  | 'defense'
  | 'hitPoints'
  | 'threat'
  | 'engagementCost'
  | 'questPoints'
  | 'sphere'
  | 'trait'
  | 'keyword'
  | 'cannotAttack'
  | 'ignoreThreat'
  | 'multiDefend';

export type ModifierOperation = 'ADD' | 'SET' | 'GRANT' | 'FLAG';

export interface ActiveModifier {
  id: string;
  sourceInstanceId: string;
  sourceName: string;
  targetInstanceId?: string;
  targetFilter?: {
    controllerId?: string;
    cardTypes?: CardType[];
    trait?: string;
    zone?: CardZone;
    committedToQuest?: boolean;
    onlyWhileAttackingTrait?: string;
    onlyWhileAttackingStaging?: boolean;
  };
  stat: ModifierStat;
  operation: ModifierOperation;
  value: number | string | boolean;
  duration: ModifierDuration;
}

export interface StatModifierEntry {
  sourceName: string;
  delta: string;
}

export interface EffectiveStats {
  willpower: number;
  attack: number;
  defense: number;
  hitPoints: number;
  threat: number;
  engagementCost: number;
  questPoints: number;
  baseWillpower: number;
  baseAttack: number;
  baseDefense: number;
  baseHitPoints: number;
  baseThreat: number;
  baseEngagementCost: number;
  baseQuestPoints: number;
  spheres: Sphere[];
  traits: string[];
  keywords: string[];
  cannotAttack: boolean;
  cannotDefend: boolean;
  cannotCommitToQuest: boolean;
  doesNotExhaustToQuest: boolean;
  immuneToPlayerCardEffects: boolean;
  immuneToCardEffects: boolean;
  ignoreThreat: boolean;
  breakdown: Record<string, StatModifierEntry[]>;
}

export type Phase =
  | 'Setup'
  | 'Resource'
  | 'Planning'
  | 'Quest'
  | 'Travel'
  | 'Encounter'
  | 'Combat'
  | 'Refresh';

export type PhaseStep =
  | 'mulligan'
  | 'resource_action'
  | 'planning_action'
  | 'quest_commit'
  | 'quest_action_after_commit'
  | 'quest_staging'
  | 'quest_action_after_staging'
  | 'quest_resolution'
  | 'travel_choice'
  | 'travel_action'
  | 'encounter_optional'
  | 'encounter_checks'
  | 'encounter_action'
  | 'combat_deal_shadows'
  | 'combat_enemy_select'
  | 'combat_enemy_defend'
  | 'combat_enemy_shadow'
  | 'combat_enemy_damage'
  | 'combat_player_action_before_attacks'
  | 'combat_player_attack_select_enemy'
  | 'combat_player_attack_select_attackers'
  | 'combat_player_attack_resolve'
  | 'combat_end_action'
  | 'refresh_action'
  | 'game_over';

export interface ChoiceOption {
  id: string;
  label: string;
  description?: string;
  targetInstanceId?: string;
  cardCode?: string;
  disabled?: boolean;
}

export type PendingChoiceType =
  | 'mulligan'
  | 'select_target'
  | 'select_option'
  | 'confirm_response'
  | 'select_undefended_hero'
  | 'select_travel_location'
  | 'select_x_value'
  | 'reorder_top_cards';

export interface PendingChoice {
  id: string;
  playerId: string;
  type: PendingChoiceType;
  title: string;
  prompt: string;
  options: ChoiceOption[];
  minSelect: number;
  maxSelect: number;
  canCancel: boolean;
  sourceCardCode?: string;
  sourceInstanceId?: string;
  /** Internal engine callback descriptor */
  effectKind: string;
  effectPayload?: Record<string, unknown>;
}

export interface PlayerState {
  id: string; // 'p1' | 'p2'
  name: string;
  threat: number;
  startingThreat: number;
  eliminated: boolean;
  optionalEngagementsLeft: number;
  deckName: string;
  deadHeroThreatTotal: number;
  heroIds: string[];
  multiDefendThisPhase: boolean;
  mulliganTaken: boolean;
  eowynUsedThisRound: boolean;
  threatReducedNonBoonThisRound?: number;
}

export interface CombatContext {
  enemiesRemainingToAttack: string[];
  currentEnemyId: string | null;
  currentDefendingPlayerId: string | null;
  currentDefenderIds: string[];
  undefended: boolean;
  currentShadowIndex: number;
  revealedShadowId: string | null;
  shadowCanceled: boolean;
  hadResolvedShadow?: boolean;
  enemiesAttackedByPlayer: Record<string, string[]>; // playerId -> enemyInstanceIds already attacked
  selectedTargetEnemyId: string | null;
  selectedAttackerIds: string[];
  dunhereStagingTarget: boolean;
  quickStrikeInProgress?: {
    attackerId: string;
    enemyId: string;
    returnPhase: Phase;
    returnStep: PhaseStep;
  } | null;
}

export interface LogEntry {
  id: string;
  round: number;
  phase: Phase;
  message: string;
  tone: 'info' | 'action' | 'combat' | 'quest' | 'warning' | 'victory' | 'shadow';
}

export interface VictoryScoreBreakdown {
  victory: boolean;
  reason: string;
  totalThreat: number;
  deadHeroThreat: number;
  heroDamage: number;
  completedRounds: number;
  roundPenalty: number;
  victoryPoints: number;
  finalScore: number;
}

export interface ResolutionTask {
  kind:
    | 'reveal_encounter_card'
    | 'resolve_when_revealed'
    | 'resolve_shadow_effect'
    | 'finish_quest_staging'
    | 'finish_enemy_attack'
    | 'finish_player_attack'
    | 'advance_quest_stage'
    | 'trigger_response_check'
    | 'caught_in_web_refresh'
    | 'start_next_round';
  payload: Record<string, unknown>;
}

export interface GameState {
  scenarioId: string;
  scenarioName: string;
  scenarioMode?: 'normal' | 'easy' | 'nightmare';
  round: number;
  phase: Phase;
  step: PhaseStep;
  firstPlayerId: string;
  activePlayerId: string;
  playerOrder: string[];
  players: Record<string, PlayerState>;
  cards: Record<string, CardInstance>;
  catalog: Record<string, CardDefinition>;
  questDeck: string[]; // quest cardCodes in order
  currentQuestIndex: number;
  questProgress: number;
  chosenPathVariant: 'A' | 'B' | null;
  activeLocationId: string | null;
  stagingAreaIds: string[];
  encounterDeckIds: string[];
  encounterDiscardIds: string[];
  victoryDisplayIds: string[];
  modifiers: ActiveModifier[];
  pendingChoice: PendingChoice | null;
  resolutionQueue: ResolutionTask[];
  combat: CombatContext;
  passedPlayers: string[];
  fullControl: boolean;
  log: LogEntry[];
  gameOver: VictoryScoreBreakdown | null;
  nextIdCounter: number;
  stagingCardsRemaining: number;
  // Tracks which players have finished committing or optional engagement in current step
  stepCompletedPlayers: string[];
  // Scenario scripting state (universal across all 154 Hall of Beorn scenarios)
  setAsideIds: string[];
  alliesPlayedThisRound: number;
  cardsPlayedFromHandThisRound: number;
  prisonerHeroId: string | null;
  guardedByMap: Record<string, string>; // objectiveInstanceId -> guardianInstanceId
  scenarioFlags: Record<string, boolean | number | string>;
  // Temporary preview modal (e.g. Denethor / Henamarth look at top encounter card)
  revealedTopCardModal: {
    playerId: string;
    cardInstanceId: string;
    canMoveToBottom: boolean;
    sourceName: string;
  } | null;
}

export interface DeckDefinition {
  id: string;
  name: string;
  description?: string;
  block?: string;
  expansion?: string;
  isStarterDeck: boolean;
  heroCodes: string[];
  cardCounts: Record<string, number>;
  createdAt: string;
}

export type GameAction =
  | { type: 'PLAY_CARD'; playerId: string; instanceId: string; targetId?: string; xValue?: number }
  | { type: 'ACTIVATE_ABILITY'; playerId: string; instanceId: string; abilityIndex?: number; targetId?: string }
  | { type: 'TOGGLE_QUEST_COMMIT'; playerId: string; instanceId: string }
  | { type: 'CONFIRM_QUEST_COMMIT'; playerId: string }
  | { type: 'OPTIONAL_ENGAGE'; playerId: string; enemyId: string }
  | { type: 'PASS_OPTIONAL_ENGAGE'; playerId: string }
  | { type: 'SELECT_ATTACKING_ENEMY'; playerId: string; enemyId: string }
  | { type: 'DECLARE_DEFENDER'; playerId: string; defenderId: string }
  | { type: 'CONFIRM_DEFENDERS'; playerId: string }
  | { type: 'DECLARE_UNDEFENDED'; playerId: string }
  | { type: 'SELECT_ATTACK_TARGET'; playerId: string; enemyId: string }
  | { type: 'TOGGLE_ATTACKER'; playerId: string; attackerId: string }
  | { type: 'CONFIRM_ATTACK'; playerId: string }
  | { type: 'PASS_PLAYER_ATTACKS'; playerId: string }
  | { type: 'PASS_ACTION_WINDOW'; playerId: string }
  | { type: 'RESOLVE_CHOICE'; playerId: string; selectedOptionIds: string[]; cancelled?: boolean }
  | { type: 'RESOLVE_TOP_CARD_MODAL'; moveToBottom: boolean }
  | { type: 'TOGGLE_FULL_CONTROL' }
  | { type: 'ADVANCE_STEP' };

export interface LegalAction {
  action: GameAction;
  label: string;
  description?: string;
  sourceInstanceId?: string;
  requiresTarget?: boolean;
  validTargetIds?: string[];
  category: 'play' | 'ability' | 'phase' | 'combat' | 'quest' | 'engage' | 'pass';
}
