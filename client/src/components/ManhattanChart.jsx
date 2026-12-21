import React from 'react';
import { BarChart3 } from 'lucide-react';

export function ManhattanChart({ snapshot }) {
  if (!snapshot) return null;

  const inn1Overs = snapshot.scorecard.innings1.oversBreakdown || [];
  const inn2Overs = snapshot.scorecard.innings2.oversBreakdown || [];
  const totalOvers = snapshot.totalOvers || 5;

  const allRuns = [...inn1Overs, ...inn2Overs].map((o) => o.runs);
  const maxRuns = Math.max(12, ...allRuns);

  const renderBars = (overs, color, teamLabel) => (
    <div className="rounded-2xl border border-borderSubtle bg-surface p-4">
      <div className="mb-3 flex items-center justify-between">
        <div className="flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-slate-300">
          <BarChart3 className="h-3.5 w-3.5 text-emerald-400" />
          <span>{teamLabel} — Runs per Over</span>
        </div>
        <span className="text-[10px] text-slate-500">Wickets shown as red dots</span>
      </div>

      <div className="grid gap-3" style={{ gridTemplateColumns: `repeat(${totalOvers}, minmax(0, 1fr))` }}>
        {Array.from({ length: totalOvers }).map((_, idx) => {
          const ovNum = idx + 1;
          const ov = overs.find((o) => o.over === ovNum);
          const heightPct = ov ? Math.max(8, Math.round((ov.runs / maxRuns) * 100)) : 4;

          return (
            <div key={ovNum} className="flex flex-col items-center">
              {/* Runs value */}
              <div className="mb-1 h-4 font-mono text-[11px] font-bold text-slate-200 tabular-nums">
                {ov ? ov.runs : ''}
              </div>

              {/* Bar area */}
              <div className="relative flex h-32 w-full items-end justify-center rounded-lg bg-elevated/50 px-1.5 pb-1">
                {/* Wicket dots */}
                {ov && ov.wickets > 0 && (
                  <div
                    className="absolute left-1/2 -translate-x-1/2 flex gap-0.5"
                    style={{ bottom: `calc(${heightPct}% + 6px)` }}
                  >
                    {Array.from({ length: ov.wickets }).map((__, wi) => (
                      <span
                        key={wi}
                        className="h-2.5 w-2.5 rounded-full bg-red-500 border border-red-200 shadow"
                        title={`${ov.wickets} wicket(s)`}
                      />
                    ))}
                  </div>
                )}

                <div
                  className="w-full max-w-[36px] rounded-t-md transition-all duration-500"
                  style={{
                    height: `${heightPct}%`,
                    backgroundColor: ov ? color : '#1E2A40',
                    opacity: ov ? 0.92 : 0.35,
                  }}
                />
              </div>

              {/* Label + Bucket pill */}
              <div className="mt-1.5 font-mono text-[10px] font-semibold text-slate-400">Ov {ovNum}</div>
              {ov && (
                <span className="mt-0.5 rounded bg-elevated px-1.5 py-0.5 font-mono text-[9px] font-semibold text-slate-300">
                  {ov.bucket}
                </span>
              )}
            </div>
          );
        })}
      </div>
    </div>
  );

  return (
    <div className="space-y-4">
      {renderBars(inn1Overs, snapshot.teams.teamA.color || '#0EA5E9', `${snapshot.teams.teamA.shortName} (1st Inn)`)}
      {(inn2Overs.length > 0 || snapshot.currentInnings === 2) &&
        renderBars(inn2Overs, snapshot.teams.teamB.color || '#EF4444', `${snapshot.teams.teamB.shortName} (2nd Inn)`)}
    </div>
  );
}
