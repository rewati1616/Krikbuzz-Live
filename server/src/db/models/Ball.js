import mongoose from 'mongoose';
import { wrapWithLocalFallback } from '../localModel.js';

const ballSchema = new mongoose.Schema(
  {
    matchId: { type: String, required: true, index: true },
    cycle: { type: Number, required: true, default: 1 },
    seq: { type: Number, required: true },
    innings: { type: Number, required: true, enum: [1, 2] },
    over: { type: Number, required: true },
    ballInOver: { type: Number, required: true },
    overBall: { type: String, required: true },
    isLegal: { type: Boolean, required: true, default: true },
    extraType: {
      type: String,
      enum: ['none', 'wide', 'noball', 'bye', 'legbye'],
      default: 'none',
    },
    runsBatter: { type: Number, required: true, default: 0 },
    runsExtras: { type: Number, required: true, default: 0 },
    runsTotal: { type: Number, required: true, default: 0 },
    isWicket: { type: Boolean, required: true, default: false },
    wicketType: { type: String, default: null },
    dismissedBatter: { type: String, default: null },
    batter: { type: String, required: true },
    nonStriker: { type: String, required: true },
    bowler: { type: String, required: true },
    shotType: { type: String, default: '' },
    commentary: { type: String, required: true },
    commentarySource: {
      type: String,
      enum: ['ai', 'grounded'],
      default: 'grounded',
    },
    timestamp: { type: Date, default: Date.now },
  },
  { versionKey: false }
);

ballSchema.index({ matchId: 1, seq: 1 }, { unique: true });
ballSchema.index({ matchId: 1, cycle: 1, seq: 1 });

const MongooseBall = mongoose.model('Ball', ballSchema);

export const Ball = wrapWithLocalFallback(MongooseBall, {
  name: 'balls',
  uniqueKeys: [['matchId', 'seq']],
  defaults: {
    cycle: 1,
    isLegal: true,
    extraType: 'none',
    runsBatter: 0,
    runsExtras: 0,
    runsTotal: 0,
    isWicket: false,
    wicketType: null,
    dismissedBatter: null,
    shotType: '',
    commentarySource: 'grounded',
  },
});
