import mongoose from 'mongoose';
import { wrapWithLocalFallback } from '../localModel.js';

const teamSchema = new mongoose.Schema(
  {
    code: { type: String, required: true },
    name: { type: String, required: true },
    players: { type: [String], default: [] },
  },
  { _id: false }
);

const inningsSummarySchema = new mongoose.Schema(
  {
    innings: { type: Number, required: true },
    battingTeam: { type: String, required: true },
    score: { type: String, required: true },
    overs: { type: String, required: true },
    highlights: { type: [String], default: [] },
    generatedBy: { type: String, default: 'grounded' },
    createdAt: { type: Date, default: Date.now },
  },
  { _id: false }
);

const matchSchema = new mongoose.Schema(
  {
    id: { type: String, required: true, unique: true, index: true },
    title: { type: String, required: true },
    format: { type: String, default: 'T6 Blitz' },
    venue: { type: String, default: 'Wankhede Stadium, Mumbai' },
    status: {
      type: String,
      enum: ['upcoming', 'live', 'innings_break', 'completed'],
      default: 'live',
    },
    oversPerInnings: { type: Number, default: 6 },
    cycle: { type: Number, default: 1 },
    lastSeq: { type: Number, default: 0 },
    tossWinner: { type: String, default: 'IND' },
    tossDecision: { type: String, default: 'bat' },
    teams: {
      home: { type: teamSchema, required: true },
      away: { type: teamSchema, required: true },
    },
    currentInnings: { type: Number, default: 1 },
    battingTeamCode: { type: String, required: true },
    bowlingTeamCode: { type: String, required: true },
    target: { type: Number, default: null },
    inningsSummaries: { type: [inningsSummarySchema], default: [] },
    resultText: { type: String, default: '' },
  },
  { timestamps: true }
);

const MongooseMatch = mongoose.model('Match', matchSchema);

export const Match = wrapWithLocalFallback(MongooseMatch, {
  name: 'matches',
  uniqueKeys: [['id']],
  defaults: {
    format: 'T6 Blitz',
    venue: 'Wankhede Stadium, Mumbai',
    status: 'live',
    oversPerInnings: 6,
    cycle: 1,
    lastSeq: 0,
    currentInnings: 1,
    target: null,
    inningsSummaries: [],
    resultText: '',
  },
});
