import React from 'react';
import { Award, Flame, Trophy } from 'lucide-react';

export function LeaderboardPanel({ leaderboard, currentUserId }) {
  if (!leaderboard || leaderboard.length === 0) {
    return (
      <div className="flex flex-col items-center justify-center rounded-xl border border-dashed border-borderSubtle bg-surface/50 px-4 py-10 text-center">
        <Trophy className="mb-2 h-7 w-7 text-amber-400/50" />
        <p className="text-xs font-medium text-slate-300">No scores on the board yet</p>
        <p className="mt-1 text-[11px] text-slate-500">
          Make an over prediction — points update live after every over!
        </p>
      </div>
    );
  }

  return (
    <div className="space-y-2 max-h-[420px] overflow-y-auto pr-1">
      {leaderboard.map((entry) => {
        const isMe = currentUserId && entry.userId === currentUserId;
        const medal =
          entry.rank === 1
            ? 'bg-amber-500/20 text-amber-300 border-amber-500/40'
            : entry.rank === 2
            ? 'bg-slate-300/20 text-slate-200 border-slate-400/40'
            : entry.rank === 3
            ? 'bg-orange-500/20 text-orange-300 border-orange-500/40'
            : 'bg-elevated text-slate-400 border-borderSubtle';

        return (
          <div
            key={entry.userId}
            className={`flex items-center justify-between gap-2 rounded-xl border px-3 py-2.5 text-xs ${
              isMe ? 'border-emerald-500/50 bg-emerald-500/[0.08]' : 'border-borderSubtle bg-surface'
            }`}
          >
            <div className="flex items-center gap-2.5 min-w-0">
              <span
                className={`inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-lg border font-mono text-xs font-bold ${medal}`}
              >
                {entry.rank <= 3 ? <Award className="h-3.5 w-3.5" /> : entry.rank}
              </span>
              <div className="min-w-0">
                <div className="flex items-center gap-1.5">
                  <span className="truncate font-semibold text-white">
                    {entry.name} {isMe && <span className="text-[10px] text-emerald-400">(you)</span>}
                  </span>
                  {entry.currentStreak >= 2 && (
                    <span className="inline-flex items-center gap-0.5 rounded bg-orange-500/20 px-1 text-[9px] font-bold text-orange-300">
                      <Flame className="h-2.5 w-2.5" /> {entry.currentStreak}
                    </span>
                  )}
                </div>
                <div className="font-mono text-[10px] text-slate-400 tabular-nums">
                  {entry.exactHits} exact · {entry.adjacentHits} close · {entry.accuracy}% hit
                </div>
              </div>
            </div>
            <div className="text-right shrink-0">
              <div className="font-mono text-sm font-extrabold text-amber-300 tabular-nums">{entry.points}</div>
              <div className="text-[9px] uppercase tracking-wider text-slate-500">pts</div>
            </div>
          </div>
        );
      })}
    </div>
  );
}
