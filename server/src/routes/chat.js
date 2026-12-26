import { Router } from 'express';
import { Match } from '../db/models/Match.js';
import { ChatMessage } from '../db/models/ChatMessage.js';
import { requireAuth } from '../middleware/auth.js';
import { chatRateLimitMiddleware, chatRateLimiter } from '../middleware/rateLimit.js';
import { moderateChatMessage } from '../services/ai.js';
import { pubsub } from '../services/pubsub.js';

const router = Router();

router.get('/:id/chat', async (req, res, next) => {
  try {
    const match = await Match.findOne({ id: req.params.id }).lean();
    if (!match) {
      return res.status(404).json({ error: 'Match not found.' });
    }

    const recent = await ChatMessage.find({ matchId: match.id })
      .sort({ createdAt: -1 })
      .limit(60)
      .lean();

    return res.json({
      messages: recent.reverse(),
    });
  } catch (err) {
    return next(err);
  }
});

router.post('/:id/chat', requireAuth, chatRateLimitMiddleware, async (req, res, next) => {
  try {
    const match = await Match.findOne({ id: req.params.id }).lean();
    if (!match) {
      return res.status(404).json({ error: 'Match not found.' });
    }

    const text = String(req.body?.text || '').trim();
    const moderation = await moderateChatMessage(text);
    if (!moderation.allowed) {
      return res.status(422).json({
        error: moderation.reason || 'Message blocked by chat moderation.',
      });
    }

    const doc = await ChatMessage.create({
      matchId: match.id,
      userId: req.user.id,
      userName: req.user.name,
      userRole: req.user.role,
      text,
    });

    const message = doc.toObject();
    await pubsub.publish(match.id, {
      type: 'chat',
      message,
    });

    const remaining = chatRateLimiter.getRemaining(`user:${req.user.id}`);
    return res.status(201).json({ message, remaining });
  } catch (err) {
    return next(err);
  }
});

export default router;
