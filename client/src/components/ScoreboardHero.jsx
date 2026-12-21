import React from 'react';
import { Flame, MapPin, Sparkles, Trophy, Zap } from 'lucide-react';
import { getBallBadgeClasses } from '../lib/ballStyle.js';

export function ScoreboardHero({ snapshot, inningsSummaries, flashEvent, cachedAt }) {
  if (!snapshot) return null;

  const { teams, scorecard, crease, winProbability, currentInnings, status, result, toss, venue, series, totalOvers, cycle } = snapshot;
  const active = scorecard.active;
  const inn1 = scorecard.innings1;
  const inn2 = scorecard.innings2;

  const battingTeamObj = active.battingTeam === teams.teamB.shortName ? teams.teamB : teams.teamA;
  const bowlingTeamObj = battingTeamObj.shortName === teams.teamA.shortName ? teams.teamB : teams.teamA;

  const probA = winProbability?.teamA ?? 50;
  const probB = winProbability?.teamB ?? 50;

  const activeBatter = active.batters?.find((b) => b.name === crease?.batter);
  const nonStrikerObj = active.batters?.find((b) => b.name === crease?.nonStriker);
  const activeBowler = active.bowlers?.find((bw) => bw.name === crease?.bowler);

  const flashClasses =
    flashEvent?.tone === 'wicket'
      ? 'border-red-500/70 bg-gradient-to-r from-red-600/25 via-red-500/15 to-transparent text-red-200'
      : flashEvent?.tone === 'six'
      ? 'border-emerald-500/70 bg-gradient-to-r from-emerald-600/25 via-emerald-500/15 to-transparent text-emerald-200'
      : 'border-amber-500/70 bg-gradient-to-r from-amber-600/25 via-amber-500/15 to-transparent text-amber-200';

  return (
    <section
      aria-label="Live scoreboard"
      className="relative overflow-hidden rounded-2xl border border-borderSubtle bg-gradient-to-br from-surface via-surface to-[#0B1220] shadow-xl shadow-black/40"
    >
      {/* Top ambient floodlight glow */}
      <div
        className="pointer-events-none absolute -top-20 right-0 h-44 w-72 rounded-full blur-3xl opacity-20"
        style={{ backgroundColor: battingTeamObj.color || '#10B981' }}
      />

      {/* Offline cache notice */}
      {cachedAt && (
        <div className="border-b border-amber-500/30 bg-amber-500/10 px-4 py-1.5 text-[11px] font-medium text-amber-300">
          Offline PWA mode — showing cached scorecard saved at {new Date(cachedAt).toLocaleTimeString()}
        </div>
      )}

      {/* Match meta strip */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-borderSubtle/70 px-4 py-2 text-[11px] text-slate-400">
        <div className="flex items-center gap-2 min-w-0">
          <span className="truncate font-semibold text-slate-200">{series}</span>
          <span className="hidden sm:inline text-slate-600">•</span>
          <span className="hidden sm:inline-flex items-center gap-1 truncate">
            <MapPin className="h-3 w-3" /> {venue}
          </span>
        </div>
        <div className="flex items-center gap-2">
          <span className="rounded-md bg-elevated px-2 py-0.5 font-mono text-[10px] font-semibold text-slate-300">
            {totalOvers} overs · Cycle #{cycle}
          </span>
          {status === 'completed' ? (
            <span className="rounded-md bg-amber-500/20 px-2 py-0.5 text-[10px] font-bold uppercase text-amber-300">
              Result
            </span>
          ) : (
            <span className="inline-flex items-center gap-1 rounded-md bg-emerald-500/15 px-2 py-0.5 text-[10px] font-bold uppercase text-emerald-300">
              <span className="h-1.5 w-1.5 rounded-full bg-emerald-400 animate-pulse-live" />
              Inn {currentInnings} Live
            </span>
          )}
        </div>
      </div>

      {/* Event flash banner */}
      {flashEvent && (
        <div
          key={flashEvent.seq}
          className={`mx-4 mt-3 flex items-center justify-between rounded-xl border px-3.5 py-2 animate-flash-pop ${flashClasses}`}
          role="status"
        >
          <div className="flex items-center gap-2">
            <Zap className="h-4 w-4 shrink-0" />
            <span className="text-sm font-black tracking-wide">{flashEvent.text}</span>
          </div>
          <span className="text-xs font-medium opacity-90">{flashEvent.sub}</span>
        </div>
      )}

      {/* Main score area */}
      <div className="px-4 py-4 sm:px-5 sm:py-5">
        <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
          <div>
            {/* Batting team badge */}
            <div className="mb-1.5 flex items-center gap-2">
              <span
                className="inline-flex h-6 w-6 items-center justify-center rounded-md text-[10px] font-black text-white shadow"
                style={{ backgroundColor: battingTeamObj.color }}
              >
                {battingTeamObj.shortName.slice(0, 2)}
              </span>
              <span className="text-sm font-semibold text-slate-200 sm:text-base">
                {battingTeamObj.name}
              </span>
              <span className="text-xs text-slate-500">vs {bowlingTeamObj.shortName}</span>
            </div>

            {/* Huge Score */}
            <div className="flex items-baseline gap-3">
              <div className="font-mono text-4xl font-extrabold tracking-tight text-white tabular-nums sm:text-5xl">
                {active.runs}
                <span className="text-slate-500">/</span>
                {active.wickets}
              </div>
              <div className="font-mono text-lg font-semibold text-slate-300 tabular-nums sm:text-xl">
                ({active.overs}
                <span className="text-xs font-normal text-slate-500"> / {totalOvers}</span>)
              </div>
            </div>

            {/* Previous innings reference */}
            {currentInnings === 2 && (
              <p className="mt-1 font-mono text-xs text-slate-400 tabular-nums">
                {teams.teamA.shortName}: <span className="text-slate-200">{inn1.runs}/{inn1.wickets}</span> ({inn1.overs})
                {inn2.target ? ` · Target ${inn2.target}` : ''}
              </p>
            )}
          </div>

          {/* Right rates & equation */}
          <div className="flex flex-wrap gap-2 sm:flex-col sm:items-end">
            <div className="flex items-center gap-2">
              <div className="rounded-lg border border-borderSubtle bg-elevated/80 px-2.5 py-1.5 text-center">
                <div className="text-[9px] font-semibold uppercase tracking-wider text-slate-400">CRR</div>
                <div className="font-mono text-sm font-bold text-emerald-400 tabular-nums">{active.runRate.toFixed(2)}</div>
              </div>
              {currentInnings === 2 && inn2.requiredRunRate !== null && status !== 'completed' && (
                <div className="rounded-lg border border-amber-500/30 bg-amber-500/10 px-2.5 py-1.5 text-center">
                  <div className="text-[9px] font-semibold uppercase tracking-wider text-amber-300/80">RRR</div>
                  <div className="font-mono text-sm font-bold text-amber-300 tabular-nums">
                    {inn2.requiredRunRate.toFixed(2)}
                  </div>
                </div>
              )}
              <div className="rounded-lg border border-borderSubtle bg-elevated/80 px-2.5 py-1.5 text-center">
                <div className="text-[9px] font-semibold uppercase tracking-wider text-slate-400">EXT</div>
                <div className="font-mono text-sm font-bold text-slate-200 tabular-nums">{active.extras?.total || 0}</div>
              </div>
            </div>

            {status === 'completed' && result ? (
              <div className="inline-flex items-center gap-1.5 rounded-lg border border-amber-500/40 bg-amber-500/15 px-3 py-1 text-xs font-semibold text-amber-200">
                <Trophy className="h-3.5 w-3.5" />
                <span>{result} (Next cycle starts shortly)</span>
              </div>
            ) : currentInnings === 2 && inn2.target ? (
              <div className="text-xs font-semibold text-amber-300 tabular-nums">
                Need <span className="font-mono">{inn2.requiredRuns}</span> off{' '}
                <span className="font-mono">{inn2.ballsRemaining}</span> balls
              </div>
            ) : (
              <div className="text-[11px] text-slate-400">{toss}</div>
            )}
          </div>
        </div>

        {/* Active crease & current over */}
        <div className="mt-4 grid gap-3 border-t border-borderSubtle/70 pt-3.5 sm:grid-cols-12">
          {/* Batters & bowler */}
          <div className="grid grid-cols-1 gap-2 sm:col-span-7 sm:grid-cols-3 text-xs">
            <div className="rounded-xl border border-emerald-500/20 bg-elevated/60 px-2.5 py-2">
              <div className="flex items-center justify-between text-[10px] text-emerald-400 font-semibold uppercase">
                <span>On strike</span>
                <Flame className="h-3 w-3" />
              </div>
              <div className="mt-0.5 truncate font-semibold text-white">
                {activeBatter?.name || crease?.batter || '—'}
              </div>
              <div className="font-mono text-[11px] text-slate-300 tabular-nums">
                {activeBatter ? `${activeBatter.runs} (${activeBatter.balls}) · SR ${activeBatter.strikeRate}` : '0 (0)'}
              </div>
            </div>

            <div className="rounded-xl border border-borderSubtle bg-elevated/50 px-2.5 py-2">
              <div className="text-[10px] text-slate-400 font-semibold uppercase">Non-striker</div>
              <div className="mt-0.5 truncate font-medium text-slate-200">
                {nonStrikerObj?.name || crease?.nonStriker || '—'}
              </div>
              <div className="font-mono text-[11px] text-slate-400 tabular-nums">
                {nonStrikerObj ? `${nonStrikerObj.runs} (${nonStrikerObj.balls}) · SR ${nonStrikerObj.strikeRate}` : '0 (0)'}
              </div>
            </div>

            <div className="rounded-xl border border-borderSubtle bg-elevated/50 px-2.5 py-2">
              <div className="text-[10px] text-sky-400 font-semibold uppercase">Bowler</div>
              <div className="mt-0.5 truncate font-medium text-slate-200">
                {activeBowler?.name || crease?.bowler || '—'}
              </div>
              <div className="font-mono text-[11px] text-slate-300 tabular-nums">
                {activeBowler ? `${activeBowler.wickets}/${activeBowler.runs} (${activeBowler.overs})` : '0/0 (0.0)'}
              </div>
            </div>
          </div>

          {/* Current over chips */}
          <div className="flex flex-col justify-center rounded-xl border border-borderSubtle bg-elevated/40 px-3 py-2 sm:col-span-5">
            <div className="mb-1.5 flex items-center justify-between text-[10px] font-semibold uppercase tracking-wider text-slate-400">
              <span>This Over</span>
              <span className="font-mono text-slate-500">
                P&apos;ship {active.currentPartnership?.runs || 0} ({active.currentPartnership?.balls || 0})
              </span>
            </div>
            <div className="flex flex-wrap items-center gap-1.5 min-h-[28px]">
              {active.currentOverChips?.length > 0 ? (
                active.currentOverChips.map((chip, idx) => (
                  <span
                    key={`${chip}-${idx}`}
                    className={`inline-flex h-7 min-w-[28px] items-center justify-center rounded-full px-1.5 font-mono text-[11px] font-bold ${getBallBadgeClasses(
                      chip,
                      chip === 'W',
                      chip === '6' ? 6 : chip === '4' ? 4 : 0
                    )}`}
                  >
                    {chip}
                  </span>
                ))
              ) : (
                <span className="text-xs text-slate-500">Waiting for first delivery…</span>
              )}
            </div>
          </div>
        </div>

        {/* Win probability meter */}
        <div className="mt-3.5">
          <div className="mb-1 flex items-center justify-between text-[10px] font-semibold">
            <span style={{ color: teams.teamA.color }}>
              {teams.teamA.shortName} {probA}%
            </span>
            <span className="uppercase tracking-wider text-slate-500">Win Probability · Estimate</span>
            <span style={{ color: teams.teamB.color }}>
              {teams.teamB.shortName} {probB}%
            </span>
          </div>
          <div className="flex h-2 w-full overflow-hidden rounded-full bg-slate-800">
            <div
              className="h-full transition-all duration-700"
              style={{ width: `${probA}%`, backgroundColor: teams.teamA.color }}
            />
            <div
              className="h-full transition-all duration-700"
              style={{ width: `${probB}%`, backgroundColor: teams.teamB.color }}
            />
          </div>
        </div>

        {/* G2: AI Innings Summary Cards (compact horizontal layout on desktop) */}
        {inningsSummaries?.length > 0 && (
          <div className="mt-3 grid gap-2 sm:grid-cols-2">
            {inningsSummaries.map((sum) => (
              <div
                key={sum.innings}
                className={`rounded-xl border border-violet-500/30 bg-gradient-to-r from-violet-500/10 via-surface to-surface px-3 py-2 animate-slide-in ${
                  inningsSummaries.length === 1 ? 'sm:col-span-2' : ''
                }`}
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-1.5 text-[11px] font-bold text-violet-300">
                    <Sparkles className="h-3 w-3 shrink-0" />
                    <span>Inn {sum.innings} AI Summary — {sum.battingTeam} {sum.score}</span>
                    <span className="hidden md:inline font-medium text-slate-300">· {sum.headline}</span>
                  </div>
                  <span className="rounded bg-violet-500/20 px-1.5 py-0.5 text-[9px] font-semibold uppercase text-violet-300">
                    {sum.source === 'ai' ? 'AI' : 'Grounded'}
                  </span>
                </div>
                <ul className="mt-1 grid gap-x-4 gap-y-0.5 text-[10.5px] text-slate-300 md:grid-cols-3">
                  {sum.highlights?.map((h, i) => (
                    <li key={i} className="flex items-start gap-1.5">
                      <span className="mt-1.5 h-1 w-1 shrink-0 rounded-full bg-violet-400" />
                      <span>{h}</span>
                    </li>
                  ))}
                </ul>
              </div>
            ))}
          </div>
        )}
      </div>
    </section>
  );
}
