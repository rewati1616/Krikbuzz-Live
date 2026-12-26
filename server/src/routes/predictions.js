import { Router } from 'express';
import { Match } from '../db/models/Match.js';
import { Ball } from '../db/models/Ball.js';
import { Prediction } from '../db/models/Prediction.js';
import { requireAuth } from '../middleware/auth.js';
import { buildMatchSnapshot } from '../services/scoreboard.js';
import { BUCKETS, getMatchLeaderboard, validatePredictionWindow } from '../services/predictions.js';

const router = Router();

router.get('/:id/predictions', requireAuth, async (req, res, next) => {
  try {
    const match = await Match.findOne({ id: req.params.id }).lean();
    if (!match) {
      return res.status(404).json({ error: 'Match not found.' });
    }
    const predictions = await Prediction.find({
      matchId: match.id,
      cycle: match.cycle,
      userId: req.user.id,
    })
      .sort({ innings: 1, over: 1 })
      .lean();
    return res.json({ predictions });
  } catch (err) {
    return next(err);
  }
});

router.post('/:id/predictions', requireAuth, async (req, res, next) => {
  try {
    const match = await Match.findOne({ id: req.params.id }).lean();
    if (!match) {
      return res.status(404).json({ error: 'Match not found.' });
    }

    const innings = Number(req.body?.innings);
    const over = Number(req.body?.over);
    const bucket = String(req.body?.bucket || '').trim();

    if (!BUCKETS.includes(bucket)) {
      return res.status(400).json({ error: 'Bucket must be one of: 0-5, 6-10, 11+.' });
    }

    const balls = await Ball.find({ matchId: match.id, cycle: match.cycle }).sort({ seq: 1 }).lean();
    const snapshot = buildMatchSnapshot(match, balls);

    const check = validatePredictionWindow(snapshot, innings, over);
    if (!check.ok) {
      return res.status(check.status).json({ error: check.error });
    }

    const existing = await Prediction.findOne({
      matchId: match.id,
      cycle: match.cycle,
      userId: req.user.id,
      innings,
      over,
    });
    if (existing) {
      return res.status(409).json({
        error: `You already locked "${existing.bucket}" for Innings ${innings}, Over ${over}.`,
      });
    }

    const prediction = await Prediction.create({
      matchId: match.id,
      cycle: match.cycle,
      userId: req.user.id,
      userName: req.user.name,
      innings,
      over,
      bucket,
      status: 'locked',
    });

    return res.status(201).json({ prediction: prediction.toObject() });
  } catch (err) {
    if (err?.code === 11000) {
      return res.status(409).json({ error: 'You have already locked a prediction for this over.' });
    }
    return next(err);
  }
});

router.get('/:id/leaderboard', async (req, res, next) => {
  try {
    const match = await Match.findOne({ id: req.params.id }).lean();
    if (!match) {
      return res.status(404).json({ error: 'Match not found.' });
    }
    const leaderboard = await getMatchLeaderboard(match.id);
    return res.json({ leaderboard });
  } catch (err) {
    return next(err);
  }
});

export default router;
