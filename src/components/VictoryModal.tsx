import React from 'react';
import { Award, RotateCcw, Skull, Home } from 'lucide-react';
import { VictoryScoreBreakdown } from '../engine/types';

interface VictoryModalProps {
  result: VictoryScoreBreakdown;
  onPlayAgain: () => void;
  onReturnLobby: () => void;
}

export const VictoryModal: React.FC<VictoryModalProps> = ({
  result,
  onPlayAgain,
  onReturnLobby,
}) => {
  return (
    <div className="fixed inset-0 z-50 bg-black/80 backdrop-blur-sm flex items-center justify-center p-4">
      <div className="w-full max-w-md rounded-xl bg-[#131823] border border-slate-700 shadow-2xl overflow-hidden">
        <div
          className={`px-6 py-5 text-center border-b ${
            result.victory
              ? 'bg-emerald-950/50 border-emerald-700/60'
              : 'bg-red-950/50 border-red-800/60'
          }`}
        >
          <div className="inline-flex items-center justify-center w-12 h-12 rounded-full bg-black/40 border border-white/15 mb-2">
            {result.victory ? (
              <Award className="w-6 h-6 text-amber-400" />
            ) : (
              <Skull className="w-6 h-6 text-red-400" />
            )}
          </div>
          <h2 className="font-display text-2xl font-bold text-slate-50">
            {result.victory ? 'Quest Complete!' : 'Fellowship Fallen'}
          </h2>
          <p className="text-xs text-slate-300 mt-1">{result.reason}</p>
        </div>

        {/* Official LOTR LCG Score Formula */}
        <div className="p-6 space-y-2.5 text-xs">
          <div className="text-[10px] uppercase tracking-wider font-semibold text-slate-400 mb-2">
            Official Final Score Breakdown (Lower is Better)
          </div>
          <ScoreRow label="Final Threat Level" value={`+${result.totalThreat}`} />
          <ScoreRow label="Dead Hero Threat Cost" value={`+${result.deadHeroThreat}`} />
          <ScoreRow label="Damage Tokens on Heroes" value={`+${result.heroDamage}`} />
          <ScoreRow
            label={`Completed Rounds (${result.completedRounds} × 10)`}
            value={`+${result.roundPenalty}`}
          />
          <ScoreRow
            label="Victory Display Points"
            value={`-${result.victoryPoints}`}
            highlight="text-emerald-400"
          />
          <div className="pt-3 mt-2 border-t border-slate-700 flex items-center justify-between text-base font-bold">
            <span className="font-display text-slate-100">Final Score</span>
            <span className="font-mono-num text-amber-400">{result.finalScore}</span>
          </div>
        </div>

        <div className="px-6 py-4 bg-[#0D111A] border-t border-slate-800 flex items-center gap-3">
          <button
            onClick={onReturnLobby}
            className="flex-1 py-2.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-xs font-semibold text-slate-200 flex items-center justify-center gap-1.5 cursor-pointer"
          >
            <Home className="w-3.5 h-3.5" />
            Lobby
          </button>
          <button
            onClick={onPlayAgain}
            className="flex-1 py-2.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-xs font-bold text-white flex items-center justify-center gap-1.5 cursor-pointer"
          >
            <RotateCcw className="w-3.5 h-3.5" />
            Play Again
          </button>
        </div>
      </div>
    </div>
  );
};

const ScoreRow: React.FC<{ label: string; value: string; highlight?: string }> = ({
  label,
  value,
  highlight = 'text-slate-200',
}) => (
  <div className="flex items-center justify-between">
    <span className="text-slate-400">{label}</span>
    <span className={`font-mono-num font-semibold ${highlight}`}>{value}</span>
  </div>
);
