import React, { useMemo, useState } from 'react';
import {
  ArrowLeft,
  BookOpen,
  Clock,
  ExternalLink,
  FileText,
  HelpCircle,
  Layers,
  Search,
  Sparkles,
  Tag,
} from 'lucide-react';
import { CardDefinition } from '../engine/types';
import {
  CARD_FAQ_ENTRIES,
  CARD_TYPE_RULES,
  CORE_RULE_SECTIONS,
  KEYWORD_GLOSSARY,
  PHASE_RULES,
  REFERENCE_PDF_URL,
  RINGSGUIDE_RULES_URL,
} from '../data/rulesAndFaq';
import { RichRuleText, useTooltips } from './RuleTooltip';

interface RulesFaqViewProps {
  catalog: Record<string, CardDefinition>;
  hasActiveGame: boolean;
  onResumeGame: () => void;
  onHoverCard: (def: CardDefinition | null) => void;
}

type RulesTab = 'phases' | 'keywords' | 'types' | 'faqs';

const PHASE_ORDER = [
  'Resource',
  'Planning',
  'Quest',
  'Travel',
  'Encounter',
  'Combat',
  'Refresh',
] as const;

const FAQ_SET_FILTERS = [
  'All',
  'Core Set',
  'Shadows of Mirkwood',
  'Khazad-dûm',
  'Dwarrowdelf',
  'Massing at Osgiliath',
  'Catalog Notes',
] as const;

const KEYWORD_CATEGORIES = ['All', 'Ability', 'Keyword', 'Timing', 'Restriction', 'Expansion'] as const;

export const RulesFaqView: React.FC<RulesFaqViewProps> = ({
  catalog,
  hasActiveGame,
  onResumeGame,
  onHoverCard,
}) => {
  const { tooltipsEnabled, toggleTooltips } = useTooltips();
  const [tab, setTab] = useState<RulesTab>('phases');
  const [selectedPhase, setSelectedPhase] = useState<(typeof PHASE_ORDER)[number]>('Quest');
  const [keywordSearch, setKeywordSearch] = useState('');
  const [keywordCategory, setKeywordCategory] =
    useState<(typeof KEYWORD_CATEGORIES)[number]>('All');
  const [faqSearch, setFaqSearch] = useState('');
  const [faqSetFilter, setFaqSetFilter] = useState<(typeof FAQ_SET_FILTERS)[number]>('All');

  // Build lookup map from normalized card name -> CardDefinition for hover preview
  const catalogByNormName = useMemo(() => {
    const map = new Map<string, CardDefinition>();
    for (const def of Object.values(catalog)) {
      map.set(def.code.toLowerCase(), def);
      const norm = def.baseName
        .normalize('NFD')
        .replace(/[\u0300-\u036f]/g, '')
        .toLowerCase()
        .replace(/[^a-z0-9]/g, '');
      if (!map.has(norm)) map.set(norm, def);
    }
    return map;
  }, [catalog]);

  // Combine curated PDF v6.1 FAQs with any unique catalog faqNotes
  const allFaqItems = useMemo(() => {
    const curatedNames = new Set(
      CARD_FAQ_ENTRIES.map((e) =>
        e.name
          .normalize('NFD')
          .replace(/[\u0300-\u036f]/g, '')
          .toLowerCase()
          .replace(/[^a-z0-9]/g, '')
      )
    );

    const curated = CARD_FAQ_ENTRIES.map((e, idx) => {
      const norm = e.name
        .normalize('NFD')
        .replace(/[\u0300-\u036f]/g, '')
        .toLowerCase()
        .replace(/[^a-z0-9]/g, '');
      const matchedDef =
        (e.code ? catalogByNormName.get(e.code.toLowerCase()) : undefined) ??
        catalogByNormName.get(norm);
      return {
        id: `curated-${idx}`,
        name: e.name,
        code: e.code ?? matchedDef?.code,
        set: e.set as string,
        cardType: e.cardType,
        sphereOrSet: e.sphereOrSet,
        ruling: e.ruling,
        errata: e.errata,
        matchedDef,
      };
    });

    const extraCatalog = Object.values(catalog)
      .filter((c) => {
        if (!c.faqNotes || !c.faqNotes.trim()) return false;
        const norm = c.baseName
          .normalize('NFD')
          .replace(/[\u0300-\u036f]/g, '')
          .toLowerCase()
          .replace(/[^a-z0-9]/g, '');
        return !curatedNames.has(norm);
      })
      .map((c) => ({
        id: `catalog-${c.code}`,
        name: c.name,
        code: c.code,
        set: 'Catalog Notes',
        cardType: c.type,
        sphereOrSet: `${c.sphere} · ${c.set}`,
        ruling: c.faqNotes!.trim(),
        errata: undefined,
        matchedDef: c,
      }));

    return [...curated, ...extraCatalog];
  }, [catalog, catalogByNormName]);

  const filteredKeywords = useMemo(() => {
    const q = keywordSearch.trim().toLowerCase();
    return Object.values(KEYWORD_GLOSSARY).filter((kw) => {
      if (keywordCategory !== 'All' && kw.category !== keywordCategory) return false;
      if (!q) return true;
      return (
        kw.title.toLowerCase().includes(q) ||
        kw.shortSummary.toLowerCase().includes(q) ||
        kw.detailedRuling.toLowerCase().includes(q)
      );
    });
  }, [keywordSearch, keywordCategory]);

  const filteredFaqs = useMemo(() => {
    const q = faqSearch.trim().toLowerCase();
    return allFaqItems.filter((item) => {
      if (faqSetFilter !== 'All' && item.set !== faqSetFilter) return false;
      if (!q) return true;
      return (
        item.name.toLowerCase().includes(q) ||
        (item.code?.toLowerCase().includes(q) ?? false) ||
        item.sphereOrSet.toLowerCase().includes(q) ||
        item.cardType.toLowerCase().includes(q) ||
        item.ruling.toLowerCase().includes(q) ||
        (item.errata?.toLowerCase().includes(q) ?? false)
      );
    });
  }, [allFaqItems, faqSearch, faqSetFilter]);

  const activePhaseRule = PHASE_RULES[selectedPhase];

  return (
    <div className="h-full flex flex-col bg-[#0B0E14] text-slate-100 overflow-hidden">
      {/* Top Compendium Header */}
      <div className="shrink-0 px-6 py-4 bg-[#0F141E] border-b border-slate-800 flex items-center justify-between gap-4 flex-wrap">
        <div className="flex items-center gap-3 min-w-0">
          <div className="w-9 h-9 rounded-lg bg-amber-500/15 border border-amber-500/40 flex items-center justify-center shrink-0">
            <BookOpen className="w-5 h-5 text-amber-400" />
          </div>
          <div className="min-w-0">
            <h1 className="font-display text-lg font-bold text-slate-50 leading-tight">
              Rules Reference & Official FAQ
            </h1>
            <p className="text-xs text-slate-400 truncate">
              7-Phase Turn Sequence, Timing Windows, Keywords & Card Rulings (Comprehensive FAQ v6.1 + RingsGuide)
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2 flex-wrap">
          {hasActiveGame && (
            <button
              onClick={onResumeGame}
              className="px-3 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-xs font-bold text-white flex items-center gap-1.5 transition-colors cursor-pointer"
            >
              <ArrowLeft className="w-3.5 h-3.5" />
              Back to Match
            </button>
          )}

          <button
            onClick={toggleTooltips}
            className={`px-3 py-1.5 rounded-lg text-xs font-semibold border flex items-center gap-1.5 transition-colors cursor-pointer ${
              tooltipsEnabled
                ? 'bg-amber-500/20 border-amber-400/80 text-amber-200'
                : 'bg-[#131823] border-slate-700 text-slate-400 hover:text-slate-200'
            }`}
          >
            <HelpCircle className="w-3.5 h-3.5" />
            FAQ Tooltips: {tooltipsEnabled ? 'ON' : 'OFF'}
          </button>

          <a
            href={REFERENCE_PDF_URL}
            target="_blank"
            rel="noopener noreferrer"
            className="px-3 py-1.5 rounded-lg bg-[#151C2A] hover:bg-slate-800 border border-slate-700 text-xs font-semibold text-slate-200 flex items-center gap-1.5 transition-colors"
          >
            <FileText className="w-3.5 h-3.5 text-amber-400" />
            FAQ PDF (44p)
            <ExternalLink className="w-3 h-3 text-slate-400" />
          </a>

          <a
            href={RINGSGUIDE_RULES_URL}
            target="_blank"
            rel="noopener noreferrer"
            className="px-3 py-1.5 rounded-lg bg-[#151C2A] hover:bg-slate-800 border border-slate-700 text-xs font-semibold text-slate-200 flex items-center gap-1.5 transition-colors"
          >
            RingsGuide Rules
            <ExternalLink className="w-3 h-3 text-slate-400" />
          </a>
        </div>
      </div>

      {/* Sub-navigation Tabs */}
      <div className="shrink-0 px-6 bg-[#0C1018] border-b border-slate-800 flex items-center gap-2 overflow-x-auto no-scrollbar">
        {(
          [
            { id: 'phases', label: 'Turn Order & 7 Phases', icon: Clock },
            { id: 'keywords', label: 'Keywords & Abilities', icon: Tag },
            { id: 'types', label: 'Card Types', icon: Layers },
            {
              id: 'faqs',
              label: `Card FAQs & Errata (${allFaqItems.length})`,
              icon: Sparkles,
            },
          ] as const
        ).map((item) => {
          const Icon = item.icon;
          const active = tab === item.id;
          return (
            <button
              key={item.id}
              onClick={() => setTab(item.id)}
              className={`px-3.5 py-2.5 text-xs font-semibold border-b-2 flex items-center gap-1.5 transition-colors shrink-0 cursor-pointer ${
                active
                  ? 'border-amber-400 text-amber-300'
                  : 'border-transparent text-slate-400 hover:text-slate-200'
              }`}
            >
              <Icon className="w-3.5 h-3.5" />
              {item.label}
            </button>
          );
        })}
      </div>

      {/* Scrollable Body */}
      <div className="flex-1 overflow-y-auto thin-scroll p-6">
        <div className="max-w-6xl mx-auto">
          {/* TAB 1: TURN ORDER & 7 PHASES */}
          {tab === 'phases' && (
            <div className="space-y-6">
              {/* Interactive 7-Phase Selector Ribbon */}
              <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-7 gap-2">
                {PHASE_ORDER.map((phaseKey) => {
                  const rule = PHASE_RULES[phaseKey];
                  const active = selectedPhase === phaseKey;
                  return (
                    <button
                      key={phaseKey}
                      onClick={() => setSelectedPhase(phaseKey)}
                      className={`p-3 rounded-xl border text-left transition-all cursor-pointer ${
                        active
                          ? 'bg-amber-500/15 border-amber-400 shadow-lg'
                          : 'bg-[#131823] border-slate-800 hover:border-slate-600'
                      }`}
                    >
                      <div className="text-[10px] font-mono-num uppercase tracking-wider text-amber-400 font-bold">
                        Phase {rule.number}
                      </div>
                      <div className="font-display text-sm font-bold text-slate-100 mt-0.5">
                        {rule.phase}
                      </div>
                    </button>
                  );
                })}
              </div>

              {/* Selected Phase Breakdown */}
              <div className="rounded-2xl bg-[#131823] border border-slate-800 p-5 space-y-5">
                <div className="flex items-start justify-between gap-4 flex-wrap">
                  <div>
                    <div className="text-xs font-mono-num uppercase tracking-wider text-amber-400 font-bold">
                      Phase {activePhaseRule.number} of 7
                    </div>
                    <h2 className="font-display text-xl font-bold text-slate-50 mt-0.5">
                      {activePhaseRule.phase} Phase
                    </h2>
                    <p className="text-sm text-slate-300 mt-1">{activePhaseRule.summary}</p>
                  </div>
                </div>

                {/* Ordered Framework Steps & Action Windows */}
                <div className="space-y-2.5">
                  <div className="text-[11px] uppercase tracking-wider font-bold text-slate-400">
                    Framework Steps & Timing Windows
                  </div>
                  <div className="grid gap-2.5">
                    {activePhaseRule.steps.map((step, idx) => (
                      <div
                        key={idx}
                        className={`p-3.5 rounded-xl border ${
                          step.isGoldenWindow
                            ? 'bg-amber-950/35 border-amber-400/70'
                            : step.isActionWindow
                            ? 'bg-emerald-950/25 border-emerald-500/45'
                            : 'bg-[#0E131D] border-slate-800'
                        }`}
                      >
                        <div className="flex items-center justify-between gap-2 flex-wrap">
                          <span className="text-xs font-bold text-slate-100">{step.label}</span>
                          {step.isGoldenWindow ? (
                            <span className="px-2 py-0.5 rounded bg-amber-500/20 border border-amber-400/60 text-[10px] font-bold uppercase tracking-wider text-amber-300">
                              Golden Action Window
                            </span>
                          ) : step.isActionWindow ? (
                            <span className="px-2 py-0.5 rounded bg-emerald-500/20 border border-emerald-500/50 text-[10px] font-bold uppercase tracking-wider text-emerald-300">
                              Action Window
                            </span>
                          ) : (
                            <span className="px-2 py-0.5 rounded bg-slate-800 text-[10px] font-semibold uppercase tracking-wider text-slate-400">
                              Framework Step
                            </span>
                          )}
                        </div>
                        <p className="text-xs text-slate-300 mt-1.5 leading-relaxed">
                          <RichRuleText text={step.detail} />
                        </p>
                      </div>
                    ))}
                  </div>
                </div>

                {/* Key Rulings */}
                <div className="pt-3 border-t border-slate-800">
                  <div className="text-[11px] uppercase tracking-wider font-bold text-amber-400 mb-2">
                    Important Rulings for {activePhaseRule.phase} Phase
                  </div>
                  <ul className="space-y-1.5 text-xs text-slate-300">
                    {activePhaseRule.keyRules.map((kr, idx) => (
                      <li key={idx} className="flex items-start gap-2 leading-relaxed">
                        <span className="text-amber-400 font-bold mt-0.5">•</span>
                        <span>
                          <RichRuleText text={kr} />
                        </span>
                      </li>
                    ))}
                  </ul>
                </div>
              </div>

              {/* 4 Core Rules Pillars */}
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                {CORE_RULE_SECTIONS.map((sec) => (
                  <div
                    key={sec.id}
                    className="rounded-2xl bg-[#131823] border border-slate-800 p-5 space-y-3"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <h3 className="font-display text-base font-bold text-slate-100">
                        {sec.title}
                      </h3>
                      <span className="px-2 py-0.5 rounded bg-slate-800/90 border border-slate-700 text-[10px] font-semibold text-amber-300">
                        {sec.badge}
                      </span>
                    </div>
                    <div className="space-y-2.5">
                      {sec.points.map((pt, idx) => (
                        <div key={idx} className="text-xs leading-relaxed">
                          <div className="font-semibold text-slate-100">{pt.heading}</div>
                          <p className="text-slate-400 mt-0.5">
                            <RichRuleText text={pt.text} />
                          </p>
                        </div>
                      ))}
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* TAB 2: KEYWORDS & ABILITIES */}
          {tab === 'keywords' && (
            <div className="space-y-4">
              <div className="flex items-center justify-between gap-3 flex-wrap">
                <div className="relative flex-1 min-w-[240px] max-w-md">
                  <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                  <input
                    type="text"
                    value={keywordSearch}
                    onChange={(e) => setKeywordSearch(e.target.value)}
                    placeholder="Search keywords (Surge, Doomed, Sentinel, Restricted...)"
                    className="w-full pl-9 pr-3 py-2 rounded-lg bg-[#131823] border border-slate-700 text-xs text-slate-100 placeholder:text-slate-500 focus:outline-none focus:border-amber-500"
                  />
                </div>
                <div className="flex items-center gap-1.5 flex-wrap">
                  {KEYWORD_CATEGORIES.map((cat) => (
                    <button
                      key={cat}
                      onClick={() => setKeywordCategory(cat)}
                      className={`px-2.5 py-1.5 rounded-lg text-xs font-semibold transition-colors cursor-pointer ${
                        keywordCategory === cat
                          ? 'bg-amber-500 text-slate-950'
                          : 'bg-[#131823] border border-slate-800 text-slate-300 hover:border-slate-600'
                      }`}
                    >
                      {cat}
                    </button>
                  ))}
                </div>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5">
                {filteredKeywords.map((kw) => (
                  <div
                    key={kw.key}
                    className="rounded-xl bg-[#131823] border border-slate-800 p-4 space-y-2"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <h3 className="font-display text-sm font-bold text-amber-300">{kw.title}</h3>
                      <span className="px-2 py-0.5 rounded bg-slate-800 text-[10px] font-semibold uppercase tracking-wider text-slate-300">
                        {kw.category}
                      </span>
                    </div>
                    <p className="text-xs font-medium text-slate-100 leading-relaxed">
                      {kw.shortSummary}
                    </p>
                    <p className="text-xs text-slate-400 leading-relaxed pt-1.5 border-t border-slate-800/80">
                      <RichRuleText text={kw.detailedRuling} />
                    </p>
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* TAB 3: CARD TYPES (PDF PAGE 1) */}
          {tab === 'types' && (
            <div className="space-y-3">
              <div className="text-xs text-slate-400">
                Complete Card Types Reference & Official Rulings (Comprehensive FAQ v6.1, Page 1).
              </div>
              <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5">
                {CARD_TYPE_RULES.map((ct) => (
                  <div
                    key={ct.type}
                    className="rounded-xl bg-[#131823] border border-slate-800 p-4 space-y-2"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <h3 className="font-display text-sm font-bold text-slate-50">{ct.type}</h3>
                      <span
                        className={`px-2 py-0.5 rounded text-[10px] font-semibold uppercase tracking-wider ${
                          ct.category === 'Quest'
                            ? 'bg-amber-500/20 text-amber-300'
                            : ct.category === 'Player'
                            ? 'bg-sky-500/20 text-sky-300'
                            : 'bg-red-500/20 text-red-300'
                        }`}
                      >
                        {ct.category}
                      </span>
                    </div>
                    <p className="text-xs text-slate-200 leading-relaxed">{ct.summary}</p>
                    <p className="text-xs text-slate-400 leading-relaxed pt-1.5 border-t border-slate-800/80">
                      <RichRuleText text={ct.officialRuling} />
                    </p>
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* TAB 4: SEARCHABLE CARD FAQs & ERRATA */}
          {tab === 'faqs' && (
            <div className="space-y-4">
              <div className="flex items-center justify-between gap-3 flex-wrap">
                <div className="relative flex-1 min-w-[240px] max-w-md">
                  <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                  <input
                    type="text"
                    value={faqSearch}
                    onChange={(e) => setFaqSearch(e.target.value)}
                    placeholder="Search card name, code (01001), trait, or ruling text..."
                    className="w-full pl-9 pr-3 py-2 rounded-lg bg-[#131823] border border-slate-700 text-xs text-slate-100 placeholder:text-slate-500 focus:outline-none focus:border-amber-500"
                  />
                </div>
                <div className="flex items-center gap-1.5 flex-wrap">
                  {FAQ_SET_FILTERS.map((sf) => (
                    <button
                      key={sf}
                      onClick={() => setFaqSetFilter(sf)}
                      className={`px-2.5 py-1.5 rounded-lg text-xs font-semibold transition-colors cursor-pointer ${
                        faqSetFilter === sf
                          ? 'bg-amber-500 text-slate-950'
                          : 'bg-[#131823] border border-slate-800 text-slate-300 hover:border-slate-600'
                      }`}
                    >
                      {sf}
                    </button>
                  ))}
                </div>
              </div>

              <div className="text-[11px] text-slate-400">
                Showing {filteredFaqs.length} card ruling{filteredFaqs.length === 1 ? '' : 's'} —
                hover any linked card entry to inspect the full card.
              </div>

              <div className="space-y-2.5">
                {filteredFaqs.map((item) => (
                  <div
                    key={item.id}
                    onMouseEnter={() => onHoverCard(item.matchedDef ?? null)}
                    onMouseLeave={() => onHoverCard(null)}
                    className="rounded-xl bg-[#131823] hover:border-amber-500/50 border border-slate-800 p-4 transition-colors"
                  >
                    <div className="flex items-center justify-between gap-3 flex-wrap mb-1.5">
                      <div className="flex items-center gap-2 min-w-0">
                        <h3 className="font-display text-sm font-bold text-slate-50">
                          {item.name}
                        </h3>
                        {item.code && (
                          <span className="font-mono-num text-[10px] px-1.5 py-0.5 rounded bg-slate-900 border border-slate-700 text-slate-400">
                            {item.code}
                          </span>
                        )}
                      </div>
                      <div className="flex items-center gap-1.5 text-[10px]">
                        <span className="px-2 py-0.5 rounded bg-slate-800 text-slate-300 font-semibold">
                          {item.cardType}
                        </span>
                        <span className="px-2 py-0.5 rounded bg-amber-500/15 border border-amber-500/35 text-amber-300 font-semibold">
                          {item.sphereOrSet}
                        </span>
                      </div>
                    </div>

                    {item.errata && (
                      <div className="mb-2 px-3 py-1.5 rounded-lg bg-red-950/45 border border-red-500/45 text-xs text-red-200 leading-relaxed">
                        <strong>Errata:</strong> <RichRuleText text={item.errata} />
                      </div>
                    )}

                    <p className="text-xs text-slate-300 leading-relaxed">
                      <RichRuleText text={item.ruling} />
                    </p>
                  </div>
                ))}

                {filteredFaqs.length === 0 && (
                  <div className="rounded-xl bg-[#131823] border border-slate-800 p-8 text-center text-xs text-slate-400">
                    No matching card rulings found. Try searching by card name (e.g., Aragorn,
                    Caught in a Web, Sneak Attack, Feint) or open the full 44-page FAQ PDF above.
                  </div>
                )}
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
