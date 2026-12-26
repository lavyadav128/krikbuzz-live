import { Match } from '../models/Match.js';
import { Ball } from '../models/Ball.js';
import { config } from '../config.js';
import { DEMO_TEAMS, pickBowlerOrder } from './teams.js';
import { computeInningsScorecard, computeRunRate, formatOvers } from './cricketEngine.js';
import { broadcastMatchEvent, formatBallPayload, getConnectedStats } from '../ws/hub.js';
import { generateBallCommentary, generateInningsSummary, buildDeterministicCommentary } from './ai.js';
import { scoreOverPredictions, getLeaderboard } from './predictionService.js';
import { sendWicketPushNotification } from './push.js';

// Weighted delivery outcomes that produce thrilling T5 cricket!
const OUTCOME_WEIGHTS = [
  { type: 'dot', weight: 22 },
  { type: '1', weight: 26 },
  { type: '2', weight: 12 },
  { type: '3', weight: 2 },
  { type: '4', weight: 16 },
  { type: '6', weight: 9 },
  { type: 'wicket', weight: 6 },
  { type: 'wide', weight: 3 },
  { type: 'noball', weight: 2 },
  { type: 'legbye', weight: 1.5 },
  { type: 'bye', weight: 0.5 },
];

const WICKET_TYPES = ['caught', 'caught', 'bowled', 'lbw', 'caught', 'run out', 'stumped'];

function rollRandomOutcome() {
  const total = OUTCOME_WEIGHTS.reduce((s, o) => s + o.weight, 0);
  let r = Math.random() * total;
  for (const o of OUTCOME_WEIGHTS) {
    r -= o.weight;
    if (r <= 0) return o.type;
  }
  return '1';
}

function buildDeliveryFromOutcome(outcome) {
  switch (outcome) {
    case 'dot':
    case '0':
      return { runsOffBat: 0, extras: 0, extraType: 'none', isLegal: true, isWicket: false, eventLabel: '0' };
    case '1':
      return { runsOffBat: 1, extras: 0, extraType: 'none', isLegal: true, isWicket: false, eventLabel: '1' };
    case '2':
      return { runsOffBat: 2, extras: 0, extraType: 'none', isLegal: true, isWicket: false, eventLabel: '2' };
    case '3':
      return { runsOffBat: 3, extras: 0, extraType: 'none', isLegal: true, isWicket: false, eventLabel: '3' };
    case '4':
      return { runsOffBat: 4, extras: 0, extraType: 'none', isLegal: true, isWicket: false, eventLabel: '4' };
    case '6':
      return { runsOffBat: 6, extras: 0, extraType: 'none', isLegal: true, isWicket: false, eventLabel: '6' };
    case 'wide':
      return { runsOffBat: 0, extras: 1, extraType: 'wide', isLegal: false, isWicket: false, eventLabel: 'WD' };
    case 'noball': {
      const nbBat = Math.random() < 0.35 ? 4 : Math.random() < 0.5 ? 1 : 0;
      return {
        runsOffBat: nbBat,
        extras: 1,
        extraType: 'noball',
        isLegal: false,
        isWicket: false,
        eventLabel: nbBat > 0 ? `NB+${nbBat}` : 'NB',
      };
    }
    case 'bye': {
      const b = Math.random() < 0.7 ? 1 : 2;
      return { runsOffBat: 0, extras: b, extraType: 'bye', isLegal: true, isWicket: false, eventLabel: `B${b}` };
    }
    case 'legbye': {
      const lb = Math.random() < 0.75 ? 1 : 2;
      return { runsOffBat: 0, extras: lb, extraType: 'legbye', isLegal: true, isWicket: false, eventLabel: `LB${lb}` };
    }
    case 'wicket':
    case 'W': {
      const wType = WICKET_TYPES[Math.floor(Math.random() * WICKET_TYPES.length)];
      return {
        runsOffBat: 0,
        extras: 0,
        extraType: 'none',
        isLegal: true,
        isWicket: true,
        wicketType: wType,
        eventLabel: 'W',
      };
    }
    default:
      return buildDeliveryFromOutcome(rollRandomOutcome());
  }
}

/**
 * Derive current striker, non-striker, bowler, over, and ballInOver from existing innings balls.
 */
function deriveNextState(battingTeamObj, bowlingTeamObj, inningsBalls) {
  const battersList = battingTeamObj.players.map((p) => p.name);
  const bowlersList = pickBowlerOrder(bowlingTeamObj).map((p) => p.name);

  if (inningsBalls.length === 0) {
    return {
      striker: battersList[0],
      nonStriker: battersList[1],
      nextBatterIdx: 2,
      bowler: bowlersList[0],
      legalBalls: 0,
      runs: 0,
      wickets: 0,
      over: 1,
      nextLegalBallInOver: 1,
    };
  }

  let striker = battersList[0];
  let nonStriker = battersList[1];
  let nextBatterIdx = 2;
  let legalBalls = 0;
  let runs = 0;
  let wickets = 0;

  const sorted = [...inningsBalls].sort((a, b) => a.seq - b.seq);
  for (const b of sorted) {
    runs += b.totalRuns;
    const isLegal = b.isLegal !== false && b.extraType !== 'wide' && b.extraType !== 'noball';
    if (isLegal) legalBalls += 1;

    if (b.isWicket) {
      wickets += 1;
      const incoming = battersList[nextBatterIdx] || `Batter ${nextBatterIdx + 1}`;
      nextBatterIdx += 1;
      if (b.dismissedBatter === nonStriker) nonStriker = incoming;
      else striker = incoming;
    } else {
      // Rotate strike on odd runs off the bat (or odd byes/legbyes)
      const rotateRuns = b.extraType === 'bye' || b.extraType === 'legbye' ? b.extras : b.runsOffBat;
      if (rotateRuns % 2 === 1) {
        [striker, nonStriker] = [nonStriker, striker];
      }
    }

    // End of over: swap strike
    if (isLegal && legalBalls % 6 === 0) {
      [striker, nonStriker] = [nonStriker, striker];
    }
  }

  const completedOvers = Math.floor(legalBalls / 6);
  const legalInCurrentOver = legalBalls % 6;
  const over = completedOvers + 1;
  const nextLegalBallInOver = legalInCurrentOver + 1;
  const bowler = bowlersList[completedOvers % bowlersList.length];

  return { striker, nonStriker, nextBatterIdx, bowler, legalBalls, runs, wickets, over, nextLegalBallInOver };
}

/**
 * Seed the always-live `demo` match (idempotent).
 */
export async function ensureDemoMatchExists() {
  let match = await Match.findOne({ matchId: 'demo' });
  if (!match) {
    match = await Match.create({
      matchId: 'demo',
      title: 'Mumbai Mavericks vs Bengaluru Blazers',
      series: 'India AI Open Premier T5',
      venue: 'Wankhede Stadium, Mumbai',
      format: 'T5',
      totalOvers: config.simulatorTotalOvers,
      status: 'live',
      cycle: 1,
      lastSeq: 0,
      currentInnings: 1,
      toss: 'Mumbai Mavericks won the toss and elected to bat first',
      teams: DEMO_TEAMS,
      inningsSummaries: [],
      result: '',
    });
    console.log('[simulator] Seeded always-live match "demo"');
  }
  return match;
}

// Per-match mutex so overlapping timer + manual admin trigger never collide on state
const matchLocks = new Set();

/**
 * Generate & persist the next ball for a match, broadcast over WS IMMEDIATELY,
 * then trigger async non-blocking AI commentary, prediction scoring, innings summary, and push.
 */
export async function simulateNextBall(matchId = 'demo', forcedOutcome = null) {
  if (matchLocks.has(matchId)) {
    return null;
  }
  matchLocks.add(matchId);

  try {
    let match = await Match.findOne({ matchId });
    if (!match) throw new Error(`Match "${matchId}" not found`);

    // If match completed, pause briefly then auto-loop into a fresh cycle (seq keeps increasing!)
    if (match.status === 'completed') {
      if (!forcedOutcome && match.nextCycleAt && Date.now() < new Date(match.nextCycleAt).getTime()) {
        return { waitingForNextCycle: true, nextCycleAt: match.nextCycleAt };
      }
      match.cycle += 1;
      match.currentInnings = 1;
      match.status = 'live';
      match.result = '';
      match.inningsSummaries = [];
      match.nextCycleAt = null;
      match.toss =
        match.cycle % 2 === 1
          ? `${match.teams.teamA.name} won the toss and elected to bat first`
          : `${match.teams.teamB.name} won the toss and elected to bat first`;
      await match.save();

      // Rolling retention: keep latest N balls per match so Atlas M0 never hits 512MB
      // while match.lastSeq keeps incrementing monotonically forever.
      const pruneBelowSeq = match.lastSeq - config.maxStoredBallsPerMatch;
      if (pruneBelowSeq > 0) {
        Ball.deleteMany({ matchId, seq: { $lte: pruneBelowSeq } }).catch((err) =>
          console.warn('[simulator] prune error:', err.message)
        );
      }

      await broadcastMatchEvent(matchId, {
        type: 'cycle_reset',
        matchId,
        cycle: match.cycle,
        lastSeq: match.lastSeq,
        toss: match.toss,
      });
    }

    // Fetch current cycle balls to compute exact cricket state
    const cycleBalls = await Ball.find({ matchId, cycle: match.cycle }).sort({ seq: 1 }).lean();
    const inn1Balls = cycleBalls.filter((b) => b.innings === 1);
    const inn2Balls = cycleBalls.filter((b) => b.innings === 2);

    const inn1Runs = inn1Balls.reduce((s, b) => s + b.totalRuns, 0);
    const isInn2 = match.currentInnings === 2;
    const battingObj = isInn2 ? match.teams.teamB : match.teams.teamA;
    const bowlingObj = isInn2 ? match.teams.teamA : match.teams.teamB;
    const activeInningsBalls = isInn2 ? inn2Balls : inn1Balls;

    const state = deriveNextState(battingObj, bowlingObj, activeInningsBalls);
    const outcomeKey = forcedOutcome || rollRandomOutcome();
    const delivery = buildDeliveryFromOutcome(outcomeKey);

    const totalRuns = (delivery.runsOffBat || 0) + (delivery.extras || 0);
    const newRuns = state.runs + totalRuns;
    const newWickets = state.wickets + (delivery.isWicket ? 1 : 0);
    const newLegalBalls = state.legalBalls + (delivery.isLegal ? 1 : 0);
    const totalBallsInInnings = match.totalOvers * 6;
    const overLabel = formatOvers(newLegalBalls);
    const runRate = computeRunRate(newRuns, newLegalBalls);

    const target = isInn2 ? inn1Runs + 1 : null;
    const requiredRuns = isInn2 ? Math.max(0, target - newRuns) : null;
    const ballsRemaining = isInn2 ? Math.max(0, totalBallsInInnings - newLegalBalls) : null;
    const requiredRunRate =
      isInn2 && ballsRemaining > 0 && requiredRuns > 0
        ? Math.round(((requiredRuns * 6) / ballsRemaining) * 100) / 100
        : isInn2 && requiredRuns === 0
        ? 0
        : null;

    const isOverEnd = delivery.isLegal && newLegalBalls % 6 === 0;
    const targetReached = isInn2 && newRuns >= target;
    const allOut = newWickets >= 10;
    const oversDone = newLegalBalls >= totalBallsInInnings;
    const isInningsEnd = allOut || oversDone || targetReached;
    const isMatchEnd = isInn2 && isInningsEnd;

    let resultText = '';
    if (isMatchEnd) {
      if (newRuns >= target) {
        resultText = `${battingObj.name} won by ${10 - newWickets} wickets (${ballsRemaining} balls left)!`;
      } else if (newRuns === inn1Runs) {
        resultText = `Match tied! ${match.teams.teamA.shortName} & ${match.teams.teamB.shortName} finished level on ${newRuns}.`;
      } else {
        resultText = `${bowlingObj.name} won by ${inn1Runs - newRuns} runs!`;
      }
    }

    const fielder = delivery.isWicket
      ? bowlingObj.players[Math.floor(Math.random() * bowlingObj.players.length)].name
      : null;

    // Atomically increment seq counter in MongoDB (never resets across cycles!)
    const updatedMatch = await Match.findOneAndUpdate(
      { matchId },
      { $inc: { lastSeq: 1 } },
      { new: true }
    );
    const seq = updatedMatch.lastSeq;

    const ballDoc = await Ball.create({
      matchId,
      seq,
      cycle: match.cycle,
      innings: match.currentInnings,
      over: state.over,
      ballInOver: delivery.isLegal ? state.nextLegalBallInOver : state.nextLegalBallInOver - 1,
      overLabel,
      battingTeam: battingObj.shortName,
      bowlingTeam: bowlingObj.shortName,
      batter: state.striker,
      nonStriker: state.nonStriker,
      bowler: state.bowler,
      runsOffBat: delivery.runsOffBat,
      extras: delivery.extras,
      extraType: delivery.extraType,
      totalRuns,
      isLegal: delivery.isLegal,
      isBoundary: delivery.runsOffBat === 4 || delivery.runsOffBat === 6,
      isSix: delivery.runsOffBat === 6,
      isWicket: delivery.isWicket,
      wicketType: delivery.wicketType || null,
      dismissedBatter: delivery.isWicket ? state.striker : null,
      fielder,
      eventLabel: delivery.eventLabel,
      scoreAfter: {
        runs: newRuns,
        wickets: newWickets,
        legalBalls: newLegalBalls,
        overs: overLabel,
        runRate,
        target,
        requiredRuns,
        ballsRemaining,
        requiredRunRate,
      },
      commentary: '',
      commentarySource: 'pending',
      isOverEnd,
      isInningsEnd,
      isMatchEnd,
      resultText,
      timestamp: new Date(),
    });

    // Advance match state BEFORE post-ball async jobs
    if (isMatchEnd) {
      await Match.updateOne(
        { matchId },
        {
          $set: {
            status: 'completed',
            result: resultText,
            nextCycleAt: new Date(Date.now() + config.simulatorCyclePauseMs),
          },
        }
      );
    } else if (isInningsEnd && !isInn2) {
      await Match.updateOne(
        { matchId },
        { $set: { currentInnings: 2, status: 'live' } }
      );
    }

    const ballPayload = formatBallPayload(ballDoc);

    // 1. Broadcast IMMEDIATELY (<50ms target!) — NEVER wait for AI commentary!
    await broadcastMatchEvent(matchId, {
      type: 'ball',
      seq,
      ball: ballPayload,
    });

    // 2. Non-blocking async follow-ups (fire & forget inside safe catch)
    (async () => {
      // M6(a): AI commentary generated strictly from ball data JSON
      // Quota protection:
      //   - 0 LLM calls when no viewer is connected (unless admin explicitly triggered /simulate)
      //   - When viewers are watching, call LLM on high-impact moments (4, 6, W) so free daily
      //     quotas stay reserved for "Ask the match", innings summaries, and chat moderation.
      //   - All other deliveries use crisp, strictly grounded deterministic commentary templates.
      try {
        const viewers = getConnectedStats().total;
        const isMilestone = Boolean(delivery.isWicket || delivery.runsOffBat === 4 || delivery.runsOffBat === 6);
        const shouldCallAI = Boolean(forcedOutcome) || (viewers > 0 && isMilestone);

        const { commentary, source } = shouldCallAI
          ? await generateBallCommentary(ballPayload)
          : { commentary: buildDeterministicCommentary(ballPayload), source: 'fallback' };
        await Ball.updateOne(
          { _id: ballDoc._id },
          { $set: { commentary, commentarySource: source } }
        );
        await broadcastMatchEvent(matchId, {
          type: 'commentary',
          seq,
          commentary,
          source,
        });
      } catch (err) {
        console.warn('[ai] commentary failed:', err.message);
      }

      // Bonus: Web Push notification for wickets
      if (delivery.isWicket) {
        try {
          await sendWicketPushNotification(matchId, ballPayload);
        } catch (err) {
          console.warn('[push] wicket notify failed:', err.message);
        }
      }

      // M4: Score predictions when an over completes (or innings ends early mid-over)
      if (isOverEnd || isInningsEnd) {
        try {
          const allOverBalls = [...activeInningsBalls, ballPayload].filter((b) => b.over === state.over);
          const actualRuns = allOverBalls.reduce((s, b) => s + b.totalRuns, 0);
          const scoredInfo = await scoreOverPredictions(
            matchId,
            match.cycle,
            match.currentInnings,
            state.over,
            actualRuns
          );
          if (scoredInfo.scored > 0) {
            const leaderboard = await getLeaderboard(matchId);
            await broadcastMatchEvent(matchId, {
              type: 'leaderboard',
              matchId,
              over: state.over,
              innings: match.currentInnings,
              actualRuns,
              scoredCount: scoredInfo.scored,
              leaderboard,
            });
          }
        } catch (err) {
          console.warn('[predictions] scoring failed:', err.message);
        }
      }

      // G2: AI Innings Summary (3 highlights) when an innings ends
      if (isInningsEnd) {
        try {
          const scorecard = computeInningsScorecard([...activeInningsBalls, ballPayload], {
            battingTeam: battingObj.shortName,
            bowlingTeam: bowlingObj.shortName,
            totalOvers: match.totalOvers,
            target,
          });
          const summary = await generateInningsSummary(scorecard, match.currentInnings, match.title);
          await Match.updateOne(
            { matchId },
            { $push: { inningsSummaries: summary } }
          );
          await broadcastMatchEvent(matchId, {
            type: 'innings_summary',
            matchId,
            summary,
          });
        } catch (err) {
          console.warn('[ai] innings summary failed:', err.message);
        }
      }
    })();

    return ballPayload;
  } finally {
    matchLocks.delete(matchId);
  }
}

let simTimer = null;

export async function startDemoSimulator() {
  if (!config.simulatorEnabled) {
    console.log('[simulator] Disabled via SIMULATOR_ENABLED=false');
    return;
  }

  await ensureDemoMatchExists();

  if (simTimer) clearInterval(simTimer);
  simTimer = setInterval(() => {
    simulateNextBall('demo').catch((err) => {
      console.error('[simulator] tick error:', err.message);
    });
  }, config.simulatorIntervalMs);

  // Fire one initial ball immediately if the match has 0 balls so first visitor sees action right away
  const demo = await Match.findOne({ matchId: 'demo' }).select('lastSeq').lean();
  if (demo && demo.lastSeq === 0) {
    simulateNextBall('demo').catch(() => {});
  }

  console.log(`[simulator] Live demo match running (interval=${config.simulatorIntervalMs}ms, overs=${config.simulatorTotalOvers})`);
}

export function stopDemoSimulator() {
  if (simTimer) {
    clearInterval(simTimer);
    simTimer = null;
  }
}
