import { Router } from 'express';
import { Match } from '../db/models/Match.js';
import { Ball } from '../db/models/Ball.js';
import { buildMatchSnapshot } from '../services/scoreboard.js';
import { simulateNextBall } from '../services/simulator.js';
import { requireAdmin, requireAuth } from '../middleware/auth.js';

const router = Router();

router.get('/', async (_req, res, next) => {
  try {
    const matches = await Match.find({}).sort({ createdAt: 1 }).lean();
    const snapshots = await Promise.all(
      matches.map(async (m) => {
        const balls = await Ball.find({ matchId: m.id, cycle: m.cycle }).sort({ seq: 1 }).lean();
        return buildMatchSnapshot(m, balls);
      })
    );
    res.json({ matches: snapshots });
  } catch (err) {
    next(err);
  }
});

router.get('/:id', async (req, res, next) => {
  try {
    const match = await Match.findOne({ id: req.params.id }).lean();
    if (!match) {
      return res.status(404).json({ error: 'Match not found.' });
    }
    const balls = await Ball.find({ matchId: match.id, cycle: match.cycle }).sort({ seq: 1 }).lean();
    return res.json({ match: buildMatchSnapshot(match, balls) });
  } catch (err) {
    return next(err);
  }
});

router.get('/:id/balls', async (req, res, next) => {
  try {
    const match = await Match.findOne({ id: req.params.id }).lean();
    if (!match) {
      return res.status(404).json({ error: 'Match not found.' });
    }

    const sinceRaw = req.query.since;
    const hasSince = sinceRaw !== undefined && sinceRaw !== '' && !Number.isNaN(Number(sinceRaw));
    const since = hasSince ? Math.max(0, Math.floor(Number(sinceRaw))) : 0;

    const query =
      since > 0
        ? { matchId: match.id, seq: { $gt: since } }
        : { matchId: match.id, cycle: match.cycle };

    const balls = await Ball.find(query).sort({ seq: 1 }).lean();
    return res.json({ balls });
  } catch (err) {
    return next(err);
  }
});

router.post('/:id/simulate', requireAuth, requireAdmin, async (req, res, next) => {
  try {
    const match = await Match.findOne({ id: req.params.id }).lean();
    if (!match) {
      return res.status(404).json({ error: 'Match not found.' });
    }

    const body = req.body && Object.keys(req.body).length > 0 ? req.body.override || req.body : null;
    const allowedOverride =
      body && (body.runsBatter !== undefined || body.extraType !== undefined || body.isWicket !== undefined)
        ? {
            extraType: body.extraType || 'none',
            runsBatter: Number(body.runsBatter || 0),
            runsExtras: Number(body.runsExtras || 0),
            isWicket: Boolean(body.isWicket),
            wicketType: body.wicketType || 'caught',
          }
        : null;

    const result = await simulateNextBall(match.id, allowedOverride);
    return res.status(201).json(result);
  } catch (err) {
    return next(err);
  }
});

export default router;
