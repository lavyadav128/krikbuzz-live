import mongoose from 'mongoose';

const leaderboardEntrySchema = new mongoose.Schema(
  {
    matchId: { type: String, required: true, index: true },
    userId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
    userName: { type: String, required: true },
    points: { type: Number, default: 0, index: true },
    exactHits: { type: Number, default: 0 },
    adjacentHits: { type: Number, default: 0 },
    totalPredictions: { type: Number, default: 0 },
    currentStreak: { type: Number, default: 0 },
    bestStreak: { type: Number, default: 0 },
  },
  { timestamps: true }
);

leaderboardEntrySchema.index({ matchId: 1, userId: 1 }, { unique: true });
leaderboardEntrySchema.index({ matchId: 1, points: -1, exactHits: -1, updatedAt: 1 });

export const LeaderboardEntry = mongoose.model('LeaderboardEntry', leaderboardEntrySchema);
