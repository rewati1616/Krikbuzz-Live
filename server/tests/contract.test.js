import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import WebSocket from 'ws';

import { connectDB, disconnectDB } from '../src/db/connect.js';
import { clearLocalDb, enableLocalDb } from '../src/db/localModel.js';
import { createApp } from '../src/app.js';
import { pubsub } from '../src/services/pubsub.js';
import { wsHub } from '../src/services/wsHub.js';
import { seedDatabase } from '../src/services/seed.js';
import { simulateNextBall } from '../src/services/simulator.js';
import { config } from '../src/config.js';

config.useMemoryDb = true;
config.simulatorEnabled = false;
config.jwtSecret = 'test-secret-key';

let server;
let baseUrl;
let wsBaseUrl;
let fanToken;
let adminToken;

async function apiFetch(path, { method = 'GET', body, token } = {}) {
  const headers = { 'Content-Type': 'application/json' };
  if (token) headers.Authorization = `Bearer ${token}`;
  const res = await fetch(`${baseUrl}${path}`, {
    method,
    headers,
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });
  const data = await res.json().catch(() => ({}));
  return { status: res.status, data };
}

test.before(async () => {
  clearLocalDb();
  enableLocalDb(null);
  await pubsub.init();
  await seedDatabase();
  await simulateNextBall('demo', { extraType: 'none', runsBatter: 4, isWicket: false });
  await simulateNextBall('demo', { extraType: 'none', runsBatter: 1, isWicket: false });

  const app = createApp();
  server = http.createServer(app);
  wsHub.attach(server);

  await new Promise((resolve) => {
    server.listen(0, '127.0.0.1', resolve);
  });
  const { port } = server.address();
  baseUrl = `http://127.0.0.1:${port}`;
  wsBaseUrl = `ws://127.0.0.1:${port}`;
});

test.after(async () => {
  wsHub.close();
  await pubsub.close();
  if (server) {
    server.closeAllConnections?.();
    await new Promise((resolve) => server.close(resolve));
  }
  await disconnectDB();
});

test('GET /api/health returns { status: "ok" }', async () => {
  const { status, data } = await apiFetch('/api/health');
  assert.equal(status, 200);
  assert.equal(data.status, 'ok');
});

test('Auth signup enforces fan role and login works for fan and admin', async () => {
  // Attempt privilege escalation on signup
  const signup = await apiFetch('/api/auth/signup', {
    method: 'POST',
    body: {
      email: 'priya@example.com',
      password: 'Password123',
      name: 'Priya',
      role: 'admin',
    },
  });
  assert.equal(signup.status, 201);
  assert.ok(signup.data.token);
  assert.equal(signup.data.user.role, 'fan');
  fanToken = signup.data.token;

  const loginFan = await apiFetch('/api/auth/login', {
    method: 'POST',
    body: { email: 'priya@example.com', password: 'Password123' },
  });
  assert.equal(loginFan.status, 200);
  assert.ok(loginFan.data.token);

  const loginAdmin = await apiFetch('/api/auth/login', {
    method: 'POST',
    body: { email: config.adminEmail, password: config.adminPassword },
  });
  assert.equal(loginAdmin.status, 200);
  assert.equal(loginAdmin.data.user.role, 'admin');
  adminToken = loginAdmin.data.token;
});

test('POST /api/matches/:id/simulate is admin-only', async () => {
  const unauth = await apiFetch('/api/matches/demo/simulate', { method: 'POST' });
  assert.equal(unauth.status, 401);

  const asFan = await apiFetch('/api/matches/demo/simulate', {
    method: 'POST',
    token: fanToken,
  });
  assert.equal(asFan.status, 403);

  const asAdmin = await apiFetch('/api/matches/demo/simulate', {
    method: 'POST',
    token: adminToken,
    body: { extraType: 'none', runsBatter: 6, isWicket: false },
  });
  assert.equal(asAdmin.status, 201);
  assert.equal(asAdmin.data.ball.seq, 3);
  assert.equal(asAdmin.data.ball.runsTotal, 6);
});

test('GET /api/matches and GET /api/matches/:id/balls?since=<seq> contract', async () => {
  const matchesRes = await apiFetch('/api/matches');
  assert.equal(matchesRes.status, 200);
  const demo = matchesRes.data.matches.find((m) => m.id === 'demo');
  assert.ok(demo);
  assert.equal(demo.runs, 11);
  assert.equal(demo.overs, '0.3');

  const replayRes = await apiFetch('/api/matches/demo/balls?since=1');
  assert.equal(replayRes.status, 200);
  assert.deepEqual(
    replayRes.data.balls.map((b) => b.seq),
    [2, 3]
  );
});

test('Predictions: lock started over, prevent double prediction, score on over end, and update leaderboard', async () => {
  // Over 1 has already started (3 balls bowled) -> should reject
  const startedRes = await apiFetch('/api/matches/demo/predictions', {
    method: 'POST',
    token: fanToken,
    body: { innings: 1, over: 1, bucket: '6-10' },
  });
  assert.equal(startedRes.status, 409);

  // Over 2 has not started -> allow
  const okRes = await apiFetch('/api/matches/demo/predictions', {
    method: 'POST',
    token: fanToken,
    body: { innings: 1, over: 2, bucket: '6-10' },
  });
  assert.equal(okRes.status, 201);

  // Duplicate prediction for same fan & over -> reject 409
  const dupRes = await apiFetch('/api/matches/demo/predictions', {
    method: 'POST',
    token: fanToken,
    body: { innings: 1, over: 2, bucket: '11+' },
  });
  assert.equal(dupRes.status, 409);

  // Finish over 1 (3 more legal balls) and bowl over 2 (6 balls totaling 8 runs -> bucket 6-10)
  for (let i = 0; i < 3; i += 1) {
    await apiFetch('/api/matches/demo/simulate', {
      method: 'POST',
      token: adminToken,
      body: { extraType: 'none', runsBatter: 1, isWicket: false },
    });
  }
  const over2Runs = [2, 1, 0, 4, 1, 0]; // sum = 8 -> bucket '6-10' -> 10 pts
  for (const r of over2Runs) {
    await apiFetch('/api/matches/demo/simulate', {
      method: 'POST',
      token: adminToken,
      body: { extraType: 'none', runsBatter: r, isWicket: false },
    });
  }

  const lbRes = await apiFetch('/api/matches/demo/leaderboard');
  assert.equal(lbRes.status, 200);
  const priya = lbRes.data.leaderboard.find((r) => r.name === 'Priya');
  assert.ok(priya);
  assert.equal(priya.points, 10);
  assert.equal(priya.exactHits, 1);
});

test('Fan chat: moderation blocks abuse with 422 and rate limit blocks >5 msgs/10s with 429', async () => {
  const abusive = await apiFetch('/api/matches/demo/chat', {
    method: 'POST',
    token: fanToken,
    body: { text: 'What a stupid moron!' },
  });
  assert.equal(abusive.status, 422);

  // Send 5 valid messages quickly -> 201, 6th -> 429
  // (Note: the 422 call above consumed 1 slot in the 5/10s limiter, so let's sign up a fresh user to test exact 5 allowed + 6th 429)
  const freshUser = await apiFetch('/api/auth/signup', {
    method: 'POST',
    body: { email: 'kabir@example.com', password: 'Password123', name: 'Kabir' },
  });
  const kToken = freshUser.data.token;

  for (let i = 1; i <= 5; i += 1) {
    const res = await apiFetch('/api/matches/demo/chat', {
      method: 'POST',
      token: kToken,
      body: { text: `Go India! #${i}` },
    });
    assert.equal(res.status, 201);
  }

  const sixth = await apiFetch('/api/matches/demo/chat', {
    method: 'POST',
    token: kToken,
    body: { text: 'One too many' },
  });
  assert.equal(sixth.status, 429);
});

test('Ask the match: grounded answers and out-of-scope refusal', async () => {
  const top = await apiFetch('/api/matches/demo/ask', {
    method: 'POST',
    body: { question: 'Who is the top scorer?' },
  });
  assert.equal(top.status, 200);
  assert.ok(top.data.answer.length > 5);
  assert.equal(top.data.refused, false);

  const oos = await apiFetch('/api/matches/demo/ask', {
    method: 'POST',
    body: { question: 'What was the ball speed in kmph?' },
  });
  assert.equal(oos.status, 200);
  assert.equal(oos.data.refused, true);
});

test('WebSocket reconnect replay sends missed balls in order before live ones, and 50 clients receive live ball < 1s', async () => {
  // Reconnect with since=5 and verify balls 6..12 arrive in strict order before live ball 13
  const wsReplay = new WebSocket(`${wsBaseUrl}/ws?matchId=demo&since=5`);
  const replaySeqs = [];

  await new Promise((resolve, reject) => {
    const timeout = setTimeout(() => reject(new Error('Replay timed out')), 4000);
    wsReplay.on('message', (raw) => {
      const msg = JSON.parse(raw.toString());
      if (msg.type === 'ball') {
        replaySeqs.push(msg.seq);
        if (msg.seq === 12) {
          clearTimeout(timeout);
          resolve();
        }
      }
    });
  });

  assert.deepEqual(replaySeqs, [6, 7, 8, 9, 10, 11, 12]);
  wsReplay.close();

  // Connect 50 simultaneous WebSocket clients with since=12
  const clients = await Promise.all(
    Array.from({ length: 50 }, () => {
      return new Promise((resolve, reject) => {
        const ws = new WebSocket(`${wsBaseUrl}/ws?matchId=demo&since=12`);
        ws.once('open', () => resolve(ws));
        ws.once('error', reject);
      });
    })
  );

  // Wait for server to register all 50 subscriptions
  await new Promise((r) => setTimeout(r, 50));

  const start = Date.now();
  const waiters = clients.map(
    (ws) =>
      new Promise((resolve, reject) => {
        const timer = setTimeout(() => reject(new Error('Client missed 1s fanout')), 1000);
        ws.on('message', (raw) => {
          const msg = JSON.parse(raw.toString());
          if (msg.type === 'ball' && msg.seq === 13) {
            clearTimeout(timer);
            resolve(Date.now() - start);
          }
        });
      })
  );

  await apiFetch('/api/matches/demo/simulate', {
    method: 'POST',
    token: adminToken,
    body: { extraType: 'none', runsBatter: 4, isWicket: false },
  });

  const latencies = await Promise.all(waiters);
  const maxLatency = Math.max(...latencies);
  assert.ok(maxLatency < 1000, `Expected max fanout < 1000ms, got ${maxLatency}ms`);

  for (const ws of clients) ws.close();
});
