import dotenv from 'dotenv';
import path from 'path';
import { fileURLToPath } from 'url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
dotenv.config({ path: path.resolve(__dirname, '../../.env') });
dotenv.config(); // fallback to server/.env if present

function deriveRedisUrl() {
  const explicit = (process.env.REDIS_URL || '').trim();
  if (explicit) return explicit;
  const restUrl = (process.env.UPSTASH_REDIS_REST_URL || '').trim();
  const restToken = (process.env.UPSTASH_REDIS_REST_TOKEN || '').trim();
  if (restUrl && restToken) {
    try {
      const host = new URL(restUrl).hostname;
      if (host) return `rediss://default:${encodeURIComponent(restToken)}@${host}:6379`;
    } catch {
      return '';
    }
  }
  return '';
}

export const config = {
  port: Number(process.env.PORT || 3000),
  nodeEnv: process.env.NODE_ENV || 'development',
  isProd: process.env.NODE_ENV === 'production',
  instanceId: process.env.INSTANCE_ID || `inst-${Math.random().toString(36).slice(2, 8)}`,

  mongoUri: process.env.MONGODB_URI || 'mongodb://127.0.0.1:27017/krikbuzz',
  redisUrl: deriveRedisUrl(),
  upstashRestUrl: (process.env.UPSTASH_REDIS_REST_URL || '').trim(),
  upstashRestToken: (process.env.UPSTASH_REDIS_REST_TOKEN || '').trim(),

  jwtSecret: process.env.JWT_SECRET || 'dev-insecure-secret-change-in-production',
  jwtExpiresIn: process.env.JWT_EXPIRES_IN || '7d',

  adminEmail: (process.env.ADMIN_EMAIL || 'admin@krikbuzz.live').toLowerCase(),
  adminPassword: process.env.ADMIN_PASSWORD || 'Admin@Krikbuzz2026!',
  adminName: process.env.ADMIN_NAME || 'Match Referee',

  openRouterApiKey: (process.env.OPENROUTER_API_KEY || '').trim(),
  openRouterModel: process.env.OPENROUTER_MODEL || 'nvidia/nemotron-3.5-super-vl:free',
  openRouterFallbackModel: process.env.OPENROUTER_FALLBACK_MODEL || 'nvidia/nemotron-3.5-lightning:free',
  openRouterSiteUrl: process.env.OPENROUTER_SITE_URL || 'https://krikbuzz-live-whyh.onrender.com',
  openRouterAppName: process.env.OPENROUTER_APP_NAME || 'Krikbuzz Live',

  geminiApiKey: (process.env.GEMINI_API_KEY || '').trim(),
  geminiModel: process.env.GEMINI_MODEL || 'gemini-3.8-flash',

  // Rolling retention keeps Atlas M0 free tier under ~5MB forever while lastSeq increments monotonically
  maxStoredBallsPerMatch: Math.max(500, Number(process.env.MAX_STORED_BALLS_PER_MATCH || 2000)),

  simulatorEnabled: process.env.SIMULATOR_ENABLED !== 'false',
  simulatorIntervalMs: Math.max(1000, Number(process.env.SIMULATOR_INTERVAL_MS || 2500)),
  simulatorTotalOvers: Math.max(2, Number(process.env.SIMULATOR_TOTAL_OVERS || 5)),
  simulatorCyclePauseMs: Math.max(2000, Number(process.env.SIMULATOR_CYCLE_PAUSE_MS || 10000)),

  vapidPublicKey: (process.env.VAPID_PUBLIC_KEY || '').trim(),
  vapidPrivateKey: (process.env.VAPID_PRIVATE_KEY || '').trim(),
  vapidSubject: process.env.VAPID_SUBJECT || 'mailto:admin@krikbuzz.live',

  corsOrigins: (process.env.CORS_ORIGINS || '')
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean),
};
