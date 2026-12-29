import {
  CardInstance,
  ChoiceOption,
  GameState,
  LegalAction,
  PendingChoice,
} from './types';
import {
  canPayForCard,
  canPaySphereResources,
  getAllCharactersInPlay,
  getAttachmentsOn,
  getEffectivePlayCost,
  getEffectiveStats,
  getPlayerCharactersInPlay,
  getPlayerHeroesInPlay,
  hasKeyword,
  isImmuneToPlayerCardEffects,
} from './stats';
import {
  addProgressToLocation,
  addResources,
  appendLog,
  applyModifier,
  cancelEffect,
  dealDamage,
  discardCardFromPlay,
  drawCards,
  exhaustCharacter,
  getPlayerDiscard,
  getPlayerHand,
  heal,
  modifyThreat,
  nextId,
  readyCharacter,
  shuffleIds,
  spendResourcesFromMatchingHeroes,
} from './primitives';
import { getScenarioPhaseRules } from './scenarioRules';
import {
  canPayUniversalTravelCost,
  executeUniversalTravel,
  onUniversalEnemyEngaged,
  resolveScenarioChoice,
  resolveUniversalEncounterAction,
  resolveUniversalShadowEffect,
  resolveUniversalWhenRevealed,
} from './scenarioScriptEngine';

function getActivePlayers(state: GameState): string[] {
  return state.playerOrder.filter((pid) => !state.players[pid].eliminated);
}

function getAllEnemiesInPlay(state: GameState): CardInstance[] {
  return Object.values(state.cards).filter(
    (c) =>
      (c.zone === 'staging' || c.zone === 'engaged') &&
      state.catalog[c.cardCode]?.type === 'Enemy'
  );
}

function getEngagedEnemies(state: GameState, playerId?: string): CardInstance[] {
  return Object.values(state.cards).filter(
    (c) =>
      c.zone === 'engaged' &&
      state.catalog[c.cardCode]?.type === 'Enemy' &&
      (!playerId || c.engagedPlayerId === playerId)
  );
}

function getStagingEnemies(state: GameState): CardInstance[] {
  return state.stagingAreaIds
    .map((id) => state.cards[id])
    .filter((c): c is CardInstance => Boolean(c) && state.catalog[c.cardCode]?.type === 'Enemy');
}

function getStagingLocations(state: GameState): CardInstance[] {
  return state.stagingAreaIds
    .map((id) => state.cards[id])
    .filter((c): c is CardInstance => Boolean(c) && state.catalog[c.cardCode]?.type === 'Location');
}

function getAllLocationsInPlay(state: GameState): CardInstance[] {
  const locs = getStagingLocations(state);
  if (state.activeLocationId && state.cards[state.activeLocationId]) {
    locs.unshift(state.cards[state.activeLocationId]);
  }
  return locs;
}

export function isActionWindowStep(step: GameState['step']): boolean {
  return (
    step === 'resource_action' ||
    step === 'planning_action' ||
    step === 'quest_action_after_commit' ||
    step === 'quest_action_after_staging' ||
    step === 'travel_action' ||
    step === 'encounter_action' ||
    step === 'combat_player_action_before_attacks' ||
    step === 'combat_end_action' ||
    step === 'refresh_action'
  );
}

/**
 * Checks if a player Event card in hand can be played in the current Action Window.
 */
export function getPlayableEventAction(
  state: GameState,
  playerId: string,
  inst: CardInstance
): LegalAction | null {
  const def = state.catalog[inst.cardCode];
  if (!def || def.type !== 'Event') return null;

  // Response-only events are triggered via PendingChoice, not played directly in Action Windows
  const responseOnlyCodes = new Set(['01024', '01037', '01047', '01048', '01050']);
  if (responseOnlyCodes.has(def.code)) return null;

  // Phase-restricted events
  if (def.code === '01034' && state.phase !== 'Combat') return null; // Feint: Combat Action
  if (def.code === '01036' && state.phase !== 'Combat') return null; // Thicket of Spears: Combat Action
  if (def.code === '01038' && state.phase !== 'Combat') return null; // Stand Together: Combat Action
  if ((def.code === '01065' || def.code === '01066') && state.phase !== 'Quest') return null; // Quest Actions

  // Cost check (for X-cost events check if X>=1 or >=0 makes sense)
  if (def.cost === 'X') {
    if (!canPaySphereResources(state, playerId, def.sphere, 0)) return null;
  } else if (!canPayForCard(state, playerId, def.code)) {
    return null;
  }

  // Target availability checks
  switch (def.code) {
    case '01020': { // Ever Vigilant: ready 1 exhausted ally
      const targets = getAllCharactersInPlay(state).filter(
        (c) => state.catalog[c.cardCode]?.type === 'Ally' && c.exhausted
      );
      if (targets.length === 0) return null;
      break;
    }
    case '01021': { // Common Cause: exhaust 1 ready hero you control to ready another exhausted hero
      const readyOwnHeroes = getPlayerHeroesInPlay(state, playerId).filter((h) => !h.exhausted);
      const exhaustedHeroes = getAllCharactersInPlay(state).filter(
        (c) => state.catalog[c.cardCode]?.type === 'Hero' && c.exhausted
      );
      if (readyOwnHeroes.length === 0 || exhaustedHeroes.length === 0) return null;
      break;
    }
    case '01023': { // Sneak Attack: must have an ally in hand
      const alliesInHand = getPlayerHand(state, playerId).filter(
        (c) => c.instanceId !== inst.instanceId && state.catalog[c.cardCode]?.type === 'Ally'
      );
      if (alliesInHand.length === 0) return null;
      break;
    }
    case '01032': { // Blade Mastery: at least 1 char in play
      if (getAllCharactersInPlay(state).length === 0) return null;
      break;
    }
    case '01033': { // Rain of Arrows: ready Ranged char you control + engaged enemy
      const readyRanged = getPlayerCharactersInPlay(state, playerId).filter(
        (c) => !c.exhausted && hasKeyword(state, c.instanceId, 'Ranged')
      );
      if (readyRanged.length === 0 || getEngagedEnemies(state).length === 0) return null;
      break;
    }
    case '01034': { // Feint: engaged enemy (not immune to player card effects)
      if (getEngagedEnemies(state).filter((e) => !isImmuneToPlayerCardEffects(state, e.instanceId)).length === 0) return null;
      break;
    }
    case '01035': { // Quick Strike: ready char you control + eligible enemy (supports Ranged & Dúnhere per FAQ 1.2)
      const readyChars = getPlayerCharactersInPlay(state, playerId).filter(
        (c) => !c.exhausted && !getEffectiveStats(state, c.instanceId).cannotAttack
      );
      const engagedWithMe = getEngagedEnemies(state, playerId);
      const anyEngaged = getEngagedEnemies(state);
      const stagingEnemies = getStagingEnemies(state);
      const hasRanged = readyChars.some((c) => hasKeyword(state, c.instanceId, 'Ranged'));
      const hasDunhere = readyChars.some((c) => c.cardCode === '01009');
      if (readyChars.length === 0) return null;
      if (
        engagedWithMe.length === 0 &&
        !(hasRanged && anyEngaged.length > 0) &&
        !(hasDunhere && stagingEnemies.length > 0)
      ) {
        return null;
      }
      break;
    }
    case '01036': { // Thicket of Spears: engaged enemies exist
      if (getEngagedEnemies(state).length === 0) return null;
      break;
    }
    case '01051': { // Stand and Fight: non-Neutral ally in any discard pile affordable with Spirit resources
      const spiritRes = getPlayerHeroesInPlay(state, playerId)
        .filter((h) => getEffectiveStats(state, h.instanceId).spheres.includes('Spirit'))
        .reduce((s, h) => s + h.tokens.resources, 0);
      const eligible = Object.values(state.cards).filter((c) => {
        if (c.zone !== 'discard') return false;
        const d = state.catalog[c.cardCode];
        if (!d || d.type !== 'Ally' || d.sphere === 'Neutral') return false;
        const cost = typeof d.cost === 'number' ? d.cost : 0;
        return cost <= spiritRes;
      });
      if (eligible.length === 0) return null;
      break;
    }
    case '01052': { // A Light in the Dark: engaged enemy (not immune)
      if (getEngagedEnemies(state).filter((e) => !isImmuneToPlayerCardEffects(state, e.instanceId)).length === 0) return null;
      break;
    }
    case '01053': { // Dwarven Tomb: non-Hero Spirit card in own discard (Heroes can never be in hand, FAQ p.7)
      const spiritDiscard = getPlayerDiscard(state, playerId).filter(
        (c) => state.catalog[c.cardCode]?.sphere === 'Spirit' && state.catalog[c.cardCode]?.type !== 'Hero'
      );
      if (spiritDiscard.length === 0) return null;
      break;
    }
    case '01054': { // Fortune or Fate: dead Hero in any non-eliminated player's discard (FAQ p.7)
      const deadHeroes = Object.values(state.cards).filter(
        (c) =>
          c.zone === 'discard' &&
          state.catalog[c.cardCode]?.type === 'Hero' &&
          !state.players[c.ownerId]?.eliminated
      );
      if (deadHeroes.length === 0) return null;
      break;
    }
    case '01063': { // Lore of Imladris: damaged character
      const damaged = getAllCharactersInPlay(state).filter((c) => c.tokens.damage > 0);
      if (damaged.length === 0) return null;
      break;
    }
    case '01065': { // Radagast's Cunning: enemy in staging (not immune)
      if (getStagingEnemies(state).filter((e) => !isImmuneToPlayerCardEffects(state, e.instanceId)).length === 0) return null;
      break;
    }
    case '01066': { // Secret Paths: location in staging (not immune)
      if (getStagingLocations(state).filter((l) => !isImmuneToPlayerCardEffects(state, l.instanceId)).length === 0) return null;
      break;
    }
    case '01067': { // Gandalf's Search: at least 1 Lore resource
      if (!canPaySphereResources(state, playerId, 'Lore', 1)) return null;
      break;
    }
    case '01068': { // Beorn's Hospitality: damaged hero
      const damagedHero = getAllCharactersInPlay(state).some(
        (c) => state.catalog[c.cardCode]?.type === 'Hero' && c.tokens.damage > 0
      );
      if (!damagedHero) return null;
      break;
    }
    default:
      break;
  }

  return {
    action: { type: 'PLAY_CARD', playerId, instanceId: inst.instanceId },
    label: `Play ${def.name}`,
    description: def.text,
    sourceInstanceId: inst.instanceId,
    category: 'play',
  };
}

/**
 * Resolves playing an Event card from hand (after resource payment for fixed-cost events).
 */
export function resolveEventPlay(
  state: GameState,
  playerId: string,
  eventInst: CardInstance
): void {
  const def = state.catalog[eventInst.cardCode];
  if (!def) return;

  // For X-cost events, open choice before spending resources
  if (def.code === '01051') {
    // Stand and Fight
    const spiritRes = getPlayerHeroesInPlay(state, playerId)
      .filter((h) => getEffectiveStats(state, h.instanceId).spheres.includes('Spirit'))
      .reduce((s, h) => s + h.tokens.resources, 0);
    const eligible = Object.values(state.cards).filter((c) => {
      if (c.zone !== 'discard') return false;
      const d = state.catalog[c.cardCode];
      if (!d || d.type !== 'Ally' || d.sphere === 'Neutral') return false;
      const cost = typeof d.cost === 'number' ? d.cost : 0;
      return cost <= spiritRes;
    });
    eventInst.zone = 'discard';
    state.pendingChoice = {
      id: nextId(state, 'choice'),
      playerId,
      type: 'select_option',
      title: 'Stand and Fight',
      prompt: 'Choose a non-Neutral Ally from any discard pile to put into play (paying its printed cost in Spirit resources).',
      options: eligible.map((c) => {
        const d = state.catalog[c.cardCode];
        return {
          id: c.instanceId,
          label: `${d.name} (Cost ${d.cost})`,
          description: `${d.sphere} Ally · WP ${d.willpower} / ATK ${d.attack} / DEF ${d.defense} / HP ${d.hitPoints}`,
          cardCode: d.code,
        };
      }),
      minSelect: 1,
      maxSelect: 1,
      canCancel: false,
      sourceCardCode: def.code,
      effectKind: 'stand_and_fight',
    };
    return;
  }

  if (def.code === '01067') {
    // Gandalf's Search
    const loreRes = getPlayerHeroesInPlay(state, playerId)
      .filter((h) => getEffectiveStats(state, h.instanceId).spheres.includes('Lore'))
      .reduce((s, h) => s + h.tokens.resources, 0);
    const maxX = Math.min(loreRes, 6);
    eventInst.zone = 'discard';
    state.pendingChoice = {
      id: nextId(state, 'choice'),
      playerId,
      type: 'select_x_value',
      title: "Gandalf's Search",
      prompt: 'Choose X (Lore resources to spend) to search the top X cards of your deck.',
      options: Array.from({ length: maxX }, (_, i) => ({
        id: String(i + 1),
        label: `Pay ${i + 1} Lore — Look at top ${i + 1} card${i > 0 ? 's' : ''}`,
      })),
      minSelect: 1,
      maxSelect: 1,
      canCancel: false,
      sourceCardCode: def.code,
      effectKind: 'gandalfs_search_x',
    };
    return;
  }

  // Pay fixed resource cost (incorporates Secrecy X and scenario event cost modifiers)
  const cost = getEffectivePlayCost(state, playerId, def.code);
  const paid = spendResourcesFromMatchingHeroes(
    state,
    playerId,
    def.sphere,
    cost,
    def.code === '01036'
  );
  if (!paid) return;

  // Move event to discard (Will of the West removes itself from game)
  eventInst.zone = def.code === '01049' ? 'removed' : 'discard';
  appendLog(state, `${state.players[playerId].name} played ${def.name}.`, 'action');

  // Player Card Doomed X keyword: each player raises threat by X when played
  const eventDoomedMatch = `${def.keywords.join(' ')} ${def.text}`.match(/\bDoomed\s+(\d+)/i);
  if (eventDoomedMatch) {
    const doomedVal = parseInt(eventDoomedMatch[1], 10);
    if (doomedVal > 0) {
      for (const pid of getActivePlayers(state)) {
        modifyThreat(state, pid, doomedVal, `${def.name} (Doomed ${doomedVal})`);
      }
    }
  }

  switch (def.code) {
    case '01020': { // Ever Vigilant
      const targets = getAllCharactersInPlay(state).filter(
        (c) => state.catalog[c.cardCode]?.type === 'Ally' && c.exhausted
      );
      openTargetChoice(state, playerId, def.code, 'Ever Vigilant', 'Choose an exhausted Ally to ready.', targets, 'ready_target');
      break;
    }
    case '01021': { // Common Cause
      const readyHeroes = getPlayerHeroesInPlay(state, playerId).filter((h) => !h.exhausted);
      openTargetChoice(state, playerId, def.code, 'Common Cause (Step 1)', 'Choose a ready Hero you control to exhaust.', readyHeroes, 'common_cause_exhaust');
      break;
    }
    case '01022': { // For Gondor!
      applyModifier(state, {
        sourceInstanceId: eventInst.instanceId,
        sourceName: 'For Gondor!',
        targetFilter: { cardTypes: ['Hero', 'Ally'], zone: 'play' },
        stat: 'attack',
        operation: 'ADD',
        value: 1,
        duration: 'end_of_phase',
      });
      applyModifier(state, {
        sourceInstanceId: eventInst.instanceId,
        sourceName: 'For Gondor!',
        targetFilter: { cardTypes: ['Hero', 'Ally'], zone: 'play', trait: 'Gondor' },
        stat: 'defense',
        operation: 'ADD',
        value: 1,
        duration: 'end_of_phase',
      });
      appendLog(state, 'For Gondor! All characters get +1 ATK; Gondor characters also get +1 DEF this phase.', 'action');
      break;
    }
    case '01023': { // Sneak Attack
      const allies = getPlayerHand(state, playerId).filter(
        (c) => state.catalog[c.cardCode]?.type === 'Ally'
      );
      state.pendingChoice = {
        id: nextId(state, 'choice'),
        playerId,
        type: 'select_option',
        title: 'Sneak Attack',
        prompt: 'Choose an Ally from your hand to put into play until the end of this phase.',
        options: allies.map((a) => {
          const d = state.catalog[a.cardCode];
          return {
            id: a.instanceId,
            label: d.name,
            description: `WP ${d.willpower} / ATK ${d.attack} / DEF ${d.defense} / HP ${d.hitPoints}`,
            cardCode: d.code,
          };
        }),
        minSelect: 1,
        maxSelect: 1,
        canCancel: false,
        sourceCardCode: def.code,
        effectKind: 'sneak_attack_ally',
      };
      break;
    }
    case '01025': { // Grim Resolve
      for (const ch of getAllCharactersInPlay(state)) {
        ch.exhausted = false;
      }
      appendLog(state, 'Grim Resolve readies all characters in play!', 'action');
      break;
    }
    case '01032': { // Blade Mastery
      openTargetChoice(
        state,
        playerId,
        def.code,
        'Blade Mastery',
        'Choose a character to receive +1 ATK and +1 DEF until end of phase.',
        getAllCharactersInPlay(state),
        'blade_mastery'
      );
      break;
    }
    case '01033': { // Rain of Arrows
      const readyRanged = getPlayerCharactersInPlay(state, playerId).filter(
        (c) => !c.exhausted && hasKeyword(state, c.instanceId, 'Ranged')
      );
      openTargetChoice(
        state,
        playerId,
        def.code,
        'Rain of Arrows (Step 1)',
        'Exhaust a Ranged character you control.',
        readyRanged,
        'rain_of_arrows_exhaust'
      );
      break;
    }
    case '01034': { // Feint
      openTargetChoice(
        state,
        playerId,
        def.code,
        'Feint',
        'Choose an engaged enemy. It cannot attack this phase.',
        getEngagedEnemies(state).filter((e) => !isImmuneToPlayerCardEffects(state, e.instanceId)),
        'feint_target'
      );
      break;
    }
    case '01035': { // Quick Strike
      const engagedWithMe = getEngagedEnemies(state, playerId);
      const anyEngaged = getEngagedEnemies(state);
      const stagingEnemies = getStagingEnemies(state);
      const readyChars = getPlayerCharactersInPlay(state, playerId).filter((c) => {
        if (c.exhausted || getEffectiveStats(state, c.instanceId).cannotAttack) return false;
        if (engagedWithMe.length > 0) return true;
        if (hasKeyword(state, c.instanceId, 'Ranged') && anyEngaged.length > 0) return true;
        if (c.cardCode === '01009' && stagingEnemies.length > 0) return true;
        return false;
      });
      openTargetChoice(
        state,
        playerId,
        def.code,
        'Quick Strike (Step 1)',
        'Choose a ready character you control to exhaust and make an immediate attack.',
        readyChars,
        'quick_strike_attacker'
      );
      break;
    }
    case '01036': { // Thicket of Spears
      openPlayerChoice(
        state,
        playerId,
        def.code,
        'Thicket of Spears',
        'Choose a player. Enemies engaged with that player cannot attack this phase.',
        'thicket_of_spears'
      );
      break;
    }
    case '01038': { // Stand Together
      openPlayerChoice(
        state,
        playerId,
        def.code,
        'Stand Together',
        'Choose a player who may declare multiple defenders against each attack this phase.',
        'stand_together'
      );
      break;
    }
    case '01046': { // The Galadhrim's Greeting
      const opts: ChoiceOption[] = getActivePlayers(state).map((pid) => ({
        id: `single:${pid}`,
        label: `Reduce ${state.players[pid].name}'s Threat by 6`,
        description: `Current Threat: ${state.players[pid].threat}`,
      }));
      opts.push({
        id: 'all',
        label: "Reduce each player's Threat by 2",
        description: 'Applies to all active players',
      });
      state.pendingChoice = {
        id: nextId(state, 'choice'),
        playerId,
        type: 'select_option',
        title: "The Galadhrim's Greeting",
        prompt: 'Choose threat reduction mode:',
        options: opts,
        minSelect: 1,
        maxSelect: 1,
        canCancel: false,
        sourceCardCode: def.code,
        effectKind: 'galadhrims_greeting',
      };
      break;
    }
    case '01049': { // Will of the West
      openPlayerChoice(
        state,
        playerId,
        def.code,
        'Will of the West',
        'Choose a player to shuffle their discard pile back into their deck.',
        'will_of_the_west'
      );
      break;
    }
    case '01052': { // A Light in the Dark
      openTargetChoice(
        state,
        playerId,
        def.code,
        'A Light in the Dark',
        'Choose an engaged enemy to return to the staging area.',
        getEngagedEnemies(state).filter((e) => !isImmuneToPlayerCardEffects(state, e.instanceId)),
        'light_in_the_dark'
      );
      break;
    }
    case '01053': { // Dwarven Tomb
      const spiritDiscard = getPlayerDiscard(state, playerId).filter(
        (c) => state.catalog[c.cardCode]?.sphere === 'Spirit' && state.catalog[c.cardCode]?.type !== 'Hero'
      );
      state.pendingChoice = {
        id: nextId(state, 'choice'),
        playerId,
        type: 'select_option',
        title: 'Dwarven Tomb',
        prompt: 'Choose a non-Hero Spirit card from your discard pile to return to your hand.',
        options: spiritDiscard.map((c) => ({
          id: c.instanceId,
          label: state.catalog[c.cardCode].name,
          description: state.catalog[c.cardCode].type,
          cardCode: c.cardCode,
        })),
        minSelect: 1,
        maxSelect: 1,
        canCancel: false,
        sourceCardCode: def.code,
        effectKind: 'return_to_hand',
      };
      break;
    }
    case '01054': { // Fortune or Fate
      const deadHeroes = Object.values(state.cards).filter(
        (c) =>
          c.zone === 'discard' &&
          state.catalog[c.cardCode]?.type === 'Hero' &&
          !state.players[c.ownerId]?.eliminated
      );
      state.pendingChoice = {
        id: nextId(state, 'choice'),
        playerId,
        type: 'select_option',
        title: 'Fortune or Fate',
        prompt: 'Choose a fallen Hero from any active player’s discard pile to return to play.',
        options: deadHeroes.map((h) => ({
          id: h.instanceId,
          label: state.catalog[h.cardCode].name,
          description: `Owner: ${state.players[h.ownerId]?.name ?? h.ownerId}`,
          cardCode: h.cardCode,
        })),
        minSelect: 1,
        maxSelect: 1,
        canCancel: false,
        sourceCardCode: def.code,
        effectKind: 'fortune_or_fate',
      };
      break;
    }
    case '01063': { // Lore of Imladris
      const damaged = getAllCharactersInPlay(state).filter((c) => c.tokens.damage > 0);
      openTargetChoice(
        state,
        playerId,
        def.code,
        'Lore of Imladris',
        'Choose a character to heal all damage from.',
        damaged,
        'heal_all_target'
      );
      break;
    }
    case '01064': { // Lórien's Wealth
      openPlayerChoice(
        state,
        playerId,
        def.code,
        "Lórien's Wealth",
        'Choose a player to draw 3 cards.',
        'loriens_wealth'
      );
      break;
    }
    case '01065': { // Radagast's Cunning
      openTargetChoice(
        state,
        playerId,
        def.code,
        "Radagast's Cunning",
        'Choose an enemy in the staging area to ignore its Threat this phase.',
        getStagingEnemies(state).filter((e) => !isImmuneToPlayerCardEffects(state, e.instanceId)),
        'ignore_threat_target'
      );
      break;
    }
    case '01066': { // Secret Paths
      openTargetChoice(
        state,
        playerId,
        def.code,
        'Secret Paths',
        'Choose a location in the staging area to ignore its Threat this phase.',
        getStagingLocations(state).filter((l) => !isImmuneToPlayerCardEffects(state, l.instanceId)),
        'ignore_threat_target'
      );
      break;
    }
    case '01068': { // Beorn's Hospitality
      openPlayerChoice(
        state,
        playerId,
        def.code,
        "Beorn's Hospitality",
        'Choose a player to heal all damage from all Heroes they control.',
        'beorns_hospitality'
      );
      break;
    }
    default: {
      // Unscripted expansion event: played cleanly for its cost
      appendLog(state, `${def.name} resolved (expansion baseline).`, 'info');
      break;
    }
  }
}

/**
 * Returns active Action abilities on cards in play for the given player in an Action Window.
 */
export function getCardAbilitiesInPlay(
  state: GameState,
  playerId: string
): LegalAction[] {
  const actions: LegalAction[] = [];

  // Éowyn (01007): ANY player may trigger once per round while Éowyn is in play
  const eowyn = Object.values(state.cards).find(
    (c) => c.cardCode === '01007' && c.zone === 'play'
  );
  if (
    eowyn &&
    !state.players[playerId].eowynUsedThisRound &&
    getPlayerHand(state, playerId).length > 0
  ) {
    actions.push({
      action: { type: 'ACTIVATE_ABILITY', playerId, instanceId: eowyn.instanceId, abilityIndex: 0 },
      label: 'Éowyn: Discard 1 (+1 WP)',
      description: 'Discard 1 card from your hand to give Éowyn +1 Willpower until end of phase.',
      sourceInstanceId: eowyn.instanceId,
      category: 'ability',
    });
  }

  for (const inst of Object.values(state.cards)) {
    if (inst.zone !== 'play' || inst.controllerId !== playerId) continue;
    const def = state.catalog[inst.cardCode];
    if (!def) continue;

    switch (def.code) {
      case '01010': // Denethor: exhaust to scry top encounter card
        if (!inst.exhausted && state.encounterDeckIds.length > 0) {
          actions.push({
            action: { type: 'ACTIVATE_ABILITY', playerId, instanceId: inst.instanceId },
            label: 'Denethor: Scry Encounter',
            description: 'Exhaust Denethor to look at the top card of the encounter deck (may move to bottom).',
            sourceInstanceId: inst.instanceId,
            category: 'ability',
          });
        }
        break;

      case '01011': // Glorfindel: pay 1 res heal 1 dmg (limit once per round)
        if (
          inst.tokens.resources >= 1 &&
          inst.triggeredThisRound < 1 &&
          getAllCharactersInPlay(state).some((c) => c.tokens.damage > 0)
        ) {
          actions.push({
            action: { type: 'ACTIVATE_ABILITY', playerId, instanceId: inst.instanceId },
            label: 'Glorfindel: Heal 1 (1 Res)',
            description: "Spend 1 resource from Glorfindel's pool to heal 1 damage on any character.",
            sourceInstanceId: inst.instanceId,
            category: 'ability',
          });
        }
        break;

      case '01012': // Beravor: exhaust choose player draw 2 (limit once per round)
        if (!inst.exhausted && inst.triggeredThisRound < 1) {
          actions.push({
            action: { type: 'ACTIVATE_ABILITY', playerId, instanceId: inst.instanceId },
            label: 'Beravor: Draw 2',
            description: 'Exhaust Beravor to choose a player to draw 2 cards (once per round).',
            sourceInstanceId: inst.instanceId,
            category: 'ability',
          });
        }
        break;

      case '01014': // Faramir: exhaust -> +1 WP to all chars of chosen player
        if (!inst.exhausted) {
          actions.push({
            action: { type: 'ACTIVATE_ABILITY', playerId, instanceId: inst.instanceId },
            label: 'Faramir: +1 WP Team',
            description: 'Exhaust Faramir to give all characters of a chosen player +1 Willpower this phase.',
            sourceInstanceId: inst.instanceId,
            category: 'ability',
          });
        }
        break;

      case '01026': // Steward of Gondor: exhaust -> +2 resources on attached hero
        if (!inst.exhausted && inst.attachedToId && state.cards[inst.attachedToId]?.zone === 'play') {
          actions.push({
            action: { type: 'ACTIVATE_ABILITY', playerId, instanceId: inst.instanceId },
            label: 'Steward of Gondor: +2 Res',
            description: "Exhaust Steward of Gondor to add 2 resources to attached hero's pool.",
            sourceInstanceId: inst.instanceId,
            category: 'ability',
          });
        }
        break;

      case '01031': // Beorn: +5 ATK until end of phase, shuffle at phase end (Limit once per round, FAQ p.5)
        if (inst.triggeredThisRound < 1) {
          actions.push({
            action: { type: 'ACTIVATE_ABILITY', playerId, instanceId: inst.instanceId },
            label: 'Beorn: Bear Form (+5 ATK)',
            description: 'Beorn gets +5 Attack this phase, then shuffles back into your deck at end of phase (Limit once per round).',
            sourceInstanceId: inst.instanceId,
            category: 'ability',
          });
        }
        break;

      case '01043': // Wandering Took: -3 threat, give to another player (+3 threat)
        if (getActivePlayers(state).length > 1) {
          actions.push({
            action: { type: 'ACTIVATE_ABILITY', playerId, instanceId: inst.instanceId },
            label: 'Wandering Took: -3 Threat',
            description: 'Reduce your threat by 3 to pass Wandering Took to another player (+3 threat).',
            sourceInstanceId: inst.instanceId,
            category: 'ability',
          });
        }
        break;

      case '01057': // Unexpected Courage: exhaust to ready attached hero
        if (
          !inst.exhausted &&
          inst.attachedToId &&
          state.cards[inst.attachedToId]?.exhausted
        ) {
          actions.push({
            action: { type: 'ACTIVATE_ABILITY', playerId, instanceId: inst.instanceId },
            label: 'Unexpected Courage: Ready',
            description: 'Exhaust Unexpected Courage to ready attached hero.',
            sourceInstanceId: inst.instanceId,
            category: 'ability',
          });
        }
        break;

      case '01058': // Daughter of the Nimrodel: exhaust heal 2 on hero
        if (
          !inst.exhausted &&
          getAllCharactersInPlay(state).some(
            (c) => state.catalog[c.cardCode]?.type === 'Hero' && c.tokens.damage > 0
          )
        ) {
          actions.push({
            action: { type: 'ACTIVATE_ABILITY', playerId, instanceId: inst.instanceId },
            label: 'Daughter of Nimrodel: Heal 2',
            description: 'Exhaust to heal up to 2 damage on any 1 Hero.',
            sourceInstanceId: inst.instanceId,
            category: 'ability',
          });
        }
        break;

      case '01060': // Henamarth Riversong: exhaust look at top encounter card
        if (!inst.exhausted && state.encounterDeckIds.length > 0) {
          actions.push({
            action: { type: 'ACTIVATE_ABILITY', playerId, instanceId: inst.instanceId },
            label: 'Henamarth: Peek Encounter',
            description: 'Exhaust to look at the top card of the encounter deck.',
            sourceInstanceId: inst.instanceId,
            category: 'ability',
          });
        }
        break;

      case '01062': // Gléowine: exhaust choose player draw 1
        if (!inst.exhausted) {
          actions.push({
            action: { type: 'ACTIVATE_ABILITY', playerId, instanceId: inst.instanceId },
            label: 'Gléowine: Draw 1',
            description: 'Exhaust Gléowine to choose a player to draw 1 card.',
            sourceInstanceId: inst.instanceId,
            category: 'ability',
          });
        }
        break;

      case '01070': // Protector of Lórien: discard 1 for +1 DEF or +1 WP (limit 3/phase)
        if (
          inst.attachedToId &&
          inst.triggeredThisPhase < 3 &&
          getPlayerHand(state, playerId).length > 0
        ) {
          actions.push({
            action: { type: 'ACTIVATE_ABILITY', playerId, instanceId: inst.instanceId },
            label: 'Protector of Lórien (+1 WP/DEF)',
            description: 'Discard 1 card from hand to give attached hero +1 WP or +1 DEF this phase (max 3/phase).',
            sourceInstanceId: inst.instanceId,
            category: 'ability',
          });
        }
        break;

      case '01071': // Dark Knowledge: exhaust to peek at 1 shadow card
        if (
          !inst.exhausted &&
          getEngagedEnemies(state).some((e) => e.shadowCards.some((sid) => state.cards[sid]?.faceDown))
        ) {
          actions.push({
            action: { type: 'ACTIVATE_ABILITY', playerId, instanceId: inst.instanceId },
            label: 'Dark Knowledge: Peek Shadow',
            description: 'Exhaust Dark Knowledge to look at 1 facedown shadow card.',
            sourceInstanceId: inst.instanceId,
            category: 'ability',
          });
        }
        break;

      case '01072': // Self Preservation: exhaust heal 2 on attached char
        if (
          !inst.exhausted &&
          inst.attachedToId &&
          (state.cards[inst.attachedToId]?.tokens.damage ?? 0) > 0
        ) {
          actions.push({
            action: { type: 'ACTIVATE_ABILITY', playerId, instanceId: inst.instanceId },
            label: 'Self Preservation: Heal 2',
            description: 'Exhaust Self Preservation to heal 2 damage on attached character.',
            sourceInstanceId: inst.instanceId,
            category: 'ability',
          });
        }
        break;

      default:
        break;
    }
  }

  return actions;
}

export function resolveCardAbility(
  state: GameState,
  playerId: string,
  instanceId: string
): void {
  const inst = state.cards[instanceId];
  const def = inst ? state.catalog[inst.cardCode] : undefined;
  if (!inst || !def) return;

  switch (def.code) {
    case '01007': { // Éowyn
      const hand = getPlayerHand(state, playerId);
      if (hand.length === 0) return;
      state.pendingChoice = {
        id: nextId(state, 'choice'),
        playerId,
        type: 'select_option',
        title: 'Éowyn — Discard for +1 Willpower',
        prompt: 'Choose 1 card from your hand to discard.',
        options: hand.map((c) => ({
          id: c.instanceId,
          label: state.catalog[c.cardCode].name,
          description: `${state.catalog[c.cardCode].sphere} ${state.catalog[c.cardCode].type}`,
          cardCode: c.cardCode,
        })),
        minSelect: 1,
        maxSelect: 1,
        canCancel: true,
        sourceCardCode: def.code,
        sourceInstanceId: inst.instanceId,
        effectKind: 'eowyn_discard',
      };
      break;
    }

    case '01010': { // Denethor
      if (exhaustCharacter(state, inst.instanceId) && state.encounterDeckIds.length > 0) {
        const topId = state.encounterDeckIds[0];
        state.revealedTopCardModal = {
          playerId,
          cardInstanceId: topId,
          canMoveToBottom: true,
          sourceName: 'Denethor',
        };
        appendLog(state, 'Denethor peers at the top card of the Encounter Deck.', 'action');
      }
      break;
    }

    case '01011': { // Glorfindel
      const damaged = getAllCharactersInPlay(state).filter((c) => c.tokens.damage > 0);
      if (inst.tokens.resources < 1 || damaged.length === 0) return;
      inst.tokens.resources -= 1;
      inst.triggeredThisRound += 1;
      openTargetChoice(
        state,
        playerId,
        def.code,
        'Glorfindel — Heal 1 Damage',
        'Choose a damaged character to heal 1 damage.',
        damaged,
        'heal_1_target'
      );
      break;
    }

    case '01012': { // Beravor
      if (!exhaustCharacter(state, inst.instanceId)) return;
      inst.triggeredThisRound += 1;
      openPlayerChoice(state, playerId, def.code, 'Beravor', 'Choose a player to draw 2 cards.', 'beravor_draw');
      break;
    }

    case '01014': { // Faramir
      if (!exhaustCharacter(state, inst.instanceId)) return;
      openPlayerChoice(
        state,
        playerId,
        def.code,
        'Faramir',
        'Choose a player. All their characters get +1 Willpower this phase.',
        'faramir_buff',
        inst.instanceId
      );
      break;
    }

    case '01026': { // Steward of Gondor
      if (!exhaustCharacter(state, inst.instanceId) || !inst.attachedToId) return;
      addResources(state, inst.attachedToId, 2, 'Steward of Gondor');
      break;
    }

    case '01031': { // Beorn (Limit once per round)
      inst.triggeredThisRound += 1;
      inst.beornShuffleAtPhaseEnd = true;
      applyModifier(state, {
        sourceInstanceId: inst.instanceId,
        sourceName: 'Beorn (Bear Form)',
        targetInstanceId: inst.instanceId,
        stat: 'attack',
        operation: 'ADD',
        value: 5,
        duration: 'end_of_phase',
      });
      appendLog(state, 'Beorn unleashes Bear Form (+5 ATK until end of phase)!', 'combat');
      break;
    }

    case '01043': { // Wandering Took
      const others = getActivePlayers(state).filter((pid) => pid !== playerId);
      if (others.length === 0) return;
      const targetPid = others[0];
      modifyThreat(state, playerId, -3, 'Wandering Took');
      modifyThreat(state, targetPid, 3, 'Wandering Took');
      inst.controllerId = targetPid;
      appendLog(
        state,
        `Wandering Took transfers control to ${state.players[targetPid].name}.`,
        'action'
      );
      break;
    }

    case '01057': { // Unexpected Courage
      if (!exhaustCharacter(state, inst.instanceId) || !inst.attachedToId) return;
      readyCharacter(state, inst.attachedToId);
      const heroDef = state.catalog[state.cards[inst.attachedToId].cardCode];
      appendLog(state, `Unexpected Courage readies ${heroDef?.name ?? 'Hero'}!`, 'action');
      break;
    }

    case '01058': { // Daughter of the Nimrodel
      if (!exhaustCharacter(state, inst.instanceId)) return;
      const damagedHeroes = getAllCharactersInPlay(state).filter(
        (c) => state.catalog[c.cardCode]?.type === 'Hero' && c.tokens.damage > 0
      );
      openTargetChoice(
        state,
        playerId,
        def.code,
        'Daughter of the Nimrodel',
        'Choose a damaged Hero to heal up to 2 damage.',
        damagedHeroes,
        'heal_2_target'
      );
      break;
    }

    case '01060': { // Henamarth Riversong
      if (exhaustCharacter(state, inst.instanceId) && state.encounterDeckIds.length > 0) {
        const topId = state.encounterDeckIds[0];
        state.revealedTopCardModal = {
          playerId,
          cardInstanceId: topId,
          canMoveToBottom: false,
          sourceName: 'Henamarth Riversong',
        };
        appendLog(state, 'Henamarth Riversong peeks at the top card of the Encounter Deck.', 'action');
      }
      break;
    }

    case '01062': { // Gléowine
      if (!exhaustCharacter(state, inst.instanceId)) return;
      openPlayerChoice(state, playerId, def.code, 'Gléowine', 'Choose a player to draw 1 card.', 'gleowine_draw');
      break;
    }

    case '01070': { // Protector of Lórien
      const hand = getPlayerHand(state, playerId);
      if (hand.length === 0 || !inst.attachedToId) return;
      state.pendingChoice = {
        id: nextId(state, 'choice'),
        playerId,
        type: 'select_option',
        title: 'Protector of Lórien (Step 1)',
        prompt: 'Choose 1 card from your hand to discard.',
        options: hand.map((c) => ({
          id: c.instanceId,
          label: state.catalog[c.cardCode].name,
          description: `${state.catalog[c.cardCode].sphere} ${state.catalog[c.cardCode].type}`,
          cardCode: c.cardCode,
        })),
        minSelect: 1,
        maxSelect: 1,
        canCancel: true,
        sourceCardCode: def.code,
        sourceInstanceId: inst.instanceId,
        effectKind: 'protector_lorien_discard',
        effectPayload: { heroId: inst.attachedToId },
      };
      break;
    }

    case '01071': { // Dark Knowledge
      if (!exhaustCharacter(state, inst.instanceId)) return;
      const enemiesWithShadows = getEngagedEnemies(state).filter((e) =>
        e.shadowCards.some((sid) => state.cards[sid]?.faceDown)
      );
      if (enemiesWithShadows.length === 0) return;
      const enemy = enemiesWithShadows[0];
      const sid = enemy.shadowCards.find((id) => state.cards[id]?.faceDown);
      if (sid) {
        const scDef = state.catalog[state.cards[sid].cardCode];
        appendLog(
          state,
          `Dark Knowledge reveals shadow card on ${state.catalog[enemy.cardCode].name}: ${scDef.name} — ${scDef.shadowText || 'No Shadow effect'}.`,
          'shadow'
        );
      }
      break;
    }

    case '01072': { // Self Preservation
      if (!exhaustCharacter(state, inst.instanceId) || !inst.attachedToId) return;
      heal(state, inst.attachedToId, 2, 'Self Preservation');
      break;
    }

    default:
      resolveUniversalEncounterAction(state, playerId, instanceId);
      break;
  }
}

/**
 * Triggers enter-play Responses for Allies (Son of Arnor, Snowbourn Scout, Longbeard Orc Slayer,
 * Erebor Hammersmith, Miner of the Iron Hills, Gandalf).
 */
export function onCardEnteredPlay(
  state: GameState,
  playerId: string,
  inst: CardInstance,
  fromHand: boolean
): void {
  const def = state.catalog[inst.cardCode];
  if (!def) return;

  switch (def.code) {
    case '01015': { // Son of Arnor: staging area OR engaged with another player (FAQ p.4)
      const eligibleEnemies = getAllEnemiesInPlay(state).filter(
        (e) =>
          (e.zone === 'staging' || (e.zone === 'engaged' && e.engagedPlayerId !== playerId)) &&
          !isImmuneToPlayerCardEffects(state, e.instanceId)
      );
      if (eligibleEnemies.length > 0) {
        openTargetChoice(
          state,
          playerId,
          def.code,
          'Son of Arnor — Engage Enemy',
          'Response (Optional): Choose an enemy in the staging area or engaged with another player to engage you.',
          eligibleEnemies,
          'son_of_arnor_engage',
          true
        );
      }
      break;
    }

    case '01016': { // Snowbourn Scout
      const locs = getAllLocationsInPlay(state).filter(
        (l) => !isImmuneToPlayerCardEffects(state, l.instanceId)
      );
      if (locs.length > 0) {
        openTargetChoice(
          state,
          playerId,
          def.code,
          'Snowbourn Scout — +1 Progress',
          'Response: Choose a location to place 1 progress token on.',
          locs,
          'snowbourn_progress',
          false
        );
      }
      break;
    }

    case '01018': { // Longbeard Orc Slayer
      const orcs = getAllEnemiesInPlay(state).filter((e) =>
        getEffectiveStats(state, e.instanceId).traits.some((t) => t.toLowerCase() === 'orc')
      );
      if (orcs.length > 0) {
        appendLog(state, `Longbeard Orc Slayer deals 1 damage to ${orcs.length} Orc enemy/enemies!`, 'combat');
        for (const orc of orcs) {
          dealDamage(state, orc.instanceId, 1, 'Longbeard Orc Slayer', undefined, {
            fromPlayerCardEffect: true,
          });
        }
      }
      break;
    }

    case '01059': { // Erebor Hammersmith
      if (!fromHand) break;
      const attachmentsInDiscard = Object.values(state.cards).filter(
        (c) => c.zone === 'discard' && state.catalog[c.cardCode]?.type === 'Attachment'
      );
      if (attachmentsInDiscard.length > 0) {
        state.pendingChoice = {
          id: nextId(state, 'choice'),
          playerId,
          type: 'select_option',
          title: 'Erebor Hammersmith',
          prompt: "Response (Optional): Return an Attachment from a discard pile to its owner's hand.",
          options: attachmentsInDiscard.map((a) => ({
            id: a.instanceId,
            label: state.catalog[a.cardCode].name,
            description: `Owner: ${state.players[a.ownerId]?.name ?? a.ownerId}`,
            cardCode: a.cardCode,
          })),
          minSelect: 0,
          maxSelect: 1,
          canCancel: true,
          sourceCardCode: def.code,
          effectKind: 'return_to_owner_hand',
        };
      }
      break;
    }

    case '01061': { // Miner of the Iron Hills
      const conditions = Object.values(state.cards).filter(
        (c) =>
          (c.zone === 'play' || c.zone === 'staging' || c.zone === 'activeLocation' || c.zone === 'engaged') &&
          c.attachedToId !== null &&
          getEffectiveStats(state, c.instanceId).traits.some((t) => t.toLowerCase() === 'condition')
      );
      if (conditions.length > 0) {
        openTargetChoice(
          state,
          playerId,
          def.code,
          'Miner of the Iron Hills',
          'Response: Choose 1 Condition attachment in play to discard.',
          conditions,
          'discard_condition',
          false
        );
      }
      break;
    }

    case '01073': { // Gandalf
      const enemies = getAllEnemiesInPlay(state).filter(
        (e) => !isImmuneToPlayerCardEffects(state, e.instanceId)
      );
      const opts: ChoiceOption[] = [
        {
          id: 'draw',
          label: 'Draw 3 cards',
          description: 'Replenish your hand immediately',
        },
        {
          id: 'damage',
          label: 'Deal 4 damage to 1 enemy in play',
          description: enemies.length > 0 ? `${enemies.length} eligible enemy target(s)` : 'No eligible enemies in play',
          disabled: enemies.length === 0,
        },
        {
          id: 'threat',
          label: 'Reduce your Threat by 5',
          description: `Current Threat: ${state.players[playerId].threat}`,
        },
      ];
      state.pendingChoice = {
        id: nextId(state, 'choice'),
        playerId,
        type: 'select_option',
        title: 'Gandalf Enters Play',
        prompt: "Choose Gandalf's arrival effect:",
        options: opts,
        minSelect: 1,
        maxSelect: 1,
        canCancel: false,
        sourceCardCode: def.code,
        sourceInstanceId: inst.instanceId,
        effectKind: 'gandalf_enter',
      };
      break;
    }

    default:
      break;
  }
}

/**
 * Triggers quest-commit Responses (Aragorn, Théodred, Lórien Guide, Northern Tracker).
 */
export function triggerQuestCommitResponses(
  state: GameState,
  playerId: string,
  committedIds: string[]
): void {
  for (const id of committedIds) {
    const inst = state.cards[id];
    if (!inst) continue;

    // Lórien Guide (01044): +1 progress on active location
    if (inst.cardCode === '01044' && state.activeLocationId) {
      addProgressToLocation(state, state.activeLocationId, 1, 'Lórien Guide', {
        fromPlayerCardEffect: true,
      });
    }

    // Northern Tracker (01045): +1 progress on each location in staging area
    if (inst.cardCode === '01045') {
      const stagingLocs = getStagingLocations(state);
      for (const loc of stagingLocs) {
        addProgressToLocation(state, loc.instanceId, 1, 'Northern Tracker', {
          fromPlayerCardEffect: true,
        });
      }
    }

    // Aragorn (01001): Optional spend 1 res to ready him
    if (inst.cardCode === '01001' && inst.tokens.resources >= 1 && inst.exhausted) {
      state.resolutionQueue.push({
        kind: 'trigger_response_check',
        payload: { trigger: 'aragorn_quest_ready', playerId, instanceId: id },
      });
    }

    // Théodred (01002): Choose a committed hero -> +1 resource
    if (inst.cardCode === '01002') {
      state.resolutionQueue.push({
        kind: 'trigger_response_check',
        payload: { trigger: 'theodred_quest_res', playerId, instanceId: id },
      });
    }
  }
}

/**
 * Forced effects when an enemy engages a player (Forest Spider, Hummerhorns).
 */
export function onEnemyEngaged(
  state: GameState,
  enemyInst: CardInstance,
  playerId: string
): void {
  const def = state.catalog[enemyInst.cardCode];
  if (!def) return;

  if (def.code === '01096') {
    // Forest Spider: +1 ATK until end of round
    applyModifier(state, {
      sourceInstanceId: enemyInst.instanceId,
      sourceName: 'Forest Spider (Ambush)',
      targetInstanceId: enemyInst.instanceId,
      stat: 'attack',
      operation: 'ADD',
      value: 1,
      duration: 'end_of_round',
    });
    appendLog(state, 'Forest Spider gains +1 ATK until the end of the round!', 'warning');
  }

  if (def.code === '01075') {
    // Hummerhorns: Forced — deal 5 damage to a single hero you control
    const heroes = getPlayerHeroesInPlay(state, playerId);
    if (heroes.length === 1) {
      dealDamage(state, heroes[0].instanceId, 5, 'Hummerhorns');
    } else if (heroes.length > 1) {
      openTargetChoice(
        state,
        playerId,
        def.code,
        'Hummerhorns — Forced',
        'Choose 1 Hero you control to suffer 5 damage.',
        heroes,
        'hummerhorns_damage',
        false
      );
    }
    return;
  }

  onUniversalEnemyEngaged(state, enemyInst, playerId);
}

/**
 * Checks whether players can pay the Travel cost for a staging location.
 */
export function canPayTravelCost(state: GameState, locationId: string): boolean {
  const loc = state.cards[locationId];
  if (!loc) return false;
  switch (loc.cardCode) {
    case '01077': // Great Forest Web: each player must exhaust 1 hero
      return getActivePlayers(state).every((pid) =>
        getPlayerHeroesInPlay(state, pid).some((h) => !h.exhausted)
      );
    case '01094': // Necromancer's Pass: first player must discard 2 random cards
      return getPlayerHand(state, state.firstPlayerId).length >= 2;
    default:
      return canPayUniversalTravelCost(state, loc);
  }
}

/**
 * Pays Travel cost and moves Location to Active Location, queuing travel responses.
 */
export function executeTravelToLocation(state: GameState, locationId: string): void {
  const loc = state.cards[locationId];
  const def = loc ? state.catalog[loc.cardCode] : undefined;
  if (!loc || !def) return;

  // Pay travel cost
  if (def.code === '01077') {
    // Great Forest Web: exhaust 1 ready hero per player
    for (const pid of getActivePlayers(state)) {
      const readyHero = getPlayerHeroesInPlay(state, pid).find((h) => !h.exhausted);
      if (readyHero) {
        readyHero.exhausted = true;
        appendLog(
          state,
          `${state.catalog[readyHero.cardCode].name} exhausted to travel to Great Forest Web.`,
          'quest'
        );
      }
    }
  } else if (def.code === '01094') {
    // Necromancer's Pass: first player discards 2 random cards
    const hand = shuffleIds(getPlayerHand(state, state.firstPlayerId).map((c) => c.instanceId));
    for (let i = 0; i < Math.min(2, hand.length); i += 1) {
      const c = state.cards[hand[i]];
      c.zone = 'discard';
      appendLog(
        state,
        `${state.players[state.firstPlayerId].name} randomly discarded ${state.catalog[c.cardCode].name} to travel to Necromancer's Pass.`,
        'warning'
      );
    }
  } else if (def.code === '01078') {
    // Mountains of Mirkwood: reveal top card through full reveal pipeline (Doomed/Surge/Guarded/When Revealed/Cancel)
    state.resolutionQueue.unshift({
      kind: 'reveal_encounter_card',
      payload: { reason: 'Mountains of Mirkwood Travel' },
    });
  }

  // Move to Active Location
  state.stagingAreaIds = state.stagingAreaIds.filter((id) => id !== locationId);
  loc.zone = 'activeLocation';
  state.activeLocationId = locationId;
  appendLog(state, `Traveled to ${def.name} (QP: ${def.questPoints}).`, 'quest');

  // Safe keyword (Ered Mithrin): when a Safe location becomes active, return all engaged enemies to the staging area
  if (hasKeyword(state, locationId, 'Safe')) {
    const engaged = getEngagedEnemies(state);
    for (const enemy of engaged) {
      enemy.zone = 'staging';
      enemy.engagedPlayerId = null;
      if (!state.stagingAreaIds.includes(enemy.instanceId)) {
        state.stagingAreaIds.push(enemy.instanceId);
      }
    }
    if (engaged.length > 0) {
      appendLog(
        state,
        `${def.name} (Safe) returns ${engaged.length} engaged enemy/enemies to the staging area!`,
        'quest'
      );
    }
  }

  // Location Travel Responses
  if (def.code === '01099') {
    // Old Forest Road: first player may ready 1 character
    const exhausted = getPlayerCharactersInPlay(state, state.firstPlayerId).filter(
      (c) => c.exhausted
    );
    if (exhausted.length > 0) {
      state.resolutionQueue.push({
        kind: 'trigger_response_check',
        payload: { trigger: 'old_forest_road', playerId: state.firstPlayerId },
      });
    }
  } else if (def.code === '01100') {
    // Forest Gate: first player may draw 2 cards
    drawCards(state, state.firstPlayerId, 2);
  } else if (!['01077', '01078', '01094', '01099', '01100'].includes(def.code)) {
    executeUniversalTravel(state, loc);
  }

  // Strength of Will (01047) check for any player
  for (const pid of getActivePlayers(state)) {
    const hasStrength = getPlayerHand(state, pid).some((c) => c.cardCode === '01047');
    const hasReadySpirit = getPlayerCharactersInPlay(state, pid).some(
      (c) => !c.exhausted && getEffectiveStats(state, c.instanceId).spheres.includes('Spirit')
    );
    if (hasStrength && hasReadySpirit && canPaySphereResources(state, pid, 'Spirit', 0)) {
      state.resolutionQueue.push({
        kind: 'trigger_response_check',
        payload: { trigger: 'strength_of_will', playerId: pid, locationId },
      });
    }
  }
}

/**
 * Checks if any player can cancel a When Revealed effect with A Test of Will (01050) or Eleanor (01008).
 * Returns true if a cancel PendingChoice was opened.
 */
export function checkWhenRevealedCancel(
  state: GameState,
  encounterInst: CardInstance,
  restrictedPlayerId?: string
): boolean {
  const def = state.catalog[encounterInst.cardCode];
  if (!def || !/When Revealed:/i.test(def.text)) return false;
  if (
    getScenarioPhaseRules(state).cannotCancelEncounterEffects ||
    /cannot be canceled/i.test(def.text)
  ) {
    return false;
  }

  const eligiblePids = restrictedPlayerId
    ? [restrictedPlayerId].filter((p) => !state.players[p]?.eliminated)
    : getActivePlayers(state);

  for (const pid of eligiblePids) {
    const testOfWill = getPlayerHand(state, pid).find((c) => c.cardCode === '01050');
    const canPlayToW = testOfWill && canPayForCard(state, pid, '01050');

    const eleanor =
      def.type === 'Treachery'
        ? getPlayerHeroesInPlay(state, pid).find((h) => h.cardCode === '01008' && !h.exhausted)
        : undefined;

    if (canPlayToW || eleanor) {
      const options: ChoiceOption[] = [];
      if (canPlayToW && testOfWill) {
        options.push({
          id: `tow:${testOfWill.instanceId}`,
          label: 'Play A Test of Will (1 Spirit)',
          description: `Cancel the "When Revealed" effect of ${def.name}.`,
          cardCode: '01050',
        });
      }
      if (eleanor) {
        options.push({
          id: `eleanor:${eleanor.instanceId}`,
          label: 'Exhaust Eleanor',
          description: `Cancel ${def.name}, discard it, and reveal a replacement encounter card.`,
          cardCode: '01008',
        });
      }
      options.push({
        id: 'decline',
        label: `Let "${def.name}" resolve`,
        description: def.text,
      });

      state.pendingChoice = {
        id: nextId(state, 'choice'),
        playerId: pid,
        type: 'confirm_response',
        title: `Cancel "${def.name}"?`,
        prompt: `${def.name} was just revealed: "${def.text}"`,
        options,
        minSelect: 1,
        maxSelect: 1,
        canCancel: false,
        sourceCardCode: def.code,
        effectKind: 'cancel_when_revealed',
        effectPayload: { encounterInstanceId: encounterInst.instanceId },
      };
      return true;
    }
  }
  return false;
}

/**
 * Resolves the scripted "When Revealed:" effect of an encounter card.
 */
export function resolveWhenRevealedEffect(
  state: GameState,
  encounterInst: CardInstance
): void {
  const def = state.catalog[encounterInst.cardCode];
  if (!def) return;

  switch (def.code) {
    case '01074': { // King Spider: each player exhausts 1 character
      for (const pid of getActivePlayers(state)) {
        const ready = getPlayerCharactersInPlay(state, pid).filter((c) => !c.exhausted);
        if (ready.length > 0) {
          state.resolutionQueue.unshift({
            kind: 'trigger_response_check',
            payload: { trigger: 'king_spider_exhaust', playerId: pid },
          });
        }
      }
      break;
    }

    case '01076': { // Ungoliant's Spawn: each committed char gets -1 WP this phase
      applyModifier(state, {
        sourceInstanceId: encounterInst.instanceId,
        sourceName: "Ungoliant's Spawn",
        targetFilter: { cardTypes: ['Hero', 'Ally'], zone: 'play', committedToQuest: true },
        stat: 'willpower',
        operation: 'ADD',
        value: -1,
        duration: 'end_of_phase',
      });
      appendLog(
        state,
        "Ungoliant's Spawn: All questing characters get -1 Willpower until end of phase!",
        'warning'
      );
      break;
    }

    case '01079': { // Eyes of the Forest: each player discards all Event cards in hand
      for (const pid of getActivePlayers(state)) {
        const events = getPlayerHand(state, pid).filter(
          (c) => state.catalog[c.cardCode]?.type === 'Event'
        );
        for (const ev of events) {
          ev.zone = 'discard';
        }
        if (events.length > 0) {
          appendLog(
            state,
            `Eyes of the Forest forces ${state.players[pid].name} to discard ${events.length} Event card${events.length > 1 ? 's' : ''}!`,
            'warning'
          );
        }
      }
      break;
    }

    case '01080': { // Caught in a Web: player with highest threat attaches to a hero
      const active = getActivePlayers(state);
      if (active.length === 0) break;
      const highestPid = [...active].sort(
        (a, b) => state.players[b].threat - state.players[a].threat
      )[0];
      const heroes = getPlayerHeroesInPlay(state, highestPid);
      if (heroes.length === 1) {
        attachCaughtInWeb(state, encounterInst, heroes[0]);
      } else if (heroes.length > 1) {
        openTargetChoice(
          state,
          highestPid,
          def.code,
          'Caught in a Web',
          'Attach Caught in a Web to one of your Heroes.',
          heroes,
          'caught_in_web_attach',
          false,
          { webInstanceId: encounterInst.instanceId }
        );
      }
      break;
    }

    case '01089': { // Dol Guldur Orcs: first player chooses 1 questing char -> 2 dmg
      const questing = getAllCharactersInPlay(state).filter((c) => c.committedToQuest);
      if (questing.length === 1) {
        dealDamage(state, questing[0].instanceId, 2, 'Dol Guldur Orcs');
      } else if (questing.length > 1) {
        openTargetChoice(
          state,
          state.firstPlayerId,
          def.code,
          'Dol Guldur Orcs — When Revealed',
          'Choose 1 questing character to suffer 2 damage.',
          questing,
          'dol_guldur_orcs_dmg',
          false
        );
      }
      break;
    }

    case '01092': { // Driven by Shadow: +1 Threat to each staging card, else gains Surge
      if (state.stagingAreaIds.length === 0) {
        appendLog(state, 'Staging area is empty — Driven by Shadow gains Surge!', 'warning');
        state.resolutionQueue.unshift({
          kind: 'reveal_encounter_card',
          payload: { reason: 'Surge (Driven by Shadow)' },
        });
      } else {
        for (const sid of state.stagingAreaIds) {
          applyModifier(state, {
            sourceInstanceId: encounterInst.instanceId,
            sourceName: 'Driven by Shadow',
            targetInstanceId: sid,
            stat: 'threat',
            operation: 'ADD',
            value: 1,
            duration: 'end_of_phase',
          });
        }
        appendLog(
          state,
          'Driven by Shadow: Every card in the staging area gets +1 Threat until end of phase!',
          'warning'
        );
      }
      break;
    }

    case '01093': { // The Necromancer's Reach: 1 damage to each exhausted character
      const exhausted = getAllCharactersInPlay(state).filter((c) => c.exhausted);
      appendLog(
        state,
        `The Necromancer's Reach deals 1 damage to ${exhausted.length} exhausted character${exhausted.length !== 1 ? 's' : ''}!`,
        'warning'
      );
      for (const ch of exhausted) {
        dealDamage(state, ch.instanceId, 1, "The Necromancer's Reach");
      }
      break;
    }

    case '01098': { // Black Forest Bats: each player removes 1 questing char from quest
      for (const pid of getActivePlayers(state)) {
        const committed = getPlayerCharactersInPlay(state, pid).filter((c) => c.committedToQuest);
        if (committed.length === 1) {
          committed[0].committedToQuest = false;
          appendLog(
            state,
            `Black Forest Bats removed ${state.catalog[committed[0].cardCode].name} from the quest.`,
            'warning'
          );
        } else if (committed.length > 1) {
          state.resolutionQueue.unshift({
            kind: 'trigger_response_check',
            payload: { trigger: 'black_forest_bats', playerId: pid },
          });
        }
      }
      break;
    }

    default: {
      resolveUniversalWhenRevealed(state, encounterInst);
      break;
    }
  }
}

function attachCaughtInWeb(
  state: GameState,
  webInst: CardInstance,
  heroInst: CardInstance
): void {
  state.encounterDiscardIds = state.encounterDiscardIds.filter((id) => id !== webInst.instanceId);
  webInst.zone = 'play';
  webInst.attachedToId = heroInst.instanceId;
  webInst.controllerId = 'encounter';
  webInst.conditionFromEncounter = true;
  appendLog(
    state,
    `Caught in a Web attached to ${state.catalog[heroInst.cardCode].name}!`,
    'warning'
  );
}

/**
 * Checks if Hasty Stroke (01048) can cancel a Shadow effect.
 */
export function checkShadowCancel(
  state: GameState,
  shadowInst: CardInstance,
  enemyId: string
): boolean {
  const def = state.catalog[shadowInst.cardCode];
  if (!def?.shadowText) return false;

  for (const pid of getActivePlayers(state)) {
    const hasty = getPlayerHand(state, pid).find((c) => c.cardCode === '01048');
    if (hasty && canPayForCard(state, pid, '01048')) {
      state.pendingChoice = {
        id: nextId(state, 'choice'),
        playerId: pid,
        type: 'confirm_response',
        title: `Cancel Shadow Effect?`,
        prompt: `${def.name} Shadow triggered: "${def.shadowText}"`,
        options: [
          {
            id: `hasty:${hasty.instanceId}`,
            label: 'Play Hasty Stroke (1 Spirit)',
            description: 'Cancel this shadow effect immediately.',
            cardCode: '01048',
          },
          {
            id: 'decline',
            label: 'Resolve Shadow Effect',
            description: def.shadowText,
          },
        ],
        minSelect: 1,
        maxSelect: 1,
        canCancel: false,
        sourceCardCode: def.code,
        effectKind: 'cancel_shadow',
        effectPayload: { shadowInstanceId: shadowInst.instanceId, enemyId },
      };
      return true;
    }
  }
  return false;
}

/**
 * Resolves a Shadow effect during Enemy Attack resolution.
 */
export function resolveShadowEffect(
  state: GameState,
  shadowInst: CardInstance,
  enemyId: string
): void {
  const def = state.catalog[shadowInst.cardCode];
  if (!def?.shadowText) return;
  state.combat.hadResolvedShadow = true;
  const defendingPid = state.combat.currentDefendingPlayerId ?? state.firstPlayerId;
  const undefended = state.combat.undefended;

  appendLog(state, `Shadow triggered (${def.name}): ${def.shadowText}`, 'shadow');

  switch (def.code) {
    case '01074': { // King Spider: exhaust 1 char (2 if undefended)
      const count = undefended ? 2 : 1;
      const ready = getPlayerCharactersInPlay(state, defendingPid).filter((c) => !c.exhausted);
      const toExhaust = Math.min(count, ready.length);
      for (let i = 0; i < toExhaust; i += 1) {
        ready[i].exhausted = true;
        appendLog(
          state,
          `King Spider Shadow exhausted ${state.catalog[ready[i].cardCode].name}.`,
          'shadow'
        );
      }
      break;
    }

    case '01075': { // Hummerhorns: 1 dmg to each char controlled by defending player (2 if undefended)
      const dmg = undefended ? 2 : 1;
      const chars = getPlayerCharactersInPlay(state, defendingPid);
      for (const ch of chars) {
        dealDamage(state, ch.instanceId, dmg, 'Hummerhorns Shadow');
      }
      break;
    }

    case '01076': { // Ungoliant's Spawn: +4 threat (+8 if undefended)
      modifyThreat(state, defendingPid, undefended ? 8 : 4, "Ungoliant's Spawn Shadow");
      break;
    }

    case '01089': { // Dol Guldur Orcs: +1 ATK (+3 if undefended)
      applyModifier(state, {
        sourceInstanceId: shadowInst.instanceId,
        sourceName: 'Dol Guldur Orcs Shadow',
        targetInstanceId: enemyId,
        stat: 'attack',
        operation: 'ADD',
        value: undefended ? 3 : 1,
        duration: 'end_of_attack',
      });
      break;
    }

    case '01092': { // Driven by Shadow: discard 1 attachment on defender (all if undefended)
      if (undefended) {
        const playerAtts = Object.values(state.cards).filter(
          (c) => c.zone === 'play' && c.controllerId === defendingPid && c.attachedToId !== null && !c.conditionFromEncounter
        );
        for (const a of playerAtts) {
          discardCardFromPlay(state, a.instanceId, 'shadow');
        }
        if (playerAtts.length > 0) {
          appendLog(state, `Driven by Shadow discarded ${playerAtts.length} attachment(s)!`, 'shadow');
        }
      } else {
        // FAQ p.10: CAN discard Caught in a Web on the defending character (does not require player control)
        const defId = state.combat.currentDefenderIds[0];
        if (defId) {
          const atts = getAttachmentsOn(state, defId);
          if (atts.length === 1) {
            discardCardFromPlay(state, atts[0].instanceId, 'shadow');
            appendLog(
              state,
              `Driven by Shadow discarded ${state.catalog[atts[0].cardCode].name} from defender.`,
              'shadow'
            );
          } else if (atts.length > 1) {
            openTargetChoice(
              state,
              defendingPid,
              def.code,
              'Driven by Shadow',
              'Choose 1 attachment on the defending character to discard.',
              atts,
              'discard_attachment_target',
              false
            );
          }
        }
      }
      break;
    }

    case '01096': { // Forest Spider: discard 1 attachment you control
      const playerAtts = Object.values(state.cards).filter(
        (c) => c.zone === 'play' && c.controllerId === defendingPid && c.attachedToId !== null && !c.conditionFromEncounter
      );
      if (playerAtts.length === 1) {
        discardCardFromPlay(state, playerAtts[0].instanceId, 'shadow');
        appendLog(state, `Forest Spider Shadow discarded ${state.catalog[playerAtts[0].cardCode].name}.`, 'shadow');
      } else if (playerAtts.length > 1) {
        openTargetChoice(
          state,
          defendingPid,
          def.code,
          'Forest Spider Shadow',
          'Choose 1 Attachment you control to discard.',
          playerAtts,
          'discard_attachment_target',
          false
        );
      }
      break;
    }

    case '01097': { // East Bight Patrol: +1 ATK (+3 threat if undefended)
      applyModifier(state, {
        sourceInstanceId: shadowInst.instanceId,
        sourceName: 'East Bight Patrol Shadow',
        targetInstanceId: enemyId,
        stat: 'attack',
        operation: 'ADD',
        value: 1,
        duration: 'end_of_attack',
      });
      if (undefended) {
        modifyThreat(state, defendingPid, 3, 'East Bight Patrol Shadow');
      }
      break;
    }

    default: {
      resolveUniversalShadowEffect(state, shadowInst, enemyId);
      break;
    }
  }
}

/**
 * Processes queued response checks from state.resolutionQueue.
 * Returns true if a PendingChoice was opened.
 */
export function processQueuedResponseCheck(
  state: GameState,
  payload: Record<string, unknown>
): boolean {
  const trigger = String(payload.trigger ?? '');
  const playerId = String(payload.playerId ?? state.firstPlayerId);

  switch (trigger) {
    case 'aragorn_quest_ready': {
      const id = String(payload.instanceId);
      const aragorn = state.cards[id];
      if (!aragorn || !aragorn.exhausted || aragorn.tokens.resources < 1) return false;
      state.pendingChoice = {
        id: nextId(state, 'choice'),
        playerId,
        type: 'confirm_response',
        title: 'Aragorn Response',
        prompt: 'Spend 1 resource from Aragorn to ready him?',
        options: [
          { id: 'yes', label: 'Spend 1 Resource — Ready Aragorn', cardCode: '01001' },
          { id: 'no', label: 'Keep Exhausted' },
        ],
        minSelect: 1,
        maxSelect: 1,
        canCancel: false,
        sourceCardCode: '01001',
        sourceInstanceId: id,
        effectKind: 'aragorn_ready_confirm',
      };
      return true;
    }

    case 'theodred_quest_res': {
      const committedHeroes = getAllCharactersInPlay(state).filter(
        (c) => c.committedToQuest && state.catalog[c.cardCode]?.type === 'Hero'
      );
      if (committedHeroes.length === 0) return false;
      if (committedHeroes.length === 1) {
        addResources(state, committedHeroes[0].instanceId, 1, 'Théodred');
        return false;
      }
      openTargetChoice(
        state,
        playerId,
        '01002',
        'Théodred Response',
        'Choose a Hero committed to the quest to gain 1 resource.',
        committedHeroes,
        'theodred_add_res',
        false
      );
      return true;
    }

    case 'king_spider_exhaust': {
      const ready = getPlayerCharactersInPlay(state, playerId).filter((c) => !c.exhausted);
      if (ready.length === 0) return false;
      if (ready.length === 1) {
        ready[0].exhausted = true;
        appendLog(state, `King Spider exhausted ${state.catalog[ready[0].cardCode].name}.`, 'warning');
        return false;
      }
      openTargetChoice(
        state,
        playerId,
        '01074',
        'King Spider — When Revealed',
        `${state.players[playerId].name}: Choose 1 ready character to exhaust.`,
        ready,
        'exhaust_target',
        false
      );
      return true;
    }

    case 'black_forest_bats': {
      const committed = getPlayerCharactersInPlay(state, playerId).filter((c) => c.committedToQuest);
      if (committed.length === 0) return false;
      openTargetChoice(
        state,
        playerId,
        '01098',
        'Black Forest Bats — When Revealed',
        `${state.players[playerId].name}: Choose 1 questing character to remove from the quest.`,
        committed,
        'remove_from_quest',
        false
      );
      return true;
    }

    case 'old_forest_road': {
      const exhausted = getPlayerCharactersInPlay(state, playerId).filter((c) => c.exhausted);
      if (exhausted.length === 0) return false;
      openTargetChoice(
        state,
        playerId,
        '01099',
        'Old Forest Road Response',
        'Optional: Choose 1 exhausted character you control to ready.',
        exhausted,
        'ready_target',
        true
      );
      return true;
    }

    case 'strength_of_will': {
      const locId = String(payload.locationId);
      const loc = state.cards[locId];
      const card = getPlayerHand(state, playerId).find((c) => c.cardCode === '01047');
      const readySpirit = getPlayerCharactersInPlay(state, playerId).filter(
        (c) => !c.exhausted && getEffectiveStats(state, c.instanceId).spheres.includes('Spirit')
      );
      if (!loc || loc.zone !== 'activeLocation' || !card || readySpirit.length === 0) return false;
      state.pendingChoice = {
        id: nextId(state, 'choice'),
        playerId,
        type: 'confirm_response',
        title: 'Strength of Will Response',
        prompt: `Play Strength of Will (0 Spirit, exhaust a Spirit character) to place 2 progress on ${state.catalog[loc.cardCode].name}?`,
        options: [
          ...readySpirit.map((ch) => ({
            id: `use:${card.instanceId}:${ch.instanceId}`,
            label: `Exhaust ${state.catalog[ch.cardCode].name} (+2 Progress)`,
            cardCode: ch.cardCode,
          })),
          { id: 'decline', label: 'Decline' },
        ],
        minSelect: 1,
        maxSelect: 1,
        canCancel: false,
        sourceCardCode: '01047',
        effectKind: 'strength_of_will_confirm',
        effectPayload: { locationId: locId },
      };
      return true;
    }

    case 'mountains_explored': {
      const deckCards = Object.values(state.cards)
        .filter((c) => c.ownerId === playerId && c.zone === 'deck')
        .slice(0, 5);
      if (deckCards.length === 0) return false;
      state.pendingChoice = {
        id: nextId(state, 'choice'),
        playerId,
        type: 'select_option',
        title: 'Mountains of Mirkwood Explored!',
        prompt: `${state.players[playerId].name}: Search the top 5 cards of your deck and add 1 card to your hand.`,
        options: deckCards.map((c) => ({
          id: c.instanceId,
          label: state.catalog[c.cardCode].name,
          description: `${state.catalog[c.cardCode].sphere} ${state.catalog[c.cardCode].type} (Cost ${state.catalog[c.cardCode].cost ?? '-'})`,
          cardCode: c.cardCode,
        })),
        minSelect: 0,
        maxSelect: 1,
        canCancel: true,
        sourceCardCode: '01078',
        effectKind: 'mountains_search_pick',
      };
      return true;
    }

    case 'ally_left_play': {
      // Check Valiant Sacrifice (01024) for any player
      for (const pid of getActivePlayers(state)) {
        const vs = getPlayerHand(state, pid).find((c) => c.cardCode === '01024');
        if (vs && canPayForCard(state, pid, '01024')) {
          state.pendingChoice = {
            id: nextId(state, 'choice'),
            playerId: pid,
            type: 'confirm_response',
            title: 'Valiant Sacrifice Response',
            prompt: `An ally left play. Play Valiant Sacrifice (1 Leadership) so ${state.players[playerId].name} draws 2 cards?`,
            options: [
              { id: `play:${vs.instanceId}`, label: 'Play Valiant Sacrifice (Draw 2)', cardCode: '01024' },
              { id: 'decline', label: 'Decline' },
            ],
            minSelect: 1,
            maxSelect: 1,
            canCancel: false,
            sourceCardCode: '01024',
            effectKind: 'valiant_sacrifice_confirm',
            effectPayload: { allyOwnerId: playerId },
          };
          return true;
        }
      }
      return false;
    }

    case 'dwarf_hero_left_play': {
      const brok = getPlayerHand(state, playerId).find((c) => c.cardCode === '01019');
      if (!brok) return false;
      state.pendingChoice = {
        id: nextId(state, 'choice'),
        playerId,
        type: 'confirm_response',
        title: 'Brok Ironfist Response',
        prompt: 'A Dwarf Hero left play! Put Brok Ironfist into play from your hand for FREE?',
        options: [
          { id: `play:${brok.instanceId}`, label: 'Put Brok Ironfist into Play (Free)', cardCode: '01019' },
          { id: 'decline', label: 'Keep in Hand' },
        ],
        minSelect: 1,
        maxSelect: 1,
        canCancel: false,
        sourceCardCode: '01019',
        effectKind: 'brok_ironfist_confirm',
      };
      return true;
    }

    case 'swift_strike_check': {
      const enemyId = String(payload.enemyId);
      const enemy = state.cards[enemyId];
      if (!enemy || enemy.zone !== 'engaged') return false;
      for (const pid of getActivePlayers(state)) {
        const ss = getPlayerHand(state, pid).find((c) => c.cardCode === '01037');
        if (ss && canPayForCard(state, pid, '01037')) {
          state.pendingChoice = {
            id: nextId(state, 'choice'),
            playerId: pid,
            type: 'confirm_response',
            title: 'Swift Strike Response',
            prompt: `Play Swift Strike (2 Tactics) to deal 2 damage to attacking ${state.catalog[enemy.cardCode].name}?`,
            options: [
              { id: `play:${ss.instanceId}`, label: 'Play Swift Strike (2 Damage)', cardCode: '01037' },
              { id: 'decline', label: 'Decline' },
            ],
            minSelect: 1,
            maxSelect: 1,
            canCancel: false,
            sourceCardCode: '01037',
            effectKind: 'swift_strike_confirm',
            effectPayload: { enemyId },
          };
          return true;
        }
      }
      return false;
    }

    case 'stage_3a_spider_search': {
      const spiders = [
        ...state.encounterDeckIds,
        ...state.encounterDiscardIds,
      ]
        .map((id) => state.cards[id])
        .filter(
          (c): c is CardInstance =>
            Boolean(c) &&
            state.catalog[c.cardCode]?.traits.some((t) => t.toLowerCase() === 'spider')
        );
      if (spiders.length === 0) return false;
      // Deduplicate by cardCode in options while keeping instanceId
      const seen = new Set<string>();
      const uniqueSpiders = spiders.filter((s) => {
        if (seen.has(s.cardCode)) return false;
        seen.add(s.cardCode);
        return true;
      });
      state.pendingChoice = {
        id: nextId(state, 'choice'),
        playerId,
        type: 'select_option',
        title: "Stage 3B — Don't Leave the Path!",
        prompt: `${state.players[playerId].name}: Search the encounter deck & discard pile for 1 Spider to add to the staging area (find Ungoliant's Spawn to win!).`,
        options: uniqueSpiders.map((s) => {
          const d = state.catalog[s.cardCode];
          return {
            id: s.instanceId,
            label: d.name,
            description: `Threat ${d.threat} · Eng ${d.engagementCost} · ATK ${d.attack} / DEF ${d.defense} / HP ${d.hitPoints}`,
            cardCode: d.code,
          };
        }),
        minSelect: 1,
        maxSelect: 1,
        canCancel: false,
        sourceCardCode: '01121a',
        effectKind: 'stage_3a_pick_spider',
      };
      return true;
    }

    default:
      return false;
  }
}

/**
 * Resolves user selection for a card-script PendingChoice.
 */
export function resolveCardChoice(
  state: GameState,
  choice: PendingChoice,
  selectedOptionIds: string[],
  cancelled?: boolean
): void {
  const firstSel = selectedOptionIds[0];
  const playerId = choice.playerId;

  if (cancelled || !firstSel) {
    if (choice.effectKind === 'mountains_search_pick') {
      appendLog(state, `${state.players[playerId].name} declined Mountains of Mirkwood search.`, 'info');
    }
    return;
  }

  switch (choice.effectKind) {
    case 'ready_target': {
      readyCharacter(state, firstSel);
      appendLog(state, `Readied ${state.catalog[state.cards[firstSel].cardCode].name}.`, 'action');
      break;
    }

    case 'exhaust_target': {
      exhaustCharacter(state, firstSel);
      appendLog(state, `Exhausted ${state.catalog[state.cards[firstSel].cardCode].name}.`, 'warning');
      break;
    }

    case 'remove_from_quest': {
      const c = state.cards[firstSel];
      if (c) {
        c.committedToQuest = false;
        appendLog(state, `Removed ${state.catalog[c.cardCode].name} from the quest.`, 'warning');
      }
      break;
    }

    case 'common_cause_exhaust': {
      exhaustCharacter(state, firstSel);
      const otherExhaustedHeroes = getAllCharactersInPlay(state).filter(
        (c) =>
          c.instanceId !== firstSel &&
          state.catalog[c.cardCode]?.type === 'Hero' &&
          c.exhausted
      );
      if (otherExhaustedHeroes.length > 0) {
        openTargetChoice(
          state,
          playerId,
          '01021',
          'Common Cause (Step 2)',
          'Choose a different exhausted Hero to ready.',
          otherExhaustedHeroes,
          'ready_target',
          false
        );
      }
      break;
    }

    case 'sneak_attack_ally': {
      const ally = state.cards[firstSel];
      if (ally) {
        ally.zone = 'play';
        ally.controllerId = playerId;
        ally.exhausted = false;
        ally.roundEnteredPlay = state.round;
        ally.sneakAttackReturnToHand = true;
        appendLog(state, `Sneak Attack puts ${state.catalog[ally.cardCode].name} into play!`, 'action');
        onCardEnteredPlay(state, playerId, ally, false);
      }
      break;
    }

    case 'blade_mastery': {
      applyModifier(state, {
        sourceInstanceId: choice.sourceInstanceId ?? '01032',
        sourceName: 'Blade Mastery',
        targetInstanceId: firstSel,
        stat: 'attack',
        operation: 'ADD',
        value: 1,
        duration: 'end_of_phase',
      });
      applyModifier(state, {
        sourceInstanceId: choice.sourceInstanceId ?? '01032',
        sourceName: 'Blade Mastery',
        targetInstanceId: firstSel,
        stat: 'defense',
        operation: 'ADD',
        value: 1,
        duration: 'end_of_phase',
      });
      appendLog(
        state,
        `Blade Mastery gives ${state.catalog[state.cards[firstSel].cardCode].name} +1 ATK / +1 DEF this phase.`,
        'combat'
      );
      break;
    }

    case 'rain_of_arrows_exhaust': {
      exhaustCharacter(state, firstSel);
      openPlayerChoice(
        state,
        playerId,
        '01033',
        'Rain of Arrows (Step 2)',
        'Choose a player. Deal 1 damage to each enemy engaged with that player.',
        'rain_of_arrows_player'
      );
      break;
    }

    case 'rain_of_arrows_player': {
      const enemies = getEngagedEnemies(state, firstSel);
      appendLog(
        state,
        `Rain of Arrows deals 1 damage to ${enemies.length} enemy/enemies engaged with ${state.players[firstSel].name}!`,
        'combat'
      );
      for (const e of enemies) {
        dealDamage(state, e.instanceId, 1, 'Rain of Arrows', undefined, {
          fromPlayerCardEffect: true,
        });
      }
      break;
    }

    case 'feint_target': {
      applyModifier(state, {
        sourceInstanceId: '01034',
        sourceName: 'Feint',
        targetInstanceId: firstSel,
        stat: 'cannotAttack',
        operation: 'FLAG',
        value: true,
        duration: 'end_of_phase',
      });
      state.combat.enemiesRemainingToAttack = state.combat.enemiesRemainingToAttack.filter(
        (id) => id !== firstSel
      );
      appendLog(
        state,
        `Feint prevents ${state.catalog[state.cards[firstSel].cardCode].name} from attacking this phase!`,
        'combat'
      );
      break;
    }

    case 'quick_strike_attacker': {
      exhaustCharacter(state, firstSel);
      const attacker = state.cards[firstSel];
      const isRanged = hasKeyword(state, firstSel, 'Ranged');
      const eligibleEnemies = [
        ...(isRanged ? getEngagedEnemies(state) : getEngagedEnemies(state, playerId)),
        ...(attacker?.cardCode === '01009' ? getStagingEnemies(state) : []),
      ];
      if (eligibleEnemies.length === 0) break;
      openTargetChoice(
        state,
        playerId,
        '01035',
        'Quick Strike (Step 2)',
        'Choose an eligible enemy to attack immediately.',
        eligibleEnemies,
        'quick_strike_resolve',
        false,
        { attackerId: firstSel }
      );
      break;
    }

    case 'quick_strike_resolve': {
      const attackerId = String(choice.effectPayload?.attackerId ?? '');
      const attacker = state.cards[attackerId];
      const enemy = state.cards[firstSel];
      if (!attacker || !enemy) break;
      const atkVal = getEffectiveStats(state, attackerId, { attackingEnemyId: firstSel }).attack;
      const defVal = getEffectiveStats(state, firstSel).defense;
      const dmg = Math.max(0, atkVal - defVal);
      appendLog(
        state,
        `Quick Strike! ${state.catalog[attacker.cardCode].name} (ATK ${atkVal}) strikes ${state.catalog[enemy.cardCode].name} (DEF ${defVal}) for ${dmg} damage!`,
        'combat'
      );
      if (dmg > 0) {
        dealDamage(state, firstSel, dmg, state.catalog[attacker.cardCode].name, [attackerId]);
      }
      break;
    }

    case 'thicket_of_spears': {
      const enemies = getEngagedEnemies(state, firstSel);
      for (const e of enemies) {
        applyModifier(state, {
          sourceInstanceId: '01036',
          sourceName: 'Thicket of Spears',
          targetInstanceId: e.instanceId,
          stat: 'cannotAttack',
          operation: 'FLAG',
          value: true,
          duration: 'end_of_phase',
        });
        state.combat.enemiesRemainingToAttack = state.combat.enemiesRemainingToAttack.filter(
          (id) => id !== e.instanceId
        );
      }
      appendLog(
        state,
        `Thicket of Spears stops all enemies engaged with ${state.players[firstSel].name} from attacking this phase!`,
        'combat'
      );
      break;
    }

    case 'stand_together': {
      state.players[firstSel].multiDefendThisPhase = true;
      appendLog(
        state,
        `Stand Together: ${state.players[firstSel].name} may declare multiple defenders per attack this phase!`,
        'combat'
      );
      break;
    }

    case 'galadhrims_greeting': {
      if (firstSel === 'all') {
        for (const pid of getActivePlayers(state)) {
          modifyThreat(state, pid, -2, "The Galadhrim's Greeting");
        }
      } else {
        const pid = firstSel.replace('single:', '');
        modifyThreat(state, pid, -6, "The Galadhrim's Greeting");
      }
      break;
    }

    case 'will_of_the_west': {
      // Official FAQ p.7: Dead Heroes are never shuffled back into the player deck
      const disc = getPlayerDiscard(state, firstSel).filter(
        (c) => state.catalog[c.cardCode]?.type !== 'Hero'
      );
      for (const c of disc) {
        c.zone = 'deck';
        c.faceDown = true;
      }
      appendLog(
        state,
        `Will of the West shuffles ${disc.length} cards from ${state.players[firstSel].name}'s discard pile back into their deck.`,
        'action'
      );
      break;
    }

    case 'stand_and_fight': {
      const ally = state.cards[firstSel];
      const def = ally ? state.catalog[ally.cardCode] : undefined;
      if (!ally || !def) break;
      const cost = typeof def.cost === 'number' ? def.cost : 0;
      if (spendResourcesFromMatchingHeroes(state, playerId, 'Spirit', cost)) {
        ally.zone = 'play';
        ally.controllerId = playerId;
        ally.exhausted = false;
        ally.roundEnteredPlay = state.round;
        appendLog(state, `Stand and Fight returns ${def.name} to play under ${state.players[playerId].name}'s control!`, 'action');
        onCardEnteredPlay(state, playerId, ally, false);
      }
      break;
    }

    case 'light_in_the_dark': {
      const e = state.cards[firstSel];
      if (e) {
        e.zone = 'staging';
        e.engagedPlayerId = null;
        if (!state.stagingAreaIds.includes(e.instanceId)) {
          state.stagingAreaIds.push(e.instanceId);
        }
        appendLog(state, `A Light in the Dark returns ${state.catalog[e.cardCode].name} to the staging area.`, 'action');
      }
      break;
    }

    case 'return_to_hand': {
      const c = state.cards[firstSel];
      if (c) {
        c.zone = 'hand';
        appendLog(state, `Returned ${state.catalog[c.cardCode].name} to hand.`, 'action');
      }
      break;
    }

    case 'return_to_owner_hand': {
      const c = state.cards[firstSel];
      if (c) {
        c.zone = 'hand';
        appendLog(
          state,
          `Erebor Hammersmith returned ${state.catalog[c.cardCode].name} to ${state.players[c.ownerId].name}'s hand.`,
          'action'
        );
      }
      break;
    }

    case 'fortune_or_fate': {
      const hero = state.cards[firstSel];
      if (hero) {
        hero.zone = 'play';
        hero.controllerId = hero.ownerId;
        hero.exhausted = false;
        hero.tokens = { resources: 0, damage: 0, progress: 0, time: 0, customCounters: {} };
        const def = state.catalog[hero.cardCode];
        state.players[hero.ownerId].deadHeroThreatTotal = Math.max(
          0,
          state.players[hero.ownerId].deadHeroThreatTotal - (def.threatCost ?? 0)
        );
        appendLog(state, `Fortune or Fate revives Hero ${def.name}!`, 'victory');
      }
      break;
    }

    case 'heal_all_target': {
      const inst = state.cards[firstSel];
      if (inst) heal(state, firstSel, inst.tokens.damage, 'Lore of Imladris');
      break;
    }

    case 'heal_1_target': {
      heal(state, firstSel, 1, 'Glorfindel');
      break;
    }

    case 'heal_2_target': {
      heal(state, firstSel, 2, 'Daughter of the Nimrodel');
      break;
    }

    case 'loriens_wealth': {
      drawCards(state, firstSel, 3);
      break;
    }

    case 'beravor_draw': {
      drawCards(state, firstSel, 2);
      break;
    }

    case 'gleowine_draw': {
      drawCards(state, firstSel, 1);
      break;
    }

    case 'faramir_buff': {
      applyModifier(state, {
        sourceInstanceId: choice.sourceInstanceId ?? '01014',
        sourceName: 'Faramir',
        targetFilter: { controllerId: firstSel, cardTypes: ['Hero', 'Ally'], zone: 'play' },
        stat: 'willpower',
        operation: 'ADD',
        value: 1,
        duration: 'end_of_phase',
      });
      appendLog(
        state,
        `Faramir grants +1 Willpower to all characters controlled by ${state.players[firstSel].name} this phase!`,
        'quest'
      );
      break;
    }

    case 'ignore_threat_target': {
      applyModifier(state, {
        sourceInstanceId: choice.sourceCardCode ?? 'ignore',
        sourceName: state.catalog[choice.sourceCardCode ?? '']?.name ?? 'Event',
        targetInstanceId: firstSel,
        stat: 'ignoreThreat',
        operation: 'FLAG',
        value: true,
        duration: 'end_of_phase',
      });
      appendLog(
        state,
        `${state.catalog[state.cards[firstSel].cardCode].name} will not contribute Threat this phase.`,
        'quest'
      );
      break;
    }

    case 'gandalfs_search_x': {
      const x = parseInt(firstSel, 10) || 1;
      if (!spendResourcesFromMatchingHeroes(state, playerId, 'Lore', x)) break;
      const topCards = Object.values(state.cards)
        .filter((c) => c.ownerId === playerId && c.zone === 'deck')
        .slice(0, x);
      if (topCards.length === 0) break;
      state.pendingChoice = {
        id: nextId(state, 'choice'),
        playerId,
        type: 'select_option',
        title: "Gandalf's Search — Pick 1 Card",
        prompt: `Add 1 of these top ${topCards.length} cards to your hand:`,
        options: topCards.map((c) => ({
          id: c.instanceId,
          label: state.catalog[c.cardCode].name,
          description: `${state.catalog[c.cardCode].sphere} ${state.catalog[c.cardCode].type}`,
          cardCode: c.cardCode,
        })),
        minSelect: 1,
        maxSelect: 1,
        canCancel: false,
        sourceCardCode: '01067',
        effectKind: 'return_to_hand',
      };
      break;
    }

    case 'beorns_hospitality': {
      const heroes = getPlayerHeroesInPlay(state, firstSel);
      for (const h of heroes) {
        heal(state, h.instanceId, h.tokens.damage, "Beorn's Hospitality");
      }
      break;
    }

    case 'eowyn_discard': {
      const card = state.cards[firstSel];
      if (!card || !choice.sourceInstanceId) break;
      card.zone = 'discard';
      state.players[playerId].eowynUsedThisRound = true;
      applyModifier(state, {
        sourceInstanceId: choice.sourceInstanceId,
        sourceName: 'Éowyn',
        targetInstanceId: choice.sourceInstanceId,
        stat: 'willpower',
        operation: 'ADD',
        value: 1,
        duration: 'end_of_phase',
      });
      appendLog(
        state,
        `${state.players[playerId].name} discarded ${state.catalog[card.cardCode].name} to give Éowyn +1 Willpower!`,
        'quest'
      );
      break;
    }

    case 'protector_lorien_discard': {
      const card = state.cards[firstSel];
      const att = choice.sourceInstanceId ? state.cards[choice.sourceInstanceId] : undefined;
      const heroId = String(choice.effectPayload?.heroId ?? '');
      if (!card || !att || !heroId) break;
      card.zone = 'discard';
      att.triggeredThisPhase += 1;
      state.pendingChoice = {
        id: nextId(state, 'choice'),
        playerId,
        type: 'select_option',
        title: 'Protector of Lórien (Step 2)',
        prompt: 'Choose stat bonus until the end of this phase:',
        options: [
          { id: 'willpower', label: '+1 Willpower' },
          { id: 'defense', label: '+1 Defense' },
        ],
        minSelect: 1,
        maxSelect: 1,
        canCancel: false,
        sourceCardCode: '01070',
        sourceInstanceId: att.instanceId,
        effectKind: 'protector_lorien_stat',
        effectPayload: { heroId },
      };
      break;
    }

    case 'protector_lorien_stat': {
      const heroId = String(choice.effectPayload?.heroId ?? '');
      const stat = firstSel === 'defense' ? 'defense' : 'willpower';
      applyModifier(state, {
        sourceInstanceId: choice.sourceInstanceId ?? '01070',
        sourceName: 'Protector of Lórien',
        targetInstanceId: heroId,
        stat,
        operation: 'ADD',
        value: 1,
        duration: 'end_of_phase',
      });
      appendLog(
        state,
        `Protector of Lórien grants ${state.catalog[state.cards[heroId].cardCode].name} +1 ${stat === 'defense' ? 'Defense' : 'Willpower'}!`,
        'action'
      );
      break;
    }

    case 'son_of_arnor_engage': {
      const enemy = state.cards[firstSel];
      if (
        enemy &&
        (enemy.zone === 'staging' ||
          (enemy.zone === 'engaged' && enemy.engagedPlayerId !== playerId))
      ) {
        state.stagingAreaIds = state.stagingAreaIds.filter((id) => id !== firstSel);
        enemy.zone = 'engaged';
        enemy.engagedPlayerId = playerId;
        appendLog(state, `Son of Arnor engages ${state.catalog[enemy.cardCode].name}!`, 'combat');
        onEnemyEngaged(state, enemy, playerId);
      }
      break;
    }

    case 'snowbourn_progress': {
      addProgressToLocation(state, firstSel, 1, 'Snowbourn Scout', {
        fromPlayerCardEffect: true,
      });
      break;
    }

    case 'discard_condition': {
      discardCardFromPlay(state, firstSel, 'condition_removed');
      appendLog(
        state,
        `Miner of the Iron Hills discarded Condition ${state.catalog[state.cards[firstSel].cardCode].name}!`,
        'action'
      );
      break;
    }

    case 'gandalf_enter': {
      if (firstSel === 'draw') {
        drawCards(state, playerId, 3);
      } else if (firstSel === 'threat') {
        modifyThreat(state, playerId, -5, 'Gandalf');
      } else if (firstSel === 'damage') {
        const enemies = getAllEnemiesInPlay(state).filter(
          (e) => !isImmuneToPlayerCardEffects(state, e.instanceId)
        );
        if (enemies.length === 1) {
          dealDamage(state, enemies[0].instanceId, 4, 'Gandalf', undefined, {
            fromPlayerCardEffect: true,
          });
        } else if (enemies.length > 1) {
          openTargetChoice(
            state,
            playerId,
            '01073',
            'Gandalf — 4 Damage',
            'Choose an enemy in play to deal 4 damage to.',
            enemies,
            'gandalf_damage_target',
            false
          );
        }
      }
      break;
    }

    case 'gandalf_damage_target': {
      dealDamage(state, firstSel, 4, 'Gandalf', undefined, {
        fromPlayerCardEffect: true,
      });
      break;
    }

    case 'aragorn_ready_confirm': {
      if (firstSel === 'yes' && choice.sourceInstanceId) {
        const aragorn = state.cards[choice.sourceInstanceId];
        if (aragorn && aragorn.tokens.resources >= 1) {
          aragorn.tokens.resources -= 1;
          aragorn.exhausted = false;
          appendLog(state, 'Aragorn spent 1 resource to ready after committing to the quest!', 'quest');
        }
      }
      break;
    }

    case 'theodred_add_res': {
      addResources(state, firstSel, 1, 'Théodred');
      break;
    }

    case 'hummerhorns_damage': {
      dealDamage(state, firstSel, 5, 'Hummerhorns');
      break;
    }

    case 'dol_guldur_orcs_dmg': {
      dealDamage(state, firstSel, 2, 'Dol Guldur Orcs');
      break;
    }

    case 'caught_in_web_attach': {
      const webId = String(choice.effectPayload?.webInstanceId ?? '');
      const web = state.cards[webId];
      const hero = state.cards[firstSel];
      if (web && hero) {
        attachCaughtInWeb(state, web, hero);
      }
      break;
    }

    case 'cancel_when_revealed': {
      const encId = String(choice.effectPayload?.encounterInstanceId ?? '');
      const enc = state.cards[encId];
      if (!enc) break;
      const encDef = state.catalog[enc.cardCode];
      if (firstSel.startsWith('tow:')) {
        const towId = firstSel.slice(4);
        if (spendResourcesFromMatchingHeroes(state, playerId, 'Spirit', 1)) {
          state.cards[towId].zone = 'discard';
          cancelEffect(state, `${encDef.name} When Revealed`, 'A Test of Will');
        }
      } else if (firstSel.startsWith('eleanor:')) {
        const elId = firstSel.slice(8);
        exhaustCharacter(state, elId);
        cancelEffect(state, encDef.name, 'Eleanor');
        // Replace with next encounter card
        state.resolutionQueue.unshift({
          kind: 'reveal_encounter_card',
          payload: { reason: 'Eleanor Replacement' },
        });
      } else {
        resolveWhenRevealedEffect(state, enc);
      }
      break;
    }

    case 'cancel_shadow': {
      const shadowId = String(choice.effectPayload?.shadowInstanceId ?? '');
      const enemyId = String(choice.effectPayload?.enemyId ?? '');
      const sc = state.cards[shadowId];
      if (!sc) break;
      if (firstSel.startsWith('hasty:')) {
        const hastyId = firstSel.slice(6);
        if (spendResourcesFromMatchingHeroes(state, playerId, 'Spirit', 1)) {
          state.cards[hastyId].zone = 'discard';
          state.combat.shadowCanceled = true;
          cancelEffect(state, `${state.catalog[sc.cardCode].name} Shadow`, 'Hasty Stroke');
        }
      } else {
        resolveShadowEffect(state, sc, enemyId);
      }
      break;
    }

    case 'discard_attachment_target': {
      discardCardFromPlay(state, firstSel, 'shadow');
      appendLog(
        state,
        `Discarded attachment ${state.catalog[state.cards[firstSel].cardCode].name}.`,
        'shadow'
      );
      break;
    }

    case 'strength_of_will_confirm': {
      const locId = String(choice.effectPayload?.locationId ?? '');
      if (firstSel.startsWith('use:')) {
        const [, cardId, charId] = firstSel.split(':');
        if (state.cards[cardId] && state.cards[charId]) {
          state.cards[cardId].zone = 'discard';
          exhaustCharacter(state, charId);
          addProgressToLocation(state, locId, 2, 'Strength of Will', {
            fromPlayerCardEffect: true,
          });
        }
      }
      break;
    }

    case 'mountains_search_pick': {
      const picked = state.cards[firstSel];
      if (picked && picked.zone === 'deck') {
        picked.zone = 'hand';
        picked.faceDown = false;
        appendLog(
          state,
          `${state.players[playerId].name} added ${state.catalog[picked.cardCode].name} to hand via Mountains of Mirkwood.`,
          'quest'
        );
      }
      break;
    }

    case 'valiant_sacrifice_confirm': {
      if (firstSel.startsWith('play:')) {
        const cardId = firstSel.slice(5);
        const ownerId = String(choice.effectPayload?.allyOwnerId ?? playerId);
        if (spendResourcesFromMatchingHeroes(state, playerId, 'Leadership', 1)) {
          state.cards[cardId].zone = 'discard';
          appendLog(state, 'Valiant Sacrifice played!', 'action');
          drawCards(state, ownerId, 2);
        }
      }
      break;
    }

    case 'brok_ironfist_confirm': {
      if (firstSel.startsWith('play:')) {
        const brokId = firstSel.slice(5);
        const brok = state.cards[brokId];
        if (brok) {
          brok.zone = 'play';
          brok.controllerId = playerId;
          brok.exhausted = false;
          brok.roundEnteredPlay = state.round;
          appendLog(state, 'Brok Ironfist leaps into play for free!', 'action');
        }
      }
      break;
    }

    case 'swift_strike_confirm': {
      if (firstSel.startsWith('play:')) {
        const ssId = firstSel.slice(5);
        const enemyId = String(choice.effectPayload?.enemyId ?? '');
        if (spendResourcesFromMatchingHeroes(state, playerId, 'Tactics', 2)) {
          state.cards[ssId].zone = 'discard';
          dealDamage(state, enemyId, 2, 'Swift Strike', undefined, {
            fromPlayerCardEffect: true,
          });
        }
      }
      break;
    }

    case 'stage_3a_pick_spider': {
      const spider = state.cards[firstSel];
      if (spider) {
        state.encounterDeckIds = state.encounterDeckIds.filter((id) => id !== firstSel);
        state.encounterDiscardIds = state.encounterDiscardIds.filter((id) => id !== firstSel);
        spider.zone = 'staging';
        spider.faceDown = false;
        state.stagingAreaIds.push(spider.instanceId);
        state.encounterDeckIds = shuffleIds(state.encounterDeckIds);
        appendLog(
          state,
          `${state.players[playerId].name} added ${state.catalog[spider.cardCode].name} to the staging area!`,
          'warning'
        );
      }
      break;
    }

    default:
      resolveScenarioChoice(state, choice, selectedOptionIds);
      break;
  }
}

export function openTargetChoice(
  state: GameState,
  playerId: string,
  sourceCardCode: string,
  title: string,
  prompt: string,
  targets: CardInstance[],
  effectKind: string,
  canCancel = false,
  effectPayload?: Record<string, unknown>
): void {
  state.pendingChoice = {
    id: nextId(state, 'choice'),
    playerId,
    type: 'select_target',
    title,
    prompt,
    options: targets.map((t) => {
      const d = state.catalog[t.cardCode];
      return {
        id: t.instanceId,
        label: d?.name ?? t.cardCode,
        description:
          d?.type === 'Enemy'
            ? `ATK ${getEffectiveStats(state, t.instanceId).attack} · DEF ${getEffectiveStats(state, t.instanceId).defense} · HP ${getEffectiveStats(state, t.instanceId).hitPoints - t.tokens.damage}`
            : d?.type === 'Location'
            ? `Threat ${getEffectiveStats(state, t.instanceId).threat} · Progress ${t.tokens.progress}/${getEffectiveStats(state, t.instanceId).questPoints}`
            : `${d?.sphere ?? ''} ${d?.type ?? ''} · Dmg ${t.tokens.damage}/${getEffectiveStats(state, t.instanceId).hitPoints}`,
        targetInstanceId: t.instanceId,
        cardCode: d?.code,
      };
    }),
    minSelect: canCancel ? 0 : 1,
    maxSelect: 1,
    canCancel,
    sourceCardCode,
    effectKind,
    effectPayload,
  };
}

export function openPlayerChoice(
  state: GameState,
  playerId: string,
  sourceCardCode: string,
  title: string,
  prompt: string,
  effectKind: string,
  sourceInstanceId?: string
): void {
  const active = getActivePlayers(state);
  // If solo game, auto-resolve immediately without extra click!
  if (active.length === 1) {
    resolveCardChoice(
      state,
      {
        id: 'auto',
        playerId,
        type: 'select_option',
        title,
        prompt,
        options: [],
        minSelect: 1,
        maxSelect: 1,
        canCancel: false,
        sourceCardCode,
        sourceInstanceId,
        effectKind,
      },
      [active[0]],
      false
    );
    return;
  }

  state.pendingChoice = {
    id: nextId(state, 'choice'),
    playerId,
    type: 'select_option',
    title,
    prompt,
    options: active.map((pid) => ({
      id: pid,
      label: state.players[pid].name,
      description: `Threat ${state.players[pid].threat} · ${state.players[pid].deckName}`,
    })),
    minSelect: 1,
    maxSelect: 1,
    canCancel: false,
    sourceCardCode,
    sourceInstanceId,
    effectKind,
  };
}
