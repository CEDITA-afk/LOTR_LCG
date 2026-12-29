import React, { createContext, useContext, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { KEYWORD_GLOSSARY, KeywordRule } from '../data/rulesAndFaq';

const TOOLTIPS_STORAGE_KEY = 'lotr_lcg_tooltips_enabled_v1';

interface TooltipsContextValue {
  tooltipsEnabled: boolean;
  setTooltipsEnabled: (enabled: boolean) => void;
  toggleTooltips: () => void;
}

const TooltipsContext = createContext<TooltipsContextValue>({
  tooltipsEnabled: true,
  setTooltipsEnabled: () => undefined,
  toggleTooltips: () => undefined,
});

export const TooltipsProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [tooltipsEnabled, setTooltipsEnabledState] = useState<boolean>(() => {
    try {
      const saved = localStorage.getItem(TOOLTIPS_STORAGE_KEY);
      return saved === null ? true : saved === 'true';
    } catch {
      return true;
    }
  });

  const setTooltipsEnabled = (next: boolean) => {
    setTooltipsEnabledState(next);
    try {
      localStorage.setItem(TOOLTIPS_STORAGE_KEY, String(next));
    } catch {
      // Ignore storage errors
    }
  };

  const value = useMemo(
    () => ({
      tooltipsEnabled,
      setTooltipsEnabled,
      toggleTooltips: () => setTooltipsEnabled(!tooltipsEnabled),
    }),
    [tooltipsEnabled]
  );

  return <TooltipsContext.Provider value={value}>{children}</TooltipsContext.Provider>;
};

export function useTooltips(): TooltipsContextValue {
  return useContext(TooltipsContext);
}

interface RuleTooltipProps {
  title: string;
  badge?: string;
  content: React.ReactNode;
  footer?: React.ReactNode;
  placement?: 'top' | 'bottom';
  forceShow?: boolean;
  className?: string;
  children: React.ReactNode;
}

export const RuleTooltip: React.FC<RuleTooltipProps> = ({
  title,
  badge,
  content,
  footer,
  placement = 'bottom',
  forceShow = false,
  className = 'inline-flex',
  children,
}) => {
  const { tooltipsEnabled } = useTooltips();
  const anchorRef = useRef<HTMLSpanElement>(null);
  const [coords, setCoords] = useState<{ left: number; top: number; openAbove: boolean } | null>(
    null
  );

  const active = tooltipsEnabled || forceShow;

  const handleOpen = () => {
    if (!active || !anchorRef.current) return;
    const rect = anchorRef.current.getBoundingClientRect();
    const tooltipWidth = 300;
    const centerX = rect.left + rect.width / 2;
    const clampedLeft = Math.max(
      12 + tooltipWidth / 2,
      Math.min(window.innerWidth - 12 - tooltipWidth / 2, centerX)
    );
    const shouldOpenAbove =
      placement === 'top' ? rect.top > 180 : window.innerHeight - rect.bottom < 170;

    setCoords({
      left: clampedLeft,
      top: shouldOpenAbove ? rect.top - 8 : rect.bottom + 8,
      openAbove: shouldOpenAbove,
    });
  };

  const handleClose = () => setCoords(null);

  return (
    <span
      ref={anchorRef}
      onMouseEnter={handleOpen}
      onMouseLeave={handleClose}
      onFocus={handleOpen}
      onBlur={handleClose}
      className={className}
    >
      {children}
      {active &&
        coords &&
        typeof document !== 'undefined' &&
        createPortal(
          <div
            style={{
              left: `${coords.left}px`,
              top: `${coords.top}px`,
              transform: coords.openAbove ? 'translate(-50%, -100%)' : 'translate(-50%, 0)',
            }}
            className="pointer-events-none fixed z-[100] w-[300px] rounded-xl bg-[#0B101A]/98 border border-amber-500/45 shadow-2xl p-3 text-left backdrop-blur-md"
          >
            <div className="flex items-center justify-between gap-2 mb-1">
              <span className="font-display text-xs font-bold text-amber-300 leading-tight">
                {title}
              </span>
              {badge && (
                <span className="shrink-0 px-1.5 py-0.5 rounded bg-slate-800 border border-slate-700 text-[9px] font-semibold uppercase tracking-wider text-slate-300">
                  {badge}
                </span>
              )}
            </div>
            <div className="text-[11px] text-slate-200 leading-relaxed">{content}</div>
            {footer && (
              <div className="mt-2 pt-1.5 border-t border-slate-800 text-[10.5px] text-amber-200/90 leading-snug">
                {footer}
              </div>
            )}
          </div>,
          document.body
        )}
    </span>
  );
};

// Regex matching official LOTR LCG keywords & timing headers in card text (Core + all cycles/sagas)
const KEYWORD_TOKEN_REGEX =
  /\b(Quest Action:|Combat Action:|Refresh Action:|When Revealed:|Action:|Response:|Forced:|Travel:|Setup:|Shadow:|Guarded\s*\([^)]+\)|Guarded|Sentinel|Ranged|Restricted|Doomed\s+\d+|Doomed|Surge|Victory\s+\d+|Secrecy\s+\d+|Ambush|Regenerate\s+\d+|Immune|Battle|Siege|Archery\s+\d+|Peril|Time\s+\d+|Valour|Dire|Indestructible|Toughness\s+\d+|Phantom|Hinder|Assault|Prowl\s+\d+|Safe|Mire\s+\d+|Aflame\s+\d+|Side Quest|Sailing|Hide\s+\d+|Easy Mode|Nightmare)\b/gi;

function resolveKeywordFromToken(token: string): KeywordRule | undefined {
  const clean = token.replace(/:$/, '').trim().toLowerCase();
  if (KEYWORD_GLOSSARY[clean]) return KEYWORD_GLOSSARY[clean];
  if (clean.startsWith('guarded')) return KEYWORD_GLOSSARY.guarded;
  const base = clean.replace(/\s+\d+$/, '');
  return KEYWORD_GLOSSARY[base];
}

interface RichRuleTextProps {
  text: string;
  interactive?: boolean;
  className?: string;
}

/**
 * Renders LOTR LCG card text with highlighted keywords & ability headers.
 * When `interactive` is true and Tooltips are ON, hovering any keyword opens its official FAQ tooltip.
 */
export const RichRuleText: React.FC<RichRuleTextProps> = ({
  text,
  interactive = true,
  className = '',
}) => {
  const { tooltipsEnabled } = useTooltips();

  const segments = useMemo(() => {
    const out: { text: string; keyword?: KeywordRule }[] = [];
    let lastIndex = 0;
    const regex = new RegExp(KEYWORD_TOKEN_REGEX.source, 'gi');
    let match: RegExpExecArray | null;

    while ((match = regex.exec(text)) !== null) {
      if (match.index > lastIndex) {
        out.push({ text: text.slice(lastIndex, match.index) });
      }
      const token = match[0];
      const kw = resolveKeywordFromToken(token);
      out.push({ text: token, keyword: kw });
      lastIndex = match.index + token.length;
    }

    if (lastIndex < text.length) {
      out.push({ text: text.slice(lastIndex) });
    }
    return out;
  }, [text]);

  return (
    <span className={className}>
      {segments.map((seg, i) => {
        if (!seg.keyword) return <React.Fragment key={i}>{seg.text}</React.Fragment>;

        const isHeader = seg.text.endsWith(':');
        const styledSpan = (
          <span
            className={`${
              isHeader ? 'font-bold text-amber-200' : 'font-semibold text-sky-300'
            } ${
              interactive && tooltipsEnabled
                ? 'underline decoration-dotted decoration-amber-400/70 underline-offset-2 cursor-help'
                : ''
            }`}
          >
            {seg.text}
          </span>
        );

        if (!interactive || !tooltipsEnabled) {
          return <React.Fragment key={i}>{styledSpan}</React.Fragment>;
        }

        return (
          <RuleTooltip
            key={i}
            title={seg.keyword.title}
            badge={seg.keyword.category}
            content={seg.keyword.shortSummary}
            footer={seg.keyword.detailedRuling}
            className="inline"
          >
            {styledSpan}
          </RuleTooltip>
        );
      })}
    </span>
  );
};
