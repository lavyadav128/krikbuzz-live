import { describe, it, expect } from 'vitest';
import {
  formatOvers,
  computeRunRate,
  runsToBucket,
  scorePredictionBucket,
  canPredictOver,
  computeInningsScorecard,
} from '../src/services/cricketEngine.js';

describe('cricketEngine', () => {
  it('formats overs strictly from legal balls', () => {
    expect(formatOvers(0)).toBe('0.0');
    expect(formatOvers(1)).toBe('0.1');
    expect(formatOvers(5)).toBe('0.5');
    expect(formatOvers(6)).toBe('1.0');
    expect(formatOvers(27)).toBe('4.3');
    expect(formatOvers(120)).toBe('20.0');
  });

  it('computes run rate accurately and handles zero legal balls', () => {
    expect(computeRunRate(10, 0)).toBe(0);
    expect(computeRunRate(12, 6)).toBe(12);
    expect(computeRunRate(25, 15)).toBe(10);
    expect(computeRunRate(48, 22)).toBe(13.09);
  });

  it('maps runs to prediction buckets correctly', () => {
    expect(runsToBucket(0)).toBe('0-5');
    expect(runsToBucket(5)).toBe('0-5');
    expect(runsToBucket(6)).toBe('6-10');
    expect(runsToBucket(10)).toBe('6-10');
    expect(runsToBucket(11)).toBe('11+');
    expect(runsToBucket(24)).toBe('11+');
  });

  it('scores predictions with 10 exact, 3 adjacent, 0 miss', () => {
    expect(scorePredictionBucket('0-5', 4)).toEqual({ actualBucket: '0-5', points: 10, outcome: 'exact' });
    expect(scorePredictionBucket('6-10', 4)).toEqual({ actualBucket: '0-5', points: 3, outcome: 'adjacent' });
    expect(scorePredictionBucket('11+', 4)).toEqual({ actualBucket: '0-5', points: 0, outcome: 'miss' });
    expect(scorePredictionBucket('6-10', 14)).toEqual({ actualBucket: '11+', points: 3, outcome: 'adjacent' });
    expect(scorePredictionBucket('0-5', 14)).toEqual({ actualBucket: '11+', points: 0, outcome: 'miss' });
    expect(scorePredictionBucket('11+', 14)).toEqual({ actualBucket: '11+', points: 10, outcome: 'exact' });
  });

  it('locks predictions even if only a wide/noball has been bowled in the target over', () => {
    const balls = [{ innings: 1, over: 1, seq: 1 }, { innings: 1, over: 2, seq: 2 }]; // wide on over 2 ball 1
    expect(
      canPredictOver(
        { currentInnings: 1, matchStatus: 'live', totalOvers: 5, ballsInCurrentCycle: balls },
        1,
        2
      ).allowed
    ).toBe(false);
    expect(
      canPredictOver(
        { currentInnings: 1, matchStatus: 'live', totalOvers: 5, ballsInCurrentCycle: balls },
        1,
        3
      ).allowed
    ).toBe(true);
    expect(
      canPredictOver(
        { currentInnings: 2, matchStatus: 'live', totalOvers: 5, ballsInCurrentCycle: balls },
        1,
        5
      ).allowed
    ).toBe(false);
  });

  it('computes scorecard with wides, noballs, byes, boundaries, and wickets', () => {
    const balls = [
      { seq: 1, over: 1, batter: 'A', nonStriker: 'B', bowler: 'X', runsOffBat: 4, extras: 0, extraType: 'none', totalRuns: 4, isLegal: true, isWicket: false, eventLabel: '4' },
      { seq: 2, over: 1, batter: 'A', nonStriker: 'B', bowler: 'X', runsOffBat: 0, extras: 1, extraType: 'wide', totalRuns: 1, isLegal: false, isWicket: false, eventLabel: 'WD' },
      { seq: 3, over: 1, batter: 'A', nonStriker: 'B', bowler: 'X', runsOffBat: 6, extras: 1, extraType: 'noball', totalRuns: 7, isLegal: false, isWicket: false, eventLabel: 'NB+6' },
      { seq: 4, over: 1, batter: 'A', nonStriker: 'B', bowler: 'X', runsOffBat: 0, extras: 1, extraType: 'bye', totalRuns: 1, isLegal: true, isWicket: false, eventLabel: 'B1' },
      { seq: 5, over: 1, batter: 'B', nonStriker: 'A', bowler: 'X', runsOffBat: 0, extras: 0, extraType: 'none', totalRuns: 0, isLegal: true, isWicket: true, wicketType: 'bowled', dismissedBatter: 'B', eventLabel: 'W' },
    ];
    const card = computeInningsScorecard(balls, { battingTeam: 'MUM', bowlingTeam: 'BLR', totalOvers: 5 });
    expect(card.runs).toBe(13);
    expect(card.wickets).toBe(1);
    expect(card.legalBalls).toBe(3); // 3 legal balls only (wide + noball excluded!)
    expect(card.overs).toBe('0.3');
    expect(card.runRate).toBe(26);
    expect(card.fours).toBe(1);
    expect(card.sixes).toBe(1);
    expect(card.extras.total).toBe(3);
    expect(card.extras.wides).toBe(1);
    expect(card.extras.noballs).toBe(1);
    expect(card.extras.byes).toBe(1);

    // Batter A faced 3 balls (wide doesn't count as faced) and scored 10 runs (4+6)
    const batterA = card.batters.find((b) => b.name === 'A');
    expect(batterA.runs).toBe(10);
    expect(batterA.balls).toBe(3);
    // Bowler X concedes 12 runs (bye excluded from bowler runs) and 1 wicket in 0.3 overs
    expect(card.bowlers[0].runs).toBe(12);
    expect(card.bowlers[0].wickets).toBe(1);
    expect(card.bowlers[0].overs).toBe('0.3');
  });
});
