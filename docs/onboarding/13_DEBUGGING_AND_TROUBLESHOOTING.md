# 13 — Debugging & Troubleshooting

Use this symptom-first runbook when local setup, OAuth, GitHub sync, background jobs, or builds misbehave.

---

## 1. GitHub Sync Shows `reauth_required` or Fails Repeatedly

- **Symptom:** UI shows "GitHub authorization expired or was revoked. Sign in again." (`SYNC_REAUTH_REQUIRED`, HTTP `409` or `401`).
- **Where it happens:**
  1. [`backend/src/server/routes/auth.ts`](../../backend/src/server/routes/auth.ts) checks `workspace_sync_states.status === 'reauth_required'` or `revokedAt`.
  2. [`backend/src/workers/processors/github-sync.processor.ts`](../../backend/src/workers/processors/github-sync.processor.ts) calls `classifyGitHubSyncError()` when GitHub returns `401` or a revocation `403`.
  3. Frontend hooks (`classifySyncError` in [`frontend/src/api/hooks.ts`](../../frontend/src/api/hooks.ts)) surface the re-auth prompt.
- **Fix:** Sign out and sign in again with GitHub (`/api/auth/github`) so a fresh server-side token is encrypted and staged in `workspace_sync_states`. Also confirm `HOPPER_ENCRYPTION_KEY` did not change between OAuth login and worker decryption.

---

## 2. GitHub Sync Stays Stuck in `queued` or `syncing`

- **Why:** GitHub sync and CI diagnosis jobs are asynchronous! `POST /api/auth/sync` and `POST /api/webhooks/github` enqueue rows into `hopper_job_queue` and return `202`.
- **Locally:** Ensure the worker is running (`npm run dev` starts it, or run `npm --prefix backend run worker -- --once`).
- **In Production (Vercel):** Jobs drain via `vercel.json` schedule (`*/15 * * * *` -> `POST /api/cron/queue-drain` with `Bearer CRON_SECRET`). Check Vercel deployment logs for `/api/cron/queue-drain` HTTP `401`/`503` if `CRON_SECRET` is missing or mismatched.

---

## 3. Webhook Returns `401 Invalid webhook signature` or Ignores Events

- **Check secret match:** Verify `GITHUB_APP_WEBHOOK_SECRET` matches the secret configured on the GitHub App.
- **Raw body integrity:** `verifyGitHubWebhookSignature()` requires exact raw request bytes (`req.rawBody` captured in [`backend/src/server/app.ts`](../../backend/src/server/app.ts)). Never add middleware before `express.json` that mutates or consumes the raw stream.
- **Duplicate deliveries:** If you replay the exact same `X-GitHub-Delivery` UUID within 24h, `claimWebhookDelivery()` intentionally ignores it cleanly with HTTP `200`. Change the delivery ID when manually replaying test webhooks.
- **Vercel Deployment Protection:** If public webhook requests hit `302 Protected by Vercel Authentication`, ensure Deployment Protection bypass/public ingress is configured for `/api/webhooks/*` (see [`AGENTS.md`](../../AGENTS.md) §5.3).

---

## 4. Database / Migration Errors

- **`HOPPER_APP_PASSWORD must be at least 16 characters`:** Clear empty/short `HOPPER_APP_PASSWORD` or provide a `>=16`-character password before running `npm run migrate` (`backend/src/db/migrator.ts`).
- **Docker Postgres not running:** Run `npm run infra:up` and check `npm run doctor`.
- **Vitest fails with `Map.groupBy is not a function`:** Check `node -v`; Node.js `>=22` is required for Vitest 5 (`EBADENGINE` warnings appear on Node 20).

---

## 5. AI Diagnoses Always Say `deterministic` / Fallback

- **Expected when offline:** When `AI_PROVIDER=mock` or when Groq / NVIDIA NIM keys are missing/unreachable, `synthesizeDiagnosisInternal()` and `AgentOrchestrator` fall back safely to `synthesizeDeterministicDiagnosis` (`isFallback: true`).
- **Live provider debugging:** Check `ai_circuit_breakers` and `ai_gateway_requests` tables or inspect `failureCodes` in the response telemetry (`timeout`, `401`, `429`, `circuit_open`, `budget_exceeded`).

---

## 6. Build or Repo Hygiene Failures (`npm run repo:hygiene`)

- **Zero-byte files or tracked artifacts (`dist/`, `.next/`, `test-results/`, `.env`):** Delete generated output (`rm -rf test-results frontend/test-results .playwright-mcp`) and never stage `.env` or `.pem`/`.key` files.
- **Broken links in docs:** `npm run repo:hygiene` scans Markdown links in `README.md`, `AGENTS.md`, `docs/README.md`, `docs/onboarding/*.md`, `CONTRIBUTING.md`, and `REPOSITORY_MAINTENANCE.md`. Fix the path or remove dead references.
