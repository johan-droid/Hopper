# Hopper — First-Day Developer Guide

Welcome to the team. Follow this 60-minute hands-on checklist to go from a fresh clone to understanding and verifying changes locally.

---

## Step 1: Verify Tooling & Start Local Services (15 min)

1. Confirm Node `>=22`, npm, and Docker are installed:
   ```bash
   node -v && npm -v && docker --version
   ```
2. Install workspace dependencies and prepare your local env file:
   ```bash
   npm install
   cp .env.example backend/.env
   ```
   Open `backend/.env` and ensure `AI_PROVIDER=mock` is set if you do not have API keys yet.
3. Boot PostgreSQL 16 + `pgvector`, run diagnostics, and apply migrations `0001`–`0034`:
   ```bash
   npm run infra:up
   npm run doctor
   npm run migrate
   ```
4. Start the full development stack:
   ```bash
   npm run dev
   ```
5. Check `npm run lint` and `npm test` pass cleanly.

---

## Step 2: Codebase Reading Tour (25 min)

Read these five entrypoints in order—they unlock the entire system:
1. [`vercel.json`](../../vercel.json) — Notice how `/api/(.*)` goes to the `backend` container, everything else goes to `frontend`, and `/api/cron/queue-drain` drains jobs every 15 minutes.
2. [`backend/src/server/app.ts`](../../backend/src/server/app.ts) — Trace middleware order (`securityHeaders` -> `cors` -> `express.json` w/ `rawBody` -> `csrfOrigin` -> `rateLimit` -> routers -> `errorHandler`).
3. [`backend/src/engine/index.ts`](../../backend/src/engine/index.ts) — Follow `HopperEngine.processEvent()` through context resolution, normalization, intelligence/flakiness, AI diagnosis, persistence, and GitHub PR comment publishing.
4. [`backend/src/queue/consumer.ts`](../../backend/src/queue/consumer.ts) — See how `handleQueueMessage()` deduplicates via `hopper_processed_events` and dispatches workflow jobs, GitHub syncs, and Slack alerts.
5. [`frontend/app/providers.tsx`](../../frontend/app/providers.tsx) & [`frontend/src/api/hooks.ts`](../../frontend/src/api/hooks.ts) — Follow session bootstrap (`useSessionBootstrap`), `WorkspaceProvider`, TanStack Query caching, and shared sync hooks (`useSyncGitHubMutation`).

---

## Step 3: Try an Offline Pipeline Dry-Run (10 min)

Run Hopper's offline 8-stage SDLC verification CLI (zero external API keys required):

```bash
npm --prefix backend run lifecycle
```

Then run repository hygiene to confirm your workspace is completely clean:

```bash
npm run repo:hygiene
```

---

## Step 4: Next Stops

- Before writing backend code: read [07_BACKEND_DEVELOPER_GUIDE.md](07_BACKEND_DEVELOPER_GUIDE.md) and [09_DATABASE_AND_DATA_FLOW.md](09_DATABASE_AND_DATA_FLOW.md).
- Before writing UI code: read [06_FRONTEND_DEVELOPER_GUIDE.md](06_FRONTEND_DEVELOPER_GUIDE.md).
- Before pushing to `main`: follow every check in [14_CONTRIBUTION_GUIDE.md](14_CONTRIBUTION_GUIDE.md).
