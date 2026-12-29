import React, { useMemo, useState } from 'react';
import {
  Play,
  ShieldAlert,
  Swords,
  Users,
  User,
  FolderOpen,
  Compass,
  Search,
  Loader2,
  Sparkles,
  Layers,
  RefreshCw,
  CheckCircle2,
  Globe,
} from 'lucide-react';
import {
  CardDefinition,
  DeckDefinition,
  LoadedScenario,
  ScenarioSummary,
} from '../engine/types';
import { validateDeck } from '../engine/deckValidator';
import { groupDecksByBlock } from '../engine/starterDecks';
import type { MultiplayerRoomHook } from '../hooks/useMultiplayerRoom';
import { CardVisual } from './CardVisual';
import { OnlineLobbyPanel } from './OnlineLobbyPanel';

interface LobbyViewProps {
  catalog: Record<string, CardDefinition>;
  decks: DeckDefinition[];
  mode: '1p' | '2p' | 'online';
  onChangeMode: (mode: '1p' | '2p' | 'online') => void;
  p1DeckId: string;
  p2DeckId: string;
  onSelectP1Deck: (id: string) => void;
  onSelectP2Deck: (id: string) => void;
  scanMap: Record<string, string>;
  onLaunchGame: () => void;
  launchingMatch: boolean;
  onOpenArchive: () => void;
  onOpenDeckbuilder: () => void;
  hasActiveGame: boolean;
  onResumeGame: () => void;
  // Multiplayer room controller
  mp: MultiplayerRoomHook;
  onResumeOnlineMatch: () => void;
  // Hall of Beorn Scenarios & RingsDB status
  scenarios: ScenarioSummary[];
  scenariosLoading: boolean;
  scenariosError: string | null;
  selectedScenarioSlug: string;
  onSelectScenarioSlug: (slug: string) => void;
  scenarioMode: 'normal' | 'easy' | 'nightmare';
  onChangeScenarioMode: (mode: 'normal' | 'easy' | 'nightmare') => void;
  loadedScenario: LoadedScenario | null;
  loadingScenarioDetail: boolean;
  scenarioDetailError: string | null;
  ringsDbCount: number;
  ringsDbLoading: boolean;
  onRetryRemoteSync: () => void;
}

export const LobbyView: React.FC<LobbyViewProps> = ({
  catalog,
  decks,
  mode,
  onChangeMode,
  p1DeckId,
  p2DeckId,
  onSelectP1Deck,
  onSelectP2Deck,
  scanMap,
  onLaunchGame,
  launchingMatch,
  onOpenArchive,
  onOpenDeckbuilder,
  hasActiveGame,
  onResumeGame,
  mp,
  onResumeOnlineMatch,
  scenarios,
  scenariosLoading,
  scenariosError,
  selectedScenarioSlug,
  onSelectScenarioSlug,
  scenarioMode,
  onChangeScenarioMode,
  loadedScenario,
  loadingScenarioDetail,
  scenarioDetailError,
  ringsDbCount,
  ringsDbLoading,
  onRetryRemoteSync,
}) => {
  const [scenarioQuery, setScenarioQuery] = useState('');
  const [groupFilter, setGroupFilter] = useState<string>('All');
  const [hideCampaignVariants, setHideCampaignVariants] = useState(true);

  const p1Deck = decks.find((d) => d.id === p1DeckId) ?? decks[0];
  const p2Deck = decks.find((d) => d.id === p2DeckId) ?? decks[1] ?? decks[0];
  const p1Val = p1Deck ? validateDeck(p1Deck, catalog) : null;
  const p2Val = p2Deck ? validateDeck(p2Deck, catalog) : null;

  const scenarioGroups = useMemo(() => {
    const groups: string[] = [];
    const seen = new Set<string>();
    for (const s of scenarios) {
      if (!seen.has(s.group)) {
        seen.add(s.group);
        groups.push(s.group);
      }
    }
    return groups;
  }, [scenarios]);

  const filteredScenarios = useMemo(() => {
    const q = scenarioQuery.trim().toLowerCase();
    return scenarios.filter((s) => {
      if (hideCampaignVariants && s.isCampaign) return false;
      if (groupFilter !== 'All' && s.group !== groupFilter) return false;
      if (!q) return true;
      return (
        s.title.toLowerCase().includes(q) ||
        s.group.toLowerCase().includes(q) ||
        s.slug.toLowerCase().includes(q)
      );
    });
  }, [scenarios, scenarioQuery, groupFilter, hideCampaignVariants]);

  const selectedSummary = useMemo(
    () =>
      scenarios.find((s) => s.slug === selectedScenarioSlug) ??
      scenarios[0] ?? {
        slug: 'Passage-Through-Mirkwood',
        title: 'Passage Through Mirkwood',
        group: 'Core Set',
        difficulty: '1',
        isCampaign: false,
        isCoreScripted: true,
      },
    [scenarios, selectedScenarioSlug]
  );

  const isCoreMirkwood = selectedSummary.slug === 'Passage-Through-Mirkwood';
  const stageCount = loadedScenario?.quests.length ?? (isCoreMirkwood ? 3 : 0);
  const encounterCount =
    loadedScenario?.totalEncounterCount ?? (isCoreMirkwood ? 36 : 0);
  const firstQuest = loadedScenario?.quests[0];

  const canLaunch =
    !launchingMatch &&
    Boolean(p1Deck && p1Val?.valid) &&
    (mode === '1p' || Boolean(p2Deck && p2Val?.valid));

  return (
    <div className="h-full overflow-y-auto thin-scroll p-5 lg:p-7">
      <div className="max-w-7xl mx-auto grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* Left Column: Hall of Beorn Scenario Directory & Briefing */}
        <section className="lg:col-span-5 rounded-xl bg-[#131823] border border-slate-700/80 p-5 flex flex-col gap-4">
          {/* Header & Source Summary */}
          <div className="flex items-start justify-between gap-2">
            <div>
              <div className="text-[11px] font-semibold uppercase tracking-widest text-amber-400">
                Hall of Beorn Scenarios · {scenarios.length} Available
              </div>
              <h1 className="font-display text-xl lg:text-2xl font-bold text-slate-50 mt-0.5 leading-tight">
                {selectedSummary.title}
              </h1>
              <div className="text-xs text-slate-400 mt-1 flex items-center gap-2 flex-wrap">
                <span>{selectedSummary.group}</span>
                {selectedSummary.difficulty && (
                  <>
                    <span className="text-slate-600">•</span>
                    <span className="font-mono-num text-amber-300">
                      Difficulty {selectedSummary.difficulty}
                    </span>
                  </>
                )}
                {selectedSummary.scriptTier === 'bespoke' || selectedSummary.isCoreScripted ? (
                  <>
                    <span className="text-slate-600">•</span>
                    <span className="text-emerald-400 font-semibold">Bespoke Scripted</span>
                  </>
                ) : (
                  <>
                    <span className="text-slate-600">•</span>
                    <span className="text-sky-400 font-semibold">Scripted</span>
                  </>
                )}
              </div>
            </div>

            {scenariosError && (
              <button
                onClick={onRetryRemoteSync}
                title="Retry loading scenarios and cards"
                className="p-2 rounded-lg bg-slate-800 hover:bg-slate-700 border border-slate-600 text-amber-300 cursor-pointer shrink-0"
              >
                <RefreshCw className="w-3.5 h-3.5" />
              </button>
            )}
          </div>

          {/* Scenario Difficulty Mode Selector */}
          <div className="flex items-center justify-between gap-2 flex-wrap">
            <span className="text-[11px] uppercase tracking-wider font-semibold text-slate-400">
              Encounter Mode
            </span>
            <div className="inline-flex rounded-lg bg-[#0B0E14] p-0.5 border border-slate-700">
              {(['normal', 'easy', 'nightmare'] as const).map((m) => (
                <button
                  key={m}
                  onClick={() => onChangeScenarioMode(m)}
                  className={`px-2.5 py-1 rounded-md text-[11px] font-semibold capitalize transition-colors cursor-pointer ${
                    scenarioMode === m
                      ? m === 'nightmare'
                        ? 'bg-red-600 text-white'
                        : m === 'easy'
                        ? 'bg-emerald-600 text-white'
                        : 'bg-amber-500 text-slate-950'
                      : 'text-slate-400 hover:text-slate-100'
                  }`}
                >
                  {m}
                </button>
              ))}
            </div>
          </div>

          {/* Search & Cycle Filter */}
          <div className="space-y-2">
            <div className="flex items-center gap-2">
              <div className="relative flex-1">
                <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  value={scenarioQuery}
                  onChange={(e) => setScenarioQuery(e.target.value)}
                  placeholder="Search all Hall of Beorn scenarios..."
                  className="w-full pl-8 pr-2.5 py-1.5 rounded-lg bg-[#0B0E14] border border-slate-700 text-xs text-slate-100 placeholder:text-slate-500 focus:outline-none focus:border-amber-500"
                />
              </div>
              <select
                value={groupFilter}
                onChange={(e) => setGroupFilter(e.target.value)}
                aria-label="Filter by product or cycle"
                className="max-w-[165px] px-2 py-1.5 rounded-lg bg-[#0B0E14] border border-slate-700 text-xs text-slate-200 focus:outline-none focus:border-amber-500"
              >
                <option value="All">All Cycles ({scenarios.length})</option>
                {scenarioGroups.map((g) => (
                  <option key={g} value={g}>
                    {g}
                  </option>
                ))}
              </select>
            </div>

            <div className="flex items-center justify-between text-[11px] text-slate-400">
              <span>
                {scenariosLoading
                  ? 'Syncing scenarios from Hall of Beorn...'
                  : `${filteredScenarios.length} scenarios shown`}
              </span>
              <label className="flex items-center gap-1.5 cursor-pointer select-none">
                <input
                  type="checkbox"
                  checked={hideCampaignVariants}
                  onChange={(e) => setHideCampaignVariants(e.target.checked)}
                  className="accent-amber-500"
                />
                Hide (Campaign) duplicates
              </label>
            </div>
          </div>

          {/* Scrollable Scenario Picker List */}
          <div className="h-[220px] overflow-y-auto thin-scroll rounded-lg bg-[#0B0E14] border border-slate-800 divide-y divide-slate-800/70">
            {scenariosLoading && scenarios.length <= 1 ? (
              <div className="h-full flex items-center justify-center gap-2 text-xs text-slate-400">
                <Loader2 className="w-4 h-4 animate-spin text-amber-400" />
                Loading Hall of Beorn scenario catalog...
              </div>
            ) : filteredScenarios.length === 0 ? (
              <div className="h-full flex items-center justify-center text-xs text-slate-500 italic px-4 text-center">
                No scenarios match your filter.
              </div>
            ) : (
              filteredScenarios.map((sc) => {
                const isSelected = sc.slug === selectedSummary.slug;
                return (
                  <button
                    key={sc.slug}
                    onClick={() => onSelectScenarioSlug(sc.slug)}
                    className={`w-full text-left px-3 py-2 flex items-center justify-between gap-2 transition-colors cursor-pointer ${
                      isSelected
                        ? 'bg-amber-500/15 border-l-2 border-l-amber-400'
                        : 'hover:bg-[#151B28]'
                    }`}
                  >
                    <div className="min-w-0 flex-1">
                      <div
                        className={`text-xs font-semibold truncate ${
                          isSelected ? 'text-amber-200' : 'text-slate-100'
                        }`}
                      >
                        {sc.title}
                      </div>
                      <div className="text-[10px] text-slate-400 truncate">{sc.group}</div>
                    </div>
                    <div className="shrink-0 flex items-center gap-1.5">
                      {sc.scriptTier === 'bespoke' || sc.isCoreScripted ? (
                        <span className="px-1.5 py-0.5 rounded bg-emerald-500/20 border border-emerald-500/40 text-[9px] font-bold uppercase text-emerald-300">
                          Bespoke
                        </span>
                      ) : (
                        <span className="px-1.5 py-0.5 rounded bg-sky-500/15 border border-sky-500/35 text-[9px] font-semibold uppercase text-sky-300">
                          Scripted
                        </span>
                      )}
                      {sc.difficulty && (
                        <span className="font-mono-num text-[10px] px-1.5 py-0.5 rounded bg-slate-900 border border-slate-700 text-amber-300">
                          D{sc.difficulty}
                        </span>
                      )}
                    </div>
                  </button>
                );
              })
            )}
          </div>

          {/* Selected Scenario Stats & Live Briefing */}
          <div className="grid grid-cols-3 gap-2.5 py-2.5 border-y border-slate-800 text-center">
            <div>
              <div className="text-base font-mono-num font-bold text-slate-100">
                {loadingScenarioDetail ? '…' : stageCount || '—'}
              </div>
              <div className="text-[10.5px] text-slate-400">Quest Stages</div>
            </div>
            <div>
              <div className="text-base font-mono-num font-bold text-amber-400">
                {loadingScenarioDetail ? '…' : encounterCount || '—'}
              </div>
              <div className="text-[10.5px] text-slate-400">Encounter Cards</div>
            </div>
            <div>
              <div className="text-base font-mono-num font-bold text-emerald-400">
                {selectedSummary.scriptTier === 'bespoke' || isCoreMirkwood ? '100%' : 'Auto'}
              </div>
              <div className="text-[10.5px] text-slate-400">
                {selectedSummary.scriptTier === 'bespoke' || isCoreMirkwood
                  ? 'Bespoke Script'
                  : 'Scripted Engine'}
              </div>
            </div>
          </div>

          {/* Dynamic Scenario Setup / Quest Preview */}
          <div className="space-y-2 text-xs text-slate-300 min-h-[78px]">
            {loadingScenarioDetail ? (
              <div className="flex items-center gap-2 text-slate-400 py-2">
                <Loader2 className="w-4 h-4 animate-spin text-amber-400 shrink-0" />
                <span>
                  Fetching quest stages & encounter deck for <strong>{selectedSummary.title}</strong>...
                </span>
              </div>
            ) : scenarioDetailError ? (
              <div className="text-amber-300 text-xs flex items-start gap-2">
                <ShieldAlert className="w-4 h-4 shrink-0 mt-0.5" />
                <span>
                  {isCoreMirkwood
                    ? 'Using built-in Core Set Passage Through Mirkwood deck.'
                    : `Could not fetch scenario details (${scenarioDetailError}).`}
                </span>
              </div>
            ) : loadedScenario ? (
              <>
                {loadedScenario.encounterSets.length > 0 && (
                  <div className="flex items-start gap-2">
                    <Layers className="w-3.5 h-3.5 text-amber-400 shrink-0 mt-0.5" />
                    <span className="leading-snug">
                      <strong className="text-slate-100">Encounter Sets:</strong>{' '}
                      {loadedScenario.encounterSets.join(', ')}
                    </span>
                  </div>
                )}
                {firstQuest && (
                  <div className="flex items-start gap-2">
                    <Compass className="w-3.5 h-3.5 text-sky-400 shrink-0 mt-0.5" />
                    <span className="leading-snug line-clamp-3">
                      <strong className="text-slate-100">Stage 1 — {firstQuest.name}:</strong>{' '}
                      {firstQuest.setupText || firstQuest.text || 'Advance through the quest deck to win.'}
                    </span>
                  </div>
                )}
                {loadedScenario.quests.length > 1 && (
                  <div className="flex items-start gap-2">
                    <Swords className="w-3.5 h-3.5 text-red-400 shrink-0 mt-0.5" />
                    <span className="leading-snug text-slate-400 truncate">
                      Stages: {loadedScenario.quests.map((q) => q.name).join(' → ')}
                    </span>
                  </div>
                )}
              </>
            ) : (
              <div className="flex items-start gap-2">
                <Compass className="w-3.5 h-3.5 text-sky-400 shrink-0 mt-0.5" />
                <span>
                  <strong className="text-slate-100">Setup:</strong> 1 Forest Spider and 1 Old
                  Forest Road start in the Staging Area.
                </span>
              </div>
            )}
          </div>

          {/* RingsDB Catalog Status & Quick Links */}
          <div className="pt-2 border-t border-slate-800/80 space-y-2.5">
            <div className="flex items-center justify-between text-[11px] text-slate-400">
              <span className="flex items-center gap-1.5">
                {ringsDbLoading ? (
                  <Loader2 className="w-3 h-3 animate-spin text-sky-400" />
                ) : (
                  <CheckCircle2 className="w-3 h-3 text-emerald-400" />
                )}
                <span>
                  {ringsDbLoading
                    ? 'Syncing RingsDB player cards...'
                    : ringsDbCount > 0
                    ? `RingsDB: ${ringsDbCount.toLocaleString()} player cards loaded`
                    : 'Local card catalog active'}
                </span>
              </span>
              <span className="flex items-center gap-1 text-sky-300/90">
                <Sparkles className="w-3 h-3" />
                Art loads in-game
              </span>
            </div>

            <div className="flex items-center justify-between gap-3">
              <button
                onClick={onOpenArchive}
                className="px-3 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 border border-slate-600/80 text-xs font-medium text-slate-200 flex items-center gap-2 transition-colors cursor-pointer"
              >
                <FolderOpen className="w-3.5 h-3.5 text-amber-400" />
                Local Scans / Import
              </button>
              <button
                onClick={onOpenDeckbuilder}
                className="text-xs font-medium text-sky-400 hover:text-sky-300 transition-colors cursor-pointer"
              >
                Deckbuilder ({Object.keys(catalog).length.toLocaleString()} cards) →
              </button>
            </div>
          </div>
        </section>

        {/* Right Column: Mode & Deck Loadout */}
        <section className="lg:col-span-7 rounded-xl bg-[#131823] border border-slate-700/80 p-6 flex flex-col gap-5">
          {/* Player Mode Toggle */}
          <div className="flex items-center justify-between flex-wrap gap-3">
            <div>
              <h2 className="font-display text-lg font-bold text-slate-50">Fellowship Loadout</h2>
              <p className="text-xs text-slate-400">
                Play Solo, Two-Handed Local, or Online Co-Op with a shareable room code.
              </p>
            </div>
            <div className="inline-flex rounded-lg bg-[#0B0E14] p-1 border border-slate-700">
              <button
                onClick={() => onChangeMode('1p')}
                className={`px-3 py-1.5 rounded-md text-xs font-semibold flex items-center gap-1.5 transition-colors cursor-pointer ${
                  mode === '1p'
                    ? 'bg-amber-500 text-slate-950'
                    : 'text-slate-300 hover:text-slate-100'
                }`}
              >
                <User className="w-3.5 h-3.5" />
                Solo (1P)
              </button>
              <button
                onClick={() => onChangeMode('2p')}
                className={`px-3 py-1.5 rounded-md text-xs font-semibold flex items-center gap-1.5 transition-colors cursor-pointer ${
                  mode === '2p'
                    ? 'bg-amber-500 text-slate-950'
                    : 'text-slate-300 hover:text-slate-100'
                }`}
              >
                <Users className="w-3.5 h-3.5" />
                Local 2P
              </button>
              <button
                onClick={() => onChangeMode('online')}
                className={`px-3 py-1.5 rounded-md text-xs font-semibold flex items-center gap-1.5 transition-colors cursor-pointer ${
                  mode === 'online'
                    ? 'bg-sky-500 text-slate-950'
                    : 'text-sky-300 hover:text-sky-100'
                }`}
              >
                <Globe className="w-3.5 h-3.5" />
                Online Co-Op
                {mp.room && (
                  <span className="font-mono-num text-[10px] px-1 py-0.2 rounded bg-slate-950/30">
                    {mp.room.code}
                  </span>
                )}
              </button>
            </div>
          </div>

          {mode === 'online' ? (
            <OnlineLobbyPanel
              mp={mp}
              catalog={catalog}
              decks={decks}
              selectedDeckId={p1DeckId}
              onSelectDeck={onSelectP1Deck}
              scanMap={scanMap}
              selectedScenarioSlug={selectedSummary.slug}
              selectedScenarioTitle={selectedSummary.title}
              scenarioMode={scenarioMode}
              onResumeOnlineMatch={onResumeOnlineMatch}
            />
          ) : (
            <>
              {/* Player 1 Deck */}
              <DeckSlotCard
                label="Player 1"
                decks={decks}
                selectedDeck={p1Deck}
                validation={p1Val}
                onSelect={onSelectP1Deck}
                catalog={catalog}
                scanMap={scanMap}
                ringsDbLoading={ringsDbLoading}
              />

              {/* Player 2 Deck */}
              {mode === '2p' && (
                <DeckSlotCard
                  label="Player 2"
                  decks={decks}
                  selectedDeck={p2Deck}
                  validation={p2Val}
                  onSelect={onSelectP2Deck}
                  catalog={catalog}
                  scanMap={scanMap}
                  ringsDbLoading={ringsDbLoading}
                />
              )}

              {/* Launch Buttons */}
              <div className="pt-2 flex items-center justify-between gap-3 flex-wrap">
                <div className="text-xs text-slate-400">
                  Selected Quest:{' '}
                  <strong className="text-amber-300">{selectedSummary.title}</strong>{' '}
                  <span className="capitalize text-slate-500">({scenarioMode})</span>
                </div>
                <div className="flex items-center gap-3 flex-wrap">
                  {hasActiveGame && (
                    <button
                      onClick={onResumeGame}
                      className="px-4 py-2.5 rounded-lg bg-slate-800 hover:bg-slate-700 border border-slate-600 text-sm font-semibold text-slate-100 transition-colors cursor-pointer"
                    >
                      Resume Current Match
                    </button>
                  )}
                  <button
                    disabled={!canLaunch}
                    onClick={onLaunchGame}
                    className="px-6 py-2.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 disabled:bg-slate-700 disabled:text-slate-400 text-white text-sm font-bold flex items-center gap-2 shadow-lg shadow-emerald-950/50 transition-colors cursor-pointer"
                  >
                    {launchingMatch ? (
                      <>
                        <Loader2 className="w-4 h-4 animate-spin" />
                        Loading Scenario...
                      </>
                    ) : (
                      <>
                        <Play className="w-4 h-4 fill-current" />
                        Begin Quest
                      </>
                    )}
                  </button>
                </div>
              </div>
            </>
          )}
        </section>
      </div>
    </div>
  );
};

interface DeckSlotCardProps {
  label: string;
  decks: DeckDefinition[];
  selectedDeck?: DeckDefinition;
  validation: ReturnType<typeof validateDeck> | null;
  onSelect: (id: string) => void;
  catalog: Record<string, CardDefinition>;
  scanMap: Record<string, string>;
  ringsDbLoading?: boolean;
}

const DeckSlotCard: React.FC<DeckSlotCardProps> = ({
  label,
  decks,
  selectedDeck,
  validation,
  onSelect,
  catalog,
  scanMap,
  ringsDbLoading,
}) => {
  const groupedDecks = useMemo(() => groupDecksByBlock(decks), [decks]);

  return (
    <div className="rounded-lg bg-[#0D111A] border border-slate-800 p-4 space-y-3">
      <div className="flex items-center justify-between gap-3 flex-wrap">
        <span className="text-xs font-bold uppercase tracking-wider text-slate-300">{label}</span>
        <select
          value={selectedDeck?.id ?? ''}
          onChange={(e) => onSelect(e.target.value)}
          className="flex-1 min-w-[220px] max-w-md px-3 py-1.5 rounded-lg bg-[#151C2A] border border-slate-700 text-xs font-medium text-slate-100 focus:outline-none focus:border-amber-500"
        >
          {groupedDecks.map((group) => (
            <optgroup key={group.block} label={group.block}>
              {group.decks.map((d) => {
                const count = Object.values(d.cardCounts).reduce((a, b) => a + b, 0);
                return (
                  <option key={d.id} value={d.id}>
                    {d.name} ({count} cards)
                  </option>
                );
              })}
            </optgroup>
          ))}
        </select>
      </div>

      {selectedDeck && validation && (
        <div className="flex items-center justify-between gap-4 flex-wrap">
          <div className="flex items-center gap-2.5">
            {selectedDeck.heroCodes.map((code) => {
              const def = catalog[code];
              if (!def) return null;
              return <CardVisual key={code} def={def} scanMap={scanMap} size="xs" />;
            })}
          </div>
          <div className="flex-1 min-w-[180px] text-xs space-y-1">
            {selectedDeck.block && (
              <div className="flex items-center gap-1.5 flex-wrap">
                <span className="text-[10px] font-semibold uppercase tracking-wider px-1.5 py-0.5 rounded bg-amber-500/15 text-amber-300 border border-amber-500/30">
                  {selectedDeck.block}
                </span>
                {selectedDeck.expansion && selectedDeck.expansion !== selectedDeck.block && (
                  <span className="text-[10px] text-slate-400">{selectedDeck.expansion}</span>
                )}
              </div>
            )}
            <div className="text-slate-300">
              Starting Threat:{' '}
              <span className="font-mono-num font-bold text-amber-300">
                {validation.startingThreat}
              </span>
            </div>
            <div className="text-slate-400">
              Deck Size:{' '}
              <span className="font-mono-num text-slate-200">
                {validation.cardCount}/{validation.minCards}
              </span>{' '}
              · Spheres: {validation.heroSpheres.join(', ')}
            </div>
            {selectedDeck.description && (
              <p className="text-[11px] text-slate-400 leading-relaxed">
                {selectedDeck.description}
              </p>
            )}
            {!validation.valid && (
              <div className="text-[11px] text-red-400">
                {ringsDbLoading
                  ? 'Syncing RingsDB expansion cards for this deck...'
                  : validation.errors[0]}
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
};
