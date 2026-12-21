import { useCallback, useEffect, useRef, useState } from 'react';
import { apiRequest, loadOfflineSnapshot, saveOfflineSnapshot } from '../lib/api.js';

/**
 * Live match stream hook:
 *   - Loads initial full snapshot via REST (falls back to offline cached snapshot!)
 *   - Connects to native WebSocket `/ws?matchId=<id>&since=<lastSeq>`
 *   - On disconnect, auto-reconnects with exponential backoff and sends `since=<lastSeq>`
 *     so EVERY missed ball is replayed in order before live balls resume!
 *   - Measures live round-trip WS latency via ping/pong frames.
 */
export function useMatchStream(matchId = 'demo') {
  const [snapshot, setSnapshot] = useState(null);
  const [balls, setBalls] = useState([]);
  const [chatMessages, setChatMessages] = useState([]);
  const [leaderboard, setLeaderboard] = useState([]);
  const [inningsSummaries, setInningsSummaries] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [isOffline, setIsOffline] = useState(typeof navigator !== 'undefined' ? !navigator.onLine : false);
  const [cachedAt, setCachedAt] = useState(null);

  const [wsStatus, setWsStatus] = useState('connecting'); // 'connecting' | 'replaying' | 'live' | 'offline'
  const [lastSeq, setLastSeq] = useState(0);
  const [latencyMs, setLatencyMs] = useState(null);
  const [replayedCount, setReplayedCount] = useState(0);
  const [flashEvent, setFlashEvent] = useState(null);
  const [instanceId, setInstanceId] = useState('');
  const [ariaAnnouncement, setAriaAnnouncement] = useState('');

  const lastSeqRef = useRef(0);
  const wsRef = useRef(null);
  const reconnectTimerRef = useRef(null);
  const retryAttemptRef = useRef(0);
  const flashTimerRef = useRef(null);
  const disposedRef = useRef(false);

  const refreshSnapshot = useCallback(async () => {
    try {
      const snap = await apiRequest(`/api/matches/${encodeURIComponent(matchId)}`);
      setSnapshot(snap);
      setInningsSummaries(snap.inningsSummaries || []);
      setCachedAt(null);
      setError(null);
      saveOfflineSnapshot(matchId, snap);
      if (snap.recentBalls?.length) {
        setBalls((prev) => {
          const bySeq = new Map();
          for (const b of prev) bySeq.set(b.seq, b);
          for (const b of snap.recentBalls) bySeq.set(b.seq, b);
          return [...bySeq.values()].sort((a, b) => b.seq - a.seq).slice(0, 80);
        });
      }
      if (typeof snap.lastSeq === 'number' && snap.lastSeq > lastSeqRef.current) {
        lastSeqRef.current = snap.lastSeq;
        setLastSeq(snap.lastSeq);
      }
      return snap;
    } catch (err) {
      const cached = loadOfflineSnapshot(matchId);
      if (cached?.snapshot) {
        setSnapshot(cached.snapshot);
        setBalls(cached.snapshot.recentBalls || []);
        setInningsSummaries(cached.snapshot.inningsSummaries || []);
        setCachedAt(cached.savedAt);
        setError(null);
      } else {
        setError(err.message || 'Unable to load match data.');
      }
      return null;
    }
  }, [matchId]);

  const refreshAuxiliary = useCallback(async () => {
    const [chatRes, lbRes] = await Promise.allSettled([
      apiRequest(`/api/matches/${encodeURIComponent(matchId)}/chat`),
      apiRequest(`/api/matches/${encodeURIComponent(matchId)}/leaderboard`),
    ]);
    if (chatRes.status === 'fulfilled') setChatMessages(chatRes.value.messages || []);
    if (lbRes.status === 'fulfilled') setLeaderboard(lbRes.value.leaderboard || []);
  }, [matchId]);

  const triggerFlash = useCallback((ball) => {
    let label = null;
    if (ball.isWicket) label = { text: 'WICKET!', tone: 'wicket', sub: `${ball.dismissedBatter || ball.batter} out` };
    else if (ball.runsOffBat === 6) label = { text: 'MASSIVE SIX!', tone: 'six', sub: `${ball.batter} clears the ropes` };
    else if (ball.runsOffBat === 4) label = { text: 'FOUR!', tone: 'four', sub: `${ball.batter} finds the boundary` };
    if (!label) return;
    setFlashEvent({ ...label, seq: ball.seq });
    if (flashTimerRef.current) clearTimeout(flashTimerRef.current);
    flashTimerRef.current = setTimeout(() => setFlashEvent(null), 2600);
  }, []);

  const connectWs = useCallback(() => {
    if (disposedRef.current) return;
    if (wsRef.current && (wsRef.current.readyState === WebSocket.OPEN || wsRef.current.readyState === WebSocket.CONNECTING)) {
      return;
    }

    const protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
    const sinceParam = lastSeqRef.current > 0 ? `&since=${lastSeqRef.current}` : '';
    const url = `${protocol}//${window.location.host}/ws?matchId=${encodeURIComponent(matchId)}${sinceParam}`;

    setWsStatus(lastSeqRef.current > 0 ? 'replaying' : 'connecting');

    const ws = new WebSocket(url);
    wsRef.current = ws;

    let pingInterval = null;

    ws.onopen = () => {
      retryAttemptRef.current = 0;
      setIsOffline(false);
      // Measure round-trip WS latency immediately and every 8s
      const sendPing = () => {
        if (ws.readyState === WebSocket.OPEN) {
          ws.send(JSON.stringify({ type: 'ping', ts: performance.now() }));
        }
      };
      sendPing();
      pingInterval = setInterval(sendPing, 8000);
    };

    ws.onmessage = (event) => {
      let msg;
      try {
        msg = JSON.parse(event.data);
      } catch {
        return;
      }

      if (msg.type === 'connected') {
        setInstanceId(msg.instanceId || '');
        if (typeof msg.latestSeq === 'number' && lastSeqRef.current === 0) {
          lastSeqRef.current = msg.latestSeq;
          setLastSeq(msg.latestSeq);
        }
        return;
      }

      if (msg.type === 'pong' && typeof msg.ts === 'number') {
        setLatencyMs(Math.max(1, Math.round(performance.now() - msg.ts)));
        return;
      }

      if (msg.type === 'replay_complete') {
        setWsStatus('live');
        if (msg.replayedCount > 0) {
          setReplayedCount(msg.replayedCount);
          setTimeout(() => setReplayedCount(0), 4000);
          refreshSnapshot();
        }
        return;
      }

      if (msg.type === 'ball' && msg.ball) {
        const b = msg.ball;
        if (b.seq > lastSeqRef.current) {
          lastSeqRef.current = b.seq;
          setLastSeq(b.seq);
        }

        setBalls((prev) => {
          const exists = prev.some((x) => x.seq === b.seq);
          if (exists) return prev.map((x) => (x.seq === b.seq ? { ...x, ...b } : x));
          return [b, ...prev].sort((a, c) => c.seq - a.seq).slice(0, 80);
        });

        if (!msg.replayed) {
          triggerFlash(b);
          setAriaAnnouncement(
            `Over ${b.overLabel}: ${b.eventLabel}. ${b.battingTeam} ${b.scoreAfter.runs} for ${b.scoreAfter.wickets}.`
          );
          // Fetch fresh aggregated scorecard snapshot for exact batter/bowler/Manhattan sync
          refreshSnapshot();
        }
        return;
      }

      if (msg.type === 'commentary') {
        setBalls((prev) =>
          prev.map((b) =>
            b.seq === msg.seq ? { ...b, commentary: msg.commentary, commentarySource: msg.source || 'ai' } : b
          )
        );
        return;
      }

      if (msg.type === 'chat' && msg.message) {
        setChatMessages((prev) => {
          if (prev.some((m) => m.id === msg.message.id)) return prev;
          return [...prev.slice(-79), msg.message];
        });
        return;
      }

      if (msg.type === 'leaderboard' && Array.isArray(msg.leaderboard)) {
        setLeaderboard(msg.leaderboard);
        return;
      }

      if (msg.type === 'innings_summary' && msg.summary) {
        setInningsSummaries((prev) => {
          const filtered = prev.filter((s) => s.innings !== msg.summary.innings);
          return [...filtered, msg.summary].sort((a, b) => a.innings - b.innings);
        });
        return;
      }

      if (msg.type === 'cycle_reset') {
        setInningsSummaries([]);
        refreshSnapshot();
      }
    };

    ws.onclose = () => {
      if (pingInterval) clearInterval(pingInterval);
      if (disposedRef.current) return;
      setWsStatus('offline');
      const delay = Math.min(1000 * 2 ** retryAttemptRef.current, 10000);
      retryAttemptRef.current += 1;
      reconnectTimerRef.current = setTimeout(connectWs, delay);
    };

    ws.onerror = () => {
      try {
        ws.close();
      } catch {
        // ignore
      }
    };
  }, [matchId, refreshSnapshot, triggerFlash]);

  useEffect(() => {
    disposedRef.current = false;
    let active = true;

    (async () => {
      setLoading(true);
      await Promise.all([refreshSnapshot(), refreshAuxiliary()]);
      if (!active) return;
      setLoading(false);
      connectWs();
    })();

    const onOnline = () => {
      setIsOffline(false);
      refreshSnapshot();
      refreshAuxiliary();
      connectWs();
    };
    const onOffline = () => {
      setIsOffline(true);
      setWsStatus('offline');
    };

    window.addEventListener('online', onOnline);
    window.addEventListener('offline', onOffline);

    return () => {
      active = false;
      disposedRef.current = true;
      window.removeEventListener('online', onOnline);
      window.removeEventListener('offline', onOffline);
      if (reconnectTimerRef.current) clearTimeout(reconnectTimerRef.current);
      if (flashTimerRef.current) clearTimeout(flashTimerRef.current);
      if (wsRef.current) {
        wsRef.current.onclose = null;
        wsRef.current.close();
      }
    };
  }, [matchId, connectWs, refreshSnapshot, refreshAuxiliary]);

  return {
    snapshot,
    balls,
    chatMessages,
    setChatMessages,
    leaderboard,
    setLeaderboard,
    inningsSummaries,
    loading,
    error,
    isOffline,
    cachedAt,
    wsStatus,
    lastSeq,
    latencyMs,
    replayedCount,
    flashEvent,
    instanceId,
    ariaAnnouncement,
    refreshSnapshot,
    refreshAuxiliary,
  };
}
