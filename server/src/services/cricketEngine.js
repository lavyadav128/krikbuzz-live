/**
 * Pure cricket scoring engine — zero DB dependencies so it is 100% unit-testable.
 * Handles legal balls vs extras (wide/noball do NOT increment legal ball count),
 * overs formatting, run rate, strike rotation, batter/bowler stats, partnerships,
 * fall of wickets, Manhattan over breakdown, and prediction bucket scoring.
 */

export const BUCKETS = ['0-5', '6-10', '11+'];

/**
 * Format completed overs and legal balls in current over as "O.B" (e.g. 27 -> "4.3").
 */
export function formatOvers(legalBalls) {
  const safe = Math.max(0, Math.floor(Number(legalBalls) || 0));
  const completed = Math.floor(safe / 6);
  const rem = safe % 6;
  return `${completed}.${rem}`;
}

/**
 * Compute run rate rounded to 2 decimals. Returns 0 when legalBalls is 0.
 */
export function computeRunRate(runs, legalBalls) {
  if (!legalBalls || legalBalls <= 0) return 0;
  return Math.round(((runs * 6) / legalBalls) * 100) / 100;
}

/**
 * Map actual runs scored in an over to the prediction bucket.
 */
export function runsToBucket(runs) {
  if (runs <= 5) return '0-5';
  if (runs <= 10) return '6-10';
  return '11+';
}

/**
 * Score a prediction against actual runs in an over.
 * Exact bucket: 10 pts | Adjacent bucket: 3 pts | Opposite: 0 pts.
 */
export function scorePredictionBucket(predictedBucket, actualRuns) {
  const actualBucket = runsToBucket(actualRuns);
  const predIdx = BUCKETS.indexOf(predictedBucket);
  const actualIdx = BUCKETS.indexOf(actualBucket);
  if (predIdx === -1 || actualIdx === -1) {
    return { actualBucket, points: 0, outcome: 'miss' };
  }
  const diff = Math.abs(predIdx - actualIdx);
  if (diff === 0) return { actualBucket, points: 10, outcome: 'exact' };
  if (diff === 1) return { actualBucket, points: 3, outcome: 'adjacent' };
  return { actualBucket, points: 0, outcome: 'miss' };
}

/**
 * Check if a prediction for (innings, over) is allowed given the current match state.
 * Predictions are locked the moment the target over starts (i.e. at least 1 ball bowled in it,
 * or once the match moves past it).
 */
export function isPredictionAllowed({ currentInnings, currentLegalBalls, totalOvers, matchStatus }, targetInnings, targetOver) {
  if (matchStatus === 'completed') {
    return { allowed: false, reason: 'Match is completed. Wait for the next cycle to begin.' };
  }
  if (targetInnings !== 1 && targetInnings !== 2) {
    return { allowed: false, reason: 'Innings must be 1 or 2.' };
  }
  if (!Number.isInteger(targetOver) || targetOver < 1 || targetOver > totalOvers) {
    return { allowed: false, reason: `Over must be an integer between 1 and ${totalOvers}.` };
  }
  if (targetInnings < currentInnings) {
    return { allowed: false, reason: `Innings ${targetInnings} has already finished.` };
  }
  if (targetInnings === currentInnings) {
    // Current over already started if currentLegalBalls > 0 and we haven't just completed an over
    const completedOvers = Math.floor(currentLegalBalls / 6);
    const nextUnstartedOver = completedOvers + 1;
    // Wait: if a wide/noball was already bowled as the first delivery of over (completedOvers+1),
    // the caller passes `overInProgress` flag to lock it too!
    if (targetOver < nextUnstartedOver) {
      return { allowed: false, reason: `Over ${targetOver} has already started and is locked.` };
    }
  }
  return { allowed: true };
}

/**
 * Check prediction lock accurately using raw balls of the target over as well.
 * A prediction for (innings, over) is locked if ANY ball (even a wide/noball) has been bowled in that over,
 * or if the match has moved past it.
 */
export function canPredictOver({ currentInnings, matchStatus, totalOvers, ballsInCurrentCycle }, targetInnings, targetOver) {
  if (matchStatus === 'completed') {
    return { allowed: false, reason: 'Match is completed. Next cycle starts shortly.' };
  }
  if (![1, 2].includes(targetInnings)) {
    return { allowed: false, reason: 'Innings must be 1 or 2.' };
  }
  if (!Number.isInteger(targetOver) || targetOver < 1 || targetOver > totalOvers) {
    return { allowed: false, reason: `Over must be between 1 and ${totalOvers}.` };
  }
  if (targetInnings < currentInnings) {
    return { allowed: false, reason: `Innings ${targetInnings} is already closed.` };
  }
  const hasBallInTarget = ballsInCurrentCycle.some(
    (b) => b.innings === targetInnings && b.over === targetOver
  );
  if (hasBallInTarget) {
    return { allowed: false, reason: `Over ${targetOver} has already started — predictions are locked.` };
  }
  // Also reject past overs in the same innings (defensive)
  const maxOverBowled = ballsInCurrentCycle
    .filter((b) => b.innings === targetInnings)
    .reduce((m, b) => Math.max(m, b.over), 0);
  if (targetOver <= maxOverBowled) {
    return { allowed: false, reason: `Over ${targetOver} is already locked.` };
  }
  return { allowed: true };
}

/**
 * Compute full innings scorecard purely from ordered balls array of that innings.
 */
export function computeInningsScorecard(balls, { battingTeam, bowlingTeam, totalOvers = 5, target = null } = {}) {
  let runs = 0;
  let wickets = 0;
  let legalBalls = 0;
  let fours = 0;
  let sixes = 0;
  const extras = { total: 0, wides: 0, noballs: 0, byes: 0, legbyes: 0 };

  const battersMap = new Map();
  const bowlersMap = new Map();
  const fallOfWickets = [];
  const oversMap = new Map();

  let currentPartnerRuns = 0;
  let currentPartnerBalls = 0;

  const ensureBatter = (name) => {
    if (!battersMap.has(name)) {
      battersMap.set(name, {
        name,
        runs: 0,
        balls: 0,
        fours: 0,
        sixes: 0,
        strikeRate: 0,
        out: false,
        dismissal: 'not out',
      });
    }
    return battersMap.get(name);
  };

  const ensureBowler = (name) => {
    if (!bowlersMap.has(name)) {
      bowlersMap.set(name, {
        name,
        legalBalls: 0,
        overs: '0.0',
        maidens: 0,
        runs: 0,
        wickets: 0,
        economy: 0,
        dots: 0,
        wides: 0,
        noballs: 0,
      });
    }
    return bowlersMap.get(name);
  };

  const sorted = [...balls].sort((a, b) => a.seq - b.seq);

  for (const ball of sorted) {
    runs += ball.totalRuns;
    const isLegal = ball.isLegal !== false && ball.extraType !== 'wide' && ball.extraType !== 'noball';
    if (isLegal) legalBalls += 1;

    if (ball.runsOffBat === 4) fours += 1;
    if (ball.runsOffBat === 6) sixes += 1;

    if (ball.extras > 0) {
      extras.total += ball.extras;
      if (ball.extraType === 'wide') extras.wides += ball.extras;
      else if (ball.extraType === 'noball') extras.noballs += ball.extras;
      else if (ball.extraType === 'bye') extras.byes += ball.extras;
      else if (ball.extraType === 'legbye') extras.legbyes += ball.extras;
    }

    // Batter stats (wide doesn't count as ball faced)
    const batter = ensureBatter(ball.batter);
    ensureBatter(ball.nonStriker);
    if (ball.extraType !== 'wide') {
      batter.balls += 1;
    }
    batter.runs += ball.runsOffBat || 0;
    if (ball.runsOffBat === 4) batter.fours += 1;
    if (ball.runsOffBat === 6) batter.sixes += 1;

    // Partnership
    currentPartnerRuns += ball.totalRuns;
    if (isLegal) currentPartnerBalls += 1;

    // Bowler stats (byes/legbyes don't count against bowler runs)
    const bowler = ensureBowler(ball.bowler);
    if (isLegal) bowler.legalBalls += 1;
    const bowlerRuns = ball.extraType === 'bye' || ball.extraType === 'legbye' ? 0 : ball.totalRuns;
    bowler.runs += bowlerRuns;
    if (ball.totalRuns === 0 && isLegal) bowler.dots += 1;
    if (ball.extraType === 'wide') bowler.wides += ball.extras;
    if (ball.extraType === 'noball') bowler.noballs += 1;

    // Over breakdown (Manhattan)
    if (!oversMap.has(ball.over)) {
      oversMap.set(ball.over, {
        over: ball.over,
        runs: 0,
        wickets: 0,
        legalBalls: 0,
        bowler: ball.bowler,
        bowlerRuns: 0,
        chips: [],
        bucket: '0-5',
      });
    }
    const ov = oversMap.get(ball.over);
    ov.runs += ball.totalRuns;
    ov.bowlerRuns += bowlerRuns;
    if (isLegal) ov.legalBalls += 1;
    ov.chips.push(ball.eventLabel);

    // Wicket
    if (ball.isWicket) {
      wickets += 1;
      ov.wickets += 1;
      const outName = ball.dismissedBatter || ball.batter;
      const outBatter = ensureBatter(outName);
      outBatter.out = true;
      const wType = ball.wicketType || 'caught';
      if (wType === 'bowled') outBatter.dismissal = `b ${ball.bowler}`;
      else if (wType === 'lbw') outBatter.dismissal = `lbw b ${ball.bowler}`;
      else if (wType === 'caught') outBatter.dismissal = `c ${ball.fielder || 'sub'} b ${ball.bowler}`;
      else if (wType === 'stumped') outBatter.dismissal = `st ${ball.fielder || 'wk'} b ${ball.bowler}`;
      else if (wType === 'run out') outBatter.dismissal = `run out (${ball.fielder || 'sub'})`;
      else outBatter.dismissal = `${wType} b ${ball.bowler}`;

      if (wType !== 'run out') bowler.wickets += 1;

      fallOfWickets.push({
        wicketNumber: wickets,
        batter: outName,
        score: `${runs}/${wickets}`,
        over: formatOvers(legalBalls),
        dismissal: outBatter.dismissal,
      });
      currentPartnerRuns = 0;
      currentPartnerBalls = 0;
    }
  }

  // Finalize maidens per over
  for (const ov of oversMap.values()) {
    ov.bucket = runsToBucket(ov.runs);
    if (ov.legalBalls === 6 && ov.bowlerRuns === 0) {
      const b = bowlersMap.get(ov.bowler);
      if (b) b.maidens += 1;
    }
  }

  const batters = [...battersMap.values()].map((b) => ({
    ...b,
    strikeRate: b.balls > 0 ? Math.round((b.runs / b.balls) * 1000) / 10 : 0,
  }));

  const bowlers = [...bowlersMap.values()].map((bw) => ({
    ...bw,
    overs: formatOvers(bw.legalBalls),
    economy: computeRunRate(bw.runs, bw.legalBalls),
  }));

  const overs = [...oversMap.values()].sort((a, b) => a.over - b.over);
  const runRate = computeRunRate(runs, legalBalls);
  const totalBalls = totalOvers * 6;
  const ballsRemaining = target !== null ? Math.max(0, totalBalls - legalBalls) : null;
  const requiredRuns = target !== null ? Math.max(0, target - runs) : null;
  const requiredRunRate =
    target !== null && ballsRemaining > 0 && requiredRuns > 0
      ? Math.round(((requiredRuns * 6) / ballsRemaining) * 100) / 100
      : target !== null && requiredRuns === 0
      ? 0
      : null;

  const lastBall = sorted[sorted.length - 1] || null;
  const currentOverChips = lastBall ? (oversMap.get(lastBall.over)?.chips || []) : [];

  const topScorer = [...batters].sort((a, b) => b.runs - a.runs || a.balls - b.balls)[0] || null;
  const topWicketTaker =
    [...bowlers].sort((a, b) => b.wickets - a.wickets || a.runs - b.runs)[0] || null;

  return {
    battingTeam: battingTeam || lastBall?.battingTeam || '',
    bowlingTeam: bowlingTeam || lastBall?.bowlingTeam || '',
    runs,
    wickets,
    legalBalls,
    overs: formatOvers(legalBalls),
    runRate,
    fours,
    sixes,
    extras,
    target,
    requiredRuns,
    ballsRemaining,
    requiredRunRate,
    batters,
    bowlers,
    fallOfWickets,
    oversBreakdown: overs,
    currentOverChips,
    currentPartnership: { runs: currentPartnerRuns, balls: currentPartnerBalls },
    topScorer,
    topWicketTaker,
  };
}

/**
 * Determine active striker, non-striker, and bowler for the next ball of an innings.
 */
export function buildFullMatchSnapshot(match, balls) {
  const cycleBalls = balls
    .filter((b) => b.cycle === match.cycle)
    .sort((a, b) => a.seq - b.seq);

  const inn1Balls = cycleBalls.filter((b) => b.innings === 1);
  const inn2Balls = cycleBalls.filter((b) => b.innings === 2);

  const inn1 = computeInningsScorecard(inn1Balls, {
    battingTeam: match.teams.teamA.shortName,
    bowlingTeam: match.teams.teamB.shortName,
    totalOvers: match.totalOvers,
    target: null,
  });

  const target = inn2Balls.length > 0 || match.currentInnings === 2 ? inn1.runs + 1 : null;
  const inn2 = computeInningsScorecard(inn2Balls, {
    battingTeam: match.teams.teamB.shortName,
    bowlingTeam: match.teams.teamA.shortName,
    totalOvers: match.totalOvers,
    target,
  });

  const activeInnings = match.currentInnings === 2 ? inn2 : inn1;
  const activeBalls = match.currentInnings === 2 ? inn2Balls : inn1Balls;
  const lastBall = activeBalls[activeBalls.length - 1] || null;

  // Next over available for prediction (first unstarted over)
  const lastOverNum = lastBall ? lastBall.over : 0;
  const nextPredictableOver =
    match.status === 'completed'
      ? null
      : lastOverNum + 1 <= match.totalOvers
      ? lastOverNum + 1
      : match.currentInnings === 1
      ? null
      : null;

  // Build crease state (current striker, non-striker, bowler)
  const activeStriker = lastBall && !lastBall.isInningsEnd ? {
    batter: lastBall.batter,
    nonStriker: lastBall.nonStriker,
    bowler: lastBall.bowler,
  } : null;

  // Overall win probability heuristic (purely derived from live score state, labeled "Model Estimate")
  let winProbTeamA = 50;
  let winProbTeamB = 50;
  if (match.currentInnings === 1) {
    const par = match.totalOvers * 9.5;
    const projected = activeInnings.legalBalls > 0 ? activeInnings.runRate * match.totalOvers : par;
    const wicketPenalty = activeInnings.wickets * 4;
    const diff = projected - par - wicketPenalty;
    winProbTeamA = Math.max(15, Math.min(85, Math.round(50 + diff * 1.1)));
    winProbTeamB = 100 - winProbTeamA;
  } else if (match.status === 'completed') {
    if (inn2.runs >= target) {
      winProbTeamA = 0;
      winProbTeamB = 100;
    } else if (inn2.runs === target - 1) {
      winProbTeamA = 50;
      winProbTeamB = 50;
    } else {
      winProbTeamA = 100;
      winProbTeamB = 0;
    }
  } else if (target !== null) {
    const req = Math.max(0, target - inn2.runs);
    const ballsLeft = Math.max(0, match.totalOvers * 6 - inn2.legalBalls);
    const wicketsLeft = Math.max(0, 10 - inn2.wickets);
    if (req <= 0) {
      winProbTeamB = 100;
      winProbTeamA = 0;
    } else if (ballsLeft === 0 || wicketsLeft === 0) {
      winProbTeamB = 0;
      winProbTeamA = 100;
    } else {
      const rrr = (req * 6) / ballsLeft;
      const resourceFactor = (wicketsLeft / 10) * 18;
      const pressure = (rrr - 9.5) * 6.5 - resourceFactor + 10;
      winProbTeamB = Math.max(5, Math.min(95, Math.round(50 - pressure)));
      winProbTeamA = 100 - winProbTeamB;
    }
  }

  return {
    matchId: match.matchId,
    title: match.title,
    series: match.series,
    venue: match.venue,
    format: match.format,
    totalOvers: match.totalOvers,
    status: match.status,
    cycle: match.cycle,
    lastSeq: match.lastSeq,
    currentInnings: match.currentInnings,
    toss: match.toss,
    result: match.result,
    teams: {
      teamA: { code: match.teams.teamA.code, name: match.teams.teamA.name, shortName: match.teams.teamA.shortName, color: match.teams.teamA.color },
      teamB: { code: match.teams.teamB.code, name: match.teams.teamB.name, shortName: match.teams.teamB.shortName, color: match.teams.teamB.color },
    },
    scorecard: {
      innings1: inn1,
      innings2: inn2,
      active: activeInnings,
    },
    crease: activeStriker,
    winProbability: {
      [match.teams.teamA.shortName]: winProbTeamA,
      [match.teams.teamB.shortName]: winProbTeamB,
      teamA: winProbTeamA,
      teamB: winProbTeamB,
    },
    predictable: {
      innings: match.currentInnings,
      nextOver: nextPredictableOver,
      canAlsoPredictInnings2Over1: match.currentInnings === 1 && match.status !== 'completed',
    },
    inningsSummaries: match.inningsSummaries || [],
    lastBall,
    recentBalls: [...cycleBalls].slice(-30).reverse(),
  };
}
