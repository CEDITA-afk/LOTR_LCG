import {
  ActiveModifier,
  CardDefinition,
  CardInstance,
  GameState,
  LogEntry,
  Sphere,
  VictoryScoreBreakdown,
} from './types';
import {
  getAttachmentsOn,
  getEffectiveStats,
  getKeywordNumber,
  getMatchingResourceHeroes,
  getPlayerHeroesInPlay,
  getThreatEliminationLevel,
  hasKeyword,
  isEnchantedStreamActive,
  isImmuneToPlayerCardEffects,
  isQuestDire,
  pruneModifiers,
} from './stats';
import { getScenarioPhaseRules, normalizeCardName } from './scenarioRules';

export interface ScenarioLifecycleHooks {
  onCardLeftPlay?: (
    state: GameState,
    inst: CardInstance,
    def: CardDefinition,
    reason: string
  ) => void;
  canAdvanceQuest?: (
    state: GameState,
    questDef: CardDefinition
  ) => { allowed: boolean; reason?: string };
  onQuestStageEntered?: (state: GameState, nextQuestDef: CardDefinition) => void;
  onQuestProgressPlaced?: (state: GameState) => void;
}

let scenarioHooks: ScenarioLifecycleHooks = {};

export function registerScenarioLifecycleHooks(hooks: ScenarioLifecycleHooks): void {
  scenarioHooks = hooks;
}

export function cloneState(state: GameState): GameState {
  return structuredClone(state);
}

export function nextId(state: GameState, prefix = 'id'): string {
  state.nextIdCounter += 1;
  return `${prefix}-${state.nextIdCounter}`;
}

export function appendLog(
  state: GameState,
  message: string,
  tone: LogEntry['tone'] = 'info'
): void {
  state.log.push({
    id: nextId(state, 'log'),
    round: state.round,
    phase: state.phase,
    message,
    tone,
  });
  if (state.log.length > 240) {
    state.log = state.log.slice(-240);
  }
}

export function shuffleIds(ids: string[]): string[] {
  const arr = [...ids];
  for (let i = arr.length - 1; i > 0; i -= 1) {
    const j = Math.floor(Math.random() * (i + 1));
    [arr[i], arr[j]] = [arr[j], arr[i]];
  }
  return arr;
}

export function getPlayerDeckIds(state: GameState, playerId: string): string[] {
  return Object.values(state.cards)
    .filter((c) => c.ownerId === playerId && c.zone === 'deck')
    .map((c) => c.instanceId);
}

export function getPlayerHand(state: GameState, playerId: string): CardInstance[] {
  return Object.values(state.cards).filter(
    (c) => c.ownerId === playerId && c.zone === 'hand'
  );
}

export function getPlayerDiscard(state: GameState, playerId: string): CardInstance[] {
  return Object.values(state.cards).filter(
    (c) => c.ownerId === playerId && c.zone === 'discard'
  );
}

export function applyModifier(
  state: GameState,
  mod: Omit<ActiveModifier, 'id'>
): void {
  state.modifiers.push({
    ...mod,
    id: nextId(state, 'mod'),
  });
}

export function addResources(
  state: GameState,
  instanceId: string,
  amount: number,
  reason?: string
): void {
  const inst = state.cards[instanceId];
  if (!inst || amount === 0) return;
  inst.tokens.resources = Math.max(0, inst.tokens.resources + amount);
  const def = state.catalog[inst.cardCode];
  if (reason) {
    appendLog(
      state,
      `${def?.name ?? 'Card'} ${amount > 0 ? `+${amount}` : amount} resource${Math.abs(amount) > 1 ? 's' : ''} (${reason}).`,
      'action'
    );
  }
}

export function spendResourcesFromMatchingHeroes(
  state: GameState,
  playerId: string,
  sphere: Sphere,
  amount: number,
  requireDistinctHeroes = false
): boolean {
  if (amount <= 0) return true;
  const matching = getMatchingResourceHeroes(state, playerId, sphere).sort(
    (a, b) => b.tokens.resources - a.tokens.resources
  );
  if (sphere !== 'Neutral' && matching.length === 0) return false;

  if (requireDistinctHeroes) {
    const withRes = matching.filter((h) => h.tokens.resources >= 1);
    if (withRes.length < amount) return false;
    for (let i = 0; i < amount; i += 1) {
      withRes[i].tokens.resources -= 1;
    }
    return true;
  }

  const total = matching.reduce((sum, h) => sum + h.tokens.resources, 0);
  if (total < amount) return false;

  let remaining = amount;
  // Prioritize spending from heroes that match ONLY this sphere if Neutral is not used,
  // or highest pool first
  for (const h of matching) {
    if (remaining <= 0) break;
    const take = Math.min(h.tokens.resources, remaining);
    h.tokens.resources -= take;
    remaining -= take;
  }
  return remaining === 0;
}

export function drawCards(
  state: GameState,
  playerId: string,
  count: number,
  bypassEnchantedStream = false
): CardInstance[] {
  const player = state.players[playerId];
  if (!player || player.eliminated || count <= 0) return [];

  if (!bypassEnchantedStream && isEnchantedStreamActive(state)) {
    appendLog(
      state,
      `Enchanted Stream prevents ${player.name} from drawing cards.`,
      'warning'
    );
    return [];
  }

  const drawn: CardInstance[] = [];
  const deckCards = Object.values(state.cards).filter(
    (c) => c.ownerId === playerId && c.zone === 'deck'
  );
  for (let i = 0; i < count; i += 1) {
    const nextCard = deckCards[i];
    if (!nextCard) break;
    nextCard.zone = 'hand';
    nextCard.faceDown = false;
    drawn.push(nextCard);
  }
  if (drawn.length > 0) {
    appendLog(
      state,
      `${player.name} drew ${drawn.length} card${drawn.length > 1 ? 's' : ''}.`,
      'info'
    );
  }
  return drawn;
}

export function exhaustCharacter(state: GameState, instanceId: string): boolean {
  const inst = state.cards[instanceId];
  if (!inst || inst.exhausted) return false;
  inst.exhausted = true;
  return true;
}

export function readyCharacter(state: GameState, instanceId: string): boolean {
  const inst = state.cards[instanceId];
  if (!inst || !inst.exhausted) return false;
  inst.exhausted = false;
  return true;
}

export function modifyThreat(
  state: GameState,
  playerId: string,
  delta: number,
  reason?: string,
  options?: { isBoon?: boolean }
): void {
  const player = state.players[playerId];
  if (!player || player.eliminated || delta === 0) return;

  let actualDelta = delta;
  // Official Dire keyword rule: each player's threat cannot be reduced by more than 1 each round (except by Boons)
  if (actualDelta < 0 && isQuestDire(state) && !options?.isBoon) {
    const alreadyReduced = player.threatReducedNonBoonThisRound ?? 0;
    const remainingAllowed = Math.max(0, 1 - alreadyReduced);
    if (remainingAllowed === 0) {
      appendLog(
        state,
        `Dire quest rule: ${player.name} cannot reduce threat by more than 1 per round.`,
        'warning'
      );
      return;
    }
    actualDelta = -Math.min(Math.abs(actualDelta), remainingAllowed);
    player.threatReducedNonBoonThisRound = alreadyReduced + Math.abs(actualDelta);
  }

  player.threat = Math.max(0, player.threat + actualDelta);
  const sign = actualDelta > 0 ? `+${actualDelta}` : `${actualDelta}`;
  appendLog(
    state,
    `${player.name} threat ${sign} (now ${player.threat})${reason ? ` — ${reason}` : ''}.`,
    actualDelta > 0 ? 'warning' : 'action'
  );
  checkElimination(state);
}

export function heal(
  state: GameState,
  instanceId: string,
  amount: number,
  sourceName?: string
): number {
  const inst = state.cards[instanceId];
  if (!inst || inst.tokens.damage <= 0 || amount <= 0) return 0;
  const def = state.catalog[inst.cardCode];
  if (getScenarioPhaseRules(state).blockHealing) {
    appendLog(state, `Scenario rules prevent healing ${def?.name ?? 'character'}.`, 'warning');
    return 0;
  }
  const lowerName = normalizeCardName(def?.name ?? '');
  let cappedAmount = amount;
  if (lowerName === 'wilyador') {
    const rhosgobelInStaging = state.stagingAreaIds.some(
      (id) => normalizeCardName(state.catalog[state.cards[id]?.cardCode]?.name ?? '') === 'rhosgobel'
    );
    if (rhosgobelInStaging) {
      appendLog(state, 'While Rhosgobel is in the staging area, Wilyador cannot be healed.', 'warning');
      return 0;
    }
    cappedAmount = Math.min(cappedAmount, 5);
  }
  const healed = Math.min(inst.tokens.damage, cappedAmount);
  inst.tokens.damage -= healed;
  appendLog(
    state,
    `${def?.name ?? 'Character'} healed ${healed} damage${sourceName ? ` (${sourceName})` : ''}.`,
    'action'
  );
  return healed;
}

export function discardAttachmentsOn(state: GameState, hostInstanceId: string): void {
  const attachments = getAttachmentsOn(state, hostInstanceId);
  for (const att of attachments) {
    att.attachedToId = null;
    att.exhausted = false;
    att.tokens = { resources: 0, damage: 0, progress: 0, time: 0, customCounters: {} };
    if (att.ownerId === 'encounter') {
      att.zone = 'encounterDiscard';
      if (!state.encounterDiscardIds.includes(att.instanceId)) {
        state.encounterDiscardIds.push(att.instanceId);
      }
    } else {
      att.zone = 'discard';
    }
  }
}

export function discardCardFromPlay(
  state: GameState,
  instanceId: string,
  reason?: string
): void {
  const inst = state.cards[instanceId];
  if (!inst) return;
  const def = state.catalog[inst.cardCode];
  const wasCharacter = def?.type === 'Hero' || def?.type === 'Ally';
  const wasAlly = def?.type === 'Ally';
  const wasDwarfHero =
    def?.type === 'Hero' &&
    getEffectiveStats(state, instanceId).traits.some((t) => t.toLowerCase() === 'dwarf');
  const controllerId = inst.controllerId;

  // Clean up attachments first
  discardAttachmentsOn(state, instanceId);

  // Clean up shadow cards if this was an enemy
  if (inst.shadowCards.length > 0) {
    for (const sid of inst.shadowCards) {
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
    inst.shadowCards = [];
  }

  // Remove from staging/active/combat references
  state.stagingAreaIds = state.stagingAreaIds.filter((id) => id !== instanceId);
  if (state.activeLocationId === instanceId) {
    state.activeLocationId = null;
  }
  state.combat.enemiesRemainingToAttack = state.combat.enemiesRemainingToAttack.filter(
    (id) => id !== instanceId
  );

  // Move to victory display if encounter card with Victory Points and defeated/explored
  const wasOrcGuard = Boolean(inst.isOrcGuard);
  const hasVictory = !wasOrcGuard && (def?.victoryPoints ?? 0) > 0;
  if (wasOrcGuard) {
    inst.isOrcGuard = false;
    inst.faceDown = false;
    inst.zone = 'discard';
  } else if (inst.ownerId === 'encounter' && hasVictory && reason !== 'returned') {
    inst.zone = 'victoryDisplay';
    if (!state.victoryDisplayIds.includes(instanceId)) {
      state.victoryDisplayIds.push(instanceId);
    }
    appendLog(
      state,
      `${def?.name} added to Victory Display (Victory ${def?.victoryPoints}).`,
      'victory'
    );
  } else if (inst.ownerId === 'encounter') {
    inst.zone = 'encounterDiscard';
    if (!state.encounterDiscardIds.includes(instanceId)) {
      state.encounterDiscardIds.push(instanceId);
    }
  } else {
    inst.zone = 'discard';
  }

  inst.exhausted = false;
  inst.committedToQuest = false;
  inst.engagedPlayerId = null;
  inst.attachedToId = null;
  inst.tokens = { resources: 0, damage: 0, progress: 0, time: 0, customCounters: {} };

  if (def?.type === 'Hero' && state.players[inst.ownerId]) {
    state.players[inst.ownerId].deadHeroThreatTotal += def.threatCost ?? 0;
    appendLog(
      state,
      `Hero ${def.name} has fallen!`,
      'warning'
    );
  }

  pruneModifiers(state, 'while_in_play');

  // --- Trigger Horn of Gondor (01042) — Revised Core Official Errata: "After a character is destroyed..." ---
  if (wasCharacter && reason === 'destroyed') {
    for (const card of Object.values(state.cards)) {
      if (card.cardCode === '01042' && card.zone === 'play' && card.attachedToId) {
        const hero = state.cards[card.attachedToId];
        if (hero && hero.zone === 'play') {
          addResources(state, hero.instanceId, 1, 'Horn of Gondor');
        }
      }
    }
  }

  // --- Queue optional Responses: Brok Ironfist (01019) & Valiant Sacrifice (01024) ---
  if (wasDwarfHero) {
    state.resolutionQueue.push({
      kind: 'trigger_response_check',
      payload: { trigger: 'dwarf_hero_left_play', playerId: controllerId },
    });
  }
  if (wasAlly) {
    state.resolutionQueue.push({
      kind: 'trigger_response_check',
      payload: { trigger: 'ally_left_play', playerId: controllerId },
    });
  }

  // Check Stage 3A win condition: Ungoliant's Spawn (01076) defeated
  const currentQuestCode = state.questDeck[state.currentQuestIndex];
  if (def?.code === '01076' && currentQuestCode === '01121a' && !state.gameOver) {
    triggerVictory(state, "Ungoliant's Spawn has been defeated! You escape Mirkwood victorious.");
  }

  // Check Stage 3B win condition if already >= 10 progress when Ungoliant's Spawn leaves play
  if (
    def?.code === '01076' &&
    currentQuestCode === '01121b' &&
    state.questProgress >= 10 &&
    !state.gameOver
  ) {
    triggerVictory(state, "With Ungoliant's Spawn slain, you complete Beorn's Path!");
  }

  if (def && !wasOrcGuard) {
    scenarioHooks.onCardLeftPlay?.(state, inst, def, reason ?? 'discarded');
  }

  checkElimination(state);
}

export function dealDamage(
  state: GameState,
  targetInstanceId: string,
  amount: number,
  sourceName?: string,
  killerInstanceIds?: string[],
  options?: { fromPlayerCardEffect?: boolean }
): boolean {
  if (amount <= 0) return false;
  const inst = state.cards[targetInstanceId];
  const def = inst ? state.catalog[inst.cardCode] : undefined;
  if (!inst || !def) return false;

  if (options?.fromPlayerCardEffect && isImmuneToPlayerCardEffects(state, targetInstanceId)) {
    appendLog(
      state,
      `${def.name} is immune to player card effects — damage from ${sourceName ?? 'card effect'} ignored.`,
      'warning'
    );
    return false;
  }

  // Official Expansion Keyword — Toughness X: reduce damage dealt to this enemy by X (min 0)
  const toughness = getKeywordNumber(state, targetInstanceId, 'Toughness');
  const finalAmount = toughness > 0 ? Math.max(0, amount - toughness) : amount;
  if (finalAmount <= 0) {
    appendLog(
      state,
      `${def.name} (Toughness ${toughness}) absorbs all ${amount} damage${sourceName ? ` from ${sourceName}` : ''}.`,
      'combat'
    );
    return false;
  }

  inst.tokens.damage += finalAmount;
  appendLog(
    state,
    `${def.name} takes ${finalAmount} damage${toughness > 0 ? ` (reduced by Toughness ${toughness})` : ''}${sourceName ? ` from ${sourceName}` : ''} (${inst.tokens.damage}/${getEffectiveStats(state, targetInstanceId).hitPoints} dmg).`,
    'combat'
  );

  // Glóin (01003) Response: After Glóin suffers damage, add 1 resource to his pool for each point of damage he just suffered.
  if (def.code === '01003' && inst.zone === 'play') {
    const stats = getEffectiveStats(state, targetInstanceId);
    if (inst.tokens.damage < stats.hitPoints) {
      addResources(state, targetInstanceId, finalAmount, 'Glóin Response');
    }
  }

  const eff = getEffectiveStats(state, targetInstanceId);
  if (inst.tokens.damage >= eff.hitPoints && eff.hitPoints > 0) {
    // Official Expansion Keyword — Indestructible: cannot be destroyed by damage
    if (hasKeyword(state, targetInstanceId, 'Indestructible')) {
      appendLog(
        state,
        `${def.name} is Indestructible and cannot be destroyed by damage!`,
        'warning'
      );
      return false;
    }

    const wasEnemy = def.type === 'Enemy';
    appendLog(state, `${def.name} is destroyed!`, 'combat');
    discardCardFromPlay(state, targetInstanceId, 'destroyed');

    // Trigger Legolas (01005) & Blade of Gondolin (01039) on enemy destruction
    if (wasEnemy && killerInstanceIds && killerInstanceIds.length > 0) {
      for (const kid of killerInstanceIds) {
        const killer = state.cards[kid];
        if (!killer || killer.zone !== 'play') continue;
        if (killer.cardCode === '01005') {
          appendLog(state, 'Legolas Response: +2 progress placed on the current quest!', 'quest');
          addProgress(state, 2, 'Legolas');
        }
        const blades = getAttachmentsOn(state, kid).filter((a) => a.cardCode === '01039');
        for (let i = 0; i < blades.length; i += 1) {
          appendLog(state, 'Blade of Gondolin Response: +1 progress placed on the current quest!', 'quest');
          addProgress(state, 1, 'Blade of Gondolin');
        }
      }
    }
    return true;
  }
  return false;
}

export function addProgressToLocation(
  state: GameState,
  locationInstanceId: string,
  amount: number,
  sourceName?: string,
  options?: { fromPlayerCardEffect?: boolean }
): number {
  const loc = state.cards[locationInstanceId];
  const def = loc ? state.catalog[loc.cardCode] : undefined;
  if (!loc || !def || amount <= 0) return 0;

  if (options?.fromPlayerCardEffect && isImmuneToPlayerCardEffects(state, locationInstanceId)) {
    appendLog(
      state,
      `${def.name} is immune to player card effects — cannot place progress via ${sourceName ?? 'card effect'}.`,
      'warning'
    );
    return amount;
  }

  const qp = getEffectiveStats(state, locationInstanceId).questPoints;
  const needed = Math.max(0, qp - loc.tokens.progress);
  const placed = Math.min(amount, needed);
  loc.tokens.progress += placed;

  appendLog(
    state,
    `Placed ${placed} progress on ${def.name} (${loc.tokens.progress}/${qp})${sourceName ? ` via ${sourceName}` : ''}.`,
    'quest'
  );

  if (loc.tokens.progress >= qp && qp > 0) {
    appendLog(state, `Location explored: ${def.name}!`, 'quest');
    const wasMountains = def.code === '01078';
    discardCardFromPlay(state, locationInstanceId, 'explored');
    if (wasMountains) {
      // Mountains of Mirkwood Response: each player may search top 5 cards for 1 card to add to hand
      for (const pid of state.playerOrder) {
        if (!state.players[pid].eliminated) {
          state.resolutionQueue.push({
            kind: 'trigger_response_check',
            payload: { trigger: 'mountains_explored', playerId: pid },
          });
        }
      }
    }
  }

  return amount - placed; // overflow progress
}

export function addProgress(
  state: GameState,
  amount: number,
  sourceName?: string
): void {
  if (amount <= 0 || state.gameOver) return;
  let remaining = amount;

  // Official rule: progress goes to Active Location first, overflow to Quest
  if (state.activeLocationId && state.cards[state.activeLocationId]) {
    remaining = addProgressToLocation(state, state.activeLocationId, remaining, sourceName);
  }

  if (remaining > 0) {
    const questCode = state.questDeck[state.currentQuestIndex];
    const questDef = state.catalog[questCode];
    state.questProgress += remaining;
    appendLog(
      state,
      `Placed ${remaining} progress on Quest "${questDef?.name ?? 'Quest'}" (${state.questProgress}/${questDef?.questPoints ?? 0})${sourceName ? ` via ${sourceName}` : ''}.`,
      'quest'
    );
    scenarioHooks.onQuestProgressPlaced?.(state);
    checkQuestAdvancement(state);
  }
}

export function isUngoliantsSpawnInPlay(state: GameState): boolean {
  return Object.values(state.cards).some(
    (c) =>
      c.cardCode === '01076' &&
      (c.zone === 'staging' || c.zone === 'engaged' || c.zone === 'play')
  );
}

export function checkQuestAdvancement(state: GameState): void {
  if (state.gameOver) return;
  const questCode = state.questDeck[state.currentQuestIndex];
  const questDef = state.catalog[questCode];
  if (!questDef) return;
  const needed = questDef.questPoints ?? 0;

  // Stage 3A (Don't Leave the Path!) has no quest point victory; win by killing Ungoliant's Spawn
  if (questCode === '01121a') return;

  // Stage 3B (Beorn's Path): 10 QP, cannot defeat while Ungoliant's Spawn is in play
  if (questCode === '01121b') {
    if (state.questProgress >= needed) {
      if (isUngoliantsSpawnInPlay(state)) {
        appendLog(
          state,
          "Beorn's Path has enough progress, but Ungoliant's Spawn is still in play!",
          'warning'
        );
      } else {
        triggerVictory(state, "You have defeated Stage 3B — Beorn's Path and escaped Mirkwood!");
      }
    }
    return;
  }

  if (needed > 0 && state.questProgress >= needed) {
    if (questCode !== '01119' && questCode !== '01120') {
      const gate = scenarioHooks.canAdvanceQuest?.(state, questDef);
      if (gate && !gate.allowed) {
        appendLog(
          state,
          gate.reason ?? `Cannot defeat "${questDef.name}" yet — stage conditions not met.`,
          'warning'
        );
        return;
      }
    }

    state.questProgress = 0;
    if (questCode === '01119') {
      // Advance 1B -> 2B
      state.currentQuestIndex = 1;
      appendLog(state, 'Quest Stage 1B completed! Advancing to Stage 2B: A Fork in the Road.', 'victory');
    } else if (questCode === '01120') {
      // Advance 2B -> random 3A or 3B
      const pickA = Math.random() < 0.5;
      state.chosenPathVariant = pickA ? 'A' : 'B';
      state.questDeck[2] = pickA ? '01121a' : '01121b';
      state.currentQuestIndex = 2;
      const nextDef = state.catalog[state.questDeck[2]];
      appendLog(
        state,
        `Stage 2B completed! Random path selected: ${nextDef?.name}.`,
        'victory'
      );
      if (pickA) {
        // Stage 3A When Revealed: each player searches encounter deck & discard for 1 Spider to staging
        state.resolutionQueue.push({
          kind: 'advance_quest_stage',
          payload: { stageCode: '01121a' },
        });
      }
    } else if (state.currentQuestIndex < state.questDeck.length - 1) {
      state.currentQuestIndex += 1;
      const nextDef = state.catalog[state.questDeck[state.currentQuestIndex]];
      appendLog(
        state,
        `Quest stage completed! Advancing to Stage ${nextDef?.stageLetter ?? state.currentQuestIndex + 1}: ${nextDef?.name ?? 'Next Stage'}.`,
        'victory'
      );
      if (nextDef) {
        scenarioHooks.onQuestStageEntered?.(state, nextDef);
      }
    } else {
      triggerVictory(state, `You have completed ${state.scenarioName}!`);
    }
  }
}

export function drawEncounterTop(
  state: GameState,
  allowReshuffle = true
): CardInstance | null {
  if (state.encounterDeckIds.length === 0) {
    // Official Core Rulebook p.17: Never reshuffle the encounter discard pile during Combat Phase when dealing shadow cards
    if (!allowReshuffle || state.encounterDiscardIds.length === 0) return null;
    state.encounterDeckIds = shuffleIds(state.encounterDiscardIds);
    state.encounterDiscardIds = [];
    for (const id of state.encounterDeckIds) {
      if (state.cards[id]) {
        state.cards[id].zone = 'encounterDeck';
        state.cards[id].faceDown = true;
      }
    }
    appendLog(state, 'Encounter discard pile shuffled into a new Encounter Deck.', 'info');
  }
  const topId = state.encounterDeckIds.shift();
  if (!topId) return null;
  return state.cards[topId] ?? null;
}

export function computeFinalScore(
  state: GameState,
  victory: boolean,
  reason: string
): VictoryScoreBreakdown {
  const players = Object.values(state.players);
  const totalThreat = players.reduce((s, p) => s + p.threat, 0);
  const deadHeroThreat = players.reduce((s, p) => s + p.deadHeroThreatTotal, 0);
  const heroDamage = Object.values(state.cards)
    .filter((c) => c.zone === 'play' && state.catalog[c.cardCode]?.type === 'Hero')
    .reduce((s, h) => s + h.tokens.damage, 0);
  const completedRounds = Math.max(0, state.round - 1);
  const roundPenalty = completedRounds * 10;
  const victoryPoints = state.victoryDisplayIds.reduce(
    (s, id) => s + (state.catalog[state.cards[id]?.cardCode]?.victoryPoints ?? 0),
    0
  );
  const finalScore = totalThreat + deadHeroThreat + heroDamage + roundPenalty - victoryPoints;

  return {
    victory,
    reason,
    totalThreat,
    deadHeroThreat,
    heroDamage,
    completedRounds,
    roundPenalty,
    victoryPoints,
    finalScore,
  };
}

export function triggerVictory(state: GameState, reason: string): void {
  if (state.gameOver) return;
  state.step = 'game_over';
  state.pendingChoice = null;
  state.resolutionQueue = [];
  state.gameOver = computeFinalScore(state, true, reason);
  appendLog(state, `VICTORY! ${reason} Final Score: ${state.gameOver.finalScore}.`, 'victory');
}

export function checkElimination(state: GameState): void {
  if (state.gameOver) return;
  const elimLevel = getThreatEliminationLevel(state);
  for (const pid of state.playerOrder) {
    const p = state.players[pid];
    if (p.eliminated) continue;
    const livingHeroes = getPlayerHeroesInPlay(state, pid);
    if (p.threat >= elimLevel || livingHeroes.length === 0) {
      p.eliminated = true;
      const why = p.threat >= elimLevel ? `Threat reached ${elimLevel}` : 'all Heroes fell';
      appendLog(state, `${p.name} has been eliminated (${why})!`, 'warning');

      // Official Player Elimination cleanup (Core p.21 & FAQ p.8):
      // 1. Discard hand and deck; discard all cards controlled/owned by the eliminated player (Allies, player Attachments like Forest Snare)
      for (const c of Object.values(state.cards)) {
        const cDef = state.catalog[c.cardCode];
        if (c.ownerId === pid && (c.zone === 'hand' || c.zone === 'deck')) {
          c.zone = 'discard';
          c.faceDown = false;
        } else if (c.controllerId === pid && c.zone === 'play') {
          if (c.ownerId === 'encounter') {
            if (cDef?.type === 'Objective') {
              // Claimed objectives return to staging area (do not re-trigger Guarded)
              c.attachedToId = null;
              c.controllerId = 'encounter';
              c.zone = 'staging';
              c.exhausted = false;
              if (!state.stagingAreaIds.includes(c.instanceId)) {
                state.stagingAreaIds.push(c.instanceId);
              }
            } else {
              c.attachedToId = null;
              c.controllerId = 'encounter';
              c.zone = 'encounterDiscard';
              c.exhausted = false;
              if (!state.encounterDiscardIds.includes(c.instanceId)) {
                state.encounterDiscardIds.push(c.instanceId);
              }
            }
          } else {
            // Discard attachments on this character first, then the card itself
            discardAttachmentsOn(state, c.instanceId);
            c.zone = 'discard';
            c.attachedToId = null;
            c.exhausted = false;
            c.committedToQuest = false;
            c.tokens = { resources: 0, damage: 0, progress: 0, time: 0, customCounters: {} };
          }
        }
      }

      // 2. Return engaged enemies to the staging area (keeping existing damage & non-player attachments)
      for (const c of Object.values(state.cards)) {
        if (c.zone === 'engaged' && c.engagedPlayerId === pid) {
          c.zone = 'staging';
          c.engagedPlayerId = null;
          if (!state.stagingAreaIds.includes(c.instanceId)) {
            state.stagingAreaIds.push(c.instanceId);
          }
        }
      }
      pruneModifiers(state, 'while_in_play');
    }
  }

  const allEliminated = state.playerOrder.every((pid) => state.players[pid].eliminated);
  if (allEliminated) {
    state.step = 'game_over';
    state.pendingChoice = null;
    state.resolutionQueue = [];
    state.gameOver = computeFinalScore(
      state,
      false,
      `All players have been eliminated during ${state.scenarioName}.`
    );
    appendLog(state, 'DEFEAT — All players were eliminated.', 'warning');
  }
}

export function cancelEffect(state: GameState, effectLabel: string, byCardName: string): void {
  appendLog(state, `${byCardName} canceled "${effectLabel}"!`, 'action');
}
