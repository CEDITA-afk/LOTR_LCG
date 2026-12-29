import {
  CardDefinition,
  CardInstance,
  GameState,
  LegalAction,
} from './types';
import {
  addResources,
  appendLog,
  computeFinalScore,
  dealDamage,
  discardCardFromPlay,
  drawEncounterTop,
  exhaustCharacter,
  heal,
  modifyThreat,
  nextId,
  shuffleIds,
  spendResourcesFromMatchingHeroes,
  triggerVictory,
} from './primitives';
import {
  getAllCharactersInPlay,
  getEffectiveStats,
  getPlayerCharactersInPlay,
  getPlayerHeroesInPlay,
} from './stats';
import {
  findEncounterCardsByName,
  getActivePlayersCount,
  getTotalVictoryPoints,
  isCardInPlayZone,
  isObjectiveGuarded,
  normalizeCardName,
} from './scenarioRules';

function getActivePlayers(state: GameState): string[] {
  return state.playerOrder.filter((pid) => !state.players[pid]?.eliminated);
}

function triggerDefeat(state: GameState, reason: string): void {
  if (state.gameOver) return;
  state.step = 'game_over';
  state.pendingChoice = null;
  state.resolutionQueue = [];
  state.gameOver = computeFinalScore(state, false, reason);
  appendLog(state, `DEFEAT — ${reason}`, 'warning');
}

function moveToStaging(state: GameState, card: CardInstance, logText?: string): void {
  state.encounterDeckIds = state.encounterDeckIds.filter((id) => id !== card.instanceId);
  state.encounterDiscardIds = state.encounterDiscardIds.filter((id) => id !== card.instanceId);
  state.setAsideIds = state.setAsideIds.filter((id) => id !== card.instanceId);
  card.zone = 'staging';
  card.faceDown = false;
  card.engagedPlayerId = null;
  if (!state.stagingAreaIds.includes(card.instanceId)) {
    state.stagingAreaIds.push(card.instanceId);
  }
  if (logText) appendLog(state, logText, 'warning');
}

function moveToSetAside(state: GameState, card: CardInstance): void {
  state.encounterDeckIds = state.encounterDeckIds.filter((id) => id !== card.instanceId);
  state.encounterDiscardIds = state.encounterDiscardIds.filter((id) => id !== card.instanceId);
  state.stagingAreaIds = state.stagingAreaIds.filter((id) => id !== card.instanceId);
  card.zone = 'setAside';
  card.faceDown = false;
  if (!state.setAsideIds.includes(card.instanceId)) {
    state.setAsideIds.push(card.instanceId);
  }
}

function makeActiveLocation(state: GameState, loc: CardInstance, discardPrevious = false): void {
  if (state.activeLocationId && state.cards[state.activeLocationId]) {
    const prev = state.cards[state.activeLocationId];
    if (discardPrevious) {
      discardCardFromPlay(state, prev.instanceId, 'replaced');
    } else {
      prev.zone = 'staging';
      if (!state.stagingAreaIds.includes(prev.instanceId)) {
        state.stagingAreaIds.push(prev.instanceId);
      }
    }
  }
  state.encounterDeckIds = state.encounterDeckIds.filter((id) => id !== loc.instanceId);
  state.encounterDiscardIds = state.encounterDiscardIds.filter((id) => id !== loc.instanceId);
  state.setAsideIds = state.setAsideIds.filter((id) => id !== loc.instanceId);
  state.stagingAreaIds = state.stagingAreaIds.filter((id) => id !== loc.instanceId);
  loc.zone = 'activeLocation';
  loc.faceDown = false;
  state.activeLocationId = loc.instanceId;
}

function putObjectiveAllyUnderFirstPlayer(
  state: GameState,
  card: CardInstance,
  initialDamage = 0
): void {
  state.encounterDeckIds = state.encounterDeckIds.filter((id) => id !== card.instanceId);
  state.encounterDiscardIds = state.encounterDiscardIds.filter((id) => id !== card.instanceId);
  state.setAsideIds = state.setAsideIds.filter((id) => id !== card.instanceId);
  state.stagingAreaIds = state.stagingAreaIds.filter((id) => id !== card.instanceId);
  card.zone = 'play';
  card.controllerId = state.firstPlayerId;
  card.faceDown = false;
  card.exhausted = false;
  card.isObjectiveAlly = true;
  card.tokens.damage = initialDamage;
  const def = state.catalog[card.cardCode];
  appendLog(
    state,
    `${def?.name ?? 'Objective Ally'} joins ${state.players[state.firstPlayerId].name} as an Ally!${
      initialDamage > 0 ? ` (${initialDamage} starting damage)` : ''
    }`,
    'quest'
  );
}

/**
 * Spawns a face-down Orc Guard (1 ATK / 1 DEF / 1 HP) from the top of a player's deck,
 * engaged with that player (Escape from Dol Guldur / Tower Gate).
 */
export function spawnOrcGuardForPlayer(state: GameState, playerId: string, sourceLabel: string): void {
  const deckCards = Object.values(state.cards).filter(
    (c) => c.ownerId === playerId && c.zone === 'deck'
  );
  if (deckCards.length === 0) return;
  const top = deckCards[0];
  top.zone = 'engaged';
  top.engagedPlayerId = playerId;
  top.faceDown = true;
  top.isOrcGuard = true;
  top.tokens = { resources: 0, damage: 0, progress: 0, time: 0, customCounters: {} };
  appendLog(
    state,
    `${sourceLabel}: Top card of ${state.players[playerId].name}'s deck engages them as an Orc Guard (1 ATK / 1 DEF / 1 HP)!`,
    'combat'
  );
}

/**
 * Attaches 1 encounter card from the encounter deck to guard an Objective (setup/Guarded helper).
 */
export function attachSetupGuardian(state: GameState, objInst: CardInstance): void {
  const objDef = state.catalog[objInst.cardCode];
  const objName = objDef?.name ?? 'Objective';
  const combined = `${(objDef?.keywords ?? []).join(' ')} ${objDef?.text ?? ''}`;
  const typedMatch = combined.match(/\bGuarded\s*\((enemy or location|location or enemy|enemy|location)\)/i);

  if (typedMatch) {
    const req = typedMatch[1].toLowerCase();
    const wantsEnemy = req.includes('enemy');
    const wantsLocation = req.includes('location');
    const maxDraws = Math.max(12, state.encounterDeckIds.length + state.encounterDiscardIds.length + 2);
    let attempts = 0;
    while (attempts < maxDraws) {
      attempts += 1;
      const top = drawEncounterTop(state, true);
      if (!top) return;
      top.faceDown = false;
      const d = state.catalog[top.cardCode];
      if (!d) continue;
      const matches = (wantsEnemy && d.type === 'Enemy') || (wantsLocation && d.type === 'Location');
      if (matches) {
        moveToStaging(state, top, `Guarded (${req}): ${d.name} enters staging guarding ${objName}!`);
        state.guardedByMap[objInst.instanceId] = top.instanceId;
        return;
      }
      top.zone = 'encounterDiscard';
      state.encounterDiscardIds.push(top.instanceId);
    }
    appendLog(state, `Guarded (${req}): No matching guardian found for ${objName}.`, 'info');
    return;
  }

  let guardAttempts = 0;
  while (guardAttempts < 6) {
    guardAttempts += 1;
    const top = drawEncounterTop(state);
    if (!top) return;
    top.faceDown = false;
    const d = state.catalog[top.cardCode];
    if (!d) return;
    if (d.type === 'Objective') {
      // Official Guarded rule: if another Guarded objective is drawn, add it to staging and draw again
      moveToStaging(state, top);
      continue;
    }
    if (d.type === 'Enemy' || d.type === 'Location') {
      moveToStaging(state, top, `${d.name} guards ${objName}!`);
      state.guardedByMap[objInst.instanceId] = top.instanceId;
      return;
    } else {
      // Treachery drawn to guard resolves & discards, leaving objective unguarded
      top.zone = 'encounterDiscard';
      state.encounterDiscardIds.push(top.instanceId);
      appendLog(
        state,
        `Treachery ${d.name} revealed while guarding ${objName} (discarded; objective is unguarded!).`,
        'warning'
      );
      return;
    }
  }
}

export function getBespokeSlug(state: GameState): string {
  return state.scenarioId;
}

/**
 * Runs bespoke Scenario Setup (Stage 1A & 1B When Revealed) for iconic scenarios.
 * Returns true if bespoke setup handled the scenario.
 */
export function runBespokeScenarioSetup(state: GameState): boolean {
  const slug = state.scenarioId;
  const numPlayers = getActivePlayersCount(state);

  switch (slug) {
    case 'Journey-Along-the-Anduin': {
      // Stage 1A: Each player reveals 1 card from top of encounter deck
      for (let i = 0; i < numPlayers; i += 1) {
        state.resolutionQueue.push({
          kind: 'reveal_encounter_card',
          payload: { reason: 'Setup (To the River...)' },
        });
      }
      // Stage 1B When Revealed: Search encounter deck for 1 Hill Troll (if not already in play) and add to staging
      const existingTroll = findEncounterCardsByName(state, 'Hill Troll', ['staging', 'engaged']);
      if (existingTroll.length === 0) {
        const deckTrolls = findEncounterCardsByName(state, 'Hill Troll', ['encounterDeck']);
        if (deckTrolls[0]) {
          moveToStaging(state, deckTrolls[0], 'Stage 1B Setup: Hill Troll added to the Staging Area!');
          state.encounterDeckIds = shuffleIds(state.encounterDeckIds);
        }
      }
      return true;
    }

    case 'Escape-from-Dol-Guldur': {
      // Stage 1A: Search encounter deck for the 3 objectives (Gandalf's Map, Dungeon Torch, Shadow Key) -> staging
      // Place Nazgûl of Dol Guldur set aside out of play. Shuffle encounter deck, attach 1 guardian to each objective.
      const nazgul = findEncounterCardsByName(state, 'Nazgûl of Dol Guldur', ['encounterDeck'])[0];
      if (nazgul) {
        moveToSetAside(state, nazgul);
        appendLog(state, 'Setup: Nazgûl of Dol Guldur set aside alongside the Quest Deck.', 'warning');
      }
      const objNames = ["Gandalf's Map", 'Dungeon Torch', 'Shadow Key'];
      const placedObjs: CardInstance[] = [];
      for (const name of objNames) {
        const obj = findEncounterCardsByName(state, name, ['encounterDeck'])[0];
        if (obj) {
          moveToStaging(state, obj, `Setup: ${state.catalog[obj.cardCode]?.name} placed in the Staging Area.`);
          placedObjs.push(obj);
        }
      }
      state.encounterDeckIds = shuffleIds(state.encounterDeckIds);
      for (const obj of placedObjs) {
        attachSetupGuardian(state, obj);
      }

      // Stage 1B When Revealed: Randomly capture 1 hero as a "prisoner"
      const allHeroes = Object.values(state.cards).filter(
        (c) => c.zone === 'play' && state.catalog[c.cardCode]?.type === 'Hero'
      );
      if (allHeroes.length > 0) {
        const pick = allHeroes[Math.floor(Math.random() * allHeroes.length)];
        pick.isPrisoner = true;
        pick.faceDown = true;
        pick.exhausted = true;
        state.prisonerHeroId = pick.instanceId;
        appendLog(
          state,
          `Stage 1B: ${state.catalog[pick.cardCode]?.name} has been captured as a PRISONER in Dol Guldur!`,
          'warning'
        );
      }
      return true;
    }

    case 'The-Hunt-for-Gollum': {
      // Stage 1A: Reveal 1 card per player
      for (let i = 0; i < numPlayers; i += 1) {
        state.resolutionQueue.push({
          kind: 'reveal_encounter_card',
          payload: { reason: 'Setup (The Hunt Begins)' },
        });
      }
      return true;
    }

    case 'Conflict-at-the-Carrock': {
      // Stage 1A: Add The Carrock to staging area. Remove 4 unique Trolls (Louis, Morris, Stuart, Rupert) and 4 Sacked! set aside.
      // Shuffle 1 Sacked! per player back into encounter deck.
      const carrock = findEncounterCardsByName(state, 'The Carrock', ['encounterDeck'])[0];
      if (carrock) {
        moveToStaging(state, carrock, 'Setup: The Carrock added to the Staging Area.');
      }
      for (const tName of ['Louis', 'Morris', 'Stuart', 'Rupert']) {
        const t = findEncounterCardsByName(state, tName, ['encounterDeck'])[0];
        if (t) moveToSetAside(state, t);
      }
      const allSacked = findEncounterCardsByName(state, 'Sacked!', ['encounterDeck']);
      // Keep numPlayers copies in deck, set aside the rest
      for (let i = numPlayers; i < allSacked.length; i += 1) {
        moveToSetAside(state, allSacked[i]);
      }
      state.encounterDeckIds = shuffleIds(state.encounterDeckIds);
      appendLog(
        state,
        `Setup: 4 Unique Trolls set aside out of play; ${Math.min(numPlayers, allSacked.length)} copy/copies of Sacked! shuffled into the Encounter Deck.`,
        'quest'
      );
      return true;
    }

    case 'A-Journey-to-Rhosgobel': {
      // Stage 1A: Search encounter deck for Rhosgobel and Wilyador; add Rhosgobel to staging, Wilyador under First Player with 2 damage!
      const rhosgobel = findEncounterCardsByName(state, 'Rhosgobel', ['encounterDeck'])[0];
      if (rhosgobel) {
        moveToStaging(state, rhosgobel, 'Setup: Rhosgobel added to the Staging Area.');
      }
      const wilyador = findEncounterCardsByName(state, 'Wilyador', ['encounterDeck'])[0];
      if (wilyador) {
        putObjectiveAllyUnderFirstPlayer(state, wilyador, 2);
      }
      state.encounterDeckIds = shuffleIds(state.encounterDeckIds);
      return true;
    }

    case 'The-Hills-of-Emyn-Muil': {
      // Stage 1A: Add Amon Hen and Amon Lhaw to staging area
      const hen = findEncounterCardsByName(state, 'Amon Hen', ['encounterDeck'])[0];
      if (hen) moveToStaging(state, hen, 'Setup: Amon Hen added to the Staging Area.');
      const lhaw = findEncounterCardsByName(state, 'Amon Lhaw', ['encounterDeck'])[0];
      if (lhaw) moveToStaging(state, lhaw, 'Setup: Amon Lhaw added to the Staging Area.');
      state.encounterDeckIds = shuffleIds(state.encounterDeckIds);
      return true;
    }

    case 'The-Dead-Marshes': {
      // Stage 1A: Search encounter deck for Gollum -> staging. Shuffle, then reveal 1 card per player.
      const gollum = findEncounterCardsByName(state, 'Gollum', ['encounterDeck'])[0];
      if (gollum) {
        moveToStaging(state, gollum, 'Setup: Gollum added to the Staging Area.');
      }
      state.encounterDeckIds = shuffleIds(state.encounterDeckIds);
      for (let i = 0; i < numPlayers; i += 1) {
        state.resolutionQueue.push({
          kind: 'reveal_encounter_card',
          payload: { reason: 'Setup (Into the Marshes)' },
        });
      }
      return true;
    }

    case 'Return-to-Mirkwood': {
      // Stage 1A: Search encounter deck for Gollum -> place in front of First Player (guarding him). Reveal 1 card/player.
      const gollum = findEncounterCardsByName(state, 'Gollum', ['encounterDeck'])[0];
      if (gollum) {
        putObjectiveAllyUnderFirstPlayer(state, gollum, 0);
        state.scenarioFlags.gollumGuardPlayerId = state.firstPlayerId;
      }
      state.encounterDeckIds = shuffleIds(state.encounterDeckIds);
      for (let i = 0; i < numPlayers; i += 1) {
        state.resolutionQueue.push({
          kind: 'reveal_encounter_card',
          payload: { reason: 'Setup (Through the Forest)' },
        });
      }
      return true;
    }

    case 'Into-the-Pit': {
      // Stage 1A: Put East-gate as active location, attach Cave Torch to first hero, set First Hall & Bridge of Khazad-dûm aside.
      const eastGate = findEncounterCardsByName(state, 'East-gate', ['encounterDeck'])[0];
      if (eastGate) {
        makeActiveLocation(state, eastGate);
        appendLog(state, 'Setup: East-gate put into play as the Active Location!', 'quest');
      }
      const caveTorch = findEncounterCardsByName(state, 'Cave Torch', ['encounterDeck'])[0];
      const firstHero = getPlayerHeroesInPlay(state, state.firstPlayerId)[0];
      if (caveTorch && firstHero) {
        state.encounterDeckIds = state.encounterDeckIds.filter((id) => id !== caveTorch.instanceId);
        caveTorch.zone = 'play';
        caveTorch.controllerId = state.firstPlayerId;
        caveTorch.attachedToId = firstHero.instanceId;
        caveTorch.faceDown = false;
        appendLog(
          state,
          `Setup: Cave Torch attached to ${state.catalog[firstHero.cardCode]?.name}.`,
          'quest'
        );
      }
      for (const name of ['First Hall', 'Bridge of Khazad-dûm']) {
        const loc = findEncounterCardsByName(state, name, ['encounterDeck'])[0];
        if (loc) moveToSetAside(state, loc);
      }
      state.encounterDeckIds = shuffleIds(state.encounterDeckIds);
      // Stage 1B When Revealed: Reveal 1 card per player
      for (let i = 0; i < numPlayers; i += 1) {
        state.resolutionQueue.push({
          kind: 'reveal_encounter_card',
          payload: { reason: 'Setup (Entering the Mines)' },
        });
      }
      return true;
    }

    case 'The-Seventh-Level': {
      // Stage 1A: Search encounter deck for Book of Mazarbul, attach to first player's hero. Reveal 1 card/player.
      const book = findEncounterCardsByName(state, 'Book of Mazarbul', ['encounterDeck'])[0];
      const firstHero = getPlayerHeroesInPlay(state, state.firstPlayerId)[0];
      if (book && firstHero) {
        state.encounterDeckIds = state.encounterDeckIds.filter((id) => id !== book.instanceId);
        book.zone = 'play';
        book.controllerId = state.firstPlayerId;
        book.attachedToId = firstHero.instanceId;
        book.faceDown = false;
        appendLog(
          state,
          `Setup: Book of Mazarbul attached to ${state.catalog[firstHero.cardCode]?.name}.`,
          'quest'
        );
      }
      state.encounterDeckIds = shuffleIds(state.encounterDeckIds);
      for (let i = 0; i < numPlayers; i += 1) {
        state.resolutionQueue.push({
          kind: 'reveal_encounter_card',
          payload: { reason: 'Setup (Search for the Chamber)' },
        });
      }
      return true;
    }

    case 'Flight-from-Moria': {
      // Stage 1A: Add The Nameless Fear to staging area. Keep 1 copy of A Foe Beyond per player, set aside others.
      // Shuffle Stage 2 quest cards beneath Stage 1.
      const fear = findEncounterCardsByName(state, 'The Nameless Fear', ['encounterDeck'])[0];
      if (fear) {
        moveToStaging(state, fear, 'Setup: The Nameless Fear stalks you in the Staging Area!');
      }
      const foes = findEncounterCardsByName(state, 'A Foe Beyond', ['encounterDeck']);
      for (let i = numPlayers; i < foes.length; i += 1) {
        moveToSetAside(state, foes[i]);
      }
      if (state.questDeck.length > 2) {
        const rest = shuffleIds(state.questDeck.slice(1));
        state.questDeck = [state.questDeck[0], ...rest];
      }
      state.encounterDeckIds = shuffleIds(state.encounterDeckIds);
      for (let i = 0; i < numPlayers; i += 1) {
        state.resolutionQueue.push({
          kind: 'reveal_encounter_card',
          payload: { reason: 'Setup (A Presence in the Dark)' },
        });
      }
      return true;
    }

    case 'The-Redhorn-Gate': {
      // Stage 1A: Add Caradhras to staging, set all Snowstorm aside, put Arwen Undómiel under first player.
      const caradhras = findEncounterCardsByName(state, 'Caradhras', ['encounterDeck'])[0];
      if (caradhras) {
        moveToStaging(state, caradhras, 'Setup: Caradhras added to the Staging Area.');
      }
      const storms = findEncounterCardsByName(state, 'Snowstorm', ['encounterDeck']);
      for (const s of storms) moveToSetAside(state, s);
      const arwen = findEncounterCardsByName(state, 'Arwen Undómiel', ['encounterDeck'])[0];
      if (arwen) {
        putObjectiveAllyUnderFirstPlayer(state, arwen, 0);
      }
      state.encounterDeckIds = shuffleIds(state.encounterDeckIds);
      for (let i = 0; i < numPlayers; i += 1) {
        state.resolutionQueue.push({
          kind: 'reveal_encounter_card',
          payload: { reason: 'Setup (Up the Pass)' },
        });
      }
      return true;
    }

    case 'Road-to-Rivendell': {
      // Stage 1A: Put Arwen Undómiel under First Player. Reveal 1 card/player.
      const arwen = findEncounterCardsByName(state, 'Arwen Undómiel', ['encounterDeck'])[0];
      if (arwen) {
        putObjectiveAllyUnderFirstPlayer(state, arwen, 0);
      }
      state.encounterDeckIds = shuffleIds(state.encounterDeckIds);
      for (let i = 0; i < numPlayers; i += 1) {
        state.resolutionQueue.push({
          kind: 'reveal_encounter_card',
          payload: { reason: 'Setup (Along the Misty Mountains)' },
        });
      }
      return true;
    }

    case 'The-Watcher-in-the-Water': {
      // Stage 1A: Set aside The Watcher & Doors of Durin.
      // Stage 1B When Revealed: Reveal cards until at least 2*numPlayers Threat in staging area.
      for (const name of ['The Watcher', 'Doors of Durin']) {
        const card = findEncounterCardsByName(state, name, ['encounterDeck'])[0];
        if (card) moveToSetAside(state, card);
      }
      state.encounterDeckIds = shuffleIds(state.encounterDeckIds);
      const targetThreat = numPlayers * 2;
      let addedThreat = 0;
      let guard = 0;
      while (addedThreat < targetThreat && guard < 10) {
        guard += 1;
        const drawn = drawEncounterTop(state);
        if (!drawn) break;
        drawn.faceDown = false;
        const d = state.catalog[drawn.cardCode];
        if (d && (d.type === 'Enemy' || d.type === 'Location')) {
          moveToStaging(state, drawn, `Stage 1B revealed ${d.name} (Threat ${d.threat ?? 0}).`);
          addedThreat += d.threat ?? 0;
        } else if (d) {
          drawn.zone = 'encounterDiscard';
          state.encounterDiscardIds.push(drawn.instanceId);
          appendLog(state, `Stage 1B revealed Treachery ${d.name}.`, 'warning');
        }
      }
      return true;
    }

    case 'The-Massing-at-Osgiliath': {
      // Stage 1A: Set aside The Witch-king; add 3 unique Scout enemies per player to staging.
      const wk = findEncounterCardsByName(state, 'The Witch-king', ['encounterDeck'])[0];
      if (wk) {
        moveToSetAside(state, wk);
        appendLog(state, 'Setup: The Witch-king set aside out of play.', 'warning');
      }
      const scouts = state.encounterDeckIds
        .map((id) => state.cards[id])
        .filter(
          (c): c is CardInstance =>
            Boolean(c) &&
            state.catalog[c.cardCode]?.traits.some((t) => t.toLowerCase() === 'scout')
        );
      const seenTitles = new Set<string>();
      let added = 0;
      const limit = numPlayers * 3;
      for (const sc of scouts) {
        if (added >= limit) break;
        const title = state.catalog[sc.cardCode]?.name ?? '';
        if (seenTitles.has(title)) continue;
        seenTitles.add(title);
        moveToStaging(state, sc, `Setup: Scout ${title} added to Staging Area.`);
        added += 1;
      }
      state.encounterDeckIds = shuffleIds(state.encounterDeckIds);
      return true;
    }

    default:
      return false;
  }
}

/**
 * Runs bespoke logic when advancing into a new Quest Stage.
 * Returns true if handled completely.
 */
export function runBespokeStageEntered(state: GameState, stageDef: CardDefinition): boolean {
  const slug = state.scenarioId;
  const stageIdx = state.currentQuestIndex + 1;
  const numPlayers = getActivePlayersCount(state);

  if (slug === 'Journey-Along-the-Anduin' && stageIdx === 3) {
    // Stage 3B Ambush on the Shore: reveal 2 encounter cards per player
    appendLog(state, `Stage 3B — Ambush on the Shore! Revealing ${numPlayers * 2} encounter cards!`, 'warning');
    for (let i = 0; i < numPlayers * 2; i += 1) {
      state.resolutionQueue.push({
        kind: 'reveal_encounter_card',
        payload: { reason: 'Ambush on the Shore' },
      });
    }
    return true;
  }

  if (slug === 'Conflict-at-the-Carrock' && stageIdx === 2) {
    // Stage 1B Forced -> Carrock becomes active location; Stage 2B When Revealed -> place all set-aside unique Trolls in staging
    const carrock = findEncounterCardsByName(state, 'The Carrock', ['staging', 'encounterDeck', 'encounterDiscard'])[0];
    if (carrock) {
      makeActiveLocation(state, carrock, true);
      appendLog(state, 'Grimbeorn\'s Quest completed: The Carrock becomes the Active Location!', 'quest');
    }
    const trolls = state.setAsideIds
      .map((id) => state.cards[id])
      .filter(
        (c): c is CardInstance =>
          Boolean(c) &&
          state.catalog[c.cardCode]?.traits.some((t) => t.toLowerCase() === 'troll')
      );
    for (const t of trolls) {
      moveToStaging(state, t, `Stage 2B: ${state.catalog[t.cardCode]?.name} enters the Staging Area!`);
    }
    return true;
  }

  if (slug === 'A-Journey-to-Rhosgobel' && stageIdx === 3) {
    // Stage 3B Return to Rhosgobel: Heal 5 wounds from Wilyador per Athelas controlled. If 0 dmg -> WIN else LOSE!
    const athelasCount = Object.values(state.cards).filter(
      (c) =>
        c.zone === 'play' &&
        normalizeCardName(state.catalog[c.cardCode]?.name ?? '') === 'athelas'
    ).length;
    const wilyador = findEncounterCardsByName(state, 'Wilyador', ['play'])[0];
    if (!wilyador) {
      triggerDefeat(state, 'Wilyador is not in play!');
      return true;
    }
    for (let i = 0; i < athelasCount; i += 1) {
      heal(state, wilyador.instanceId, 5, 'Athelas (Return to Rhosgobel)');
    }
    if (wilyador.tokens.damage === 0) {
      triggerVictory(state, 'Wilyador is completely healed at Rhosgobel! Victory!');
    } else {
      triggerDefeat(
        state,
        `Wilyador still has ${wilyador.tokens.damage} damage after Athelas healing and did not survive.`
      );
    }
    return true;
  }

  if (slug === 'Into-the-Pit' && stageIdx === 2) {
    // Stage 2B Goblin Patrol: Search encounter deck/discard for Patrol Leader (or 1 enemy/player) to staging
    const patrol = findEncounterCardsByName(state, 'Patrol Leader', ['encounterDeck', 'encounterDiscard'])[0];
    if (patrol) {
      moveToStaging(state, patrol, 'Stage 2B — Goblin Patrol: Patrol Leader enters the Staging Area!');
    }
    state.encounterDeckIds = shuffleIds(state.encounterDeckIds);
    return true;
  }

  if (slug === 'The-Seventh-Level' && stageIdx === 2) {
    // Stage 2B The Fate of Balin: Remove Book of Mazarbul from the game
    const book = findEncounterCardsByName(state, 'Book of Mazarbul', ['play', 'staging', 'encounterDeck', 'encounterDiscard'])[0];
    if (book) {
      book.zone = 'removed';
      book.attachedToId = null;
      appendLog(state, 'Stage 2B: Book of Mazarbul removed from the game.', 'quest');
    }
    return true;
  }

  if (slug === 'The-Redhorn-Gate' && stageIdx === 2) {
    // Stage 2B Snowdrifts: Shuffle numPlayers+1 copies of Snowstorm into encounter deck
    const storms = findEncounterCardsByName(state, 'Snowstorm', ['setAside']);
    const toShuffle = Math.min(numPlayers + 1, storms.length);
    for (let i = 0; i < toShuffle; i += 1) {
      state.setAsideIds = state.setAsideIds.filter((id) => id !== storms[i].instanceId);
      storms[i].zone = 'encounterDeck';
      storms[i].faceDown = true;
      state.encounterDeckIds.push(storms[i].instanceId);
    }
    state.encounterDeckIds = shuffleIds(state.encounterDeckIds);
    appendLog(state, `Stage 2B: Shuffled ${toShuffle} Snowstorm(s) into the Encounter Deck!`, 'warning');
    return true;
  }

  if (slug === 'The-Redhorn-Gate' && stageIdx === 3) {
    // Forced from Stage 2B completion: Caradhras becomes active location; Stage 3B shuffles Snowstorms from discard into deck
    const caradhras = findEncounterCardsByName(state, 'Caradhras', ['staging', 'encounterDeck', 'encounterDiscard'])[0];
    if (caradhras) {
      makeActiveLocation(state, caradhras, true);
      appendLog(state, 'Stage 2B Forced: Caradhras becomes the Active Location!', 'quest');
    }
    const discStorms = findEncounterCardsByName(state, 'Snowstorm', ['encounterDiscard']);
    for (const s of discStorms) {
      state.encounterDiscardIds = state.encounterDiscardIds.filter((id) => id !== s.instanceId);
      s.zone = 'encounterDeck';
      s.faceDown = true;
      state.encounterDeckIds.push(s.instanceId);
    }
    state.encounterDeckIds = shuffleIds(state.encounterDeckIds);
    return true;
  }

  if (slug === 'Road-to-Rivendell' && stageIdx === 2) {
    // Stage 2B Orc Outpost: Search for Goblin Gate -> staging (active if none)
    const gate = findEncounterCardsByName(state, 'Goblin Gate', ['encounterDeck', 'encounterDiscard'])[0];
    if (gate) {
      if (!state.activeLocationId) {
        makeActiveLocation(state, gate);
        appendLog(state, 'Stage 2B: Goblin Gate enters play as the Active Location!', 'warning');
      } else {
        moveToStaging(state, gate, 'Stage 2B: Goblin Gate added to the Staging Area!');
      }
      state.encounterDeckIds = shuffleIds(state.encounterDeckIds);
    }
    return true;
  }

  if (slug === 'The-Watcher-in-the-Water' && stageIdx === 2) {
    // Stage 2B The Seething Lake: Add The Watcher to staging, Doors of Durin becomes active location, shuffle Tentacles from discard into deck
    const watcher = findEncounterCardsByName(state, 'The Watcher', ['setAside', 'encounterDeck'])[0];
    if (watcher) {
      moveToStaging(state, watcher, 'Stage 2B: The Watcher emerges into the Staging Area!');
    }
    const doors = findEncounterCardsByName(state, 'Doors of Durin', ['setAside', 'staging', 'encounterDeck'])[0];
    if (doors) {
      makeActiveLocation(state, doors, false);
      appendLog(state, 'Stage 2B: Doors of Durin becomes the Active Location!', 'quest');
    }
    const tentacles = state.encounterDiscardIds
      .map((id) => state.cards[id])
      .filter(
        (c): c is CardInstance =>
          Boolean(c) &&
          state.catalog[c.cardCode]?.traits.some((t) => t.toLowerCase() === 'tentacle')
      );
    for (const t of tentacles) {
      state.encounterDiscardIds = state.encounterDiscardIds.filter((id) => id !== t.instanceId);
      t.zone = 'encounterDeck';
      t.faceDown = true;
      state.encounterDeckIds.push(t.instanceId);
    }
    state.encounterDeckIds = shuffleIds(state.encounterDeckIds);
    return true;
  }

  if (slug === 'The-Massing-at-Osgiliath' && stageIdx === 4) {
    // Stage 4B Race to Minas Tirith: Players have crossed the Anduin! Add The Witch-king to staging.
    state.scenarioFlags.crossedAnduin = true;
    const wk = findEncounterCardsByName(state, 'The Witch-king', ['setAside', 'encounterDeck'])[0];
    if (wk) {
      moveToStaging(state, wk, 'Stage 4B: Players crossed the Anduin! The Witch-king enters the Staging Area!');
    }
    return true;
  }

  // Fallback to StageDef's own text if not matched above
  void stageDef;
  return false;
}

/**
 * Checks bespoke scenario advance/defeat gates before a Quest Stage can advance.
 * Returns null if no bespoke gate applies (fall through to universal compiler).
 */
export function checkBespokeAdvanceGate(
  state: GameState,
  _stageDef: CardDefinition
): { allowed: boolean; reason?: string } | null {
  const slug = state.scenarioId;
  const stageIdx = state.currentQuestIndex + 1;

  if (slug === 'Journey-Along-the-Anduin') {
    if (stageIdx === 1) {
      const trollsInPlay = findEncounterCardsByName(state, 'Hill Troll', ['staging', 'engaged']);
      if (trollsInPlay.length > 0) {
        return { allowed: false, reason: 'Cannot defeat Stage 1B while any Hill Troll is in play!' };
      }
    }
  }

  if (slug === 'Escape-from-Dol-Guldur') {
    const claimedObjectives = Object.values(state.cards).filter(
      (c) =>
        c.zone === 'play' &&
        c.attachedToId !== null &&
        state.catalog[c.cardCode]?.type === 'Objective'
    ).length;
    if (stageIdx === 1 && claimedObjectives < 1) {
      return { allowed: false, reason: 'Need at least 1 claimed Objective card to advance past Stage 1B.' };
    }
    if (stageIdx === 2) {
      if (state.prisonerHeroId) {
        return { allowed: false, reason: 'Must rescue the Prisoner hero before advancing past Stage 2B.' };
      }
      if (claimedObjectives < 3) {
        return { allowed: false, reason: `Need all 3 claimed Objective cards (${claimedObjectives}/3) to advance past Stage 2B.` };
      }
    }
    if (stageIdx === 3) {
      const nazgul = findEncounterCardsByName(state, 'Nazgûl of Dol Guldur', ['staging', 'engaged']);
      if (nazgul.length > 0) {
        return { allowed: false, reason: 'Cannot defeat Stage 3B while Nazgûl of Dol Guldur is in play!' };
      }
    }
  }

  if (slug === 'Conflict-at-the-Carrock' && stageIdx === 2) {
    const trollsInPlay = Object.values(state.cards).filter(
      (c) =>
        (c.zone === 'staging' || c.zone === 'engaged') &&
        state.catalog[c.cardCode]?.type === 'Enemy' &&
        state.catalog[c.cardCode]?.traits.some((t) => t.toLowerCase() === 'troll')
    );
    if (trollsInPlay.length > 0) {
      return { allowed: false, reason: 'Cannot defeat Against the Trolls while any Troll enemies are in play!' };
    }
  }

  if (slug === 'The-Hills-of-Emyn-Muil') {
    const emynLocs = Object.values(state.cards).filter(
      (c) =>
        (c.zone === 'staging' || c.zone === 'activeLocation') &&
        state.catalog[c.cardCode]?.type === 'Location' &&
        state.catalog[c.cardCode]?.traits.some((t) => t.toLowerCase() === 'emyn muil')
    );
    const vp = getTotalVictoryPoints(state);
    if (emynLocs.length > 0 || vp < 20) {
      return {
        allowed: false,
        reason: `Need 0 Emyn Muil locations in play (${emynLocs.length} left) and >= 20 Victory Points (${vp}/20).`,
      };
    }
  }

  if (slug === 'Into-the-Pit' && stageIdx === 1) {
    const bridgeInVD = state.victoryDisplayIds.some(
      (id) => normalizeCardName(state.catalog[state.cards[id]?.cardCode]?.name ?? '') === 'bridgeofkhazaddum'
    );
    if (!bridgeInVD) {
      return { allowed: false, reason: 'Cannot advance past Stage 1B until Bridge of Khazad-dûm is in the Victory Display.' };
    }
  }

  if (slug === 'Return-to-Mirkwood' && stageIdx === 4) {
    const enemies = Object.values(state.cards).filter(
      (c) => (c.zone === 'staging' || c.zone === 'engaged') && state.catalog[c.cardCode]?.type === 'Enemy'
    );
    if (enemies.length > 0) {
      return { allowed: false, reason: 'Cannot defeat Stage 4B (Ambush) while any enemies are in play!' };
    }
  }

  if (slug === 'The-Redhorn-Gate' && stageIdx === 3) {
    const vp = getTotalVictoryPoints(state);
    if (vp < 5) {
      return { allowed: false, reason: `Need at least 5 Victory Points (${vp}/5) to defeat Stage 3B.` };
    }
  }

  if (slug === 'The-Watcher-in-the-Water' && stageIdx === 2) {
    const vp = getTotalVictoryPoints(state);
    if (vp < 3) {
      return { allowed: false, reason: `Need at least 3 Victory Points (${vp}/3) to defeat Stage 2B.` };
    }
  }

  return null;
}

/**
 * Checks immediate bespoke win/advance triggers that happen when enemies/locations leave play
 * (e.g. Journey Along the Anduin Stage 3B "Once there are no enemies in play, win!",
 * Into the Pit Stage 2B "If there are no enemies in play, immediately advance!").
 */
export function checkBespokeImmediateConditions(state: GameState): boolean {
  if (state.gameOver) return true;
  const slug = state.scenarioId;
  const stageIdx = state.currentQuestIndex + 1;

  const enemiesInPlay = Object.values(state.cards).filter(
    (c) =>
      (c.zone === 'staging' || c.zone === 'engaged') &&
      (state.catalog[c.cardCode]?.type === 'Enemy' || c.isOrcGuard)
  );

  if (slug === 'Journey-Along-the-Anduin' && stageIdx === 3) {
    // Only win once staging step of Stage 3B has already run (or enemies were defeated)
    if (enemiesInPlay.length === 0 && state.resolutionQueue.length === 0) {
      triggerVictory(state, 'All ambushers defeated! You survived Journey Along the Anduin!');
      return true;
    }
  }

  if (slug === 'Into-the-Pit' && stageIdx === 2 && enemiesInPlay.length === 0) {
    state.questProgress = 0;
    state.currentQuestIndex = 2;
    appendLog(state, 'No enemies remain in play! Immediately advancing to Stage 3B: A Way Up!', 'victory');
    return true;
  }

  return false;
}

/**
 * Bespoke Quest Progress Placed hooks (e.g., Escape from Dol Guldur Stage 2B Prisoner Rescue!).
 */
export function onBespokeQuestProgressPlaced(state: GameState): void {
  const slug = state.scenarioId;
  const stageIdx = state.currentQuestIndex + 1;

  // Escape from Dol Guldur Stage 2B: after placing any progress on Stage 2B, rescue prisoner & move Nazgûl to staging!
  if (slug === 'Escape-from-Dol-Guldur' && stageIdx === 2 && state.prisonerHeroId) {
    const prisoner = state.cards[state.prisonerHeroId];
    if (prisoner) {
      prisoner.isPrisoner = false;
      prisoner.faceDown = false;
      prisoner.exhausted = false;
      prisoner.tokens.damage += 1;
      state.prisonerHeroId = null;
      appendLog(
        state,
        `PRISONER RESCUED! ${state.catalog[prisoner.cardCode]?.name} returns to the fight with 1 damage!`,
        'victory'
      );
      const nazgul = findEncounterCardsByName(state, 'Nazgûl of Dol Guldur', ['setAside'])[0];
      if (nazgul) {
        moveToStaging(state, nazgul, 'Forced: The Nazgûl of Dol Guldur descends into the Staging Area!');
      }
    }
  }

  // Flight from Moria Stage 2 (Narrow Paths): after placing 1st progress, search for Abandoned Tools
  if (slug === 'Flight-from-Moria' && state.questProgress >= 1) {
    const qDef = state.catalog[state.questDeck[state.currentQuestIndex]];
    if (qDef && /abandoned tools/i.test(qDef.text || '') && !state.scenarioFlags.abandonedToolsFound) {
      const tools = findEncounterCardsByName(state, 'Abandoned Tools', ['encounterDeck', 'encounterDiscard'])[0];
      if (tools) {
        state.scenarioFlags.abandonedToolsFound = true;
        moveToStaging(state, tools, 'Narrow Paths Forced: Abandoned Tools added to the Staging Area!');
        attachSetupGuardian(state, tools);
        state.encounterDeckIds = shuffleIds(state.encounterDeckIds);
      }
    }
  }
}

/**
 * Bespoke Quest Phase Start hooks (Escape from Dol Guldur Stage 3B Orc Guards, Hunt for Gollum Stage 2B).
 */
export function onBespokeQuestPhaseStart(state: GameState): void {
  const slug = state.scenarioId;
  const stageIdx = state.currentQuestIndex + 1;

  if (slug === 'Escape-from-Dol-Guldur' && stageIdx === 3) {
    for (const pid of getActivePlayers(state)) {
      spawnOrcGuardForPlayer(state, pid, 'Stage 3B — Out of the Dungeons');
    }
  }

  if (slug === 'The-Hunt-for-Gollum' && stageIdx === 2) {
    // Forced: look at top 2 encounter cards, reveal 1 and discard the other
    const top1 = drawEncounterTop(state);
    const top2 = drawEncounterTop(state);
    if (top1 && top2) {
      top1.faceDown = false;
      top2.faceDown = false;
      // Discard the higher threat card, reveal the lower one automatically or put top1 into reveal
      top2.zone = 'encounterDiscard';
      state.encounterDiscardIds.push(top2.instanceId);
      state.encounterDeckIds.unshift(top1.instanceId);
      appendLog(
        state,
        `Stage 2B (A New Terror Abroad): Discarded ${state.catalog[top2.cardCode]?.name} and revealing ${state.catalog[top1.cardCode]?.name}!`,
        'warning'
      );
      state.resolutionQueue.push({
        kind: 'reveal_encounter_card',
        payload: { reason: 'A New Terror Abroad' },
      });
    }
  }
}

/**
 * Bespoke Quest Resolution hooks (Success / Failure).
 */
export function onBespokeQuestResolved(state: GameState, succeeded: boolean): void {
  const slug = state.scenarioId;
  const stageIdx = state.currentQuestIndex + 1;

  if (!succeeded) {
    // Return to Mirkwood Stage 2B: if players quest unsuccessfully, Gollum escapes -> DEFEAT
    if (slug === 'Return-to-Mirkwood' && stageIdx === 2) {
      triggerDefeat(state, 'Players quested unsuccessfully on Escape Attempt — Gollum escaped!');
      return;
    }

    // Dungeon Jailor (Escape from Dol Guldur): if in staging after unsuccessful quest, shuffle 1 unclaimed objective back
    const jailors = findEncounterCardsByName(state, 'Dungeon Jailor', ['staging']);
    if (jailors.length > 0) {
      const unclaimedObj = state.stagingAreaIds
        .map((id) => state.cards[id])
        .find((c) => c && state.catalog[c.cardCode]?.type === 'Objective');
      if (unclaimedObj) {
        state.stagingAreaIds = state.stagingAreaIds.filter((id) => id !== unclaimedObj.instanceId);
        delete state.guardedByMap[unclaimedObj.instanceId];
        unclaimedObj.zone = 'encounterDeck';
        unclaimedObj.faceDown = true;
        state.encounterDeckIds.push(unclaimedObj.instanceId);
        state.encounterDeckIds = shuffleIds(state.encounterDeckIds);
        appendLog(
          state,
          `Dungeon Jailor Forced: Shuffled unclaimed ${state.catalog[unclaimedObj.cardCode]?.name} back into the Encounter Deck!`,
          'warning'
        );
      }
    }
  } else {
    // The Hunt for Gollum Stage 1B: after questing successfully, look at top 3, reveal 1, discard 2
    if (slug === 'The-Hunt-for-Gollum' && stageIdx === 1) {
      const c1 = drawEncounterTop(state);
      const c2 = drawEncounterTop(state);
      const c3 = drawEncounterTop(state);
      const drawn = [c1, c2, c3].filter((x): x is CardInstance => Boolean(x));
      if (drawn.length > 0) {
        // Prefer revealing a Signs of Gollum clue if among top 3!
        const clue = drawn.find(
          (x) => state.catalog[x.cardCode]?.traits.some((t) => t.toLowerCase() === 'clue')
        );
        const pick = clue ?? drawn[0];
        for (const other of drawn) {
          if (other.instanceId !== pick.instanceId) {
            other.zone = 'encounterDiscard';
            other.faceDown = false;
            state.encounterDiscardIds.push(other.instanceId);
          }
        }
        state.encounterDeckIds.unshift(pick.instanceId);
        appendLog(
          state,
          `Stage 1B (The Hunt Begins): Revealed ${state.catalog[pick.cardCode]?.name} from top 3 cards and discarded the rest.`,
          'quest'
        );
        state.resolutionQueue.push({
          kind: 'reveal_encounter_card',
          payload: { reason: 'The Hunt Begins' },
        });
      }
    }
  }

  // The Dead Marshes: Gollum Forced Escape Test at end of Quest Phase
  if (slug === 'The-Dead-Marshes') {
    const gollum = findEncounterCardsByName(state, 'Gollum', ['staging'])[0];
    if (gollum) {
      const committedWp = Object.values(state.cards)
        .filter((c) => c.zone === 'play' && c.committedToQuest)
        .reduce((s, c) => s + getEffectiveStats(state, c.instanceId).willpower, 0);
      const numCards = getActivePlayersCount(state);
      let escapeTotal = 0;
      for (let i = 0; i < numCards; i += 1) {
        const tc = drawEncounterTop(state);
        if (!tc) break;
        tc.zone = 'encounterDiscard';
        tc.faceDown = false;
        state.encounterDiscardIds.push(tc.instanceId);
        const td = state.catalog[tc.cardCode];
        const escMatch = (td?.text || '').match(/Escape:\s*(\d+)/i);
        escapeTotal += escMatch ? parseInt(escMatch[1], 10) : 0;
      }
      if (committedWp < escapeTotal) {
        gollum.tokens.resources += 2;
        appendLog(
          state,
          `Gollum Escape Test FAILED (WP ${committedWp} vs Escape ${escapeTotal})! +2 resources on Gollum (${gollum.tokens.resources}/8).`,
          'warning'
        );
        if (gollum.tokens.resources >= 8) {
          state.stagingAreaIds = state.stagingAreaIds.filter((id) => id !== gollum.instanceId);
          gollum.zone = 'encounterDeck';
          gollum.faceDown = true;
          gollum.tokens.resources = 0;
          state.encounterDeckIds.push(gollum.instanceId);
          state.encounterDeckIds = shuffleIds(state.encounterDeckIds);
          appendLog(state, 'Gollum reached 8 resources and slipped back into the Encounter Deck!', 'warning');
        }
      } else {
        appendLog(
          state,
          `Gollum Escape Test PASSED (WP ${committedWp} vs Escape ${escapeTotal})!`,
          'quest'
        );
      }
    }
  }
}

/**
 * Bespoke Encounter / Combat Phase Start hooks.
 */
export function onBespokeEncounterPhaseStart(state: GameState): void {
  const slug = state.scenarioId;

  // Return to Mirkwood: Attercop, Attercop automatically engages player guarding Gollum
  if (slug === 'Return-to-Mirkwood') {
    const guardPid = String(state.scenarioFlags.gollumGuardPlayerId ?? state.firstPlayerId);
    const attercops = findEncounterCardsByName(state, 'Attercop, Attercop', ['staging']);
    for (const a of attercops) {
      state.stagingAreaIds = state.stagingAreaIds.filter((id) => id !== a.instanceId);
      a.zone = 'engaged';
      a.engagedPlayerId = guardPid;
      appendLog(state, `Attercop, Attercop automatically engages ${state.players[guardPid]?.name}!`, 'combat');
    }
  }

  // Massing at Osgiliath: Snaga Scouts automatically engage lowest-threat player
  if (slug === 'The-Massing-at-Osgiliath') {
    const active = getActivePlayers(state);
    const lowestPid = active.sort((a, b) => state.players[a].threat - state.players[b].threat)[0];
    if (lowestPid) {
      const snagas = findEncounterCardsByName(state, 'Snaga Scouts', ['staging']);
      for (const s of snagas) {
        state.stagingAreaIds = state.stagingAreaIds.filter((id) => id !== s.instanceId);
        s.zone = 'engaged';
        s.engagedPlayerId = lowestPid;
        appendLog(state, `Snaga Scouts automatically engage ${state.players[lowestPid].name}!`, 'combat');
      }
    }
  }
}

export function onBespokeCombatPhaseStart(state: GameState): void {
  // Return to Mirkwood Stage 4B (Ambush): all enemies in play engage player guarding Gollum
  if (state.scenarioId === 'Return-to-Mirkwood' && state.currentQuestIndex + 1 === 4) {
    const guardPid = String(state.scenarioFlags.gollumGuardPlayerId ?? state.firstPlayerId);
    const stagingEnemies = state.stagingAreaIds
      .map((id) => state.cards[id])
      .filter((c): c is CardInstance => Boolean(c) && state.catalog[c.cardCode]?.type === 'Enemy');
    for (const e of stagingEnemies) {
      state.stagingAreaIds = state.stagingAreaIds.filter((id) => id !== e.instanceId);
      e.zone = 'engaged';
      e.engagedPlayerId = guardPid;
      appendLog(state, `Stage 4B Ambush: ${state.catalog[e.cardCode]?.name} engages ${state.players[guardPid]?.name}!`, 'combat');
    }
  }
}

/**
 * Bespoke Location Explored triggers (Into the Pit chain, Forest Grove -> Athelas).
 */
export function onBespokeLocationExplored(
  state: GameState,
  _locInst: CardInstance,
  def: CardDefinition
): void {
  const norm = normalizeCardName(def.name);

  if (norm === 'eastgate') {
    const firstHall = findEncounterCardsByName(state, 'First Hall', ['setAside', 'encounterDeck'])[0];
    if (firstHall) {
      moveToStaging(state, firstHall, 'East-gate explored: First Hall added to the Staging Area!');
    }
  } else if (norm === 'firsthall') {
    const bridge = findEncounterCardsByName(state, 'Bridge of Khazad-dûm', ['setAside', 'encounterDeck'])[0];
    if (bridge) {
      moveToStaging(state, bridge, 'First Hall explored: Bridge of Khazad-dûm added to the Staging Area!');
    }
  } else if (norm === 'forestgrove') {
    const athelas = findEncounterCardsByName(state, 'Athelas', ['encounterDeck', 'encounterDiscard'])[0];
    if (athelas) {
      moveToStaging(state, athelas, 'Forest Grove explored: Athelas Objective added to the Staging Area!');
      attachSetupGuardian(state, athelas);
      state.encounterDeckIds = shuffleIds(state.encounterDeckIds);
    }
  }
}

/**
 * Bespoke Actions on iconic Objectives & Locations (Grimbeorn the Old, Cave Torch, Doors of Durin, Zigil Mineshaft).
 */
export function getBespokeEncounterActions(state: GameState, playerId: string): LegalAction[] {
  const actions: LegalAction[] = [];

  // Grimbeorn the Old (in staging): Spend 1 Leadership resource to place resource on Grimbeorn (at 8, joins as Ally!)
  const grimbeorn = findEncounterCardsByName(state, 'Grimbeorn the Old', ['staging'])[0];
  if (grimbeorn && !isObjectiveGuarded(state, grimbeorn.instanceId)) {
    const leadHeroes = getPlayerHeroesInPlay(state, playerId).filter(
      (h) => getEffectiveStats(state, h.instanceId).spheres.includes('Leadership') && h.tokens.resources >= 1
    );
    if (leadHeroes.length > 0) {
      actions.push({
        action: { type: 'ACTIVATE_ABILITY', playerId, instanceId: grimbeorn.instanceId },
        label: `Grimbeorn: Add 1 Leadership Resource (${grimbeorn.tokens.resources}/8)`,
        description: 'At 8 resources, Grimbeorn the Old joins as a powerful Ally!',
        sourceInstanceId: grimbeorn.instanceId,
        category: 'ability',
      });
    }
  }

  // Cave Torch (in play attached to hero): Exhaust Cave Torch to place 3 progress on a Dark location
  const caveTorch = findEncounterCardsByName(state, 'Cave Torch', ['play'])[0];
  if (caveTorch && !caveTorch.exhausted && caveTorch.controllerId === playerId) {
    const darkLocs = Object.values(state.cards).filter(
      (c) =>
        (c.zone === 'staging' || c.zone === 'activeLocation') &&
        state.catalog[c.cardCode]?.type === 'Location' &&
        state.catalog[c.cardCode]?.traits.some((t) => t.toLowerCase() === 'dark')
    );
    if (darkLocs.length > 0) {
      actions.push({
        action: { type: 'ACTIVATE_ABILITY', playerId, instanceId: caveTorch.instanceId },
        label: 'Cave Torch: +3 Progress on Dark Location',
        description: 'Exhaust Cave Torch -> +3 progress on a Dark location (discard top encounter card; if Enemy, add to staging).',
        sourceInstanceId: caveTorch.instanceId,
        category: 'ability',
      });
    }
  }

  // Doors of Durin (active location): Once per round discard 1 hand card to attempt opening the Doors for 3 VP
  if (state.activeLocationId) {
    const al = state.cards[state.activeLocationId];
    const alDef = al ? state.catalog[al.cardCode] : undefined;
    if (
      al &&
      alDef &&
      normalizeCardName(alDef.name) === 'doorsofdurin' &&
      al.triggeredThisRound === 0
    ) {
      const hand = Object.values(state.cards).filter((c) => c.ownerId === playerId && c.zone === 'hand');
      if (hand.length > 0) {
        actions.push({
          action: { type: 'ACTIVATE_ABILITY', playerId, instanceId: al.instanceId },
          label: 'Doors of Durin: Speak Friend & Enter',
          description: 'Discard a card from hand and top of encounter deck; matching first letter adds Doors of Durin to Victory Display!',
          sourceInstanceId: al.instanceId,
          category: 'ability',
        });
      }
    }
  }

  // Zigil Mineshaft: Raise each player's threat by 1 to place 1 progress on Zigil Mineshaft
  for (const loc of findEncounterCardsByName(state, 'Zigil Mineshaft', ['staging', 'activeLocation'])) {
    actions.push({
      action: { type: 'ACTIVATE_ABILITY', playerId, instanceId: loc.instanceId },
      label: 'Zigil Mineshaft: +1 Threat -> +1 Progress',
      description: 'Raise each player\'s threat by 1 to place 1 progress token on Zigil Mineshaft.',
      sourceInstanceId: loc.instanceId,
      category: 'ability',
    });
  }

  // Arwen Undómiel (Objective-Ally): After Arwen exhausts, add 1 resource to a hero (handled via ready action or exhaust hook; expose Action fallback if ready)
  // Wrapped! (Condition attachment): Combat Action: Exhaust another hero without Tentacle to discard Wrapped!
  if (state.phase === 'Combat') {
    const wrapped = findEncounterCardsByName(state, 'Wrapped!', ['play']);
    const readyCleanHeroes = getPlayerHeroesInPlay(state, playerId).filter((h) => !h.exhausted);
    for (const w of wrapped) {
      if (readyCleanHeroes.some((h) => h.instanceId !== w.attachedToId)) {
        actions.push({
          action: { type: 'ACTIVATE_ABILITY', playerId, instanceId: w.instanceId },
          label: 'Break Free of Wrapped! (Exhaust Hero)',
          description: 'Exhaust a hero you control without a Tentacle attachment to discard Wrapped!.',
          sourceInstanceId: w.instanceId,
          category: 'ability',
        });
      }
    }
  }

  return actions;
}

export function resolveBespokeEncounterAction(
  state: GameState,
  playerId: string,
  instanceId: string
): boolean {
  const inst = state.cards[instanceId];
  const def = inst ? state.catalog[inst.cardCode] : undefined;
  if (!inst || !def) return false;
  const norm = normalizeCardName(def.name);

  if (norm === 'grimbeorntheold' && inst.zone === 'staging') {
    if (spendResourcesFromMatchingHeroes(state, playerId, 'Leadership', 1)) {
      inst.tokens.resources += 1;
      appendLog(state, `Placed 1 Leadership resource on Grimbeorn the Old (${inst.tokens.resources}/8).`, 'action');
      if (inst.tokens.resources >= 8) {
        putObjectiveAllyUnderFirstPlayer(state, inst, 0);
      }
    }
    return true;
  }

  if (norm === 'cavetorch' && inst.zone === 'play' && !inst.exhausted) {
    inst.exhausted = true;
    const darkLoc = Object.values(state.cards).find(
      (c) =>
        (c.zone === 'activeLocation' || c.zone === 'staging') &&
        state.catalog[c.cardCode]?.type === 'Location' &&
        state.catalog[c.cardCode]?.traits.some((t) => t.toLowerCase() === 'dark')
    );
    if (darkLoc) {
      const qp = getEffectiveStats(state, darkLoc.instanceId).questPoints;
      darkLoc.tokens.progress += 3;
      appendLog(state, `Cave Torch placed 3 progress on ${state.catalog[darkLoc.cardCode]?.name}!`, 'quest');
      if (qp > 0 && darkLoc.tokens.progress >= qp) {
        discardCardFromPlay(state, darkLoc.instanceId, 'explored');
      }
    }
    const top = drawEncounterTop(state);
    if (top) {
      top.faceDown = false;
      const td = state.catalog[top.cardCode];
      if (td?.type === 'Enemy') {
        moveToStaging(state, top, `Cave Torch Forced: Enemy ${td.name} attracted to the Staging Area!`);
      } else {
        top.zone = 'encounterDiscard';
        state.encounterDiscardIds.push(top.instanceId);
        appendLog(state, `Cave Torch Forced: Discarded ${td?.name ?? 'card'} from encounter deck.`, 'info');
      }
    }
    return true;
  }

  if (norm === 'doorsofdurin' && inst.zone === 'activeLocation') {
    inst.triggeredThisRound += 1;
    const hand = Object.values(state.cards).filter((c) => c.ownerId === playerId && c.zone === 'hand');
    if (hand.length > 0) {
      const discarded = hand[0];
      discarded.zone = 'discard';
      const pFirst = (state.catalog[discarded.cardCode]?.name ?? ' ')[0]?.toUpperCase();
      const top = drawEncounterTop(state);
      if (top) {
        top.faceDown = false;
        top.zone = 'encounterDiscard';
        state.encounterDiscardIds.push(top.instanceId);
        const eName = state.catalog[top.cardCode]?.name ?? ' ';
        const eFirst = eName[0]?.toUpperCase();
        if (pFirst === eFirst) {
          appendLog(
            state,
            `Doors of Durin OPENED! "${state.catalog[discarded.cardCode]?.name}" matched "${eName}" (${pFirst})! +3 Victory Points!`,
            'victory'
          );
          discardCardFromPlay(state, inst.instanceId, 'explored');
        } else {
          appendLog(
            state,
            `Doors of Durin failed ("${state.catalog[discarded.cardCode]?.name}" vs "${eName}").`,
            'warning'
          );
        }
      }
    }
    return true;
  }

  if (norm === 'zigilmineshaft' && isCardInPlayZone(inst.zone)) {
    for (const pid of getActivePlayers(state)) {
      modifyThreat(state, pid, 1, 'Zigil Mineshaft');
    }
    inst.tokens.progress += 1;
    appendLog(state, `Zigil Mineshaft gained +1 progress (${inst.tokens.progress}/${getEffectiveStats(state, inst.instanceId).questPoints}).`, 'quest');
    if (inst.tokens.progress >= getEffectiveStats(state, inst.instanceId).questPoints) {
      discardCardFromPlay(state, inst.instanceId, 'explored');
    }
    return true;
  }

  if (norm === 'wrapped' && inst.zone === 'play') {
    const helper = getPlayerHeroesInPlay(state, playerId).find(
      (h) => !h.exhausted && h.instanceId !== inst.attachedToId
    );
    if (helper) {
      exhaustCharacter(state, helper.instanceId);
      discardCardFromPlay(state, inst.instanceId, 'action');
      appendLog(state, `${state.catalog[helper.cardCode]?.name} exhausted to break Wrapped!`, 'action');
    }
    return true;
  }

  return false;
}

// Keep unused imports clean if needed
void dealDamage;
void addResources;
void getAllCharactersInPlay;
void getPlayerCharactersInPlay;
void nextId;
