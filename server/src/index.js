import http from 'http';
import mongoose from 'mongoose';
import bcrypt from 'bcryptjs';
import { config } from './config.js';
import { createApp } from './app.js';
import { User } from './models/User.js';
import { attachWebSocketServer, closeWebSocketServer } from './ws/hub.js';
import { initRedis, closeRedis } from './services/redisBus.js';
import { initWebPush } from './services/push.js';
import { startDemoSimulator, stopDemoSimulator } from './services/simulator.js';

async function seedAdminUser() {
  const existing = await User.findOne({ email: config.adminEmail });
  if (!existing) {
    const passwordHash = await bcrypt.hash(config.adminPassword, 10);
    await User.create({
      name: config.adminName,
      email: config.adminEmail,
      passwordHash,
      role: 'admin',
    });
    console.log(`[seed] Created admin user: ${config.adminEmail}`);
  } else if (existing.role !== 'admin') {
    existing.role = 'admin';
    await existing.save();
  }
}

async function main() {
  console.log(`[boot] Starting Krikbuzz Live (env=${config.nodeEnv}, instance=${config.instanceId})`);

  await mongoose.connect(config.mongoUri, {
    serverSelectionTimeoutMS: 10000,
  });
  console.log('[mongo] Connected');

  await seedAdminUser();
  await initRedis();
  initWebPush();

  const app = createApp();
  const server = http.createServer(app);
  attachWebSocketServer(server);

  server.listen(config.port, '0.0.0.0', async () => {
    console.log(`[http] Listening on http://0.0.0.0:${config.port}`);
    await startDemoSimulator();
  });

  const shutdown = async (signal) => {
    console.log(`[shutdown] Received ${signal}, closing gracefully...`);
    stopDemoSimulator();
    closeWebSocketServer();
    await closeRedis();
    await mongoose.disconnect().catch(() => {});
    server.close(() => process.exit(0));
    setTimeout(() => process.exit(0), 5000).unref();
  };

  process.on('SIGINT', () => shutdown('SIGINT'));
  process.on('SIGTERM', () => shutdown('SIGTERM'));
}

main().catch((err) => {
  console.error('[fatal]', err);
  process.exit(1);
});
