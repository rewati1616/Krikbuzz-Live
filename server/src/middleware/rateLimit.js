export class SlidingWindowLimiter {
  constructor(maxRequests = 5, windowMs = 10_000) {
    this.maxRequests = maxRequests;
    this.windowMs = windowMs;
    this.buckets = new Map();
  }

  check(key, now = Date.now()) {
    const timestamps = (this.buckets.get(key) || []).filter((ts) => now - ts < this.windowMs);
    if (timestamps.length >= this.maxRequests) {
      this.buckets.set(key, timestamps);
      const oldest = timestamps[0];
      const retryAfterMs = Math.max(100, this.windowMs - (now - oldest));
      return {
        allowed: false,
        remaining: 0,
        retryAfterMs,
      };
    }

    timestamps.push(now);
    this.buckets.set(key, timestamps);
    return {
      allowed: true,
      remaining: this.maxRequests - timestamps.length,
      retryAfterMs: 0,
    };
  }

  getRemaining(key, now = Date.now()) {
    const timestamps = (this.buckets.get(key) || []).filter((ts) => now - ts < this.windowMs);
    this.buckets.set(key, timestamps);
    return Math.max(0, this.maxRequests - timestamps.length);
  }

  reset(key) {
    if (key) {
      this.buckets.delete(key);
    } else {
      this.buckets.clear();
    }
  }
}

export const chatRateLimiter = new SlidingWindowLimiter(5, 10_000);

export function chatRateLimitMiddleware(req, res, next) {
  const key = req.user ? `user:${req.user.id}` : `ip:${req.ip}`;
  const result = chatRateLimiter.check(key);
  res.setHeader('X-RateLimit-Limit', String(chatRateLimiter.maxRequests));
  res.setHeader('X-RateLimit-Remaining', String(result.remaining));

  if (!result.allowed) {
    const retryAfterSec = Math.ceil(result.retryAfterMs / 1000);
    res.setHeader('Retry-After', String(retryAfterSec));
    return res.status(429).json({
      error: `Easy there — max 5 messages per 10 seconds. Try again in ${retryAfterSec}s.`,
      retryAfterMs: result.retryAfterMs,
      remaining: 0,
    });
  }
  return next();
}
