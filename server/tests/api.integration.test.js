import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import request from 'supertest';
import mongoose from 'mongoose';
import bcrypt from 'bcryptjs';
import { MongoMemoryServer } from 'mongodb-memory-server';
import { createApp } from '../src/app.js';
import { User } from '../src/models/User.js';
import { ensureDemoMatchExists, simulateNextBall } from '../src/services/simulator.js';
import { resetMemoryRateLimiter } from '../src/services/redisBus.js';

let mongod;
let app;
let fanToken;
let adminToken;

describe('API integration tests', () => {
  beforeAll(async () => {
    const externalUri = process.env.TEST_MONGO_URI;
    if (externalUri) {
      await mongoose.connect(externalUri);
    } else {
      mongod = await MongoMemoryServer.create();
      await mongoose.connect(mongod.getUri());
    }
    await mongoose.connection.dropDatabase();
    resetMemoryRateLimiter();

    await ensureDemoMatchExists();
    await User.create({
      name: 'Referee',
      email: 'admin@test.local',
      passwordHash: await bcrypt.hash('AdminPass123!', 10),
      role: 'admin',
    });

    app = createApp();
  }, 60000);

  afterAll(async () => {
    await mongoose.disconnect();
    if (mongod) await mongod.stop();
  });

  it('GET /api/health returns status ok', async () => {
    const res = await request(app).get('/api/health');
    expect(res.status).toBe(200);
    expect(res.body.status).toBe('ok');
  });

  it('signs up fans without allowing client-supplied admin escalation', async () => {
    const res = await request(app)
      .post('/api/auth/signup')
      .send({ name: 'Lav Fan', email: 'lav@test.local', password: 'Password123!', role: 'admin' });
    expect(res.status).toBe(201);
    expect(res.body.token).toBeTruthy();
    expect(res.body.user.role).toBe('fan');
    fanToken = res.body.token;
  });

  it('logs in admin user', async () => {
    const res = await request(app)
      .post('/api/auth/login')
      .send({ email: 'admin@test.local', password: 'AdminPass123!' });
    expect(res.status).toBe(200);
    expect(res.body.user.role).toBe('admin');
    adminToken = res.body.token;
  });

  it('enforces admin-only RBAC on POST /api/matches/demo/simulate', async () => {
    const noAuth = await request(app).post('/api/matches/demo/simulate').send({});
    expect(noAuth.status).toBe(401);

    const fanRes = await request(app)
      .post('/api/matches/demo/simulate')
      .set('Authorization', `Bearer ${fanToken}`)
      .send({});
    expect(fanRes.status).toBe(403);

    const adminRes = await request(app)
      .post('/api/matches/demo/simulate')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ outcome: '4' });
    expect(adminRes.status).toBe(201);
    expect(adminRes.body.ball.seq).toBe(1);
    expect(adminRes.body.ball.runsOffBat).toBe(4);
  });

  it('returns strictly sequential missed balls via GET /api/matches/demo/balls?since=', async () => {
    await simulateNextBall('demo', '6');
    await simulateNextBall('demo', 'wide');

    const res = await request(app).get('/api/matches/demo/balls?since=1');
    expect(res.status).toBe(200);
    expect(res.body.balls.map((b) => b.seq)).toEqual([2, 3]);
    // After 4, 6, wide -> 11 runs, 2 legal balls -> overs "0.2"
    expect(res.body.balls[1].scoreAfter.overs).toBe('0.2');
    expect(res.body.balls[1].scoreAfter.runs).toBe(11);
  });

  it('blocks duplicate predictions & locked overs', async () => {
    const locked = await request(app)
      .post('/api/matches/demo/predictions')
      .set('Authorization', `Bearer ${fanToken}`)
      .send({ innings: 1, over: 1, bucket: '6-10' });
    expect(locked.status).toBe(409);

    const p1 = await request(app)
      .post('/api/matches/demo/predictions')
      .set('Authorization', `Bearer ${fanToken}`)
      .send({ innings: 1, over: 2, bucket: '11+' });
    expect(p1.status).toBe(201);

    const p2 = await request(app)
      .post('/api/matches/demo/predictions')
      .set('Authorization', `Bearer ${fanToken}`)
      .send({ innings: 1, over: 2, bucket: '0-5' });
    expect(p2.status).toBe(409);
  });

  it('moderates abusive chat (422) and enforces 5/10s rate limit (429)', async () => {
    const mod = await request(app)
      .post('/api/matches/demo/chat')
      .set('Authorization', `Bearer ${fanToken}`)
      .send({ text: 'you are a stupid idiot' });
    expect(mod.status).toBe(422);

    const statuses = [];
    for (let i = 0; i < 6; i++) {
      const r = await request(app)
        .post('/api/matches/demo/chat')
        .set('Authorization', `Bearer ${fanToken}`)
        .send({ text: `Nice shot ${i}!` });
      statuses.push(r.status);
    }
    expect(statuses.slice(0, 5)).toEqual([201, 201, 201, 201, 201]);
    expect(statuses[5]).toBe(429);
  });

  it('answers grounded Ask-the-match questions and refuses out-of-scope questions', async () => {
    const valid = await request(app)
      .post('/api/matches/demo/ask')
      .send({ question: 'Who is the top scorer?' });
    expect(valid.status).toBe(200);
    expect(valid.body.answer).toContain('Rohit Nair');
    expect(valid.body.refused).toBe(false);

    const refuse = await request(app)
      .post('/api/matches/demo/ask')
      .send({ question: 'What is the weather forecast tomorrow?' });
    expect(refuse.status).toBe(200);
    expect(refuse.body.refused).toBe(true);
  });
});
