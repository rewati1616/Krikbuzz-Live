import mongoose from 'mongoose';
import { wrapWithLocalFallback } from '../localModel.js';

const predictionSchema = new mongoose.Schema(
  {
    matchId: { type: String, required: true },
    cycle: { type: Number, required: true, default: 1 },
    userId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
    userName: { type: String, required: true },
    innings: { type: Number, required: true, enum: [1, 2] },
    over: { type: Number, required: true, min: 1 },
    bucket: { type: String, required: true, enum: ['0-5', '6-10', '11+'] },
    status: { type: String, enum: ['locked', 'settled'], default: 'locked' },
    actualRuns: { type: Number, default: null },
    actualBucket: { type: String, default: null },
    pointsAwarded: { type: Number, default: 0 },
  },
  { timestamps: true }
);

predictionSchema.index(
  { matchId: 1, cycle: 1, userId: 1, innings: 1, over: 1 },
  { unique: true }
);

const MongoosePrediction = mongoose.model('Prediction', predictionSchema);

export const Prediction = wrapWithLocalFallback(MongoosePrediction, {
  name: 'predictions',
  uniqueKeys: [['matchId', 'cycle', 'userId', 'innings', 'over']],
  defaults: {
    cycle: 1,
    status: 'locked',
    actualRuns: null,
    actualBucket: null,
    pointsAwarded: 0,
  },
});
