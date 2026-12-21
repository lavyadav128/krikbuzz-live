import Redis from 'ioredis';
import { config } from '../config.js';

const CHANNEL = 'krikbuzz:events';

let pubClient = null;
let subClient = null;
let isRedisReady = false;
const listeners = new Set();

// In-memory sliding window fallback for rate limiting (when Redis is not configured)
const memBuckets = new Map();

export async function initRedis() {
  if (!config.redisUrl) {
    console.log('[redis] REDIS_URL not set — running single-instance mode (in-memory pub/sub & rate limiter)');
    return false;
  }
  try {
    pubClient = new Redis(config.redisUrl, {
      maxRetriesPerRequest: 3,
      retryStrategy: (times) => Math.min(times * 500, 5000),
      lazyConnect: true,
    });
    subClient = pubClient.duplicate();

    pubClient.on('error', (err) => console.warn('[redis:pub]', err.message));
    subClient.on('error', (err) => console.warn('[redis:sub]', err.message));

    await pubClient.connect();
    await subClient.connect();
    await subClient.subscribe(CHANNEL);

    subClient.on('message', (_chan, raw) => {
      try {
        const msg = JSON.parse(raw);
        for (const fn of listeners) fn(msg);
      } catch (err) {
        console.warn('[redis] invalid message:', err.message);
      }
    });

    isRedisReady = true;
    console.log(`[redis] Connected pub/sub channel "${CHANNEL}" (instance=${config.instanceId})`);
    return true;
  } catch (err) {
    console.warn('[redis] Failed to connect, falling back to single-instance mode:', err.message);
    isRedisReady = false;
    return false;
  }
}

export function onBusEvent(handler) {
  listeners.add(handler);
  return () => listeners.delete(handler);
}

/**
 * Publish an event to all instances (or locally if Redis isn't connected).
 */
export async function publishBusEvent(matchId, payload) {
  const envelope = {
    matchId,
    origin: config.instanceId,
    payload,
    emittedAt: Date.now(),
  };

  if (isRedisReady && pubClient) {
    try {
      await pubClient.publish(CHANNEL, JSON.stringify(envelope));
      return;
    } catch (err) {
      console.warn('[redis] publish error, delivering locally:', err.message);
    }
  }

  for (const fn of listeners) fn(envelope);
}

export function getRedisStatus() {
  return {
    configured: Boolean(config.redisUrl),
    connected: isRedisReady,
    instanceId: config.instanceId,
  };
}

/**
 * Sliding-window rate limiter (e.g. 5 chat messages per 10 seconds per user).
 * Uses Redis sorted set when available so limits hold across scaled instances.
 */
export async function checkRateLimit(key, limit = 5, windowMs = 10000) {
  const now = Date.now();
  const windowStart = now - windowMs;

  if (isRedisReady && pubClient) {
    try {
      const redisKey = `krikbuzz:rl:${key}`;
      const member = `${now}-${Math.random().toString(36).slice(2, 8)}`;
      const pipe = pubClient.multi();
      pipe.zremrangebyscore(redisKey, 0, windowStart);
      pipe.zadd(redisKey, now, member);
      pipe.zcard(redisKey);
      pipe.pexpire(redisKey, windowMs + 1000);
      const res = await pipe.exec();
      const count = res?.[2]?.[1] || 0;
      if (count > limit) {
        // Remove the rejected entry so spam doesn't extend lockout unfairly
        await pubClient.zrem(redisKey, member);
        return { allowed: false, remaining: 0, retryAfterMs: Math.ceil(windowMs / limit) };
      }
      return { allowed: true, remaining: Math.max(0, limit - count), retryAfterMs: 0 };
    } catch {
      // Fall through to memory limiter
    }
  }

  const hits = (memBuckets.get(key) || []).filter((ts) => ts > windowStart);
  if (hits.length >= limit) {
    const oldest = hits[0];
    const retryAfterMs = Math.max(500, oldest + windowMs - now);
    memBuckets.set(key, hits);
    return { allowed: false, remaining: 0, retryAfterMs };
  }
  hits.push(now);
  memBuckets.set(key, hits);
  return { allowed: true, remaining: Math.max(0, limit - hits.length), retryAfterMs: 0 };
}

export function resetMemoryRateLimiter() {
  memBuckets.clear();
}

export async function closeRedis() {
  if (subClient) {
    await subClient.quit().catch(() => {});
    subClient = null;
  }
  if (pubClient) {
    await pubClient.quit().catch(() => {});
    pubClient = null;
  }
  isRedisReady = false;
}
