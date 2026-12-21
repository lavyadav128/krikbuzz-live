import React, { useState } from 'react';

export function ScorecardPanel({ snapshot }) {
  const [selectedInn, setSelectedInn] = useState(snapshot?.currentInnings || 1);

  if (!snapshot) return null;
  const inn1 = snapshot.scorecard.innings1;
  const inn2 = snapshot.scorecard.innings2;
  const hasInn2 = inn2.legalBalls > 0 || inn2.batters?.length > 0;
  const activeInn = selectedInn === 2 && hasInn2 ? inn2 : inn1;

  return (
    <div className="space-y-4">
      {/* Innings selector */}
      <div className="flex gap-2">
        <button
          type="button"
          onClick={() => setSelectedInn(1)}
          className={`flex-1 rounded-xl border px-3 py-2 text-left text-xs font-semibold transition ${
            (selectedInn === 1 || !hasInn2)
              ? 'border-emerald-500/50 bg-emerald-500/10 text-emerald-200'
              : 'border-borderSubtle bg-surface text-slate-400 hover:text-slate-200'
          }`}
        >
          <div>{snapshot.teams.teamA.shortName} · 1st Inn</div>
          <div className="mt-0.5 font-mono text-sm text-white tabular-nums">
            {inn1.runs}/{inn1.wickets} ({inn1.overs})
          </div>
        </button>

        <button
          type="button"
          disabled={!hasInn2}
          onClick={() => setSelectedInn(2)}
          className={`flex-1 rounded-xl border px-3 py-2 text-left text-xs font-semibold transition disabled:opacity-45 disabled:cursor-not-allowed ${
            selectedInn === 2 && hasInn2
              ? 'border-emerald-500/50 bg-emerald-500/10 text-emerald-200'
              : 'border-borderSubtle bg-surface text-slate-400 hover:text-slate-200'
          }`}
        >
          <div>{snapshot.teams.teamB.shortName} · 2nd Inn</div>
          <div className="mt-0.5 font-mono text-sm text-white tabular-nums">
            {hasInn2 ? `${inn2.runs}/${inn2.wickets} (${inn2.overs})` : 'Yet to bat'}
          </div>
        </button>
      </div>

      {/* Batting table */}
      <div className="overflow-hidden rounded-2xl border border-borderSubtle bg-surface">
        <div className="flex items-center justify-between border-b border-borderSubtle px-4 py-2.5">
          <h3 className="text-xs font-bold uppercase tracking-wider text-slate-300">Batting</h3>
          <span className="font-mono text-[11px] text-slate-400 tabular-nums">
            Extras: {activeInn.extras?.total || 0} (wd {activeInn.extras?.wides || 0}, nb {activeInn.extras?.noballs || 0}, b {activeInn.extras?.byes || 0}, lb {activeInn.extras?.legbyes || 0})
          </span>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead>
              <tr className="border-b border-borderSubtle/70 text-[10px] uppercase tracking-wider text-slate-500">
                <th className="px-4 py-2 font-semibold">Batter</th>
                <th className="px-2 py-2 text-right font-semibold">R</th>
                <th className="px-2 py-2 text-right font-semibold">B</th>
                <th className="px-2 py-2 text-right font-semibold">4s</th>
                <th className="px-2 py-2 text-right font-semibold">6s</th>
                <th className="px-4 py-2 text-right font-semibold">SR</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-borderSubtle/50">
              {activeInn.batters?.length > 0 ? (
                activeInn.batters.map((b) => (
                  <tr key={b.name} className="hover:bg-elevated/40">
                    <td className="px-4 py-2.5">
                      <div className="font-semibold text-slate-100">
                        {b.name} {!b.out && <span className="text-emerald-400">*</span>}
                      </div>
                      <div className="text-[10px] text-slate-400">{b.dismissal}</div>
                    </td>
                    <td className="px-2 py-2.5 text-right font-mono font-bold text-white tabular-nums">{b.runs}</td>
                    <td className="px-2 py-2.5 text-right font-mono text-slate-300 tabular-nums">{b.balls}</td>
                    <td className="px-2 py-2.5 text-right font-mono text-amber-300/90 tabular-nums">{b.fours}</td>
                    <td className="px-2 py-2.5 text-right font-mono text-emerald-300/90 tabular-nums">{b.sixes}</td>
                    <td className="px-4 py-2.5 text-right font-mono text-slate-300 tabular-nums">{b.strikeRate}</td>
                  </tr>
                ))
              ) : (
                <tr>
                  <td colSpan={6} className="px-4 py-6 text-center text-slate-500">
                    No batting records yet for this innings.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Bowling table */}
      <div className="overflow-hidden rounded-2xl border border-borderSubtle bg-surface">
        <div className="border-b border-borderSubtle px-4 py-2.5">
          <h3 className="text-xs font-bold uppercase tracking-wider text-slate-300">Bowling</h3>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead>
              <tr className="border-b border-borderSubtle/70 text-[10px] uppercase tracking-wider text-slate-500">
                <th className="px-4 py-2 font-semibold">Bowler</th>
                <th className="px-2 py-2 text-right font-semibold">O</th>
                <th className="px-2 py-2 text-right font-semibold">M</th>
                <th className="px-2 py-2 text-right font-semibold">R</th>
                <th className="px-2 py-2 text-right font-semibold">W</th>
                <th className="px-4 py-2 text-right font-semibold">Econ</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-borderSubtle/50">
              {activeInn.bowlers?.length > 0 ? (
                activeInn.bowlers.map((bw) => (
                  <tr key={bw.name} className="hover:bg-elevated/40">
                    <td className="px-4 py-2.5 font-semibold text-slate-100">{bw.name}</td>
                    <td className="px-2 py-2.5 text-right font-mono text-slate-300 tabular-nums">{bw.overs}</td>
                    <td className="px-2 py-2.5 text-right font-mono text-slate-400 tabular-nums">{bw.maidens}</td>
                    <td className="px-2 py-2.5 text-right font-mono text-slate-300 tabular-nums">{bw.runs}</td>
                    <td className="px-2 py-2.5 text-right font-mono font-bold text-rose-300 tabular-nums">{bw.wickets}</td>
                    <td className="px-4 py-2.5 text-right font-mono text-slate-300 tabular-nums">{bw.economy.toFixed(2)}</td>
                  </tr>
                ))
              ) : (
                <tr>
                  <td colSpan={6} className="px-4 py-6 text-center text-slate-500">
                    No bowling records yet for this innings.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Fall of wickets */}
      {activeInn.fallOfWickets?.length > 0 && (
        <div className="rounded-2xl border border-borderSubtle bg-surface p-4">
          <h3 className="mb-2 text-xs font-bold uppercase tracking-wider text-slate-300">Fall of Wickets</h3>
          <div className="flex flex-wrap gap-2">
            {activeInn.fallOfWickets.map((fw) => (
              <span
                key={fw.wicketNumber}
                className="rounded-lg border border-red-500/25 bg-red-500/10 px-2.5 py-1 text-[11px] text-red-200 tabular-nums"
              >
                <strong className="font-mono">{fw.score}</strong> {fw.batter} ({fw.over})
              </span>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
