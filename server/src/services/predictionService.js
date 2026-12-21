import { Prediction } from '../models/Prediction.js';
import { LeaderboardEntry } from '../models/LeaderboardEntry.js';
import { scorePredictionBucket } from './cricketEngine.js';

/**
 * Score all pending predictions for a completed over and atomically update the leaderboard.
 */
export async function scoreOverPredictions(matchId, cycle, innings, over, actualRuns) {
  const pending = await Prediction.find({
    matchId,
    cycle,
    innings,
    over,
    status: 'pending',
  });

  if (pending.length === 0) return { scored: 0, results: [] };

  const results = [];

  for (const pred of pending) {
    const { actualBucket, points, outcome } = scorePredictionBucket(pred.bucket, actualRuns);

    pred.status = 'scored';
    pred.actualRuns = actualRuns;
    pred.actualBucket = actualBucket;
    pred.pointsAwarded = points;
    await pred.save();

    const isExact = outcome === 'exact' ? 1 : 0;
    const isAdj = outcome === 'adjacent' ? 1 : 0;

    let entry = await LeaderboardEntry.findOne({ matchId, userId: pred.userId });
    if (!entry) {
      entry = new LeaderboardEntry({
        matchId,
        userId: pred.userId,
        userName: pred.userName,
        points: 0,
        exactHits: 0,
        adjacentHits: 0,
        totalPredictions: 0,
        currentStreak: 0,
        bestStreak: 0,
      });
    }

    entry.userName = pred.userName;
    entry.points += points;
    entry.exactHits += isExact;
    entry.adjacentHits += isAdj;
    entry.totalPredictions += 1;
    entry.currentStreak = isExact ? entry.currentStreak + 1 : 0;
    entry.bestStreak = Math.max(entry.bestStreak, entry.currentStreak);
    await entry.save();

    results.push({
      userId: pred.userId.toString(),
      userName: pred.userName,
      bucket: pred.bucket,
      actualBucket,
      actualRuns,
      points,
      outcome,
    });
  }

  return { scored: results.length, results };
}

export async function getLeaderboard(matchId, limit = 50) {
  const entries = await LeaderboardEntry.find({ matchId })
    .sort({ points: -1, exactHits: -1, updatedAt: 1 })
    .limit(limit)
    .lean();

  return entries.map((e, idx) => ({
    rank: idx + 1,
    userId: e.userId.toString(),
    name: e.userName,
    userName: e.userName,
    points: e.points,
    exactHits: e.exactHits,
    adjacentHits: e.adjacentHits,
    totalPredictions: e.totalPredictions,
    accuracy:
      e.totalPredictions > 0
        ? Math.round(((e.exactHits + e.adjacentHits) / e.totalPredictions) * 100)
        : 0,
    currentStreak: e.currentStreak,
    bestStreak: e.bestStreak,
  }));
}
