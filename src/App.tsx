import { useCallback, useEffect, useRef, useState } from 'react';
import { BookOpen, FolderOpen, Globe, Layers, Shield, Swords } from 'lucide-react';
import {
  CardDefinition,
  CardInstance,
  DeckDefinition,
  EffectiveStats,
  GameAction,
  GameState,
  LoadedScenario,
  ScenarioSummary,
} from './engine/types';
import { getEncounterCatalog } from './engine/encounterData';
import { normalizeRawCardRecord } from './engine/catalogUtils';
import { STARTER_DECKS } from './engine/starterDecks';
import { applyAction, createInitialGameState } from './engine/gameEngine';
import { useMultiplayerRoom } from './hooks/useMultiplayerRoom';
import { LobbyView } from './components/LobbyView';
import { DeckbuilderView } from './components/DeckbuilderView';
import { PlayTableView } from './components/PlayTableView';
import { RulesFaqView } from './components/RulesFaqView';
import { ArchiveModal } from './components/ArchiveModal';
import { CardInspector } from './components/CardInspector';
import { TooltipsProvider } from './components/RuleTooltip';

type TopView = 'lobby' | 'deckbuilder' | 'play' | 'rules';

const CUSTOM_DECKS_STORAGE_KEY = 'lotr_lcg_custom_decks_v1';

const DEFAULT_FALLBACK_SCENARIOS: ScenarioSummary[] = [
  {
    slug: 'Passage-Through-Mirkwood',
    title: 'Passage Through Mirkwood',
    group: 'Core Set',
    difficulty: '1',
    isCampaign: false,
    isCoreScripted: true,
  },
];

function loadSavedDecks(): DeckDefinition[] {
  try {
    const raw = localStorage.getItem(CUSTOM_DECKS_STORAGE_KEY);
    if (!raw) return STARTER_DECKS;
    const custom = JSON.parse(raw) as DeckDefinition[];
    if (!Array.isArray(custom)) return STARTER_DECKS;
    const starterIds = new Set(STARTER_DECKS.map((d) => d.id));
    return [...STARTER_DECKS, ...custom.filter((d) => !starterIds.has(d.id))];
  } catch {
    return STARTER_DECKS;
  }
}

export default function App() {
  const [view, setView] = useState<TopView>('lobby');
  const [catalog, setCatalog] = useState<Record<string, CardDefinition>>(() =>
    getEncounterCatalog()
  );
  const [catalogReady, setCatalogReady] = useState(false);
  const [ringsDbCount, setRingsDbCount] = useState(0);
  const [ringsDbLoading, setRingsDbLoading] = useState(true);

  const [scenarios, setScenarios] = useState<ScenarioSummary[]>(DEFAULT_FALLBACK_SCENARIOS);
  const [scenariosLoading, setScenariosLoading] = useState(true);
  const [scenariosError, setScenariosError] = useState<string | null>(null);
  const [selectedScenarioSlug, setSelectedScenarioSlug] = useState<string>(
    'Passage-Through-Mirkwood'
  );
  const [scenarioMode, setScenarioMode] = useState<'normal' | 'easy' | 'nightmare'>('normal');
  const [loadedScenario, setLoadedScenario] = useState<LoadedScenario | null>(null);
  const [loadingScenarioDetail, setLoadingScenarioDetail] = useState(false);
  const [scenarioDetailError, setScenarioDetailError] = useState<string | null>(null);
  const [launchingMatch, setLaunchingMatch] = useState(false);
  const [syncNonce, setSyncNonce] = useState(0);

  const scenarioDetailCacheRef = useRef<Map<string, LoadedScenario>>(new Map());

  const [decks, setDecks] = useState<DeckDefinition[]>(() => loadSavedDecks());
  const [activeMatchSource, setActiveMatchSource] = useState<'local' | 'online'>('local');

  const mp = useMultiplayerRoom(() => {
    setActiveMatchSource('online');
    setView('play');
  });

  const [mode, setMode] = useState<'1p' | '2p' | 'online'>(() =>
    mp.inviteCodeFromUrl ? 'online' : '1p'
  );
  const [p1DeckId, setP1DeckId] = useState<string>('standard-mirkwood-fellowship');
  const [p2DeckId, setP2DeckId] = useState<string>('starter-tactics');

  const [scanMap, setScanMap] = useState<Record<string, string>>({});
  const [linkedFileCount, setLinkedFileCount] = useState(0);
  const [showScans, setShowScans] = useState<boolean>(() => {
    try {
      return localStorage.getItem('lotr_lcg_show_scans_v1') === 'true';
    } catch {
      return false;
    }
  });
  const [archiveOpen, setArchiveOpen] = useState(false);

  const handleToggleShowScans = (next: boolean) => {
    setShowScans(next);
    try {
      localStorage.setItem('lotr_lcg_show_scans_v1', String(next));
    } catch {
      // Ignore storage errors
    }
  };

  const effectiveScanMap = showScans ? scanMap : {};

  const [gameState, setGameState] = useState<GameState | null>(null);
  const [inspected, setInspected] = useState<{
    def: CardDefinition;
    inst?: CardInstance;
    stats?: EffectiveStats;
  } | null>(null);

  const activeGameState =
    activeMatchSource === 'online' && mp.onlineGameState ? mp.onlineGameState : gameState;
  const isPlayingOnline = Boolean(
    activeMatchSource === 'online' && mp.room && mp.onlineGameState && mp.localPlayerId
  );

  // 1. Load bundled local JSON catalog immediately, then merge ALL player cards from RingsDB API
  useEffect(() => {
    let cancelled = false;

    async function loadCatalogs() {
      const merged: Record<string, CardDefinition> = { ...getEncounterCatalog() };

      // Fast local baseline (includes owned flags, local IDs like C1, and FAQ notes)
      try {
        const res = await fetch('/assets/aistudio/lotr_player_cards_f58c37d8.json');
        if (res.ok) {
          const raw = await res.json();
          const rows = Array.isArray(raw) ? raw : Array.isArray(raw?.cards) ? raw.cards : [];
          rows.forEach((row: Record<string, unknown>, idx: number) => {
            const card = normalizeRawCardRecord(row, idx);
            if (card) merged[card.code] = card;
          });
        }
      } catch {
        // Proceed even if local asset fails
      }

      if (!cancelled) {
        setCatalog({ ...merged });
        setCatalogReady(true);
      }

      // Live full RingsDB player card catalog (with imageUrl metadata; images only fetch during gameplay!)
      setRingsDbLoading(true);
      try {
        const rdbRes = await fetch('/api/ringsdb/cards');
        if (!rdbRes.ok) throw new Error(`HTTP ${rdbRes.status}`);
        const payload = (await rdbRes.json()) as {
          count?: number;
          cards?: Record<string, unknown>[];
        };
        const rdbRows = Array.isArray(payload.cards) ? payload.cards : [];
        let importedCount = 0;

        rdbRows.forEach((row, idx) => {
          const card = normalizeRawCardRecord(row, idx);
          if (!card) return;
          // Keep player card types (exclude any encounter cards returned by RingsDB)
          if (
            card.sphere === 'Encounter' ||
            card.type === 'Enemy' ||
            card.type === 'Location' ||
            card.type === 'Treachery' ||
            card.type === 'Quest'
          ) {
            return;
          }
          importedCount += 1;
          const existing = merged[card.code];
          if (existing) {
            // Enrich existing local card with RingsDB imageUrl & fresher set/text if missing
            merged[card.code] = {
              ...existing,
              imageUrl: card.imageUrl ?? existing.imageUrl,
              text: existing.text || card.text,
              keywords: existing.keywords.length > 0 ? existing.keywords : card.keywords,
            };
          } else {
            merged[card.code] = {
              ...card,
              owned: false,
            };
          }
        });

        if (!cancelled) {
          setCatalog({ ...merged });
          setRingsDbCount(importedCount);
        }
      } catch {
        // Offline or RingsDB unavailable: keep local catalog
      } finally {
        if (!cancelled) setRingsDbLoading(false);
      }
    }

    loadCatalogs();
    return () => {
      cancelled = true;
    };
  }, [syncNonce]);

  // 2. Load ALL scenarios from Hall of Beorn directory
  useEffect(() => {
    let cancelled = false;
    async function loadScenarios() {
      setScenariosLoading(true);
      setScenariosError(null);
      try {
        const res = await fetch('/api/hallofbeorn/scenarios');
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        const data = (await res.json()) as { scenarios?: ScenarioSummary[] };
        if (!cancelled && Array.isArray(data.scenarios) && data.scenarios.length > 0) {
          setScenarios(data.scenarios);
        }
      } catch (err) {
        if (!cancelled) {
          setScenariosError(err instanceof Error ? err.message : 'Unable to reach Hall of Beorn');
        }
      } finally {
        if (!cancelled) setScenariosLoading(false);
      }
    }
    loadScenarios();
    return () => {
      cancelled = true;
    };
  }, [syncNonce]);

  // Helper to fetch & cache a specific scenario's Quest Stages + Encounter Deck
  const fetchScenarioDetail = useCallback(
    async (slug: string, m: 'normal' | 'easy' | 'nightmare'): Promise<LoadedScenario | null> => {
      const cacheKey = `${slug}::${m}`;
      const cached = scenarioDetailCacheRef.current.get(cacheKey);
      if (cached) return cached;

      const res = await fetch(
        `/api/hallofbeorn/scenario/${encodeURIComponent(slug)}?mode=${encodeURIComponent(m)}`
      );
      if (!res.ok) {
        throw new Error(`HTTP ${res.status}`);
      }
      const data = (await res.json()) as LoadedScenario;
      scenarioDetailCacheRef.current.set(cacheKey, data);
      return data;
    },
    []
  );

  // 3. Auto-load selected scenario preview in Lobby whenever slug or difficulty mode changes
  useEffect(() => {
    let cancelled = false;
    async function syncSelectedScenario() {
      const cacheKey = `${selectedScenarioSlug}::${scenarioMode}`;
      const cached = scenarioDetailCacheRef.current.get(cacheKey);
      if (cached) {
        setLoadedScenario(cached);
        setScenarioDetailError(null);
        setLoadingScenarioDetail(false);
        return;
      }

      setLoadingScenarioDetail(true);
      setScenarioDetailError(null);
      try {
        const detail = await fetchScenarioDetail(selectedScenarioSlug, scenarioMode);
        if (!cancelled) {
          setLoadedScenario(detail);
        }
      } catch (err) {
        if (!cancelled) {
          setLoadedScenario(null);
          setScenarioDetailError(
            err instanceof Error ? err.message : 'Failed to load scenario data'
          );
        }
      } finally {
        if (!cancelled) setLoadingScenarioDetail(false);
      }
    }
    syncSelectedScenario();
    return () => {
      cancelled = true;
    };
  }, [selectedScenarioSlug, scenarioMode, fetchScenarioDetail, syncNonce]);

  // Persist user-created decks to localStorage
  const persistDecks = (nextDecks: DeckDefinition[]) => {
    setDecks(nextDecks);
    try {
      const starterIds = new Set(STARTER_DECKS.map((d) => d.id));
      const customOnly = nextDecks.filter((d) => !starterIds.has(d.id));
      localStorage.setItem(CUSTOM_DECKS_STORAGE_KEY, JSON.stringify(customOnly));
    } catch {
      // Ignore quota issues
    }
  };

  const handleSaveDeck = (deck: DeckDefinition) => {
    const exists = decks.some((d) => d.id === deck.id);
    const next = exists ? decks.map((d) => (d.id === deck.id ? deck : d)) : [...decks, deck];
    persistDecks(next);
  };

  const handleDeleteDeck = (id: string) => {
    persistDecks(decks.filter((d) => d.id !== id));
  };

  const handleImportCards = (imported: CardDefinition[]) => {
    setCatalog((prev) => {
      const next = { ...prev };
      for (const c of imported) {
        next[c.code] = c;
      }
      return next;
    });
  };

  const launchMatch = async (overrideP1DeckId?: string) => {
    const d1 = decks.find((d) => d.id === (overrideP1DeckId ?? p1DeckId)) ?? decks[0];
    const d2 = decks.find((d) => d.id === p2DeckId) ?? decks[1] ?? decks[0];
    if (!d1) return;

    setLaunchingMatch(true);
    let scenarioToUse: LoadedScenario | null =
      loadedScenario &&
      loadedScenario.slug === selectedScenarioSlug &&
      loadedScenario.mode === scenarioMode
        ? loadedScenario
        : null;

    if (!scenarioToUse) {
      try {
        scenarioToUse = await fetchScenarioDetail(selectedScenarioSlug, scenarioMode);
        if (scenarioToUse) setLoadedScenario(scenarioToUse);
      } catch {
        // Fallback to built-in Passage Through Mirkwood if remote fetch fails
        scenarioToUse = null;
      }
    }

    const playerDecks =
      mode === '2p'
        ? [
            { id: 'p1', name: 'Player 1', deck: d1 },
            { id: 'p2', name: 'Player 2', deck: d2 },
          ]
        : [{ id: 'p1', name: 'Player 1', deck: d1 }];

    const initial = createInitialGameState({
      catalog,
      playerDecks,
      scenario: scenarioToUse,
    });
    setActiveMatchSource('local');
    setGameState(initial);
    setLaunchingMatch(false);
    setView('play');
  };

  const handleGameDispatch = (action: GameAction) => {
    if (isPlayingOnline) {
      mp.sendAction(action);
      return;
    }
    setGameState((prev) => (prev ? applyAction(prev, action) : prev));
  };

  const selectedScenarioTitle =
    scenarios.find((s) => s.slug === selectedScenarioSlug)?.title ?? 'Passage Through Mirkwood';

  return (
    <TooltipsProvider>
      <div className="h-screen w-screen overflow-hidden bg-[#0B0E14] text-slate-100 flex flex-col">
        {/* Strict 3-Zone Top Bar: Brand Wordmark | Views | Archive & Scans CTA */}
        <header className="h-12 shrink-0 px-4 bg-[#0A0D13] border-b border-slate-800 flex items-center justify-between gap-4 z-30">
          {/* Left: Wordmark */}
          <div className="flex items-center gap-2.5">
            <div className="w-7 h-7 rounded-md bg-gradient-to-br from-amber-400 to-amber-700 flex items-center justify-center shadow">
              <Shield className="w-4 h-4 text-slate-950" />
            </div>
            <span className="font-display font-bold text-sm tracking-wide text-slate-100">
              LOTR LCG Tabletop
            </span>
          </div>

          {/* Center: Primary Navigation */}
          <nav className="flex items-center gap-1">
            <button
              onClick={() => setView('lobby')}
              className={`px-3 py-1.5 rounded-md text-xs font-semibold transition-colors cursor-pointer ${
                view === 'lobby'
                  ? 'bg-slate-800 text-amber-300'
                  : 'text-slate-400 hover:text-slate-100'
              }`}
            >
              Lobby
            </button>
            <button
              onClick={() => setView('deckbuilder')}
              className={`px-3 py-1.5 rounded-md text-xs font-semibold flex items-center gap-1.5 transition-colors cursor-pointer ${
                view === 'deckbuilder'
                  ? 'bg-slate-800 text-amber-300'
                  : 'text-slate-400 hover:text-slate-100'
              }`}
            >
              <Layers className="w-3.5 h-3.5" />
              Deckbuilder
            </button>
            <button
              onClick={() => {
                if (mp.onlineGameState) {
                  setActiveMatchSource('online');
                  setView('play');
                } else if (!gameState) {
                  void launchMatch();
                } else {
                  setActiveMatchSource('local');
                  setView('play');
                }
              }}
              className={`px-3 py-1.5 rounded-md text-xs font-semibold flex items-center gap-1.5 transition-colors cursor-pointer ${
                view === 'play'
                  ? 'bg-slate-800 text-emerald-300'
                  : 'text-slate-400 hover:text-slate-100'
              }`}
            >
              <Swords className="w-3.5 h-3.5" />
              Play Table
            </button>
            <button
              onClick={() => setView('rules')}
              className={`px-3 py-1.5 rounded-md text-xs font-semibold flex items-center gap-1.5 transition-colors cursor-pointer ${
                view === 'rules'
                  ? 'bg-slate-800 text-amber-300'
                  : 'text-slate-400 hover:text-slate-100'
              }`}
            >
              <BookOpen className="w-3.5 h-3.5" />
              Rules & FAQ
            </button>
          </nav>

          {/* Right: Live Room Pill (if in room) + Archive & Local Scans CTA */}
          <div className="flex items-center gap-2">
            {mp.room && (
              <button
                onClick={() => {
                  setMode('online');
                  setView('lobby');
                }}
                title="Open Co-Op Room Lobby"
                className="px-2.5 py-1.5 rounded-lg bg-sky-500/15 hover:bg-sky-500/25 border border-sky-500/40 text-xs font-semibold text-sky-200 flex items-center gap-1.5 transition-colors cursor-pointer"
              >
                <Globe className="w-3.5 h-3.5 text-sky-400" />
                <span className="font-mono-num font-bold tracking-wider">{mp.room.code}</span>
                <span className="text-[10px] text-sky-300/80">
                  ({mp.room.seats.length}/{mp.room.maxPlayers})
                </span>
              </button>
            )}
            <button
              onClick={() => setArchiveOpen(true)}
              className="px-3 py-1.5 rounded-lg bg-[#151C2A] hover:bg-slate-800 border border-slate-700 text-xs font-semibold text-slate-200 flex items-center gap-1.5 transition-colors cursor-pointer"
            >
              <FolderOpen className="w-3.5 h-3.5 text-amber-400" />
              Archive & Scans
              {linkedFileCount > 0 && (
                <span className="font-mono-num text-emerald-400">({linkedFileCount})</span>
              )}
            </button>
          </div>
        </header>

        {/* Main Content Area */}
        <main className="flex-1 min-h-0 overflow-hidden">
          {!catalogReady ? (
            <div className="h-full flex items-center justify-center text-sm text-slate-400">
              Loading Middle-earth Card Catalog...
            </div>
          ) : view === 'lobby' ? (
            <LobbyView
              catalog={catalog}
              decks={decks}
              mode={mode}
              onChangeMode={setMode}
              p1DeckId={p1DeckId}
              p2DeckId={p2DeckId}
              onSelectP1Deck={setP1DeckId}
              onSelectP2Deck={setP2DeckId}
              scanMap={effectiveScanMap}
              onLaunchGame={() => void launchMatch()}
              launchingMatch={launchingMatch}
              onOpenArchive={() => setArchiveOpen(true)}
              onOpenDeckbuilder={() => setView('deckbuilder')}
              hasActiveGame={Boolean(gameState && !gameState.gameOver)}
              onResumeGame={() => {
                setActiveMatchSource('local');
                setView('play');
              }}
              mp={mp}
              onResumeOnlineMatch={() => {
                setActiveMatchSource('online');
                setView('play');
              }}
              scenarios={scenarios}
              scenariosLoading={scenariosLoading}
              scenariosError={scenariosError}
              selectedScenarioSlug={selectedScenarioSlug}
              onSelectScenarioSlug={setSelectedScenarioSlug}
              scenarioMode={scenarioMode}
              onChangeScenarioMode={setScenarioMode}
              loadedScenario={loadedScenario}
              loadingScenarioDetail={loadingScenarioDetail}
              scenarioDetailError={scenarioDetailError}
              ringsDbCount={ringsDbCount}
              ringsDbLoading={ringsDbLoading}
              onRetryRemoteSync={() => setSyncNonce((n) => n + 1)}
            />
          ) : view === 'deckbuilder' ? (
            <DeckbuilderView
              catalog={catalog}
              decks={decks}
              onSaveDeck={handleSaveDeck}
              onDeleteDeck={handleDeleteDeck}
              scanMap={effectiveScanMap}
              selectedScenarioTitle={selectedScenarioTitle}
              onPlayDeck={(deckId) => {
                setP1DeckId(deckId);
                void launchMatch(deckId);
              }}
              onHoverCard={(def) => setInspected(def ? { def } : null)}
            />
          ) : view === 'rules' ? (
            <RulesFaqView
              catalog={catalog}
              hasActiveGame={Boolean(activeGameState && !activeGameState.gameOver)}
              onResumeGame={() => setView('play')}
              onHoverCard={(def) => setInspected(def ? { def } : null)}
            />
          ) : activeGameState ? (
            <PlayTableView
              state={activeGameState}
              scanMap={effectiveScanMap}
              onDispatch={handleGameDispatch}
              onHoverCard={(def, inst, stats) =>
                setInspected(def ? { def, inst, stats } : null)
              }
              onPlayAgain={() => {
                if (isPlayingOnline) {
                  void mp.startMatch();
                } else {
                  void launchMatch();
                }
              }}
              onReturnLobby={() => {
                if (isPlayingOnline) {
                  setMode('online');
                  if (mp.room?.seats.find((s) => s.playerId === mp.localPlayerId)?.isHost) {
                    void mp.returnToLobby();
                  }
                }
                setView('lobby');
              }}
              onOpenRules={() => setView('rules')}
              onlineRoom={isPlayingOnline ? mp.room : null}
              localPlayerId={isPlayingOnline ? mp.localPlayerId : null}
              onSendChat={isPlayingOnline ? mp.sendChat : undefined}
            />
          ) : null}
        </main>

        {/* Global Hover Card Zoom Inspector (Remote images ONLY during active gameplay!) */}
        <CardInspector
          def={inspected?.def ?? null}
          instance={inspected?.inst}
          stats={inspected?.stats}
          scanMap={effectiveScanMap}
          allowRemoteImages={view === 'play'}
        />

        {/* Card Archive & Importer Modal */}
        <ArchiveModal
          open={archiveOpen}
          onClose={() => setArchiveOpen(false)}
          catalog={catalog}
          onImportCards={handleImportCards}
          scanMap={scanMap}
          onUpdateScanMap={setScanMap}
          linkedFileCount={linkedFileCount}
          onUpdateLinkedFileCount={setLinkedFileCount}
          showScans={showScans}
          onToggleShowScans={handleToggleShowScans}
        />
      </div>
    </TooltipsProvider>
  );
}
