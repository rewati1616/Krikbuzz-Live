import { Router } from 'express';
import { Match } from '../db/models/Match.js';
import { Ball } from '../db/models/Ball.js';
import { buildMatchSnapshot } from '../services/scoreboard.js';
import { answerMatchQuestion } from '../services/ai.js';

const router = Router();

router.post('/:id/ask', async (req, res, next) => {
  try {
    const match = await Match.findOne({ id: req.params.id }).lean();
    if (!match) {
      return res.status(404).json({ error: 'Match not found.' });
    }

    const question = String(req.body?.question || '').trim();
    if (!question) {
      return res.status(400).json({ error: 'Please ask a question about the match.' });
    }

    const balls = await Ball.find({ matchId: match.id, cycle: match.cycle }).sort({ seq: 1 }).lean();
    const snapshot = buildMatchSnapshot(match, balls);
    const result = await answerMatchQuestion(question, snapshot);

    return res.json(result);
  } catch (err) {
    return next(err);
  }
});

export default router;
