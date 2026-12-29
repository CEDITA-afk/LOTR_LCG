import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  Copy,
  Download,
  Minus,
  Play,
  Plus,
  Search,
  Trash2,
  Upload,
} from 'lucide-react';
import { CardDefinition, DeckDefinition, Sphere } from '../engine/types';
import { validateDeck } from '../engine/deckValidator';
import { groupDecksByBlock } from '../engine/starterDecks';
import { CardVisual, SPHERE_THEME } from './CardVisual';

interface DeckbuilderViewProps {
  catalog: Record<string, CardDefinition>;
  decks: DeckDefinition[];
  onSaveDeck: (deck: DeckDefinition) => void;
  onDeleteDeck: (id: string) => void;
  scanMap: Record<string, string>;
  onPlayDeck: (deckId: string) => void;
  onHoverCard: (def: CardDefinition | null) => void;
  selectedScenarioTitle?: string;
}

const SPHERE_FILTERS: (Sphere | 'All')[] = [
  'All',
  'Leadership',
  'Tactics',
  'Spirit',
  'Lore',
  'Neutral',
];

const TYPE_FILTERS = ['All', 'Hero', 'Ally', 'Attachment', 'Event'] as const;

export const DeckbuilderView: React.FC<DeckbuilderViewProps> = ({
  catalog,
  decks,
  onSaveDeck,
  onDeleteDeck,
  scanMap,
  onPlayDeck,
  onHoverCard,
  selectedScenarioTitle,
}) => {
  const [selectedDeckId, setSelectedDeckId] = useState<string>(decks[0]?.id ?? '');
  const [search, setSearch] = useState('');
  const [sphereFilter, setSphereFilter] = useState<Sphere | 'All'>('All');
  const [typeFilter, setTypeFilter] = useState<(typeof TYPE_FILTERS)[number]>('All');
  const [scriptedOnly, setScriptedOnly] = useState(false);
  const [ownedOnly, setOwnedOnly] = useState(false);
  const [importError, setImportError] = useState<string | null>(null);
  const [visibleCount, setVisibleCount] = useState(120);
  const [showAllCards, setShowAllCards] = useState(false);
  const importRef = useRef<HTMLInputElement>(null);
  const gridScrollRef = useRef<HTMLDivElement>(null);
  const loadMoreRef = useRef<HTMLDivElement>(null);

  const groupedDecks = useMemo(() => groupDecksByBlock(decks), [decks]);

  const activeDeck = useMemo(
    () => decks.find((d) => d.id === selectedDeckId) ?? decks[0],
    [decks, selectedDeckId]
  );

  const validation = useMemo(
    () => (activeDeck ? validateDeck(activeDeck, catalog) : null),
    [activeDeck, catalog]
  );

  const playerCards = useMemo(() => {
    const q = search.trim().toLowerCase();
    return Object.values(catalog)
      .filter((c) => {
        if (c.sphere === 'Encounter' || c.type === 'Enemy' || c.type === 'Location' || c.type === 'Treachery' || c.type === 'Quest') {
          return false;
        }
        if (scriptedOnly && !c.scripted) return false;
        if (ownedOnly && !c.owned) return false;
        if (sphereFilter !== 'All' && c.sphere !== sphereFilter) return false;
        if (typeFilter !== 'All' && c.type !== typeFilter) return false;
        if (!q) return true;
        return (
          c.name.toLowerCase().includes(q) ||
          c.traits.some((t) => t.toLowerCase().includes(q)) ||
          c.text.toLowerCase().includes(q) ||
          c.code.toLowerCase().includes(q)
        );
      })
      .sort((a, b) => a.code.localeCompare(b.code));
  }, [catalog, search, sphereFilter, typeFilter, scriptedOnly, ownedOnly]);

  const effectiveVisibleCount = showAllCards
    ? playerCards.length
    : Math.min(playerCards.length, visibleCount);

  useEffect(() => {
    setVisibleCount(120);
    setShowAllCards(false);
    if (gridScrollRef.current) {
      gridScrollRef.current.scrollTop = 0;
    }
  }, [search, sphereFilter, typeFilter, scriptedOnly, ownedOnly]);

  useEffect(() => {
    if (showAllCards || effectiveVisibleCount >= playerCards.length) return;
    const sentinel = loadMoreRef.current;
    const root = gridScrollRef.current;
    if (!sentinel || !root || typeof IntersectionObserver === 'undefined') return;

    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((entry) => entry.isIntersecting)) {
          setVisibleCount((prev) => Math.min(playerCards.length, prev + 120));
        }
      },
      { root, rootMargin: '400px' }
    );
    observer.observe(sentinel);
    return () => observer.disconnect();
  }, [showAllCards, effectiveVisibleCount, playerCards.length]);

  if (!activeDeck || !validation) return null;

  const updateDeck = (updater: (d: DeckDefinition) => DeckDefinition) => {
    onSaveDeck(updater(structuredClone(activeDeck)));
  };

  const handleToggleHero = (code: string) => {
    updateDeck((d) => {
      if (d.heroCodes.includes(code)) {
        d.heroCodes = d.heroCodes.filter((c) => c !== code);
      } else if (d.heroCodes.length < 3) {
        d.heroCodes.push(code);
      }
      return d;
    });
  };

  const handleAdjustCard = (code: string, delta: number) => {
    updateDeck((d) => {
      const current = d.cardCounts[code] ?? 0;
      const next = Math.max(0, Math.min(3, current + delta));
      if (next === 0) delete d.cardCounts[code];
      else d.cardCounts[code] = next;
      return d;
    });
  };

  const handleNewDeck = () => {
    const newDeck: DeckDefinition = {
      id: `custom-${Date.now()}`,
      name: 'New Custom Fellowship',
      description: 'Custom deck',
      isStarterDeck: false,
      heroCodes: ['01001', '01005', '01007'],
      cardCounts: {},
      createdAt: new Date().toISOString(),
    };
    onSaveDeck(newDeck);
    setSelectedDeckId(newDeck.id);
  };

  const handleCloneDeck = () => {
    const copy: DeckDefinition = {
      ...structuredClone(activeDeck),
      id: `custom-${Date.now()}`,
      name: `${activeDeck.name} (Copy)`,
      block: undefined,
      expansion: undefined,
      createdAt: new Date().toISOString(),
    };
    onSaveDeck(copy);
    setSelectedDeckId(copy.id);
  };

  const handleExportDeck = () => {
    const blob = new Blob([JSON.stringify(activeDeck, null, 2)], {
      type: 'application/json',
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${activeDeck.name.toLowerCase().replace(/[^a-z0-9]+/g, '-')}.json`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleImportDeck = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setImportError(null);
    try {
      const parsed = JSON.parse(await file.text()) as Partial<DeckDefinition>;
      if (!Array.isArray(parsed.heroCodes) || !parsed.cardCounts) {
        throw new Error('JSON must contain heroCodes and cardCounts.');
      }
      const imported: DeckDefinition = {
        id: `custom-${Date.now()}`,
        name: parsed.name || 'Imported Deck',
        description: parsed.description || 'Imported from JSON',
        isStarterDeck: Boolean(parsed.isStarterDeck),
        heroCodes: parsed.heroCodes,
        cardCounts: parsed.cardCounts,
        createdAt: new Date().toISOString(),
      };
      onSaveDeck(imported);
      setSelectedDeckId(imported.id);
    } catch (err) {
      setImportError(err instanceof Error ? err.message : 'Invalid deck JSON');
    } finally {
      e.target.value = '';
    }
  };

  const maxCurve = Math.max(1, ...validation.costCurve.map((c) => c.count));

  return (
    <div className="h-full flex overflow-hidden">
      {/* Left: Catalog Browser */}
      <div className="flex-1 flex flex-col min-w-0 border-r border-slate-800">
        {/* Filter Bar */}
        <div className="p-3.5 border-b border-slate-800 bg-[#0F141E] space-y-2.5">
          <div className="flex items-center gap-2.5 flex-wrap">
            <div className="relative flex-1 min-w-[200px]">
              <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search card name, trait (Dwarf, Gondor, Noldor), or text..."
                className="w-full pl-9 pr-3 py-1.5 rounded-lg bg-[#0B0E14] border border-slate-700 text-xs text-slate-100 placeholder:text-slate-500 focus:outline-none focus:border-amber-500"
              />
            </div>

            <label className="flex items-center gap-1.5 text-xs text-slate-300 cursor-pointer select-none">
              <input
                type="checkbox"
                checked={scriptedOnly}
                onChange={(e) => setScriptedOnly(e.target.checked)}
                className="accent-emerald-500"
              />
              Scripted Only (Core Set)
            </label>

            <label className="flex items-center gap-1.5 text-xs text-slate-300 cursor-pointer select-none">
              <input
                type="checkbox"
                checked={ownedOnly}
                onChange={(e) => setOwnedOnly(e.target.checked)}
                className="accent-amber-500"
              />
              Owned Only
            </label>
          </div>

          <div className="flex items-center justify-between gap-2 flex-wrap">
            <div className="flex items-center gap-1 flex-wrap">
              {SPHERE_FILTERS.map((sp) => (
                <button
                  key={sp}
                  onClick={() => setSphereFilter(sp)}
                  className={`px-2.5 py-1 rounded text-[11px] font-semibold transition-colors cursor-pointer ${
                    sphereFilter === sp
                      ? 'bg-amber-500 text-slate-950'
                      : 'bg-slate-800/80 text-slate-300 hover:bg-slate-700'
                  }`}
                >
                  {sp}
                </button>
              ))}
            </div>
            <div className="flex items-center gap-1 flex-wrap">
              {TYPE_FILTERS.map((tp) => (
                <button
                  key={tp}
                  onClick={() => setTypeFilter(tp)}
                  className={`px-2.5 py-1 rounded text-[11px] font-semibold transition-colors cursor-pointer ${
                    typeFilter === tp
                      ? 'bg-sky-500 text-slate-950'
                      : 'bg-slate-800/80 text-slate-300 hover:bg-slate-700'
                  }`}
                >
                  {tp}
                </button>
              ))}
            </div>
          </div>
        </div>

        {/* Card Grid */}
        <div ref={gridScrollRef} className="flex-1 overflow-y-auto thin-scroll p-4">
          <div className="flex items-center justify-between gap-2 mb-3 flex-wrap">
            <div className="text-[11px] text-slate-400">
              Showing{' '}
              <span className="font-mono-num font-semibold text-slate-200">
                {effectiveVisibleCount}
              </span>{' '}
              of{' '}
              <span className="font-mono-num font-semibold text-slate-200">
                {playerCards.length}
              </span>{' '}
              matching cards
              {effectiveVisibleCount < playerCards.length && (
                <span className="text-slate-500"> · scroll down to load more</span>
              )}
            </div>
            {effectiveVisibleCount < playerCards.length && (
              <button
                type="button"
                onClick={() => setShowAllCards(true)}
                className="px-2.5 py-1 rounded bg-slate-800 hover:bg-slate-700 border border-slate-700 text-[11px] font-semibold text-amber-300 transition-colors cursor-pointer"
              >
                Show All ({playerCards.length})
              </button>
            )}
          </div>
          <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 xl:grid-cols-5 gap-3.5">
            {playerCards.slice(0, effectiveVisibleCount).map((card) => {
              const isHero = card.type === 'Hero';
              const inDeckHero = isHero && activeDeck.heroCodes.includes(card.code);
              const count = activeDeck.cardCounts[card.code] ?? 0;

              return (
                <div
                  key={card.code}
                  className="flex flex-col items-center gap-1.5"
                  onMouseEnter={() => onHoverCard(card)}
                  onMouseLeave={() => onHoverCard(null)}
                >
                  <div className="relative">
                    <CardVisual
                      def={card}
                      scanMap={scanMap}
                      size="sm"
                      selected={inDeckHero || count > 0}
                      onClick={() =>
                        isHero ? handleToggleHero(card.code) : handleAdjustCard(card.code, 1)
                      }
                      className="cursor-pointer"
                    />
                    {!card.scripted && (
                      <span className="absolute bottom-1 left-1 px-1 py-0.5 rounded bg-slate-950/90 border border-slate-600 text-[8px] font-semibold uppercase text-slate-300 pointer-events-none">
                        Baseline
                      </span>
                    )}
                  </div>

                  {/* Quick Add/Remove Controls */}
                  <div className="w-[116px] flex items-center justify-between gap-1">
                    {isHero ? (
                      <button
                        onClick={() => handleToggleHero(card.code)}
                        className={`w-full py-1 rounded text-[11px] font-semibold transition-colors cursor-pointer ${
                          inDeckHero
                            ? 'bg-emerald-600 text-white'
                            : 'bg-slate-800 hover:bg-slate-700 text-slate-200'
                        }`}
                      >
                        {inDeckHero ? 'Selected Hero' : '+ Add Hero'}
                      </button>
                    ) : (
                      <>
                        <button
                          onClick={() => handleAdjustCard(card.code, -1)}
                          disabled={count === 0}
                          className="p-1 rounded bg-slate-800 hover:bg-slate-700 disabled:opacity-35 text-slate-200 cursor-pointer"
                        >
                          <Minus className="w-3 h-3" />
                        </button>
                        <span className="text-xs font-mono-num font-bold text-slate-100">
                          {count}/3
                        </span>
                        <button
                          onClick={() => handleAdjustCard(card.code, 1)}
                          disabled={count >= 3}
                          className="p-1 rounded bg-slate-800 hover:bg-slate-700 disabled:opacity-35 text-slate-200 cursor-pointer"
                        >
                          <Plus className="w-3 h-3" />
                        </button>
                      </>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
          {effectiveVisibleCount < playerCards.length && (
            <div
              ref={loadMoreRef}
              className="mt-5 py-4 flex items-center justify-center gap-2.5 border-t border-slate-800/80"
            >
              <button
                type="button"
                onClick={() =>
                  setVisibleCount((prev) => Math.min(playerCards.length, prev + 120))
                }
                className="px-4 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 border border-slate-700 text-xs font-semibold text-slate-100 transition-colors cursor-pointer"
              >
                Load More (+{Math.min(120, playerCards.length - effectiveVisibleCount)})
              </button>
              <button
                type="button"
                onClick={() => setShowAllCards(true)}
                className="px-4 py-1.5 rounded-lg bg-amber-500/15 hover:bg-amber-500/25 border border-amber-500/40 text-xs font-semibold text-amber-300 transition-colors cursor-pointer"
              >
                Show All {playerCards.length} Cards
              </button>
            </div>
          )}
        </div>
      </div>

      {/* Right: Active Deck Sidebar */}
      <aside className="w-[340px] xl:w-[380px] shrink-0 bg-[#10151F] flex flex-col overflow-hidden">
        {/* Deck Selector & CRUD */}
        <div className="p-4 border-b border-slate-800 space-y-2.5">
          <div className="flex items-center gap-1.5">
            <select
              value={activeDeck.id}
              onChange={(e) => setSelectedDeckId(e.target.value)}
              className="flex-1 min-w-0 px-2.5 py-1.5 rounded-lg bg-[#0B0E14] border border-slate-700 text-xs font-semibold text-slate-100 focus:outline-none focus:border-amber-500"
            >
              {groupedDecks.map((group) => (
                <optgroup key={group.block} label={group.block}>
                  {group.decks.map((d) => (
                    <option key={d.id} value={d.id}>
                      {d.name}
                    </option>
                  ))}
                </optgroup>
              ))}
            </select>
            <button
              onClick={handleNewDeck}
              title="New Deck"
              className="p-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-200 cursor-pointer"
            >
              <Plus className="w-4 h-4" />
            </button>
            <button
              onClick={handleCloneDeck}
              title="Clone Deck"
              className="p-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-200 cursor-pointer"
            >
              <Copy className="w-4 h-4" />
            </button>
            {decks.length > 1 && (
              <button
                onClick={() => {
                  const next = decks.find((d) => d.id !== activeDeck.id);
                  onDeleteDeck(activeDeck.id);
                  if (next) setSelectedDeckId(next.id);
                }}
                title="Delete Deck"
                className="p-1.5 rounded-lg bg-slate-800 hover:bg-red-900/70 text-slate-300 hover:text-red-200 cursor-pointer"
              >
                <Trash2 className="w-4 h-4" />
              </button>
            )}
          </div>

          {activeDeck.block && (
            <div className="flex items-center gap-1.5 flex-wrap">
              <span className="text-[10px] font-semibold uppercase tracking-wider px-1.5 py-0.5 rounded bg-amber-500/15 text-amber-300 border border-amber-500/30">
                {activeDeck.block}
              </span>
              {activeDeck.expansion && activeDeck.expansion !== activeDeck.block && (
                <span className="text-[10px] text-slate-400">{activeDeck.expansion}</span>
              )}
            </div>
          )}

          <input
            type="text"
            value={activeDeck.name}
            onChange={(e) => updateDeck((d) => ({ ...d, name: e.target.value }))}
            className="w-full px-2.5 py-1 rounded bg-[#0B0E14] border border-slate-800 text-xs text-slate-100 focus:outline-none focus:border-amber-500"
          />

          <div className="flex items-center justify-between gap-2 text-[11px]">
            <label className="flex items-center gap-1.5 text-slate-300 cursor-pointer">
              <input
                type="checkbox"
                checked={activeDeck.isStarterDeck}
                onChange={(e) =>
                  updateDeck((d) => ({ ...d, isStarterDeck: e.target.checked }))
                }
                className="accent-amber-500"
              />
              30-Card Starter Rule
            </label>
            <div className="flex items-center gap-1.5">
              <input
                ref={importRef}
                type="file"
                accept=".json"
                onChange={handleImportDeck}
                className="hidden"
              />
              <button
                onClick={() => importRef.current?.click()}
                className="px-2 py-1 rounded bg-slate-800 hover:bg-slate-700 text-slate-300 flex items-center gap-1 cursor-pointer"
              >
                <Upload className="w-3 h-3" /> Import
              </button>
              <button
                onClick={handleExportDeck}
                className="px-2 py-1 rounded bg-slate-800 hover:bg-slate-700 text-slate-300 flex items-center gap-1 cursor-pointer"
              >
                <Download className="w-3 h-3" /> Export
              </button>
            </div>
          </div>
          {importError && <div className="text-[11px] text-red-400">{importError}</div>}
        </div>

        {/* Validator Summary + Cost Curve */}
        <div className="p-4 border-b border-slate-800 space-y-3 bg-[#0D111A]">
          <div className="flex items-center justify-between text-xs">
            <div className="flex items-center gap-1.5 font-semibold">
              {validation.valid ? (
                <CheckCircle2 className="w-4 h-4 text-emerald-400" />
              ) : (
                <AlertCircle className="w-4 h-4 text-red-400" />
              )}
              <span className={validation.valid ? 'text-emerald-300' : 'text-red-300'}>
                {validation.valid ? 'Legal Deck' : 'Invalid Deck'}
              </span>
            </div>
            <div className="font-mono-num text-slate-200">
              {validation.cardCount}/{validation.minCards} Cards · Threat{' '}
              <strong className="text-amber-300">{validation.startingThreat}</strong>
            </div>
          </div>

          {validation.errors.length > 0 && (
            <div className="space-y-0.5 text-[11px] text-red-300">
              {validation.errors.map((err, i) => (
                <div key={i}>• {err}</div>
              ))}
            </div>
          )}

          {/* Cost Curve Bar Chart */}
          <div>
            <div className="text-[10px] uppercase tracking-wider text-slate-400 mb-1.5">
              Resource Cost Curve
            </div>
            <div className="grid grid-cols-7 gap-1.5 items-end h-14">
              {validation.costCurve.map((bucket) => (
                <div key={bucket.label} className="flex flex-col items-center gap-0.5 h-full justify-end">
                  <span className="text-[9px] font-mono-num text-slate-400">
                    {bucket.count > 0 ? bucket.count : ''}
                  </span>
                  <div
                    className="w-full rounded-t bg-amber-500/75 transition-all"
                    style={{
                      height: `${Math.max(4, Math.round((bucket.count / maxCurve) * 34))}px`,
                    }}
                  />
                  <span className="text-[9px] font-mono-num text-slate-400">{bucket.label}</span>
                </div>
              ))}
            </div>
          </div>
        </div>

        {/* Deck Contents List */}
        <div className="flex-1 overflow-y-auto thin-scroll p-4 space-y-4">
          {/* Heroes */}
          <div>
            <div className="text-[10px] uppercase tracking-wider font-semibold text-slate-400 mb-1.5">
              Heroes ({activeDeck.heroCodes.length}/3)
            </div>
            <div className="space-y-1">
              {activeDeck.heroCodes.map((code) => {
                const def = catalog[code];
                if (!def) return null;
                return (
                  <div
                    key={code}
                    onMouseEnter={() => onHoverCard(def)}
                    onMouseLeave={() => onHoverCard(null)}
                    className="px-2.5 py-1.5 rounded bg-[#151C2A] border border-slate-800 flex items-center justify-between text-xs"
                  >
                    <div className="truncate">
                      <span className={`font-semibold ${SPHERE_THEME[def.sphere].text}`}>
                        {def.baseName}
                      </span>
                      <span className="text-[10px] font-mono-num text-slate-400 ml-1.5">
                        Thr {def.threatCost}
                      </span>
                    </div>
                    <button
                      onClick={() => handleToggleHero(code)}
                      className="text-slate-400 hover:text-red-400 cursor-pointer"
                    >
                      <Minus className="w-3.5 h-3.5" />
                    </button>
                  </div>
                );
              })}
            </div>
          </div>

          {/* Draw Deck Cards by Type */}
          {(['Ally', 'Attachment', 'Event'] as const).map((type) => {
            const entries = Object.entries(activeDeck.cardCounts)
              .filter(([code, cnt]) => cnt > 0 && catalog[code]?.type === type)
              .sort(([a], [b]) => (catalog[a]?.name ?? '').localeCompare(catalog[b]?.name ?? ''));
            if (entries.length === 0) return null;
            const total = entries.reduce((s, [, c]) => s + c, 0);
            return (
              <div key={type}>
                <div className="text-[10px] uppercase tracking-wider font-semibold text-slate-400 mb-1.5">
                  {type}s ({total})
                </div>
                <div className="space-y-1">
                  {entries.map(([code, cnt]) => {
                    const def = catalog[code];
                    return (
                      <div
                        key={code}
                        onMouseEnter={() => onHoverCard(def)}
                        onMouseLeave={() => onHoverCard(null)}
                        className="px-2.5 py-1 rounded bg-[#141A26] flex items-center justify-between text-xs"
                      >
                        <div className="truncate flex items-center gap-1.5">
                          <span className="font-mono-num font-bold text-slate-200">{cnt}x</span>
                          <span className={`truncate ${SPHERE_THEME[def.sphere].text}`}>
                            {def.baseName}
                          </span>
                        </div>
                        <div className="flex items-center gap-1 shrink-0">
                          <span className="text-[10px] font-mono-num text-slate-400 mr-1">
                            {def.cost ?? 0}
                          </span>
                          <button
                            onClick={() => handleAdjustCard(code, -1)}
                            className="p-0.5 text-slate-400 hover:text-slate-100 cursor-pointer"
                          >
                            <Minus className="w-3 h-3" />
                          </button>
                          <button
                            onClick={() => handleAdjustCard(code, 1)}
                            disabled={cnt >= 3}
                            className="p-0.5 text-slate-400 hover:text-slate-100 disabled:opacity-30 cursor-pointer"
                          >
                            <Plus className="w-3 h-3" />
                          </button>
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
            );
          })}
        </div>

        {/* Footer CTA */}
        <div className="p-3.5 border-t border-slate-800 bg-[#0B0E14]">
          <button
            disabled={!validation.valid}
            onClick={() => onPlayDeck(activeDeck.id)}
            className="w-full py-2.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 disabled:bg-slate-800 disabled:text-slate-500 text-white text-xs font-bold flex items-center justify-center gap-2 transition-colors cursor-pointer"
          >
            <Play className="w-3.5 h-3.5 fill-current" />
            Play {selectedScenarioTitle || 'Passage Through Mirkwood'} with This Deck
          </button>
        </div>
      </aside>
    </div>
  );
};
