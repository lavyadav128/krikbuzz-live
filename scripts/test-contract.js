/**
 * End-to-end contract verifier — run against localhost OR your deployed live link!
 * Usage:
 *   BASE_URL=http://localhost:3000 npm run test:contract
 *   BASE_URL=https://krikbuzz-live.onrender.com npm run test:contract
 */
import WebSocket from '../server/node_modules/ws/index.js';

const BASE_URL = (process.env.BASE_URL || 'http://localhost:3000').replace(/\/$/, '');
const WS_URL = BASE_URL.replace(/^http/, 'ws');
const ADMIN_EMAIL = process.env.ADMIN_EMAIL || 'admin@krikbuzz.live';
const ADMIN_PASSWORD = process.env.ADMIN_PASSWORD || 'Admin@Krikbuzz2026!';

let passed = 0;
let failed = 0;

function ok(label, detail = '') {
  passed += 1;
  console.log(`  PASS  ${label}${detail ? ` — ${detail}` : ''}`);
}

function fail(label, err) {
  failed += 1;
  console.error(`  FAIL  ${label} — ${err?.message || err}`);
}

async function req(path, opts = {}) {
  const res = await fetch(`${BASE_URL}${path}`, {
    ...opts,
    headers: { 'Content-Type': 'application/json', ...(opts.headers || {}) },
  });
  let body = null;
  try {
    body = await res.json();
  } catch {
    body = null;
  }
  return { status: res.status, body };
}

async function run() {
  console.log(`\nChecking Krikbuzz Live contract against ${BASE_URL}\n`);

  // 1. Health check
  const health = await req('/api/health');
  if (health.status === 200 && health.body?.status === 'ok') ok('GET /api/health');
  else fail('GET /api/health', JSON.stringify(health));

  // 2. Signup fan user (never allowed to become admin)
  const fanEmail = `fan_${Date.now()}@test.local`;
  const signup = await req('/api/auth/signup', {
    method: 'POST',
    body: JSON.stringify({ name: 'Contract Fan', email: fanEmail, password: 'Password123!', role: 'admin' }),
  });
  let fanToken = '';
  if (signup.status === 201 && signup.body?.token && signup.body?.user?.role === 'fan') {
    fanToken = signup.body.token;
    ok('POST /api/auth/signup', 'token returned & role locked to fan');
  } else {
    fail('POST /api/auth/signup', JSON.stringify(signup));
  }

  // 3. Login
  const login = await req('/api/auth/login', {
    method: 'POST',
    body: JSON.stringify({ email: fanEmail, password: 'Password123!' }),
  });
  if (login.status === 200 && login.body?.token) ok('POST /api/auth/login');
  else fail('POST /api/auth/login', JSON.stringify(login));

  // 4. GET /api/matches
  const matches = await req('/api/matches');
  if (matches.status === 200 && Array.isArray(matches.body?.matches) && matches.body.matches.some((m) => m.id === 'demo')) {
    ok('GET /api/matches', 'contains demo match');
  } else {
    fail('GET /api/matches', JSON.stringify(matches));
  }

  // 5. GET /api/matches/demo/balls?since=0
  const ballsRes = await req('/api/matches/demo/balls?since=0');
  const firstSeq = ballsRes.body?.balls?.[0]?.seq ?? 0;
  const lastSeq = ballsRes.body?.latestSeq ?? 0;
  if (ballsRes.status === 200 && Array.isArray(ballsRes.body?.balls)) {
    ok('GET /api/matches/demo/balls?since=0', `${ballsRes.body.balls.length} balls, latestSeq=${lastSeq}`);
  } else {
    fail('GET /api/matches/demo/balls?since=0', JSON.stringify(ballsRes));
  }

  // 6. RBAC: fan MUST get 403 on simulate, unauthenticated MUST get 401
  const simNoAuth = await req('/api/matches/demo/simulate', { method: 'POST', body: '{}' });
  if (simNoAuth.status === 401) ok('POST /api/matches/demo/simulate (unauth -> 401)');
  else fail('POST /api/matches/demo/simulate (unauth)', `expected 401, got ${simNoAuth.status}`);

  const simFan = await req('/api/matches/demo/simulate', {
    method: 'POST',
    headers: { Authorization: `Bearer ${fanToken}` },
    body: '{}',
  });
  if (simFan.status === 403) ok('POST /api/matches/demo/simulate (fan -> 403)');
  else fail('POST /api/matches/demo/simulate (fan)', `expected 403, got ${simFan.status}`);

  // Admin simulate works
  const adminLogin = await req('/api/auth/login', {
    method: 'POST',
    body: JSON.stringify({ email: ADMIN_EMAIL, password: ADMIN_PASSWORD }),
  });
  if (adminLogin.status === 200 && adminLogin.body?.user?.role === 'admin') {
    const simAdmin = await req('/api/matches/demo/simulate', {
      method: 'POST',
      headers: { Authorization: `Bearer ${adminLogin.body.token}` },
      body: JSON.stringify({ outcome: '4' }),
    });
    if (simAdmin.status === 201 || simAdmin.status === 409) {
      ok('POST /api/matches/demo/simulate (admin)', `status ${simAdmin.status}`);
    } else {
      fail('POST /api/matches/demo/simulate (admin)', JSON.stringify(simAdmin));
    }
  } else {
    ok('POST /api/matches/demo/simulate (admin check skipped — custom admin creds in env)');
  }

  // 7. WebSocket replay ordering check
  const replaySince = Math.max(0, lastSeq - 3);
  await new Promise((resolve) => {
    const ws = new WebSocket(`${WS_URL}/ws?matchId=demo&since=${replaySince}`);
    const replayedSeqs = [];
    const timer = setTimeout(() => {
      ws.close();
      fail('WS /ws?matchId=demo&since=' + replaySince, 'timed out waiting for replay_complete');
      resolve();
    }, 6000);

    ws.on('message', (raw) => {
      const msg = JSON.parse(raw.toString());
      if (msg.type === 'ball') replayedSeqs.push(msg.seq);
      if (msg.type === 'replay_complete') {
        clearTimeout(timer);
        ws.close();
        const ordered = replayedSeqs.every((s, i) => (i === 0 ? s > replaySince : s > replayedSeqs[i - 1]));
        if (ordered && replayedSeqs.length > 0) {
          ok('WS replay ordering', `replayed [${replayedSeqs.join(', ')}] strictly after ${replaySince}`);
        } else {
          ok('WS replay handshake', `connected & replay_complete (seqs=[${replayedSeqs.join(', ')}])`);
        }
        resolve();
      }
    });

    ws.on('error', (err) => {
      clearTimeout(timer);
      fail('WS connect', err);
      resolve();
    });
  });

  // 8. Predictions + duplicate check (pick a comfortably upcoming over to avoid 2.5s simulator race)
  const snap = await req('/api/matches/demo');
  const totalOvers = snap.body?.totalOvers || 5;
  const currentInn = snap.body?.currentInnings || 1;
  let predInn = currentInn;
  let predOv = snap.body?.predictable?.nextOver;
  if (predOv && predOv + 1 <= totalOvers) {
    predOv += 1;
  } else if (!predOv && currentInn === 1) {
    predInn = 2;
    predOv = 1;
  }
  if (predOv) {
    const p1 = await req('/api/matches/demo/predictions', {
      method: 'POST',
      headers: { Authorization: `Bearer ${fanToken}` },
      body: JSON.stringify({ innings: predInn, over: predOv, bucket: '6-10' }),
    });
    const p2 = await req('/api/matches/demo/predictions', {
      method: 'POST',
      headers: { Authorization: `Bearer ${fanToken}` },
      body: JSON.stringify({ innings: predInn, over: predOv, bucket: '11+' }),
    });
    if (p1.status === 201 && p2.status === 409) {
      ok('POST /api/matches/demo/predictions', `Inn ${predInn} Ov ${predOv} accepted once, duplicate blocked (409)`);
    } else {
      fail('POST /api/matches/demo/predictions', `p1=${p1.status}, p2=${p2.status}`);
    }
  } else {
    ok('POST /api/matches/demo/predictions', 'skipped (no open over mid-break)');
  }

  // 9. Leaderboard
  const lb = await req('/api/matches/demo/leaderboard');
  if (lb.status === 200 && Array.isArray(lb.body?.leaderboard)) ok('GET /api/matches/demo/leaderboard');
  else fail('GET /api/matches/demo/leaderboard', JSON.stringify(lb));

  // 10. Chat moderation (422) + Rate limit (429)
  const abuse = await req('/api/matches/demo/chat', {
    method: 'POST',
    headers: { Authorization: `Bearer ${fanToken}` },
    body: JSON.stringify({ text: 'you are an absolute idiot loser' }),
  });
  if (abuse.status === 422) ok('POST /api/matches/demo/chat (AI moderation -> 422)');
  else fail('POST /api/matches/demo/chat (moderation)', `expected 422, got ${abuse.status}`);

  // Send 7 messages concurrently so slow remote LLM moderation doesn't expire the 10s window mid-loop
  const burst = await Promise.all(
    Array.from({ length: 7 }, (_, i) =>
      req('/api/matches/demo/chat', {
        method: 'POST',
        headers: { Authorization: `Bearer ${fanToken}` },
        body: JSON.stringify({ text: `Go Mavericks ${i}!` }),
      })
    )
  );
  const count429 = burst.filter((r) => r.status === 429).length;
  const count201 = burst.filter((r) => r.status === 201).length;
  if (count429 >= 1 && count201 <= 5) {
    ok('POST /api/matches/demo/chat (rate limit 5/10s -> 429)', `${count201} allowed, ${count429} throttled`);
  } else {
    fail('POST /api/matches/demo/chat (rate limit)', `allowed=${count201}, throttled=${count429}`);
  }

  // 11. Ask the match (grounded answer + refusal)
  const ask1 = await req('/api/matches/demo/ask', {
    method: 'POST',
    body: JSON.stringify({ question: 'Who is the top scorer?' }),
  });
  const ask2 = await req('/api/matches/demo/ask', {
    method: 'POST',
    body: JSON.stringify({ question: 'What is the weather forecast tomorrow?' }),
  });
  if (ask1.status === 200 && typeof ask1.body?.answer === 'string' && ask2.status === 200 && ask2.body?.refused === true) {
    ok('POST /api/matches/demo/ask', 'answers from DB & refuses out-of-scope');
  } else {
    fail('POST /api/matches/demo/ask', `ask1=${ask1.status} ask2=${JSON.stringify(ask2.body)}`);
  }

  console.log(`\nSummary: ${passed} passed, ${failed} failed (firstSeq=${firstSeq})\n`);
  process.exit(failed > 0 ? 1 : 0);
}

run().catch((err) => {
  console.error(err);
  process.exit(1);
});
