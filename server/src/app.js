import express from 'express';
import cors from 'cors';
import helmet from 'helmet';
import compression from 'compression';
import path from 'path';
import fs from 'fs';
import { fileURLToPath } from 'url';
import { config } from './config.js';
import authRoutes from './routes/auth.js';
import matchRoutes from './routes/matches.js';
import pushRoutes from './routes/push.js';
import { getRedisStatus } from './services/redisBus.js';
import { getConnectedStats } from './ws/hub.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));

export function createApp() {
  const app = express();

  app.set('trust proxy', 1);

  app.use(
    helmet({
      contentSecurityPolicy: false, // Allows Vite built SPA + manifest + SW + inline SVG icons smoothly
      crossOriginEmbedderPolicy: false,
    })
  );
  app.use(compression());

  app.use(
    cors({
      origin: config.corsOrigins.length > 0 ? config.corsOrigins : true,
      credentials: true,
    })
  );

  app.use(express.json({ limit: '512kb' }));

  // Required contract: GET /api/health -> { "status": "ok" }
  app.get('/api/health', (_req, res) => {
    res.json({
      status: 'ok',
      uptimeSec: Math.round(process.uptime()),
      instanceId: config.instanceId,
      redis: getRedisStatus(),
      ws: getConnectedStats(),
      aiProvider:
        config.openRouterApiKey && config.geminiApiKey
          ? 'openrouter+gemini'
          : config.openRouterApiKey
          ? 'openrouter'
          : config.geminiApiKey
          ? 'gemini'
          : 'deterministic-fallback',
      timestamp: new Date().toISOString(),
    });
  });

  app.use('/api/auth', authRoutes);
  app.use('/api/matches', matchRoutes);
  app.use('/api/push', pushRoutes);

  // Unknown API route handler
  app.use('/api/*', (_req, res) => {
    res.status(404).json({ error: 'API endpoint not found' });
  });

  // Serve built React SPA on same origin (single URL for UI + /api + /ws!)
  const clientDist = path.resolve(__dirname, '../../client/dist');
  if (fs.existsSync(clientDist)) {
    app.use(
      express.static(clientDist, {
        index: false,
        maxAge: '1d',
        setHeaders: (res, filePath) => {
          // Never aggressively cache service worker or index.html
          if (filePath.endsWith('sw.js') || filePath.endsWith('index.html') || filePath.endsWith('manifest.json')) {
            res.setHeader('Cache-Control', 'no-cache');
          }
        },
      })
    );

    app.get('*', (_req, res) => {
      res.sendFile(path.join(clientDist, 'index.html'));
    });
  } else {
    app.get('/', (_req, res) => {
      res.json({
        name: 'Krikbuzz Live API',
        status: 'ok',
        hint: 'Run `npm run build` to serve the web client from this origin.',
      });
    });
  }

  // Global error handler
  app.use((err, _req, res, _next) => {
    console.error('[server]', err);
    const status = err.status || 500;
    res.status(status).json({
      error: status >= 500 && config.isProd ? 'Internal server error' : err.message || 'Internal server error',
    });
  });

  return app;
}
