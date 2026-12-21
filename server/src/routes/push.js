import { Router } from 'express';
import { z } from 'zod';
import { PushSubscription } from '../models/PushSubscription.js';
import { getVapidPublicKey } from '../services/push.js';
import { optionalAuth } from '../middleware/auth.js';

const router = Router();

const subSchema = z.object({
  matchId: z.string().trim().min(1).default('demo'),
  subscription: z.object({
    endpoint: z.string().url(),
    keys: z.object({
      p256dh: z.string().min(1),
      auth: z.string().min(1),
    }),
  }),
});

router.get('/public-key', (_req, res) => {
  return res.json({ publicKey: getVapidPublicKey() });
});

router.post('/subscribe', optionalAuth, async (req, res, next) => {
  try {
    const parsed = subSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ error: 'Invalid push subscription payload.' });
    }
    const { matchId, subscription } = parsed.data;
    await PushSubscription.findOneAndUpdate(
      { endpoint: subscription.endpoint },
      {
        $set: {
          keys: subscription.keys,
          matchId,
          userId: req.user?._id || null,
        },
      },
      { upsert: true, new: true }
    );
    return res.status(201).json({ subscribed: true });
  } catch (err) {
    return next(err);
  }
});

router.post('/unsubscribe', async (req, res, next) => {
  try {
    const endpoint = req.body?.endpoint;
    if (!endpoint) return res.status(400).json({ error: 'Endpoint required.' });
    await PushSubscription.deleteOne({ endpoint });
    return res.json({ unsubscribed: true });
  } catch (err) {
    return next(err);
  }
});

export default router;
