import {
  CardDefinition,
  CardInstance,
  CardZone,
  GameState,
  StatModifierEntry,
} from './types';

export interface ScenarioPhaseRules {
  questStatMode: 'willpower' | 'attack' | 'defense';
  extraStagingCards: number;
  skipStaging: boolean;
  noEngagementChecks: boolean;
  blockOptionalEngage: boolean;
  maxAlliesPerRound: number | null;
  maxCardsFromHandPerRound: number | null;
  blockResourceCollection: boolean;
  blockHealing: boolean;
  blockCardDraw: boolean;
  blockEvents: boolean;
  blockAllPlayerCards: boolean;
  cannotCancelEncounterEffects: boolean;
  ignoreAmbush: boolean;
  extraRefreshThreat: number;
  blockedTravelTraits: string[];
  blankAttachments: boolean;
  forcedCommitAll: boolean;
  allyExtraCost: number;
  eventAttachmentExtraCost: number;
}

export function normalizeCardName(name: string): string {
  return name
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]/g, '');
}

export function getActiveQuestDef(state: GameState): CardDefinition | undefined {
  const code = state.questDeck[state.currentQuestIndex];
  return code ? state.catalog[code] : undefined;
}

export function getActivePlayersCount(state: GameState): number {
  const count = state.playerOrder.filter((pid) => !state.players[pid]?.eliminated).length;
  return Math.max(1, count);
}

export function getTotalVictoryPoints(state: GameState): number {
  return state.victoryDisplayIds.reduce((sum, id) => {
    const inst = state.cards[id];
    const def = inst ? state.catalog[inst.cardCode] : undefined;
    return sum + (def?.victoryPoints ?? 0);
  }, 0);
}

export function isObjectiveGuarded(state: GameState, objectiveInstanceId: string): boolean {
  const guardId = state.guardedByMap[objectiveInstanceId];
  if (!guardId) return false;
  const guard = state.cards[guardId];
  if (!guard) return false;
  return (
    guard.zone === 'staging' ||
    guard.zone === 'activeLocation' ||
    guard.zone === 'engaged'
  );
}

export function getKeywordNumberFromDef(def: CardDefinition | undefined, keyword: string): number {
  if (!def) return 0;
  const kwLower = keyword.toLowerCase();
  const sources = [...(def.keywords ?? []), def.text || '', def.setupText || ''];
  const regex = new RegExp(`\\b${kwLower}\\s+(\\d+)\\b`, 'i');
  for (const s of sources) {
    const m = s.match(regex);
    if (m) return parseInt(m[1], 10);
  }
  return 0;
}

export function hasTextKeyword(def: CardDefinition | undefined, keyword: string): boolean {
  if (!def) return false;
  const kwLower = keyword.toLowerCase();
  if ((def.keywords ?? []).some((k) => k.toLowerCase().startsWith(kwLower))) return true;
  const regex = new RegExp(`(?:^|[.\\n])\\s*${kwLower}(?:\\s+\\d+)?\\s*(?:\\.|\\n|$)`, 'i');
  return regex.test(def.text || '') || regex.test(def.setupText || '');
}

export function getCardsInZones(state: GameState, zones: CardZone[]): CardInstance[] {
  const zoneSet = new Set<CardZone>(zones);
  return Object.values(state.cards).filter((c) => zoneSet.has(c.zone));
}

export function findEncounterCardsByName(
  state: GameState,
  targetName: string,
  zones: CardZone[]
): CardInstance[] {
  const norm = normalizeCardName(targetName);
  if (!norm) return [];
  const zoneSet = new Set<CardZone>(zones);
  return Object.values(state.cards).filter((c) => {
    if (!zoneSet.has(c.zone)) return false;
    const d = state.catalog[c.cardCode];
    if (!d) return false;
    const dn = normalizeCardName(d.name);
    return dn === norm || dn.includes(norm) || norm.includes(dn);
  });
}

export function isCardInPlayZone(zone: CardZone): boolean {
  return zone === 'play' || zone === 'staging' || zone === 'activeLocation' || zone === 'engaged';
}

export function isObjectiveAllyCard(def: CardDefinition | undefined): boolean {
  if (!def || def.type !== 'Objective') return false;
  const txt = (def.text || '').toLowerCase();
  return (
    def.traits.some((t) => t.toLowerCase() === 'ally') ||
    txt.includes('as an ally') ||
    txt.includes('joins the first player as an ally') ||
    txt.includes('gains control of') ||
    (def.hitPoints !== null && def.hitPoints > 0 && def.willpower !== null)
  );
}

/**
 * Evaluates all active global rules from the current Quest Stage, Active Location,
 * Staging Area cards, Engaged enemies, and Objective cards in play.
 */
export function getScenarioPhaseRules(state: GameState): ScenarioPhaseRules {
  const rules: ScenarioPhaseRules = {
    questStatMode: 'willpower',
    extraStagingCards: 0,
    skipStaging: false,
    noEngagementChecks: false,
    blockOptionalEngage: false,
    maxAlliesPerRound: null,
    maxCardsFromHandPerRound: null,
    blockResourceCollection: false,
    blockHealing: false,
    blockCardDraw: false,
    blockEvents: false,
    blockAllPlayerCards: false,
    cannotCancelEncounterEffects: false,
    ignoreAmbush: false,
    extraRefreshThreat: 0,
    blockedTravelTraits: [],
    blankAttachments: false,
    forcedCommitAll: false,
    allyExtraCost: 0,
    eventAttachmentExtraCost: 0,
  };

  const questDef = getActiveQuestDef(state);
  const activeLocInst = state.activeLocationId ? state.cards[state.activeLocationId] : undefined;
  const activeLocDef = activeLocInst ? state.catalog[activeLocInst.cardCode] : undefined;

  // Collect all active rule texts with their scope
  const activeTexts: string[] = [];
  if (questDef) {
    const qFull = `${(questDef.keywords ?? []).join('. ')}\n${questDef.text || ''}`;
    activeTexts.push(qFull);

    // Battle / Siege quest keywords (Heirs of Númenor, Against the Shadow, Saga, etc.)
    if (hasTextKeyword(questDef, 'Siege')) {
      rules.questStatMode = 'defense';
    } else if (hasTextKeyword(questDef, 'Battle')) {
      rules.questStatMode = 'attack';
    }
  }

  if (activeLocDef) {
    const locText = activeLocDef.text || '';
    activeTexts.push(locText);

    // Active Location Battle / Siege override
    if (hasTextKeyword(activeLocDef, 'Siege')) {
      rules.questStatMode = 'defense';
    } else if (hasTextKeyword(activeLocDef, 'Battle')) {
      rules.questStatMode = 'attack';
    }

    // Specific active location passive checks
    const lowerLoc = locText.toLowerCase();
    if (
      activeLocDef.code === '01095' ||
      /while .* active location.*players cannot draw cards/i.test(lowerLoc)
    ) {
      rules.blockCardDraw = true;
    }
    if (/while .* active location.*players cannot play events/i.test(lowerLoc)) {
      rules.blockEvents = true;
    }
    if (/while .* active location.*players cannot play cards/i.test(lowerLoc)) {
      rules.blockAllPlayerCards = true;
    }
    if (/while .* active location.*players cannot optionally engage/i.test(lowerLoc)) {
      rules.blockOptionalEngage = true;
    }
    if (/while .* active location.*encounter card effects cannot be cancel/i.test(lowerLoc)) {
      rules.cannotCancelEncounterEffects = true;
    }
    if (/while .* active location.*ignore ambush/i.test(lowerLoc)) {
      rules.ignoreAmbush = true;
    }
    if (/while .* active location.*treat all attachments as if their printed text boxes were blank/i.test(lowerLoc)) {
      rules.blankAttachments = true;
    }
    if (/while .* active location.*all characters must commit to the current quest/i.test(lowerLoc)) {
      rules.forcedCommitAll = true;
    }
    if (/while .* active location.*ally cards cost (\d+) additional/i.test(lowerLoc)) {
      const m = lowerLoc.match(/ally cards cost (\d+) additional/i);
      if (m) rules.allyExtraCost += parseInt(m[1], 10);
    }
    if (/while .* active location.*attachment and event cards cost (\d+) additional/i.test(lowerLoc)) {
      const m = lowerLoc.match(/attachment and event cards cost (\d+) additional/i);
      if (m) rules.eventAttachmentExtraCost += parseInt(m[1], 10);
    }
    if (/while .* active location.*raise his threat by an additional point during the refresh phase/i.test(lowerLoc)) {
      rules.extraRefreshThreat += 1;
    }
    const extraThreatRefreshMatch = lowerLoc.match(
      /while .* active location.*each player (?:must )?raises? (?:his|their) threat by (?:an additional )?(\d+) (?:additional )?(?:point|threat)?.*refresh phase/i
    );
    if (extraThreatRefreshMatch) {
      rules.extraRefreshThreat += parseInt(extraThreatRefreshMatch[1], 10);
    }
    if (/players cannot optionally engage enemies and no engagement checks are made/i.test(lowerLoc)) {
      rules.blockOptionalEngage = true;
      rules.noEngagementChecks = true;
    }
  }

  // Staging area global passive checks (e.g. Crebain, Rhosgobel, East-gate if in staging)
  for (const sid of state.stagingAreaIds) {
    const inst = state.cards[sid];
    const d = inst ? state.catalog[inst.cardCode] : undefined;
    if (!d) continue;
    const lt = (d.text || '').toLowerCase();
    if (/while .* in the staging area.*encounter card effects cannot be cancel/i.test(lt)) {
      rules.cannotCancelEncounterEffects = true;
    }
    if (/while .* in the staging area.*cannot be healed/i.test(lt)) {
      if (lt.includes('characters cannot be healed')) {
        rules.blockHealing = true;
      }
    }
  }

  // Parse Quest Stage text rules universally
  for (const raw of activeTexts) {
    const lt = raw.toLowerCase();

    const extraRevealMatch = lt.match(
      /reveal\s+(\d+)\s+additional\s+(?:encounter\s+)?card(?:s)?\s+(?:from the encounter deck\s+)?(?:each|during the)\s+quest\s+phase/i
    );
    if (extraRevealMatch) {
      rules.extraStagingCards += parseInt(extraRevealMatch[1], 10);
    }

    if (/skip the staging step/i.test(lt)) {
      rules.skipStaging = true;
    }

    if (
      /do not make engagement checks/i.test(lt) ||
      /no engagement checks are made/i.test(lt) ||
      /skip the engagement checks step/i.test(lt)
    ) {
      rules.noEngagementChecks = true;
    }

    if (/cannot optionally engage enemies/i.test(lt) && !lt.includes('while')) {
      rules.blockOptionalEngage = true;
    }

    const maxAllyMatch = lt.match(
      /cannot play more than (\d+) ally card(?:s)? (?:each|per) round/i
    );
    if (maxAllyMatch) {
      const cap = parseInt(maxAllyMatch[1], 10);
      rules.maxAlliesPerRound =
        rules.maxAlliesPerRound === null ? cap : Math.min(rules.maxAlliesPerRound, cap);
    }

    const maxHandCardMatch = lt.match(
      /cannot play or put into play more than (\d+) card(?:s)? from his hand (?:each|per) round/i
    );
    if (maxHandCardMatch) {
      const cap = parseInt(maxHandCardMatch[1], 10);
      rules.maxCardsFromHandPerRound =
        rules.maxCardsFromHandPerRound === null
          ? cap
          : Math.min(rules.maxCardsFromHandPerRound, cap);
    }

    if (/heroes do not collect resources during the resource phase/i.test(lt)) {
      rules.blockResourceCollection = true;
    }

    if (
      /characters cannot be healed/i.test(lt) ||
      /damage cannot be healed/i.test(lt) ||
      /cannot heal damage/i.test(lt)
    ) {
      rules.blockHealing = true;
    }

    if (
      /(?:^|\.\s*)players cannot draw cards/i.test(lt) ||
      /players cannot draw cards during the resource phase/i.test(lt)
    ) {
      rules.blockCardDraw = true;
    }

    if (/(?:^|\.\s*)players cannot play events/i.test(lt)) {
      rules.blockEvents = true;
    }

    if (
      /(?:^|\.\s*)players cannot play cards/i.test(lt) ||
      /player guarding gollum cannot play cards from his hand/i.test(lt)
    ) {
      rules.blockAllPlayerCards = true;
    }

    // "Players cannot travel to West Bank locations." / "East Bank or West Bank locations"
    if (/players cannot travel to east bank or west bank locations/i.test(lt)) {
      rules.blockedTravelTraits.push('East Bank', 'West Bank');
    } else {
      const travelTraitMatch = raw.match(/Players cannot travel to ([A-Z][a-zA-Z\s-]+?) locations/i);
      if (travelTraitMatch) {
        rules.blockedTravelTraits.push(travelTraitMatch[1].trim());
      }
    }
  }

  return rules;
}

/**
 * Evaluates Dynamic "X" value on an encounter card based on standard LOTR LCG text clauses.
 */
export function evaluateDynamicX(state: GameState, def: CardDefinition): number | null {
  const txt = (def.text || '').toLowerCase();
  if (!txt.includes('x is')) return null;

  const numPlayers = getActivePlayersCount(state);

  if (/x is (?:twice|double) the number of players/i.test(txt)) {
    return numPlayers * 2;
  }
  if (/x is the number of players/i.test(txt)) {
    return numPlayers;
  }
  if (/x is the number of victory points/i.test(txt)) {
    return getTotalVictoryPoints(state);
  }
  if (/x is the number of ally cards in play|x is the number of allies in play/i.test(txt)) {
    return Object.values(state.cards).filter(
      (c) => c.zone === 'play' && state.catalog[c.cardCode]?.type === 'Ally'
    ).length;
  }
  if (/x is the number of characters in play/i.test(txt)) {
    return Object.values(state.cards).filter((c) => {
      const d = state.catalog[c.cardCode];
      return c.zone === 'play' && (d?.type === 'Hero' || d?.type === 'Ally' || c.isObjectiveAlly);
    }).length;
  }
  if (/x is the number of heroes in play/i.test(txt)) {
    return Object.values(state.cards).filter(
      (c) => c.zone === 'play' && state.catalog[c.cardCode]?.type === 'Hero'
    ).length;
  }
  if (/x is the number of enemies in play/i.test(txt)) {
    return Object.values(state.cards).filter(
      (c) =>
        (c.zone === 'staging' || c.zone === 'engaged') &&
        state.catalog[c.cardCode]?.type === 'Enemy'
    ).length;
  }
  if (/x is the number of locations in (?:the staging area|play)/i.test(txt)) {
    const stagingOnly = txt.includes('staging area');
    return Object.values(state.cards).filter(
      (c) =>
        (stagingOnly ? c.zone === 'staging' : c.zone === 'staging' || c.zone === 'activeLocation') &&
        state.catalog[c.cardCode]?.type === 'Location'
    ).length;
  }
  if (/x is the number of cards in the staging area/i.test(txt)) {
    return state.stagingAreaIds.length;
  }
  if (/x is the (?:current )?quest(?:'s)? stage/i.test(txt)) {
    return state.currentQuestIndex + 1;
  }
  return numPlayers;
}

export interface DynamicStatPatch {
  willpowerDelta: number;
  attackDelta: number;
  defenseDelta: number;
  hitPointsDelta: number;
  threatDelta: number;
  questPointsDelta: number;
  setWillpower?: number;
  setAttack?: number;
  setDefense?: number;
  setHitPoints?: number;
  setThreat?: number;
  setQuestPoints?: number;
  extraKeywords: string[];
  cannotAttack?: boolean;
  entries: { stat: string; entry: StatModifierEntry }[];
}

/**
 * Computes scenario-wide passive stat modifiers, Dynamic X stats, and encounter card auras
 * cleanly inside getEffectiveStats without mutating printed card values.
 */
export function computeDynamicScenarioStats(
  state: GameState,
  inst: CardInstance,
  def: CardDefinition,
  currentTraits: string[]
): DynamicStatPatch {
  const patch: DynamicStatPatch = {
    willpowerDelta: 0,
    attackDelta: 0,
    defenseDelta: 0,
    hitPointsDelta: 0,
    threatDelta: 0,
    questPointsDelta: 0,
    extraKeywords: [],
    entries: [],
  };

  // Face-down Orc Guard (Escape from Dol Guldur / Tower Gate): 1 ATK / 1 DEF / 1 HP
  if (inst.isOrcGuard) {
    patch.setAttack = 1;
    patch.setDefense = 1;
    patch.setHitPoints = 1;
    patch.setThreat = 0;
    patch.entries.push({ stat: 'attack', entry: { sourceName: 'Orc Guard', delta: '=1' } });
    return patch;
  }

  // Extract standardized keywords from text for all encounter cards
  const txt = def.text || '';
  const extraKwChecks = [
    'Guarded',
    'Ambush',
    'Indestructible',
    'Peril',
    'Battle',
    'Siege',
    'Doomed',
    'Surge',
    'Archery',
    'Regenerate',
    'Time',
    'Ranged',
    'Sentinel',
  ];
  for (const kw of extraKwChecks) {
    const num = getKeywordNumberFromDef(def, kw);
    if (num > 0) {
      patch.extraKeywords.push(`${kw} ${num}`);
    } else if (hasTextKeyword(def, kw)) {
      patch.extraKeywords.push(kw);
    }
  }

  // 1. Dynamic "X" printed stats on Encounter cards (e.g. Stray Goblin, The Nameless Fear, Amon Hen, The Old Ford, Dreadful Gap)
  const dynX = evaluateDynamicX(state, def);
  if (dynX !== null) {
    if (def.type === 'Location' && def.threat === null) {
      patch.setThreat = dynX;
      patch.entries.push({ stat: 'threat', entry: { sourceName: 'Dynamic X', delta: `=${dynX}` } });
    }
    if (def.type === 'Location' && def.questPoints === null) {
      patch.setQuestPoints = dynX;
      patch.entries.push({
        stat: 'questPoints',
        entry: { sourceName: 'Dynamic X', delta: `=${dynX}` },
      });
    }
    if (def.type === 'Enemy') {
      if (def.threat === null) {
        patch.setThreat = dynX;
        patch.entries.push({ stat: 'threat', entry: { sourceName: 'Dynamic X', delta: `=${dynX}` } });
      }
      if (def.attack === null) {
        patch.setAttack = dynX;
        patch.entries.push({ stat: 'attack', entry: { sourceName: 'Dynamic X', delta: `=${dynX}` } });
      }
      if (def.defense === null) {
        patch.setDefense = dynX;
        patch.entries.push({ stat: 'defense', entry: { sourceName: 'Dynamic X', delta: `=${dynX}` } });
      }
      if (def.hitPoints === null) {
        patch.setHitPoints = Math.max(1, dynX);
        patch.entries.push({
          stat: 'hitPoints',
          entry: { sourceName: 'Dynamic X', delta: `=${Math.max(1, dynX)}` },
        });
      }
    }
  }

  const lt = txt.toLowerCase();
  const normName = normalizeCardName(def.name);
  const crossedAnduin = Boolean(state.scenarioFlags.crossedAnduin);

  // 2. Self-scaling Encounter Cards
  if (def.type === 'Enemy' && isCardInPlayZone(inst.zone)) {
    // "+X Attack for each resource token on him" (e.g., Chieftain Ufthak)
    const resAtkMatch = lt.match(/gets \+(\d+)\s*attack for each resource token on/i);
    if (resAtkMatch && inst.tokens.resources > 0) {
      const bonus = parseInt(resAtkMatch[1], 10) * inst.tokens.resources;
      patch.attackDelta += bonus;
      patch.entries.push({
        stat: 'attack',
        entry: { sourceName: `${def.name} (Resources)`, delta: `+${bonus}` },
      });
    }

    // "+X Attack for each location in the staging area" (e.g. Orc Horse Thieves)
    const locAtkMatch = lt.match(
      /gets? \+(\d+)\s*attack for each(?: ([a-z]+))? location in the staging area/i
    );
    if (locAtkMatch) {
      const perLoc = parseInt(locAtkMatch[1], 10);
      const traitFilter = locAtkMatch[2]?.toLowerCase();
      const locCount = state.stagingAreaIds.filter((sid) => {
        const sc = state.cards[sid];
        const sd = sc ? state.catalog[sc.cardCode] : undefined;
        if (!sd || sd.type !== 'Location') return false;
        if (traitFilter && traitFilter !== 'other') {
          return sd.traits.some((t) => t.toLowerCase() === traitFilter);
        }
        return true;
      }).length;
      if (locCount > 0) {
        const bonus = perLoc * locCount;
        patch.attackDelta += bonus;
        patch.entries.push({
          stat: 'attack',
          entry: { sourceName: `${def.name} (Locations)`, delta: `+${bonus}` },
        });
      }
    }

    // Hunters from Mordor: "+2 Attack and +2 Threat for each Clue card in play"
    if (normName === 'huntersfrommordor' || /for each clue card in play/i.test(lt)) {
      const clueCount = Object.values(state.cards).filter(
        (c) =>
          isCardInPlayZone(c.zone) &&
          state.catalog[c.cardCode]?.traits.some((t) => t.toLowerCase() === 'clue')
      ).length;
      if (clueCount > 0) {
        patch.attackDelta += clueCount * 2;
        patch.threatDelta += clueCount * 2;
        patch.entries.push({
          stat: 'attack',
          entry: { sourceName: 'Clue Cards in Play', delta: `+${clueCount * 2}` },
        });
        patch.entries.push({
          stat: 'threat',
          entry: { sourceName: 'Clue Cards in Play', delta: `+${clueCount * 2}` },
        });
      }
    }

    // Goblin Spearman / Goblin Swordsman: "+2 Attack if its attack is undefended"
    const undefMatch = lt.match(/gets? \+(\d+)\s*attack if (?:its|this) attack is undefended/i);
    if (
      undefMatch &&
      state.combat.currentEnemyId === inst.instanceId &&
      state.combat.undefended
    ) {
      const bonus = parseInt(undefMatch[1], 10);
      patch.attackDelta += bonus;
      patch.entries.push({
        stat: 'attack',
        entry: { sourceName: 'Undefended Bonus', delta: `+${bonus}` },
      });
    }

    // Massing at Osgiliath: Uruk Vanguard "+3 Attack if players have crossed the Anduin"
    if (crossedAnduin) {
      const crossedAtk = lt.match(/crossed the anduin.*gets? \+(\d+)\s*attack/i);
      if (crossedAtk) {
        const b = parseInt(crossedAtk[1], 10);
        patch.attackDelta += b;
        patch.entries.push({
          stat: 'attack',
          entry: { sourceName: 'Crossed the Anduin', delta: `+${b}` },
        });
      }
    }
  }

  if (def.type === 'Location' && inst.zone === 'staging') {
    // River Langflood: "+1 Threat for each Troll enemy in play"
    const trollThreatMatch = lt.match(/gets? \+(\d+)\s*threat for each ([a-z]+) enemy in play/i);
    if (trollThreatMatch) {
      const per = parseInt(trollThreatMatch[1], 10);
      const tr = trollThreatMatch[2].toLowerCase();
      const cnt = Object.values(state.cards).filter(
        (c) =>
          (c.zone === 'staging' || c.zone === 'engaged') &&
          state.catalog[c.cardCode]?.type === 'Enemy' &&
          state.catalog[c.cardCode]?.traits.some((t) => t.toLowerCase() === tr)
      ).length;
      if (cnt > 0) {
        patch.threatDelta += per * cnt;
        patch.entries.push({
          stat: 'threat',
          entry: { sourceName: `${tr} Enemies`, delta: `+${per * cnt}` },
        });
      }
    }

    // Massing at Osgiliath locations: "+3 Threat if crossed the Anduin"
    if (crossedAnduin) {
      const crossedThr = lt.match(/crossed the anduin.*gets? \+(\d+)\s*threat/i);
      if (crossedThr) {
        const b = parseInt(crossedThr[1], 10);
        patch.threatDelta += b;
        patch.entries.push({
          stat: 'threat',
          entry: { sourceName: 'Crossed the Anduin', delta: `+${b}` },
        });
      }
    }
  }

  // 3. Global Encounter Auras affecting THIS card
  const isCharacter =
    (def.type === 'Hero' || def.type === 'Ally' || Boolean(inst.isObjectiveAlly)) &&
    inst.zone === 'play';

  // Active Location Auras
  if (state.activeLocationId && state.cards[state.activeLocationId]) {
    const alInst = state.cards[state.activeLocationId];
    const alDef = state.catalog[alInst.cardCode];
    const alText = (alDef?.text || '').toLowerCase();

    if (alDef) {
      // Caradhras: "While Caradhras is the active location, questing characters get -1 Willpower."
      if (isCharacter && inst.committedToQuest) {
        const qWpMatch = alText.match(
          /while .* active location.*questing characters get (-\d+)\s*willpower/i
        );
        if (qWpMatch) {
          const d = parseInt(qWpMatch[1], 10);
          patch.willpowerDelta += d;
          patch.entries.push({ stat: 'willpower', entry: { sourceName: alDef.name, delta: `${d}` } });
        }
      }

      // The Carrock: "While The Carrock is the active location, Troll enemies get +1 Attack and +1 Defense."
      if (def.type === 'Enemy' && isCardInPlayZone(inst.zone)) {
        const traitBuff = alText.match(
          /while .* active location.*([a-z]+) enemies get \+(\d+)\s*attack and \+(\d+)\s*defense/i
        );
        if (traitBuff) {
          const reqTrait = traitBuff[1].toLowerCase();
          if (currentTraits.some((t) => t.toLowerCase() === reqTrait)) {
            const a = parseInt(traitBuff[2], 10);
            const df = parseInt(traitBuff[3], 10);
            patch.attackDelta += a;
            patch.defenseDelta += df;
            patch.entries.push({ stat: 'attack', entry: { sourceName: alDef.name, delta: `+${a}` } });
            patch.entries.push({ stat: 'defense', entry: { sourceName: alDef.name, delta: `+${df}` } });
          }
        }
      }

      // The Outer Ridge: "While The Outer Ridge is the active location, each location in the staging area gets +1 Threat."
      if (def.type === 'Location' && inst.zone === 'staging') {
        const stLocMatch = alText.match(
          /while .* active location.*each location in the staging area gets \+(\d+)\s*threat/i
        );
        if (stLocMatch) {
          const t = parseInt(stLocMatch[1], 10);
          patch.threatDelta += t;
          patch.entries.push({ stat: 'threat', entry: { sourceName: alDef.name, delta: `+${t}` } });
        }
      }
    }
  }

  // Staging Area Auras (Plundered Armoury, Branching Paths, Orc Drummer, The Witch-king)
  for (const sid of state.stagingAreaIds) {
    const sInst = state.cards[sid];
    const sDef = sInst ? state.catalog[sInst.cardCode] : undefined;
    if (!sDef) continue;
    const st = (sDef.text || '').toLowerCase();

    // Plundered Armoury: "While Plundered Armoury is in the staging area, enemies get +1 Attack."
    if (def.type === 'Enemy' && isCardInPlayZone(inst.zone)) {
      const enAtk = st.match(/while .* in the staging area.*enemies get \+(\d+)\s*attack/i);
      if (enAtk) {
        const a = parseInt(enAtk[1], 10);
        patch.attackDelta += a;
        patch.entries.push({ stat: 'attack', entry: { sourceName: sDef.name, delta: `+${a}` } });
      }
      // Orc Drummer: "While Orc Drummer is in the staging area, each enemy gets +X Threat. X is the number of players."
      if (/while .* in the staging area.*each enemy gets \+x threat/i.test(st)) {
        const xVal = getActivePlayersCount(state);
        patch.threatDelta += xVal;
        patch.entries.push({ stat: 'threat', entry: { sourceName: sDef.name, delta: `+${xVal}` } });
      }
    }

    // Branching Paths: "While Branching Paths is in the staging area, each Dark location gets +1 Threat."
    if (def.type === 'Location' && inst.zone === 'staging') {
      const darkLoc = st.match(
        /while .* in the staging area.*each ([a-z]+) location gets \+(\d+)\s*threat/i
      );
      if (darkLoc) {
        const reqTrait = darkLoc[1].toLowerCase();
        if (currentTraits.some((t) => t.toLowerCase() === reqTrait)) {
          const t = parseInt(darkLoc[2], 10);
          patch.threatDelta += t;
          patch.entries.push({ stat: 'threat', entry: { sourceName: sDef.name, delta: `+${t}` } });
        }
      }
    }

    // The Witch-king: "While The Witch-king is in the staging area, each character gets -1 Willpower."
    if (isCharacter) {
      const chWp = st.match(/while .* in the staging area.*each character gets (-\d+)\s*willpower/i);
      if (chWp) {
        const w = parseInt(chWp[1], 10);
        patch.willpowerDelta += w;
        patch.entries.push({ stat: 'willpower', entry: { sourceName: sDef.name, delta: `${w}` } });
      }
    }
  }

  // Engaged Enemy Auras (Morris: +1 ATK to Trolls; Stuart: +1 DEF to Trolls)
  if (def.type === 'Enemy' && isCardInPlayZone(inst.zone)) {
    for (const c of Object.values(state.cards)) {
      if (c.zone !== 'engaged') continue;
      const cd = state.catalog[c.cardCode];
      if (!cd) continue;
      const ct = (cd.text || '').toLowerCase();
      const engTraitAtk = ct.match(
        /while .* is engaged with a player.*all ([a-z]+) enemies get \+(\d+)\s*attack/i
      );
      if (engTraitAtk && currentTraits.some((t) => t.toLowerCase() === engTraitAtk[1].toLowerCase())) {
        const a = parseInt(engTraitAtk[2], 10);
        patch.attackDelta += a;
        patch.entries.push({ stat: 'attack', entry: { sourceName: cd.name, delta: `+${a}` } });
      }
      const engTraitDef = ct.match(
        /while .* is engaged with a player.*all ([a-z]+) enemies get \+(\d+)\s*defense/i
      );
      if (engTraitDef && currentTraits.some((t) => t.toLowerCase() === engTraitDef[1].toLowerCase())) {
        const dVal = parseInt(engTraitDef[2], 10);
        patch.defenseDelta += dVal;
        patch.entries.push({ stat: 'defense', entry: { sourceName: cd.name, delta: `+${dVal}` } });
      }
    }
  }

  // Condition Attachments on Heroes (Freezing Cold -2 WP, Grasping Tentacle ATK/DEF = 0, Gandalf's Map / Book of Mazarbul cannot attack)
  if (isCharacter) {
    const atts = Object.values(state.cards).filter(
      (a) => a.zone === 'play' && a.attachedToId === inst.instanceId
    );
    for (const att of atts) {
      const ad = state.catalog[att.cardCode];
      if (!ad) continue;
      const at = (ad.text || '').toLowerCase();
      if (/attached hero gets -2 willpower/i.test(at)) {
        patch.willpowerDelta -= 2;
        patch.entries.push({ stat: 'willpower', entry: { sourceName: ad.name, delta: '-2' } });
      }
      if (/attached character's attack and defense are reduced to 0/i.test(at)) {
        patch.setAttack = 0;
        patch.setDefense = 0;
        patch.entries.push({ stat: 'attack', entry: { sourceName: ad.name, delta: '=0' } });
        patch.entries.push({ stat: 'defense', entry: { sourceName: ad.name, delta: '=0' } });
      }
      if (/attached hero cannot attack/i.test(at)) {
        patch.cannotAttack = true;
      }
    }
  }

  return patch;
}
