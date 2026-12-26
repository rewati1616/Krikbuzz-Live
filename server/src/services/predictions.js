import { Prediction } from '../db/models/Prediction.js';

export const BUCKETS = ['0-5', '6-10', '11+'];

export function getBucketForRuns(runs) {
  if (runs <= 5) return '0-5';
  if (runs <= 10) return '6-10';
  return '11+';
}

export function scorePrediction(predictedBucket, actualBucket) {
  const pIdx = BUCKETS.indexOf(predictedBucket);
  const aIdx = BUCKETS.indexOf(actualBucket);
  if (pIdx === -1 || aIdx === -1) return 0;
  const diff = Math.abs(pIdx - aIdx);
  if (diff === 0) return 10;
  if (diff === 1) return 3;
  return 0;
}

export function validatePredictionWindow(snapshot, innings, over) {
  if (![1, 2].includes(innings)) {
    return { ok: false, status: 400, error: 'Innings must be 1 or 2.' };
  }
  if (!Number.isInteger(over) || over < 1 || over > snapshot.oversPerInnings) {
    return {
      ok: false,
      status: 400,
      error: `Over must be an integer between 1 and ${snapshot.oversPerInnings}.`,
    };
  }
  if (snapshot.status === 'completed') {
    return { ok: false, status: 409, error: 'Match has finished. Wait for the next match cycle.' };
  }
  if (innings < snapshot.currentInnings) {
    return { ok: false, status: 409, error: `Innings ${innings} is already over.` };
  }
  if (innings === snapshot.currentInnings && over <= snapshot.startedOver) {
    return {
      ok: false,
      status: 409,
      error: `Over ${over} has already started — predictions are locked once the first ball is bowled.`,
    };
  }
  return { ok: true };
}

export async function settleOverPredictions(matchId, cycle, innings, over, overRuns) {
  const actualBucket = getBucketForRuns(overRuns);
  const pending = await Prediction.find({
    matchId,
    cycle,
    innings,
    over,
    status: 'locked',
  });

  const settled = [];
  for (const pred of pending) {
    const points = scorePrediction(pred.bucket, actualBucket);
    pred.status = 'settled';
    pred.actualRuns = overRuns;
    pred.actualBucket = actualBucket;
    pred.pointsAwarded = points;
    await pred.save();
    settled.push(pred.toObject());
  }
  return { actualBucket, settled };
}

export async function getMatchLeaderboard(matchId) {
  const rows = await Prediction.aggregate([
    { $match: { matchId } },
    {
      $group: {
        _id: '$userId',
        name: { $last: '$userName' },
        points: { $sum: '$pointsAwarded' },
        totalPredictions: { $sum: 1 },
        settledPredictions: {
          $sum: { $cond: [{ $eq: ['$status', 'settled'] }, 1, 0] },
        },
        exactHits: {
          $sum: { $cond: [{ $eq: ['$pointsAwarded', 10] }, 1, 0] },
        },
        adjacentHits: {
          $sum: { $cond: [{ $eq: ['$pointsAwarded', 3] }, 1, 0] },
        },
      },
    },
    { $sort: { points: -1, exactHits: -1, adjacentHits: -1, totalPredictions: 1 } },
    { $limit: 25 },
  ]);

  return rows.map((row, idx) => ({
    rank: idx + 1,
    userId: String(row._id),
    name: row.name,
    points: row.points,
    exactHits: row.exactHits,
    adjacentHits: row.adjacentHits,
    totalPredictions: row.totalPredictions,
    settledPredictions: row.settledPredictions,
  }));
}
