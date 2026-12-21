import React from 'react';
import { Sparkles } from 'lucide-react';
import { getBallBadgeClasses } from '../lib/ballStyle.js';

export function BallFeed({ balls }) {
  if (!balls || balls.length === 0) {
    return (
      <div className="flex flex-col items-center justify-center rounded-2xl border border-dashed border-borderSubtle bg-surface/50 px-6 py-12 text-center">
        <div className="mb-2 h-8 w-8 rounded-full border-2 border-emerald-500/30 border-t-emerald-400 animate-spin" />
        <p className="text-sm font-medium text-slate-300">Waiting for the next delivery…</p>
        <p className="mt-1 text-xs text-slate-500">Live balls stream here every 2.5 seconds via WebSocket.</p>
      </div>
    );
  }

  return (
    <div className="space-y-2" role="log" aria-label="Ball by ball commentary">
      {balls.map((ball, idx) => {
        const isFresh = idx === 0;
        const badgeClass = getBallBadgeClasses(ball.eventLabel, ball.isWicket, ball.runsOffBat);

        return (
          <article
            key={ball.seq}
            className={`rounded-xl border px-3.5 py-2.5 transition ${
              isFresh
                ? 'border-emerald-500/40 bg-emerald-500/[0.04] animate-slide-in'
                : 'border-borderSubtle bg-surface/80 hover:border-slate-700'
            }`}
          >
            <div className="flex items-start gap-3">
              {/* Over + Ball Badge */}
              <div className="flex flex-col items-center shrink-0 w-11">
                <span className="font-mono text-[11px] font-semibold text-slate-400 tabular-nums">
                  {ball.overLabel}
                </span>
                <span
                  className={`mt-1 inline-flex h-7 min-w-[30px] items-center justify-center rounded-full px-1.5 font-mono text-[11px] font-bold ${badgeClass}`}
                >
                  {ball.eventLabel}
                </span>
              </div>

              {/* Commentary body */}
              <div className="min-w-0 flex-1">
                <div className="flex flex-wrap items-center justify-between gap-1 text-[11px]">
                  <span className="font-semibold text-slate-200">
                    {ball.bowler} <span className="text-slate-500 font-normal">to</span> {ball.batter}
                  </span>
                  <div className="flex items-center gap-1.5">
                    <span className="font-mono text-[10px] text-slate-400 tabular-nums">
                      {ball.battingTeam} {ball.scoreAfter?.runs}/{ball.scoreAfter?.wickets}
                    </span>
                    <span className="rounded bg-elevated px-1.5 py-0.5 font-mono text-[9px] text-slate-500 tabular-nums">
                      seq {ball.seq}
                    </span>
                  </div>
                </div>

                <p className="mt-1 text-[13px] leading-snug text-slate-300">
                  {ball.commentary ? (
                    ball.commentary
                  ) : (
                    <span className="inline-flex items-center gap-1.5 text-slate-500 italic">
                      <Sparkles className="h-3 w-3 animate-pulse text-violet-400" />
                      Generating grounded AI commentary…
                    </span>
                  )}
                </p>

                {ball.commentary && (
                  <div className="mt-1.5 flex flex-wrap items-center gap-2 text-[10px]">
                    <span
                      className={`inline-flex items-center gap-1 rounded-full px-1.5 py-0.5 font-medium ${
                        ball.commentarySource === 'ai'
                          ? 'bg-violet-500/15 text-violet-300'
                          : 'bg-slate-800 text-slate-400'
                      }`}
                    >
                      <Sparkles className="h-2.5 w-2.5" />
                      {ball.commentarySource === 'ai' ? 'AI Grounded' : 'Live Feed'}
                    </span>
                    {ball.isOverEnd && (
                      <span className="rounded-full bg-amber-500/15 px-2 py-0.5 font-semibold text-amber-300">
                        End of Over {ball.over}
                      </span>
                    )}
                    {ball.isInningsEnd && !ball.isMatchEnd && (
                      <span className="rounded-full bg-sky-500/15 px-2 py-0.5 font-semibold text-sky-300">
                        Innings Break
                      </span>
                    )}
                    {ball.isMatchEnd && (
                      <span className="rounded-full bg-emerald-500/20 px-2 py-0.5 font-semibold text-emerald-300">
                        Match Complete
                      </span>
                    )}
                  </div>
                )}
              </div>
            </div>
          </article>
        );
      })}
    </div>
  );
}
