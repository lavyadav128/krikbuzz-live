# Krikbuzz Live — Architecture & Scaling Guide

## 1. System Topology

Serving the React PWA, Express REST API, and native `ws` WebSocket hub from a **single origin** eliminates CORS overhead, keeps authentication simple, and ensures automated tests hitting the live URL reach `/api/*` and `/ws` directly.

```mermaid
flowchart LR
    Clients["Web / Mobile PWA Clients"] -->|"HTTPS + WSS"| LB["Load Balancer / Nginx"]
    LB --> A1["Node Instance 1\n(Express + ws + Simulator)"]
    LB --> A2["Node Instance 2\n(Express + ws)"]
    A1 <-->|"Pub/Sub: krikbuzz:events\n+ Rate Limit ZSET"| Redis["Redis 7"]
    A2 <-->|"Pub/Sub: krikbuzz:events\n+ Rate Limit ZSET"| Redis
    A1 --> Mongo["MongoDB\n(Users, Matches, Balls,\nPredictions, Chat, Push)"]
    A2 --> Mongo
    A1 -->|"Async (non-blocking)"| OR["OpenRouter LLM\n(Commentary, Ask, Mod, Summary)"]
    A1 -->|"On Wicket"| Push["Web Push (VAPID)"]
```

---

## 2. Reconnect Replay Ordering Guarantee (M3)

The hardest bug in realtime feeds is the **replay-race window**: a live ball fires *while* the server is reading missed balls from MongoDB. Without buffering, the reconnecting fan either misses that ball or receives balls out of order / duplicated.

**Our solution: `SocketReplayController` (`server/src/ws/replayQueue.js`)**

```mermaid
sequenceDiagram
    participant C as Reconnecting Fan
    participant WS as WS Hub (Instance)
    participant DB as MongoDB
    participant Bus as Redis / Live Bus

    C->>WS: Connect /ws?matchId=demo&since=42
    Note over WS: state = "replaying", lastSentSeq = 42
    WS->>DB: Ball.find({ matchId: "demo", seq: { $gt: 42 } }).sort({ seq: 1 })
    Bus-->>WS: Live ball seq=44 arrives mid-query!
    Note over WS: Buffered in pendingLive (not sent yet)
    DB-->>WS: Returns [seq=43, seq=44]
    WS->>C: Send seq=43 (replayed)
    WS->>C: Send seq=44 (replayed), lastSentSeq = 44
    Note over WS: Drain pendingLive: skip seq=44 (already sent!), flush seq > 44
    Note over WS: state = "live"
    WS->>C: { type: "replay_complete", replayedCount: 2 }
    Bus-->>WS: Live ball seq=45
    WS->>C: Send seq=45 immediately
```

**Monotonic `seq` across loops:** The `demo` match loops forever into new `cycle` numbers (`1, 2, 3...`), while `seq` is incremented atomically via `Match.findOneAndUpdate(..., { $inc: { lastSeq: 1 } })` and **never resets**. Reconnecting clients always get strictly ascending balls even across match restarts.

---

## 3. Non-Blocking Grounded AI Pipeline (M6 + G2)

1. **Ball Commentary (Zero-Blocking):**
   - Simulator persists the ball to MongoDB and broadcasts `{ type: "ball", seq, ball }` **immediately** (< 50ms).
   - *After* broadcast, an async task sends **only** the structured ball event JSON to OpenRouter (`temperature: 0.45`, strict 5.5s timeout).
   - Post-generation **number guardrail** (`commentaryPassesNumberGuardrail`) extracts every numeric token and rejects any number not present in the ball event or units like `kmph`/`108m`.
   - If rejected or timed out, a crisp deterministic template fills the line; either way, DB is updated and `{ type: "commentary", seq, commentary }` is broadcast to all clients.

2. **"Ask the Match" (Fact-Sheet Grounding):**
   - Instead of letting an LLM query raw balls or sum runs, `buildMatchFactSheet()` computes exact totals, CRR, RRR, top scorer, top wicket-taker, extras, fall of wickets, and last 10 deliveries directly from MongoDB.
   - The LLM runs at `temperature: 0.0` with strict instructions to return `{ answer, refused, sources }` and refuse anything absent from the JSON (weather, ball speeds, DRS, salaries, future guarantees).
   - When OpenRouter is unavailable, `deterministicAskAnswer()` provides the exact same fact-sheet grounding and refusal guardrails.

3. **Chat Moderation (2-Layer):**
   - **Layer 1 (0ms):** Normalized regex filter strips l33tspeak/separators (`f*u*c*k`, `f u c k`) and catches slurs, threats, profanity, and spam floods — works even without an LLM key.
   - **Layer 2 (AI):** OpenRouter classifier catches subtle harassment/hate/Hinglish abuse while allowing sports banter. Violations return **HTTP 422**.

---

## 4. Data Model, Trade-Offs & Concurrency Guards

### MongoDB Collections & Indexes

| Collection | Key Fields | Indexes & Guarantees |
| --- | --- | --- |
| `users` | `name`, `email`, `passwordHash` (`select: false`), `role` (`fan` \| `admin`) | Unique index on `email`; `role` index |
| `matches` | `matchId`, `status`, `cycle`, `lastSeq`, `currentInnings`, `teams`, `inningsSummaries` | Unique index on `matchId`; atomic `$inc: { lastSeq: 1 }` across cycles |
| `balls` | `matchId`, `seq`, `cycle`, `innings`, `over`, `overLabel`, `isLegal`, `runsOffBat`, `extras`, `scoreAfter`, `commentary`, `commentarySource` | Unique `{ matchId, seq }`; `{ matchId, cycle, seq }`; `{ matchId, cycle, innings, over }`; rolling retention keeps latest 2,000 balls/match |
| `predictions` | `matchId`, `cycle`, `innings`, `over`, `userId`, `bucket`, `status`, `actualRuns`, `pointsAwarded` | **Unique compound** `{ matchId, cycle, innings, over, userId }` (blocks double predictions atomically) |
| `leaderboardentries` | `matchId`, `userId`, `points`, `exactHits`, `adjacentHits`, `currentStreak`, `bestStreak` | Unique `{ matchId, userId }`; sorted `{ matchId, points: -1, exactHits: -1, updatedAt: 1 }` |
| `chatmessages` | `matchId`, `userId`, `userName`, `userRole`, `text`, `createdAt` | `{ matchId, createdAt: -1 }` |
| `pushsubscriptions` | `endpoint`, `keys` (`p256dh`, `auth`), `matchId`, `userId` | Unique on `endpoint`; auto-pruned on `404`/`410` |

### Key Architecture Trade-Offs

| Decision | Chosen Approach | Trade-Off Considered |
| --- | --- | --- |
| **Deployment topology** | Single-origin Node server (React SPA + Express + `ws`) | Avoids CORS & WS proxy failures on Vercel; trades CDN edge-caching of static SPA for guaranteed `/api` + `/ws` contract compliance |
| **WebSocket library** | Native `ws` (`perMessageDeflate: false`) | Lower memory/CPU overhead and exact contract control vs Socket.IO's auto-framing and fallback transports |
| **Storage retention** | Rolling cap of 2,000 balls/match while `lastSeq` stays monotonic | Keeps Atlas M0 well under 512MB forever; replay cursors older than ~33 matches miss ancient history (acceptable for live match centre) |
| **AI latency vs accuracy** | Async post-broadcast commentary + Fact-Sheet Q&A (`temperature: 0`) | Commentary arrives ~0.5–1.5s *after* the ball event (brief `pending` state), guaranteeing sub-second score delivery and zero hallucinations |
| **Moderation layering** | Deterministic regex filter → atomic Redis Lua rate limit → LLM classifier | Protects LLM quota and legitimate user rate-limit slots while still catching subtle toxicity; fails open to Layer 1 if LLM times out |
| **LLM cost/availability** | Dual `$0` OpenRouter Nemotron (`reasoning: { enabled: false }`) → Gemini → deterministic fallback | Zero credit-burn risk and ~540ms responses, trading slight style variance across failover tiers |

### Concurrency Guards

- **Double-prediction prevention:** Compound unique index `{ matchId: 1, cycle: 1, innings: 1, over: 1, userId: 1 }` prevents race-condition double submissions even under simultaneous parallel POSTs.
- **Over locking:** `canPredictOver()` checks for *any* ball in the target over (including wides and no-balls, which don't increment `legalBalls`!).
- **Single-simulator lock:** Per-match mutex prevents overlapping timer ticks and admin `/simulate` requests from generating duplicate state transitions. In Docker Compose multi-instance mode, only `app1` sets `SIMULATOR_ENABLED=true`.
- **RBAC:** Password hashes have `select: false` in Mongoose. `requireAuth` re-reads the user from MongoDB on every protected request, and `POST /api/auth/signup` hardcodes `role: 'fan'`.

---

## 5. What Breaks First at 100,000 Concurrent Fans (and How to Scale It)

1. **First bottleneck — Single-node WebSocket fan-out & memory (at ~10k–30k sockets):**
   - Even with `ws` and `perMessageDeflate: false`, each TLS socket uses kernel TCP buffers + Node heap (~15–30 KB). Looping over 100,000 sockets in one event loop blocks ticks and breaks the <1s SLA.
   - **Fix:** Horizontally scale **10–20 stateless WS edge nodes** (or Go/uWebSockets/Cloudflare Durable Objects) subscribed to **Redis Pub/Sub** (already implemented!) or **NATS JetStream / Kafka** fan-out topics.

2. **Second bottleneck — Post-ball REST snapshot storm (thundering herd):**
   - Right now, live clients call `GET /api/matches/demo` on ball arrival for full batter/bowler tables. At 100k fans × 1 ball / 2.5s = **40,000 RPS** hammering MongoDB!
   - **Fix:** Compute the snapshot **once** when the ball lands, cache it in **Redis** (and CDN with 1s `s-maxage`), OR push the lightweight score delta directly inside the WS `ball` frame so clients **never** refetch over HTTP.

3. **Third bottleneck — Reconnect replay storm after a CDN/ISP blip:**
   - If 30k mobile fans lose signal simultaneously and reconnect with `?since=N`, 30k MongoDB queries fire in the same second.
   - **Fix:** Serve recent ball windows (`last 500 balls`) from a **Redis Sorted Set / Ring Buffer** (`ZRANGEBYSCORE`), falling back to MongoDB only for very stale `since` cursors, plus **jittered exponential backoff** on clients.

4. **Fourth bottleneck — Chat & AI LLM rate limits / cost:**
   - 100k fans chatting breaks single-room UX and LLM moderation bills explode.
   - **Fix:** Shard chat into regional/club rooms, batch moderation calls, move to a fast dedicated local classifier (e.g., distilled toxicity model on GPU), and cache repeated "Ask the match" answers per `seq` (`matchId:seq:normalizedQuestion`) so "who is the top scorer?" hits Redis instead of the LLM 10,000 times!

---

## 6. What Broke in Production & How We Fixed It

1. **Render build failed (`vite: not found`, exit 127):**
   - *Cause:* `render.yaml` set `NODE_ENV=production`, causing `npm --prefix client install` to skip `devDependencies` (`vite`, `tailwindcss`, `@vitejs/plugin-react`).
   - *Fix:* Explicit `npm --prefix server install --omit=dev && npm --prefix client install --include=dev && npm --prefix client run build` (commit `e7553cd`).
2. **Local dev balls leaked into live Render WebSocket stream (`seq #39 → #638`):**
   - *Cause:* Local `localhost:5000` and Render both connected to the same Upstash Redis database and published to the unnamespaced `krikbuzz:events` channel.
   - *Fix:* Namespaced pub/sub channels and rate-limit keys by `NODE_ENV` (`krikbuzz:production:events` vs `krikbuzz:development:events`) (commit `8f8ed65`).
3. **Parallel chat burst bypassed 5/10s rate limit & rule block shrank user quota:**
   - *Cause:* Sequential `multi()` + `zrem` raced under concurrent requests, and running rate limit before deterministic moderation caused a `422` abuse block to consume a legitimate quota slot.
   - *Fix:* Layer-1 deterministic check runs first at 0ms; rate limit uses a single **atomic Redis Lua script** sliding window (commit `8f8ed65`).
4. **OpenRouter `402 Insufficient credits` after 5.3 days (173,030 idle simulator balls):**
   - *Cause:* Paid model slugs ran on every 2.5s tick even with 0 connected fans, exhausting trial credits and growing MongoDB Atlas M0 past 173k documents.
   - *Fix:* Switched to verified `$0` free Nemotron models (`nvidia/nemotron-3.5-super-vl:free` → `nvidia/nemotron-3.5-lightning:free`) with `reasoning: { enabled: false }` (~540ms latency!), gated idle LLM commentary on `viewers > 0 || isMilestone`, and added rolling ball retention (`MAX_STORED_BALLS_PER_MATCH=2000`) while `lastSeq` stays strictly monotonic forever.
5. **Reasoning models returned empty `message.content`:**
   - *Cause:* Hybrid reasoning models spent `max_tokens` inside internal reasoning traces before emitting visible text.
   - *Fix:* Passed `reasoning: { enabled: false }` in OpenRouter requests, dropping response time from ~5.5s to **540ms–773ms** with clean JSON output.

---

## 7. AI Judgment Summary

- **Used AI for:** natural-language ball commentary, 3-highlight innings summaries, semantic chat moderation (Layer 2), grounded Q&A synthesis, UI/test scaffolding, and debugging assistance.
- **Verified AI outputs with:** post-generation numeric guardrail (`commentaryPassesNumberGuardrail`), authoritative DB-computed Match Fact Sheet, unit tests (`vitest`), MongoDB integration tests (`supertest`), automated live contract suite (`scripts/test-contract.js`), and 50-client WSS fan-out benchmark (`scripts/test-load.js`).
- **Kept 100% deterministic (no AI):** cricket rules & legal-ball counting, prediction locking/scoring & unique constraints, JWT/RBAC enforcement, WebSocket replay ordering/deduplication (`SocketReplayController`), atomic Lua rate limiting, and Layer-1 abuse filtering.
