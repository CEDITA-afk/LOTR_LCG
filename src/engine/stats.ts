import {
  ActiveModifier,
  CardInstance,
  EffectiveStats,
  GameState,
  ModifierDuration,
  Sphere,
  StatModifierEntry,
} from './types';
import { computeDynamicScenarioStats, getScenarioPhaseRules } from './scenarioRules';

function addBreakdown(
  breakdown: Record<string, StatModifierEntry[]>,
  stat: string,
  sourceName: string,
  delta: string
) {
  if (!breakdown[stat]) breakdown[stat] = [];
  breakdown[stat].push({ sourceName, delta });
}

export function getAttachmentsOn(state: GameState, targetInstanceId: string): CardInstance[] {
  return Object.values(state.cards).filter(
    (c) =>
      c.attachedToId === targetInstanceId &&
      (c.zone === 'play' || c.zone === 'staging' || c.zone === 'activeLocation' || c.zone === 'engaged')
  );
}

export function hasKeyword(
  state: GameState,
  instanceId: string,
  keywordPrefix: string
): boolean {
  const stats = getEffectiveStats(state, instanceId);
  const lower = keywordPrefix.toLowerCase();
  return stats.keywords.some((k) => k.toLowerCase().startsWith(lower));
}

export function getKeywordNumber(
  state: GameState,
  instanceId: string,
  keywordPrefix: string
): number {
  const stats = getEffectiveStats(state, instanceId);
  const lower = keywordPrefix.toLowerCase();
  for (const kw of stats.keywords) {
    if (kw.toLowerCase().startsWith(lower)) {
      const m = kw.match(/(\d+)/);
      if (m) return parseInt(m[1], 10);
    }
  }
  return 0;
}

export function getEffectiveStats(
  state: GameState,
  instanceId: string,
  context?: { attackingEnemyId?: string | null }
): EffectiveStats {
  const inst = state.cards[instanceId];
  const def = inst ? state.catalog[inst.cardCode] : undefined;

  if (!inst || !def) {
    return {
      willpower: 0,
      attack: 0,
      defense: 0,
      hitPoints: 0,
      threat: 0,
      engagementCost: 0,
      questPoints: 0,
      baseWillpower: 0,
      baseAttack: 0,
      baseDefense: 0,
      baseHitPoints: 0,
      baseThreat: 0,
      baseEngagementCost: 0,
      baseQuestPoints: 0,
      spheres: [],
      traits: [],
      keywords: [],
      cannotAttack: false,
      cannotDefend: false,
      cannotCommitToQuest: false,
      doesNotExhaustToQuest: false,
      immuneToPlayerCardEffects: false,
      immuneToCardEffects: false,
      ignoreThreat: false,
      breakdown: {},
    };
  }

  const baseWillpower = def.willpower ?? 0;
  const baseAttack = def.attack ?? 0;
  const baseDefense = def.defense ?? 0;
  const baseHitPoints = def.hitPoints ?? 0;
  const baseThreat = def.threat ?? 0;
  const baseEngagementCost = def.engagementCost ?? 0;
  const baseQuestPoints = def.questPoints ?? 0;

  let willpower = baseWillpower;
  let attack = baseAttack;
  let defense = baseDefense;
  let hitPoints = baseHitPoints;
  let threat = baseThreat;
  let engagementCost = baseEngagementCost;
  let questPoints = baseQuestPoints;

  const spheres = new Set<Sphere>([def.sphere]);
  const traits = new Set<string>(def.traits);
  const keywords = new Set<string>(def.keywords);

  // Extract implicit keywords from text if missing from array (core + all expansion cycles)
  const rawText = def.text || '';
  if (/\bSentinel\b/i.test(rawText)) keywords.add('Sentinel');
  if (/\bRanged\b/i.test(rawText)) keywords.add('Ranged');
  if (/\bRestricted\b/i.test(rawText)) keywords.add('Restricted');
  if (/\bSurge\b/i.test(rawText) && !/\bgains surge\b/i.test(rawText)) keywords.add('Surge');
  if (/\bIndestructible\b/i.test(rawText)) keywords.add('Indestructible');
  if (/\bPhantom\b/i.test(rawText)) keywords.add('Phantom');
  if (/\bHinder\b/i.test(rawText)) keywords.add('Hinder');
  if (/\bPeril\b/i.test(rawText)) keywords.add('Peril');
  if (/\bSafe\b/i.test(rawText) && def.type === 'Location') keywords.add('Safe');
  if (/\bValour\b/i.test(rawText)) keywords.add('Valour');
  if (/\bDire\b/i.test(rawText) && def.type === 'Quest') keywords.add('Dire');
  if (/\bDefense\b/i.test(rawText) && def.type === 'Quest') keywords.add('Defense');
  if (/\bAssault\b/i.test(rawText) && def.type === 'Quest') keywords.add('Assault');
  if (/\bBattle\b/i.test(rawText) && def.type === 'Quest') keywords.add('Battle');
  if (/\bSiege\b/i.test(rawText) && def.type === 'Quest') keywords.add('Siege');
  if (/\bAmbush\b/i.test(rawText) && !/\bignore ambush\b/i.test(rawText)) keywords.add('Ambush');
  const guardedTyped = rawText.match(/\bGuarded\s*\((enemy or location|enemy|location)\)/i);
  if (guardedTyped) {
    keywords.add(`Guarded (${guardedTyped[1].toLowerCase()})`);
  } else if (/\bGuarded\b/i.test(rawText)) {
    keywords.add('Guarded');
  }
  const numberedKeywords: Array<[RegExp, string]> = [
    [/\bDoomed\s+(\d+)/i, 'Doomed'],
    [/\bToughness\s+(\d+)/i, 'Toughness'],
    [/\bSecrecy\s+(\d+)/i, 'Secrecy'],
    [/\bProwl\s+(\d+)/i, 'Prowl'],
    [/\bArchery\s+(\d+)/i, 'Archery'],
    [/\bRegenerate\s+(\d+)/i, 'Regenerate'],
    [/\bTime\s+(\d+)/i, 'Time'],
    [/\bMire\s+(\d+)/i, 'Mire'],
    [/\bAflame\s+(\d+)/i, 'Aflame'],
  ];
  for (const [rx, label] of numberedKeywords) {
    const m = rawText.match(rx);
    if (m) keywords.add(`${label} ${m[1]}`);
  }

  let cannotAttack = false;
  let cannotDefend = false;
  let cannotCommitToQuest = false;
  let doesNotExhaustToQuest = false;
  const lowerSelfText = rawText.toLowerCase();
  const immuneToCardEffects = /immune to card effects/i.test(rawText);
  const immuneToPlayerCardEffects =
    immuneToCardEffects || /immune to player card effects/i.test(rawText);
  if (
    lowerSelfText.includes('cannot attack or defend') ||
    lowerSelfText.includes('cannot be used to attack, defend')
  ) {
    cannotAttack = true;
    cannotDefend = true;
  } else {
    if (/\bcannot attack\b/i.test(rawText) && !/attached (hero|character|enemy) cannot attack/i.test(rawText)) {
      cannotAttack = true;
    }
    if (/\bcannot defend\b/i.test(rawText) && !/attached (hero|character) cannot defend/i.test(rawText)) {
      cannotDefend = true;
    }
  }
  if (
    (lowerSelfText.includes('cannot commit to a quest') ||
      lowerSelfText.includes('cannot be used to attack, defend, or commit to a quest')) &&
    !lowerSelfText.includes('attached hero') &&
    !lowerSelfText.includes('attached character')
  ) {
    cannotCommitToQuest = true;
  }
  if (
    lowerSelfText.includes('does not exhaust to commit to a quest') &&
    !lowerSelfText.includes('attached hero') &&
    !lowerSelfText.includes('attached character')
  ) {
    doesNotExhaustToQuest = true;
  }
  let ignoreThreat = false;
  const breakdown: Record<string, StatModifierEntry[]> = {};

  // --- LAYER 1: Built-in Constant Abilities on the card itself ---
  // Gimli (01004): +1 Attack per damage token on Gimli
  if (def.code === '01004' && inst.tokens.damage > 0) {
    attack += inst.tokens.damage;
    addBreakdown(breakdown, 'attack', 'Gimli (Damage)', `+${inst.tokens.damage}`);
  }

  // Chieftain Ufthak (01090): +2 Attack per resource token on him
  if (def.code === '01090' && inst.tokens.resources > 0) {
    const bonus = inst.tokens.resources * 2;
    attack += bonus;
    addBreakdown(breakdown, 'attack', 'Chieftain Ufthak (Resources)', `+${bonus}`);
  }

  // Dúnhere (01009): +1 Attack when attacking an enemy in the staging area alone (normal or Quick Strike)
  const ctxEnemy = context?.attackingEnemyId ? state.cards[context.attackingEnemyId] : undefined;
  const isDunhereStagingAttack =
    def.code === '01009' &&
    ((state.combat.dunhereStagingTarget &&
      state.combat.selectedAttackerIds.length === 1 &&
      state.combat.selectedAttackerIds[0] === instanceId) ||
      Boolean(ctxEnemy && ctxEnemy.zone === 'staging'));
  if (isDunhereStagingAttack) {
    attack += 1;
    addBreakdown(breakdown, 'attack', 'Dúnhere (Staging Attack)', '+1');
  }

  // --- LAYER 1B: Universal & Bespoke Scenario Dynamic Stats (X, auras, Orc Guards) ---
  const dynPatch = computeDynamicScenarioStats(state, inst, def, Array.from(traits));
  if (dynPatch.setWillpower !== undefined) willpower = dynPatch.setWillpower;
  if (dynPatch.setAttack !== undefined) attack = dynPatch.setAttack;
  if (dynPatch.setDefense !== undefined) defense = dynPatch.setDefense;
  if (dynPatch.setHitPoints !== undefined) hitPoints = dynPatch.setHitPoints;
  if (dynPatch.setThreat !== undefined) threat = dynPatch.setThreat;
  if (dynPatch.setQuestPoints !== undefined) questPoints = dynPatch.setQuestPoints;
  if (dynPatch.willpowerDelta) willpower += dynPatch.willpowerDelta;
  if (dynPatch.attackDelta) attack += dynPatch.attackDelta;
  if (dynPatch.defenseDelta) defense += dynPatch.defenseDelta;
  if (dynPatch.hitPointsDelta) hitPoints += dynPatch.hitPointsDelta;
  if (dynPatch.threatDelta) threat += dynPatch.threatDelta;
  if (dynPatch.questPointsDelta) questPoints += dynPatch.questPointsDelta;
  if (dynPatch.cannotAttack) cannotAttack = true;
  if (dynPatch.extraKeywords) {
    for (const kw of dynPatch.extraKeywords) keywords.add(kw);
  }
  for (const item of dynPatch.entries) {
    addBreakdown(breakdown, item.stat, item.entry.sourceName, item.entry.delta);
  }

  // --- LAYER 2: Constant Effects from Attached Cards ---
  const phaseRules = getScenarioPhaseRules(state);
  const attachments = phaseRules.blankAttachments ? [] : getAttachmentsOn(state, instanceId);
  const attackingEnemyId = context?.attackingEnemyId ?? state.combat.selectedTargetEnemyId;
  const attackingEnemyDef =
    attackingEnemyId && state.cards[attackingEnemyId]
      ? state.catalog[state.cards[attackingEnemyId].cardCode]
      : undefined;

  for (const att of attachments) {
    const attDef = state.catalog[att.cardCode];
    if (!attDef) continue;

    switch (attDef.code) {
      case '01026': // Steward of Gondor
        traits.add('Gondor');
        addBreakdown(breakdown, 'traits', 'Steward of Gondor', '+Gondor');
        break;
      case '01027': // Celebrían's Stone
        willpower += 2;
        addBreakdown(breakdown, 'willpower', "Celebrían's Stone", '+2');
        if (def.baseName.toLowerCase() === 'aragorn') {
          spheres.add('Spirit');
          addBreakdown(breakdown, 'spheres', "Celebrían's Stone", '+Spirit');
        }
        break;
      case '01039': // Blade of Gondolin
        if (
          attackingEnemyDef &&
          attackingEnemyDef.traits.some((t) => t.toLowerCase() === 'orc')
        ) {
          attack += 1;
          addBreakdown(breakdown, 'attack', 'Blade of Gondolin (vs Orc)', '+1');
        }
        break;
      case '01040': // Citadel Plate
        hitPoints += 4;
        addBreakdown(breakdown, 'hitPoints', 'Citadel Plate', '+4');
        break;
      case '01041': { // Dwarven Axe
        const isDwarf = Array.from(traits).some((t) => t.toLowerCase() === 'dwarf');
        const bonus = isDwarf ? 2 : 1;
        attack += bonus;
        addBreakdown(breakdown, 'attack', 'Dwarven Axe', `+${bonus}`);
        break;
      }
      case '01055': // The Favor of the Lady
        willpower += 1;
        addBreakdown(breakdown, 'willpower', 'The Favor of the Lady', '+1');
        break;
      case '01056': // Power in the Earth
        threat -= 1;
        addBreakdown(breakdown, 'threat', 'Power in the Earth', '-1');
        break;
      case '01069': // Forest Snare
        cannotAttack = true;
        addBreakdown(breakdown, 'cannotAttack', 'Forest Snare', 'Cannot Attack');
        break;
      case '01071': // Dark Knowledge
        willpower -= 1;
        addBreakdown(breakdown, 'willpower', 'Dark Knowledge', '-1');
        break;
      default: {
        const attText = (attDef.text || '').toLowerCase();
        const attName = (attDef.baseName || attDef.name || '').toLowerCase();
        if (
          attName.includes("gandalf's map") ||
          attText.includes('attached hero cannot attack or defend') ||
          attText.includes('attached character cannot attack or defend')
        ) {
          cannotAttack = true;
          cannotDefend = true;
          addBreakdown(breakdown, 'cannotAttack', attDef.name, 'Cannot Attack/Defend');
        }
        if (
          attName.includes('sacked!') ||
          attName.includes('shadow of fear') ||
          attName.includes('wrapped!') ||
          attText.includes('attached hero cannot exhaust')
        ) {
          cannotAttack = true;
          cannotDefend = true;
          cannotCommitToQuest = true;
          addBreakdown(breakdown, 'cannotAttack', attDef.name, 'Restricted by Condition');
        }
        if (
          attName.includes('freezing cold') ||
          attText.includes('cannot commit to a quest')
        ) {
          cannotCommitToQuest = true;
          if (attName.includes('freezing cold')) {
            willpower -= 2;
            addBreakdown(breakdown, 'willpower', attDef.name, '-2');
          }
        }
        if (
          attName.includes('book of mazarbul') ||
          attText.includes('attached hero cannot attack and does not exhaust to commit to a quest')
        ) {
          cannotAttack = true;
          doesNotExhaustToQuest = true;
          addBreakdown(breakdown, 'cannotAttack', attDef.name, 'Cannot Attack');
        } else {
          if (
            attText.includes('attached enemy cannot attack') ||
            attText.includes('attached hero cannot attack') ||
            attText.includes('attached character cannot attack')
          ) {
            cannotAttack = true;
          }
          if (
            attText.includes('attached hero cannot defend') ||
            attText.includes('attached character cannot defend')
          ) {
            cannotDefend = true;
          }
          if (attText.includes('does not exhaust to commit to a quest')) {
            doesNotExhaustToQuest = true;
          }
        }
        break;
      }
    }
  }

  // --- LAYER 3: ActiveModifier layers (GRANT -> SET -> ADD -> FLAG) ---
  const matchingModifiers = state.modifiers.filter((mod) =>
    doesModifierApply(state, mod, inst, Array.from(traits), attackingEnemyId)
  );

  // First apply GRANT so trait/sphere checks work cleanly
  for (const mod of matchingModifiers) {
    if (mod.operation !== 'GRANT') continue;
    if (mod.stat === 'sphere' && typeof mod.value === 'string') {
      spheres.add(mod.value as Sphere);
      addBreakdown(breakdown, 'spheres', mod.sourceName, `+${mod.value}`);
    } else if (mod.stat === 'trait' && typeof mod.value === 'string') {
      traits.add(mod.value);
      addBreakdown(breakdown, 'traits', mod.sourceName, `+${mod.value}`);
    } else if (mod.stat === 'keyword' && typeof mod.value === 'string') {
      keywords.add(mod.value);
      addBreakdown(breakdown, 'keywords', mod.sourceName, `+${mod.value}`);
    }
  }

  // Apply SET modifiers
  for (const mod of matchingModifiers) {
    if (mod.operation !== 'SET' || typeof mod.value !== 'number') continue;
    switch (mod.stat) {
      case 'willpower':
        willpower = mod.value;
        addBreakdown(breakdown, 'willpower', mod.sourceName, `=${mod.value}`);
        break;
      case 'attack':
        attack = mod.value;
        addBreakdown(breakdown, 'attack', mod.sourceName, `=${mod.value}`);
        break;
      case 'defense':
        defense = mod.value;
        addBreakdown(breakdown, 'defense', mod.sourceName, `=${mod.value}`);
        break;
      case 'hitPoints':
        hitPoints = mod.value;
        addBreakdown(breakdown, 'hitPoints', mod.sourceName, `=${mod.value}`);
        break;
      case 'threat':
        threat = mod.value;
        addBreakdown(breakdown, 'threat', mod.sourceName, `=${mod.value}`);
        break;
      case 'engagementCost':
        engagementCost = mod.value;
        addBreakdown(breakdown, 'engagementCost', mod.sourceName, `=${mod.value}`);
        break;
      case 'questPoints':
        questPoints = mod.value;
        addBreakdown(breakdown, 'questPoints', mod.sourceName, `=${mod.value}`);
        break;
    }
  }

  // Apply ADD modifiers
  for (const mod of matchingModifiers) {
    if (mod.operation !== 'ADD' || typeof mod.value !== 'number') continue;
    const sign = mod.value >= 0 ? `+${mod.value}` : `${mod.value}`;
    switch (mod.stat) {
      case 'willpower':
        willpower += mod.value;
        addBreakdown(breakdown, 'willpower', mod.sourceName, sign);
        break;
      case 'attack':
        attack += mod.value;
        addBreakdown(breakdown, 'attack', mod.sourceName, sign);
        break;
      case 'defense':
        defense += mod.value;
        addBreakdown(breakdown, 'defense', mod.sourceName, sign);
        break;
      case 'hitPoints':
        hitPoints += mod.value;
        addBreakdown(breakdown, 'hitPoints', mod.sourceName, sign);
        break;
      case 'threat':
        threat += mod.value;
        addBreakdown(breakdown, 'threat', mod.sourceName, sign);
        break;
      case 'engagementCost':
        engagementCost += mod.value;
        addBreakdown(breakdown, 'engagementCost', mod.sourceName, sign);
        break;
      case 'questPoints':
        questPoints += mod.value;
        addBreakdown(breakdown, 'questPoints', mod.sourceName, sign);
        break;
    }
  }

  // Apply FLAG modifiers
  for (const mod of matchingModifiers) {
    if (mod.operation !== 'FLAG') continue;
    if (mod.stat === 'cannotAttack' && mod.value === true) {
      cannotAttack = true;
      addBreakdown(breakdown, 'cannotAttack', mod.sourceName, 'Cannot Attack');
    } else if (mod.stat === 'ignoreThreat' && mod.value === true) {
      ignoreThreat = true;
      addBreakdown(breakdown, 'threat', mod.sourceName, 'Ignored (0)');
    }
  }

  return {
    willpower: Math.max(0, willpower),
    attack: Math.max(0, attack),
    defense: Math.max(0, defense),
    hitPoints: Math.max(0, hitPoints),
    threat: ignoreThreat ? 0 : Math.max(0, threat),
    engagementCost: Math.max(0, engagementCost),
    questPoints: Math.max(0, questPoints),
    baseWillpower,
    baseAttack,
    baseDefense,
    baseHitPoints,
    baseThreat,
    baseEngagementCost,
    baseQuestPoints,
    spheres: Array.from(spheres),
    traits: Array.from(traits),
    keywords: Array.from(keywords),
    cannotAttack,
    cannotDefend,
    cannotCommitToQuest,
    doesNotExhaustToQuest,
    immuneToPlayerCardEffects,
    immuneToCardEffects,
    ignoreThreat,
    breakdown,
  };
}

function doesModifierApply(
  state: GameState,
  mod: ActiveModifier,
  inst: CardInstance,
  currentTraits: string[],
  attackingEnemyId?: string | null
): boolean {
  if (mod.targetInstanceId) {
    return mod.targetInstanceId === inst.instanceId;
  }
  const f = mod.targetFilter;
  if (!f) return false;
  const def = state.catalog[inst.cardCode];
  if (!def) return false;

  if (f.controllerId && inst.controllerId !== f.controllerId) return false;
  if (f.cardTypes && !f.cardTypes.includes(def.type)) return false;
  if (f.zone && inst.zone !== f.zone) return false;
  if (f.committedToQuest !== undefined && inst.committedToQuest !== f.committedToQuest) {
    return false;
  }
  if (f.trait) {
    const tLower = f.trait.toLowerCase();
    if (!currentTraits.some((t) => t.toLowerCase() === tLower)) return false;
  }
  if (f.onlyWhileAttackingTrait) {
    if (!attackingEnemyId) return false;
    const enemy = state.cards[attackingEnemyId];
    const enemyDef = enemy ? state.catalog[enemy.cardCode] : undefined;
    if (
      !enemyDef ||
      !enemyDef.traits.some((t) => t.toLowerCase() === f.onlyWhileAttackingTrait!.toLowerCase())
    ) {
      return false;
    }
  }
  return true;
}

export function pruneModifiers(state: GameState, expiringDuration: ModifierDuration): void {
  state.modifiers = state.modifiers.filter((mod) => {
    if (mod.duration === expiringDuration) return false;
    if (mod.duration === 'while_in_play') {
      const src = state.cards[mod.sourceInstanceId];
      if (!src) return false;
      const inPlay =
        src.zone === 'play' ||
        src.zone === 'staging' ||
        src.zone === 'activeLocation' ||
        src.zone === 'engaged';
      return inPlay;
    }
    return true;
  });
}

export function getPlayerHeroesInPlay(state: GameState, playerId: string): CardInstance[] {
  return Object.values(state.cards).filter((c) => {
    const def = state.catalog[c.cardCode];
    return c.controllerId === playerId && c.zone === 'play' && !c.isPrisoner && def?.type === 'Hero';
  });
}

export function getPlayerCharactersInPlay(state: GameState, playerId: string): CardInstance[] {
  return Object.values(state.cards).filter((c) => {
    const def = state.catalog[c.cardCode];
    return (
      c.controllerId === playerId &&
      c.zone === 'play' &&
      !c.isPrisoner &&
      (def?.type === 'Hero' || def?.type === 'Ally' || Boolean(c.isObjectiveAlly))
    );
  });
}

export function getAllCharactersInPlay(state: GameState): CardInstance[] {
  return Object.values(state.cards).filter((c) => {
    const def = state.catalog[c.cardCode];
    return (
      c.zone === 'play' &&
      !c.isPrisoner &&
      (def?.type === 'Hero' || def?.type === 'Ally' || Boolean(c.isObjectiveAlly))
    );
  });
}

export function getMatchingResourceHeroes(
  state: GameState,
  playerId: string,
  sphere: Sphere
): CardInstance[] {
  const heroes = getPlayerHeroesInPlay(state, playerId);
  if (sphere === 'Neutral') return heroes;
  return heroes.filter((h) => getEffectiveStats(state, h.instanceId).spheres.includes(sphere));
}

export function canPaySphereResources(
  state: GameState,
  playerId: string,
  sphere: Sphere,
  cost: number
): boolean {
  const matching = getMatchingResourceHeroes(state, playerId, sphere);
  // Official Resource Match rule: even at cost 0, non-Neutral cards require at least 1 matching hero sphere
  if (sphere !== 'Neutral' && matching.length === 0) {
    return false;
  }
  const total = matching.reduce((sum, h) => sum + h.tokens.resources, 0);
  return total >= cost;
}

export function isQuestDire(state: GameState): boolean {
  if (state.scenarioFlags.direActive === true) return true;
  const questCode = state.questDeck[state.currentQuestIndex];
  const questDef = questCode ? state.catalog[questCode] : undefined;
  if (!questDef) return false;
  return (
    (questDef.keywords ?? []).some((k) => k.toLowerCase() === 'dire') ||
    /\bDire\b/i.test(questDef.text || '') ||
    /\bDire\b/i.test(questDef.setupText || '')
  );
}

export function getThreatEliminationLevel(state: GameState): number {
  if (isQuestDire(state)) return 99;
  const custom = state.scenarioFlags.threatEliminationLevel;
  if (typeof custom === 'number' && custom > 0) return custom;
  return 50;
}

export function isValourActive(state: GameState, playerId: string): boolean {
  const player = state.players[playerId];
  if (!player || player.eliminated) return false;
  const threshold = isQuestDire(state) ? 80 : 40;
  return player.threat >= threshold;
}

export function isImmuneToCardEffects(state: GameState, instanceId: string): boolean {
  const inst = state.cards[instanceId];
  const def = inst ? state.catalog[inst.cardCode] : undefined;
  if (!def) return false;
  return /immune to card effects/i.test(def.text || '');
}

export function isImmuneToPlayerCardEffects(state: GameState, instanceId: string): boolean {
  const inst = state.cards[instanceId];
  const def = inst ? state.catalog[inst.cardCode] : undefined;
  if (!def) return false;
  return /immune to (player )?card effects/i.test(def.text || '');
}

export function getSecrecyValue(def: { keywords?: string[]; text?: string }): number {
  for (const kw of def.keywords ?? []) {
    const m = kw.match(/^Secrecy\s+(\d+)/i);
    if (m) return parseInt(m[1], 10);
  }
  const m = (def.text || '').match(/\bSecrecy\s+(\d+)/i);
  return m ? parseInt(m[1], 10) : 0;
}

export function getEffectivePlayCost(
  state: GameState,
  playerId: string,
  cardCode: string,
  xValue?: number
): number {
  const def = state.catalog[cardCode];
  if (!def) return 0;

  let numericCost = 0;
  if (def.cost === 'X') {
    numericCost = xValue ?? 0;
  } else if (typeof def.cost === 'number') {
    numericCost = def.cost;
  }

  // Official Expansion Keyword — Secrecy X: reduce play cost from hand by X while threat <= 20 (min 0)
  const player = state.players[playerId];
  const secrecyVal = getSecrecyValue(def);
  if (secrecyVal > 0 && player && player.threat <= 20) {
    numericCost = Math.max(0, numericCost - secrecyVal);
  }

  const rules = getScenarioPhaseRules(state);
  if (def.type === 'Ally' && rules.allyExtraCost > 0) {
    numericCost += rules.allyExtraCost;
  }
  if ((def.type === 'Event' || def.type === 'Attachment') && rules.eventAttachmentExtraCost > 0) {
    numericCost += rules.eventAttachmentExtraCost;
  }

  return Math.max(0, numericCost);
}

export function canPayForCard(
  state: GameState,
  playerId: string,
  cardCode: string,
  xValue?: number
): boolean {
  const def = state.catalog[cardCode];
  if (!def) return false;

  // Special case: Thicket of Spears (01036) requires 3 resources from 3 DIFFERENT heroes (and Tactics match)
  if (def.code === '01036') {
    const tacticsHeroes = getMatchingResourceHeroes(state, playerId, 'Tactics');
    const heroesWithResource = tacticsHeroes.filter((h) => h.tokens.resources >= 1);
    return heroesWithResource.length >= 3;
  }

  const numericCost = getEffectivePlayCost(state, playerId, cardCode, xValue);
  return canPaySphereResources(state, playerId, def.sphere, numericCost);
}

/**
 * Uniqueness rule (Revised Core Rulebook p.23 & Heirs of Númenor p.2):
 * If a card is Unique, no other copy with the same title may currently be IN PLAY.
 * A defeated unique hero in a player's discard pile does NOT block playing another card with the same title.
 */
export function violatesUniqueness(state: GameState, cardCode: string): boolean {
  const def = state.catalog[cardCode];
  if (!def || !def.unique) return false;
  const targetName = def.baseName.toLowerCase();

  for (const inst of Object.values(state.cards)) {
    const otherDef = state.catalog[inst.cardCode];
    if (!otherDef) continue;
    if (otherDef.baseName.toLowerCase() !== targetName) continue;
    if (
      inst.zone === 'play' ||
      inst.zone === 'staging' ||
      inst.zone === 'activeLocation' ||
      inst.zone === 'engaged'
    ) {
      return true;
    }
  }
  return false;
}

/**
 * Restricted keyword: max 2 Restricted attachments per character.
 * Official rule: a 3rd Restricted attachment MAY be attached, immediately forcing the controller to discard 1 of them.
 */
export function countRestrictedAttachments(state: GameState, targetInstanceId: string): number {
  const attachments = getAttachmentsOn(state, targetInstanceId);
  return attachments.filter((att) => hasKeyword(state, att.instanceId, 'Restricted')).length;
}

export function canAttachToTarget(
  state: GameState,
  attachmentCode: string,
  targetInstanceId: string
): boolean {
  const attDef = state.catalog[attachmentCode];
  const target = state.cards[targetInstanceId];
  const targetDef = target ? state.catalog[target.cardCode] : undefined;
  if (!attDef || !target || !targetDef) return false;

  // Official FAQ Errata: Nazgûl of Dol Guldur (01102) cannot have attachments played on it
  if (targetDef.code === '01102' || targetDef.baseName.toLowerCase() === 'nazgûl of dol guldur') {
    return false;
  }

  // Respect target immunity to player card effects / card effects
  if (attDef.sphere !== 'Encounter' && isImmuneToPlayerCardEffects(state, targetInstanceId)) {
    return false;
  }

  // Respect target "no attachments" / "cannot have attachments" / "cannot play attachments on"
  const targetTextLower = (targetDef.text || '').toLowerCase();
  if (
    targetTextLower.includes('no attachments') ||
    targetTextLower.includes('cannot have attachments') ||
    targetTextLower.includes('cannot play attachments on')
  ) {
    return false;
  }

  // Respect "cannot have restricted attachments" (e.g., Eagles: Winged Guardian, Landroval, Descendant of Thorondor, etc.)
  const isRestricted =
    (attDef.keywords ?? []).some((k) => k.toLowerCase() === 'restricted') ||
    /\bRestricted\b/i.test(attDef.text || '');
  if (isRestricted && targetTextLower.includes('cannot have restricted attachments')) {
    return false;
  }

  // Card-specific attachment restrictions
  switch (attDef.code) {
    case '01026': // Steward of Gondor: Attach to a hero.
    case '01027': // Celebrían's Stone: Attach to a hero.
    case '01040': // Citadel Plate: Attach to a hero.
    case '01041': // Dwarven Axe: Attach to a hero.
    case '01042': // Horn of Gondor: Attach to a hero.
    case '01055': // The Favor of the Lady: Attach to a hero.
    case '01057': // Unexpected Courage: Attach to a hero.
    case '01070': // Protector of Lórien: Attach to a hero.
    case '01071': // Dark Knowledge: Attach to a hero.
      return target.zone === 'play' && targetDef.type === 'Hero';

    case '01039': // Blade of Gondolin: Attach to a hero.
      return target.zone === 'play' && targetDef.type === 'Hero';

    case '01056': // Power in the Earth: Attach to a location.
      return (
        (target.zone === 'staging' || target.zone === 'activeLocation') &&
        targetDef.type === 'Location'
      );

    case '01069': // Forest Snare: Attach to an enemy engaged with a player.
      return target.zone === 'engaged' && targetDef.type === 'Enemy';

    case '01072': // Self Preservation: Attach to a character.
      return target.zone === 'play' && (targetDef.type === 'Hero' || targetDef.type === 'Ally');

    default: {
      // Generic expansion attachment text heuristic
      const lowerText = attDef.text.toLowerCase();
      if (lowerText.includes('attach to a location')) {
        return (
          (target.zone === 'staging' || target.zone === 'activeLocation') &&
          targetDef.type === 'Location'
        );
      }
      if (lowerText.includes('attach to an enemy')) {
        return (
          (target.zone === 'engaged' || target.zone === 'staging') && targetDef.type === 'Enemy'
        );
      }
      if (lowerText.includes('attach to a hero')) {
        return target.zone === 'play' && targetDef.type === 'Hero';
      }
      return target.zone === 'play' && (targetDef.type === 'Hero' || targetDef.type === 'Ally');
    }
  }
}

export function getTotalQuestWillpower(state: GameState): number {
  const mode = getScenarioPhaseRules(state).questStatMode;
  let total = 0;
  for (const inst of Object.values(state.cards)) {
    if (inst.zone === 'play' && inst.committedToQuest && !inst.isPrisoner) {
      const stats = getEffectiveStats(state, inst.instanceId);
      if (mode === 'attack') {
        total += stats.attack;
      } else if (mode === 'defense') {
        total += stats.defense;
      } else {
        total += stats.willpower;
      }
    }
  }
  return total;
}

export function getTotalStagingThreat(state: GameState): number {
  let total = 0;
  for (const id of state.stagingAreaIds) {
    const inst = state.cards[id];
    if (!inst) continue;
    total += getEffectiveStats(state, id).threat;
  }
  return total;
}

export function isEnchantedStreamActive(state: GameState): boolean {
  if (getScenarioPhaseRules(state).blockCardDraw) return true;
  if (!state.activeLocationId) return false;
  const active = state.cards[state.activeLocationId];
  return active?.cardCode === '01095';
}
