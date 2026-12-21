/**
 * Pure per-socket replay & live fan-out ordering controller.
 *
 * Guarantees that a reconnecting client specifying `since=<seq>`:
 *   1. Never misses a ball arriving while the DB replay query is in flight.
 *   2. Never receives duplicate balls.
 *   3. Always receives ball messages in strictly ascending `seq` order.
 *
 * How it works:
 *   - On connect, socket enters `replaying` state; live broadcasts are buffered in `pendingLive`.
 *   - When DB replay finishes with `replayBalls`, we sort ascending, send every ball with seq > lastSentSeq.
 *   - Then we drain `pendingLive` (sorted ascending), skipping any ball with seq <= lastSentSeq.
 *   - Finally, switch state to `live`; subsequent balls send immediately if seq > lastSentSeq.
 */
export class SocketReplayController {
  constructor(sinceSeq = 0, sendFn) {
    this.lastSentSeq = Number.isFinite(sinceSeq) && sinceSeq >= 0 ? Math.floor(sinceSeq) : 0;
    this.sendFn = sendFn;
    this.state = 'replaying'; // 'replaying' | 'live' | 'closed'
    this.pendingLive = [];
    this.replayedCount = 0;
  }

  /**
   * Called whenever a live ball event arrives for this match.
   */
  handleLiveBall(ballEvent) {
    if (this.state === 'closed') return false;
    const seq = ballEvent?.seq;
    if (typeof seq !== 'number') {
      // Non-sequenced live message (e.g., chat/commentary/leaderboard) — pass through once live
      if (this.state === 'live') {
        this.sendFn(ballEvent);
        return true;
      }
      this.pendingLive.push({ __raw: true, payload: ballEvent });
      return false;
    }

    if (this.state === 'replaying') {
      this.pendingLive.push(ballEvent);
      return false;
    }

    if (seq > this.lastSentSeq) {
      this.sendFn(ballEvent);
      this.lastSentSeq = seq;
      return true;
    }
    return false;
  }

  /**
   * Called once the historical DB query returns balls with seq > initial sinceSeq.
   * Flushes replay balls first, then any buffered live balls strictly newer than lastSentSeq.
   */
  finishReplay(replayBalls = []) {
    if (this.state === 'closed') return { replayed: 0, flushedLive: 0 };

    const sortedReplay = [...replayBalls].sort((a, b) => a.seq - b.seq);
    for (const ball of sortedReplay) {
      if (ball.seq > this.lastSentSeq) {
        this.sendFn(ball);
        this.lastSentSeq = ball.seq;
        this.replayedCount += 1;
      }
    }

    // Separate buffered sequenced balls from non-sequenced events
    const bufferedBalls = [];
    const bufferedRaw = [];
    for (const item of this.pendingLive) {
      if (item && item.__raw) bufferedRaw.push(item.payload);
      else if (item && typeof item.seq === 'number') bufferedBalls.push(item);
    }
    this.pendingLive = [];

    bufferedBalls.sort((a, b) => a.seq - b.seq);
    let flushedLive = 0;
    for (const ball of bufferedBalls) {
      if (ball.seq > this.lastSentSeq) {
        this.sendFn(ball);
        this.lastSentSeq = ball.seq;
        flushedLive += 1;
      }
    }

    for (const raw of bufferedRaw) {
      this.sendFn(raw);
    }

    this.state = 'live';
    return { replayed: this.replayedCount, flushedLive };
  }

  close() {
    this.state = 'closed';
    this.pendingLive = [];
  }
}
