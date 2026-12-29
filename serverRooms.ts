import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import type { IncomingMessage, Server as HttpServer } from 'http';
import type { Express, Request, Response } from 'express';
import { WebSocket, WebSocketServer } from 'ws';
import { applyAction, createInitialGameState, getLegalActions } from './src/engine/gameEngine';
import { getEncounterCatalog } from './src/engine/encounterData';
import { normalizeRawCardRecord } from './src/engine/catalogUtils';
import type {
  CardDefinition,
  DeckDefinition,
  GameAction,
  GameState,
  LoadedScenario,
} from './src/engine/types';
import type {
  ClientWsMessage,
  CreateRoomRequest,
  DeckSummary,
  GameStateWithoutCatalog,
  JoinRoomRequest,
  RoomAuthResponse,
  RoomChatMessage,
  RoomPublicState,
  RoomSeatPublic,
  ScenarioDifficultyMode,
  ServerWsMessage,
  UpdateRoomRequest,
} from './src/shared/multiplayerTypes';

// Unambiguous alphabet (excludes 0/O and 1/I to avoid voice/chat typos)
const CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const ROOM_CODE_LENGTH = 6;
const ROOM_CODE_REGEX = /^[A-Z0-9]{6}$/;
const MAX_ACTIVE_ROOMS = 200;
const ROOM_IDLE_TTL_MS = 4 * 60 * 60 * 1000; // 4 hours
const MAX_CHAT_HISTORY = 60;
const MAX_CHAT_LENGTH = 300;
const MAX_NAME_LENGTH = 28;
const MAX_DECK_CARDS = 150;

const VALID_GAME_ACTION_TYPES = new Set<GameAction['type']>([
  'PLAY_CARD',
  'ACTIVATE_ABILITY',
  'TOGGLE_QUEST_COMMIT',
  'CONFIRM_QUEST_COMMIT',
  'OPTIONAL_ENGAGE',
  'PASS_OPTIONAL_ENGAGE',
  'SELECT_ATTACKING_ENEMY',
  'DECLARE_DEFENDER',
  'CONFIRM_DEFENDERS',
  'DECLARE_UNDEFENDED',
  'SELECT_ATTACK_TARGET',
  'TOGGLE_ATTACKER',
  'CONFIRM_ATTACK',
  'PASS_PLAYER_ATTACKS',
  'PASS_ACTION_WINDOW',
  'RESOLVE_CHOICE',
  'RESOLVE_TOP_CARD_MODAL',
  'TOGGLE_FULL_CONTROL',
  'ADVANCE_STEP',
]);

interface InternalSeat {
  playerId: string;
  name: string;
  isHost: boolean;
  seatToken: string;
  ready: boolean;
  deck: DeckDefinition;
  deckSummary: DeckSummary;
  customCardDefs: Record<string, CardDefinition>;
  sockets: Set<WebSocket>;
}

interface InternalRoom {
  code: string;
  status: 'lobby' | 'playing';
  maxPlayers: number;
  scenarioSlug: string;
  scenarioTitle: string;
  scenarioMode: ScenarioDifficultyMode;
  seats: InternalSeat[];
  chat: RoomChatMessage[];
  gameState: GameState | null;
  stateVersion: number;
  createdAt: number;
  lastActivityAt: number;
}

export interface RoomServerDeps {
  fetchRingsDbCards: () => Promise<unknown[]>;
  fetchScenarioDetail: (slug: string, mode: ScenarioDifficultyMode) => Promise<LoadedScenario>;
  baseDir: string;
}

function generateRoomCode(existing: Set<string>): string {
  for (let attempt = 0; attempt < 40; attempt++) {
    const bytes = crypto.randomBytes(ROOM_CODE_LENGTH);
    let code = '';
    for (let i = 0; i < ROOM_CODE_LENGTH; i++) {
      code += CODE_ALPHABET[bytes[i] % CODE_ALPHABET.length];
    }
    if (!existing.has(code)) return code;
  }
  return crypto.randomBytes(3).toString('hex').toUpperCase();
}

function generateSeatToken(): string {
  return crypto.randomBytes(32).toString('hex');
}

function timingSafeTokenEquals(a: string, b: string): boolean {
  const bufA = Buffer.from(a, 'utf8');
  const bufB = Buffer.from(b, 'utf8');
  if (bufA.length !== bufB.length) return false;
  return crypto.timingSafeEqual(bufA, bufB);
}

function sanitizePlayerName(raw: unknown, fallback: string): string {
  if (typeof raw !== 'string') return fallback;
  const cleaned = raw.replace(/[\r\n\t]+/g, ' ').trim().slice(0, MAX_NAME_LENGTH);
  return cleaned || fallback;
}

function sanitizeRoomCode(raw: unknown): string | null {
  if (typeof raw !== 'string') return null;
  const upper = raw.trim().toUpperCase().replace(/[^A-Z0-9]/g, '');
  return ROOM_CODE_REGEX.test(upper) ? upper : null;
}

function sanitizeScenarioMode(raw: unknown): ScenarioDifficultyMode {
  return raw === 'easy' || raw === 'nightmare' ? raw : 'normal';
}

function validateAndSanitizeDeck(raw: unknown): DeckDefinition | null {
  if (!raw || typeof raw !== 'object') return null;
  const obj = raw as Record<string, unknown>;
  const id = typeof obj.id === 'string' && obj.id.trim() ? obj.id.trim().slice(0, 80) : 'custom';
  const name =
    typeof obj.name === 'string' && obj.name.trim()
      ? obj.name.trim().slice(0, 80)
      : 'Fellowship Deck';
  const heroCodes = Array.isArray(obj.heroCodes)
    ? obj.heroCodes
        .filter((c): c is string => typeof c === 'string' && c.trim().length > 0 && c.length <= 64)
        .slice(0, 3)
    : [];
  if (heroCodes.length === 0) return null;

  const cardCounts: Record<string, number> = {};
  let totalCards = 0;
  const rawCounts = obj.cardCounts;
  if (rawCounts && typeof rawCounts === 'object' && !Array.isArray(rawCounts)) {
    for (const [code, qty] of Object.entries(rawCounts as Record<string, unknown>)) {
      if (typeof code !== 'string' || !code.trim() || code.length > 64) continue;
      const n = typeof qty === 'number' ? Math.floor(qty) : 0;
      if (n <= 0 || n > 10) continue;
      if (totalCards + n > MAX_DECK_CARDS) break;
      cardCounts[code.trim()] = n;
      totalCards += n;
    }
  }
  if (totalCards === 0) return null;

  return {
    id,
    name,
    heroCodes,
    cardCounts,
    isStarterDeck: Boolean(obj.isStarterDeck),
    description: typeof obj.description === 'string' ? obj.description.slice(0, 200) : undefined,
    createdAt: typeof obj.createdAt === 'string' ? obj.createdAt.slice(0, 40) : new Date().toISOString(),
  };
}

function sanitizeCustomDefsForDeck(
  deck: DeckDefinition,
  rawDefs: unknown
): Record<string, CardDefinition> {
  const result: Record<string, CardDefinition> = {};
  if (!rawDefs || typeof rawDefs !== 'object' || Array.isArray(rawDefs)) return result;
  const neededCodes = new Set<string>([...deck.heroCodes, ...Object.keys(deck.cardCounts)]);
  for (const code of neededCodes) {
    const raw = (rawDefs as Record<string, unknown>)[code];
    if (!raw || typeof raw !== 'object') continue;
    const normalized = normalizeRawCardRecord(raw as Record<string, unknown>, 0);
    if (normalized) {
      result[code] = { ...normalized, code };
    }
  }
  return result;
}

function computeDeckSummary(
  deck: DeckDefinition,
  catalog: Record<string, CardDefinition>,
  customDefs: Record<string, CardDefinition>
): DeckSummary {
  const cardCount = Object.values(deck.cardCounts).reduce((sum, q) => sum + q, 0);
  let startingThreat = 0;
  for (const hCode of deck.heroCodes) {
    const def = catalog[hCode] ?? customDefs[hCode];
    startingThreat += def?.threatCost ?? 0;
  }
  return {
    id: deck.id,
    name: deck.name,
    heroCodes: deck.heroCodes,
    cardCount,
    startingThreat,
  };
}

function stripCatalog(state: GameState): GameStateWithoutCatalog {
  const { catalog: _ignored, ...rest } = state;
  return rest;
}

function extractBearerToken(req: Request): string | null {
  const header = req.headers.authorization;
  if (!header || typeof header !== 'string') return null;
  if (!header.startsWith('Bearer ')) return null;
  const token = header.slice(7).trim();
  return token.length >= 16 && token.length <= 128 ? token : null;
}

function toPublicSeat(seat: InternalSeat): RoomSeatPublic {
  return {
    playerId: seat.playerId,
    name: seat.name,
    isHost: seat.isHost,
    connected: seat.sockets.size > 0,
    ready: seat.ready,
    deckSummary: seat.deckSummary,
  };
}

function toPublicRoom(room: InternalRoom): RoomPublicState {
  return {
    code: room.code,
    status: room.status,
    maxPlayers: room.maxPlayers,
    scenarioSlug: room.scenarioSlug,
    scenarioTitle: room.scenarioTitle,
    scenarioMode: room.scenarioMode,
    seats: room.seats.map(toPublicSeat),
    chat: room.chat,
    createdAt: room.createdAt,
    stateVersion: room.stateVersion,
  };
}

function sendWs(ws: WebSocket, msg: ServerWsMessage): void {
  if (ws.readyState === WebSocket.OPEN) {
    ws.send(JSON.stringify(msg));
  }
}

function broadcastRoom(room: InternalRoom, msg: ServerWsMessage): void {
  const payload = JSON.stringify(msg);
  for (const seat of room.seats) {
    for (const sock of seat.sockets) {
      if (sock.readyState === WebSocket.OPEN) {
        sock.send(payload);
      }
    }
  }
}

function authorizeGameAction(
  state: GameState,
  seatPlayerId: string,
  action: GameAction
): { ok: true } | { ok: false; error: string } {
  if (!action || typeof action !== 'object' || !VALID_GAME_ACTION_TYPES.has(action.type)) {
    return { ok: false, error: 'Invalid game action' };
  }
  if (state.gameOver) {
    return { ok: false, error: 'Match is already complete' };
  }

  // Actions that do not carry a playerId field
  const GLOBAL_ACTIONS = new Set(['RESOLVE_TOP_CARD_MODAL', 'TOGGLE_FULL_CONTROL', 'ADVANCE_STEP']);
  if (!GLOBAL_ACTIONS.has(action.type)) {
    const pid = (action as { playerId?: unknown }).playerId;
    if (typeof pid !== 'string' || pid !== seatPlayerId) {
      return { ok: false, error: 'You can only perform actions for your own seat' };
    }
  }

  // Pending choice gate: only the targeted player may resolve it
  if (state.pendingChoice) {
    if (action.type !== 'RESOLVE_CHOICE') {
      return { ok: false, error: 'Waiting for pending choice resolution' };
    }
    if (state.pendingChoice.playerId !== seatPlayerId) {
      return { ok: false, error: 'Waiting on another player to resolve this choice' };
    }
    if (
      !Array.isArray(action.selectedOptionIds) ||
      action.selectedOptionIds.length > 50 ||
      !action.selectedOptionIds.every((id) => typeof id === 'string')
    ) {
      return { ok: false, error: 'Invalid choice selection payload' };
    }
    return { ok: true };
  }

  // Scry / Top card modal gate
  if (state.revealedTopCardModal) {
    if (action.type !== 'RESOLVE_TOP_CARD_MODAL') {
      return { ok: false, error: 'Resolve the top card reveal first' };
    }
    if (state.revealedTopCardModal.playerId !== seatPlayerId) {
      return { ok: false, error: 'Only the viewing player can resolve this reveal' };
    }
    return { ok: true };
  }

  if (action.type === 'TOGGLE_FULL_CONTROL' || action.type === 'ADVANCE_STEP') {
    if (state.activePlayerId !== seatPlayerId && state.firstPlayerId !== seatPlayerId) {
      return { ok: false, error: 'Only the active player can advance this step' };
    }
    return { ok: true };
  }

  // Verify the caller actually has legal actions in the current step/window
  const legal = getLegalActions(state, seatPlayerId);
  if (legal.length === 0) {
    return { ok: false, error: 'It is not your turn to act right now' };
  }
  return { ok: true };
}

export function attachMultiplayerRooms(
  app: Express,
  httpServer: HttpServer,
  deps: RoomServerDeps
): void {
  const rooms = new Map<string, InternalRoom>();

  // Load local baseline player cards once on the server so decks always resolve authoritatively
  const localBaselineCatalog: Record<string, CardDefinition> = { ...getEncounterCatalog() };
  try {
    const jsonPath = path.join(
      deps.baseDir,
      'public',
      'assets',
      'aistudio',
      'lotr_player_cards_f58c37d8.json'
    );
    if (fs.existsSync(jsonPath)) {
      const raw = JSON.parse(fs.readFileSync(jsonPath, 'utf8'));
      const rows = Array.isArray(raw) ? raw : Array.isArray(raw?.cards) ? raw.cards : [];
      rows.forEach((row: Record<string, unknown>, idx: number) => {
        const card = normalizeRawCardRecord(row, idx);
        if (card) localBaselineCatalog[card.code] = card;
      });
    }
  } catch {
    // Proceed with encounter catalog + RingsDB fallback
  }

  async function buildServerPlayerCatalog(): Promise<Record<string, CardDefinition>> {
    const merged: Record<string, CardDefinition> = { ...localBaselineCatalog };
    try {
      const rdbRows = (await deps.fetchRingsDbCards()) as Record<string, unknown>[];
      rdbRows.forEach((row, idx) => {
        const card = normalizeRawCardRecord(row, idx);
        if (!card) return;
        const existing = merged[card.code];
        if (existing) {
          merged[card.code] = {
            ...existing,
            imageUrl: card.imageUrl ?? existing.imageUrl,
            text: existing.text || card.text,
            keywords: existing.keywords.length > 0 ? existing.keywords : card.keywords,
          };
        } else {
          merged[card.code] = card;
        }
      });
    } catch {
      // Offline fallback to baseline catalog
    }
    return merged;
  }

  function findAuthenticatedSeat(room: InternalRoom, token: string | null): InternalSeat | null {
    if (!token) return null;
    for (const seat of room.seats) {
      if (timingSafeTokenEquals(seat.seatToken, token)) {
        return seat;
      }
    }
    return null;
  }

  function cleanupIdleRooms(): void {
    const now = Date.now();
    for (const [code, room] of rooms.entries()) {
      const anyConnected = room.seats.some((s) => s.sockets.size > 0);
      if (!anyConnected && now - room.lastActivityAt > ROOM_IDLE_TTL_MS) {
        rooms.delete(code);
      }
    }
  }

  // Periodic idle cleanup (unref so it never blocks shutdown)
  const cleanupTimer = setInterval(cleanupIdleRooms, 15 * 60 * 1000);
  cleanupTimer.unref();

  function buildCompactMatchCatalog(
    fullPlayerCatalog: Record<string, CardDefinition>,
    room: InternalRoom,
    scenario: LoadedScenario | null
  ): Record<string, CardDefinition> {
    const compact: Record<string, CardDefinition> = {};

    // Always include Passage Through Mirkwood encounter catalog if that's the scenario (or fallback)
    if (!scenario || room.scenarioSlug === 'Passage-Through-Mirkwood') {
      Object.assign(compact, getEncounterCatalog());
    }

    // Include every card referenced by any seated player's deck
    for (const seat of room.seats) {
      const codes = new Set<string>([...seat.deck.heroCodes, ...Object.keys(seat.deck.cardCounts)]);
      for (const code of codes) {
        const def = fullPlayerCatalog[code] ?? seat.customCardDefs[code];
        if (def) compact[code] = def;
      }
    }

    // Include scenario quests & encounter cards
    if (scenario) {
      for (const q of scenario.quests) {
        compact[q.code] = q;
      }
      for (const entry of scenario.encounterCards) {
        compact[entry.card.code] = entry.card;
      }
    }

    return compact;
  }

  function executeAuthorizedAction(
    room: InternalRoom,
    seat: InternalSeat,
    action: GameAction
  ): { ok: true; state: GameState; version: number } | { ok: false; error: string } {
    if (room.status !== 'playing' || !room.gameState) {
      return { ok: false, error: 'Match has not started yet' };
    }
    const authCheck = authorizeGameAction(room.gameState, seat.playerId, action);
    if (!authCheck.ok) return authCheck;

    let nextState: GameState;
    try {
      nextState = applyAction(room.gameState, action);
    } catch (err) {
      return {
        ok: false,
        error: err instanceof Error ? err.message : 'Invalid or malformed game action',
      };
    }

    room.gameState = nextState;
    room.stateVersion += 1;
    room.lastActivityAt = Date.now();

    broadcastRoom(room, {
      type: 'game:updated',
      state: stripCatalog(nextState),
      version: room.stateVersion,
    });

    return { ok: true, state: nextState, version: room.stateVersion };
  }

  // ============================================================
  // REST ENDPOINTS FOR MULTIPLAYER LOBBY & ROOM MANAGEMENT
  // ============================================================

  // 1. Create a new Co-Op Room
  app.post('/api/rooms', async (req: Request, res: Response) => {
    try {
      cleanupIdleRooms();
      if (rooms.size >= MAX_ACTIVE_ROOMS) {
        res.status(503).json({ error: 'Server room capacity reached. Please try again later.' });
        return;
      }

      const body = (req.body ?? {}) as CreateRoomRequest;
      const deck = validateAndSanitizeDeck(body.deck);
      if (!deck) {
        res.status(400).json({ error: 'A valid Fellowship deck is required to create a room.' });
        return;
      }

      const playerName = sanitizePlayerName(body.playerName, 'Player 1');
      const maxPlayers = Math.min(4, Math.max(2, Number(body.maxPlayers) || 2));
      const scenarioSlug =
        typeof body.scenarioSlug === 'string' && body.scenarioSlug.trim()
          ? body.scenarioSlug.trim().slice(0, 140)
          : 'Passage-Through-Mirkwood';
      const scenarioTitle =
        typeof body.scenarioTitle === 'string' && body.scenarioTitle.trim()
          ? body.scenarioTitle.trim().slice(0, 140)
          : 'Passage Through Mirkwood';
      const scenarioMode = sanitizeScenarioMode(body.scenarioMode);

      const customCardDefs = sanitizeCustomDefsForDeck(deck, body.customCardDefs);
      const code = generateRoomCode(new Set(rooms.keys()));
      const seatToken = generateSeatToken();
      const now = Date.now();

      const hostSeat: InternalSeat = {
        playerId: 'p1',
        name: playerName,
        isHost: true,
        seatToken,
        ready: true,
        deck,
        deckSummary: computeDeckSummary(deck, localBaselineCatalog, customCardDefs),
        customCardDefs,
        sockets: new Set(),
      };

      const room: InternalRoom = {
        code,
        status: 'lobby',
        maxPlayers,
        scenarioSlug,
        scenarioTitle,
        scenarioMode,
        seats: [hostSeat],
        chat: [],
        gameState: null,
        stateVersion: 0,
        createdAt: now,
        lastActivityAt: now,
      };

      rooms.set(code, room);

      const response: RoomAuthResponse = {
        room: toPublicRoom(room),
        playerId: hostSeat.playerId,
        seatToken,
        gameSnapshot: null,
      };
      res.status(201).json(response);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Failed to create room';
      res.status(500).json({ error: msg });
    }
  });

  // 2. Join an existing Co-Op Room by 6-character code
  app.post('/api/rooms/:code/join', async (req: Request, res: Response) => {
    try {
      const code = sanitizeRoomCode(req.params.code);
      if (!code) {
        res.status(400).json({ error: 'Invalid room code format (expected 6 letters/digits).' });
        return;
      }
      const room = rooms.get(code);
      if (!room) {
        res.status(404).json({ error: `Room ${code} not found or has expired.` });
        return;
      }

      // Allow seamless reconnect if caller already holds a valid Bearer seatToken for this room
      const existingToken = extractBearerToken(req);
      const existingSeat = findAuthenticatedSeat(room, existingToken);
      if (existingSeat) {
        room.lastActivityAt = Date.now();
        const response: RoomAuthResponse = {
          room: toPublicRoom(room),
          playerId: existingSeat.playerId,
          seatToken: existingSeat.seatToken,
          gameSnapshot: room.gameState
            ? {
                state: stripCatalog(room.gameState),
                catalog: room.gameState.catalog,
                version: room.stateVersion,
              }
            : null,
        };
        res.json(response);
        return;
      }

      if (room.status !== 'lobby') {
        res.status(409).json({ error: 'This match has already started.' });
        return;
      }
      if (room.seats.length >= room.maxPlayers) {
        res.status(409).json({ error: `Room ${code} is already full (${room.maxPlayers}/${room.maxPlayers}).` });
        return;
      }

      const body = (req.body ?? {}) as JoinRoomRequest;
      const deck = validateAndSanitizeDeck(body.deck);
      if (!deck) {
        res.status(400).json({ error: 'A valid Fellowship deck is required to join.' });
        return;
      }

      const usedIds = new Set(room.seats.map((s) => s.playerId));
      const nextPlayerId =
        (['p1', 'p2', 'p3', 'p4'] as const).find((pid) => !usedIds.has(pid)) ??
        `p${room.seats.length + 1}`;
      const seatNumber = nextPlayerId.replace('p', '');
      const playerName = sanitizePlayerName(body.playerName, `Player ${seatNumber}`);
      const customCardDefs = sanitizeCustomDefsForDeck(deck, body.customCardDefs);
      const seatToken = generateSeatToken();

      const newSeat: InternalSeat = {
        playerId: nextPlayerId,
        name: playerName,
        isHost: false,
        seatToken,
        ready: false,
        deck,
        deckSummary: computeDeckSummary(deck, localBaselineCatalog, customCardDefs),
        customCardDefs,
        sockets: new Set(),
      };

      room.seats.push(newSeat);
      room.lastActivityAt = Date.now();

      broadcastRoom(room, { type: 'room:updated', room: toPublicRoom(room) });

      const response: RoomAuthResponse = {
        room: toPublicRoom(room),
        playerId: newSeat.playerId,
        seatToken,
        gameSnapshot: null,
      };
      res.status(200).json(response);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Failed to join room';
      res.status(500).json({ error: msg });
    }
  });

  // 3. Get current room snapshot (authenticated seat only)
  app.get('/api/rooms/:code', (req: Request, res: Response) => {
    const code = sanitizeRoomCode(req.params.code);
    if (!code) {
      res.status(400).json({ error: 'Invalid room code' });
      return;
    }
    const room = rooms.get(code);
    if (!room) {
      res.status(404).json({ error: 'Room not found' });
      return;
    }
    const seat = findAuthenticatedSeat(room, extractBearerToken(req));
    if (!seat) {
      res.status(401).json({ error: 'Unauthorized room access' });
      return;
    }
    res.json({
      room: toPublicRoom(room),
      playerId: seat.playerId,
      gameSnapshot: room.gameState
        ? {
            state: stripCatalog(room.gameState),
            catalog: room.gameState.catalog,
            version: room.stateVersion,
          }
        : null,
    });
  });

  // 4. Update seat (deck, name, ready) or Host room settings (scenario, mode, maxPlayers)
  app.post('/api/rooms/:code/update', (req: Request, res: Response) => {
    const code = sanitizeRoomCode(req.params.code);
    if (!code) {
      res.status(400).json({ error: 'Invalid room code' });
      return;
    }
    const room = rooms.get(code);
    if (!room) {
      res.status(404).json({ error: 'Room not found' });
      return;
    }
    const seat = findAuthenticatedSeat(room, extractBearerToken(req));
    if (!seat) {
      res.status(401).json({ error: 'Unauthorized' });
      return;
    }

    const body = (req.body ?? {}) as UpdateRoomRequest;

    if (typeof body.playerName === 'string') {
      seat.name = sanitizePlayerName(body.playerName, seat.name);
    }
    if (typeof body.ready === 'boolean' && room.status === 'lobby') {
      seat.ready = seat.isHost ? true : body.ready;
    }
    if (body.deck && room.status === 'lobby') {
      const sanitized = validateAndSanitizeDeck(body.deck);
      if (sanitized) {
        seat.deck = sanitized;
        seat.customCardDefs = sanitizeCustomDefsForDeck(sanitized, body.customCardDefs);
        seat.deckSummary = computeDeckSummary(sanitized, localBaselineCatalog, seat.customCardDefs);
      }
    }

    // Host-only room settings
    if (seat.isHost && room.status === 'lobby') {
      if (typeof body.scenarioSlug === 'string' && body.scenarioSlug.trim()) {
        room.scenarioSlug = body.scenarioSlug.trim().slice(0, 140);
      }
      if (typeof body.scenarioTitle === 'string' && body.scenarioTitle.trim()) {
        room.scenarioTitle = body.scenarioTitle.trim().slice(0, 140);
      }
      if (body.scenarioMode) {
        room.scenarioMode = sanitizeScenarioMode(body.scenarioMode);
      }
      if (typeof body.maxPlayers === 'number') {
        room.maxPlayers = Math.min(4, Math.max(room.seats.length, Math.max(2, Math.floor(body.maxPlayers))));
      }
    }

    room.lastActivityAt = Date.now();
    const pub = toPublicRoom(room);
    broadcastRoom(room, { type: 'room:updated', room: pub });
    res.json({ room: pub });
  });

  // 5. Start or Restart Match (Host only)
  app.post('/api/rooms/:code/start', async (req: Request, res: Response) => {
    try {
      const code = sanitizeRoomCode(req.params.code);
      if (!code) {
        res.status(400).json({ error: 'Invalid room code' });
        return;
      }
      const room = rooms.get(code);
      if (!room) {
        res.status(404).json({ error: 'Room not found' });
        return;
      }
      const seat = findAuthenticatedSeat(room, extractBearerToken(req));
      if (!seat || !seat.isHost) {
        res.status(403).json({ error: 'Only the room host can launch the quest.' });
        return;
      }
      if (room.seats.length < 2) {
        res.status(400).json({
          error: 'Waiting for at least 1 other player to join using the room code.',
        });
        return;
      }
      const unready = room.seats.filter((s) => !s.isHost && !s.ready);
      if (unready.length > 0 && room.status === 'lobby') {
        res.status(400).json({
          error: `Waiting for ${unready.map((u) => u.name).join(', ')} to click Ready.`,
        });
        return;
      }

      const [fullPlayerCatalog, scenario] = await Promise.all([
        buildServerPlayerCatalog(),
        deps
          .fetchScenarioDetail(room.scenarioSlug, room.scenarioMode)
          .catch(() => null),
      ]);

      const compactCatalog = buildCompactMatchCatalog(fullPlayerCatalog, room, scenario);
      const initial = createInitialGameState({
        catalog: compactCatalog,
        playerDecks: room.seats.map((s) => ({
          id: s.playerId,
          name: s.name,
          deck: s.deck,
        })),
        scenario,
      });

      room.status = 'playing';
      room.gameState = initial;
      room.stateVersion += 1;
      room.lastActivityAt = Date.now();

      const pub = toPublicRoom(room);
      const stripped = stripCatalog(initial);

      broadcastRoom(room, {
        type: 'game:started',
        room: pub,
        state: stripped,
        catalog: initial.catalog,
        version: room.stateVersion,
      });

      res.json({
        room: pub,
        state: stripped,
        catalog: initial.catalog,
        version: room.stateVersion,
      });
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Failed to start co-op quest';
      res.status(500).json({ error: msg });
    }
  });

  // 6. Return room to Lobby (Host only, e.g. after game over)
  app.post('/api/rooms/:code/return-lobby', (req: Request, res: Response) => {
    const code = sanitizeRoomCode(req.params.code);
    if (!code) {
      res.status(400).json({ error: 'Invalid room code' });
      return;
    }
    const room = rooms.get(code);
    if (!room) {
      res.status(404).json({ error: 'Room not found' });
      return;
    }
    const seat = findAuthenticatedSeat(room, extractBearerToken(req));
    if (!seat || !seat.isHost) {
      res.status(403).json({ error: 'Only the host can return the room to lobby.' });
      return;
    }
    room.status = 'lobby';
    room.gameState = null;
    room.seats.forEach((s) => {
      s.ready = s.isHost;
    });
    room.lastActivityAt = Date.now();
    const pub = toPublicRoom(room);
    broadcastRoom(room, { type: 'room:updated', room: pub });
    res.json({ room: pub });
  });

  // 7. REST fallback for dispatching an authoritative GameAction
  app.post('/api/rooms/:code/action', (req: Request, res: Response) => {
    const code = sanitizeRoomCode(req.params.code);
    if (!code) {
      res.status(400).json({ error: 'Invalid room code' });
      return;
    }
    const room = rooms.get(code);
    if (!room) {
      res.status(404).json({ error: 'Room not found' });
      return;
    }
    const seat = findAuthenticatedSeat(room, extractBearerToken(req));
    if (!seat) {
      res.status(401).json({ error: 'Unauthorized' });
      return;
    }

    const action = req.body?.action as GameAction;
    const outcome = executeAuthorizedAction(room, seat, action);
    if (!outcome.ok) {
      res.status(403).json({ error: outcome.error });
      return;
    }
    res.json({ state: stripCatalog(outcome.state), version: outcome.version });
  });

  // 8. Leave Room
  app.post('/api/rooms/:code/leave', (req: Request, res: Response) => {
    const code = sanitizeRoomCode(req.params.code);
    if (!code) {
      res.status(400).json({ error: 'Invalid room code' });
      return;
    }
    const room = rooms.get(code);
    if (!room) {
      res.json({ ok: true });
      return;
    }
    const seat = findAuthenticatedSeat(room, extractBearerToken(req));
    if (!seat) {
      res.status(401).json({ error: 'Unauthorized' });
      return;
    }

    for (const sock of seat.sockets) {
      try {
        sock.close(1000, 'Left room');
      } catch {
        // Ignore
      }
    }
    seat.sockets.clear();

    if (room.status === 'lobby') {
      room.seats = room.seats.filter((s) => s.playerId !== seat.playerId);
      if (room.seats.length === 0) {
        rooms.delete(code);
        res.json({ ok: true });
        return;
      }
      // Promote next player to Host if Host left
      if (seat.isHost && room.seats.length > 0) {
        room.seats[0].isHost = true;
        room.seats[0].ready = true;
      }
    }

    room.lastActivityAt = Date.now();
    broadcastRoom(room, { type: 'room:updated', room: toPublicRoom(room) });
    res.json({ ok: true });
  });

  // ============================================================
  // WEBSOCKET SERVER (/ws/rooms) — REAL-TIME AUTHORITATIVE SYNC
  // ============================================================
  const wss = new WebSocketServer({ noServer: true, maxPayload: 256 * 1024 });

  httpServer.on('upgrade', (req: IncomingMessage, socket, head) => {
    try {
      const host = req.headers.host || 'localhost';
      const parsed = new URL(req.url || '/', `http://${host}`);
      if (parsed.pathname !== '/ws/rooms') {
        // Leave other upgrade paths untouched
        return;
      }
      wss.handleUpgrade(req, socket, head, (ws) => {
        wss.emit('connection', ws, req);
      });
    } catch {
      socket.destroy();
    }
  });

  wss.on('connection', (ws: WebSocket) => {
    let boundRoom: InternalRoom | null = null;
    let boundSeat: InternalSeat | null = null;

    // Require authentication within 10s of opening socket
    const authTimeout = setTimeout(() => {
      if (!boundSeat && ws.readyState === WebSocket.OPEN) {
        sendWs(ws, { type: 'error', message: 'Authentication timeout' });
        ws.close(4001, 'Auth timeout');
      }
    }, 10000);

    ws.on('message', (raw) => {
      let msg: ClientWsMessage;
      try {
        msg = JSON.parse(raw.toString('utf8')) as ClientWsMessage;
      } catch {
        sendWs(ws, { type: 'error', message: 'Malformed message' });
        return;
      }

      if (!msg || typeof msg !== 'object' || typeof msg.type !== 'string') return;

      if (msg.type === 'ping') {
        sendWs(ws, { type: 'pong' });
        return;
      }

      if (msg.type === 'auth') {
        const code = sanitizeRoomCode(msg.code);
        const token = typeof msg.token === 'string' ? msg.token.trim() : '';
        const room = code ? rooms.get(code) : undefined;
        const seat = room ? findAuthenticatedSeat(room, token) : null;

        if (!room || !seat) {
          sendWs(ws, { type: 'error', message: 'Invalid room code or session token' });
          ws.close(4003, 'Unauthorized');
          return;
        }

        clearTimeout(authTimeout);
        boundRoom = room;
        boundSeat = seat;
        seat.sockets.add(ws);
        room.lastActivityAt = Date.now();

        // Send authoritative full snapshot to joining/reconnecting socket
        sendWs(ws, {
          type: 'room:snapshot',
          room: toPublicRoom(room),
          playerId: seat.playerId,
          gameSnapshot: room.gameState
            ? {
                state: stripCatalog(room.gameState),
                catalog: room.gameState.catalog,
                version: room.stateVersion,
              }
            : null,
        });

        // Notify everyone of updated presence
        broadcastRoom(room, { type: 'room:updated', room: toPublicRoom(room) });
        return;
      }

      if (!boundRoom || !boundSeat) {
        sendWs(ws, { type: 'error', message: 'Authenticate before sending messages' });
        return;
      }

      if (msg.type === 'chat:send') {
        const text =
          typeof msg.text === 'string'
            ? msg.text.replace(/[\r\n]+/g, ' ').trim().slice(0, MAX_CHAT_LENGTH)
            : '';
        if (!text) return;
        const chatMsg: RoomChatMessage = {
          id: crypto.randomBytes(6).toString('hex'),
          playerId: boundSeat.playerId,
          senderName: boundSeat.name,
          text,
          ts: Date.now(),
        };
        boundRoom.chat.push(chatMsg);
        if (boundRoom.chat.length > MAX_CHAT_HISTORY) {
          boundRoom.chat = boundRoom.chat.slice(-MAX_CHAT_HISTORY);
        }
        boundRoom.lastActivityAt = Date.now();
        broadcastRoom(boundRoom, { type: 'chat:message', message: chatMsg });
        return;
      }

      if (msg.type === 'game:action') {
        try {
          const outcome = executeAuthorizedAction(boundRoom, boundSeat, msg.action);
          if (!outcome.ok) {
            sendWs(ws, { type: 'error', message: outcome.error });
          }
        } catch {
          sendWs(ws, { type: 'error', message: 'Failed to process game action' });
        }
      }
    });

    ws.on('close', () => {
      clearTimeout(authTimeout);
      if (boundRoom && boundSeat) {
        boundSeat.sockets.delete(ws);
        boundRoom.lastActivityAt = Date.now();
        broadcastRoom(boundRoom, { type: 'room:updated', room: toPublicRoom(boundRoom) });
      }
    });
  });
}
