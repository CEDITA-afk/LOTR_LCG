import {
  CardDefinition,
  CardInstance,
  CombatContext,
  DeckDefinition,
  GameAction,
  GameState,
  LegalAction,
  LoadedScenario,
  Phase,
  PlayerState,
} from './types';
import {
  PASSAGE_THROUGH_MIRKWOOD_ENCOUNTER,
  PASSAGE_THROUGH_MIRKWOOD_QUESTS,
} from './encounterData';
import {
  canAttachToTarget,
  canPayForCard,
  getAttachmentsOn,
  getEffectivePlayCost,
  getEffectiveStats,
  getKeywordNumber,
  getPlayerCharactersInPlay,
  getPlayerHeroesInPlay,
  getTotalQuestWillpower,
  getTotalStagingThreat,
  hasKeyword,
  pruneModifiers,
  violatesUniqueness,
} from './stats';
import {
  addProgress,
  addProgressToLocation,
  addResources,
  appendLog,
  checkElimination,
  cloneState,
  dealDamage,
  discardAttachmentsOn,
  discardCardFromPlay,
  drawCards,
  drawEncounterTop,
  exhaustCharacter,
  getPlayerHand,
  modifyThreat,
  nextId,
  registerScenarioLifecycleHooks,
  shuffleIds,
  spendResourcesFromMatchingHeroes,
} from './primitives';
import {
  canPayTravelCost,
  checkShadowCancel,
  checkWhenRevealedCancel,
  executeTravelToLocation,
  getCardAbilitiesInPlay,
  getPlayableEventAction,
  isActionWindowStep,
  onCardEnteredPlay,
  onEnemyEngaged,
  openTargetChoice,
  processQueuedResponseCheck,
  resolveCardAbility,
  resolveCardChoice,
  resolveEventPlay,
  resolveShadowEffect,
  resolveWhenRevealedEffect,
  triggerQuestCommitResponses,
} from './cardScripts';
import { getScenarioPhaseRules, normalizeCardName } from './scenarioRules';
import {
  canAdvanceCurrentQuestStage,
  checkScenarioImmediateVictory,
  executeScenarioSetup,
  getForcedTravelLocationId,
  getUniversalEncounterActions,
  onBespokeEncounterPhaseStart,
  onBespokeQuestPhaseStart,
  onBespokeQuestProgressPlaced,
  onBespokeQuestResolved,
  onQuestStageEntered,
  onUniversalCardLeftPlay,
  onUniversalEnemyAfterAttack,
  resolveCombatStartArchery,
  resolveEndOfCombatScenarioEffects,
  resolveEndOfRoundScenarioEffects,
  resolveRefreshPhaseEffects,
  resolveUniversalEncounterArrival,
} from './scenarioScriptEngine';

// Register acyclic lifecycle hooks for primitives.ts
registerScenarioLifecycleHooks({
  onCardLeftPlay: (state, inst, def, reason) => {
    onUniversalCardLeftPlay(state, inst, def, reason);
  },
  canAdvanceQuest: (state, questDef) => canAdvanceCurrentQuestStage(state, questDef),
  onQuestStageEntered: (state, nextQuestDef) => {
    onQuestStageEntered(state, nextQuestDef);
  },
  onQuestProgressPlaced: (state) => {
    onBespokeQuestProgressPlaced(state);
    checkScenarioImmediateVictory(state);
  },
});

export interface StartGameConfig {
  catalog: Record<string, CardDefinition>;
  playerDecks: { id: string; name: string; deck: DeckDefinition }[];
  scenario?: LoadedScenario | null;
}

function emptyCombat(): CombatContext {
  return {
    enemiesRemainingToAttack: [],
    currentEnemyId: null,
    currentDefendingPlayerId: null,
    currentDefenderIds: [],
    undefended: false,
    currentShadowIndex: 0,
    revealedShadowId: null,
    shadowCanceled: false,
    hadResolvedShadow: false,
    enemiesAttackedByPlayer: {},
    selectedTargetEnemyId: null,
    selectedAttackerIds: [],
    dunhereStagingTarget: false,
    quickStrikeInProgress: null,
  };
}

function createCardInstance(
  state: GameState,
  cardCode: string,
  ownerId: string,
  zone: CardInstance['zone'],
  faceDown = false
): CardInstance {
  const id = nextId(state, 'c');
  const inst: CardInstance = {
    instanceId: id,
    cardCode,
    ownerId,
    controllerId: ownerId,
    zone,
    exhausted: false,
    committedToQuest: false,
    faceDown,
    attachedToId: null,
    engagedPlayerId: null,
    shadowCards: [],
    shadowOwnerEnemyId: null,
    tokens: { resources: 0, damage: 0, progress: 0, time: 0, customCounters: {} },
    roundEnteredPlay: 0,
    triggeredThisRound: 0,
    triggeredThisPhase: 0,
    attackedThisRound: false,
  };
  state.cards[id] = inst;
  return inst;
}

export function createInitialGameState(config: StartGameConfig): GameState {
  const playerOrder = config.playerDecks.map((p) => p.id);
  const players: Record<string, PlayerState> = {};

  const customScenario =
    config.scenario &&
    config.scenario.slug !== 'Passage-Through-Mirkwood' &&
    config.scenario.quests.length > 0 &&
    config.scenario.encounterCards.length > 0
      ? config.scenario
      : null;

  // Merge scenario cards into state catalog (and enrich Passage Through Mirkwood imageUrls if provided)
  const mergedCatalog: Record<string, CardDefinition> = { ...config.catalog };
  if (config.scenario) {
    for (const q of config.scenario.quests) {
      if (customScenario) {
        mergedCatalog[q.code] = q;
      } else if (q.imageUrl) {
        // Attach Hall of Beorn quest images to scripted Mirkwood quests by stage number
        const matchingScripted = PASSAGE_THROUGH_MIRKWOOD_QUESTS.find(
          (sq) =>
            sq.stageNumber === q.stageNumber &&
            (sq.stageNumber !== 3 ||
              q.name.toLowerCase().includes(sq.name.toLowerCase().slice(0, 12)))
        );
        if (matchingScripted && mergedCatalog[matchingScripted.code]) {
          mergedCatalog[matchingScripted.code] = {
            ...mergedCatalog[matchingScripted.code],
            imageUrl: q.imageUrl,
          };
        }
      }
    }
    for (const entry of config.scenario.encounterCards) {
      if (customScenario) {
        mergedCatalog[entry.card.code] = entry.card;
      } else if (entry.card.imageUrl && mergedCatalog[entry.card.code]) {
        mergedCatalog[entry.card.code] = {
          ...mergedCatalog[entry.card.code],
          imageUrl: entry.card.imageUrl,
        };
      }
    }
  }

  // Guarantee safe array/string fields on all catalog entries (RingsDB/Hall of Beorn/Excel imports)
  for (const [k, def] of Object.entries(mergedCatalog)) {
    if (!def) continue;
    if (!Array.isArray(def.traits) || !Array.isArray(def.keywords) || typeof def.text !== 'string' || !def.baseName) {
      mergedCatalog[k] = {
        ...def,
        baseName: def.baseName || def.name || def.code,
        traits: Array.isArray(def.traits) ? def.traits : [],
        keywords: Array.isArray(def.keywords) ? def.keywords : [],
        text: typeof def.text === 'string' ? def.text : '',
      };
    }
  }

  const questDeckCodes = customScenario
    ? customScenario.quests.map((q) => q.code)
    : [
        PASSAGE_THROUGH_MIRKWOOD_QUESTS[0].code,
        PASSAGE_THROUGH_MIRKWOOD_QUESTS[1].code,
        PASSAGE_THROUGH_MIRKWOOD_QUESTS[2].code,
      ];

  const state: GameState = {
    scenarioId: customScenario ? customScenario.slug : 'passage-through-mirkwood',
    scenarioName: customScenario ? customScenario.title : 'Passage Through Mirkwood',
    scenarioMode: config.scenario?.mode ?? 'normal',
    round: 1,
    phase: 'Setup',
    step: 'mulligan',
    firstPlayerId: playerOrder[0],
    activePlayerId: playerOrder[0],
    playerOrder,
    players,
    cards: {},
    catalog: mergedCatalog,
    questDeck: questDeckCodes,
    currentQuestIndex: 0,
    questProgress: 0,
    chosenPathVariant: null,
    activeLocationId: null,
    stagingAreaIds: [],
    encounterDeckIds: [],
    encounterDiscardIds: [],
    victoryDisplayIds: [],
    modifiers: [],
    pendingChoice: null,
    resolutionQueue: [],
    combat: emptyCombat(),
    passedPlayers: [],
    fullControl: false,
    log: [],
    gameOver: null,
    nextIdCounter: 1,
    stagingCardsRemaining: 0,
    stepCompletedPlayers: [],
    revealedTopCardModal: null,
    setAsideIds: [],
    alliesPlayedThisRound: 0,
    cardsPlayedFromHandThisRound: 0,
    prisonerHeroId: null,
    guardedByMap: {},
    scenarioFlags: {},
  };

  // Setup each player's heroes and shuffled draw deck
  for (const pd of config.playerDecks) {
    let startingThreat = 0;
    const heroIds: string[] = [];
    for (const hCode of pd.deck.heroCodes) {
      const def = state.catalog[hCode];
      if (!def) continue;
      startingThreat += def.threatCost ?? 0;
      const heroInst = createCardInstance(state, hCode, pd.id, 'play', false);
      if (state.scenarioMode === 'easy') {
        heroInst.tokens.resources = 1;
      }
      heroIds.push(heroInst.instanceId);
    }

    state.players[pd.id] = {
      id: pd.id,
      name: pd.name,
      threat: startingThreat,
      startingThreat,
      eliminated: false,
      optionalEngagementsLeft: 1,
      deckName: pd.deck.name,
      deadHeroThreatTotal: 0,
      heroIds,
      multiDefendThisPhase: false,
      mulliganTaken: false,
      eowynUsedThisRound: false,
      threatReducedNonBoonThisRound: 0,
    };

    // Build shuffled draw deck
    const rawCodes: string[] = [];
    for (const [code, count] of Object.entries(pd.deck.cardCounts)) {
      if (!state.catalog[code]) continue;
      for (let i = 0; i < count; i += 1) {
        rawCodes.push(code);
      }
    }
    const shuffledCodes = shuffleIds(rawCodes);
    for (const code of shuffledCodes) {
      createCardInstance(state, code, pd.id, 'deck', true);
    }
    // Draw starting hand of 6 cards
    drawCards(state, pd.id, 6, true);
  }

  if (state.scenarioMode === 'easy') {
    appendLog(state, 'Easy Mode: Each Hero begins the game with 1 additional resource.', 'info');
  }

  if (customScenario) {
    // Build imported Hall of Beorn Scenario Encounter Deck
    const encounterPool: string[] = [];
    for (const entry of customScenario.encounterCards) {
      for (let i = 0; i < entry.count; i += 1) {
        const enc = createCardInstance(state, entry.card.code, 'encounter', 'encounterDeck', true);
        encounterPool.push(enc.instanceId);
      }
    }
    state.encounterDeckIds = shuffleIds(encounterPool);

    const stage1 = state.catalog[state.questDeck[0]];
    appendLog(
      state,
      `Scenario Setup: ${customScenario.title} (${customScenario.mode.toUpperCase()} · ${customScenario.quests.length} Quest Stages, ${customScenario.totalEncounterCount} Encounter Cards).`,
      'quest'
    );
    if (stage1?.setupText) {
      appendLog(state, `Stage 1A ${stage1.setupText}`, 'info');
    }
    executeScenarioSetup(state);
  } else {
    // Build 100% scripted Passage Through Mirkwood Encounter Deck
    let placedForestSpider = false;
    let placedOldForestRoad = false;
    const encounterPool: string[] = [];

    for (const entry of PASSAGE_THROUGH_MIRKWOOD_ENCOUNTER) {
      for (let i = 0; i < entry.count; i += 1) {
        if (entry.card.code === '01096' && !placedForestSpider) {
          const spider = createCardInstance(state, entry.card.code, 'encounter', 'staging', false);
          state.stagingAreaIds.push(spider.instanceId);
          placedForestSpider = true;
        } else if (entry.card.code === '01099' && !placedOldForestRoad) {
          const road = createCardInstance(state, entry.card.code, 'encounter', 'staging', false);
          state.stagingAreaIds.push(road.instanceId);
          placedOldForestRoad = true;
        } else {
          const enc = createCardInstance(state, entry.card.code, 'encounter', 'encounterDeck', true);
          encounterPool.push(enc.instanceId);
        }
      }
    }
    state.encounterDeckIds = shuffleIds(encounterPool);

    appendLog(
      state,
      'Scenario Setup: Passage Through Mirkwood. Forest Spider and Old Forest Road added to the Staging Area.',
      'quest'
    );
  }

  // Open Mulligan choice for first player
  openMulliganChoice(state, state.playerOrder[0]);

  return state;
}

function openMulliganChoice(state: GameState, playerId: string): void {
  state.activePlayerId = playerId;
  state.step = 'mulligan';
  state.pendingChoice = {
    id: nextId(state, 'choice'),
    playerId,
    type: 'mulligan',
    title: `${state.players[playerId].name} — Opening Hand Mulligan`,
    prompt: 'Inspect your 6-card opening hand below. Keep this hand or take a one-time Mulligan?',
    options: [
      { id: 'keep', label: 'Keep Opening Hand', description: 'Begin Round 1 with these 6 cards.' },
      { id: 'mulligan', label: 'Mulligan (Redraw 6)', description: 'Shuffle your hand back into your deck and draw 6 new cards.' },
    ],
    minSelect: 1,
    maxSelect: 1,
    canCancel: false,
    effectKind: 'mulligan_decision',
  };
}

function getActivePlayersInTurnOrder(state: GameState): string[] {
  const idx = state.playerOrder.indexOf(state.firstPlayerId);
  const rotated =
    idx >= 0
      ? [...state.playerOrder.slice(idx), ...state.playerOrder.slice(0, idx)]
      : [...state.playerOrder];
  return rotated.filter((pid) => !state.players[pid].eliminated);
}

/**
 * Checks whether a given player has ANY playable Event or usable Ability in the current Action Window.
 */
function getPlayerActionWindowMoves(state: GameState, playerId: string): LegalAction[] {
  if (state.players[playerId]?.eliminated) return [];
  const moves: LegalAction[] = [];
  const rules = getScenarioPhaseRules(state);
  const handLimitHit =
    rules.maxCardsFromHandPerRound !== null &&
    state.cardsPlayedFromHandThisRound >= rules.maxCardsFromHandPerRound;

  // Events in hand (respect scenario card-play restrictions)
  if (!rules.blockAllPlayerCards && !rules.blockEvents && !handLimitHit) {
    for (const card of getPlayerHand(state, playerId)) {
      const def = state.catalog[card.cardCode];
      if (def?.type === 'Event') {
        const evAction = getPlayableEventAction(state, playerId, card);
        if (evAction) moves.push(evAction);
      }
    }
  }

  // Abilities on cards in play + universal encounter/objective actions
  moves.push(...getCardAbilitiesInPlay(state, playerId));
  moves.push(...getUniversalEncounterActions(state, playerId));

  return moves;
}

function canOptionallyEngageEnemy(
  state: GameState,
  playerId: string,
  enemy: CardInstance
): boolean {
  const def = state.catalog[enemy.cardCode];
  if (!def) return false;
  const txt = (def.text || '').toLowerCase();
  const norm = normalizeCardName(def.name);
  if (txt.includes('cannot engage or be engaged')) return false;
  if (norm === 'goblin archer' || /players cannot optionally engage\b/i.test(txt)) {
    if (norm === 'goblin sniper') {
      const otherStagingEnemies = state.stagingAreaIds.filter(
        (id) => id !== enemy.instanceId && state.catalog[state.cards[id]?.cardCode]?.type === 'Enemy'
      );
      if (otherStagingEnemies.length > 0) return false;
    } else if (norm === 'goblin scout') {
      if ((state.players[playerId]?.threat ?? 0) >= 25) return false;
    } else if (norm === 'the watcher') {
      const otherTentacle = Object.values(state.cards).some(
        (c) =>
          c.instanceId !== enemy.instanceId &&
          (c.zone === 'staging' || c.zone === 'engaged') &&
          state.catalog[c.cardCode]?.traits.some((t) => t.toLowerCase() === 'tentacle')
      );
      if (otherTentacle) return false;
    } else {
      return false;
    }
  }
  if (/threat of (\d+) or higher cannot optionally engage/i.test(txt)) {
    const m = txt.match(/threat of (\d+) or higher cannot optionally engage/i);
    if (m && (state.players[playerId]?.threat ?? 0) >= parseInt(m[1], 10)) return false;
  }
  if (/cannot be optionally engaged/i.test(txt)) {
    if (norm === 'the watcher') {
      const otherTentacle = Object.values(state.cards).some(
        (c) =>
          c.instanceId !== enemy.instanceId &&
          (c.zone === 'staging' || c.zone === 'engaged') &&
          state.catalog[c.cardCode]?.traits.some((t) => t.toLowerCase() === 'tentacle')
      );
      if (otherTentacle) return false;
    } else {
      return false;
    }
  }
  return true;
}

/**
 * Returns ALL legal actions for the given player in the current GameState.
 */
export function getLegalActions(state: GameState, playerId: string): LegalAction[] {
  if (state.gameOver || state.pendingChoice || state.revealedTopCardModal) {
    return [];
  }
  const player = state.players[playerId];
  if (!player || player.eliminated) return [];

  const actions: LegalAction[] = [];

  // Planning Phase: active player may play Allies, Attachments, Events, Abilities, or Pass
  if (state.step === 'planning_action') {
    const rules = getScenarioPhaseRules(state);
    const handLimitHit =
      rules.maxCardsFromHandPerRound !== null &&
      state.cardsPlayedFromHandThisRound >= rules.maxCardsFromHandPerRound;
    const allyLimitHit =
      rules.maxAlliesPerRound !== null &&
      state.alliesPlayedThisRound >= rules.maxAlliesPerRound;

    if (state.activePlayerId === playerId && !rules.blockAllPlayerCards && !handLimitHit) {
      for (const card of getPlayerHand(state, playerId)) {
        const def = state.catalog[card.cardCode];
        if (!def) continue;

        if (def.type === 'Ally' && !allyLimitHit) {
          if (
            canPayForCard(state, playerId, def.code) &&
            !violatesUniqueness(state, def.code)
          ) {
            const effCost = getEffectivePlayCost(state, playerId, def.code);
            actions.push({
              action: { type: 'PLAY_CARD', playerId, instanceId: card.instanceId },
              label: `Play ${def.name}`,
              description: `Cost ${effCost} ${def.sphere}`,
              sourceInstanceId: card.instanceId,
              category: 'play',
            });
          }
        } else if (def.type === 'Attachment') {
          if (
            canPayForCard(state, playerId, def.code) &&
            !violatesUniqueness(state, def.code)
          ) {
            const validTargets = Object.values(state.cards)
              .filter((t) => canAttachToTarget(state, def.code, t.instanceId))
              .map((t) => t.instanceId);
            if (validTargets.length > 0) {
              const effCost = getEffectivePlayCost(state, playerId, def.code);
              actions.push({
                action: { type: 'PLAY_CARD', playerId, instanceId: card.instanceId },
                label: `Attach ${def.name}`,
                description: `Cost ${effCost} ${def.sphere}`,
                sourceInstanceId: card.instanceId,
                requiresTarget: true,
                validTargetIds: validTargets,
                category: 'play',
              });
            }
          }
        }
      }
    }

    // Events & Abilities can be played in Planning action window
    actions.push(...getPlayerActionWindowMoves(state, playerId));

    if (state.activePlayerId === playerId) {
      actions.push({
        action: { type: 'PASS_ACTION_WINDOW', playerId },
        label: 'End Planning',
        category: 'pass',
      });
    }
    return actions;
  }

  // Standard Action Windows (Resource, Quest commit/staging, Travel, Encounter, Combat, Refresh)
  if (isActionWindowStep(state.step)) {
    actions.push(...getPlayerActionWindowMoves(state, playerId));
    if (state.activePlayerId === playerId) {
      actions.push({
        action: { type: 'PASS_ACTION_WINDOW', playerId },
        label: 'Pass',
        category: 'pass',
      });
    }
    return actions;
  }

  // Quest Commit Step
  if (state.step === 'quest_commit' && state.activePlayerId === playerId) {
    const forcedCommitAll = getScenarioPhaseRules(state).forcedCommitAll;
    const readyChars = getPlayerCharactersInPlay(state, playerId).filter(
      (c) => !c.exhausted && !getEffectiveStats(state, c.instanceId).cannotCommitToQuest
    );
    if (!forcedCommitAll) {
      for (const ch of readyChars) {
        const def = state.catalog[ch.cardCode];
        actions.push({
          action: { type: 'TOGGLE_QUEST_COMMIT', playerId, instanceId: ch.instanceId },
          label: ch.committedToQuest ? `Uncommit ${def.name}` : `Commit ${def.name}`,
          sourceInstanceId: ch.instanceId,
          category: 'quest',
        });
      }
    }
    actions.push({
      action: { type: 'CONFIRM_QUEST_COMMIT', playerId },
      label: forcedCommitAll ? 'Commit All Characters (Forced)' : 'Commit to Quest',
      category: 'phase',
    });
    return actions;
  }

  // Encounter Optional Engagement
  if (state.step === 'encounter_optional' && state.activePlayerId === playerId) {
    const rules = getScenarioPhaseRules(state);
    if (player.optionalEngagementsLeft > 0 && !rules.blockOptionalEngage) {
      for (const sid of state.stagingAreaIds) {
        const inst = state.cards[sid];
        if (
          inst &&
          state.catalog[inst.cardCode]?.type === 'Enemy' &&
          canOptionallyEngageEnemy(state, playerId, inst)
        ) {
          actions.push({
            action: { type: 'OPTIONAL_ENGAGE', playerId, enemyId: sid },
            label: `Engage ${state.catalog[inst.cardCode].name}`,
            sourceInstanceId: sid,
            category: 'engage',
          });
        }
      }
    }
    actions.push({
      action: { type: 'PASS_OPTIONAL_ENGAGE', playerId },
      label: 'Skip Optional Engagement',
      category: 'pass',
    });
    return actions;
  }

  // Combat: Select next attacking enemy
  if (state.step === 'combat_enemy_select' && state.activePlayerId === playerId) {
    for (const eid of state.combat.enemiesRemainingToAttack) {
      const enemy = state.cards[eid];
      if (!enemy || enemy.engagedPlayerId !== playerId) continue;
      if (getEffectiveStats(state, eid).cannotAttack) continue;
      actions.push({
        action: { type: 'SELECT_ATTACKING_ENEMY', playerId, enemyId: eid },
        label: `Resolve Attack: ${state.catalog[enemy.cardCode].name}`,
        sourceInstanceId: eid,
        category: 'combat',
      });
    }
    return actions;
  }

  // Combat: Declare Defender (own ready characters OR other player's ready Sentinel characters)
  if (state.step === 'combat_enemy_defend') {
    const defPid = state.combat.currentDefendingPlayerId;
    const canMulti = defPid ? state.players[defPid].multiDefendThisPhase : false;

    // Own ready characters for defending player
    if (playerId === defPid) {
      for (const ch of getPlayerCharactersInPlay(state, playerId)) {
        if (
          (!ch.exhausted || state.combat.currentDefenderIds.includes(ch.instanceId)) &&
          !getEffectiveStats(state, ch.instanceId).cannotDefend
        ) {
          actions.push({
            action: { type: 'DECLARE_DEFENDER', playerId, defenderId: ch.instanceId },
            label: `Defend with ${state.catalog[ch.cardCode].name}`,
            sourceInstanceId: ch.instanceId,
            category: 'combat',
          });
        }
      }
    } else if (state.combat.currentDefenderIds.length === 0) {
      // Other player's ready Sentinel characters (Official FAQ p.6: Sentinel cannot join an already-defended Stand Together attack!)
      for (const ch of getPlayerCharactersInPlay(state, playerId)) {
        if (
          !ch.exhausted &&
          hasKeyword(state, ch.instanceId, 'Sentinel') &&
          !getEffectiveStats(state, ch.instanceId).cannotDefend
        ) {
          actions.push({
            action: { type: 'DECLARE_DEFENDER', playerId, defenderId: ch.instanceId },
            label: `Sentinel Defend: ${state.catalog[ch.cardCode].name}`,
            sourceInstanceId: ch.instanceId,
            category: 'combat',
          });
        }
      }
    }

    // Events & Abilities (e.g. Feint, Blade Mastery, Protector of Lórien) usable before shadow reveal!
    actions.push(...getPlayerActionWindowMoves(state, playerId));

    if (playerId === defPid) {
      if (canMulti && state.combat.currentDefenderIds.length > 0) {
        actions.push({
          action: { type: 'CONFIRM_DEFENDERS', playerId },
          label: `Confirm Defenders (${state.combat.currentDefenderIds.length})`,
          category: 'combat',
        });
      }
      if (state.combat.currentDefenderIds.length === 0) {
        actions.push({
          action: { type: 'DECLARE_UNDEFENDED', playerId },
          label: 'Take Undefended',
          category: 'combat',
        });
      }
    }
    return actions;
  }

  // Combat: Player Attack — Select Enemy Target
  if (state.step === 'combat_player_attack_select_enemy' && state.activePlayerId === playerId) {
    const alreadyAttacked = state.combat.enemiesAttackedByPlayer[playerId] ?? [];
    const ownReady = getPlayerCharactersInPlay(state, playerId).filter(
      (c) => !c.exhausted && !getEffectiveStats(state, c.instanceId).cannotAttack
    );
    const otherReadyRanged = Object.values(state.cards).filter(
      (c) =>
        c.zone === 'play' &&
        c.controllerId !== playerId &&
        !c.exhausted &&
        !getEffectiveStats(state, c.instanceId).cannotAttack &&
        hasKeyword(state, c.instanceId, 'Ranged')
    );
    const hasOwnReadyRanged = ownReady.some((c) => hasKeyword(state, c.instanceId, 'Ranged'));
    const hasReadyDunhere = ownReady.some((c) => c.cardCode === '01009');

    // Engaged enemies (own engaged if ownReady or otherReadyRanged; other players' engaged if ownReadyRanged)
    const engagedEnemies = Object.values(state.cards).filter(
      (c) =>
        c.zone === 'engaged' &&
        (state.catalog[c.cardCode]?.type === 'Enemy' || Boolean(c.isOrcGuard))
    );
    for (const enemy of engagedEnemies) {
      if (alreadyAttacked.includes(enemy.instanceId)) continue;
      const isOwn = enemy.engagedPlayerId === playerId;
      if ((isOwn && (ownReady.length > 0 || otherReadyRanged.length > 0)) || (!isOwn && hasOwnReadyRanged)) {
        const enemyLabel = enemy.isOrcGuard ? 'Orc Guard' : state.catalog[enemy.cardCode].name;
        actions.push({
          action: { type: 'SELECT_ATTACK_TARGET', playerId, enemyId: enemy.instanceId },
          label: `Attack ${enemyLabel}`,
          sourceInstanceId: enemy.instanceId,
          category: 'combat',
        });
      }
    }

    // Dúnhere (01009) can target an enemy in the staging area!
    if (hasReadyDunhere) {
      for (const sid of state.stagingAreaIds) {
        const enemy = state.cards[sid];
        if (
          enemy &&
          state.catalog[enemy.cardCode]?.type === 'Enemy' &&
          !alreadyAttacked.includes(sid)
        ) {
          actions.push({
            action: { type: 'SELECT_ATTACK_TARGET', playerId, enemyId: sid },
            label: `Dúnhere Attack (Staging): ${state.catalog[enemy.cardCode].name}`,
            sourceInstanceId: sid,
            category: 'combat',
          });
        }
      }
    }

    actions.push(...getPlayerActionWindowMoves(state, playerId));
    actions.push({
      action: { type: 'PASS_PLAYER_ATTACKS', playerId },
      label: 'Done Attacking',
      category: 'pass',
    });
    return actions;
  }

  // Combat: Player Attack — Toggle Attackers
  if (state.step === 'combat_player_attack_select_attackers') {
    const targetId = state.combat.selectedTargetEnemyId;
    const target = targetId ? state.cards[targetId] : undefined;
    if (target) {
      if (state.combat.dunhereStagingTarget) {
        // Only Dúnhere alone may attack staging enemy
        const dunhere = getPlayerCharactersInPlay(state, state.activePlayerId).find(
          (c) =>
            c.cardCode === '01009' &&
            !c.exhausted &&
            !getEffectiveStats(state, c.instanceId).cannotAttack
        );
        if (dunhere && playerId === state.activePlayerId) {
          actions.push({
            action: { type: 'TOGGLE_ATTACKER', playerId, attackerId: dunhere.instanceId },
            label: 'Toggle Dúnhere',
            sourceInstanceId: dunhere.instanceId,
            category: 'combat',
          });
        }
      } else {
        // Own ready characters (if target engaged with active player) + any ready Ranged characters
        for (const ch of getPlayerCharactersInPlay(state, playerId)) {
          if (ch.exhausted || getEffectiveStats(state, ch.instanceId).cannotAttack) continue;
          const isTargetEngagedWithMe = target.engagedPlayerId === playerId;
          const isRanged = hasKeyword(state, ch.instanceId, 'Ranged');
          if (isTargetEngagedWithMe || isRanged) {
            actions.push({
              action: { type: 'TOGGLE_ATTACKER', playerId, attackerId: ch.instanceId },
              label: `Toggle Attacker: ${state.catalog[ch.cardCode].name}`,
              sourceInstanceId: ch.instanceId,
              category: 'combat',
            });
          }
        }
      }
    }

    actions.push(...getPlayerActionWindowMoves(state, playerId));

    if (playerId === state.activePlayerId) {
      if (state.combat.selectedAttackerIds.length > 0) {
        actions.push({
          action: { type: 'CONFIRM_ATTACK', playerId },
          label: `Confirm Attack (${state.combat.selectedAttackerIds.length})`,
          category: 'combat',
        });
      }
      actions.push({
        action: { type: 'PASS_PLAYER_ATTACKS', playerId },
        label: 'Cancel Target',
        category: 'pass',
      });
    }
    return actions;
  }

  return actions;
}

/**
 * Pure top-level state transition reducer.
 */
export function applyAction(prevState: GameState, action: GameAction): GameState {
  const state = cloneState(prevState);

  if (action.type === 'TOGGLE_FULL_CONTROL') {
    state.fullControl = !state.fullControl;
    appendLog(
      state,
      `Full Control ${state.fullControl ? 'ENABLED (stops at every Action Window)' : 'DISABLED (Auto-Pass empty windows)'}.`,
      'info'
    );
    return state;
  }

  if (state.gameOver) return state;

  // Handle top encounter card peek modal (Denethor / Henamarth)
  if (action.type === 'RESOLVE_TOP_CARD_MODAL' && state.revealedTopCardModal) {
    const modal = state.revealedTopCardModal;
    if (action.moveToBottom && modal.canMoveToBottom && state.encounterDeckIds.length > 1) {
      const idx = state.encounterDeckIds.indexOf(modal.cardInstanceId);
      if (idx >= 0) {
        state.encounterDeckIds.splice(idx, 1);
        state.encounterDeckIds.push(modal.cardInstanceId);
        appendLog(state, `${modal.sourceName} moved the top encounter card to the bottom of the Encounter Deck.`, 'action');
      }
    }
    state.revealedTopCardModal = null;
    drainResolutionAndAutoPass(state);
    return state;
  }

  // Handle PendingChoice resolution
  if (action.type === 'RESOLVE_CHOICE' && state.pendingChoice) {
    const choice = state.pendingChoice;
    state.pendingChoice = null;
    handlePendingChoice(state, choice, action.selectedOptionIds, action.cancelled);
    drainResolutionAndAutoPass(state);
    return state;
  }

  if (state.pendingChoice) {
    return state;
  }

  switch (action.type) {
    case 'PLAY_CARD': {
      handlePlayCard(state, action.playerId, action.instanceId, action.targetId);
      break;
    }

    case 'ACTIVATE_ABILITY': {
      resolveCardAbility(state, action.playerId, action.instanceId);
      break;
    }

    case 'TOGGLE_QUEST_COMMIT': {
      if (getScenarioPhaseRules(state).forcedCommitAll) break;
      const ch = state.cards[action.instanceId];
      if (
        ch &&
        ch.controllerId === action.playerId &&
        ch.zone === 'play' &&
        !ch.exhausted &&
        !getEffectiveStats(state, ch.instanceId).cannotCommitToQuest
      ) {
        ch.committedToQuest = !ch.committedToQuest;
      }
      break;
    }

    case 'CONFIRM_QUEST_COMMIT': {
      const pid = action.playerId;
      if (getScenarioPhaseRules(state).forcedCommitAll) {
        for (const ch of getPlayerCharactersInPlay(state, pid)) {
          if (!ch.exhausted && !getEffectiveStats(state, ch.instanceId).cannotCommitToQuest) {
            ch.committedToQuest = true;
          }
        }
      }
      const committed = getPlayerCharactersInPlay(state, pid).filter((c) => c.committedToQuest);
      for (const ch of committed) {
        if (!getEffectiveStats(state, ch.instanceId).doesNotExhaustToQuest) {
          ch.exhausted = true;
        }
      }
      const totalWp = committed.reduce(
        (s, c) => s + getEffectiveStats(state, c.instanceId).willpower,
        0
      );
      appendLog(
        state,
        `${state.players[pid].name} committed ${committed.length} character${committed.length !== 1 ? 's' : ''} (WP: ${totalWp}).`,
        'quest'
      );
      triggerQuestCommitResponses(
        state,
        pid,
        committed.map((c) => c.instanceId)
      );
      state.stepCompletedPlayers.push(pid);

      const remaining = getActivePlayersInTurnOrder(state).filter(
        (id) => !state.stepCompletedPlayers.includes(id)
      );
      if (remaining.length > 0) {
        state.activePlayerId = remaining[0];
      } else {
        state.stepCompletedPlayers = [];
        enterActionWindow(state, 'quest_action_after_commit');
      }
      break;
    }

    case 'OPTIONAL_ENGAGE': {
      const enemy = state.cards[action.enemyId];
      if (
        enemy &&
        enemy.zone === 'staging' &&
        state.players[action.playerId].optionalEngagementsLeft > 0
      ) {
        state.stagingAreaIds = state.stagingAreaIds.filter((id) => id !== enemy.instanceId);
        enemy.zone = 'engaged';
        enemy.engagedPlayerId = action.playerId;
        state.players[action.playerId].optionalEngagementsLeft -= 1;
        appendLog(
          state,
          `${state.players[action.playerId].name} optionally engaged ${state.catalog[enemy.cardCode].name}.`,
          'combat'
        );
        onEnemyEngaged(state, enemy, action.playerId);
        advanceOptionalEngagementPlayer(state, action.playerId);
      }
      break;
    }

    case 'PASS_OPTIONAL_ENGAGE': {
      advanceOptionalEngagementPlayer(state, action.playerId);
      break;
    }

    case 'SELECT_ATTACKING_ENEMY': {
      beginEnemyAttack(state, action.enemyId);
      break;
    }

    case 'DECLARE_DEFENDER': {
      const ch = state.cards[action.defenderId];
      if (!ch || ch.zone !== 'play') break;
      const defPid = state.combat.currentDefendingPlayerId;
      const canMulti = defPid ? state.players[defPid].multiDefendThisPhase : false;

      if (canMulti) {
        if (state.combat.currentDefenderIds.includes(ch.instanceId)) {
          state.combat.currentDefenderIds = state.combat.currentDefenderIds.filter(
            (id) => id !== ch.instanceId
          );
        } else if (!ch.exhausted) {
          state.combat.currentDefenderIds.push(ch.instanceId);
        }
      } else if (!ch.exhausted) {
        state.combat.currentDefenderIds = [ch.instanceId];
        finalizeDefenderDeclaration(state);
      }
      break;
    }

    case 'CONFIRM_DEFENDERS': {
      if (state.combat.currentDefenderIds.length > 0) {
        finalizeDefenderDeclaration(state);
      }
      break;
    }

    case 'DECLARE_UNDEFENDED': {
      state.combat.undefended = true;
      state.combat.currentDefenderIds = [];
      appendLog(
        state,
        `Attack from ${state.catalog[state.cards[state.combat.currentEnemyId!]?.cardCode]?.name ?? 'Enemy'} declared UNDEFENDED!`,
        'warning'
      );
      revealNextShadowCard(state);
      break;
    }

    case 'SELECT_ATTACK_TARGET': {
      const enemy = state.cards[action.enemyId];
      if (!enemy) break;
      state.combat.selectedTargetEnemyId = enemy.instanceId;
      state.combat.selectedAttackerIds = [];
      state.combat.dunhereStagingTarget = enemy.zone === 'staging';
      state.step = 'combat_player_attack_select_attackers';
      if (state.combat.dunhereStagingTarget) {
        const dunhere = getPlayerCharactersInPlay(state, action.playerId).find(
          (c) => c.cardCode === '01009' && !c.exhausted
        );
        if (dunhere) state.combat.selectedAttackerIds = [dunhere.instanceId];
      }
      break;
    }

    case 'TOGGLE_ATTACKER': {
      const id = action.attackerId;
      if (state.combat.selectedAttackerIds.includes(id)) {
        state.combat.selectedAttackerIds = state.combat.selectedAttackerIds.filter(
          (x) => x !== id
        );
      } else {
        state.combat.selectedAttackerIds.push(id);
      }
      break;
    }

    case 'CONFIRM_ATTACK': {
      resolvePlayerAttack(state);
      break;
    }

    case 'PASS_PLAYER_ATTACKS': {
      if (state.step === 'combat_player_attack_select_attackers') {
        // Cancel target selection and go back to picking enemy
        state.combat.selectedTargetEnemyId = null;
        state.combat.selectedAttackerIds = [];
        state.combat.dunhereStagingTarget = false;
        state.step = 'combat_player_attack_select_enemy';
      } else {
        advancePlayerAttackTurn(state, action.playerId);
      }
      break;
    }

    case 'PASS_ACTION_WINDOW': {
      handlePassActionWindow(state, action.playerId);
      break;
    }

    case 'ADVANCE_STEP': {
      advanceFromCurrentStep(state);
      break;
    }
  }

  drainResolutionAndAutoPass(state);
  return state;
}

function handlePlayCard(
  state: GameState,
  playerId: string,
  instanceId: string,
  targetId?: string
): void {
  const inst = state.cards[instanceId];
  const def = inst ? state.catalog[inst.cardCode] : undefined;
  if (!inst || !def || inst.zone !== 'hand' || inst.ownerId !== playerId) return;

  const rules = getScenarioPhaseRules(state);
  if (rules.blockAllPlayerCards) return;
  if (
    rules.maxCardsFromHandPerRound !== null &&
    state.cardsPlayedFromHandThisRound >= rules.maxCardsFromHandPerRound
  ) {
    return;
  }

  if (def.type === 'Event') {
    if (rules.blockEvents) return;
    state.cardsPlayedFromHandThisRound += 1;
    resolveEventPlay(state, playerId, inst);
    return;
  }

  if (state.step !== 'planning_action' || state.activePlayerId !== playerId) return;
  if (!canPayForCard(state, playerId, def.code) || violatesUniqueness(state, def.code)) return;

  if (def.type === 'Ally') {
    if (rules.maxAlliesPerRound !== null && state.alliesPlayedThisRound >= rules.maxAlliesPerRound) {
      return;
    }
    const cost = getEffectivePlayCost(state, playerId, def.code);
    if (!spendResourcesFromMatchingHeroes(state, playerId, def.sphere, cost)) return;
    state.alliesPlayedThisRound += 1;
    state.cardsPlayedFromHandThisRound += 1;
    inst.zone = 'play';
    inst.controllerId = playerId;
    inst.exhausted = false;
    inst.roundEnteredPlay = state.round;
    appendLog(
      state,
      `${state.players[playerId].name} played Ally ${def.name} (Cost ${cost}).`,
      'action'
    );
    const playerDoomed = getKeywordNumber(state, inst.instanceId, 'Doomed');
    if (playerDoomed > 0) {
      appendLog(state, `${def.name} (Doomed ${playerDoomed}): Each player raises Threat by ${playerDoomed}.`, 'warning');
      for (const pid of getActivePlayersInTurnOrder(state)) {
        modifyThreat(state, pid, playerDoomed, `${def.name} (Doomed ${playerDoomed})`);
      }
    }
    onCardEnteredPlay(state, playerId, inst, true);
    return;
  }

  if (def.type === 'Attachment') {
    const cost = getEffectivePlayCost(state, playerId, def.code);
    const validTargets = Object.values(state.cards).filter((t) =>
      canAttachToTarget(state, def.code, t.instanceId)
    );
    if (validTargets.length === 0) return;

    if (targetId && validTargets.some((t) => t.instanceId === targetId)) {
      if (!spendResourcesFromMatchingHeroes(state, playerId, def.sphere, cost)) return;
      state.cardsPlayedFromHandThisRound += 1;
      attachCardToTarget(state, playerId, inst, targetId);
    } else if (validTargets.length === 1) {
      if (!spendResourcesFromMatchingHeroes(state, playerId, def.sphere, cost)) return;
      state.cardsPlayedFromHandThisRound += 1;
      attachCardToTarget(state, playerId, inst, validTargets[0].instanceId);
    } else {
      openTargetChoice(
        state,
        playerId,
        def.code,
        `Attach ${def.name}`,
        `Choose a target for ${def.name} (Cost ${cost} ${def.sphere}).`,
        validTargets,
        'play_attachment_target',
        true,
        { attachmentInstanceId: inst.instanceId }
      );
    }
  }
}

function attachCardToTarget(
  state: GameState,
  playerId: string,
  attInst: CardInstance,
  targetId: string
): void {
  const target = state.cards[targetId];
  if (!target) return;
  const targetDef = state.catalog[target.cardCode];
  attInst.zone = 'play';
  // Official FAQ (p.1, p.9, p.10): Controller of a player attachment on a character is that character's controller;
  // attachments played on enemies/locations remain controlled by the player who played them.
  attInst.controllerId =
    targetDef?.type === 'Hero' || targetDef?.type === 'Ally' || target.isObjectiveAlly
      ? target.controllerId
      : playerId;
  attInst.attachedToId = targetId;
  attInst.exhausted = false;
  attInst.roundEnteredPlay = state.round;
  appendLog(
    state,
    `${state.players[playerId].name} attached ${state.catalog[attInst.cardCode].name} to ${state.catalog[target.cardCode].name}.`,
    'action'
  );

  const playerDoomed = getKeywordNumber(state, attInst.instanceId, 'Doomed');
  if (playerDoomed > 0) {
    appendLog(
      state,
      `${state.catalog[attInst.cardCode].name} (Doomed ${playerDoomed}): Each player raises Threat by ${playerDoomed}.`,
      'warning'
    );
    for (const pid of getActivePlayersInTurnOrder(state)) {
      modifyThreat(state, pid, playerDoomed, `${state.catalog[attInst.cardCode].name} (Doomed ${playerDoomed})`);
    }
  }

  // Official Rulebook p.22 & FAQ p.1–2, p.12: Attaching a 3rd Restricted attachment requires immediately discarding/detaching 1 of them
  const restrictedAtts = getAttachmentsOn(state, targetId).filter((a) =>
    hasKeyword(state, a.instanceId, 'Restricted')
  );
  if (restrictedAtts.length > 2) {
    const chooserPid = state.players[target.controllerId] ? target.controllerId : playerId;
    openTargetChoice(
      state,
      chooserPid,
      attInst.cardCode,
      'Restricted Attachment Limit (Max 2)',
      `${state.catalog[target.cardCode]?.name ?? 'Character'} has ${restrictedAtts.length} Restricted attachments. Choose 1 Restricted attachment to discard/detach immediately:`,
      restrictedAtts,
      'discard_restricted_excess',
      false
    );
  }
}

function handlePendingChoice(
  state: GameState,
  choice: NonNullable<GameState['pendingChoice']>,
  selectedOptionIds: string[],
  cancelled?: boolean
): void {
  const firstSel = selectedOptionIds[0];

  switch (choice.effectKind) {
    case 'mulligan_decision': {
      const pid = choice.playerId;
      if (firstSel === 'mulligan') {
        const hand = getPlayerHand(state, pid);
        for (const c of hand) {
          c.zone = 'deck';
          c.faceDown = true;
        }
        // Reshuffle deck by randomizing card order via recreating deck draw order
        const deckInsts = Object.values(state.cards).filter(
          (c) => c.ownerId === pid && c.zone === 'deck'
        );
        const shuffled = shuffleIds(deckInsts.map((c) => c.instanceId));
        for (let i = 0; i < Math.min(6, shuffled.length); i += 1) {
          const c = state.cards[shuffled[i]];
          c.zone = 'hand';
          c.faceDown = false;
        }
        state.players[pid].mulliganTaken = true;
        appendLog(state, `${state.players[pid].name} took a Mulligan and drew 6 new cards.`, 'info');
      } else {
        appendLog(state, `${state.players[pid].name} kept their opening hand.`, 'info');
      }

      const idx = state.playerOrder.indexOf(pid);
      if (idx + 1 < state.playerOrder.length) {
        openMulliganChoice(state, state.playerOrder[idx + 1]);
      } else {
        startResourcePhase(state);
      }
      break;
    }

    case 'play_attachment_target': {
      if (cancelled || !firstSel) break;
      const attId = String(choice.effectPayload?.attachmentInstanceId ?? '');
      const att = state.cards[attId];
      const def = att ? state.catalog[att.cardCode] : undefined;
      if (!att || !def) break;
      const cost = getEffectivePlayCost(state, choice.playerId, def.code);
      if (spendResourcesFromMatchingHeroes(state, choice.playerId, def.sphere, cost)) {
        state.cardsPlayedFromHandThisRound += 1;
        attachCardToTarget(state, choice.playerId, att, firstSel);
      }
      break;
    }

    case 'discard_restricted_excess': {
      if (!firstSel) break;
      const att = state.cards[firstSel];
      if (!att) break;
      const attDef = state.catalog[att.cardCode];
      if (attDef?.type === 'Objective') {
        // Official FAQ p.1, p.12: Detached Restricted Objective returns to Staging Area WITHOUT triggering Guarded!
        att.attachedToId = null;
        att.controllerId = 'encounter';
        att.zone = 'staging';
        att.exhausted = false;
        if (!state.stagingAreaIds.includes(att.instanceId)) {
          state.stagingAreaIds.push(att.instanceId);
        }
        appendLog(
          state,
          `Restricted Limit: ${attDef.name} detached and returned to the Staging Area (Guarded does not trigger).`,
          'warning'
        );
      } else {
        discardCardFromPlay(state, att.instanceId, 'restricted_limit');
      }
      break;
    }

    case 'select_travel_location': {
      if (!cancelled && firstSel && firstSel !== 'none') {
        executeTravelToLocation(state, firstSel);
      } else {
        appendLog(state, 'Players chose not to travel this round.', 'quest');
      }
      enterActionWindow(state, 'travel_action');
      break;
    }

    case 'undefended_hero_damage': {
      const dmg = Number(choice.effectPayload?.damage ?? 0);
      const enemyName = String(choice.effectPayload?.enemyName ?? 'Enemy');
      let excessDamage = 0;
      let destroyedChar = false;
      if (firstSel && dmg > 0) {
        const target = state.cards[firstSel];
        const remHp = target
          ? Math.max(0, getEffectiveStats(state, firstSel).hitPoints - target.tokens.damage)
          : 0;
        excessDamage = Math.max(0, dmg - remHp);
        destroyedChar = dealDamage(state, firstSel, dmg, `${enemyName} (Undefended)`);
      }
      finishCurrentEnemyAttack(state, {
        damageDealt: dmg,
        excessDamage,
        damagedCharId: firstSel ?? null,
        destroyedChar,
      });
      break;
    }

    case 'stand_together_damage_target': {
      const dmg = Number(choice.effectPayload?.damage ?? 0);
      const enemyName = String(choice.effectPayload?.enemyName ?? 'Enemy');
      let excessDamage = 0;
      let destroyedChar = false;
      if (firstSel && dmg > 0) {
        const target = state.cards[firstSel];
        const remHp = target
          ? Math.max(0, getEffectiveStats(state, firstSel).hitPoints - target.tokens.damage)
          : 0;
        excessDamage = Math.max(0, dmg - remHp);
        destroyedChar = dealDamage(state, firstSel, dmg, enemyName);
      }
      finishCurrentEnemyAttack(state, {
        damageDealt: dmg,
        excessDamage,
        damagedCharId: firstSel ?? null,
        destroyedChar,
      });
      break;
    }

    case 'caught_in_web_pay': {
      const heroId = String(choice.effectPayload?.heroId ?? '');
      const webCost = Number(choice.effectPayload?.cost ?? 2);
      const hero = state.cards[heroId];
      if (firstSel === 'pay' && hero && hero.tokens.resources >= webCost) {
        hero.tokens.resources -= webCost;
        hero.exhausted = false;
        appendLog(
          state,
          `${state.catalog[hero.cardCode].name} paid ${webCost} resources to ready through Caught in a Web!`,
          'action'
        );
      } else if (hero) {
        appendLog(
          state,
          `${state.catalog[hero.cardCode].name} remains exhausted (Caught in a Web).`,
          'warning'
        );
      }
      break;
    }

    default: {
      resolveCardChoice(state, choice, selectedOptionIds, cancelled);
      break;
    }
  }
}

/* ============================================================================
 * 7-PHASE STATE MACHINE TRANSITIONS
 * ========================================================================== */

function startResourcePhase(state: GameState): void {
  state.phase = 'Resource';
  state.passedPlayers = [];
  state.stepCompletedPlayers = [];
  state.alliesPlayedThisRound = 0;
  state.cardsPlayedFromHandThisRound = 0;
  for (const pid of getActivePlayersInTurnOrder(state)) {
    state.players[pid].optionalEngagementsLeft = 1;
    state.players[pid].multiDefendThisPhase = false;
    state.players[pid].eowynUsedThisRound = false;
    state.players[pid].threatReducedNonBoonThisRound = 0;
  }
  for (const c of Object.values(state.cards)) {
    c.triggeredThisRound = 0;
    c.triggeredThisPhase = 0;
    c.attackedThisRound = false;
  }

  const rules = getScenarioPhaseRules(state);
  appendLog(state, `--- Round ${state.round} — Resource Phase ---`, 'info');
  for (const pid of getActivePlayersInTurnOrder(state)) {
    if (!rules.blockResourceCollection) {
      for (const h of getPlayerHeroesInPlay(state, pid)) {
        addResources(state, h.instanceId, 1);
      }
    }
    drawCards(state, pid, 1);
  }
  appendLog(
    state,
    rules.blockResourceCollection
      ? 'Scenario rule prevents Heroes from collecting resources this round.'
      : 'All Heroes gained +1 resource.',
    rules.blockResourceCollection ? 'warning' : 'info'
  );

  enterActionWindow(state, 'resource_action');
}

function startPlanningPhase(state: GameState): void {
  endOfPhaseCleanup(state);
  state.phase = 'Planning';
  state.step = 'planning_action';
  state.passedPlayers = [];
  const active = getActivePlayersInTurnOrder(state);
  state.activePlayerId = active[0] ?? state.firstPlayerId;
  appendLog(state, `--- Planning Phase (${state.players[state.activePlayerId].name}) ---`, 'info');
}

function startQuestPhase(state: GameState): void {
  endOfPhaseCleanup(state);
  state.phase = 'Quest';
  state.step = 'quest_commit';
  state.stepCompletedPlayers = [];
  state.passedPlayers = [];
  const active = getActivePlayersInTurnOrder(state);
  state.activePlayerId = active[0] ?? state.firstPlayerId;
  const rules = getScenarioPhaseRules(state);
  const modeNote =
    rules.questStatMode === 'attack'
      ? ' [BATTLE — uses Attack]'
      : rules.questStatMode === 'defense'
      ? ' [SIEGE — uses Defense]'
      : '';
  appendLog(state, `--- Quest Phase: Commit Characters${modeNote} ---`, 'quest');
  onBespokeQuestPhaseStart(state);
}

function startQuestStaging(state: GameState): void {
  state.step = 'quest_staging';
  const rules = getScenarioPhaseRules(state);
  if (rules.skipStaging) {
    appendLog(state, 'Staging Step skipped due to scenario quest text.', 'quest');
    state.resolutionQueue.push({
      kind: 'finish_quest_staging',
      payload: {},
    });
    return;
  }
  const activeCount = getActivePlayersInTurnOrder(state).length + rules.extraStagingCards;
  appendLog(state, `Staging Step: Revealing ${activeCount} encounter card${activeCount > 1 ? 's' : ''}.`, 'quest');
  for (let i = 0; i < activeCount; i += 1) {
    state.resolutionQueue.push({
      kind: 'reveal_encounter_card',
      payload: { reason: 'Staging' },
    });
  }
  state.resolutionQueue.push({
    kind: 'finish_quest_staging',
    payload: {},
  });
}

function resolveQuestComparison(state: GameState): void {
  state.step = 'quest_resolution';
  const totalWp = getTotalQuestWillpower(state);
  const totalThreat = getTotalStagingThreat(state);
  const diff = totalWp - totalThreat;
  const mode = getScenarioPhaseRules(state).questStatMode;
  const statLabel = mode === 'attack' ? 'Battle ATK' : mode === 'defense' ? 'Siege DEF' : 'Willpower';

  const qCode = state.questDeck[state.currentQuestIndex];
  const questDef = qCode ? state.catalog[qCode] : undefined;
  const isDefenseQuest = Boolean(
    questDef?.keywords.some((k) => /^Defense$/i.test(k)) || /\bDefense\.\s*/.test(questDef?.text ?? '')
  );
  const isAssaultQuest = Boolean(
    questDef?.keywords.some((k) => /^Assault$/i.test(k)) || /\bAssault\.\s*/.test(questDef?.text ?? '')
  );

  if (isDefenseQuest) {
    if (diff > 0) {
      appendLog(
        state,
        `Defense Quest Held! ${statLabel} ${totalWp} vs Threat ${totalThreat} (no progress placed on Defense quest).`,
        'quest'
      );
    } else if (diff < 0) {
      const enemyGain = Math.abs(diff);
      appendLog(
        state,
        `Defense Quest Breached! ${statLabel} ${totalWp} vs Threat ${totalThreat} (+${enemyGain} Progress placed on Defense quest instead of raising Threat).`,
        'warning'
      );
      addProgress(state, enemyGain, 'Defense Quest');
    } else {
      appendLog(state, `Defense Quest Tied! ${statLabel} ${totalWp} vs Threat ${totalThreat}.`, 'quest');
    }
  } else if (isAssaultQuest) {
    if (diff > 0) {
      if (state.activeLocationId) {
        appendLog(
          state,
          `Assault Quest Succeeded! ${statLabel} ${totalWp} vs Threat ${totalThreat} (+${diff} Progress to Active Location only).`,
          'quest'
        );
        addProgressToLocation(state, state.activeLocationId, diff, 'Assault Quest');
      } else {
        appendLog(
          state,
          `Assault Quest Succeeded! ${statLabel} ${totalWp} vs Threat ${totalThreat} (no Active Location to receive Assault progress).`,
          'quest'
        );
      }
    } else if (diff < 0) {
      appendLog(
        state,
        `Assault Quest Failed! ${statLabel} ${totalWp} vs Threat ${totalThreat} (Threat does not increase on an Assault quest).`,
        'warning'
      );
    } else {
      appendLog(state, `Assault Quest Tied! ${statLabel} ${totalWp} vs Threat ${totalThreat}.`, 'quest');
    }
  } else if (diff > 0) {
    appendLog(
      state,
      `Quest Succeeded! ${statLabel} ${totalWp} vs Threat ${totalThreat} (+${diff} Progress).`,
      'quest'
    );
    addProgress(state, diff, 'Quest Resolution');
  } else if (diff < 0) {
    const threatGain = Math.abs(diff);
    appendLog(
      state,
      `Quest Failed! ${statLabel} ${totalWp} vs Threat ${totalThreat} (+${threatGain} Threat to each player).`,
      'warning'
    );
    for (const pid of getActivePlayersInTurnOrder(state)) {
      modifyThreat(state, pid, threatGain, 'Quest Failure');
    }
  } else {
    appendLog(
      state,
      `Quest Tied! ${statLabel} ${totalWp} vs Threat ${totalThreat} (0 Progress, 0 Threat).`,
      'quest'
    );
  }

  onBespokeQuestResolved(state, diff > 0);
  checkScenarioImmediateVictory(state);

  if (!state.gameOver && !state.pendingChoice && state.resolutionQueue.length === 0) {
    startTravelPhase(state);
  }
}

function clearSafeActiveLocationAtQuestEnd(state: GameState): void {
  if (state.activeLocationId && hasKeyword(state, state.activeLocationId, 'Safe')) {
    const loc = state.cards[state.activeLocationId];
    if (loc) {
      const name = state.catalog[loc.cardCode]?.name ?? 'Safe Location';
      loc.zone = 'victoryDisplay';
      if (!state.victoryDisplayIds.includes(loc.instanceId)) {
        state.victoryDisplayIds.push(loc.instanceId);
      }
      state.activeLocationId = null;
      appendLog(state, `Safe Location "${name}" moved to the Victory Display at the end of the Quest Phase.`, 'quest');
    }
  }
}

function startTravelPhase(state: GameState): void {
  clearSafeActiveLocationAtQuestEnd(state);
  endOfPhaseCleanup(state);
  state.phase = 'Travel';
  state.passedPlayers = [];
  state.activePlayerId = state.firstPlayerId;

  const stagingLocs = state.stagingAreaIds
    .map((id) => state.cards[id])
    .filter((c): c is CardInstance => Boolean(c) && state.catalog[c.cardCode]?.type === 'Location');

  if (!state.activeLocationId && stagingLocs.length > 0) {
    state.step = 'travel_choice';
    const forcedLocId = getForcedTravelLocationId(state);
    const options = stagingLocs.map((loc) => {
      const d = state.catalog[loc.cardCode];
      const affordable = canPayTravelCost(state, loc.instanceId);
      const isForced = forcedLocId === loc.instanceId;
      const blockedByOtherForced = Boolean(forcedLocId && forcedLocId !== loc.instanceId);
      return {
        id: loc.instanceId,
        label: `${isForced ? '[FORCED] ' : ''}Travel to ${d.name} (Threat ${getEffectiveStats(state, loc.instanceId).threat} / QP ${d.questPoints})`,
        description: blockedByOtherForced
          ? 'Players must travel to the forced location instead.'
          : affordable
          ? d.text || 'No travel cost.'
          : `Cannot pay Travel cost: ${d.text}`,
        targetInstanceId: loc.instanceId,
        cardCode: d.code,
        disabled: !affordable || blockedByOtherForced,
      };
    });
    const mustTravel = Boolean(forcedLocId && canPayTravelCost(state, forcedLocId));
    options.push({
      id: 'none',
      label: 'Do Not Travel',
      description: mustTravel
        ? 'Forced travel location requires players to travel.'
        : 'Leave all locations in the staging area.',
      targetInstanceId: '',
      cardCode: '',
      disabled: mustTravel,
    });
    state.pendingChoice = {
      id: nextId(state, 'choice'),
      playerId: state.firstPlayerId,
      type: 'select_travel_location',
      title: 'Travel Phase',
      prompt: mustTravel
        ? 'A location requires the players to travel to it when able:'
        : 'Choose 1 Location from the Staging Area to become the Active Location, or skip Travel:',
      options,
      minSelect: 1,
      maxSelect: 1,
      canCancel: false,
      effectKind: 'select_travel_location',
    };
  } else {
    enterActionWindow(state, 'travel_action');
  }
}

function startEncounterPhase(state: GameState): void {
  endOfPhaseCleanup(state);
  state.phase = 'Encounter';
  state.stepCompletedPlayers = [];
  state.passedPlayers = [];
  const active = getActivePlayersInTurnOrder(state);
  state.activePlayerId = active[0] ?? state.firstPlayerId;

  onBespokeEncounterPhaseStart(state);
  const rules = getScenarioPhaseRules(state);

  const stagingEnemies = state.stagingAreaIds.filter(
    (id) => state.catalog[state.cards[id]?.cardCode]?.type === 'Enemy'
  );
  if (stagingEnemies.length === 0) {
    enterActionWindow(state, 'encounter_action');
  } else if (rules.blockOptionalEngage) {
    appendLog(state, 'Scenario rule skips Optional Engagement this phase.', 'combat');
    runEngagementChecks(state);
  } else {
    state.step = 'encounter_optional';
    appendLog(state, '--- Encounter Phase: Optional Engagement ---', 'combat');
  }
}

function advanceOptionalEngagementPlayer(state: GameState, finishedPid: string): void {
  state.stepCompletedPlayers.push(finishedPid);
  const remaining = getActivePlayersInTurnOrder(state).filter(
    (id) => !state.stepCompletedPlayers.includes(id)
  );
  const hasStagingEnemies = state.stagingAreaIds.some(
    (id) => state.catalog[state.cards[id]?.cardCode]?.type === 'Enemy'
  );
  if (remaining.length > 0 && hasStagingEnemies) {
    state.activePlayerId = remaining[0];
  } else {
    state.stepCompletedPlayers = [];
    runEngagementChecks(state);
  }
}

function runEngagementChecks(state: GameState): void {
  state.step = 'encounter_checks';
  if (
    getScenarioPhaseRules(state).noEngagementChecks ||
    (state.activeLocationId && hasKeyword(state, state.activeLocationId, 'Safe'))
  ) {
    appendLog(
      state,
      state.activeLocationId && hasKeyword(state, state.activeLocationId, 'Safe')
        ? 'Safe Active Location prevents Engagement Checks this round.'
        : 'Scenario rule skips Engagement Checks this round.',
      'combat'
    );
    enterActionWindow(state, 'encounter_action');
    return;
  }

  const order = getActivePlayersInTurnOrder(state);
  let engagedAny = true;

  // Official loop: continue checking in player order until no eligible enemy remains in staging
  while (engagedAny) {
    engagedAny = false;
    for (const pid of order) {
      const player = state.players[pid];
      if (!player || player.eliminated) continue;
      const eligible = state.stagingAreaIds
        .map((id) => state.cards[id])
        .filter((c): c is CardInstance => {
          if (!c) return false;
          const d = state.catalog[c.cardCode];
          if (!d || d.type !== 'Enemy') return false;
          if (/cannot engage or be engaged/i.test(d.text || '')) return false;
          const engCost = getEffectiveStats(state, c.instanceId).engagementCost;
          return engCost <= player.threat;
        })
        .sort(
          (a, b) =>
            getEffectiveStats(state, b.instanceId).engagementCost -
            getEffectiveStats(state, a.instanceId).engagementCost
        );

      if (eligible.length > 0) {
        const enemy = eligible[0];
        state.stagingAreaIds = state.stagingAreaIds.filter((id) => id !== enemy.instanceId);
        enemy.zone = 'engaged';
        enemy.engagedPlayerId = pid;
        appendLog(
          state,
          `Engagement Check: ${state.catalog[enemy.cardCode].name} (Eng ${getEffectiveStats(state, enemy.instanceId).engagementCost}) engages ${player.name} (Threat ${player.threat})!`,
          'combat'
        );
        onEnemyEngaged(state, enemy, pid);
        engagedAny = true;
        if (state.pendingChoice) {
          // Pause checks while target choice resolves, then resume via queue!
          return;
        }
      }
    }
  }

  enterActionWindow(state, 'encounter_action');
}

function startCombatPhase(state: GameState): void {
  endOfPhaseCleanup(state);
  state.phase = 'Combat';
  state.combat = emptyCombat();
  state.passedPlayers = [];
  state.stepCompletedPlayers = [];

  // Resolve Archery X & start-of-combat bespoke hooks before shadow cards
  resolveCombatStartArchery(state);
  if (state.gameOver) return;

  const order = getActivePlayersInTurnOrder(state);
  const allEngaged: CardInstance[] = [];

  for (const pid of order) {
    const enemies = Object.values(state.cards)
      .filter(
        (c) =>
          c.zone === 'engaged' &&
          c.engagedPlayerId === pid &&
          (state.catalog[c.cardCode]?.type === 'Enemy' || Boolean(c.isOrcGuard))
      )
      .sort(
        (a, b) =>
          getEffectiveStats(state, b.instanceId).engagementCost -
          getEffectiveStats(state, a.instanceId).engagementCost
      );
    allEngaged.push(...enemies);
  }

  // Separate Hinder enemies (Hinder: do not attack or receive shadow cards; remove 1 progress instead)
  const attackingEngaged: CardInstance[] = [];
  for (const enemy of allEngaged) {
    if (hasKeyword(state, enemy.instanceId, 'Hinder')) {
      const eName = state.catalog[enemy.cardCode]?.name ?? 'Enemy';
      if (state.questProgress > 0) {
        state.questProgress -= 1;
        appendLog(state, `${eName} (Hinder): Does not attack; removed 1 progress from the current quest.`, 'combat');
      } else if (state.activeLocationId && state.cards[state.activeLocationId]?.tokens.progress > 0) {
        state.cards[state.activeLocationId].tokens.progress -= 1;
        appendLog(state, `${eName} (Hinder): Does not attack; removed 1 progress from the active location.`, 'combat');
      } else {
        appendLog(state, `${eName} (Hinder): Does not attack.`, 'combat');
      }
    } else {
      attackingEngaged.push(enemy);
    }
  }

  // Step 6.1: Deal 1 facedown shadow card to each attacking engaged enemy (Official Rule: NEVER reshuffle encounter deck during Combat!)
  if (attackingEngaged.length > 0) {
    appendLog(
      state,
      `--- Combat Phase: Dealing Shadow Cards to ${attackingEngaged.length} Engaged Enemy/Enemies ---`,
      'combat'
    );
    for (const enemy of attackingEngaged) {
      const shadow = drawEncounterTop(state, false);
      if (shadow) {
        shadow.zone = 'shadow';
        shadow.faceDown = true;
        shadow.shadowOwnerEnemyId = enemy.instanceId;
        enemy.shadowCards.push(shadow.instanceId);
      }
      state.combat.enemiesRemainingToAttack.push(enemy.instanceId);
    }
    advanceToNextEnemyAttack(state);
  } else {
    appendLog(state, '--- Combat Phase (No Attacking Engaged Enemies) ---', 'combat');
    enterActionWindow(state, 'combat_player_action_before_attacks');
  }
}

function advanceToNextEnemyAttack(state: GameState): void {
  pruneModifiers(state, 'end_of_attack');
  state.combat.currentEnemyId = null;
  state.combat.currentDefenderIds = [];
  state.combat.undefended = false;
  state.combat.currentShadowIndex = 0;
  state.combat.revealedShadowId = null;
  state.combat.shadowCanceled = false;
  state.combat.hadResolvedShadow = false;

  // Filter out defeated or cannotAttack enemies
  state.combat.enemiesRemainingToAttack = state.combat.enemiesRemainingToAttack.filter((eid) => {
    const e = state.cards[eid];
    return e && e.zone === 'engaged' && !getEffectiveStats(state, eid).cannotAttack;
  });

  if (state.combat.enemiesRemainingToAttack.length === 0) {
    enterActionWindow(state, 'combat_player_action_before_attacks');
    return;
  }

  // Find first player in turn order with remaining engaged attackers
  const order = getActivePlayersInTurnOrder(state);
  const nextPid = order.find((pid) =>
    state.combat.enemiesRemainingToAttack.some((eid) => state.cards[eid]?.engagedPlayerId === pid)
  );
  if (!nextPid) {
    enterActionWindow(state, 'combat_player_action_before_attacks');
    return;
  }

  state.activePlayerId = nextPid;
  const playerEnemies = state.combat.enemiesRemainingToAttack.filter(
    (eid) => state.cards[eid]?.engagedPlayerId === nextPid
  );

  if (playerEnemies.length === 1) {
    // Auto-select single remaining enemy for smooth pace
    beginEnemyAttack(state, playerEnemies[0]);
  } else {
    state.step = 'combat_enemy_select';
  }
}

function beginEnemyAttack(state: GameState, enemyId: string): void {
  const enemy = state.cards[enemyId];
  if (!enemy || enemy.zone !== 'engaged') {
    advanceToNextEnemyAttack(state);
    return;
  }
  const def = state.catalog[enemy.cardCode];
  state.combat.currentEnemyId = enemyId;
  state.combat.currentDefendingPlayerId = enemy.engagedPlayerId;
  state.combat.currentDefenderIds = [];
  state.combat.undefended = false;
  state.combat.currentShadowIndex = 0;
  state.combat.hadResolvedShadow = false;
  state.activePlayerId = enemy.engagedPlayerId ?? state.firstPlayerId;
  state.step = 'combat_enemy_defend';

  // Dol Guldur Beastmaster (01091) or generic "deal it X additional shadow card"
  const extraShadowMatch = (def?.text ?? '').match(
    /(?:when|after)[^.]*attacks,?\s*deal it (\d+) additional shadow card/i
  );
  const extraCount = def?.code === '01091' ? 1 : extraShadowMatch ? parseInt(extraShadowMatch[1], 10) : 0;
  for (let s = 0; s < extraCount; s += 1) {
    const extraShadow = drawEncounterTop(state, false);
    if (extraShadow) {
      extraShadow.zone = 'shadow';
      extraShadow.faceDown = true;
      extraShadow.shadowOwnerEnemyId = enemy.instanceId;
      enemy.shadowCards.push(extraShadow.instanceId);
    }
  }
  if (extraCount > 0) {
    appendLog(state, `${def.name} Forced: Dealt ${extraCount} additional shadow card!`, 'shadow');
  }

  const enemyLabel = enemy.isOrcGuard ? 'Orc Guard' : def.name;
  appendLog(
    state,
    `${enemyLabel} (ATK ${getEffectiveStats(state, enemyId).attack}) attacks ${state.players[state.activePlayerId].name}! Declare defender or take undefended.`,
    'combat'
  );
}

function finalizeDefenderDeclaration(state: GameState): void {
  const enemyId = state.combat.currentEnemyId;
  if (!enemyId) return;
  const enemy = state.cards[enemyId];

  for (const defId of state.combat.currentDefenderIds) {
    exhaustCharacter(state, defId);
    const defender = state.cards[defId];
    appendLog(
      state,
      `${state.catalog[defender.cardCode].name} (DEF ${getEffectiveStats(state, defId).defense}) defends against ${state.catalog[enemy.cardCode].name}.`,
      'combat'
    );
    // Gondorian Spearman (01029) Response: deal 1 damage to attacking enemy
    if (defender.cardCode === '01029' && enemy.zone === 'engaged') {
      appendLog(state, 'Gondorian Spearman Response: Deals 1 damage to the attacking enemy!', 'combat');
      dealDamage(state, enemyId, 1, 'Gondorian Spearman');
    }
  }

  // If attacking enemy died to Gondorian Spearman, skip shadow & damage!
  if (enemy.zone !== 'engaged') {
    finishCurrentEnemyAttack(state);
    return;
  }

  // Check Swift Strike (01037) response before shadow reveal
  state.resolutionQueue.push({
    kind: 'trigger_response_check',
    payload: { trigger: 'swift_strike_check', enemyId },
  });
  state.resolutionQueue.push({
    kind: 'resolve_shadow_effect',
    payload: { enemyId, shadowIdx: 0 },
  });
}

function revealNextShadowCard(state: GameState): void {
  const enemyId = state.combat.currentEnemyId;
  if (!enemyId) {
    advanceToNextEnemyAttack(state);
    return;
  }
  const enemy = state.cards[enemyId];
  if (!enemy || enemy.zone !== 'engaged') {
    finishCurrentEnemyAttack(state);
    return;
  }

  const idx = state.combat.currentShadowIndex;
  if (idx >= enemy.shadowCards.length) {
    resolveEnemyAttackDamage(state);
    return;
  }

  state.step = 'combat_enemy_shadow';
  const shadowId = enemy.shadowCards[idx];
  const sc = state.cards[shadowId];
  state.combat.currentShadowIndex = idx + 1;
  state.combat.revealedShadowId = shadowId;
  state.combat.shadowCanceled = false;

  if (sc) {
    sc.faceDown = false;
    const scDef = state.catalog[sc.cardCode];
    appendLog(
      state,
      `Shadow Card revealed for ${state.catalog[enemy.cardCode].name}: ${scDef.name}${scDef.shadowText ? '' : ' (No Shadow effect)'}.`,
      'shadow'
    );

    if (scDef.shadowText) {
      // Queue continuation to next shadow card after this one resolves
      state.resolutionQueue.push({
        kind: 'resolve_shadow_effect',
        payload: { enemyId, shadowIdx: idx + 1 },
      });
      if (checkShadowCancel(state, sc, enemyId)) {
        return;
      }
      resolveShadowEffect(state, sc, enemyId);
      return;
    }
  }

  // No shadow effect -> continue to next shadow card immediately
  revealNextShadowCard(state);
}

function resolveEnemyAttackDamage(state: GameState): void {
  const enemyId = state.combat.currentEnemyId;
  if (!enemyId) {
    advanceToNextEnemyAttack(state);
    return;
  }
  const enemy = state.cards[enemyId];
  if (!enemy || enemy.zone !== 'engaged') {
    finishCurrentEnemyAttack(state);
    return;
  }
  state.step = 'combat_enemy_damage';
  const enemyStats = getEffectiveStats(state, enemyId);
  const enemyName = enemy.isOrcGuard ? 'Orc Guard' : state.catalog[enemy.cardCode].name;

  const isPhantom = hasKeyword(state, enemyId, 'Phantom');
  const defPid = state.combat.currentDefendingPlayerId ?? state.firstPlayerId;

  if (state.combat.undefended) {
    const dmg = enemyStats.attack;
    if (isPhantom && dmg > 0) {
      appendLog(state, `${enemyName} (Phantom): Combat damage (${dmg}) converted into Threat increase!`, 'warning');
      modifyThreat(state, defPid, dmg, `${enemyName} (Phantom)`);
      finishCurrentEnemyAttack(state, {
        damageDealt: 0,
        excessDamage: 0,
        damagedCharId: null,
        destroyedChar: false,
      });
      return;
    }
    const heroes = getPlayerHeroesInPlay(state, defPid);
    if (dmg > 0 && heroes.length === 1) {
      const remHp = Math.max(
        0,
        getEffectiveStats(state, heroes[0].instanceId).hitPoints - heroes[0].tokens.damage
      );
      const excessDamage = Math.max(0, dmg - remHp);
      const destroyedChar = dealDamage(state, heroes[0].instanceId, dmg, `${enemyName} (Undefended)`);
      finishCurrentEnemyAttack(state, {
        damageDealt: dmg,
        excessDamage,
        damagedCharId: heroes[0].instanceId,
        destroyedChar,
      });
    } else if (dmg > 0 && heroes.length > 1) {
      openTargetChoice(
        state,
        defPid,
        enemy.cardCode,
        `Undefended Attack — Assign ${dmg} Damage`,
        `${enemyName} dealt ${dmg} undefended damage! Choose 1 Hero you control to suffer all ${dmg} damage (Defense ignored).`,
        heroes,
        'undefended_hero_damage',
        false,
        { damage: dmg, enemyName }
      );
      return;
    } else {
      finishCurrentEnemyAttack(state, {
        damageDealt: 0,
        excessDamage: 0,
        damagedCharId: null,
        destroyedChar: false,
      });
    }
  } else {
    // Defended: sum defense of surviving defenders
    const livingDefenders = state.combat.currentDefenderIds.filter(
      (id) => state.cards[id]?.zone === 'play'
    );
    if (livingDefenders.length === 0) {
      // Defender died during shadow effect -> attack is now undefended!
      state.combat.undefended = true;
      resolveEnemyAttackDamage(state);
      return;
    }
    const totalDef = livingDefenders.reduce(
      (sum, id) => sum + getEffectiveStats(state, id).defense,
      0
    );
    const dmg = Math.max(0, enemyStats.attack - totalDef);
    if (isPhantom && dmg > 0) {
      appendLog(state, `${enemyName} (Phantom): Combat damage (${dmg}) converted into Threat increase!`, 'warning');
      modifyThreat(state, defPid, dmg, `${enemyName} (Phantom)`);
      finishCurrentEnemyAttack(state, {
        damageDealt: 0,
        excessDamage: 0,
        damagedCharId: null,
        destroyedChar: false,
      });
      return;
    }
    if (dmg > 0 && livingDefenders.length > 1) {
      // Official FAQ p.6 (Stand Together): All remaining damage must be assigned to a single chosen defender!
      openTargetChoice(
        state,
        defPid,
        enemy.cardCode,
        `Stand Together — Assign ${dmg} Damage`,
        `${enemyName} dealt ${dmg} damage after combined Defense (${totalDef}). Choose 1 defending character to take all ${dmg} damage:`,
        livingDefenders.map((id) => state.cards[id]),
        'stand_together_damage_target',
        false,
        { damage: dmg, enemyName }
      );
      return;
    }
    let excessDamage = 0;
    let destroyedChar = false;
    if (dmg > 0) {
      const defCard = state.cards[livingDefenders[0]];
      const remHp = defCard
        ? Math.max(0, getEffectiveStats(state, defCard.instanceId).hitPoints - defCard.tokens.damage)
        : 0;
      excessDamage = Math.max(0, dmg - remHp);
      destroyedChar = dealDamage(state, livingDefenders[0], dmg, enemyName);
    } else {
      appendLog(
        state,
        `${state.catalog[state.cards[livingDefenders[0]].cardCode].name} blocked all damage from ${enemyName} (ATK ${enemyStats.attack} vs DEF ${totalDef})!`,
        'combat'
      );
    }
    finishCurrentEnemyAttack(state, {
      damageDealt: dmg,
      excessDamage,
      damagedCharId: dmg > 0 ? livingDefenders[0] : null,
      destroyedChar,
    });
  }
}

function finishCurrentEnemyAttack(
  state: GameState,
  outcome?: {
    damageDealt: number;
    excessDamage: number;
    damagedCharId: string | null;
    destroyedChar: boolean;
  }
): void {
  const enemyId = state.combat.currentEnemyId;
  if (enemyId) {
    const enemy = state.cards[enemyId];
    // Chieftain Ufthak (01090): Forced — after he attacks, place 1 resource token on him
    if (enemy && enemy.zone === 'engaged' && enemy.cardCode === '01090') {
      addResources(state, enemyId, 1, 'Chieftain Ufthak Forced');
    }

    if (enemy && !enemy.isOrcGuard) {
      const shadowHadEffect = enemy.shadowCards.some((sid) => {
        const sc = state.cards[sid];
        const scDef = sc ? state.catalog[sc.cardCode] : undefined;
        return Boolean(sc && !sc.faceDown && scDef?.shadowText);
      });
      onUniversalEnemyAfterAttack(
        state,
        enemy,
        state.combat.currentDefendingPlayerId ?? state.firstPlayerId,
        shadowHadEffect,
        outcome?.damageDealt ?? 0,
        outcome?.excessDamage ?? 0,
        outcome?.damagedCharId ?? null,
        outcome?.destroyedChar ?? false,
        Boolean(state.combat.hadResolvedShadow)
      );

      const returnFlagKey = `returnAfterAttack:${enemyId}`;
      if (state.scenarioFlags[returnFlagKey] && enemy.zone === 'engaged') {
        delete state.scenarioFlags[returnFlagKey];
        enemy.zone = 'staging';
        enemy.engagedPlayerId = null;
        if (!state.stagingAreaIds.includes(enemyId)) {
          state.stagingAreaIds.push(enemyId);
        }
        appendLog(
          state,
          `${state.catalog[enemy.cardCode]?.name} returns to the staging area after attacking.`,
          'combat'
        );
      }
    }

    state.combat.enemiesRemainingToAttack = state.combat.enemiesRemainingToAttack.filter(
      (id) => id !== enemyId
    );
  }
  if (!state.gameOver) {
    advanceToNextEnemyAttack(state);
  }
}

function startPlayerAttacks(state: GameState): void {
  const order = getActivePlayersInTurnOrder(state);
  state.stepCompletedPlayers = [];
  state.activePlayerId = order[0] ?? state.firstPlayerId;
  state.step = 'combat_player_attack_select_enemy';
  checkAutoSkipPlayerAttack(state);
}

function checkAutoSkipPlayerAttack(state: GameState): void {
  if (state.step !== 'combat_player_attack_select_enemy') return;
  const pid = state.activePlayerId;
  const attackTargets = getLegalActions(state, pid).filter(
    (a) => a.action.type === 'SELECT_ATTACK_TARGET'
  );
  if (attackTargets.length === 0 && !state.fullControl) {
    advancePlayerAttackTurn(state, pid);
  }
}

function resolvePlayerAttack(state: GameState): void {
  const targetId = state.combat.selectedTargetEnemyId;
  const attackers = state.combat.selectedAttackerIds;
  const pid = state.activePlayerId;
  if (!targetId || attackers.length === 0) return;

  const enemy = state.cards[targetId];
  if (!enemy) return;

  let totalAtk = 0;
  for (const aid of attackers) {
    exhaustCharacter(state, aid);
    totalAtk += getEffectiveStats(state, aid, { attackingEnemyId: targetId }).attack;
  }

  const enemyDef = getEffectiveStats(state, targetId).defense;
  const dmg = Math.max(0, totalAtk - enemyDef);
  const enemyName = state.catalog[enemy.cardCode].name;

  appendLog(
    state,
    `${state.players[pid].name} attacks ${enemyName}: Total ATK ${totalAtk} vs DEF ${enemyDef} -> ${dmg} damage!`,
    'combat'
  );

  if (!state.combat.enemiesAttackedByPlayer[pid]) {
    state.combat.enemiesAttackedByPlayer[pid] = [];
  }
  state.combat.enemiesAttackedByPlayer[pid].push(targetId);

  if (dmg > 0) {
    dealDamage(state, targetId, dmg, `${state.players[pid].name}'s Attack`, attackers);
  }

  state.combat.selectedTargetEnemyId = null;
  state.combat.selectedAttackerIds = [];
  state.combat.dunhereStagingTarget = false;

  if (!state.gameOver) {
    state.step = 'combat_player_attack_select_enemy';
    checkAutoSkipPlayerAttack(state);
  }
}

function advancePlayerAttackTurn(state: GameState, finishedPid: string): void {
  state.stepCompletedPlayers.push(finishedPid);
  const remaining = getActivePlayersInTurnOrder(state).filter(
    (id) => !state.stepCompletedPlayers.includes(id)
  );
  if (remaining.length > 0) {
    state.activePlayerId = remaining[0];
    state.step = 'combat_player_attack_select_enemy';
    checkAutoSkipPlayerAttack(state);
  } else {
    // Discard all shadow cards at end of Combat
    for (const c of Object.values(state.cards)) {
      if (c.shadowCards.length > 0) {
        for (const sid of c.shadowCards) {
          const sc = state.cards[sid];
          if (sc) {
            sc.zone = 'encounterDiscard';
            sc.faceDown = false;
            sc.shadowOwnerEnemyId = null;
            if (!state.encounterDiscardIds.includes(sid)) {
              state.encounterDiscardIds.push(sid);
            }
          }
        }
        c.shadowCards = [];
      }
    }
    resolveEndOfCombatScenarioEffects(state);
    if (!state.gameOver) {
      enterActionWindow(state, 'combat_end_action');
    }
  }
}

function startRefreshPhase(state: GameState): void {
  endOfPhaseCleanup(state);
  state.phase = 'Refresh';
  appendLog(state, '--- Refresh Phase ---', 'info');

  // Ready cards (checking Caught in a Web stacking, Prisoner, Shadow of Fear, Wrapped!)
  for (const c of Object.values(state.cards)) {
    if (c.zone !== 'play') continue;
    c.committedToQuest = false;
    if (c.isPrisoner) continue;
    if (c.exhausted) {
      const atts = getAttachmentsOn(state, c.instanceId);
      const lockedByCondition = atts.some((a) =>
        /cannot exhaust or ready|does not ready during the refresh phase/i.test(
          state.catalog[a.cardCode]?.text ?? ''
        )
      );
      const webCount = atts.filter((a) => a.cardCode === '01080').length;
      if (webCount > 0) {
        const webCost = webCount * 2;
        if (c.tokens.resources >= webCost) {
          state.resolutionQueue.push({
            kind: 'caught_in_web_refresh',
            payload: { heroId: c.instanceId, playerId: c.controllerId, cost: webCost },
          });
        } else {
          appendLog(
            state,
            `${state.catalog[c.cardCode].name} does not ready (Caught in a Web x${webCount} — needs ${webCost} resources).`,
            'warning'
          );
        }
      } else if (lockedByCondition) {
        appendLog(
          state,
          `${state.catalog[c.cardCode].name} does not ready due to an attached condition.`,
          'warning'
        );
      } else {
        c.exhausted = false;
      }
    }
  }

  // +1 Threat per active player
  for (const pid of getActivePlayersInTurnOrder(state)) {
    modifyThreat(state, pid, 1, 'Refresh Phase');
  }

  // Pass First Player token in multiplayer
  const active = getActivePlayersInTurnOrder(state);
  if (active.length > 1) {
    const nextFirst = active[1];
    state.firstPlayerId = nextFirst;
    appendLog(state, `First Player token passed to ${state.players[nextFirst].name}.`, 'info');
  }

  // Refresh-phase-specific scenario triggers (Gladden Fields, Regenerate X, Wilyador controller transfer)
  resolveRefreshPhaseEffects(state);
  checkElimination(state);

  if (!state.gameOver) {
    enterActionWindow(state, 'refresh_action');
  }
}

/**
 * Official Timing (Rulebook & FAQ): "At the end of the round" triggers occur AFTER the Refresh Phase Action Window closes!
 */
function resolveEndOfRound(state: GameState): void {
  // Gandalf (01073): At the end of the round, discard Gandalf from play
  const gandalfs = Object.values(state.cards).filter(
    (c) => c.cardCode === '01073' && c.zone === 'play'
  );
  for (const g of gandalfs) {
    appendLog(state, 'Gandalf departs at the end of the round.', 'info');
    discardCardFromPlay(state, g.instanceId, 'end_of_round');
  }

  resolveEndOfRoundScenarioEffects(state);
  pruneModifiers(state, 'end_of_round');
  checkElimination(state);

  if (!state.gameOver) {
    state.resolutionQueue.push({ kind: 'start_next_round', payload: {} });
  }
}

function endOfPhaseCleanup(state: GameState): void {
  for (const c of Object.values(state.cards)) {
    c.triggeredThisPhase = 0;
    if (c.zone === 'play' && c.sneakAttackReturnToHand) {
      const prevController = c.controllerId;
      c.sneakAttackReturnToHand = false;
      discardAttachmentsOn(state, c.instanceId);
      c.zone = 'hand';
      c.controllerId = c.ownerId;
      c.exhausted = false;
      c.committedToQuest = false;
      c.tokens.damage = 0;
      c.tokens.resources = 0;
      appendLog(state, `Sneak Attack returns ${state.catalog[c.cardCode].name} to hand.`, 'action');
      state.resolutionQueue.push({
        kind: 'trigger_response_check',
        payload: { trigger: 'ally_left_play', playerId: prevController },
      });
    }
    if (c.zone === 'play' && c.beornShuffleAtPhaseEnd) {
      const prevController = c.controllerId;
      c.beornShuffleAtPhaseEnd = false;
      discardAttachmentsOn(state, c.instanceId);
      c.zone = 'deck';
      c.controllerId = c.ownerId;
      c.faceDown = true;
      c.exhausted = false;
      c.committedToQuest = false;
      c.tokens.damage = 0;
      c.tokens.resources = 0;
      appendLog(state, 'Beorn shuffles back into the deck at the end of the phase.', 'action');
      state.resolutionQueue.push({
        kind: 'trigger_response_check',
        payload: { trigger: 'ally_left_play', playerId: prevController },
      });
    }
  }
  pruneModifiers(state, 'end_of_phase');
}

function enterActionWindow(state: GameState, step: GameState['step']): void {
  state.step = step;
  state.passedPlayers = [];
  const active = getActivePlayersInTurnOrder(state);
  state.activePlayerId = active[0] ?? state.firstPlayerId;
}

function handlePassActionWindow(state: GameState, playerId: string): void {
  if (!state.passedPlayers.includes(playerId)) {
    state.passedPlayers.push(playerId);
  }
  const active = getActivePlayersInTurnOrder(state);
  const nextPlayer = active.find((pid) => !state.passedPlayers.includes(pid));
  if (nextPlayer) {
    state.activePlayerId = nextPlayer;
    if (state.step === 'planning_action') {
      appendLog(state, `--- Planning Phase (${state.players[nextPlayer].name}) ---`, 'info');
    }
  } else {
    advanceFromCurrentStep(state);
  }
}

function advanceFromCurrentStep(state: GameState): void {
  switch (state.step) {
    case 'resource_action':
      startPlanningPhase(state);
      break;
    case 'planning_action':
      startQuestPhase(state);
      break;
    case 'quest_action_after_commit':
      startQuestStaging(state);
      break;
    case 'quest_action_after_staging':
      resolveQuestComparison(state);
      break;
    case 'quest_resolution':
      startTravelPhase(state);
      break;
    case 'travel_action':
      startEncounterPhase(state);
      break;
    case 'encounter_action':
      startCombatPhase(state);
      break;
    case 'combat_player_action_before_attacks':
      startPlayerAttacks(state);
      break;
    case 'combat_end_action':
      startRefreshPhase(state);
      break;
    case 'refresh_action':
      resolveEndOfRound(state);
      break;
    default:
      break;
  }
}

/* ============================================================================
 * RESOLUTION QUEUE & INTELLIGENT AUTO-PASS
 * ========================================================================== */

function drainResolutionAndAutoPass(state: GameState): void {
  let guard = 0;
  while (guard < 80) {
    guard += 1;
    if (state.gameOver || state.pendingChoice || state.revealedTopCardModal) return;

    // 1. Drain resolutionQueue first
    if (state.resolutionQueue.length > 0) {
      const task = state.resolutionQueue.shift()!;
      executeResolutionTask(state, task);
      continue;
    }

    // Resume encounter checks if paused by Hummerhorns
    if (state.step === 'encounter_checks') {
      runEngagementChecks(state);
      continue;
    }

    // Resume quest resolution -> Travel if paused by Mountains of Mirkwood or Stage 3A
    if (state.step === 'quest_resolution') {
      startTravelPhase(state);
      continue;
    }

    // 2. Intelligent Auto-Pass on empty non-Planning Action Windows when Full Control is OFF
    if (
      !state.fullControl &&
      isActionWindowStep(state.step) &&
      state.step !== 'planning_action'
    ) {
      const anyPlayerHasMove = getActivePlayersInTurnOrder(state).some(
        (pid) => getPlayerActionWindowMoves(state, pid).length > 0
      );
      if (!anyPlayerHasMove) {
        advanceFromCurrentStep(state);
        continue;
      }
      // If active player has no move, auto-pass to the player who does
      if (getPlayerActionWindowMoves(state, state.activePlayerId).length === 0) {
        handlePassActionWindow(state, state.activePlayerId);
        continue;
      }
    }

    break;
  }
}

function executeResolutionTask(
  state: GameState,
  task: GameState['resolutionQueue'][number]
): void {
  switch (task.kind) {
    case 'reveal_encounter_card': {
      const enc = drawEncounterTop(state);
      if (!enc) {
        appendLog(state, 'Encounter Deck is empty!', 'info');
        return;
      }
      enc.faceDown = false;
      const def = state.catalog[enc.cardCode];
      appendLog(
        state,
        `Encounter Revealed: ${def.name} (${def.type}${def.threat ? ` · Threat ${def.threat}` : ''}).`,
        'warning'
      );

      // Thalin (01006): While committed to quest, deal 1 damage to each revealed enemy BEFORE When Revealed/Doomed/Surge!
      if (def.type === 'Enemy') {
        const thalin = Object.values(state.cards).find(
          (c) => c.cardCode === '01006' && c.zone === 'play' && c.committedToQuest
        );
        if (thalin) {
          appendLog(state, `Thalin deals 1 damage to revealed ${def.name}!`, 'combat');
          const killed = dealDamage(state, enc.instanceId, 1, 'Thalin');
          if (killed) return; // Official FAQ: if Thalin kills it, skip When Revealed/Surge/Doomed!
        }
      }

      // Place in appropriate zone
      if (def.type === 'Enemy' || def.type === 'Location' || def.type === 'Objective') {
        enc.zone = 'staging';
        state.stagingAreaIds.push(enc.instanceId);
      } else {
        enc.zone = 'encounterDiscard';
        state.encounterDiscardIds.push(enc.instanceId);
      }

      // Resolve universal arrival keywords: Time X, Guarded, Ambush, Objective-Ally auto-control
      resolveUniversalEncounterArrival(state, enc);

      // Resolve Doomed X
      const doomed = getKeywordNumber(state, enc.instanceId, 'Doomed');
      if (doomed > 0) {
        appendLog(state, `Doomed ${doomed}! Each player raises Threat by ${doomed}.`, 'warning');
        for (const pid of getActivePlayersInTurnOrder(state)) {
          modifyThreat(state, pid, doomed, `Doomed ${doomed}`);
        }
      }

      // Resolve Prowl X (Vengeance of Mordor / expansion keyword: discard X resources from heroes' pools)
      const prowl = getKeywordNumber(state, enc.instanceId, 'Prowl');
      if (prowl > 0) {
        let remProwl = prowl;
        for (const pid of getActivePlayersInTurnOrder(state)) {
          for (const h of getPlayerHeroesInPlay(state, pid)) {
            if (remProwl <= 0) break;
            const take = Math.min(h.tokens.resources, remProwl);
            if (take > 0) {
              h.tokens.resources -= take;
              remProwl -= take;
            }
          }
        }
        appendLog(
          state,
          `${def.name} (Prowl ${prowl}): Discarded ${prowl - remProwl} resource(s) from Heroes' pools.`,
          'warning'
        );
      }

      // Queue Surge if keyword present
      if (hasKeyword(state, enc.instanceId, 'Surge')) {
        appendLog(state, `${def.name} has Surge! Revealing an additional encounter card.`, 'warning');
        state.resolutionQueue.unshift({
          kind: 'reveal_encounter_card',
          payload: { reason: `Surge (${def.name})` },
        });
      }

      // Safe Active Location ignores Treachery When Revealed effects
      if (
        def.type === 'Treachery' &&
        state.activeLocationId &&
        hasKeyword(state, state.activeLocationId, 'Safe')
      ) {
        appendLog(
          state,
          `Safe Active Location protects the party: "${def.name}" When Revealed effect is ignored.`,
          'info'
        );
        break;
      }

      // Peril: only the staging/first player can cancel or respond to this encounter card
      const perilPid = hasKeyword(state, enc.instanceId, 'Peril') ? state.firstPlayerId : undefined;
      if (perilPid) {
        appendLog(state, `${def.name} has Peril — other players cannot assist or cancel!`, 'warning');
      }

      // Check When Revealed cancel (A Test of Will / Eleanor), else resolve immediately
      if (checkWhenRevealedCancel(state, enc, perilPid)) {
        return;
      }
      resolveWhenRevealedEffect(state, enc);
      break;
    }

    case 'resolve_when_revealed': {
      const enc = state.cards[String(task.payload.instanceId)];
      if (!enc) return;
      if (checkWhenRevealedCancel(state, enc)) return;
      resolveWhenRevealedEffect(state, enc);
      break;
    }

    case 'finish_quest_staging': {
      enterActionWindow(state, 'quest_action_after_staging');
      break;
    }

    case 'resolve_shadow_effect': {
      revealNextShadowCard(state);
      break;
    }

    case 'advance_quest_stage': {
      if (task.payload.stageCode === '01121a') {
        for (const pid of getActivePlayersInTurnOrder(state)) {
          state.resolutionQueue.push({
            kind: 'trigger_response_check',
            payload: { trigger: 'stage_3a_spider_search', playerId: pid },
          });
        }
      }
      break;
    }

    case 'trigger_response_check': {
      processQueuedResponseCheck(state, task.payload);
      break;
    }

    case 'caught_in_web_refresh': {
      const heroId = String(task.payload.heroId);
      const pid = String(task.payload.playerId);
      const webCost = Number(task.payload.cost ?? 2);
      const hero = state.cards[heroId];
      if (!hero || !hero.exhausted || hero.tokens.resources < webCost) return;
      state.pendingChoice = {
        id: nextId(state, 'choice'),
        playerId: pid,
        type: 'confirm_response',
        title: 'Caught in a Web — Refresh Phase',
        prompt: `Pay ${webCost} resources from ${state.catalog[hero.cardCode].name}'s pool to ready them?`,
        options: [
          { id: 'pay', label: `Pay ${webCost} Resources — Ready ${state.catalog[hero.cardCode].name}` },
          { id: 'skip', label: 'Keep Exhausted' },
        ],
        minSelect: 1,
        maxSelect: 1,
        canCancel: false,
        sourceCardCode: '01080',
        effectKind: 'caught_in_web_pay',
        effectPayload: { heroId, cost: webCost },
      };
      break;
    }

    case 'start_next_round': {
      state.round += 1;
      startResourcePhase(state);
      break;
    }

    default:
      break;
  }
}

export const PHASE_LIST: Phase[] = [
  'Resource',
  'Planning',
  'Quest',
  'Travel',
  'Encounter',
  'Combat',
  'Refresh',
];
