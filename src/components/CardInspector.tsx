import React, { useEffect, useState } from 'react';
import { BookOpen, Sparkles } from 'lucide-react';
import { CardDefinition, CardInstance, EffectiveStats } from '../engine/types';
import { resolveCardScanUrl } from '../engine/catalogUtils';
import { extractCardKeywords, getCardFaq } from '../data/rulesAndFaq';
import { SPHERE_THEME } from './CardVisual';
import { RichRuleText, useTooltips } from './RuleTooltip';

interface CardInspectorProps {
  def: CardDefinition | null;
  instance?: CardInstance;
  stats?: EffectiveStats;
  scanMap: Record<string, string>;
  allowRemoteImages?: boolean;
}

export const CardInspector: React.FC<CardInspectorProps> = ({
  def,
  instance,
  stats,
  scanMap,
  allowRemoteImages = false,
}) => {
  const { tooltipsEnabled } = useTooltips();
  const localScanUrl = def ? resolveCardScanUrl(def, scanMap) : undefined;
  const rawArtworkUrl = localScanUrl ?? (def && allowRemoteImages ? def.imageUrl : undefined);
  const [imgFailed, setImgFailed] = useState(false);

  useEffect(() => {
    setImgFailed(false);
  }, [rawArtworkUrl]);

  if (!def) return null;
  const scanUrl = rawArtworkUrl && !imgFailed ? rawArtworkUrl : undefined;
  const theme = SPHERE_THEME[def.sphere] ?? SPHERE_THEME.Neutral;
  const breakdownEntries = stats ? Object.entries(stats.breakdown) : [];
  const faq = tooltipsEnabled ? getCardFaq(def) : { hasFaq: false };
  const keywords = tooltipsEnabled ? extractCardKeywords(def) : [];

  return (
    <div className="pointer-events-none fixed left-4 bottom-24 z-50 w-[292px] max-h-[calc(100vh-140px)] flex flex-col rounded-xl bg-[#0E131D]/96 border border-slate-600/80 shadow-2xl overflow-hidden backdrop-blur-md">
      {scanUrl ? (
        <div className="relative bg-black/90 shrink-0">
          <img
            src={scanUrl}
            alt={def.name}
            loading="lazy"
            referrerPolicy="no-referrer"
            onError={() => setImgFailed(true)}
            className={`w-full object-contain ${
              faq.hasFaq || keywords.length > 0 ? 'max-h-[290px]' : 'max-h-[410px]'
            }`}
          />
        </div>
      ) : (
        <div className={`p-3.5 bg-gradient-to-b shrink-0 ${theme.headerBg}`}>
          <div className="flex items-start justify-between gap-2">
            <div>
              <div className="font-display font-bold text-sm text-slate-50 leading-tight">
                {def.unique && <span className="text-amber-400 mr-1">✦</span>}
                {def.name}
              </div>
              <div className={`text-[11px] font-semibold mt-0.5 ${theme.text}`}>
                {def.sphere} · {def.type}
                {def.set ? ` · ${def.set}` : ''}
              </div>
            </div>
            <div className="text-xs font-mono-num font-bold px-2 py-0.5 rounded bg-black/50 border border-white/15 text-slate-100 shrink-0">
              {def.type === 'Hero'
                ? `Thr ${def.threatCost}`
                : def.type === 'Enemy'
                ? `Eng ${def.engagementCost}`
                : def.type === 'Location' || def.type === 'Quest'
                ? `QP ${def.questPoints}`
                : def.cost !== null
                ? `Cost ${def.cost}`
                : def.code}
            </div>
          </div>

          {def.traits.length > 0 && (
            <div className="text-[11px] italic text-slate-400 mt-1.5">
              {def.traits.join('. ')}.
            </div>
          )}

          {/* Core Stats Row */}
          <div className="mt-2.5 pt-2 border-t border-white/10 flex flex-wrap gap-x-3 gap-y-1 text-xs font-mono-num text-slate-200">
            {def.willpower !== null && (
              <span>
                WP{' '}
                <strong className="text-sky-300">
                  {stats ? stats.willpower : def.willpower}
                </strong>
              </span>
            )}
            {def.threat !== null && def.threat !== undefined && (
              <span>
                THR{' '}
                <strong className="text-amber-300">
                  {stats ? stats.threat : def.threat}
                </strong>
              </span>
            )}
            {def.attack !== null && (
              <span>
                ATK{' '}
                <strong className="text-red-300">
                  {stats ? stats.attack : def.attack}
                </strong>
              </span>
            )}
            {def.defense !== null && (
              <span>
                DEF{' '}
                <strong className="text-slate-100">
                  {stats ? stats.defense : def.defense}
                </strong>
              </span>
            )}
            {def.hitPoints !== null && (
              <span>
                HP{' '}
                <strong className="text-emerald-300">
                  {stats ? stats.hitPoints : def.hitPoints}
                </strong>
              </span>
            )}
            {def.victoryPoints ? (
              <span className="text-amber-300">Victory {def.victoryPoints}</span>
            ) : null}
          </div>

          {def.text && (
            <p className="mt-2.5 text-xs text-slate-200 leading-relaxed whitespace-pre-line">
              <RichRuleText text={def.text} interactive={false} />
            </p>
          )}
          {def.shadowText && (
            <p className="mt-2 pt-2 border-t border-amber-500/30 text-xs text-amber-200 leading-relaxed">
              <RichRuleText text={def.shadowText} interactive={false} />
            </p>
          )}
        </div>
      )}

      {/* Active Modifiers & Token Breakdown */}
      {(breakdownEntries.length > 0 ||
        (instance &&
          (instance.tokens.damage > 0 ||
            instance.tokens.resources > 0 ||
            instance.tokens.progress > 0))) && (
        <div className="px-3 py-2 bg-[#090C12] border-t border-slate-700/80 space-y-1 shrink-0">
          <div className="text-[10px] uppercase tracking-wider font-semibold text-slate-400">
            Active Modifiers & Tokens
          </div>
          {instance && instance.tokens.resources > 0 && (
            <div className="text-[11px] font-mono-num text-amber-300">
              Resources: {instance.tokens.resources}
            </div>
          )}
          {instance && instance.tokens.damage > 0 && (
            <div className="text-[11px] font-mono-num text-red-300">
              Damage: {instance.tokens.damage} / {stats?.hitPoints ?? def.hitPoints}
            </div>
          )}
          {breakdownEntries.map(([stat, entries]) => (
            <div key={stat} className="text-[11px] text-slate-300">
              <span className="uppercase text-[10px] text-slate-400 mr-1">{stat}:</span>
              {entries.map((e, i) => (
                <span key={i} className="text-emerald-300 mr-1.5">
                  {e.sourceName} ({e.delta})
                </span>
              ))}
            </div>
          ))}
        </div>
      )}

      {/* Contextual Keyword Definitions (when FAQ Tooltips are ON) */}
      {tooltipsEnabled && keywords.length > 0 && (
        <div className="px-3 py-2 bg-[#0C111B] border-t border-slate-700/80 space-y-1 shrink-0">
          <div className="text-[9.5px] uppercase tracking-wider font-bold text-sky-400 flex items-center gap-1">
            <Sparkles className="w-3 h-3" />
            Keywords & Abilities
          </div>
          <div className="space-y-1">
            {keywords.slice(0, 3).map((kw) => (
              <div key={kw.key} className="text-[10.5px] leading-snug text-slate-300">
                <strong className="text-sky-300">{kw.title}:</strong> {kw.shortSummary}
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Official Card FAQ & Errata Tooltip Panel (when FAQ Tooltips are ON) */}
      {tooltipsEnabled && faq.hasFaq && (
        <div className="px-3 py-2 bg-amber-950/35 border-t border-amber-500/40 space-y-1 shrink-0">
          <div className="text-[9.5px] uppercase tracking-wider font-bold text-amber-300 flex items-center gap-1">
            <BookOpen className="w-3 h-3" />
            {faq.sourceLabel || 'Official FAQ'}
          </div>
          {faq.errata && (
            <div className="text-[10.5px] leading-snug text-red-200 font-medium">
              <strong>Errata:</strong> {faq.errata}
            </div>
          )}
          {faq.ruling && (
            <p className="text-[10.5px] leading-snug text-amber-100/95">{faq.ruling}</p>
          )}
          {faq.catalogNotes && (
            <p className="text-[10px] leading-snug text-slate-300 pt-1 border-t border-amber-500/20">
              {faq.catalogNotes}
            </p>
          )}
        </div>
      )}
    </div>
  );
};
