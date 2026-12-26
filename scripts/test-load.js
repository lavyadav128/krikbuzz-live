/**
 * 50-concurrent WebSocket client fan-out benchmark (mirrors Round 2 Realtime evaluation!)
 * Usage:
 *   BASE_URL=http://localhost:3000 npm run test:load
 *   BASE_URL=https://krikbuzz-live.onrender.com npm run test:load
 */
import WebSocket from '../server/node_modules/ws/index.js';

const BASE_URL = (process.env.BASE_URL || 'http://localhost:3000').replace(/\/$/, '');
const WS_URL = BASE_URL.replace(/^http/, 'ws');
const CLIENTS = Number(process.env.CLIENTS || 50);

async function run() {
  console.log(`\nOpening ${CLIENTS} concurrent WebSocket clients against ${WS_URL}/ws?matchId=demo\n`);

  const clients = [];
  const receivedMap = new Map(); // seq -> Array<arrivalTs>

  let readyCount = 0;
  let measuring = false;
  const allReady = new Promise((resolve) => {
    const check = setInterval(() => {
      if (readyCount >= CLIENTS) {
        clearInterval(check);
        resolve();
      }
    }, 50);
    setTimeout(() => {
      clearInterval(check);
      resolve();
    }, 10000);
  });

  await Promise.all(
    Array.from({ length: CLIENTS }).map(
      (_, idx) =>
        new Promise((resolve, reject) => {
          const ws = new WebSocket(`${WS_URL}/ws?matchId=demo`);
          const timer = setTimeout(() => reject(new Error(`Client ${idx} connect timeout`)), 10000);
          let isReady = false;
          ws.on('open', () => {
            clearTimeout(timer);
            resolve(ws);
          });
          ws.on('message', (raw) => {
            const now = Date.now();
            const msg = JSON.parse(raw.toString());
            if (msg.type === 'replay_complete' && !isReady) {
              isReady = true;
              readyCount += 1;
              return;
            }
            if (msg.type === 'ball' && typeof msg.seq === 'number' && !msg.replayed && measuring) {
              if (!receivedMap.has(msg.seq)) receivedMap.set(msg.seq, []);
              receivedMap.get(msg.seq).push(now);
            }
          });
          ws.on('error', (err) => {
            clearTimeout(timer);
            reject(err);
          });
          clients.push(ws);
        })
    )
  );

  await allReady;
  // Wait briefly for any ball already mid-flight to settle, then start clean measurement window
  const cutoffSeq = await new Promise((resolve) => {
    let maxSeen = 0;
    const onMsg = (raw) => {
      const m = JSON.parse(raw.toString());
      if (m.type === 'ball' && m.seq > maxSeen) maxSeen = m.seq;
    };
    clients.forEach((c) => c.on('message', onMsg));
    setTimeout(() => {
      clients.forEach((c) => c.off('message', onMsg));
      resolve(maxSeen);
    }, 400);
  });
  measuring = true;
  console.log(`All ${readyCount}/${CLIENTS} clients synced & ready! Measuring live fan-out after seq #${cutoffSeq} for 9s...`);

  await new Promise((r) => setTimeout(r, 9000));

  for (const ws of clients) ws.close();

  const entries = [...receivedMap.entries()]
    .filter(([seq]) => seq > cutoffSeq)
    .sort((a, b) => a[0] - b[0]);
  if (entries.length === 0) {
    console.error('FAIL: No live ball received during test window.');
    process.exit(1);
  }

  let allOk = true;
  for (const [seq, times] of entries) {
    times.sort((a, b) => a - b);
    const spreadMs = times[times.length - 1] - times[0];
    const ok = times.length === CLIENTS && spreadMs <= 1000;
    if (!ok) allOk = false;
    console.log(
      `  seq #${seq}: ${times.length}/${CLIENTS} clients received | fan-out spread: ${spreadMs}ms ${
        ok ? 'PASS' : 'WARN'
      }`
    );
  }

  console.log(`\nResult: ${allOk ? 'PASS (all clients < 1000ms)' : 'PARTIAL (check spread above)'}\n`);
  process.exit(allOk ? 0 : 1);
}

run().catch((err) => {
  console.error(err);
  process.exit(1);
});
