import mongoose from 'mongoose';

const ballSchema = new mongoose.Schema(
  {
    matchId: { type: String, required: true, index: true },
    seq: { type: Number, required: true },
    cycle: { type: Number, required: true, index: true },
    innings: { type: Number, required: true },
    over: { type: Number, required: true }, // 1-indexed over number (e.g. 1 = 0.1..0.6)
    ballInOver: { type: Number, required: true }, // 1..6 for legal balls; previous legal ball + 0 for extras
    overLabel: { type: String, required: true }, // e.g. "1.3" (completed overs.legal balls)
    battingTeam: { type: String, required: true },
    bowlingTeam: { type: String, required: true },
    batter: { type: String, required: true },
    nonStriker: { type: String, required: true },
    bowler: { type: String, required: true },

    // Outcome details
    runsOffBat: { type: Number, default: 0 },
    extras: { type: Number, default: 0 },
    extraType: { type: String, enum: ['none', 'wide', 'noball', 'bye', 'legbye'], default: 'none' },
    totalRuns: { type: Number, default: 0 },
    isLegal: { type: Boolean, default: true },
    isBoundary: { type: Boolean, default: false },
    isSix: { type: Boolean, default: false },
    isWicket: { type: Boolean, default: false },
    wicketType: { type: String, default: null },
    dismissedBatter: { type: String, default: null },
    fielder: { type: String, default: null },
    eventLabel: { type: String, required: true }, // "0", "1", "2", "4", "6", "W", "WD", "NB", "LB1", etc.

    // Cumulative state after this ball (for instant O(1) UI hydration & verification)
    scoreAfter: {
      runs: { type: Number, required: true },
      wickets: { type: Number, required: true },
      legalBalls: { type: Number, required: true },
      overs: { type: String, required: true },
      runRate: { type: Number, required: true },
      target: { type: Number, default: null },
      requiredRuns: { type: Number, default: null },
      ballsRemaining: { type: Number, default: null },
      requiredRunRate: { type: Number, default: null },
    },

    // Non-blocking AI commentary (updated asynchronously after broadcast)
    commentary: { type: String, default: '' },
    commentarySource: { type: String, enum: ['pending', 'ai', 'fallback'], default: 'pending' },
    isInningsEnd: { type: Boolean, default: false },
    isMatchEnd: { type: Boolean, default: false },
    isOverEnd: { type: Boolean, default: false },
    resultText: { type: String, default: '' },
    timestamp: { type: Date, default: Date.now },
  },
  { timestamps: false }
);

// Unique monotonically increasing sequence per match
ballSchema.index({ matchId: 1, seq: 1 }, { unique: true });
ballSchema.index({ matchId: 1, cycle: 1, seq: 1 });
ballSchema.index({ matchId: 1, cycle: 1, innings: 1, over: 1 });

export const Ball = mongoose.model('Ball', ballSchema);
