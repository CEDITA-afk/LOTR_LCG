import React, { useEffect, useState } from 'react';
import { motion } from 'framer-motion';
import {
  Coins,
  Compass,
  Flame,
  Heart,
  Shield,
  Sparkles,
  Swords,
  AlertTriangle,
  Lock,
} from 'lucide-react';
import { CardDefinition, CardInstance, EffectiveStats, Sphere } from '../engine/types';
import { resolveCardScanUrl } from '../engine/catalogUtils';

export const SPHERE_THEME: Record<
  Sphere,
  { border: string; headerBg: string; accent: string; text: string; badgeBg: string }
> = {
  Leadership: {
    border: 'border-purple-500/70',
    headerBg: 'from-purple-950/90 to-[#131823]',
    accent: '#A855F7',
    text: 'text-purple-300',
    badgeBg: 'bg-purple-500/20',
  },
  Tactics: {
    border: 'border-red-500/70',
    headerBg: 'from-red-950/90 to-[#131823]',
    accent: '#EF4444',
    text: 'text-red-300',
    badgeBg: 'bg-red-500/20',
  },
  Spirit: {
    border: 'border-sky-400/70',
    headerBg: 'from-sky-950/90 to-[#131823]',
    accent: '#38BDF8',
    text: 'text-sky-300',
    badgeBg: 'bg-sky-500/20',
  },
  Lore: {
    border: 'border-emerald-500/70',
    headerBg: 'from-emerald-950/90 to-[#131823]',
    accent: '#22C55E',
    text: 'text-emerald-300',
    badgeBg: 'bg-emerald-500/20',
  },
  Neutral: {
    border: 'border-slate-400/60',
    headerBg: 'from-slate-800/90 to-[#131823]',
    accent: '#94A3B8',
    text: 'text-slate-300',
    badgeBg: 'bg-slate-500/20',
  },
  Baggins: {
    border: 'border-amber-400/70',
    headerBg: 'from-amber-950/90 to-[#131823]',
    accent: '#FBBF24',
    text: 'text-amber-300',
    badgeBg: 'bg-amber-500/20',
  },
  Fellowship: {
    border: 'border-yellow-400/70',
    headerBg: 'from-yellow-950/90 to-[#131823]',
    accent: '#FACC15',
    text: 'text-yellow-300',
    badgeBg: 'bg-yellow-500/20',
  },
  Encounter: {
    border: 'border-amber-500/70',
    headerBg: 'from-amber-950/85 to-[#161311]',
    accent: '#F59E0B',
    text: 'text-amber-300',
    badgeBg: 'bg-amber-500/20',
  },
};

export interface CardVisualProps {
  def: CardDefinition;
  instance?: CardInstance;
  stats?: EffectiveStats;
  scanMap: Record<string, string>;
  allowRemoteImages?: boolean;
  size?: 'xs' | 'sm' | 'md' | 'lg';
  playable?: boolean;
  targetable?: boolean;
  selected?: boolean;
  committed?: boolean;
  faceDown?: boolean;
  onClick?: (e: React.MouseEvent) => void;
  onMouseEnter?: () => void;
  onMouseLeave?: () => void;
  draggable?: boolean;
  onDragStart?: (e: React.DragEvent) => void;
  onDragEnd?: (e: React.DragEvent) => void;
  className?: string;
}

const SIZE_CLASSES: Record<NonNullable<CardVisualProps['size']>, string> = {
  xs: 'w-[96px] h-[134px]',
  sm: 'w-[116px] h-[162px]',
  md: 'w-[136px] h-[190px]',
  lg: 'w-[220px] h-[308px]',
};

function statColor(current: number, base: number, invert = false): string {
  if (current === base) return 'text-slate-100';
  const better = invert ? current < base : current > base;
  return better ? 'text-emerald-400 font-bold' : 'text-red-400 font-bold';
}

export const CardVisual: React.FC<CardVisualProps> = ({
  def,
  instance,
  stats,
  scanMap,
  allowRemoteImages = false,
  size = 'md',
  playable = false,
  targetable = false,
  selected = false,
  committed = false,
  faceDown = false,
  onClick,
  onMouseEnter,
  onMouseLeave,
  draggable = false,
  onDragStart,
  onDragEnd,
  className = '',
}) => {
  const theme = SPHERE_THEME[def.sphere] ?? SPHERE_THEME.Neutral;
  const localScanUrl = !faceDown ? resolveCardScanUrl(def, scanMap) : undefined;
  const rawArtworkUrl =
    localScanUrl ?? (!faceDown && allowRemoteImages ? def.imageUrl : undefined);
  const [imgFailed, setImgFailed] = useState(false);

  useEffect(() => {
    setImgFailed(false);
  }, [rawArtworkUrl]);

  const scanUrl = rawArtworkUrl && !imgFailed ? rawArtworkUrl : undefined;
  const isExhausted = Boolean(instance?.exhausted);

  const wp = stats ? stats.willpower : def.willpower ?? 0;
  const atk = stats ? stats.attack : def.attack ?? 0;
  const defStat = stats ? stats.defense : def.defense ?? 0;
  const hp = stats ? stats.hitPoints : def.hitPoints ?? 0;
  const threat = stats ? stats.threat : def.threat ?? 0;
  const eng = stats ? stats.engagementCost : def.engagementCost ?? 0;
  const qp = stats ? stats.questPoints : def.questPoints ?? 0;

  const baseWp = stats ? stats.baseWillpower : def.willpower ?? 0;
  const baseAtk = stats ? stats.baseAttack : def.attack ?? 0;
  const baseDef = stats ? stats.baseDefense : def.defense ?? 0;
  const baseHp = stats ? stats.baseHitPoints : def.hitPoints ?? 0;
  const baseThreat = stats ? stats.baseThreat : def.threat ?? 0;

  const ringClass = targetable
    ? 'ring-2 ring-amber-400 glow-target cursor-pointer'
    : selected
    ? 'ring-2 ring-emerald-400 shadow-[0_0_18px_rgba(34,197,94,0.65)]'
    : playable
    ? 'ring-2 ring-emerald-400/90 glow-playable cursor-pointer'
    : committed
    ? 'ring-2 ring-sky-400/90 shadow-[0_0_14px_rgba(56,189,248,0.45)]'
    : 'border border-slate-700/80';

  if (faceDown || instance?.isPrisoner || instance?.isOrcGuard) {
    const isPrisoner = Boolean(instance?.isPrisoner);
    const isOrcGuard = Boolean(instance?.isOrcGuard);
    return (
      <div
        onClick={onClick}
        onMouseEnter={onMouseEnter}
        onMouseLeave={onMouseLeave}
        className={`relative rounded-lg overflow-hidden select-none bg-gradient-to-br from-[#1C1714] via-[#121010] to-[#09080A] border ${
          isOrcGuard ? 'border-red-500/70' : isPrisoner ? 'border-amber-500/70' : 'border-amber-700/50'
        } shadow-lg flex flex-col items-center justify-center p-2 text-center ${ringClass} ${SIZE_CLASSES[size]} ${className}`}
      >
        <div className="w-9 h-9 rounded-full border border-amber-500/40 flex items-center justify-center bg-amber-950/40 mb-1.5">
          {isPrisoner ? (
            <Lock className="w-4 h-4 text-amber-400" />
          ) : isOrcGuard ? (
            <Swords className="w-4 h-4 text-red-400" />
          ) : (
            <Flame className="w-5 h-5 text-amber-500/70" />
          )}
        </div>
        {isPrisoner && (
          <>
            <span className="text-[9px] font-bold uppercase tracking-wider text-amber-300">
              Prisoner
            </span>
            <span className="text-[8.5px] text-slate-400 truncate max-w-full mt-0.5">
              {def.baseName}
            </span>
          </>
        )}
        {isOrcGuard && (
          <>
            <span className="text-[9.5px] font-bold uppercase tracking-wider text-red-300">
              Orc Guard
            </span>
            <span className="text-[9px] font-mono-num text-slate-300 mt-0.5">
              1 ATK · 1 DEF · 1 HP
            </span>
          </>
        )}
      </div>
    );
  }

  const isCharacter = def.type === 'Hero' || def.type === 'Ally' || Boolean(instance?.isObjectiveAlly);
  const isEnemy = def.type === 'Enemy';
  const isLocation = def.type === 'Location';
  const isQuest = def.type === 'Quest';
  const isObjective = def.type === 'Objective';

  const topCostLabel =
    def.type === 'Hero'
      ? def.threatCost ?? 0
      : isEnemy
      ? eng
      : isLocation || isQuest
      ? qp
      : def.cost ?? '';

  const topCostColor =
    def.type === 'Hero'
      ? 'bg-sky-950/95 border-sky-400/70 text-sky-200'
      : isEnemy
      ? 'bg-red-950/95 border-red-400/70 text-red-200'
      : isLocation || isQuest
      ? 'bg-amber-950/95 border-amber-400/70 text-amber-200'
      : 'bg-[#0E131D]/95 border-slate-400/60 text-slate-100';

  const statSummaryTooltip = stats
    ? Object.entries(stats.breakdown)
        .map(([k, list]) => `${k}: ${list.map((e) => `${e.sourceName} (${e.delta})`).join(', ')}`)
        .join(' | ')
    : '';

  return (
    <motion.div
      layout="position"
      animate={{ rotate: isExhausted ? 90 : 0 }}
      transition={{ type: 'spring', stiffness: 360, damping: 28 }}
      onClick={onClick}
      onMouseEnter={onMouseEnter}
      onMouseLeave={onMouseLeave}
      draggable={draggable}
      onDragStart={onDragStart as unknown as undefined}
      onDragEnd={onDragEnd as unknown as undefined}
      title={statSummaryTooltip || undefined}
      className={`relative rounded-lg overflow-hidden select-none bg-[#131823] shadow-xl transition-all ${SIZE_CLASSES[size]} ${theme.border} ${ringClass} ${
        isExhausted ? 'brightness-90 mx-5' : ''
      } ${className}`}
    >
      {/* Background: Local Scan OR Crisp Digital Frame */}
      {scanUrl ? (
        <>
          <img
            src={scanUrl}
            alt={def.name}
            draggable={false}
            loading="lazy"
            referrerPolicy="no-referrer"
            onError={() => setImgFailed(true)}
            className="w-full h-full object-cover"
          />
          <div className="absolute inset-x-0 bottom-0 h-14 bg-gradient-to-t from-black/95 via-black/70 to-transparent pointer-events-none" />
        </>
      ) : (
        <div className={`w-full h-full flex flex-col bg-gradient-to-b ${theme.headerBg}`}>
          {/* Header Bar */}
          <div className="px-2 pt-1.5 pb-1 flex items-start justify-between gap-1 border-b border-white/10">
            <div className="min-w-0 flex-1">
              <div className="text-[10px] font-display font-bold leading-tight text-slate-50 truncate">
                {def.unique && <span className="text-amber-300 mr-0.5">✦</span>}
                {def.baseName}
              </div>
              <div className={`text-[8.5px] uppercase tracking-wider font-semibold truncate ${theme.text}`}>
                {def.sphere !== 'Encounter' ? `${def.sphere} · ` : ''}
                {def.type}
              </div>
            </div>
            {topCostLabel !== '' && topCostLabel !== null && (
              <div
                className={`shrink-0 w-5 h-5 rounded flex items-center justify-center text-[10px] font-mono-num font-bold border ${topCostColor}`}
              >
                {topCostLabel}
              </div>
            )}
          </div>

          {/* Center Emblem & Rules Text */}
          <div className="flex-1 px-2 py-1.5 flex flex-col justify-between overflow-hidden">
            {def.traits.length > 0 && (
              <div className="text-[8px] italic text-slate-400 truncate">
                {def.traits.join('. ')}.
              </div>
            )}
            <p
              className={`text-slate-200/90 leading-snug overflow-hidden ${
                size === 'lg' ? 'text-[11px] line-clamp-9' : 'text-[8.5px] line-clamp-4'
              }`}
            >
              {def.text || (isCharacter ? 'Ready for fellowship service.' : '')}
            </p>
            {def.shadowText && size === 'lg' && (
              <div className="mt-1 pt-1 border-t border-amber-500/30 text-[10px] text-amber-200/90 line-clamp-3">
                {def.shadowText}
              </div>
            )}
          </div>

          {/* Bottom Stat Strip */}
          {(isCharacter || isEnemy || isLocation) && (
            <div className="px-1.5 py-1 bg-[#0A0D13]/95 border-t border-white/10 flex items-center justify-between text-[10px] font-mono-num">
              {isCharacter && (
                <>
                  <span className={`flex items-center gap-0.5 ${statColor(wp, baseWp)}`}>
                    <Sparkles className="w-2.5 h-2.5 text-sky-400" />
                    {wp}
                  </span>
                  <span className={`flex items-center gap-0.5 ${statColor(atk, baseAtk)}`}>
                    <Swords className="w-2.5 h-2.5 text-red-400" />
                    {atk}
                  </span>
                  <span className={`flex items-center gap-0.5 ${statColor(defStat, baseDef)}`}>
                    <Shield className="w-2.5 h-2.5 text-slate-300" />
                    {defStat}
                  </span>
                  <span className={`flex items-center gap-0.5 ${statColor(hp, baseHp)}`}>
                    <Heart className="w-2.5 h-2.5 text-emerald-400" />
                    {hp}
                  </span>
                </>
              )}
              {isEnemy && (
                <>
                  <span className={`flex items-center gap-0.5 ${statColor(threat, baseThreat, true)}`}>
                    <AlertTriangle className="w-2.5 h-2.5 text-amber-400" />
                    {threat}
                  </span>
                  <span className={`flex items-center gap-0.5 ${statColor(atk, baseAtk, true)}`}>
                    <Swords className="w-2.5 h-2.5 text-red-400" />
                    {atk}
                  </span>
                  <span className={`flex items-center gap-0.5 ${statColor(defStat, baseDef, true)}`}>
                    <Shield className="w-2.5 h-2.5 text-slate-300" />
                    {defStat}
                  </span>
                  <span className="flex items-center gap-0.5 text-rose-300">
                    <Heart className="w-2.5 h-2.5 text-rose-400" />
                    {hp}
                  </span>
                </>
              )}
              {isLocation && (
                <>
                  <span className={`flex items-center gap-0.5 ${statColor(threat, baseThreat, true)}`}>
                    <AlertTriangle className="w-2.5 h-2.5 text-amber-400" />
                    {threat} Thr
                  </span>
                  <span className="flex items-center gap-0.5 text-emerald-300">
                    <Compass className="w-2.5 h-2.5 text-emerald-400" />
                    {qp} QP
                  </span>
                </>
              )}
            </div>
          )}
        </div>
      )}

      {/* Scan Overlay: Dynamic Stat Strip when using real scan images & stats are modified */}
      {scanUrl && instance && (isCharacter || isEnemy || isLocation) && (
        <div className="absolute inset-x-1 bottom-1 px-1.5 py-0.5 rounded bg-black/85 border border-white/15 flex items-center justify-between text-[10px] font-mono-num">
          {isCharacter && (
            <>
              <span className={statColor(wp, baseWp)}>{wp}W</span>
              <span className={statColor(atk, baseAtk)}>{atk}A</span>
              <span className={statColor(defStat, baseDef)}>{defStat}D</span>
              <span className={statColor(hp, baseHp)}>{hp}H</span>
            </>
          )}
          {isEnemy && (
            <>
              <span className={statColor(threat, baseThreat, true)}>{threat}T</span>
              <span className={statColor(atk, baseAtk, true)}>{atk}A</span>
              <span className={statColor(defStat, baseDef, true)}>{defStat}D</span>
              <span className="text-rose-300">{hp}H</span>
            </>
          )}
          {isLocation && (
            <>
              <span className={statColor(threat, baseThreat, true)}>Thr {threat}</span>
              <span className="text-emerald-300">
                {instance.tokens.progress}/{qp}
              </span>
            </>
          )}
        </div>
      )}

      {/* Dynamic Tabletop Tokens Overlay */}
      {instance && (
        <div className="absolute top-1 left-1 flex flex-col gap-1 pointer-events-none">
          {instance.tokens.resources > 0 && (
            <div className="px-1.5 py-0.5 rounded bg-amber-950/95 border border-amber-400 text-amber-200 text-[10px] font-mono-num font-bold flex items-center gap-0.5 shadow">
              <Coins className="w-2.5 h-2.5 text-amber-400" />
              {instance.tokens.resources}
            </div>
          )}
          {instance.tokens.damage > 0 && (
            <div className="px-1.5 py-0.5 rounded bg-red-950/95 border border-red-400 text-red-100 text-[10px] font-mono-num font-bold flex items-center gap-0.5 shadow">
              <Heart className="w-2.5 h-2.5 text-red-400 fill-red-400" />
              -{instance.tokens.damage}
            </div>
          )}
          {instance.tokens.progress > 0 && (
            <div className="px-1.5 py-0.5 rounded bg-emerald-950/95 border border-emerald-400 text-emerald-100 text-[10px] font-mono-num font-bold flex items-center gap-0.5 shadow">
              <Compass className="w-2.5 h-2.5 text-emerald-400" />
              {instance.tokens.progress}/{qp}
            </div>
          )}
          {instance.tokens.time > 0 && (
            <div className="px-1.5 py-0.5 rounded bg-violet-950/95 border border-violet-400 text-violet-100 text-[10px] font-mono-num font-bold flex items-center gap-0.5 shadow">
              T:{instance.tokens.time}
            </div>
          )}
        </div>
      )}

      {/* Status Flags (Exhausted / Questing / Cannot Attack / Objective) */}
      {instance && (
        <div className="absolute top-1 right-1 flex flex-col items-end gap-1 pointer-events-none">
          {isObjective && (
            <span className="px-1 py-0.5 rounded bg-amber-950/95 border border-amber-400 text-[8px] font-bold uppercase tracking-wider text-amber-200">
              OBJ
            </span>
          )}
          {isExhausted && (
            <span className="px-1 py-0.5 rounded bg-slate-950/90 border border-slate-500/70 text-[8px] font-bold uppercase tracking-wider text-slate-300">
              EXH
            </span>
          )}
          {committed && (
            <span className="px-1 py-0.5 rounded bg-sky-950/95 border border-sky-400 text-[8px] font-bold uppercase tracking-wider text-sky-200">
              QUEST
            </span>
          )}
          {stats?.cannotAttack && (
            <span className="px-1 py-0.5 rounded bg-emerald-950/95 border border-emerald-400 text-[8px] font-bold uppercase tracking-wider text-emerald-200 flex items-center gap-0.5">
              <Lock className="w-2.5 h-2.5" />
              SNARED
            </span>
          )}
        </div>
      )}
    </motion.div>
  );
};
