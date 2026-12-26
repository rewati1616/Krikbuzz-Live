# Krikbuzz Live

Real-time cricket match centre built with **React**, **Node.js (Express + `ws`)**, and **MongoDB (Mongoose)**, with optional **Redis pub/sub** for multi-instance fan-out.

---

## Features Implemented

### Mandatory (M1–M7)
- **M1 · Auth & Roles**: `POST /api/auth/signup` and `POST /api/auth/login` issue JWT Bearer tokens (`bcryptjs` password hashing). Public signup always enforces `role: "fan"`. Admin endpoints (`POST /api/matches/:id/simulate`) enforce `role: "admin"` on the server (`401` if unauthenticated, `403` if fan).
- **M2 · Live Feed & Scorecard Math**: Every ball is persisted in MongoDB with a monotonically increasing integer `seq` per match. Scorecard totals compute runs, wickets, legal overs (`X.Y`, excluding wides/no-balls), run rate, batter balls faced (no-balls count, wides do not), bowler runs conceded (byes/leg-byes excluded), extras, and fall of wickets.
- **M3 · Real-Time Hub & Reconnect Replay**: Native `ws` WebSocket server at `/ws?matchId=<id>&since=<seq>` replays all missed balls (`seq > since`) in ascending order while buffering incoming live frames, then flushes buffered frames and transitions to sub-second live fan-out.
- **M4 · Over Predictions & Leaderboard**: Fans pick `0-5`, `6-10`, or `11+` runs before an over starts. Once the first delivery of an over is bowled, predictions for that over lock (`409`). One prediction per fan per over is enforced at both API and MongoDB unique index level. Exact bucket = `10` pts, adjacent bucket = `3` pts, two buckets away = `0` pts.
- **M5 · Fan Chat**: Real-time chat per match with a sliding-window rate limit (`5` messages per `10s`, returning `429`) and content moderation blocking abuse/spam (`422`), with optional LLM moderation when an API key is configured.
- **M6 · Grounded AI**:
  - **Ball Commentary**: Non-blocking 1-line commentary generated strictly from each ball's structured fields (instant deterministic commentary emitted with the ball, optional async LLM polish published as a `commentary` event).
  - **Ask the Match**: Answers stat questions (`"who is the top scorer?"`, `"what is the run rate?"`, etc.) strictly from the live MongoDB match snapshot, refusing out-of-scope questions (`ball speed`, `weather`, `career averages`, etc.) without inventing numbers.
- **M7 · Product Quality**: Mobile-first layout with sticky scoreboard, bottom navigation bar on mobile, desktop 2-column view, dark/light scorecard theme, loading skeletons, empty/error states, `aria-live` updates, and keyboard-accessible modals (`Esc` closes).

### Good-to-Have & Bonus
- **G1 · Multi-Instance WebSocket Scaling**: `server/src/services/pubsub.js` switches to Redis pub/sub (`ioredis`) automatically when `REDIS_URL` is set (`docker-compose.yml` included).
- **G2 · Innings Summary**: Automatically generates 3 grounded highlights when an innings concludes.
- **Bonus · PWA Offline Scorecard**: Service worker (`client/public/sw.js`) + `localStorage` snapshot cache (`offlineCache.js`) keeps the last live scorecard viewable offline.
- **Bonus · Wicket Alerts**: Browser Notification API alerts when wickets fall.
- **Bonus · Voice "Ask the Match"**: Web Speech API mic input (`SpeechRecognition`) and optional spoken replies (`speechSynthesis`).

---

## Quick Start

### 1. Install dependencies
```bash
cd krikbuzz-live
npm run install:all
```

### 2. Configure environment (optional)
By default in development, if local MongoDB is not running at `MONGO_URI`, the server falls back to `mongodb-memory-server` automatically so you can boot immediately.
To use persistent MongoDB (local or Atlas) and/or an LLM provider, copy `server/.env.example` to `server/.env`:
```env
PORT=4000
MONGO_URI=mongodb://127.0.0.1:27017/krikbuzz_live
JWT_SECRET=your-secret
GEMINI_API_KEY=
GROQ_API_KEY=
OPENROUTER_API_KEY=
REDIS_URL=
```

### 3. Run in development
```bash
npm run dev
```
- Backend API + WebSocket: `http://localhost:4000`
- React Client (Vite): `http://localhost:5173`

### 4. Build for production
```bash
npm run build
npm start
```

### 5. Run unit & contract tests
```bash
npm test
```
Runs `server/tests/unit.test.js` and `server/tests/contract.test.js` (including 50-client `< 1s` WebSocket fan-out and reconnect replay verification).

---

## Seeded Accounts
- **Demo Fan**: `fan@krikbuzz.live` / `FanPass123!`
- **Admin**: `admin@krikbuzz.live` / `AdminPass123!` (configurable via `ADMIN_EMAIL` / `ADMIN_PASSWORD`)

---

## API Contract Reference

| Method & Path | Auth | Description |
| --- | --- | --- |
| `GET /api/health` | Public | Returns `{ "status": "ok" }` |
| `POST /api/auth/signup` | Public | `{ email, password, name }` → `{ token, user }` (`role: "fan"`) |
| `POST /api/auth/login` | Public | `{ email, password }` → `{ token, user }` |
| `GET /api/matches` | Public | List matches with live scoreboard snapshots (`id: "demo"`) |
| `GET /api/matches/:id/balls?since=<seq>` | Public | Returns `{ balls: [...] }` strictly after `seq` in ascending order |
| `WS /ws?matchId=<id>&since=<seq>` | Public | Replays missed `{ type: "ball", seq, ... }` then streams live balls |
| `POST /api/matches/:id/predictions` | Bearer | `{ innings, over, bucket }` (`0-5`, `6-10`, `11+`) |
| `GET /api/matches/:id/leaderboard` | Public | Ranked fan prediction points |
| `POST /api/matches/:id/chat` | Bearer | `{ text }` (rate limit 5/10s → `429`, moderation → `422`) |
| `POST /api/matches/:id/ask` | Public | `{ question }` → `{ answer }` strictly grounded in match data |
| `POST /api/matches/:id/simulate` | Admin | Triggers next delivery for match `:id` |

---

## Walkthrough Notes

### 1. How a reconnecting fan gets missed balls without duplicates or gaps
When a client connects to `/ws?matchId=demo&since=42`, `WsHub.handleConnection` immediately adds the socket to the match room in `replaying = true` mode with an in-memory `buffer`. While querying MongoDB for `{ matchId, seq: { $gt: 42 } }` sorted by `seq ASC`, any live deliveries published to that room are appended to `clientState.buffer` instead of written straight to the socket. Once the DB query finishes, missed balls are sent in strict ascending `seq` order, `lastSentSeq` is updated, buffered live frames with `seq > lastSentSeq` are drained, and the socket switches to `replaying = false`. The client also deduplicates by `seq` so REST bootstrap + WS reconnect never duplicate a ball.

### 2. How we stop the AI from inventing stats
- **Ball commentary (M6a)** is generated non-blockingly from a single ball's structured JSON (`batter`, `bowler`, `runsBatter`, `extraType`, `isWicket`, `overBall`) — it never blocks delivery fan-out and never receives external stats.
- **Ask the Match (M6b)** builds a deterministic `MatchFacts` JSON snapshot directly from MongoDB `Ball` documents (`buildMatchFacts`). Out-of-scope categories (weather, ball speed, career averages, betting odds, umpires) are intercepted and refused upfront. When an LLM key is configured, it runs at `temperature: 0` with `MATCH_FACTS` JSON only and strict instructions to refuse missing fields; when offline or unconfigured, a deterministic query resolver answers directly from `MatchFacts` with exact computed numbers.

### 3. What breaks first at 100,000 concurrent fans (and how to scale it)
1. **Single-process WebSocket fan-out & event-loop serialization**: A single Node.js process holding 100k open TCP/TLS sockets hits OS file-descriptor limits, memory pressure (~100k socket buffers), and CPU saturation looping over 100k clients on one thread. **Fix**: Horizontally scale stateless WS gateway pods behind an L4/L7 load balancer using Redis pub/sub (`G1`, already wired via `REDIS_URL`), pre-serialize each ball frame once per shard, and use `uWebSockets.js` or sharded pub/sub fan-out workers.
2. **MongoDB replay storms on mass reconnect**: If 100k fans drop on a cell-tower blip and reconnect simultaneously with `?since=<seq>`, 100k concurrent `Ball.find()` queries would hammer MongoDB. **Fix**: Keep the current match's balls in an in-memory/Redis ring buffer (`LRANGE` / sorted set by `seq`) so reconnect replay reads from memory/Redis in O(missed) without hitting MongoDB at all.
3. **Leaderboard & snapshot recalculation**: Re-aggregating full `Ball` history on every HTTP `GET /api/matches` or `GET /leaderboard` slows down under heavy polling. **Fix**: Cache the precomputed `MatchSnapshot` and top-25 `Leaderboard` in Redis (invalidated only when a ball or over settlement occurs) and serve `GET /api/matches` from cache.
