import { describe, it, expect } from 'vitest';
import { SocketReplayController } from '../src/ws/replayQueue.js';

describe('SocketReplayController', () => {
  it('replays missed balls in strict ascending order with zero duplicates when live balls arrive mid-replay', () => {
    const received = [];
    const ctrl = new SocketReplayController(2, (evt) => received.push(evt));

    // Simulate live balls #4 and #5 arriving WHILE DB query for since=2 is still in flight
    ctrl.handleLiveBall({ type: 'ball', seq: 4 });
    ctrl.handleLiveBall({ type: 'ball', seq: 5 });
    expect(received).toHaveLength(0); // Buffered while replaying

    // Now DB replay returns balls #3 and #4 (overlap on #4!)
    const summary = ctrl.finishReplay([
      { type: 'ball', seq: 4, replayed: true },
      { type: 'ball', seq: 3, replayed: true },
    ]);

    expect(summary.replayed).toBe(2); // #3 and #4
    expect(summary.flushedLive).toBe(1); // #5 only (#4 deduplicated!)
    expect(received.map((r) => r.seq)).toEqual([3, 4, 5]);

    // Subsequent live balls
    ctrl.handleLiveBall({ type: 'ball', seq: 5 }); // duplicate ignored
    ctrl.handleLiveBall({ type: 'ball', seq: 6 });
    expect(received.map((r) => r.seq)).toEqual([3, 4, 5, 6]);
  });

  it('buffers non-sequenced events (chat/commentary) until after replay finishes', () => {
    const received = [];
    const ctrl = new SocketReplayController(1, (evt) => received.push(evt));

    ctrl.handleLiveBall({ type: 'chat', text: 'SIX!' });
    ctrl.handleLiveBall({ type: 'ball', seq: 3 });
    ctrl.finishReplay([{ type: 'ball', seq: 2 }]);

    expect(received.map((e) => e.type)).toEqual(['ball', 'ball', 'chat']);
    expect(received[0].seq).toBe(2);
    expect(received[1].seq).toBe(3);
  });
});
