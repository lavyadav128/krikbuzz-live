import { describe, it, expect } from 'vitest';
import { deterministicModerationCheck } from '../src/services/moderation.js';
import { commentaryPassesNumberGuardrail, deterministicAskAnswer } from '../src/services/ai.js';

describe('moderation & AI guardrails', () => {
  it('blocks abusive & obfuscated messages while allowing sports banter', () => {
    expect(deterministicModerationCheck('What a massive SIX! Come on MUM!').blocked).toBe(false);
    expect(deterministicModerationCheck('Terrible shot, should have taken a single').blocked).toBe(false);
    expect(deterministicModerationCheck('you are an idiot').blocked).toBe(true);
    expect(deterministicModerationCheck('f*u*c*k this umpire').blocked).toBe(true);
    expect(deterministicModerationCheck('f u c k you').blocked).toBe(true);
    expect(deterministicModerationCheck('kill yourself').blocked).toBe(true);
  });

  it('rejects hallucinated distances, speeds, or unknown numbers in AI commentary', () => {
    const ball = {
      runsOffBat: 6,
      extras: 0,
      totalRuns: 6,
      over: 2,
      ballInOver: 3,
      overLabel: '1.3',
      innings: 1,
      scoreAfter: { runs: 22, wickets: 1, overs: '1.3', runRate: 14.67, target: null, requiredRuns: null, ballsRemaining: null },
    };

    expect(commentaryPassesNumberGuardrail('1.3 Surya launches a huge SIX! MUM 22/1.', ball)).toBe(true);
    expect(commentaryPassesNumberGuardrail('He smashed a 108m six off a 145 kmph yorker!', ball)).toBe(false);
    expect(commentaryPassesNumberGuardrail('MUM reach 99/1 with that boundary!', ball)).toBe(false);
  });

  it('refuses unanswerable questions and cites exact stats for valid ones in Ask the match', () => {
    const factSheet = {
      match: { totalBallsRecorded: 12, status: 'live', result: 'Match in progress' },
      innings1: {
        team: 'MUM',
        score: '24/1',
        runs: 24,
        wickets: 1,
        overs: '2.0',
        runRate: 12,
        fours: 3,
        sixes: 1,
        extras: { total: 2, wides: 1, noballs: 1, byes: 0, legbyes: 0 },
        batters: [{ name: 'Rohit Nair', runs: 16, balls: 8, fours: 2, sixes: 1, strikeRate: 200, dismissal: 'not out' }],
        bowlers: [{ name: 'Mohammed Siraj', wickets: 1, runs: 10, overs: '1.0', economy: 10, dots: 2 }],
        fallOfWickets: [{ wicketNumber: 1, batter: 'Ishan Kulkarni', score: '12/1', over: '1.1' }],
      },
      innings2: null,
      matchLeaders: {
        topScorer: { name: 'Rohit Nair', runs: 16, balls: 8, fours: 2, sixes: 1, strikeRate: 200 },
        topWicketTaker: { name: 'Mohammed Siraj', wickets: 1, runs: 10, overs: '1.0', economy: 10 },
        mostSixes: { name: 'Rohit Nair', sixes: 1 },
      },
      lastBalls: [],
    };

    const top = deterministicAskAnswer('Who is the top scorer?', factSheet);
    expect(top.refused).toBe(false);
    expect(top.answer).toContain('Rohit Nair');
    expect(top.answer).toContain('16');

    const weather = deterministicAskAnswer('What is the weather forecast at Wankhede?', factSheet);
    expect(weather.refused).toBe(true);

    const speed = deterministicAskAnswer('How fast was that delivery in kmph?', factSheet);
    expect(speed.refused).toBe(true);
  });
});
