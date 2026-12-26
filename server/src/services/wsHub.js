import { WebSocketServer, WebSocket } from 'ws';
import { Ball } from '../db/models/Ball.js';
import { pubsub } from './pubsub.js';

export class WsHub {
  constructor() {
    this.wss = null;
    this.rooms = new Map(); // matchId -> Set<clientState>
    this.unsubscribers = new Map(); // matchId -> fn
    this.heartbeatTimer = null;
  }

  attach(server) {
    this.wss = new WebSocketServer({ noServer: true });

    server.on('upgrade', (req, socket, head) => {
      let url;
      try {
        url = new URL(req.url, `http://${req.headers.host || 'localhost'}`);
      } catch {
        socket.destroy();
        return;
      }

      if (url.pathname !== '/ws') {
        socket.destroy();
        return;
      }

      this.wss.handleUpgrade(req, socket, head, (ws) => {
        this.handleConnection(ws, url);
      });
    });

    this.heartbeatTimer = setInterval(() => {
      if (!this.wss) return;
      for (const client of this.wss.clients) {
        if (client.isAlive === false) {
          client.terminate();
          continue;
        }
        client.isAlive = false;
        client.ping();
      }
    }, 25_000);
    this.heartbeatTimer.unref();
  }

  ensureRoomSubscribed(matchId) {
    if (!this.rooms.has(matchId)) {
      this.rooms.set(matchId, new Set());
    }
    if (!this.unsubscribers.has(matchId)) {
      const unsub = pubsub.subscribe(matchId, (event) => {
        this.broadcastToRoom(matchId, event);
      });
      this.unsubscribers.set(matchId, unsub);
    }
  }

  async handleConnection(ws, url) {
    const matchId = url.searchParams.get('matchId') || 'demo';
    const sinceParam = url.searchParams.get('since');
    const hasSince = sinceParam !== null && sinceParam !== '' && !Number.isNaN(Number(sinceParam));
    const sinceSeq = hasSince ? Math.max(0, Math.floor(Number(sinceParam))) : 0;

    ws.isAlive = true;
    ws.on('pong', () => {
      ws.isAlive = true;
    });

    const clientState = {
      ws,
      matchId,
      replaying: true,
      buffer: [],
      lastSentSeq: sinceSeq,
    };

    this.ensureRoomSubscribed(matchId);
    const room = this.rooms.get(matchId);
    room.add(clientState);

    ws.on('close', () => {
      room.delete(clientState);
    });

    ws.on('error', () => {
      room.delete(clientState);
    });

    try {
      // Query missed balls strictly after sinceSeq, in ascending seq order
      const missedBalls = await Ball.find({
        matchId,
        seq: { $gt: sinceSeq },
      })
        .sort({ seq: 1 })
        .lean();

      if (ws.readyState !== WebSocket.OPEN) return;

      for (const ball of missedBalls) {
        if (ball.seq > clientState.lastSentSeq) {
          ws.send(JSON.stringify({ type: 'ball', ...ball }));
          clientState.lastSentSeq = ball.seq;
        }
      }

      // Drain any live events that arrived while querying MongoDB, preserving order
      for (const item of clientState.buffer) {
        if (item.event.type === 'ball') {
          if (item.event.seq > clientState.lastSentSeq) {
            ws.send(item.serialized);
            clientState.lastSentSeq = item.event.seq;
          }
        } else {
          ws.send(item.serialized);
        }
      }
      clientState.buffer.length = 0;
      clientState.replaying = false;
    } catch (err) {
      clientState.replaying = false;
      clientState.buffer.length = 0;
      if (ws.readyState === WebSocket.OPEN) {
        ws.send(JSON.stringify({ type: 'error', error: 'Failed to replay missed balls.' }));
      }
    }
  }

  broadcastToRoom(matchId, event) {
    const room = this.rooms.get(matchId);
    if (!room || room.size === 0) return;

    const serialized = JSON.stringify(event);

    for (const client of room) {
      if (client.ws.readyState !== WebSocket.OPEN) continue;

      if (client.replaying) {
        client.buffer.push({ event, serialized });
        continue;
      }

      if (event.type === 'ball') {
        if (event.seq <= client.lastSentSeq) continue;
        client.lastSentSeq = event.seq;
      }
      client.ws.send(serialized);
    }
  }

  getClientCount(matchId) {
    return this.rooms.get(matchId)?.size || 0;
  }

  close() {
    if (this.heartbeatTimer) {
      clearInterval(this.heartbeatTimer);
      this.heartbeatTimer = null;
    }
    for (const unsub of this.unsubscribers.values()) {
      unsub();
    }
    this.unsubscribers.clear();
    this.rooms.clear();
    if (this.wss) {
      for (const client of this.wss.clients) {
        client.terminate();
      }
      this.wss.close();
      this.wss = null;
    }
  }
}

export const wsHub = new WsHub();
