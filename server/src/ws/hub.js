import { WebSocketServer, WebSocket } from 'ws';
import { Ball } from '../models/Ball.js';
import { Match } from '../models/Match.js';
import { onBusEvent, publishBusEvent } from '../services/redisBus.js';
import { SocketReplayController } from './replayQueue.js';
import { config } from '../config.js';

// Map<matchId, Set<ClientEntry>>
const rooms = new Map();
let wss = null;
let unsubscribeBus = null;
let heartbeatTimer = null;

function getRoom(matchId) {
  if (!rooms.has(matchId)) rooms.set(matchId, new Set());
  return rooms.get(matchId);
}

function sendJson(ws, data) {
  if (ws.readyState === WebSocket.OPEN) {
    ws.send(typeof data === 'string' ? data : JSON.stringify(data));
  }
}

/**
 * Fan out an event received from the local bus OR Redis pub/sub to every connected
 * client subscribed to `matchId`. Pre-serializes JSON ONCE for O(1) CPU per fan-out.
 */
function dispatchToLocalRoom(matchId, payload) {
  const room = rooms.get(matchId);
  if (!room || room.size === 0) return;

  const isBall = payload?.type === 'ball';
  const serialized = !isBall ? JSON.stringify(payload) : null;

  for (const client of room) {
    if (client.ws.readyState !== WebSocket.OPEN) continue;

    if (isBall) {
      // Ball events go through the per-socket replay controller for strict ordering & dedup
      client.replay.handleLiveBall(payload);
    } else if (client.replay.state === 'live') {
      client.ws.send(serialized);
    } else {
      // Queue non-ball event until replay completes so client sees balls before commentary/summary
      client.replay.handleLiveBall(payload);
    }
  }
}

export async function broadcastMatchEvent(matchId, payload) {
  await publishBusEvent(matchId, payload);
}

export function attachWebSocketServer(httpServer) {
  wss = new WebSocketServer({
    server: httpServer,
    path: '/ws',
    perMessageDeflate: false, // lower latency & CPU when fanning out to 50-1000+ sockets
  });

  // Subscribe once to pub/sub bus (handles both single-node and Redis multi-instance G1)
  unsubscribeBus = onBusEvent(({ matchId, payload }) => {
    dispatchToLocalRoom(matchId, payload);
  });

  wss.on('connection', async (ws, req) => {
    let url;
    try {
      url = new URL(req.url, `http://${req.headers.host || 'localhost'}`);
    } catch {
      ws.close(1008, 'Invalid URL');
      return;
    }

    const matchId = (url.searchParams.get('matchId') || 'demo').trim();
    const rawSince = url.searchParams.get('since');
    const parsedSince = rawSince !== null && rawSince !== '' ? Number(rawSince) : null;
    const hasSince = parsedSince !== null && Number.isFinite(parsedSince) && parsedSince >= 0;

    ws.isAlive = true;
    ws.on('pong', () => {
      ws.isAlive = true;
    });

    const room = getRoom(matchId);

    const replay = new SocketReplayController(
      hasSince ? Math.floor(parsedSince) : 0,
      (event) => sendJson(ws, event)
    );

    const clientEntry = { ws, replay, matchId, connectedAt: Date.now() };
    room.add(clientEntry);

    ws.on('close', () => {
      replay.close();
      room.delete(clientEntry);
      if (room.size === 0) rooms.delete(matchId);
    });

    ws.on('error', () => {
      replay.close();
      room.delete(clientEntry);
    });

    // Optional client ping JSON message for round-trip latency measurement
    ws.on('message', (raw) => {
      try {
        const msg = JSON.parse(raw.toString());
        if (msg?.type === 'ping') {
          sendJson(ws, { type: 'pong', ts: msg.ts, serverTime: Date.now(), instanceId: config.instanceId });
        }
      } catch {
        // Ignore malformed client frames
      }
    });

    try {
      // Send welcome handshake immediately
      const match = await Match.findOne({ matchId }).select('matchId lastSeq cycle status').lean();
      if (!match) {
        sendJson(ws, { type: 'error', message: `Match "${matchId}" not found` });
        ws.close(1008, 'Match not found');
        return;
      }

      sendJson(ws, {
        type: 'connected',
        matchId,
        instanceId: config.instanceId,
        latestSeq: match.lastSeq,
        cycle: match.cycle,
        replayingFrom: hasSince ? Math.floor(parsedSince) : null,
        serverTime: Date.now(),
      });

      let replayBalls = [];
      if (hasSince) {
        // Fetch EVERY missed ball strictly after `since`, ordered by seq ASC (never drops across cycles!)
        const docs = await Ball.find({ matchId, seq: { $gt: Math.floor(parsedSince) } })
          .sort({ seq: 1 })
          .lean();
        replayBalls = docs.map((d) => ({
          type: 'ball',
          replayed: true,
          seq: d.seq,
          ball: formatBallPayload(d),
        }));
      } else {
        // Fresh connect: initialize lastSentSeq to latestSeq so subsequent live balls flow cleanly
        replay.lastSentSeq = match.lastSeq;
      }

      const result = replay.finishReplay(replayBalls);

      sendJson(ws, {
        type: 'replay_complete',
        matchId,
        replayedCount: result.replayed,
        flushedLiveCount: result.flushedLive,
        latestSeq: replay.lastSentSeq,
      });
    } catch (err) {
      console.error('[ws] connection init error:', err.message);
      sendJson(ws, { type: 'error', message: 'Failed to initialize stream' });
      replay.state = 'live';
    }
  });

  // Heartbeat every 25s to prune dead sockets
  heartbeatTimer = setInterval(() => {
    for (const room of rooms.values()) {
      for (const client of room) {
        if (!client.ws.isAlive) {
          client.replay.close();
          client.ws.terminate();
          room.delete(client);
          continue;
        }
        client.ws.isAlive = false;
        client.ws.ping();
      }
    }
  }, 25000);

  console.log('[ws] WebSocket hub mounted at /ws');
  return wss;
}

export function formatBallPayload(doc) {
  return {
    matchId: doc.matchId,
    seq: doc.seq,
    cycle: doc.cycle,
    innings: doc.innings,
    over: doc.over,
    ballInOver: doc.ballInOver,
    overLabel: doc.overLabel,
    battingTeam: doc.battingTeam,
    bowlingTeam: doc.bowlingTeam,
    batter: doc.batter,
    nonStriker: doc.nonStriker,
    bowler: doc.bowler,
    runsOffBat: doc.runsOffBat,
    extras: doc.extras,
    extraType: doc.extraType,
    totalRuns: doc.totalRuns,
    isLegal: doc.isLegal,
    isBoundary: doc.isBoundary,
    isSix: doc.isSix,
    isWicket: doc.isWicket,
    wicketType: doc.wicketType,
    dismissedBatter: doc.dismissedBatter,
    fielder: doc.fielder,
    eventLabel: doc.eventLabel,
    scoreAfter: doc.scoreAfter,
    commentary: doc.commentary || '',
    commentarySource: doc.commentarySource || 'pending',
    isInningsEnd: Boolean(doc.isInningsEnd),
    isMatchEnd: Boolean(doc.isMatchEnd),
    isOverEnd: Boolean(doc.isOverEnd),
    resultText: doc.resultText || '',
    timestamp: doc.timestamp,
  };
}

export function getConnectedStats() {
  const perMatch = {};
  let total = 0;
  for (const [matchId, room] of rooms.entries()) {
    perMatch[matchId] = room.size;
    total += room.size;
  }
  return { total, perMatch, instanceId: config.instanceId };
}

export function closeWebSocketServer() {
  if (heartbeatTimer) clearInterval(heartbeatTimer);
  if (unsubscribeBus) unsubscribeBus();
  if (wss) wss.close();
}
