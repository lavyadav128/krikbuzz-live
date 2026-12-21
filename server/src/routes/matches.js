import { Router } from 'express';
import { z } from 'zod';
import { Match } from '../models/Match.js';
import { Ball } from '../models/Ball.js';
import { Prediction } from '../models/Prediction.js';
import { ChatMessage } from '../models/ChatMessage.js';
import { requireAuth, requireRole } from '../middleware/auth.js';
import { buildFullMatchSnapshot, canPredictOver } from '../services/cricketEngine.js';
import { getLeaderboard } from '../services/predictionService.js';
import { checkRateLimit } from '../services/redisBus.js';
import { moderateChatMessage, deterministicModerationCheck } from '../services/moderation.js';
import { answerMatchQuestion } from '../services/ai.js';
import { broadcastMatchEvent, formatBallPayload } from '../ws/hub.js';
import { simulateNextBall } from '../services/simulator.js';

const router = Router();

const predictionSchema = z.object({
  innings: z.coerce.number().int().min(1).max(2),
  over: z.coerce.number().int().min(1).max(50),
  bucket: z.enum(['0-5', '6-10', '11+']),
});

const chatSchema = z.object({
  text: z.string().trim().min(1, 'Message cannot be empty').max(300, 'Message must be 300 characters or fewer'),
});

const askSchema = z.object({
  question: z.string().trim().min(2, 'Question is too short').max(300, 'Question must be 300 characters or fewer'),
});

const simulateSchema = z
  .object({
    outcome: z.enum(['0', '1', '2', '3', '4', '6', 'dot', 'wicket', 'W', 'wide', 'noball', 'bye', 'legbye']).optional(),
  })
  .optional();

// GET /api/matches
router.get('/', async (_req, res, next) => {
  try {
    const matches = await Match.find().sort({ createdAt: 1 }).lean();
    const enriched = await Promise.all(
      matches.map(async (m) => {
        const balls = await Ball.find({ matchId: m.matchId, cycle: m.cycle }).sort({ seq: 1 }).lean();
        const snap = buildFullMatchSnapshot(m, balls);
        return {
          id: m.matchId,
          matchId: m.matchId,
          title: m.title,
          series: m.series,
          venue: m.venue,
          format: m.format,
          totalOvers: m.totalOvers,
          status: m.status,
          cycle: m.cycle,
          lastSeq: m.lastSeq,
          currentInnings: m.currentInnings,
          toss: m.toss,
          result: m.result,
          teams: snap.teams,
          scorecard: {
            innings1: {
              team: snap.scorecard.innings1.battingTeam,
              runs: snap.scorecard.innings1.runs,
              wickets: snap.scorecard.innings1.wickets,
              overs: snap.scorecard.innings1.overs,
              runRate: snap.scorecard.innings1.runRate,
            },
            innings2: {
              team: snap.scorecard.innings2.battingTeam,
              runs: snap.scorecard.innings2.runs,
              wickets: snap.scorecard.innings2.wickets,
              overs: snap.scorecard.innings2.overs,
              runRate: snap.scorecard.innings2.runRate,
              target: snap.scorecard.innings2.target,
            },
          },
          lastBall: snap.lastBall,
        };
      })
    );
    return res.json({ matches: enriched });
  } catch (err) {
    return next(err);
  }
});

// GET /api/matches/:id — full live match snapshot
router.get('/:id', async (req, res, next) => {
  try {
    const match = await Match.findOne({ matchId: req.params.id }).lean();
    if (!match) return res.status(404).json({ error: 'Match not found' });

    const balls = await Ball.find({ matchId: match.matchId, cycle: match.cycle }).sort({ seq: 1 }).lean();
    const snapshot = buildFullMatchSnapshot(match, balls.map(formatBallPayload));
    return res.json(snapshot);
  } catch (err) {
    return next(err);
  }
});

// GET /api/matches/:id/balls?since=<seq> — every ball strictly after seq, ordered ascending
router.get('/:id/balls', async (req, res, next) => {
  try {
    const match = await Match.findOne({ matchId: req.params.id }).select('matchId lastSeq').lean();
    if (!match) return res.status(404).json({ error: 'Match not found' });

    const rawSince = req.query.since;
    const since = rawSince !== undefined && rawSince !== '' ? Number(rawSince) : 0;
    if (!Number.isFinite(since) || since < 0) {
      return res.status(400).json({ error: 'Query param "since" must be a non-negative integer.' });
    }

    const limit = Math.min(500, Math.max(1, Number(req.query.limit || 200)));
    const docs = await Ball.find({
      matchId: match.matchId,
      seq: { $gt: Math.floor(since) },
    })
      .sort({ seq: 1 })
      .limit(limit)
      .lean();

    return res.json({
      matchId: match.matchId,
      since: Math.floor(since),
      latestSeq: match.lastSeq,
      balls: docs.map(formatBallPayload),
    });
  } catch (err) {
    return next(err);
  }
});

// POST /api/matches/:id/predictions — auth required, locked once over starts, 1 per fan per over
router.post('/:id/predictions', requireAuth, async (req, res, next) => {
  try {
    const parsed = predictionSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({
        error: parsed.error.issues[0]?.message || 'Invalid prediction. Bucket must be 0-5, 6-10, or 11+.',
      });
    }
    const { innings, over, bucket } = parsed.data;
    const match = await Match.findOne({ matchId: req.params.id }).lean();
    if (!match) return res.status(404).json({ error: 'Match not found' });

    const cycleBalls = await Ball.find({ matchId: match.matchId, cycle: match.cycle })
      .select('innings over seq')
      .lean();

    const check = canPredictOver(
      {
        currentInnings: match.currentInnings,
        matchStatus: match.status,
        totalOvers: match.totalOvers,
        ballsInCurrentCycle: cycleBalls,
      },
      innings,
      over
    );

    if (!check.allowed) {
      return res.status(409).json({ error: check.reason });
    }

    try {
      const prediction = await Prediction.create({
        matchId: match.matchId,
        cycle: match.cycle,
        innings,
        over,
        userId: req.user._id,
        userName: req.user.name,
        bucket,
        status: 'pending',
      });

      return res.status(201).json({
        prediction: {
          id: prediction._id.toString(),
          matchId: prediction.matchId,
          cycle: prediction.cycle,
          innings: prediction.innings,
          over: prediction.over,
          bucket: prediction.bucket,
          status: prediction.status,
          createdAt: prediction.createdAt,
        },
      });
    } catch (err) {
      if (err?.code === 11000) {
        return res.status(409).json({
          error: `You have already submitted a prediction for Innings ${innings}, Over ${over}.`,
        });
      }
      throw err;
    }
  } catch (err) {
    return next(err);
  }
});

// GET /api/matches/:id/predictions/me — current user's predictions
router.get('/:id/predictions/me', requireAuth, async (req, res, next) => {
  try {
    const match = await Match.findOne({ matchId: req.params.id }).select('matchId cycle').lean();
    if (!match) return res.status(404).json({ error: 'Match not found' });

    const preds = await Prediction.find({
      matchId: match.matchId,
      userId: req.user._id,
    })
      .sort({ createdAt: -1 })
      .limit(30)
      .lean();

    return res.json({
      cycle: match.cycle,
      predictions: preds.map((p) => ({
        id: p._id.toString(),
        cycle: p.cycle,
        innings: p.innings,
        over: p.over,
        bucket: p.bucket,
        status: p.status,
        actualRuns: p.actualRuns,
        actualBucket: p.actualBucket,
        pointsAwarded: p.pointsAwarded,
        createdAt: p.createdAt,
      })),
    });
  } catch (err) {
    return next(err);
  }
});

// GET /api/matches/:id/leaderboard
router.get('/:id/leaderboard', async (req, res, next) => {
  try {
    const match = await Match.findOne({ matchId: req.params.id }).select('matchId').lean();
    if (!match) return res.status(404).json({ error: 'Match not found' });

    const leaderboard = await getLeaderboard(match.matchId);
    return res.json({ matchId: match.matchId, leaderboard });
  } catch (err) {
    return next(err);
  }
});

// GET /api/matches/:id/chat — recent chat history
router.get('/:id/chat', async (req, res, next) => {
  try {
    const match = await Match.findOne({ matchId: req.params.id }).select('matchId').lean();
    if (!match) return res.status(404).json({ error: 'Match not found' });

    const messages = await ChatMessage.find({ matchId: match.matchId })
      .sort({ createdAt: -1 })
      .limit(60)
      .lean();

    return res.json({
      messages: messages.reverse().map((m) => ({
        id: m._id.toString(),
        userId: m.userId.toString(),
        userName: m.userName,
        userRole: m.userRole,
        text: m.text,
        createdAt: m.createdAt,
      })),
    });
  } catch (err) {
    return next(err);
  }
});

// POST /api/matches/:id/chat — auth + rate limit (5 / 10s -> 429) + AI moderation (422)
router.post('/:id/chat', requireAuth, async (req, res, next) => {
  try {
    const parsed = chatSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid message' });
    }
    const match = await Match.findOne({ matchId: req.params.id }).select('matchId').lean();
    if (!match) return res.status(404).json({ error: 'Match not found' });

    // Layer 1 deterministic moderation runs at 0ms before consuming quota/LLM budget
    const preMod = deterministicModerationCheck(parsed.data.text);
    if (preMod.blocked) {
      return res.status(422).json({
        error: preMod.reason || 'Message blocked by moderation.',
        moderation: { blocked: true, layer: preMod.layer },
      });
    }

    // Rate limit: 5 messages per 10 seconds per user per match (protects chat & LLM moderation)
    const rl = await checkRateLimit(`chat:${match.matchId}:${req.user._id}`, 5, 10000);
    if (!rl.allowed) {
      res.set('Retry-After', String(Math.ceil(rl.retryAfterMs / 1000)));
      return res.status(429).json({
        error: 'Rate limit exceeded: max 5 messages per 10 seconds. Please slow down.',
        retryAfterMs: rl.retryAfterMs,
      });
    }

    // Layer 2 AI moderation via OpenRouter classifier -> HTTP 422
    const mod = await moderateChatMessage(parsed.data.text);
    if (mod.blocked) {
      return res.status(422).json({
        error: mod.reason || 'Message blocked by AI moderation.',
        moderation: { blocked: true, layer: mod.layer },
      });
    }

    const doc = await ChatMessage.create({
      matchId: match.matchId,
      userId: req.user._id,
      userName: req.user.name,
      userRole: req.user.role,
      text: parsed.data.text,
    });

    const msgPayload = {
      id: doc._id.toString(),
      matchId: match.matchId,
      userId: doc.userId.toString(),
      userName: doc.userName,
      userRole: doc.userRole,
      text: doc.text,
      createdAt: doc.createdAt,
    };

    await broadcastMatchEvent(match.matchId, {
      type: 'chat',
      message: msgPayload,
    });

    return res.status(201).json({ message: msgPayload });
  } catch (err) {
    return next(err);
  }
});

// POST /api/matches/:id/ask — grounded Q&A from stored DB facts only
router.post('/:id/ask', async (req, res, next) => {
  try {
    const parsed = askSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid question' });
    }
    const match = await Match.findOne({ matchId: req.params.id }).lean();
    if (!match) return res.status(404).json({ error: 'Match not found' });

    const balls = await Ball.find({ matchId: match.matchId, cycle: match.cycle })
      .sort({ seq: 1 })
      .lean();

    const result = await answerMatchQuestion(parsed.data.question, match, balls);
    return res.json({
      answer: result.answer,
      grounded: result.grounded,
      refused: result.refused,
      sources: result.sources,
      source: result.source,
    });
  } catch (err) {
    return next(err);
  }
});

// POST /api/matches/:id/simulate — ADMIN ONLY (401 unauthenticated, 403 fan)
router.post('/:id/simulate', requireAuth, requireRole('admin'), async (req, res, next) => {
  try {
    const parsed = simulateSchema.safeParse(req.body || {});
    if (!parsed.success) {
      return res.status(400).json({ error: 'Invalid outcome specified.' });
    }
    const match = await Match.findOne({ matchId: req.params.id }).select('matchId').lean();
    if (!match) return res.status(404).json({ error: 'Match not found' });

    const ball = await simulateNextBall(match.matchId, parsed.data?.outcome || null);
    if (!ball) {
      return res.status(409).json({ error: 'A delivery is already being simulated. Retry shortly.' });
    }
    return res.status(201).json({ ball });
  } catch (err) {
    return next(err);
  }
});

export default router;
