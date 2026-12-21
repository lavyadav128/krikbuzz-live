import Redis from 'ioredis';
import { config } from '../config.js';

const NAMESPACE = (process.env.REDIS_NAMESPACE || config.nodeEnv || 'default').trim();
const CHANNEL = `krikbuzz:${NAMESPACE}:events`;
const RL_PREFIX = `krikbuzz:${NAMESPACE}:rl:`;

// Single atomic Lua sliding-window rate limiter — eliminates race conditions under parallel bursts
const RATE_LIMIT_LUA = `
local key = KEYS[1]
local now = tonumber(ARGV[1])
local windowStart = tonumber(ARGV[2])
local limit = tonumber(ARGV[3])
local windowMs = tonumber(ARGV[4])
local member = ARGV[5]

redis.call('ZREMRANGEBYSCORE', key, 0, windowStart)
local count = redis.call('ZCARD', key)
if count >= limit then
  local oldest = redis.call('ZRANGE', key, 0, 0, 'WITHSCORES')
  local retryMs = math.ceil(windowMs / limit)
  if oldest[2] then
    retryMs = math.max(500, math.floor(tonumber(oldest[2]) + windowMs - now))
  end
  return {0, 0, retryMs}
end
redis.call('ZADD', key, now, member)
redis.call('PEXPIRE', key, windowMs + 1000)
return {1, limit - count - 1, 0}
`;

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
      const redisKey = `${RL_PREFIX}${key}`;
      const member = `${now}-${Math.random().toString(36).slice(2, 8)}`;
      const res = await pubClient.eval(RATE_LIMIT_LUA, 1, redisKey, now, windowStart, limit, windowMs, member);
      const allowed = Number(res?.[0]) === 1;
      return {
        allowed,
        remaining: Math.max(0, Number(res?.[1] || 0)),
        retryAfterMs: Number(res?.[2] || 0),
      };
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
