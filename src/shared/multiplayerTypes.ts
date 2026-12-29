import type { CardDefinition, DeckDefinition, GameAction, GameState } from '../engine/types';

export type RoomStatus = 'lobby' | 'playing';
export type ScenarioDifficultyMode = 'normal' | 'easy' | 'nightmare';

export interface DeckSummary {
  id: string;
  name: string;
  heroCodes: string[];
  cardCount: number;
  startingThreat: number;
}

export interface RoomSeatPublic {
  playerId: string; // 'p1' | 'p2' | 'p3' | 'p4'
  name: string;
  isHost: boolean;
  connected: boolean;
  ready: boolean;
  deckSummary: DeckSummary | null;
}

export interface RoomChatMessage {
  id: string;
  playerId: string;
  senderName: string;
  text: string;
  ts: number;
}

export interface RoomPublicState {
  code: string;
  status: RoomStatus;
  maxPlayers: number;
  scenarioSlug: string;
  scenarioTitle: string;
  scenarioMode: ScenarioDifficultyMode;
  seats: RoomSeatPublic[];
  chat: RoomChatMessage[];
  createdAt: number;
  stateVersion: number;
}

export type GameStateWithoutCatalog = Omit<GameState, 'catalog'>;

export interface CreateRoomRequest {
  playerName: string;
  maxPlayers?: number;
  scenarioSlug: string;
  scenarioTitle: string;
  scenarioMode: ScenarioDifficultyMode;
  deck: DeckDefinition;
  customCardDefs?: Record<string, CardDefinition>;
}

export interface JoinRoomRequest {
  playerName: string;
  deck: DeckDefinition;
  customCardDefs?: Record<string, CardDefinition>;
}

export interface RoomAuthResponse {
  room: RoomPublicState;
  playerId: string;
  seatToken: string;
  gameSnapshot?: {
    state: GameStateWithoutCatalog;
    catalog: Record<string, CardDefinition>;
    version: number;
  } | null;
}

export interface UpdateRoomRequest {
  playerName?: string;
  ready?: boolean;
  deck?: DeckDefinition;
  customCardDefs?: Record<string, CardDefinition>;
  scenarioSlug?: string;
  scenarioTitle?: string;
  scenarioMode?: ScenarioDifficultyMode;
  maxPlayers?: number;
}

// Client -> Server WebSocket messages
export type ClientWsMessage =
  | { type: 'auth'; code: string; token: string }
  | { type: 'ping' }
  | { type: 'chat:send'; text: string }
  | { type: 'game:action'; action: GameAction };

// Server -> Client WebSocket messages
export type ServerWsMessage =
  | {
      type: 'room:snapshot';
      room: RoomPublicState;
      playerId: string;
      gameSnapshot: {
        state: GameStateWithoutCatalog;
        catalog: Record<string, CardDefinition>;
        version: number;
      } | null;
    }
  | { type: 'room:updated'; room: RoomPublicState }
  | {
      type: 'game:started';
      room: RoomPublicState;
      state: GameStateWithoutCatalog;
      catalog: Record<string, CardDefinition>;
      version: number;
    }
  | {
      type: 'game:updated';
      state: GameStateWithoutCatalog;
      version: number;
    }
  | { type: 'chat:message'; message: RoomChatMessage }
  | { type: 'pong' }
  | { type: 'error'; message: string };
