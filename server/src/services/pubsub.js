import { EventEmitter } from 'node:events';
import { randomUUID } from 'node:crypto';
import Redis from 'ioredis';
import { config } from '../config.js';

class PubSubBus {
  constructor() {
    this.instanceId = randomUUID().slice(0, 8);
    this.local = new EventEmitter();
    this.local.setMaxListeners(0);
    this.pub = null;
    this.sub = null;
    this.mode = 'memory';
  }

  async init() {
    if (!config.redisUrl) {
      this.mode = 'memory';
      return;
    }

    try {
      this.pub = new Redis(config.redisUrl, { lazyConnect: true, maxRetriesPerRequest: 2 });
      this.sub = new Redis(config.redisUrl, { lazyConnect: true, maxRetriesPerRequest: 2 });
      await Promise.all([this.pub.connect(), this.sub.connect()]);
      await this.sub.psubscribe('krikbuzz:match:*');

      this.sub.on('pmessage', (_pattern, channel, raw) => {
        try {
          const event = JSON.parse(raw);
          this.local.emit(channel, event);
        } catch {
          // Ignore malformed external payload
        }
      });

      this.mode = 'redis';
      console.log(`[pubsub] Redis pub/sub enabled (instance ${this.instanceId})`);
    } catch (err) {
      console.warn(`[pubsub] Redis unavailable (${err.message}); falling back to in-memory bus.`);
      await this.close();
      this.mode = 'memory';
    }
  }

  async publish(matchId, event) {
    const channel = `krikbuzz:match:${matchId}`;
    const envelope = { ...event, matchId, originInstance: this.instanceId };

    if (this.mode === 'redis' && this.pub) {
      await this.pub.publish(channel, JSON.stringify(envelope));
      return;
    }

    this.local.emit(channel, envelope);
  }

  subscribe(matchId, handler) {
    const channel = `krikbuzz:match:${matchId}`;
    this.local.on(channel, handler);
    return () => this.local.off(channel, handler);
  }

  async close() {
    if (this.pub) {
      try {
        await this.pub.quit();
      } catch {
        this.pub.disconnect();
      }
      this.pub = null;
    }
    if (this.sub) {
      try {
        await this.sub.quit();
      } catch {
        this.sub.disconnect();
      }
      this.sub = null;
    }
  }
}

export const pubsub = new PubSubBus();
