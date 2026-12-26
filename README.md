# Krikbuzz Live

A real-time, mobile-first AI cricket match centre built for **India AI Open — Round 2 (Full Stack Developer · Build)**.

- **Live Demo:** https://krikbuzz-live-whyh.onrender.com *(single origin: UI + `/api/*` + `/ws`)*
- **Health Endpoint:** https://krikbuzz-live-whyh.onrender.com/api/health
- **CI:** GitHub Actions runs unit tests, MongoDB integration tests, and the React PWA production build on every push to `main`.

One single-origin Node.js server serves the **React PWA**, **Express REST API**, and **native WebSocket (`ws`) hub**, backed by **MongoDB Atlas**, **Upstash Redis pub/sub** for horizontal scaling, and **OpenRouter (`nvidia/nemotron-3.5-super-vl:free` → `nvidia/nemotron-3.5-lightning:free`) → Gemini (`gemini-3.8-flash`)** dual-provider failover for grounded AI commentary, Q&A, innings summaries, and chat moderation.

---

## Key Features Implemented

### Core Requirements (M1–M7)
- **M1 Auth & Roles:** JWT Bearer authentication (`bcryptjs` password hashing), server-enforced `fan` and `admin` roles. Signup ignores client-supplied roles and always creates `fan`. `POST /api/matches/:id/simulate` is strictly admin-only (`401` unauth, `403` fan).
- **M2 Live Feed & Exact Cricket Engine:** Every delivery stored in MongoDB with an atomically incremented, monotonically increasing `seq` counter (never resets across match loops!). Accurate legal-ball counting (`wide` & `noball` excluded from overs and ball-faced stats; `byes`/`legbyes` excluded from bowler runs), CRR, RRR, chase equation, batter/bowler tables, partnerships, fall of wickets, and Manhattan over-by-over breakdown. Always-live `demo` match loops forever every **2.5 seconds**.
- **M3 Realtime & Replay:** Native `ws` hub at `/ws?matchId=<id>&since=<seq>`. Broadcasts live balls **immediately** before AI commentary runs. Per-socket `SocketReplayController` buffers live arrivals while the DB replay query is in flight, deduplicates overlapping `seq`, and guarantees **zero missed balls in strictly ascending order**.
- **M4 Predictions & Live Leaderboard:** Predict `0-5`, `6-10`, or `11+` runs for upcoming overs. Locked the instant any ball (even a wide/no-ball) is bowled in that over. One prediction per fan per over enforced by a MongoDB unique compound index. Auto-scored on over completion (`10` exact, `3` adjacent, `0` miss) with live WebSocket leaderboard broadcasts.
- **M5 Moderated Fan Chat:** Realtime per-match chat, sliding-window rate limit (**5 messages / 10s**, Redis-backed with in-memory fallback → HTTP `429`), and 2-layer moderation (fast normalized pattern filter + OpenRouter LLM classifier → HTTP `422`).
- **M6 Grounded AI:**
  - **(a) Non-blocking Ball Commentary:** Generated strictly from the structured ball JSON asynchronously *after* broadcast, verified by a numeric anti-hallucination guardrail (rejects invented distances/speeds/scores), with crisp deterministic fallback.
  - **(b) "Ask the match":** Server computes an authoritative **Match Fact Sheet** directly from MongoDB balls so the LLM never does mental arithmetic. Explicitly refuses unanswerable questions (weather, ball speed, salaries, future guarantees) and returns grounded source citations.
- **M7 Product Quality:** Dark broadcast mobile-first UI, tabular monospace numerals, bottom mobile navigation bar, loading/empty/error states, ARIA live regions for ball announcements, keyboard shortcuts (`/` focuses Ask AI, `Esc` closes modals), and reduced-motion support.

### Good to Have (G1–G2)
- **G1 Multi-Instance WebSocket Scaling:** Redis pub/sub (`REDIS_URL`) + `docker-compose.yml` running **2 Node instances (`app1`, `app2`) behind Nginx** with WebSocket upgrade routing and distributed Redis rate limiting.
- **G2 AI Innings Summary:** Automatically generates a headline + **3 grounded highlights** at the end of each innings and broadcasts it live.

### Bonus Features (+30 pts)
- **PWA Offline Scorecard:** `manifest.json` + Service Worker (`sw.js`) caches the app shell and latest match snapshots + `localStorage` fallback so fans can open and read the scorecard offline, with automatic catch-up replay when back online.
- **Web Push Notifications for Wickets:** VAPID-authenticated `web-push` integration with UI bell toggle that alerts subscribed fans whenever a wicket falls.
- **Voice "Ask the match":** Web Speech API microphone input (`en-IN`) with live transcript + optional SpeechSynthesis read-aloud toggle.

---

## Required API & WebSocket Contract

| Method / Protocol | Endpoint | Description |
| --- | --- | --- |
| `GET` | `/api/health` | Returns `{ "status": "ok", ... }` |
| `POST` | `/api/auth/signup` | `{ email, password, name }` → `{ token, user }` (role: `fan`) |
| `POST` | `/api/auth/login` | `{ email, password }` → `{ token, user }` |
| `GET` | `/api/matches` | List matches including always-live `demo` |
| `GET` | `/api/matches/:id` | Full live match snapshot (scorecard, crease, charts, summaries) |
| `GET` | `/api/matches/:id/balls?since=<seq>` | Every ball strictly after `seq`, ordered ascending |
| `WS` | `/ws?matchId=<id>&since=<seq>` | Live ball stream (`type: "ball"`, increasing integer `seq`) + replay |
| `POST` | `/api/matches/:id/predictions` | `{ innings, over, bucket }` (`0-5` \| `6-10` \| `11+`), Bearer auth |
| `GET` | `/api/matches/:id/leaderboard` | Ranked fan leaderboard |
| `POST` | `/api/matches/:id/chat` | `{ text }`, Bearer auth, `429` rate limit, `422` AI moderation |
| `POST` | `/api/matches/:id/ask` | `{ question }` → `{ answer, grounded, refused, sources }` |
| `POST` | `/api/matches/:id/simulate` | Admin-only manual delivery trigger (`401`/`403` enforced) |

---

## Local Quickstart

```bash
# 1. Install dependencies
npm run install:all

# 2. Configure environment
cp .env.example .env
# Edit .env with your MONGODB_URI (local or Atlas), JWT_SECRET, and optional OPENROUTER_API_KEY / REDIS_URL

# 3. Build client & start single-origin server (http://localhost:3000)
npm run build
npm start

# (Optional dev mode with hot reload)
npm run dev
```

### Multi-Instance Redis Pub/Sub Demo (G1)
```bash
docker compose up --build
# Visit http://localhost:8080 — traffic load-balances across app1 & app2 synced via Redis!
```

### Testing & Benchmarks
```bash
# Unit + MongoDB integration tests (uses mongodb-memory-server — zero setup!)
npm test

# End-to-end contract verifier (works against localhost or live URL)
BASE_URL=http://localhost:3000 npm run test:contract

# 50-concurrent WebSocket client fan-out latency benchmark
BASE_URL=http://localhost:3000 npm run test:load
```

---

## Deployment (Single Live URL for UI + `/api` + `/ws`)

1. Create a free **MongoDB Atlas** cluster (M0) and copy the connection string into `MONGODB_URI`.
2. (Optional) Create a free **Upstash Redis** database and copy the URL into `REDIS_URL`.
3. Get an **OpenRouter** API key and set `OPENROUTER_API_KEY`.
4. Deploy to **Render** using the included `render.yaml` Blueprint (or Railway/Fly.io using the `Dockerfile`).
5. Generate persistent VAPID keys once with `npm run generate:vapid` and set `VAPID_PUBLIC_KEY` / `VAPID_PRIVATE_KEY`.
6. Keep the live link awake (e.g., an external `/api/health` ping every 10 minutes) so graders and hiring companies experience zero cold starts through 31 Jan.

See [ARCHITECTURE.md](./ARCHITECTURE.md) for sequence diagrams, AI grounding architecture, **AI Judgment**, **Production Bugs Hit & Fixed**, and scaling analysis up to 100,000 fans.

---

## AI Judgment (Where AI Helped, Where We Checked It, Where We Didn't Use It)

| Area | Decision | Why |
| --- | --- | --- |
| **Where AI helped** | Scaffolding boilerplate, Tailwind layout polish, test authoring, and runtime features (ball commentary, innings highlights, semantic moderation, natural-language Q&A) | Speeds up delivery and elevates UX where natural language adds real value |
| **Where AI was constrained & verified** | Numeric anti-hallucination guardrail (`commentaryPassesNumberGuardrail`), DB-computed Match Fact Sheet passed at `temperature: 0`, explicit out-of-scope refusal, plus unit + integration + live contract & 50-WS load tests | Prevents invented speeds/distances/scores and catches real runtime regressions |
| **Where we intentionally did NOT use AI** | Cricket scoring math (`cricketEngine.js`), prediction locking/scoring, MongoDB unique compound index, atomic Redis Lua sliding-window rate limiter, `SocketReplayController` ordering state machine, and RBAC auth middleware | Must be 100% deterministic, atomic, auditable, and zero-latency |
