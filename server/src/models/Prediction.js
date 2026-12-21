import mongoose from 'mongoose';

const predictionSchema = new mongoose.Schema(
  {
    matchId: { type: String, required: true, index: true },
    cycle: { type: Number, required: true, index: true },
    innings: { type: Number, required: true },
    over: { type: Number, required: true }, // 1-indexed over number
    userId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true, index: true },
    userName: { type: String, required: true },
    bucket: { type: String, enum: ['0-5', '6-10', '11+'], required: true },
    status: { type: String, enum: ['pending', 'scored'], default: 'pending', index: true },
    actualRuns: { type: Number, default: null },
    actualBucket: { type: String, enum: ['0-5', '6-10', '11+', null], default: null },
    pointsAwarded: { type: Number, default: 0 },
  },
  { timestamps: true }
);

// Strictly enforce one prediction per fan per over at the database layer
predictionSchema.index(
  { matchId: 1, cycle: 1, innings: 1, over: 1, userId: 1 },
  { unique: true }
);

export const Prediction = mongoose.model('Prediction', predictionSchema);
