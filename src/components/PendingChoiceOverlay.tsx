import React from 'react';
import { AlertTriangle, Check, Eye, X } from 'lucide-react';
import { CardDefinition, GameState, PendingChoice } from '../engine/types';
import { CardVisual } from './CardVisual';

interface PendingChoiceOverlayProps {
  state: GameState;
  choice: PendingChoice | null;
  scanMap: Record<string, string>;
  allowRemoteImages?: boolean;
  onResolveChoice: (selectedOptionIds: string[], cancelled?: boolean) => void;
  onResolveTopCardModal: (moveToBottom: boolean) => void;
}

export const PendingChoiceOverlay: React.FC<PendingChoiceOverlayProps> = ({
  state,
  choice,
  scanMap,
  allowRemoteImages = true,
  onResolveChoice,
  onResolveTopCardModal,
}) => {
  // Top Encounter Card Peek Modal (Denethor / Henamarth Riversong)
  if (state.revealedTopCardModal) {
    const modal = state.revealedTopCardModal;
    const inst = state.cards[modal.cardInstanceId];
    const def = inst ? state.catalog[inst.cardCode] : undefined;
    if (!def) return null;

    return (
      <div className="fixed inset-0 z-50 bg-black/70 backdrop-blur-xs flex items-center justify-center p-4">
        <div className="w-full max-w-md rounded-xl bg-[#131823] border border-amber-500/70 shadow-2xl p-5 flex flex-col items-center gap-4">
          <div className="flex items-center gap-2 text-amber-300 font-display font-bold text-base">
            <Eye className="w-4 h-4" />
            {modal.sourceName} — Top of Encounter Deck
          </div>
          <CardVisual def={def} scanMap={scanMap} allowRemoteImages={allowRemoteImages} size="lg" />
          <div className="flex items-center gap-2.5 w-full">
            <button
              onClick={() => onResolveTopCardModal(false)}
              className="flex-1 py-2 rounded-lg bg-slate-800 hover:bg-slate-700 text-xs font-semibold text-slate-100 cursor-pointer"
            >
              Leave on Top
            </button>
            {modal.canMoveToBottom && (
              <button
                onClick={() => onResolveTopCardModal(true)}
                className="flex-1 py-2 rounded-lg bg-amber-500 hover:bg-amber-400 text-xs font-bold text-slate-950 cursor-pointer"
              >
                Move to Bottom
              </button>
            )}
          </div>
        </div>
      </div>
    );
  }

  if (!choice) return null;

  // On-board targeting banner (non-blocking over board targets, with quick buttons too!)
  const hasBoardTargets =
    (choice.type === 'select_target' || choice.type === 'select_travel_location') &&
    choice.options.some((o) => Boolean(o.targetInstanceId));

  if (hasBoardTargets) {
    return (
      <div className="fixed top-16 left-1/2 -translate-x-1/2 z-40 w-full max-w-2xl px-4 pointer-events-auto">
        <div className="rounded-xl bg-[#131823]/95 border-2 border-amber-400/90 shadow-2xl px-4 py-3 backdrop-blur-md">
          <div className="flex items-start justify-between gap-3">
            <div>
              <div className="text-xs font-bold uppercase tracking-wider text-amber-400 flex items-center gap-1.5">
                <AlertTriangle className="w-3.5 h-3.5" />
                {choice.title}
              </div>
              <p className="text-xs text-slate-200 mt-0.5">{choice.prompt}</p>
            </div>
            {choice.canCancel && (
              <button
                onClick={() => onResolveChoice([], true)}
                className="px-2.5 py-1 rounded bg-slate-800 hover:bg-slate-700 text-xs text-slate-300 flex items-center gap-1 cursor-pointer shrink-0"
              >
                <X className="w-3.5 h-3.5" /> Skip / Cancel
              </button>
            )}
          </div>
          <div className="mt-2.5 flex flex-wrap gap-1.5">
            {choice.options.map((opt) => (
              <button
                key={opt.id}
                disabled={opt.disabled}
                onClick={() => onResolveChoice([opt.id], false)}
                className={`px-2.5 py-1.5 rounded-lg text-xs font-semibold transition-colors cursor-pointer ${
                  opt.id === 'none'
                    ? 'bg-slate-800 hover:bg-slate-700 text-slate-300 border border-slate-600'
                    : 'bg-amber-500/15 hover:bg-amber-500/30 disabled:opacity-35 text-amber-200 border border-amber-400/60'
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>
        </div>
      </div>
    );
  }

  // Mulligan banner sits higher so player can inspect their 6-card hand fanned below!
  const isMulligan = choice.type === 'mulligan';

  return (
    <div
      className={`fixed inset-0 z-40 flex justify-center p-4 ${
        isMulligan
          ? 'items-start pt-20 bg-black/45 pointer-events-none'
          : 'items-center bg-black/70 backdrop-blur-xs'
      }`}
    >
      <div className="pointer-events-auto w-full max-w-xl rounded-xl bg-[#131823] border border-amber-500/75 shadow-2xl overflow-hidden">
        <div className="px-5 py-3.5 bg-[#0D111A] border-b border-slate-800 flex items-center justify-between gap-2">
          <div>
            <h3 className="font-display text-base font-bold text-amber-300">{choice.title}</h3>
            <p className="text-xs text-slate-300 mt-0.5">{choice.prompt}</p>
          </div>
          {choice.canCancel && (
            <button
              onClick={() => onResolveChoice([], true)}
              className="p-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-300 cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          )}
        </div>

        <div className="p-4 max-h-[55vh] overflow-y-auto thin-scroll space-y-2">
          {choice.options.map((opt) => {
            const cardDef: CardDefinition | undefined = opt.cardCode
              ? state.catalog[opt.cardCode]
              : undefined;
            return (
              <button
                key={opt.id}
                disabled={opt.disabled}
                onClick={() => onResolveChoice([opt.id], false)}
                className="w-full text-left p-3 rounded-lg bg-[#1A2130] hover:bg-[#232C40] disabled:opacity-40 border border-slate-700 hover:border-amber-400/80 transition-colors flex items-center justify-between gap-3 cursor-pointer"
              >
                <div className="min-w-0 flex-1">
                  <div className="text-sm font-semibold text-slate-100">{opt.label}</div>
                  {opt.description && (
                    <div className="text-xs text-slate-400 mt-0.5">{opt.description}</div>
                  )}
                </div>
                {cardDef && (
                  <span className="shrink-0 text-[10px] font-mono-num px-2 py-0.5 rounded bg-slate-900 text-slate-300 border border-slate-700">
                    {cardDef.sphere}
                  </span>
                )}
                <Check className="w-4 h-4 text-emerald-400 shrink-0" />
              </button>
            );
          })}
        </div>
      </div>
    </div>
  );
};
