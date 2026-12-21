import mongoose from 'mongoose';

const playerSchema = new mongoose.Schema(
  {
    id: { type: String, required: true },
    name: { type: String, required: true },
    role: { type: String, enum: ['bat', 'bowl', 'all', 'wk'], default: 'bat' },
    battingStyle: { type: String, default: 'RHB' },
    bowlingStyle: { type: String, default: '' },
  },
  { _id: false }
);

const inningsSummarySchema = new mongoose.Schema(
  {
    innings: { type: Number, required: true },
    battingTeam: { type: String, required: true },
    score: { type: String, required: true },
    headline: { type: String, required: true },
    highlights: [{ type: String }],
    source: { type: String, enum: ['ai', 'fallback'], default: 'fallback' },
    generatedAt: { type: Date, default: Date.now },
  },
  { _id: false }
);

const matchSchema = new mongoose.Schema(
  {
    matchId: { type: String, required: true, unique: true, index: true },
    title: { type: String, required: true },
    series: { type: String, default: 'India AI Open Premier T5' },
    venue: { type: String, default: 'Wankhede Stadium, Mumbai' },
    format: { type: String, default: 'T5' },
    totalOvers: { type: Number, default: 5 },
    status: { type: String, enum: ['live', 'innings_break', 'completed', 'scheduled'], default: 'live' },
    cycle: { type: Number, default: 1 },
    lastSeq: { type: Number, default: 0 },
    currentInnings: { type: Number, default: 1 },
    teams: {
      teamA: {
        code: String,
        name: String,
        shortName: String,
        color: String,
        players: [playerSchema],
      },
      teamB: {
        code: String,
        name: String,
        shortName: String,
        color: String,
        players: [playerSchema],
      },
    },
    inningsSummaries: [inningsSummarySchema],
    toss: { type: String, default: '' },
    result: { type: String, default: '' },
    nextCycleAt: { type: Date, default: null },
  },
  { timestamps: true }
);

export const Match = mongoose.model('Match', matchSchema);
