import { useCallback, useEffect, useRef, useState } from 'react';
import type { CardDefinition, DeckDefinition, GameAction, GameState } from '../engine/types';
import type {
  GameStateWithoutCatalog,
  RoomAuthResponse,
  RoomChatMessage,
  RoomPublicState,
  ScenarioDifficultyMode,
  ServerWsMessage,
  UpdateRoomRequest,
} from '../shared/multiplayerTypes';

export interface MultiplayerRoomHook {
  room: RoomPublicState | null;
  localPlayerId: string | null;
  onlineGameState: GameState | null;
  wsConnected: boolean;
  busy: boolean;
  error: string | null;
  clearError: () => void;
  inviteCodeFromUrl: string | null;
  createRoom: (params: {
    playerName: string;
    maxPlayers: number;
    scenarioSlug: string;
    scenarioTitle: string;
    scenarioMode: ScenarioDifficultyMode;
    deck: DeckDefinition;
    catalog: Record<string, CardDefinition>;
  }) => Promise<boolean>;
  joinRoom: (params: {
    code: string;
    playerName: string;
    deck: DeckDefinition;
    catalog: Record<string, CardDefinition>;
  }) => Promise<boolean>;
  updateRoom: (
    patch: UpdateRoomRequest,
    catalog?: Record<string, CardDefinition>
  ) => Promise<void>;
  startMatch: () => Promise<boolean>;
  returnToLobby: () => Promise<void>;
  sendAction: (action: GameAction) => void;
  sendChat: (text: string) => void;
  leaveRoom: () => Promise<void>;
}

function extractDeckCustomDefs(
  deck: DeckDefinition,
  catalog: Record<string, CardDefinition>
): Record<string, CardDefinition> {
  const result: Record<string, CardDefinition> = {};
  const codes = new Set<string>([...deck.heroCodes, ...Object.keys(deck.cardCounts)]);
  for (const code of codes) {
    if (catalog[code]) {
      result[code] = catalog[code];
    }
  }
  return result;
}

function readInviteCodeFromUrl(): string | null {
  try {
    const params = new URLSearchParams(window.location.search);
    const raw = (params.get('room') || '').trim().toUpperCase().replace(/[^A-Z0-9]/g, '');
    return /^[A-Z0-9]{6}$/.test(raw) ? raw : null;
  } catch {
    return null;
  }
}

export function useMultiplayerRoom(onMatchStarted?: () => void): MultiplayerRoomHook {
  const [room, setRoom] = useState<RoomPublicState | null>(null);
  const [localPlayerId, setLocalPlayerId] = useState<string | null>(null);
  const [onlineGameState, setOnlineGameState] = useState<GameState | null>(null);
  const [wsConnected, setWsConnected] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [inviteCodeFromUrl] = useState<string | null>(() => readInviteCodeFromUrl());

  // Session token stays strictly in JS memory (never written to localStorage/sessionStorage)
  const seatTokenRef = useRef<string | null>(null);
  const roomCodeRef = useRef<string | null>(null);
  const gameCatalogRef = useRef<Record<string, CardDefinition>>({});
  const stateVersionRef = useRef<number>(0);
  const wsRef = useRef<WebSocket | null>(null);
  const reconnectTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const pingTimerRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const reconnectAttemptRef = useRef(0);
  const intentionalCloseRef = useRef(false);
  const onMatchStartedRef = useRef(onMatchStarted);
  onMatchStartedRef.current = onMatchStarted;

  const hydrateGameState = useCallback(
    (partial: GameStateWithoutCatalog, catalogOverride?: Record<string, CardDefinition>) => {
      if (catalogOverride) {
        gameCatalogRef.current = catalogOverride;
      }
      setOnlineGameState({
        ...partial,
        catalog: gameCatalogRef.current,
      });
    },
    []
  );

  const cleanupSocket = useCallback(() => {
    if (reconnectTimerRef.current) {
      clearTimeout(reconnectTimerRef.current);
      reconnectTimerRef.current = null;
    }
    if (pingTimerRef.current) {
      clearInterval(pingTimerRef.current);
      pingTimerRef.current = null;
    }
    if (wsRef.current) {
      try {
        wsRef.current.close(1000, 'Cleanup');
      } catch {
        // Ignore
      }
      wsRef.current = null;
    }
    setWsConnected(false);
  }, []);

  const connectSocket = useCallback(
    (code: string, token: string) => {
      cleanupSocket();
      intentionalCloseRef.current = false;

      const proto = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
      const wsUrl = `${proto}//${window.location.host}/ws/rooms`;
      const ws = new WebSocket(wsUrl);
      wsRef.current = ws;

      ws.onopen = () => {
        reconnectAttemptRef.current = 0;
        ws.send(JSON.stringify({ type: 'auth', code, token }));
        pingTimerRef.current = setInterval(() => {
          if (ws.readyState === WebSocket.OPEN) {
            ws.send(JSON.stringify({ type: 'ping' }));
          }
        }, 25000);
      };

      ws.onmessage = (evt) => {
        let msg: ServerWsMessage;
        try {
          msg = JSON.parse(String(evt.data)) as ServerWsMessage;
        } catch {
          return;
        }

        if (msg.type === 'pong') return;

        if (msg.type === 'room:snapshot') {
          setWsConnected(true);
          setRoom(msg.room);
          setLocalPlayerId(msg.playerId);
          if (msg.gameSnapshot) {
            stateVersionRef.current = msg.gameSnapshot.version;
            hydrateGameState(msg.gameSnapshot.state, msg.gameSnapshot.catalog);
          } else {
            setOnlineGameState(null);
          }
          return;
        }

        if (msg.type === 'room:updated') {
          setRoom(msg.room);
          if (msg.room.status === 'lobby') {
            setOnlineGameState(null);
          }
          return;
        }

        if (msg.type === 'game:started') {
          setRoom(msg.room);
          stateVersionRef.current = msg.version;
          hydrateGameState(msg.state, msg.catalog);
          onMatchStartedRef.current?.();
          return;
        }

        if (msg.type === 'game:updated') {
          if (msg.version >= stateVersionRef.current) {
            stateVersionRef.current = msg.version;
            hydrateGameState(msg.state);
          }
          return;
        }

        if (msg.type === 'chat:message') {
          setRoom((prev) => {
            if (!prev) return prev;
            // Idempotent duplicate guard
            if (prev.chat.some((m) => m.id === msg.message.id)) return prev;
            const nextChat: RoomChatMessage[] = [...prev.chat, msg.message].slice(-60);
            return { ...prev, chat: nextChat };
          });
          return;
        }

        if (msg.type === 'error') {
          setError(msg.message);
        }
      };

      ws.onclose = (ev) => {
        setWsConnected(false);
        if (pingTimerRef.current) {
          clearInterval(pingTimerRef.current);
          pingTimerRef.current = null;
        }
        // Don't reconnect if intentionally left or unauthorized/expired
        if (intentionalCloseRef.current || ev.code === 4003) return;
        if (!roomCodeRef.current || !seatTokenRef.current) return;

        const attempt = reconnectAttemptRef.current;
        const delayMs = Math.min(8000, 1000 * Math.pow(2, attempt));
        reconnectAttemptRef.current = attempt + 1;

        reconnectTimerRef.current = setTimeout(() => {
          if (roomCodeRef.current && seatTokenRef.current && !intentionalCloseRef.current) {
            connectSocket(roomCodeRef.current, seatTokenRef.current);
          }
        }, delayMs);
      };
    },
    [cleanupSocket, hydrateGameState]
  );

  // Clean up on unmount
  useEffect(() => {
    return () => {
      intentionalCloseRef.current = true;
      cleanupSocket();
    };
  }, [cleanupSocket]);

  const createRoom = useCallback(
    async ({
      playerName,
      maxPlayers,
      scenarioSlug,
      scenarioTitle,
      scenarioMode,
      deck,
      catalog,
    }: {
      playerName: string;
      maxPlayers: number;
      scenarioSlug: string;
      scenarioTitle: string;
      scenarioMode: ScenarioDifficultyMode;
      deck: DeckDefinition;
      catalog: Record<string, CardDefinition>;
    }): Promise<boolean> => {
      setBusy(true);
      setError(null);
      try {
        const res = await fetch('/api/rooms', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            playerName,
            maxPlayers,
            scenarioSlug,
            scenarioTitle,
            scenarioMode,
            deck,
            customCardDefs: extractDeckCustomDefs(deck, catalog),
          }),
        });
        const data = (await res.json()) as RoomAuthResponse & { error?: string };
        if (!res.ok) {
          setError(data.error || 'Failed to create multiplayer room');
          return false;
        }
        seatTokenRef.current = data.seatToken;
        roomCodeRef.current = data.room.code;
        stateVersionRef.current = data.room.stateVersion;
        setRoom(data.room);
        setLocalPlayerId(data.playerId);
        setOnlineGameState(null);
        connectSocket(data.room.code, data.seatToken);
        return true;
      } catch (err) {
        setError(err instanceof Error ? err.message : 'Network error creating room');
        return false;
      } finally {
        setBusy(false);
      }
    },
    [connectSocket]
  );

  const joinRoom = useCallback(
    async ({
      code,
      playerName,
      deck,
      catalog,
    }: {
      code: string;
      playerName: string;
      deck: DeckDefinition;
      catalog: Record<string, CardDefinition>;
    }): Promise<boolean> => {
      const cleanCode = code.trim().toUpperCase().replace(/[^A-Z0-9]/g, '');
      if (!/^[A-Z0-9]{6}$/.test(cleanCode)) {
        setError('Enter a valid 6-character room code (e.g. K7M4XP).');
        return false;
      }
      setBusy(true);
      setError(null);
      try {
        const res = await fetch(`/api/rooms/${encodeURIComponent(cleanCode)}/join`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            playerName,
            deck,
            customCardDefs: extractDeckCustomDefs(deck, catalog),
          }),
        });
        const data = (await res.json()) as RoomAuthResponse & { error?: string };
        if (!res.ok) {
          setError(data.error || 'Could not join room');
          return false;
        }
        seatTokenRef.current = data.seatToken;
        roomCodeRef.current = data.room.code;
        stateVersionRef.current = data.room.stateVersion;
        setRoom(data.room);
        setLocalPlayerId(data.playerId);
        if (data.gameSnapshot) {
          hydrateGameState(data.gameSnapshot.state, data.gameSnapshot.catalog);
        } else {
          setOnlineGameState(null);
        }
        connectSocket(data.room.code, data.seatToken);
        return true;
      } catch (err) {
        setError(err instanceof Error ? err.message : 'Network error joining room');
        return false;
      } finally {
        setBusy(false);
      }
    },
    [connectSocket, hydrateGameState]
  );

  const updateRoom = useCallback(
    async (patch: UpdateRoomRequest, catalog?: Record<string, CardDefinition>) => {
      const code = roomCodeRef.current;
      const token = seatTokenRef.current;
      if (!code || !token) return;
      try {
        const body: UpdateRoomRequest = { ...patch };
        if (patch.deck && catalog) {
          body.customCardDefs = extractDeckCustomDefs(patch.deck, catalog);
        }
        const res = await fetch(`/api/rooms/${encodeURIComponent(code)}/update`, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${token}`,
          },
          body: JSON.stringify(body),
        });
        const data = (await res.json()) as { room?: RoomPublicState; error?: string };
        if (!res.ok) {
          setError(data.error || 'Failed to update room settings');
          return;
        }
        if (data.room) setRoom(data.room);
      } catch {
        // Ignore transient network errors
      }
    },
    []
  );

  const startMatch = useCallback(async (): Promise<boolean> => {
    const code = roomCodeRef.current;
    const token = seatTokenRef.current;
    if (!code || !token) return false;
    setBusy(true);
    setError(null);
    try {
      const res = await fetch(`/api/rooms/${encodeURIComponent(code)}/start`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
      });
      const data = (await res.json()) as {
        room?: RoomPublicState;
        state?: GameStateWithoutCatalog;
        catalog?: Record<string, CardDefinition>;
        version?: number;
        error?: string;
      };
      if (!res.ok) {
        setError(data.error || 'Could not start online quest');
        return false;
      }
      if (data.room) setRoom(data.room);
      if (data.state && data.catalog) {
        stateVersionRef.current = data.version ?? stateVersionRef.current + 1;
        hydrateGameState(data.state, data.catalog);
        onMatchStartedRef.current?.();
      }
      return true;
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Network error starting match');
      return false;
    } finally {
      setBusy(false);
    }
  }, [hydrateGameState]);

  const returnToLobby = useCallback(async () => {
    const code = roomCodeRef.current;
    const token = seatTokenRef.current;
    if (!code || !token) return;
    try {
      const res = await fetch(`/api/rooms/${encodeURIComponent(code)}/return-lobby`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${token}` },
      });
      const data = (await res.json()) as { room?: RoomPublicState };
      if (res.ok && data.room) {
        setRoom(data.room);
        setOnlineGameState(null);
      }
    } catch {
      // Ignore
    }
  }, []);

  const sendAction = useCallback(
    (action: GameAction) => {
      const ws = wsRef.current;
      if (ws && ws.readyState === WebSocket.OPEN) {
        ws.send(JSON.stringify({ type: 'game:action', action }));
        return;
      }
      // REST fallback while WebSocket is reconnecting
      const code = roomCodeRef.current;
      const token = seatTokenRef.current;
      if (!code || !token) return;
      void fetch(`/api/rooms/${encodeURIComponent(code)}/action`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({ action }),
      })
        .then(async (res) => {
          const data = (await res.json()) as {
            state?: GameStateWithoutCatalog;
            version?: number;
            error?: string;
          };
          if (!res.ok && data.error) {
            setError(data.error);
          } else if (data.state && typeof data.version === 'number') {
            if (data.version >= stateVersionRef.current) {
              stateVersionRef.current = data.version;
              hydrateGameState(data.state);
            }
          }
        })
        .catch(() => {
          setError('Connection interrupted — reconnecting to room...');
        });
    },
    [hydrateGameState]
  );

  const sendChat = useCallback((text: string) => {
    const cleaned = text.trim();
    if (!cleaned) return;
    const ws = wsRef.current;
    if (ws && ws.readyState === WebSocket.OPEN) {
      ws.send(JSON.stringify({ type: 'chat:send', text: cleaned }));
    }
  }, []);

  const leaveRoom = useCallback(async () => {
    intentionalCloseRef.current = true;
    const code = roomCodeRef.current;
    const token = seatTokenRef.current;
    cleanupSocket();
    roomCodeRef.current = null;
    seatTokenRef.current = null;
    gameCatalogRef.current = {};
    stateVersionRef.current = 0;
    setRoom(null);
    setLocalPlayerId(null);
    setOnlineGameState(null);
    setError(null);
    if (code && token) {
      try {
        await fetch(`/api/rooms/${encodeURIComponent(code)}/leave`, {
          method: 'POST',
          headers: { Authorization: `Bearer ${token}` },
        });
      } catch {
        // Ignore
      }
    }
  }, [cleanupSocket]);

  return {
    room,
    localPlayerId,
    onlineGameState,
    wsConnected,
    busy,
    error,
    clearError: () => setError(null),
    inviteCodeFromUrl,
    createRoom,
    joinRoom,
    updateRoom,
    startMatch,
    returnToLobby,
    sendAction,
    sendChat,
    leaveRoom,
  };
}
