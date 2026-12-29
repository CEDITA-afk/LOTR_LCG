import {
  CardDefinition,
  CardInstance,
  GameState,
  LegalAction,
  PendingChoice,
} from './types';
import {
  addProgress,
  addProgressToLocation,
  addResources,
  appendLog,
  applyModifier,
  computeFinalScore,
  dealDamage,
  discardCardFromPlay,
  drawCards,
  drawEncounterTop,
  exhaustCharacter,
  getPlayerHand,
  heal,
  modifyThreat,
  nextId,
  readyCharacter,
  shuffleIds,
  triggerVictory,
} from './primitives';
import {
  getAllCharactersInPlay,
  getAttachmentsOn,
  getEffectiveStats,
  getPlayerCharactersInPlay,
  getPlayerHeroesInPlay,
  getTotalStagingThreat,
} from './stats';
import {
  evaluateDynamicX,
  findEncounterCardsByName,
  getActivePlayersCount,
  getActiveQuestDef,
  getKeywordNumberFromDef,
  getScenarioPhaseRules,
  getTotalVictoryPoints,
  hasTextKeyword,
  isCardInPlayZone,
  isObjectiveAllyCard,
  isObjectiveGuarded,
  normalizeCardName,
} from './scenarioRules';
import {
  attachSetupGuardian,
  checkBespokeAdvanceGate,
  checkBespokeImmediateConditions,
  getBespokeEncounterActions,
  onBespokeCombatPhaseStart,
  onBespokeEncounterPhaseStart,
  onBespokeLocationExplored,
  onBespokeQuestPhaseStart,
  onBespokeQuestProgressPlaced,
  onBespokeQuestResolved,
  resolveBespokeEncounterAction,
  runBespokeScenarioSetup,
  runBespokeStageEntered,
  spawnOrcGuardForPlayer,
} from './scenarioOverrides';

function getActivePlayers(state: GameState): string[] {
  return state.playerOrder.filter((pid) => !state.players[pid]?.eliminated);
}

function triggerScenarioDefeat(state: GameState, reason: string): void {
  if (state.gameOver) return;
  state.step = 'game_over';
  state.pendingChoice = null;
  state.resolutionQueue = [];
  state.gameOver = computeFinalScore(state, false, reason);
  appendLog(state, `DEFEAT — ${reason}`, 'warning');
}

function moveCardToStaging(state: GameState, card: CardInstance, logMsg?: string): void {
  state.encounterDeckIds = state.encounterDeckIds.filter((id) => id !== card.instanceId);
  state.encounterDiscardIds = state.encounterDiscardIds.filter((id) => id !== card.instanceId);
  state.setAsideIds = state.setAsideIds.filter((id) => id !== card.instanceId);
  card.zone = 'staging';
  card.faceDown = false;
  card.engagedPlayerId = null;
  if (!state.stagingAreaIds.includes(card.instanceId)) {
    state.stagingAreaIds.push(card.instanceId);
  }
  const timeVal = getKeywordNumberFromDef(state.catalog[card.cardCode], 'Time');
  if (timeVal > 0 && card.tokens.time === 0) {
    card.tokens.time = timeVal;
  }
  if (logMsg) appendLog(state, logMsg, 'warning');
}

function moveCardToSetAside(state: GameState, card: CardInstance): void {
  state.encounterDeckIds = state.encounterDeckIds.filter((id) => id !== card.instanceId);
  state.encounterDiscardIds = state.encounterDiscardIds.filter((id) => id !== card.instanceId);
  state.stagingAreaIds = state.stagingAreaIds.filter((id) => id !== card.instanceId);
  card.zone = 'setAside';
  card.faceDown = false;
  if (!state.setAsideIds.includes(card.instanceId)) {
    state.setAsideIds.push(card.instanceId);
  }
}

function makeLocationActive(state: GameState, loc: CardInstance): void {
  if (state.activeLocationId && state.cards[state.activeLocationId]) {
    const prev = state.cards[state.activeLocationId];
    prev.zone = 'staging';
    if (!state.stagingAreaIds.includes(prev.instanceId)) {
      state.stagingAreaIds.push(prev.instanceId);
    }
  }
  state.encounterDeckIds = state.encounterDeckIds.filter((id) => id !== loc.instanceId);
  state.encounterDiscardIds = state.encounterDiscardIds.filter((id) => id !== loc.instanceId);
  state.setAsideIds = state.setAsideIds.filter((id) => id !== loc.instanceId);
  state.stagingAreaIds = state.stagingAreaIds.filter((id) => id !== loc.instanceId);
  loc.zone = 'activeLocation';
  loc.faceDown = false;
  state.activeLocationId = loc.instanceId;
  const timeVal = getKeywordNumberFromDef(state.catalog[loc.cardCode], 'Time');
  if (timeVal > 0 && loc.tokens.time === 0) {
    loc.tokens.time = timeVal;
  }
}

function initQuestTimeTokens(state: GameState, questDef: CardDefinition | undefined): void {
  if (!questDef) return;
  const timeVal = getKeywordNumberFromDef(questDef, 'Time');
  if (timeVal > 0) {
    state.scenarioFlags.questTimeTokens = timeVal;
    appendLog(state, `Quest Stage "${questDef.name}" starts with Time ${timeVal}.`, 'quest');
  } else {
    delete state.scenarioFlags.questTimeTokens;
  }
}

/**
 * Matches all encounter card titles from the scenario that are referenced inside a text string.
 */
function findReferencedEncounterNames(state: GameState, text: string): string[] {
  if (!text) return [];
  const textLower = text.toLowerCase();
  const matched: string[] = [];
  const seen = new Set<string>();

  for (const c of Object.values(state.cards)) {
    if (c.ownerId !== 'encounter') continue;
    const d = state.catalog[c.cardCode];
    if (!d || d.type === 'Quest' || d.name.length < 4) continue;
    const key = normalizeCardName(d.name);
    if (seen.has(key)) continue;
    if (textLower.includes(d.name.toLowerCase())) {
      seen.add(key);
      matched.push(d.name);
    }
  }
  return matched;
}

/* ============================================================================
 * 1. UNIVERSAL SCENARIO SETUP & QUEST STAGE TRANSITIONS
 * ========================================================================== */

export function executeScenarioSetup(state: GameState): void {
  const stage1 = getActiveQuestDef(state);
  initQuestTimeTokens(state, stage1);

  // Tier 2: Check bespoke verified scenario setup first
  if (runBespokeScenarioSetup(state)) {
    return;
  }

  // Tier 1: Universal LOTR LCG Setup & Stage 1B Compiler for all remaining 138+ Hall of Beorn scenarios
  if (!stage1) return;
  const setupText = stage1.setupText || '';
  const stageBText = stage1.text || '';
  const combined = `${setupText}\n${stageBText}`;
  const numPlayers = getActivePlayersCount(state);
  let searchedDeck = false;

  // Step A: Parse sentences in Setup text for set-aside, active location, staging area, and objective-ally setup
  const sentences = setupText
    .split(/(?<=[.!?])\s+|\n+/)
    .map((s) => s.trim())
    .filter(Boolean);

  for (const sent of sentences) {
    const low = sent.toLowerCase();
    const names = findReferencedEncounterNames(state, sent);

    // "Set <Card> aside, out of play" / "Remove <Card> from the encounter deck and set ... aside"
    if (/set .* aside|out of play/i.test(low)) {
      for (const name of names) {
        const copies = findEncounterCardsByName(state, name, ['encounterDeck']);
        const moveAll = /\ball\b|each copy|copies/i.test(low);
        const targets = moveAll ? copies : copies.slice(0, 1);
        for (const t of targets) {
          moveCardToSetAside(state, t);
          searchedDeck = true;
        }
        if (targets.length > 0) {
          appendLog(state, `Setup: Set ${name} (${targets.length}) aside, out of play.`, 'info');
        }
      }
      continue;
    }

    // "Make <Location> the active location" / "put <Location> into play as the active location"
    if (/active location/i.test(low) && names.length > 0) {
      for (const name of names) {
        const loc = findEncounterCardsByName(state, name, ['encounterDeck', 'staging'])[0];
        if (loc && state.catalog[loc.cardCode]?.type === 'Location') {
          makeLocationActive(state, loc);
          searchedDeck = true;
          appendLog(state, `Setup: ${name} put into play as the Active Location.`, 'quest');
          break;
        }
      }
    }

    // "Put <Objective-Ally> into play under the control of the first player" / "Attach <Objective> to a hero"
    if (/under the control of the first player|attach .* to a hero|first player gains control/i.test(low)) {
      for (const name of names) {
        const card = findEncounterCardsByName(state, name, ['encounterDeck'])[0];
        if (!card) continue;
        const d = state.catalog[card.cardCode];
        if (d && (isObjectiveAllyCard(d) || /under the control of the first player/i.test(low))) {
          state.encounterDeckIds = state.encounterDeckIds.filter((id) => id !== card.instanceId);
          card.zone = 'play';
          card.controllerId = state.firstPlayerId;
          card.faceDown = false;
          card.isObjectiveAlly = true;
          searchedDeck = true;
          appendLog(state, `Setup: ${d.name} enters play under ${state.players[state.firstPlayerId].name}'s control!`, 'quest');
        } else if (d && /attach .* to a hero/i.test(low)) {
          const hero = getPlayerHeroesInPlay(state, state.firstPlayerId)[0];
          if (hero) {
            state.encounterDeckIds = state.encounterDeckIds.filter((id) => id !== card.instanceId);
            card.zone = 'play';
            card.controllerId = state.firstPlayerId;
            card.attachedToId = hero.instanceId;
            card.faceDown = false;
            searchedDeck = true;
            appendLog(state, `Setup: ${d.name} attached to ${state.catalog[hero.cardCode]?.name}.`, 'quest');
          }
        }
      }
      continue;
    }

    // "Search the encounter deck for <Card(s)> and add them to the staging area"
    if (/staging area/i.test(low) && names.length > 0) {
      for (const name of names) {
        const card = findEncounterCardsByName(state, name, ['encounterDeck'])[0];
        if (card) {
          moveCardToStaging(state, card, `Setup: ${state.catalog[card.cardCode]?.name} added to the Staging Area.`);
          searchedDeck = true;
          if (hasTextKeyword(state.catalog[card.cardCode], 'Guarded')) {
            attachSetupGuardian(state, card);
          }
        }
      }
    }
  }

  if (searchedDeck) {
    state.encounterDeckIds = shuffleIds(state.encounterDeckIds);
  }

  // Step B: Universal Setup / Stage 1B Reveal instructions
  const revealPerPlayerMatch = combined.match(
    /(?:each player reveals?|reveal)\s+(\d+|one|two)\s+(?:encounter\s+)?card(?:s)?(?:\s+from the (?:top of the )?encounter deck)?(?:\s+per player)?/i
  );
  if (revealPerPlayerMatch && /per player|each player/i.test(revealPerPlayerMatch[0])) {
    const rawN = revealPerPlayerMatch[1].toLowerCase();
    const perPlayer = rawN === 'one' ? 1 : rawN === 'two' ? 2 : Math.min(3, parseInt(rawN, 10) || 1);
    const total = perPlayer * numPlayers;
    for (let i = 0; i < total; i += 1) {
      state.resolutionQueue.push({
        kind: 'reveal_encounter_card',
        payload: { reason: `Setup (${stage1.name})` },
      });
    }
  } else if (/until there is at least .* threat in the staging area/i.test(combined)) {
    const target = /twice|double/i.test(combined) ? numPlayers * 2 : numPlayers;
    let added = 0;
    let tries = 0;
    while (added < target && tries < 8) {
      tries += 1;
      const top = drawEncounterTop(state);
      if (!top) break;
      top.faceDown = false;
      const d = state.catalog[top.cardCode];
      if (d && (d.type === 'Enemy' || d.type === 'Location')) {
        moveCardToStaging(state, top, `Setup revealed ${d.name} into Staging Area.`);
        added += d.threat ?? 0;
      } else if (d) {
        top.zone = 'encounterDiscard';
        state.encounterDiscardIds.push(top.instanceId);
      }
    }
  }
}

export function onQuestStageEntered(state: GameState, stageDef: CardDefinition): void {
  initQuestTimeTokens(state, stageDef);

  if (runBespokeStageEntered(state, stageDef)) {
    return;
  }

  // Universal Stage B "When Revealed:" compiler
  const txt = stageDef.text || '';
  const wrIdx = txt.toLowerCase().indexOf('when revealed:');
  if (wrIdx < 0) return;

  const wrSlice = txt.slice(wrIdx + 'when revealed:'.length);
  const low = wrSlice.toLowerCase();
  const numPlayers = getActivePlayersCount(state);

  // 1. Bring referenced set-aside / encounter cards into Staging or Active Location
  const names = findReferencedEncounterNames(state, wrSlice);
  for (const name of names) {
    const found = findEncounterCardsByName(state, name, ['setAside', 'encounterDeck', 'encounterDiscard'])[0];
    if (!found) continue;
    const fd = state.catalog[found.cardCode];
    if (/becomes the active location|as the active location/i.test(low) && fd?.type === 'Location') {
      makeLocationActive(state, found);
      appendLog(state, `Stage ${stageDef.stageLetter ?? ''} When Revealed: ${fd.name} becomes the Active Location!`, 'quest');
    } else if (/staging area|into play/i.test(low)) {
      moveCardToStaging(
        state,
        found,
        `Stage ${stageDef.stageLetter ?? ''} When Revealed: ${fd?.name} enters the Staging Area!`
      );
    }
  }

  // 2. Reveal X encounter cards per player
  const revMatch = low.match(
    /(?:each player reveals?|reveal)\s+(\d+|one|two)\s+(?:encounter\s+)?card(?:s)?(?:\s+from the encounter deck)?\s*(?:per player)?/i
  );
  if (revMatch) {
    const rawN = revMatch[1];
    const baseN = rawN === 'one' ? 1 : rawN === 'two' ? 2 : Math.min(3, parseInt(rawN, 10) || 1);
    const total = /per player|each player/i.test(revMatch[0]) ? baseN * numPlayers : baseN;
    for (let i = 0; i < total; i += 1) {
      state.resolutionQueue.push({
        kind: 'reveal_encounter_card',
        payload: { reason: `Stage ${stageDef.name}` },
      });
    }
  }

  // 3. Shuffle encounter discard pile back into encounter deck
  if (/shuffle the encounter discard pile (?:back )?into the encounter deck/i.test(low)) {
    for (const id of state.encounterDiscardIds) {
      const c = state.cards[id];
      if (c) {
        c.zone = 'encounterDeck';
        c.faceDown = true;
        state.encounterDeckIds.push(id);
      }
    }
    state.encounterDiscardIds = [];
    state.encounterDeckIds = shuffleIds(state.encounterDeckIds);
    appendLog(state, `${stageDef.name}: Encounter discard pile shuffled back into Encounter Deck.`, 'info');
  }
}

/**
 * Checks whether players can legally defeat/advance the current Quest Stage.
 */
export function canAdvanceCurrentQuestStage(
  state: GameState,
  stageDef: CardDefinition
): { allowed: boolean; reason?: string } {
  // Check bespoke verified gate first
  const bespoke = checkBespokeAdvanceGate(state, stageDef);
  if (bespoke !== null) return bespoke;

  const txt = stageDef.text || '';
  const low = txt.toLowerCase();

  // Universal Gate 1: "cannot defeat/advance ... while/if there are any enemies in play"
  if (/cannot (?:defeat|advance)[^.]*(?:while|if) there are any enemies in play/i.test(low)) {
    const enemies = Object.values(state.cards).filter(
      (c) => (c.zone === 'staging' || c.zone === 'engaged') && state.catalog[c.cardCode]?.type === 'Enemy'
    );
    if (enemies.length > 0) {
      return { allowed: false, reason: `Cannot advance while ${enemies.length} enemy/enemies remain in play.` };
    }
  }

  // Universal Gate 2: "cannot defeat/advance ... while <Named Enemy/Location> is in play"
  const whileInPlayMatch = txt.match(
    /cannot (?:defeat|advance)[^.]*while (?:any )?([A-Z][a-zA-Z'’\- ]+?)(?: cards?| enemies| locations?)? (?:is|are) in play/i
  );
  if (whileInPlayMatch) {
    const targetName = whileInPlayMatch[1].trim();
    const blocking = findEncounterCardsByName(state, targetName, ['staging', 'engaged', 'activeLocation']);
    if (blocking.length > 0) {
      return { allowed: false, reason: `Cannot advance while ${targetName} is in play!` };
    }
    // Also check by trait
    const traitBlocking = Object.values(state.cards).filter(
      (c) =>
        (c.zone === 'staging' || c.zone === 'engaged' || c.zone === 'activeLocation') &&
        state.catalog[c.cardCode]?.traits.some((t) => t.toLowerCase() === targetName.toLowerCase())
    );
    if (traitBlocking.length > 0) {
      return { allowed: false, reason: `Cannot advance while ${targetName} cards are in play!` };
    }
  }

  // Universal Gate 3: Victory Points threshold ("at least X victory points" / "have X victory points")
  const vpMatch = low.match(/(?:at least|have|collected)\s+(\d+)\s+victory points/i);
  if (vpMatch) {
    const neededVp = parseInt(vpMatch[1], 10);
    const haveVp = getTotalVictoryPoints(state);
    if (haveVp < neededVp) {
      return { allowed: false, reason: `Need ${neededVp} Victory Points (${haveVp}/${neededVp}) to advance.` };
    }
  }

  // Universal Gate 4: Specific card in victory display ("unless <Name> is in their/the victory display")
  const vdMatch = txt.match(/unless ([A-Z][a-zA-Z'’\- ]+?) is in (?:their|the|your) victory display/i);
  if (vdMatch) {
    const reqName = normalizeCardName(vdMatch[1]);
    const hasIt = state.victoryDisplayIds.some(
      (id) => normalizeCardName(state.catalog[state.cards[id]?.cardCode]?.name ?? '') === reqName
    );
    if (!hasIt) {
      return { allowed: false, reason: `Cannot advance until ${vdMatch[1].trim()} is in the Victory Display.` };
    }
  }

  // Universal Gate 5: Claimed objectives ("unless they have at least X objective")
  const objMatch = low.match(/unless [^.]*(?:at least |all )?(\d+)\s+[^.]*objective/i);
  if (objMatch) {
    const neededObj = parseInt(objMatch[1], 10);
    const claimed = Object.values(state.cards).filter(
      (c) => c.zone === 'play' && state.catalog[c.cardCode]?.type === 'Objective'
    ).length;
    if (claimed < neededObj) {
      return { allowed: false, reason: `Need ${neededObj} claimed Objective(s) (${claimed}/${neededObj}) to advance.` };
    }
  }

  return { allowed: true };
}

export function checkScenarioImmediateVictory(state: GameState): boolean {
  if (state.gameOver) return true;
  if (checkBespokeImmediateConditions(state)) return true;

  const qDef = getActiveQuestDef(state);
  if (!qDef) return false;
  const low = (qDef.text || '').toLowerCase();

  // Universal "Once there are no enemies in play, the players have won"
  if (/once there are no enemies in play,\s*the players (?:have won|win)/i.test(low)) {
    const enemies = Object.values(state.cards).filter(
      (c) => (c.zone === 'staging' || c.zone === 'engaged') && state.catalog[c.cardCode]?.type === 'Enemy'
    );
    if (enemies.length === 0 && state.resolutionQueue.length === 0 && state.round >= 1) {
      triggerVictory(state, `All enemies defeated! You have won ${state.scenarioName}!`);
      return true;
    }
  }

  return false;
}

/* ============================================================================
 * 2. UNIVERSAL WHEN REVEALED, GUARDED, AMBUSH & CONDITION ATTACHMENTS
 * ========================================================================== */

export function resolveUniversalEncounterArrival(state: GameState, enc: CardInstance): void {
  const def = state.catalog[enc.cardCode];
  if (!def) return;

  // Initialize Time X counters if card enters play with Time
  const timeVal = getKeywordNumberFromDef(def, 'Time');
  if (timeVal > 0) {
    enc.tokens.time = timeVal;
    appendLog(state, `${def.name} enters play with ${timeVal} Time counters.`, 'info');
  }

  // Objective-Ally revealed from encounter deck (e.g. Ranger of Ithilien)
  if (def.type === 'Objective' && isObjectiveAllyCard(def)) {
    const low = (def.text || '').toLowerCase();
    if (/when revealed:.*takes? control of .* exhausted and committed/i.test(low)) {
      state.stagingAreaIds = state.stagingAreaIds.filter((id) => id !== enc.instanceId);
      enc.zone = 'play';
      enc.controllerId = state.firstPlayerId;
      enc.exhausted = true;
      enc.committedToQuest = true;
      enc.isObjectiveAlly = true;
      appendLog(state, `${def.name} joins ${state.players[state.firstPlayerId].name} committed to the quest!`, 'quest');
    }
  }

  // Guarded keyword on Objective cards
  if (def.type === 'Objective' && hasTextKeyword(def, 'Guarded')) {
    attachSetupGuardian(state, enc);
  }

  // Ambush keyword on Enemies (unless Barren Hills or similar ignores Ambush)
  const rules = getScenarioPhaseRules(state);
  if (def.type === 'Enemy' && enc.zone === 'staging' && hasTextKeyword(def, 'Ambush') && !rules.ignoreAmbush) {
    const engCost = getEffectiveStats(state, enc.instanceId).engagementCost;
    for (const pid of getActivePlayers(state)) {
      if (state.players[pid].threat >= engCost) {
        state.stagingAreaIds = state.stagingAreaIds.filter((id) => id !== enc.instanceId);
        enc.zone = 'engaged';
        enc.engagedPlayerId = pid;
        appendLog(
          state,
          `Ambush! ${def.name} (Eng ${engCost}) immediately engages ${state.players[pid].name}!`,
          'combat'
        );
        onUniversalEnemyEngaged(state, enc, pid);
        break;
      }
    }
  }
}

export function resolveUniversalWhenRevealed(state: GameState, enc: CardInstance): void {
  const def = state.catalog[enc.cardCode];
  if (!def) return;
  const txt = def.text || '';
  const wrIdx = txt.toLowerCase().indexOf('when revealed:');
  if (wrIdx < 0) return;

  const wrText = txt.slice(wrIdx + 'when revealed:'.length).trim();
  const low = wrText.toLowerCase();
  const activePlayers = getActivePlayers(state);
  const numPlayers = activePlayers.length;
  const xVal = evaluateDynamicX(state, def) ?? numPlayers;
  let triggeredAny = false;

  // 1. Condition / Tentacle Attachment treachery (Sacked!, Shadow of Fear, Watchful Eyes, Freezing Cold, Wrapped!, Iron Shackles, etc.)
  if (
    def.type === 'Treachery' &&
    (/counts as a (?:condition|tentacle) attachment/i.test(low) ||
      /attach (?:this card|[a-z'’\- ]+?) to (?:a|one of his) hero/i.test(low))
  ) {
    const heroes = getPlayerHeroesInPlay(state, state.firstPlayerId);
    if (heroes.length > 0) {
      // Pick hero without duplicate copy of this attachment if possible
      const targetHero =
        heroes.find((h) => !getAttachmentsOn(state, h.instanceId).some((a) => a.cardCode === enc.cardCode)) ??
        heroes[0];
      state.encounterDiscardIds = state.encounterDiscardIds.filter((id) => id !== enc.instanceId);
      enc.zone = 'play';
      enc.attachedToId = targetHero.instanceId;
      enc.controllerId = 'encounter';
      enc.conditionFromEncounter = true;
      appendLog(
        state,
        `${def.name} attached to ${state.catalog[targetHero.cardCode]?.name}!`,
        'warning'
      );
      triggeredAny = true;
    }
  }

  // 2. Immediately travel to this location (Dreadful Gap, etc.)
  if (def.type === 'Location' && /immediately travel to/i.test(low)) {
    makeLocationActive(state, enc);
    appendLog(state, `${def.name} When Revealed: Immediately becomes the Active Location!`, 'warning');
    triggeredAny = true;
  }

  // 3. Threat raises
  if (/raise(?:s)? (?:his|their) threat by the total threat of all cards in the staging area/i.test(low)) {
    const stThreat = getTotalStagingThreat(state);
    for (const pid of activePlayers) {
      modifyThreat(state, pid, stThreat, def.name);
    }
    triggeredAny = true;
  } else if (/raise(?:s)? (?:his|their) threat by (\d+) for each character (?:he controls )?that is not (?:currently )?committed/i.test(low)) {
    const m = low.match(/by (\d+) for each character/i);
    const mult = m ? parseInt(m[1], 10) : 1;
    for (const pid of activePlayers) {
      const uncommitted = getPlayerCharactersInPlay(state, pid).filter((c) => !c.committedToQuest).length;
      if (uncommitted > 0) modifyThreat(state, pid, uncommitted * mult, def.name);
    }
    triggeredAny = true;
  } else if (/raise(?:s)? (?:his|their) threat by (\d+) for each enemy in the staging area/i.test(low)) {
    const m = low.match(/by (\d+) for each enemy/i);
    const mult = m ? parseInt(m[1], 10) : 1;
    const stagingEnemies = state.stagingAreaIds.filter(
      (id) => state.catalog[state.cards[id]?.cardCode]?.type === 'Enemy'
    ).length;
    if (stagingEnemies > 0) {
      for (const pid of activePlayers) modifyThreat(state, pid, stagingEnemies * mult, def.name);
    }
    triggeredAny = true;
  } else if (/raise the threat of the player guarding gollum by (\d+)/i.test(low)) {
    const m = low.match(/by (\d+)/i);
    const guardPid = String(state.scenarioFlags.gollumGuardPlayerId ?? state.firstPlayerId);
    if (m) modifyThreat(state, guardPid, parseInt(m[1], 10), def.name);
    triggeredAny = true;
  } else {
    const simpleThreat = low.match(
      /(?:each player(?: must)? raises? (?:his|their)|raise each player's) threat by (\d+|x)/i
    );
    if (simpleThreat) {
      const amt = simpleThreat[1] === 'x' ? xVal : parseInt(simpleThreat[1], 10);
      for (const pid of activePlayers) modifyThreat(state, pid, amt, def.name);
      triggeredAny = true;
    }
  }

  // 4. Damage effects
  const exhDmg = low.match(/deal (\d+|x) damage to each exhausted character/i);
  if (exhDmg) {
    const dmg = exhDmg[1] === 'x' ? xVal : parseInt(exhDmg[1], 10);
    for (const ch of getAllCharactersInPlay(state).filter((c) => c.exhausted)) {
      dealDamage(state, ch.instanceId, dmg, def.name);
    }
    triggeredAny = true;
  }

  const questDmg = low.match(/deal (\d+|x) damage to each (?:character (?:currently )?committed to|questing character)/i);
  if (questDmg) {
    const dmg = questDmg[1] === 'x' ? xVal : parseInt(questDmg[1], 10);
    for (const ch of getAllCharactersInPlay(state).filter((c) => c.committedToQuest)) {
      dealDamage(state, ch.instanceId, dmg, def.name);
    }
    triggeredAny = true;
  }

  const woundedDmg = low.match(/deal (\d+) damage to each wounded character/i);
  if (woundedDmg) {
    const dmg = parseInt(woundedDmg[1], 10);
    for (const ch of getAllCharactersInPlay(state).filter((c) => c.tokens.damage > 0)) {
      dealDamage(state, ch.instanceId, dmg, def.name);
    }
    triggeredAny = true;
  }

  const noAttDmg = low.match(/deal (\d+) damage to each character without (?:any )?attachments/i);
  if (noAttDmg) {
    const dmg = parseInt(noAttDmg[1], 10);
    for (const ch of getAllCharactersInPlay(state).filter((c) => getAttachmentsOn(state, c.instanceId).length === 0)) {
      dealDamage(state, ch.instanceId, dmg, def.name);
    }
    triggeredAny = true;
  }

  const threatThreshDmg = low.match(
    /deal (\d+) damage to each character controlled by each player with a threat of (\d+) or higher/i
  );
  if (threatThreshDmg) {
    const dmg = parseInt(threatThreshDmg[1], 10);
    const thresh = parseInt(threatThreshDmg[2], 10);
    for (const pid of activePlayers) {
      if (state.players[pid].threat >= thresh) {
        for (const ch of getPlayerCharactersInPlay(state, pid)) {
          dealDamage(state, ch.instanceId, dmg, def.name);
        }
      }
    }
    triggeredAny = true;
  }

  const singleHeroDmg = low.match(/deal (\d+) damage to a hero controlled by/i);
  if (singleHeroDmg) {
    const dmg = parseInt(singleHeroDmg[1], 10);
    const heroes = getPlayerHeroesInPlay(state, state.firstPlayerId);
    if (heroes.length === 1) {
      dealDamage(state, heroes[0].instanceId, dmg, def.name);
    } else if (heroes.length > 1) {
      state.pendingChoice = {
        id: nextId(state, 'choice'),
        playerId: state.firstPlayerId,
        type: 'select_target',
        title: `${def.name} — When Revealed`,
        prompt: `Choose a Hero to suffer ${dmg} damage.`,
        options: heroes.map((h) => ({
          id: h.instanceId,
          label: state.catalog[h.cardCode]?.name ?? h.cardCode,
          cardCode: h.cardCode,
          targetInstanceId: h.instanceId,
        })),
        minSelect: 1,
        maxSelect: 1,
        canCancel: false,
        sourceCardCode: def.code,
        effectKind: 'scenario_deal_damage',
        effectPayload: { damage: dmg, sourceName: def.name },
      };
    }
    triggeredAny = true;
  }

  // 5. Willpower / Threat / Attack temporary modifiers
  const wpDebuff = low.match(/each (?:questing character|character (?:currently )?committed to a quest) gets (-\d+)\s*willpower/i);
  if (wpDebuff) {
    const delta = parseInt(wpDebuff[1], 10);
    applyModifier(state, {
      sourceInstanceId: enc.instanceId,
      sourceName: def.name,
      targetFilter: { committedToQuest: true, zone: 'play' },
      stat: 'willpower',
      operation: 'ADD',
      value: delta,
      duration: 'end_of_phase',
    });
    appendLog(state, `${def.name}: All questing characters get ${delta} Willpower this phase!`, 'warning');
    triggeredAny = true;
  }

  const stagingThreatBuff = low.match(
    /each (location|enemy|enemy and (?:each )?location) (?:currently )?in the staging area gets \+(\d+)\s*threat/i
  );
  if (stagingThreatBuff) {
    const scope = stagingThreatBuff[1];
    const bonus = parseInt(stagingThreatBuff[2], 10);
    let hit = 0;
    for (const sid of state.stagingAreaIds) {
      const sc = state.cards[sid];
      const sd = sc ? state.catalog[sc.cardCode] : undefined;
      if (!sd) continue;
      if (
        (scope === 'location' && sd.type === 'Location') ||
        (scope === 'enemy' && sd.type === 'Enemy') ||
        (scope.includes('enemy') && scope.includes('location') && (sd.type === 'Enemy' || sd.type === 'Location'))
      ) {
        applyModifier(state, {
          sourceInstanceId: enc.instanceId,
          sourceName: def.name,
          targetInstanceId: sid,
          stat: 'threat',
          operation: 'ADD',
          value: bonus,
          duration: 'end_of_phase',
        });
        hit += 1;
      }
    }
    if (hit > 0) {
      appendLog(state, `${def.name}: +${bonus} Threat to ${hit} card(s) in the staging area!`, 'warning');
    } else if (/gains? surge/i.test(low)) {
      state.resolutionQueue.unshift({ kind: 'reveal_encounter_card', payload: { reason: `Surge (${def.name})` } });
    }
    triggeredAny = true;
  }

  const selfAtkBuff = low.match(/gets \+(\d+)\s*attack until the end of the (round|phase)/i);
  if (selfAtkBuff && def.type === 'Enemy') {
    const bonus = parseInt(selfAtkBuff[1], 10);
    applyModifier(state, {
      sourceInstanceId: enc.instanceId,
      sourceName: def.name,
      targetInstanceId: enc.instanceId,
      stat: 'attack',
      operation: 'ADD',
      value: bonus,
      duration: selfAtkBuff[2] === 'round' ? 'end_of_round' : 'end_of_phase',
    });
    triggeredAny = true;
  }

  // 6. Progress removal (Despair, Cave In, Impassable Chasm, Slick Footing, Flooding)
  if (/remove all progress tokens from (?:the current quest|that location|all )/i.test(low)) {
    if (low.includes('current quest')) {
      state.questProgress = 0;
      appendLog(state, `${def.name}: Removed all progress from the current quest!`, 'warning');
      triggeredAny = true;
    }
    if (low.includes('active location') && state.activeLocationId && state.cards[state.activeLocationId]) {
      const al = state.cards[state.activeLocationId];
      al.tokens.progress = 0;
      if (/return it to the staging area/i.test(low)) {
        al.zone = 'staging';
        state.stagingAreaIds.push(al.instanceId);
        state.activeLocationId = null;
        appendLog(state, `${def.name}: Returned active location to the staging area!`, 'warning');
      }
      triggeredAny = true;
    }
    if (/all ([a-z]+) locations/i.test(low)) {
      const m = low.match(/all ([a-z]+) locations/i);
      const tr = m?.[1];
      for (const c of Object.values(state.cards)) {
        if ((c.zone === 'staging' || c.zone === 'activeLocation') && state.catalog[c.cardCode]?.traits.some((t) => t.toLowerCase() === tr)) {
          c.tokens.progress = 0;
        }
      }
      triggeredAny = true;
    }
  } else {
    const remProg = low.match(/remove (\d+) progress token(?:s)? from the current quest/i);
    if (remProg) {
      const n = parseInt(remProg[1], 10);
      state.questProgress = Math.max(0, state.questProgress - n);
      appendLog(state, `${def.name}: Removed up to ${n} progress from the current quest.`, 'warning');
      triggeredAny = true;
    }
  }

  // 7. Discard resources from heroes (Old Wives' Tales, Bitter Wind)
  const discRes = low.match(/discard (\d+) resource(?:s)? from each hero/i);
  if (discRes) {
    const amt = parseInt(discRes[1], 10);
    const exhaustIfCant = /exhaust any hero that could not/i.test(low);
    for (const pid of activePlayers) {
      for (const h of getPlayerHeroesInPlay(state, pid)) {
        if (h.tokens.resources >= amt) {
          h.tokens.resources -= amt;
        } else {
          h.tokens.resources = 0;
          if (exhaustIfCant) h.exhausted = true;
        }
      }
    }
    appendLog(state, `${def.name}: Discarded up to ${amt} resource(s) from each Hero.`, 'warning');
    triggeredAny = true;
  }

  // 8. Exhaust all ready characters (Avalanche!, Sleeping Sentry)
  if (/exhaust (?:each|all) ready character/i.test(low)) {
    const commitToo = /commit .* to the quest/i.test(low) && state.phase === 'Quest';
    for (const ch of getAllCharactersInPlay(state)) {
      if (!ch.exhausted) {
        ch.exhausted = true;
        if (commitToo) ch.committedToQuest = true;
      }
    }
    appendLog(state, `${def.name}: Exhausted all ready characters!`, 'warning');
    triggeredAny = true;
  }

  // 9. Discard cards from hand (Cut Off, Eyes of the Forest, Treacherous Fog)
  if (/discard(?:s)? all ally cards from (?:his|their) hand/i.test(low)) {
    for (const pid of activePlayers) {
      for (const c of getPlayerHand(state, pid)) {
        if (state.catalog[c.cardCode]?.type === 'Ally') c.zone = 'discard';
      }
    }
    appendLog(state, `${def.name}: All Ally cards discarded from players' hands!`, 'warning');
    triggeredAny = true;
  } else if (/discard(?:s)? all event cards (?:in|from) (?:his|their) hand/i.test(low)) {
    for (const pid of activePlayers) {
      for (const c of getPlayerHand(state, pid)) {
        if (state.catalog[c.cardCode]?.type === 'Event') c.zone = 'discard';
      }
    }
    appendLog(state, `${def.name}: All Event cards discarded from players' hands!`, 'warning');
    triggeredAny = true;
  } else if (/each player with a threat of (\d+) or higher chooses and discards (\d+) card/i.test(low)) {
    const m = low.match(/threat of (\d+) or higher chooses and discards (\d+) card/i);
    if (m) {
      const thresh = parseInt(m[1], 10);
      const cnt = parseInt(m[2], 10);
      for (const pid of activePlayers) {
        if (state.players[pid].threat >= thresh) {
          const hand = getPlayerHand(state, pid);
          for (let i = 0; i < Math.min(cnt, hand.length); i += 1) {
            hand[i].zone = 'discard';
          }
        }
      }
      triggeredAny = true;
    }
  }

  // 10. Discard top X cards from player deck (Wasted Provisions)
  const millMatch = low.match(/discard the top (\d+) cards from the deck/i);
  if (millMatch) {
    const n = parseInt(millMatch[1], 10);
    const deck = Object.values(state.cards).filter((c) => c.ownerId === state.firstPlayerId && c.zone === 'deck');
    for (let i = 0; i < Math.min(n, deck.length); i += 1) {
      deck[i].zone = 'discard';
      deck[i].faceDown = false;
    }
    appendLog(state, `${def.name}: Discarded top ${Math.min(n, deck.length)} cards from deck!`, 'warning');
    triggeredAny = true;
  }

  // 11. Reveal X additional cards (Massing at Night, Massing in the Deep, Orc Horn Blower)
  const revAddMatch = low.match(/reveal (\d+|x) (?:additional )?card(?:s)? from the encounter deck/i);
  if (revAddMatch) {
    const count = revAddMatch[1] === 'x' ? xVal : Math.min(3, parseInt(revAddMatch[1], 10));
    appendLog(state, `${def.name}: Revealing ${count} additional encounter card(s)!`, 'warning');
    for (let i = 0; i < count; i += 1) {
      state.resolutionQueue.unshift({
        kind: 'reveal_encounter_card',
        payload: { reason: def.name },
      });
    }
    triggeredAny = true;
  }

  // 12. Immediate engagement (Goblin Follower, Orc Ambush, Ill Purpose)
  if (/engages the (?:first|last) player/i.test(low) && def.type === 'Enemy' && enc.zone === 'staging') {
    state.stagingAreaIds = state.stagingAreaIds.filter((id) => id !== enc.instanceId);
    enc.zone = 'engaged';
    enc.engagedPlayerId = state.firstPlayerId;
    appendLog(state, `${def.name} immediately engages ${state.players[state.firstPlayerId].name}!`, 'combat');
    onUniversalEnemyEngaged(state, enc, state.firstPlayerId);
    triggeredAny = true;
  } else if (/all (?:([a-z]+) )?enemies in the staging area engage/i.test(low)) {
    const m = low.match(/all (?:([a-z]+) )?enemies in the staging area engage/i);
    const traitFilter = m?.[1]?.toLowerCase();
    const matching = state.stagingAreaIds
      .map((id) => state.cards[id])
      .filter((c): c is CardInstance => {
        if (!c || state.catalog[c.cardCode]?.type !== 'Enemy') return false;
        if (traitFilter) {
          return state.catalog[c.cardCode].traits.some((t) => t.toLowerCase() === traitFilter);
        }
        return true;
      });
    for (const e of matching) {
      state.stagingAreaIds = state.stagingAreaIds.filter((id) => id !== e.instanceId);
      e.zone = 'engaged';
      e.engagedPlayerId = state.firstPlayerId;
      onUniversalEnemyEngaged(state, e, state.firstPlayerId);
    }
    if (matching.length > 0) {
      appendLog(state, `${def.name}: ${matching.length} enemy/enemies immediately engaged!`, 'combat');
    }
    triggeredAny = true;
  }

  // 13. Chance Encounter: put top enemy from encounter discard pile into play engaged
  if (/put the top enemy in the encounter discard pile into play/i.test(low)) {
    const topEnemyId = [...state.encounterDiscardIds]
      .reverse()
      .find((id) => state.catalog[state.cards[id]?.cardCode]?.type === 'Enemy');
    if (topEnemyId) {
      const e = state.cards[topEnemyId];
      state.encounterDiscardIds = state.encounterDiscardIds.filter((id) => id !== topEnemyId);
      e.zone = 'engaged';
      e.engagedPlayerId = state.firstPlayerId;
      e.faceDown = false;
      appendLog(state, `${def.name}: ${state.catalog[e.cardCode]?.name} returns from discard engaged with you!`, 'combat');
    } else if (/gains? surge/i.test(low)) {
      state.resolutionQueue.unshift({ kind: 'reveal_encounter_card', payload: { reason: `Surge (${def.name})` } });
    }
    triggeredAny = true;
  }

  // 14. Place resources on Gollum (Dead Marshes)
  const gollumRes = low.match(/place (\d+) resource token(?:s)? on gollum/i);
  if (gollumRes) {
    const gollum = findEncounterCardsByName(state, 'Gollum', ['staging'])[0];
    if (gollum) {
      gollum.tokens.resources += parseInt(gollumRes[1], 10);
      appendLog(state, `${def.name}: +${gollumRes[1]} resource(s) on Gollum (${gollum.tokens.resources}/8).`, 'warning');
    }
    triggeredAny = true;
  }

  if (!triggeredAny) {
    appendLog(state, `${def.name} When Revealed resolved: ${wrText.slice(0, 140)}`, 'warning');
  }
}

/* ============================================================================
 * 3. UNIVERSAL TRAVEL COST, FORCED TRAVEL & TRAVEL RESPONSES
 * ========================================================================== */

export function canPayUniversalTravelCost(state: GameState, locInst: CardInstance): boolean {
  const def = state.catalog[locInst.cardCode];
  if (!def) return false;
  const rules = getScenarioPhaseRules(state);
  const low = (def.text || '').toLowerCase();

  // Blocked by Quest trait restriction (e.g. Massing at Osgiliath East Bank / West Bank)
  if (
    rules.blockedTravelTraits.some((bt) =>
      def.traits.some((t) => t.toLowerCase() === bt.toLowerCase())
    )
  ) {
    return false;
  }

  // "Players cannot travel to <Name> except through/by quest card effects"
  if (/cannot travel to .* except/i.test(low)) {
    return false;
  }

  // "Travel: Players must complete stage one..." (Rhosgobel)
  if (/travel:.*complete stage one/i.test(low) && state.currentQuestIndex === 0) {
    return false;
  }

  const trIdx = low.indexOf('travel:');
  if (trIdx < 0) return true;
  const trText = low.slice(trIdx + 'travel:'.length).split('\n')[0];

  // Exhaust X hero(es)
  const exhHero = trText.match(/exhaust (\d+|a|1) hero/i);
  if (exhHero) {
    const n = exhHero[1] === 'a' ? 1 : parseInt(exhHero[1], 10) || 1;
    const eachPlayer = /each player/i.test(trText);
    const pids = eachPlayer ? getActivePlayers(state) : [state.firstPlayerId];
    return pids.every((pid) => getPlayerHeroesInPlay(state, pid).filter((h) => !h.exhausted).length >= n);
  }

  // Exhaust X character(s)
  const exhChar = trText.match(/exhaust (\d+|a|1) character/i);
  if (exhChar) {
    const n = exhChar[1] === 'a' ? 1 : parseInt(exhChar[1], 10) || 1;
    const eachPlayer = /each player/i.test(trText);
    const pids = eachPlayer ? getActivePlayers(state) : [state.firstPlayerId];
    return pids.every((pid) => getPlayerCharactersInPlay(state, pid).filter((c) => !c.exhausted).length >= n);
  }

  // Exhaust a Cave Torch (Lightless Passage)
  if (/exhaust a cave torch/i.test(trText)) {
    const torch = findEncounterCardsByName(state, 'Cave Torch', ['play'])[0];
    return Boolean(torch && !torch.exhausted);
  }

  // Discard X event card(s) from hand
  const discEvent = trText.match(/discard (\d+|a|1) event card/i);
  if (discEvent) {
    const n = discEvent[1] === 'a' ? 1 : parseInt(discEvent[1], 10) || 1;
    return getPlayerHand(state, state.firstPlayerId).filter((c) => state.catalog[c.cardCode]?.type === 'Event').length >= n;
  }

  // Discard X card(s) from hand
  const discHand = trText.match(/discard (\d+|a|1) card(?:s)? from (?:his|their) hand/i);
  if (discHand) {
    const n = discHand[1] === 'a' ? 1 : parseInt(discHand[1], 10) || 1;
    return getPlayerHand(state, state.firstPlayerId).length >= n;
  }

  // Spend X resource(s)
  const spendRes = trText.match(/(?:spend|pay) (\d+) resource/i);
  if (spendRes) {
    const n = parseInt(spendRes[1], 10);
    const totalRes = getPlayerHeroesInPlay(state, state.firstPlayerId).reduce(
      (s, h) => s + h.tokens.resources,
      0
    );
    return totalRes >= n;
  }

  return true;
}

export function getForcedTravelLocationId(state: GameState): string | null {
  for (const sid of state.stagingAreaIds) {
    const loc = state.cards[sid];
    const def = loc ? state.catalog[loc.cardCode] : undefined;
    if (!loc || !def || def.type !== 'Location') continue;
    const low = (def.text || '').toLowerCase();
    if (
      /when faced with the option to travel, the players must travel to/i.test(low) &&
      canPayUniversalTravelCost(state, loc)
    ) {
      return loc.instanceId;
    }
  }
  return null;
}

export function executeUniversalTravel(state: GameState, locInst: CardInstance): void {
  const def = state.catalog[locInst.cardCode];
  if (!def) return;
  const low = (def.text || '').toLowerCase();
  const activePlayers = getActivePlayers(state);

  // Execute Travel: cost
  const trIdx = low.indexOf('travel:');
  if (trIdx >= 0) {
    const trText = low.slice(trIdx + 'travel:'.length).split('\n')[0];

    const raiseThreat = trText.match(/raise(?:s)? (?:his|their) threat by (\d+)/i);
    if (raiseThreat) {
      const n = parseInt(raiseThreat[1], 10);
      const pids = /each player/i.test(trText) ? activePlayers : [state.firstPlayerId];
      for (const pid of pids) modifyThreat(state, pid, n, `${def.name} Travel`);
    }

    const exhHero = trText.match(/exhaust (\d+|a|1) hero/i);
    if (exhHero) {
      const n = exhHero[1] === 'a' ? 1 : parseInt(exhHero[1], 10) || 1;
      const pids = /each player/i.test(trText) ? activePlayers : [state.firstPlayerId];
      for (const pid of pids) {
        const ready = getPlayerHeroesInPlay(state, pid).filter((h) => !h.exhausted);
        for (let i = 0; i < Math.min(n, ready.length); i += 1) {
          exhaustCharacter(state, ready[i].instanceId);
        }
      }
    } else {
      const exhChar = trText.match(/exhaust (\d+|a|1) character/i);
      if (exhChar) {
        const n = exhChar[1] === 'a' ? 1 : parseInt(exhChar[1], 10) || 1;
        const pids = /each player/i.test(trText) ? activePlayers : [state.firstPlayerId];
        for (const pid of pids) {
          const ready = getPlayerCharactersInPlay(state, pid).filter((c) => !c.exhausted);
          for (let i = 0; i < Math.min(n, ready.length); i += 1) {
            exhaustCharacter(state, ready[i].instanceId);
          }
        }
      }
    }

    if (/exhaust a cave torch/i.test(trText)) {
      const torch = findEncounterCardsByName(state, 'Cave Torch', ['play'])[0];
      if (torch) torch.exhausted = true;
    }

    const dealDmg = trText.match(/deal (\d+) damage to (\d+|a) character/i);
    if (dealDmg) {
      const dmg = parseInt(dealDmg[1], 10);
      for (const pid of activePlayers) {
        const ch = getPlayerCharactersInPlay(state, pid)[0];
        if (ch) dealDamage(state, ch.instanceId, dmg, `${def.name} Travel`);
      }
    }

    const discEv = trText.match(/discard (\d+|a|1) event card/i);
    if (discEv) {
      const ev = getPlayerHand(state, state.firstPlayerId).find((c) => state.catalog[c.cardCode]?.type === 'Event');
      if (ev) ev.zone = 'discard';
    } else {
      const discCards = trText.match(/discard (\d+|a|1) card(?:s)? from (?:his|their) hand/i);
      if (discCards) {
        const n = discCards[1] === 'a' ? 1 : parseInt(discCards[1], 10) || 1;
        const hand = getPlayerHand(state, state.firstPlayerId);
        for (let i = 0; i < Math.min(n, hand.length); i += 1) {
          hand[i].zone = 'discard';
        }
      }
    }

    if (/reveal the top card of the encounter deck/i.test(trText)) {
      state.resolutionQueue.push({
        kind: 'reveal_encounter_card',
        payload: { reason: `${def.name} Travel` },
      });
    }

    const spendRes = trText.match(/(?:spend|pay) (\d+) resource/i);
    if (spendRes) {
      let rem = parseInt(spendRes[1], 10);
      for (const h of getPlayerHeroesInPlay(state, state.firstPlayerId)) {
        const take = Math.min(rem, h.tokens.resources);
        h.tokens.resources -= take;
        rem -= take;
        if (rem <= 0) break;
      }
    }

    // The Dimrill Stair: reshuffle locations in discard & victory display, reduce threat by 11
    if (/reshuffle all locations in the discard pile/i.test(trText)) {
      let moved = 0;
      const toMove = [
        ...state.encounterDiscardIds.filter((id) => state.catalog[state.cards[id]?.cardCode]?.type === 'Location'),
        ...state.victoryDisplayIds.filter((id) => state.catalog[state.cards[id]?.cardCode]?.type === 'Location'),
      ];
      for (const id of toMove) {
        state.encounterDiscardIds = state.encounterDiscardIds.filter((x) => x !== id);
        state.victoryDisplayIds = state.victoryDisplayIds.filter((x) => x !== id);
        const c = state.cards[id];
        if (c) {
          c.zone = 'encounterDeck';
          c.faceDown = true;
          state.encounterDeckIds.push(id);
          moved += 1;
        }
      }
      state.encounterDeckIds = shuffleIds(state.encounterDeckIds);
      if (moved >= 2) {
        for (const pid of activePlayers) modifyThreat(state, pid, -11, 'The Dimrill Stair');
      }
    }
  }

  // Execute Forced / Response: After traveling to <Location>
  const norm = normalizeCardName(def.name);
  if (norm === 'thebrownlands' || /after (?:the players|you) travel to .* place 1 progress token on it/i.test(low)) {
    addProgressToLocation(state, locInst.instanceId, 1, def.name);
  } else if (norm === 'towergate' || /places the top card of his deck, face down .* "orc guard"/i.test(low)) {
    for (const pid of activePlayers) {
      spawnOrcGuardForPlayer(state, pid, 'Tower Gate');
    }
  } else if (norm === 'beepastures') {
    const grim = findEncounterCardsByName(state, 'Grimbeorn the Old', ['encounterDeck', 'encounterDiscard'])[0];
    if (grim) {
      moveCardToStaging(state, grim, 'Bee Pastures: Grimbeorn the Old added to the Staging Area!');
      state.encounterDeckIds = shuffleIds(state.encounterDeckIds);
    }
  } else if (norm === 'makeshiftpassage') {
    state.questProgress += 2;
    appendLog(state, 'Makeshift Passage Forced: Placed 2 progress directly on the Quest card!', 'quest');
  } else if (norm === 'fensandmires') {
    const gollum = findEncounterCardsByName(state, 'Gollum', ['staging'])[0];
    if (gollum) {
      gollum.tokens.resources += 1;
      appendLog(state, 'Fens and Mires Forced: Placed 1 resource token on Gollum.', 'warning');
    }
  } else if (norm === 'ruinedroad') {
    addProgressToLocation(state, locInst.instanceId, 2, 'Ruined Road Response');
  } else if (norm === 'thenorthstar') {
    const topDiscId = state.encounterDiscardIds.pop();
    if (topDiscId && state.cards[topDiscId]) {
      const c = state.cards[topDiscId];
      moveCardToStaging(state, c, `The North Star Forced: Moved ${state.catalog[c.cardCode]?.name} from discard to Staging Area!`);
      resolveUniversalWhenRevealed(state, c);
    }
  }
}

/* ============================================================================
 * 4. UNIVERSAL ENEMY ENGAGEMENT, COMBAT, ARCHERY & SHADOW ENGINE
 * ========================================================================== */

export function onUniversalEnemyEngaged(
  state: GameState,
  enemyInst: CardInstance,
  playerId: string
): void {
  const def = state.catalog[enemyInst.cardCode];
  if (!def) return;
  const low = (def.text || '').toLowerCase();

  // Staging aura: Knees of the Mountain ("After an enemy engages a player, it gets +1 Attack until end of round")
  for (const sid of state.stagingAreaIds) {
    const sd = state.catalog[state.cards[sid]?.cardCode];
    if (sd && /after an enemy engages a player.*gets \+(\d+)\s*attack/i.test((sd.text || '').toLowerCase())) {
      applyModifier(state, {
        sourceInstanceId: sid,
        sourceName: sd.name,
        targetInstanceId: enemyInst.instanceId,
        stat: 'attack',
        operation: 'ADD',
        value: 1,
        duration: 'end_of_round',
      });
    }
  }

  // Own "Forced: After <Enemy> engages a player..."
  if (/forced:.*after .* engages .* gets \+(\d+)\s*attack until the end of the round/i.test(low)) {
    const m = low.match(/gets \+(\d+)\s*attack/i);
    if (m) {
      applyModifier(state, {
        sourceInstanceId: enemyInst.instanceId,
        sourceName: `${def.name} Forced`,
        targetInstanceId: enemyInst.instanceId,
        stat: 'attack',
        operation: 'ADD',
        value: parseInt(m[1], 10),
        duration: 'end_of_round',
      });
    }
  }

  // Goblin Taskmaster: deals 2 damage to 1 character he controls
  const engDmg = low.match(/after .* engages (?:a player|you),? (?:that player )?deals? (\d+) damage to (?:1|a single) (hero|character)/i);
  if (engDmg) {
    const dmg = parseInt(engDmg[1], 10);
    const targets =
      engDmg[2] === 'hero'
        ? getPlayerHeroesInPlay(state, playerId)
        : getPlayerCharactersInPlay(state, playerId);
    if (targets.length === 1) {
      dealDamage(state, targets[0].instanceId, dmg, `${def.name} Forced`);
    } else if (targets.length > 1) {
      state.pendingChoice = {
        id: nextId(state, 'choice'),
        playerId,
        type: 'select_target',
        title: `${def.name} — Forced`,
        prompt: `Choose 1 ${engDmg[2]} to suffer ${dmg} damage.`,
        options: targets.map((t) => ({
          id: t.instanceId,
          label: state.catalog[t.cardCode]?.name ?? t.cardCode,
          cardCode: t.cardCode,
          targetInstanceId: t.instanceId,
        })),
        minSelect: 1,
        maxSelect: 1,
        canCancel: false,
        sourceCardCode: def.code,
        effectKind: 'scenario_deal_damage',
        effectPayload: { damage: dmg, sourceName: def.name },
      };
    }
  }

  // Mirkwood Bats (RtM): deal 1 damage to each character controlled by player
  const engAllDmg = low.match(/after .* engages a player,? deal (\d+) damage to each character/i);
  if (engAllDmg) {
    const dmg = parseInt(engAllDmg[1], 10);
    for (const ch of getPlayerCharactersInPlay(state, playerId)) {
      dealDamage(state, ch.instanceId, dmg, `${def.name} Forced`);
    }
  }

  // Orc Raiders: discard 2 attachments
  const engAtt = low.match(/after .* engages a player,? that player discards (\d+) attachment/i);
  if (engAtt) {
    const n = parseInt(engAtt[1], 10);
    const atts = Object.values(state.cards).filter(
      (c) => c.zone === 'play' && c.controllerId === playerId && c.attachedToId !== null && !c.conditionFromEncounter
    );
    for (let i = 0; i < Math.min(n, atts.length); i += 1) {
      discardCardFromPlay(state, atts[i].instanceId, 'forced');
    }
    if (atts.length > 0) {
      appendLog(state, `${def.name} Forced: Discarded ${Math.min(n, atts.length)} attachment(s)!`, 'warning');
    }
  }
}

export function onUniversalEnemyAfterAttack(
  state: GameState,
  enemyInst: CardInstance,
  defendingPlayerId: string,
  shadowHadEffect: boolean,
  damageDealt: number,
  excessDamage: number,
  damagedCharId: string | null,
  destroyedChar: boolean,
  hadResolvedShadow?: boolean
): void {
  const def = state.catalog[enemyInst.cardCode];
  if (!def) return;
  const low = (def.text || '').toLowerCase();
  const norm = normalizeCardName(def.name);

  // Hill Troll: Excess combat damage -> threat increase!
  if (excessDamage > 0 && /excess combat damage .* assigned as an increase to your threat/i.test(low)) {
    modifyThreat(state, defendingPlayerId, excessDamage, `${def.name} (Excess Damage)`);
  }

  // Cave-troll: Excess combat damage -> spill to another character!
  if (excessDamage > 0 && /for each excess point of combat damage .* damage another character/i.test(low)) {
    const other = getPlayerCharactersInPlay(state, defendingPlayerId).find(
      (c) => c.instanceId !== damagedCharId
    );
    if (other) {
      dealDamage(state, other.instanceId, excessDamage, `${def.name} (Excess Spill)`);
    }
  }

  // Muck Adder: If damages a character, discard that character!
  if (damageDealt > 0 && damagedCharId && /if .* damages a character, discard that character/i.test(low)) {
    const ch = state.cards[damagedCharId];
    if (ch && ch.zone === 'play') {
      appendLog(state, `${def.name} venom! ${state.catalog[ch.cardCode]?.name} is discarded from play!`, 'warning');
      discardCardFromPlay(state, damagedCharId, 'forced');
    }
  }

  // Wainriders: Each damage dealt raises defending player's threat by 1
  if (damageDealt > 0 && /each damage dealt by .* raises the defending player's threat by (\d+)/i.test(low)) {
    const m = low.match(/by (\d+)/i);
    modifyThreat(state, defendingPlayerId, damageDealt * (m ? parseInt(m[1], 10) : 1), def.name);
  }

  // Marsh Adder: Each time attacks, raise threat by 1
  if (/each time .* attacks you, raise your threat by (\d+)/i.test(low)) {
    const m = low.match(/by (\d+)/i);
    if (m) modifyThreat(state, defendingPlayerId, parseInt(m[1], 10), `${def.name} Forced`);
  }

  // Louis Troll Aura: While Louis is engaged, all Troll enemies raise defending player's threat by 3 after attacking
  if (def.traits.some((t) => t.toLowerCase() === 'troll')) {
    const louisEngaged = findEncounterCardsByName(state, 'Louis', ['engaged']).length > 0;
    if (louisEngaged) {
      modifyThreat(state, defendingPlayerId, 3, 'Louis (Troll Aura)');
    }
  }

  // Misty Mountain Goblins: after attacks, remove 1 progress from current quest
  const remProg = low.match(/after .* attacks,? remove (\d+) progress token(?:s)? from the current quest/i);
  if (remProg) {
    const n = parseInt(remProg[1], 10);
    state.questProgress = Math.max(0, state.questProgress - n);
    appendLog(state, `${def.name} Forced: Removed ${n} progress from the current quest.`, 'warning');
  }

  // Chieftain Ufthak: after attacks, place 1 resource token on him
  if (/after .* attacks,? place (\d+) resource token/i.test(low) && enemyInst.zone === 'engaged') {
    const m = low.match(/place (\d+) resource token/i);
    addResources(state, enemyInst.instanceId, m ? parseInt(m[1], 10) : 1, `${def.name} Forced`);
  }

  // Nazgûl of Dol Guldur: after a shadow effect resolves (NOT if canceled via Hasty Stroke, FAQ 1.1 p.11), engaged player must discard 1 character
  if (norm === 'nazgulofdolguldur' && Boolean(hadResolvedShadow ?? shadowHadEffect)) {
    const chars = getPlayerCharactersInPlay(state, defendingPlayerId);
    const sacrifice = chars.find((c) => state.catalog[c.cardCode]?.type === 'Ally') ?? chars[0];
    if (sacrifice) {
      appendLog(
        state,
        `Nazgûl of Dol Guldur Forced: ${state.catalog[sacrifice.cardCode]?.name} is discarded!`,
        'warning'
      );
      discardCardFromPlay(state, sacrifice.instanceId, 'forced');
    }
  }

  // Wargs / Mountain Warg: if dealt shadow card with NO effect, return to staging area after attack
  if (!shadowHadEffect && /dealt a shadow card with no effect, return .* to the staging area/i.test(low) && enemyInst.zone === 'engaged') {
    enemyInst.zone = 'staging';
    enemyInst.engagedPlayerId = null;
    if (!state.stagingAreaIds.includes(enemyInst.instanceId)) {
      state.stagingAreaIds.push(enemyInst.instanceId);
    }
    appendLog(state, `${def.name} Forced: No shadow effect — retreats to the Staging Area!`, 'combat');
  }

  // The Witch-king: returns to staging unless defending player raises threat by 3 (auto-retreat to save threat unless player has low threat)
  if (norm === 'thewitchking' && enemyInst.zone === 'engaged') {
    enemyInst.zone = 'staging';
    enemyInst.engagedPlayerId = null;
    if (!state.stagingAreaIds.includes(enemyInst.instanceId)) {
      state.stagingAreaIds.push(enemyInst.instanceId);
    }
    appendLog(state, 'The Witch-king Forced: Returns to the Staging Area after attacking!', 'combat');
  }

  // Wolves from Mordor: after attacks and destroys a character, shuffle into encounter deck
  if (destroyedChar && /attack and destroy a character, shuffle .* into the encounter deck/i.test(low) && enemyInst.zone === 'engaged') {
    enemyInst.zone = 'encounterDeck';
    enemyInst.engagedPlayerId = null;
    enemyInst.faceDown = true;
    enemyInst.tokens.damage = 0;
    state.encounterDeckIds.push(enemyInst.instanceId);
    state.encounterDeckIds = shuffleIds(state.encounterDeckIds);
    appendLog(state, `${def.name} Forced: Shuffled back into the Encounter Deck!`, 'combat');
  }
}

export function resolveUniversalShadowEffect(
  state: GameState,
  shadowInst: CardInstance,
  enemyId: string
): void {
  const def = state.catalog[shadowInst.cardCode];
  if (!def?.shadowText) return;
  const st = def.shadowText;
  const low = st.toLowerCase();
  const defendingPid = state.combat.currentDefendingPlayerId ?? state.firstPlayerId;
  const undefended = state.combat.undefended;
  const attacker = state.cards[enemyId];
  const attackerDef = attacker ? state.catalog[attacker.cardCode] : undefined;
  const numPlayers = getActivePlayersCount(state);

  // 1. "Resolve the 'when revealed' effect of this card" (Iron Shackles, Flooding, Sacked!)
  if (/resolve (?:the|this card's) "?when revealed"? effect/i.test(low)) {
    const trollCond = /if attacking enemy is a troll/i.test(low);
    if (!trollCond || attackerDef?.traits.some((t) => t.toLowerCase() === 'troll')) {
      resolveUniversalWhenRevealed(state, shadowInst);
    }
    return;
  }

  // 2. "+X Attack" (with undefended / trait / active location / progress / dynamic X variants)
  const undefAtk = low.match(/\(\+(\d+)\s*attack instead if (?:this attack is undefended|defending player's threat is (\d+) or higher)/i);
  const baseAtk = low.match(/attacking enemy gets \+(\d+|x)\s*attack/i);
  const perProgress = low.match(/\+(\d+)\s*attack for each progress token on the active location/i);
  const traitBonus = low.match(/\(\+(\d+)\s*attack instead if (?:attacking enemy|it) is a ([a-z]+)/i);

  if (perProgress && state.activeLocationId && state.cards[state.activeLocationId]) {
    const prog = state.cards[state.activeLocationId].tokens.progress;
    if (prog > 0) {
      applyModifier(state, {
        sourceInstanceId: shadowInst.instanceId,
        sourceName: `${def.name} Shadow`,
        targetInstanceId: enemyId,
        stat: 'attack',
        operation: 'ADD',
        value: prog * parseInt(perProgress[1], 10),
        duration: 'end_of_attack',
      });
    }
  } else if (undefAtk && (undefended || (undefAtk[2] && state.players[defendingPid].threat >= parseInt(undefAtk[2], 10)))) {
    applyModifier(state, {
      sourceInstanceId: shadowInst.instanceId,
      sourceName: `${def.name} Shadow`,
      targetInstanceId: enemyId,
      stat: 'attack',
      operation: 'ADD',
      value: parseInt(undefAtk[1], 10),
      duration: 'end_of_attack',
    });
  } else if (
    traitBonus &&
    attackerDef?.traits.some((t) => t.toLowerCase() === traitBonus[2].toLowerCase())
  ) {
    applyModifier(state, {
      sourceInstanceId: shadowInst.instanceId,
      sourceName: `${def.name} Shadow`,
      targetInstanceId: enemyId,
      stat: 'attack',
      operation: 'ADD',
      value: parseInt(traitBonus[1], 10),
      duration: 'end_of_attack',
    });
  } else if (baseAtk) {
    const val = baseAtk[1] === 'x' ? numPlayers : parseInt(baseAtk[1], 10);
    applyModifier(state, {
      sourceInstanceId: shadowInst.instanceId,
      sourceName: `${def.name} Shadow`,
      targetInstanceId: enemyId,
      stat: 'attack',
      operation: 'ADD',
      value: val,
      duration: 'end_of_attack',
    });
  }

  // 3. Defending character Defense penalty / ignore Defense / remove defender (Despair, Rockslide, Captured Watchtower)
  const defId = state.combat.currentDefenderIds[0];
  if (defId && !undefended) {
    if (/remove (?:all )?defending character(?:s)? from combat/i.test(low)) {
      state.combat.currentDefenderIds = [];
      state.combat.undefended = true;
      appendLog(state, `${def.name} Shadow: Defender removed! Attack is now UNDEFENDED!`, 'shadow');
    } else if (/defending character does not count its defense/i.test(low)) {
      applyModifier(state, {
        sourceInstanceId: shadowInst.instanceId,
        sourceName: `${def.name} Shadow`,
        targetInstanceId: defId,
        stat: 'defense',
        operation: 'SET',
        value: 0,
        duration: 'end_of_attack',
      });
    } else {
      const defPen = low.match(/defending character gets (-\d+)\s*defense/i);
      if (defPen) {
        applyModifier(state, {
          sourceInstanceId: shadowInst.instanceId,
          sourceName: `${def.name} Shadow`,
          targetInstanceId: defId,
          stat: 'defense',
          operation: 'ADD',
          value: parseInt(defPen[1], 10),
          duration: 'end_of_attack',
        });
      }
    }

    // Discard defending character (Sudden Pitfall, Undisturbed Bones)
    if (/discard the defending character from play/i.test(low)) {
      discardCardFromPlay(state, defId, 'shadow');
      state.combat.currentDefenderIds = [];
      state.combat.undefended = true;
      appendLog(state, `${def.name} Shadow: Defending character discarded!`, 'shadow');
    } else if (/if the defending character is an ally, discard it/i.test(low)) {
      const dInst = state.cards[defId];
      if (dInst && state.catalog[dInst.cardCode]?.type === 'Ally') {
        discardCardFromPlay(state, defId, 'shadow');
        state.combat.currentDefenderIds = [];
        state.combat.undefended = true;
      }
    }

    // Deal X damage to defending character
    const defDmg = low.match(/deal (\d+) damage to the defending character/i);
    if (defDmg) {
      dealDamage(state, defId, parseInt(defDmg[1], 10), `${def.name} Shadow`);
    }
  }

  // 4. Threat raises (Under the Shadow, Signs of Conflict, Gollum's Anguish, etc.)
  if (/raises? his threat by the number of enemies with which he is engaged/i.test(low)) {
    const engagedCnt = Object.values(state.cards).filter(
      (c) => c.zone === 'engaged' && c.engagedPlayerId === defendingPid
    ).length;
    if (engagedCnt > 0) modifyThreat(state, defendingPid, engagedCnt, `${def.name} Shadow`);
  } else {
    const threatM = low.match(/raise(?:s)? (?:defending player's|his|your|the threat of the player guarding gollum) threat by (\d+)/i);
    if (threatM) {
      modifyThreat(state, defendingPid, parseInt(threatM[1], 10), `${def.name} Shadow`);
    }
  }

  // 5. Exhaust 1 character (Stairs of Náin, etc.)
  if (/must choose and exhaust (\d+) character/i.test(low)) {
    const ready = getPlayerCharactersInPlay(state, defendingPid).filter((c) => !c.exhausted);
    if (ready[0]) {
      exhaustCharacter(state, ready[0].instanceId);
      appendLog(state, `${def.name} Shadow exhausted ${state.catalog[ready[0].cardCode]?.name}.`, 'shadow');
    }
  }

  // 6. Discard attachments (Cavern Guardian, etc.)
  if (/discard (\d+) attachment you control/i.test(low)) {
    const atts = Object.values(state.cards).filter(
      (c) => c.zone === 'play' && c.controllerId === defendingPid && c.attachedToId !== null && !c.conditionFromEncounter
    );
    const toDrop = undefended && /discard all attachments/i.test(low) ? atts : atts.slice(0, 1);
    for (const a of toDrop) discardCardFromPlay(state, a.instanceId, 'shadow');
  }

  // 7. Discard resources from heroes (Bitter Wind)
  const resShadow = low.match(/discard (\d+) resource(?:s)? from each hero/i);
  if (resShadow) {
    const amt = parseInt(resShadow[1], 10);
    for (const h of getPlayerHeroesInPlay(state, defendingPid)) {
      h.tokens.resources = Math.max(0, h.tokens.resources - amt);
    }
  }

  // 8. Remove progress from current quest (River Ninglor, Stair Falls, Perilous Swamp)
  const progShadow = low.match(/remove (\d+) progress token(?:s)? from the current quest/i);
  if (progShadow) {
    const amt = undefended && /\(2 progress tokens instead/i.test(low) ? 2 : parseInt(progShadow[1], 10);
    state.questProgress = Math.max(0, state.questProgress - amt);
    appendLog(state, `${def.name} Shadow removed ${amt} progress from the quest.`, 'shadow');
  }

  // 9. Deal additional shadow card(s) (Massing at Night, Black Uruks)
  const extraShadowM = low.match(/deal (\d+|x) (?:additional )?shadow card/i);
  if (extraShadowM && attacker && (!low.includes('undefended') || undefended)) {
    const n = extraShadowM[1] === 'x' ? numPlayers : Math.min(2, parseInt(extraShadowM[1], 10));
    for (let i = 0; i < n; i += 1) {
      const extra = drawEncounterTop(state, false);
      if (extra) {
        extra.zone = 'shadow';
        extra.faceDown = true;
        extra.shadowOwnerEnemyId = enemyId;
        attacker.shadowCards.push(extra.instanceId);
      }
    }
    appendLog(state, `${def.name} Shadow dealt ${n} additional shadow card(s)!`, 'shadow');
  }

  // 10. Add this enemy card to the staging area (Goblin Spearman, Goblin Swordsman)
  if (def.type === 'Enemy' && /add .* to the staging area/i.test(low)) {
    if (attacker) {
      attacker.shadowCards = attacker.shadowCards.filter((id) => id !== shadowInst.instanceId);
    }
    shadowInst.shadowOwnerEnemyId = null;
    moveCardToStaging(state, shadowInst, `${def.name} Shadow: Enters the Staging Area as an Enemy!`);
  }

  // 11. Heal attacking enemy (Roasted Slowly)
  const healEnemy = low.match(/remove (\d+) damage token(?:s)? from it/i);
  if (healEnemy && attacker) {
    attacker.tokens.damage = Math.max(0, attacker.tokens.damage - parseInt(healEnemy[1], 10));
  }

  // 12. Return attacking enemy to staging area after attack
  if (/return (?:attacking|this) enemy to the staging area/i.test(low) && attacker) {
    state.scenarioFlags[`returnAfterAttack:${enemyId}`] = true;
  }
}

/**
 * Resolves total Archery X at the start of the Combat Phase (Heirs of Númenor, Against the Shadow, Ring-maker, Angmar, etc.).
 */
export function resolveCombatStartArchery(state: GameState): void {
  onBespokeCombatPhaseStart(state);

  let totalArchery = 0;
  for (const c of Object.values(state.cards)) {
    if (c.zone !== 'staging' && c.zone !== 'engaged') continue;
    const d = state.catalog[c.cardCode];
    if (!d || d.type !== 'Enemy') continue;
    totalArchery += getKeywordNumberFromDef(d, 'Archery');
  }

  if (totalArchery <= 0) return;

  appendLog(state, `Archery ${totalArchery}! Players must assign ${totalArchery} Archery damage among characters.`, 'combat');
  // Distribute Archery damage smoothly across players' characters (preferring high-HP heroes/allies cleanly or opening target choice for 1st point if needed)
  let remaining = totalArchery;
  const active = getActivePlayers(state);
  while (remaining > 0 && !state.gameOver) {
    let dealt = false;
    for (const pid of active) {
      if (remaining <= 0) break;
      const chars = getPlayerCharactersInPlay(state, pid).sort(
        (a, b) =>
          (getEffectiveStats(state, b.instanceId).hitPoints - b.tokens.damage) -
          (getEffectiveStats(state, a.instanceId).hitPoints - a.tokens.damage)
      );
      if (chars[0]) {
        dealDamage(state, chars[0].instanceId, 1, 'Archery');
        remaining -= 1;
        dealt = true;
      }
    }
    if (!dealt) break;
  }
}

/**
 * Resolves End-of-Combat staging area sniper triggers (Goblin Sniper, The Watcher, Watchful Eyes).
 */
export function resolveEndOfCombatScenarioEffects(state: GameState): void {
  const active = getActivePlayers(state);

  for (const sid of state.stagingAreaIds) {
    const inst = state.cards[sid];
    const def = inst ? state.catalog[inst.cardCode] : undefined;
    if (!inst || !def || def.type !== 'Enemy') continue;
    const low = (def.text || '').toLowerCase();
    const sniperMatch = low.match(
      /in the staging area at the end of the combat phase, each player (?:must )?deals? (\d+) (?:point(?:s)? of )?damage to 1 character/i
    );
    if (sniperMatch) {
      const dmg = parseInt(sniperMatch[1], 10);
      for (const pid of active) {
        const chars = getPlayerCharactersInPlay(state, pid).sort(
          (a, b) =>
            (getEffectiveStats(state, b.instanceId).hitPoints - b.tokens.damage) -
            (getEffectiveStats(state, a.instanceId).hitPoints - a.tokens.damage)
        );
        if (chars[0]) {
          dealDamage(state, chars[0].instanceId, dmg, `${def.name} (End of Combat)`);
        }
      }
    }
  }

  // Watchful Eyes Condition attachment
  for (const c of Object.values(state.cards)) {
    if (c.zone !== 'play' || !c.attachedToId) continue;
    const def = state.catalog[c.cardCode];
    if (!def) continue;
    if (/if attached hero is exhausted at the end of the combat phase, reveal 1 card/i.test((def.text || '').toLowerCase())) {
      const hero = state.cards[c.attachedToId];
      if (hero && hero.exhausted) {
        appendLog(state, `${def.name} Forced: Attached hero is exhausted — revealing 1 encounter card!`, 'warning');
        state.resolutionQueue.push({
          kind: 'reveal_encounter_card',
          payload: { reason: def.name },
        });
      }
    }
  }
}

/* ============================================================================
 * 5. UNIVERSAL REFRESH PHASE & END-OF-ROUND TRIGGERS (REGENERATE, TIME, MIRE, AFLAME)
 * ========================================================================== */

/**
 * Resolves triggers that occur specifically during the Refresh Phase (before the Refresh Action Window):
 * - Gladden Fields extra Refresh threat
 * - Regenerate X keyword on enemies
 * - Wilyador controller transfer when the First Player token passes
 */
export function resolveRefreshPhaseEffects(state: GameState): void {
  const active = getActivePlayers(state);
  const rules = getScenarioPhaseRules(state);

  // 1. Extra Refresh Threat (Gladden Fields, etc.)
  if (rules.extraRefreshThreat > 0) {
    for (const pid of active) {
      modifyThreat(state, pid, rules.extraRefreshThreat, 'Active Location Refresh');
    }
  }

  // 2. Regenerate X keyword during Refresh Phase (The Watcher, etc.)
  for (const c of Object.values(state.cards)) {
    if (c.zone !== 'staging' && c.zone !== 'engaged') continue;
    const d = state.catalog[c.cardCode];
    if (!d || d.type !== 'Enemy' || c.tokens.damage <= 0) continue;
    const regen = getKeywordNumberFromDef(d, 'Regenerate');
    if (regen > 0) {
      const healed = Math.min(c.tokens.damage, regen);
      c.tokens.damage -= healed;
      appendLog(state, `${d.name} Regenerate ${regen}: Healed ${healed} damage!`, 'warning');
    }
  }

  // 3. Wilyador / First-Player Ally Objectives transfer control when First Player token passes
  for (const c of Object.values(state.cards)) {
    if (c.zone !== 'play' || !c.isObjectiveAlly) continue;
    const d = state.catalog[c.cardCode];
    if (!d) continue;
    if (/the first player gains control of/i.test(d.text || '') && c.controllerId !== state.firstPlayerId) {
      c.controllerId = state.firstPlayerId;
      appendLog(
        state,
        `${d.name} transfers control to the new First Player (${state.players[state.firstPlayerId]?.name}).`,
        'info'
      );
    }
  }
}

/**
 * Resolves "At the end of the round" triggers (AFTER the Refresh Action Window closes):
 * - Time X counters on quest & cards in play
 * - Mire X & Aflame X expansion keywords
 * - Giant Marsh Worm end-of-round heal
 * - River Ninglor / Celebdil progress removal
 * - Dungeon Torch / Shadow Key / Wilyador / Gollum RtM / Wrapped!
 * - Redhorn Gate 3B 0-Willpower discard
 */
export function resolveEndOfRoundScenarioEffects(state: GameState): void {
  const active = getActivePlayers(state);

  // 1. End-of-round enemy healing ("remove X damage ... at the end of each round", e.g., Giant Marsh Worm)
  for (const c of Object.values(state.cards)) {
    if (c.zone !== 'staging' && c.zone !== 'engaged') continue;
    const d = state.catalog[c.cardCode];
    if (!d || d.type !== 'Enemy' || c.tokens.damage <= 0) continue;
    const remM = (d.text || '').match(/remove (\d+) damage from .* at the end of each round/i);
    if (remM) {
      const amt = parseInt(remM[1], 10);
      const healed = Math.min(c.tokens.damage, amt);
      c.tokens.damage -= healed;
      appendLog(state, `${d.name} Forced (End of Round): Healed ${healed} damage!`, 'warning');
    }
  }

  // 2. Time X keyword on Active Quest & Encounter Cards in play (Ring-maker Cycle & beyond)
  if (typeof state.scenarioFlags.questTimeTokens === 'number' && state.scenarioFlags.questTimeTokens > 0) {
    state.scenarioFlags.questTimeTokens -= 1;
    const qDef = getActiveQuestDef(state);
    appendLog(
      state,
      `Time Counter removed from "${qDef?.name ?? 'Quest'}" (${state.scenarioFlags.questTimeTokens} remaining).`,
      'quest'
    );
    if (state.scenarioFlags.questTimeTokens === 0 && qDef) {
      const low = (qDef.text || '').toLowerCase();
      if (/reveal 1 encounter card|reveal an additional/i.test(low)) {
        state.resolutionQueue.push({
          kind: 'reveal_encounter_card',
          payload: { reason: `${qDef.name} (Time Expired)` },
        });
      } else {
        for (const pid of active) modifyThreat(state, pid, 2, `${qDef.name} (Time Expired)`);
      }
      const origTime = getKeywordNumberFromDef(qDef, 'Time');
      if (origTime > 0 && /place .* time counter/i.test(low)) {
        state.scenarioFlags.questTimeTokens = origTime;
      }
    }
  }

  for (const c of Object.values(state.cards)) {
    if (!isCardInPlayZone(c.zone) || c.tokens.time <= 0) continue;
    c.tokens.time -= 1;
    const d = state.catalog[c.cardCode];
    if (c.tokens.time === 0 && d) {
      appendLog(state, `Time expired on ${d.name}!`, 'warning');
      for (const pid of active) modifyThreat(state, pid, 1, `${d.name} (Time 0)`);
    }
  }

  // 3. Mire X & Aflame X expansion keywords (end of round checks on active location & cards in play)
  if (state.activeLocationId && state.cards[state.activeLocationId]) {
    const al = state.cards[state.activeLocationId];
    const ad = state.catalog[al.cardCode];
    if (ad) {
      const mireVal = getKeywordNumberFromDef(ad, 'Mire');
      if (mireVal > 0 && al.tokens.progress > 0) {
        const removed = Math.min(al.tokens.progress, mireVal);
        al.tokens.progress -= removed;
        appendLog(state, `${ad.name} (Mire ${mireVal}): Removed ${removed} progress token(s) at end of round.`, 'warning');
      }
      const aflameVal = getKeywordNumberFromDef(ad, 'Aflame');
      if (aflameVal > 0) {
        al.tokens.damage += 1;
        appendLog(state, `${ad.name} (Aflame ${aflameVal}): Placed 1 damage token (${al.tokens.damage}/${aflameVal}).`, 'warning');
        if (al.tokens.damage >= aflameVal) {
          for (const pid of active) modifyThreat(state, pid, 2, `${ad.name} consumed by Aflame`);
        }
      }
    }
  }

  // 4. Active Location End-of-Round Progress Removal (River Ninglor, Celebdil)
  if (state.activeLocationId && state.cards[state.activeLocationId]) {
    const al = state.cards[state.activeLocationId];
    const ad = state.catalog[al.cardCode];
    const low = (ad?.text || '').toLowerCase();
    const remM = low.match(/remove (\d+) progress token(?:s)? from it(?: and from the current quest)? at the end of each round/i);
    if (remM) {
      const n = parseInt(remM[1], 10);
      al.tokens.progress = Math.max(0, al.tokens.progress - n);
      if (low.includes('and from the current quest')) {
        state.questProgress = Math.max(0, state.questProgress - n);
      }
      appendLog(state, `${ad?.name}: Removed ${n} progress at end of round.`, 'warning');
    }
  }

  // 5. Objective / Condition End-of-Round Forced triggers (Dungeon Torch, Shadow Key, Wilyador, Gollum RtM, Wrapped!)
  for (const c of Object.values(state.cards)) {
    if (c.zone !== 'play') continue;
    const d = state.catalog[c.cardCode];
    if (!d) continue;
    const low = (d.text || '').toLowerCase();

    if (/at the end of each round, raise attached hero's controller's threat by (\d+)/i.test(low)) {
      const m = low.match(/by (\d+)/i);
      if (m) modifyThreat(state, c.controllerId, parseInt(m[1], 10), d.name);
    } else if (/at the end of each round, attached hero suffers (\d+) damage/i.test(low) && c.attachedToId) {
      const m = low.match(/suffers (\d+) damage/i);
      if (m) dealDamage(state, c.attachedToId, parseInt(m[1], 10), d.name);
    } else if (/at the end of each round, wilyador suffers (\d+) damage/i.test(low)) {
      const m = low.match(/suffers (\d+) damage/i);
      if (m) dealDamage(state, c.instanceId, parseInt(m[1], 10), 'Wilyador Wounds');
    } else if (/at the end of each round, raise the threat of the player guarding gollum by (\d+)/i.test(low)) {
      const m = low.match(/by (\d+)/i);
      const guardPid = String(state.scenarioFlags.gollumGuardPlayerId ?? c.controllerId);
      if (m) modifyThreat(state, guardPid, parseInt(m[1], 10), 'Gollum Forced');
    } else if (/at the end of the round, discard attached hero from play/i.test(low) && c.attachedToId) {
      appendLog(state, `${d.name} Forced: Attached hero is dragged beneath the waters!`, 'warning');
      discardCardFromPlay(state, c.attachedToId, 'forced');
    }
  }

  // 6. Redhorn Gate Stage 3B: Discard characters whose Willpower is 0
  const qDef = getActiveQuestDef(state);
  if (qDef && /characters are discarded from play if their willpower is ever 0/i.test((qDef.text || '').toLowerCase())) {
    for (const ch of getAllCharactersInPlay(state)) {
      if (getEffectiveStats(state, ch.instanceId).willpower <= 0) {
        appendLog(state, `${qDef.name}: ${state.catalog[ch.cardCode]?.name} has 0 Willpower and is discarded!`, 'warning');
        discardCardFromPlay(state, ch.instanceId, 'forced');
      }
    }
  }
}

export function resolveRefreshScenarioEffects(state: GameState): void {
  resolveRefreshPhaseEffects(state);
  resolveEndOfRoundScenarioEffects(state);
}

/* ============================================================================
 * 6. CARD LEFT PLAY, GUARDED RELEASE & OBJECTIVE CLAIM ACTIONS
 * ========================================================================== */

export function onUniversalCardLeftPlay(
  state: GameState,
  inst: CardInstance,
  def: CardDefinition | undefined,
  reason: string
): void {
  if (!def) return;
  const low = (def.text || '').toLowerCase();

  // 1. Release any Objective guarded by this card!
  for (const [objId, guardId] of Object.entries(state.guardedByMap)) {
    if (guardId === inst.instanceId) {
      delete state.guardedByMap[objId];
      const obj = state.cards[objId];
      const objName = obj ? state.catalog[obj.cardCode]?.name : 'Objective';
      appendLog(state, `${objName} is now UNGUARDED and ready to be claimed!`, 'quest');
    }
  }

  // 2. If a claimed Objective attached to a hero was detached, return it to Staging Area!
  if (def.type === 'Objective' && /if detached, return .* to the staging area/i.test(low)) {
    state.encounterDiscardIds = state.encounterDiscardIds.filter((id) => id !== inst.instanceId);
    moveCardToStaging(state, inst, `${def.name} returned to the Staging Area!`);
    return;
  }

  // 3. Objective-Ally loss condition (Wilyador, Arwen Undómiel, Gollum RtM, etc.)
  if (
    (inst.isObjectiveAlly || def.type === 'Objective') &&
    /if .* (?:leaves play|is destroyed),? (?:or if .* )?the players (?:have lost|are defeated)/i.test(low)
  ) {
    triggerScenarioDefeat(state, `${def.name} left play — the quest has failed!`);
    return;
  }

  // 4. Enemy defeated -> shuffle back into encounter deck (Eastern Crows, etc.)
  if (
    def.type === 'Enemy' &&
    reason === 'destroyed' &&
    /after .* is defeated, shuffle it back into the encounter deck/i.test(low)
  ) {
    state.encounterDiscardIds = state.encounterDiscardIds.filter((id) => id !== inst.instanceId);
    inst.zone = 'encounterDeck';
    inst.faceDown = true;
    state.encounterDeckIds.push(inst.instanceId);
    state.encounterDeckIds = shuffleIds(state.encounterDeckIds);
    appendLog(state, `${def.name} Forced: Shuffled back into the Encounter Deck!`, 'warning');
  }

  // 5. Location leaves play -> return to top of encounter deck (Banks of the Anduin)
  if (
    def.type === 'Location' &&
    /leaves play, return it to the top of the encounter deck/i.test(low)
  ) {
    state.encounterDiscardIds = state.encounterDiscardIds.filter((id) => id !== inst.instanceId);
    inst.zone = 'encounterDeck';
    inst.faceDown = true;
    state.encounterDeckIds.unshift(inst.instanceId);
    appendLog(state, `${def.name} Forced: Returned to the top of the Encounter Deck.`, 'info');
  }

  // 6. Location Explored triggers (bespoke + universal)
  if (def.type === 'Location' && reason === 'explored') {
    onBespokeLocationExplored(state, inst, def);

    if (/after .* leaves play as an explored location, each player draws (\d+) card/i.test(low)) {
      const m = low.match(/draws (\d+) card/i);
      const cnt = m ? parseInt(m[1], 10) : 1;
      for (const pid of getActivePlayers(state)) drawCards(state, pid, cnt);
    }
    const threatRed = low.match(/after exploring .*, reduce (?:each player's|the) threat .* by (\d+)/i);
    if (threatRed) {
      const n = parseInt(threatRed[1], 10);
      for (const pid of getActivePlayers(state)) modifyThreat(state, pid, -n, def.name);
    }
  }

  // 7. Re-check immediate win/advance conditions
  checkScenarioImmediateVictory(state);
}

/**
 * Exposes legal Claim Objective and Encounter Action moves during Action Windows.
 */
export function getUniversalEncounterActions(state: GameState, playerId: string): LegalAction[] {
  const actions: LegalAction[] = [...getBespokeEncounterActions(state, playerId)];

  // Claimable unguarded Objectives in the Staging Area
  for (const sid of state.stagingAreaIds) {
    const obj = state.cards[sid];
    const def = obj ? state.catalog[obj.cardCode] : undefined;
    if (!obj || !def || def.type !== 'Objective') continue;
    if (isObjectiveGuarded(state, sid)) continue;
    // Skip Grimbeorn (handled via bespoke action) & non-claimable Gollum
    const norm = normalizeCardName(def.name);
    if (norm === 'grimbeorntheold' || norm === 'gollum') continue;

    const low = (def.text || '').toLowerCase();
    const heroes = getPlayerHeroesInPlay(state, playerId);
    if (heroes.length === 0) continue;

    const needsExhaustHero = /action:\s*exhaust a hero to claim/i.test(low);
    const needsRaiseThreat = low.match(/action:\s*raise your threat by (\d+) to claim/i);

    if (needsExhaustHero) {
      if (heroes.some((h) => !h.exhausted)) {
        actions.push({
          action: { type: 'ACTIVATE_ABILITY', playerId, instanceId: sid },
          label: `Claim ${def.name} (Exhaust Hero)`,
          description: 'Exhaust a Hero you control to claim and attach this Objective.',
          sourceInstanceId: sid,
          category: 'ability',
        });
      }
    } else if (needsRaiseThreat) {
      actions.push({
        action: { type: 'ACTIVATE_ABILITY', playerId, instanceId: sid },
        label: `Claim ${def.name} (+${needsRaiseThreat[1]} Threat)`,
        description: `Raise your threat by ${needsRaiseThreat[1]} to claim and attach ${def.name} to a Hero.`,
        sourceInstanceId: sid,
        category: 'ability',
      });
    } else if (/claim|attach .* to a hero/i.test(low)) {
      actions.push({
        action: { type: 'ACTIVATE_ABILITY', playerId, instanceId: sid },
        label: `Claim Objective: ${def.name}`,
        description: 'Claim this unguarded Objective and attach it to a Hero.',
        sourceInstanceId: sid,
        category: 'ability',
      });
    }
  }

  // Condition Attachments with "Action: Pay X resources from attached hero's pool to discard this card" (Shadow of Fear, etc.)
  for (const c of Object.values(state.cards)) {
    if (c.zone !== 'play' || !c.attachedToId || !c.conditionFromEncounter) continue;
    const def = state.catalog[c.cardCode];
    const hero = state.cards[c.attachedToId];
    if (!def || !hero || hero.controllerId !== playerId) continue;
    const payMatch = (def.text || '').match(/action:\s*pay (\d+) resources? from attached hero's pool to discard this card/i);
    if (payMatch) {
      const cost = parseInt(payMatch[1], 10);
      if (hero.tokens.resources >= cost) {
        actions.push({
          action: { type: 'ACTIVATE_ABILITY', playerId, instanceId: c.instanceId },
          label: `Discard ${def.name} (Pay ${cost} Res)`,
          description: `Pay ${cost} resources from ${state.catalog[hero.cardCode]?.name} to discard ${def.name}.`,
          sourceInstanceId: c.instanceId,
          category: 'ability',
        });
      }
    }
  }

  return actions;
}

export function resolveUniversalEncounterAction(
  state: GameState,
  playerId: string,
  instanceId: string
): boolean {
  if (resolveBespokeEncounterAction(state, playerId, instanceId)) {
    return true;
  }

  const inst = state.cards[instanceId];
  const def = inst ? state.catalog[inst.cardCode] : undefined;
  if (!inst || !def) return false;
  const low = (def.text || '').toLowerCase();

  // Claim Objective from Staging Area
  if (inst.zone === 'staging' && def.type === 'Objective' && !isObjectiveGuarded(state, instanceId)) {
    const heroes = getPlayerHeroesInPlay(state, playerId);
    if (heroes.length === 0) return true;

    const needsExhaustHero = /action:\s*exhaust a hero to claim/i.test(low);
    const needsRaiseThreat = low.match(/action:\s*raise your threat by (\d+) to claim/i);

    const eligibleHeroes = needsExhaustHero ? heroes.filter((h) => !h.exhausted) : heroes;
    if (eligibleHeroes.length === 0) return true;

    const targetHero = eligibleHeroes[0];
    if (needsExhaustHero) {
      exhaustCharacter(state, targetHero.instanceId);
    }
    if (needsRaiseThreat) {
      modifyThreat(state, playerId, parseInt(needsRaiseThreat[1], 10), `Claim ${def.name}`);
    }

    state.stagingAreaIds = state.stagingAreaIds.filter((id) => id !== instanceId);
    inst.zone = 'play';
    inst.controllerId = playerId;
    inst.attachedToId = targetHero.instanceId;
    inst.exhausted = false;
    appendLog(
      state,
      `${state.players[playerId].name} claimed ${def.name} and attached it to ${state.catalog[targetHero.cardCode]?.name}!`,
      'quest'
    );
    return true;
  }

  // Condition attachment pay-to-discard action
  if (inst.zone === 'play' && inst.attachedToId && inst.conditionFromEncounter) {
    const hero = state.cards[inst.attachedToId];
    const payMatch = (def.text || '').match(/action:\s*pay (\d+) resources? from attached hero's pool to discard this card/i);
    if (hero && payMatch) {
      const cost = parseInt(payMatch[1], 10);
      if (hero.tokens.resources >= cost) {
        hero.tokens.resources -= cost;
        discardCardFromPlay(state, inst.instanceId, 'action');
        appendLog(state, `${state.catalog[hero.cardCode]?.name} paid ${cost} resources to discard ${def.name}!`, 'action');
        return true;
      }
    }
  }

  return false;
}

/**
 * Handles PendingChoices opened by scenario scripts.
 */
export function resolveScenarioChoice(
  state: GameState,
  choice: PendingChoice,
  selectedOptionIds: string[]
): boolean {
  const firstSel = selectedOptionIds[0];
  if (!firstSel) return false;

  if (choice.effectKind === 'scenario_deal_damage') {
    const dmg = Number(choice.effectPayload?.damage ?? 1);
    const src = String(choice.effectPayload?.sourceName ?? 'Encounter');
    dealDamage(state, firstSel, dmg, src);
    return true;
  }
  return false;
}

// Re-export phase hooks cleanly for gameEngine.ts
export {
  onBespokeQuestPhaseStart,
  onBespokeQuestProgressPlaced,
  onBespokeQuestResolved,
  onBespokeEncounterPhaseStart,
};

// Keep helper imports cleanly referenced
void addProgress;
void readyCharacter;
void heal;
