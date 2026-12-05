# Hopper — Cloudflare Production Deployment Runbook

> **Platform:** Cloudflare Workers + Workers Static Assets + Hyperdrive + Cron Triggers (+ optional Cloudflare Queues)  
> **Config File:** `wrangler.jsonc`  
> **Database:** Supabase PostgreSQL 16 + `pgvector` (migrations run externally from CI / Node CLI via `DIRECT_URL`)

---

## 1. Prerequisites

1. Node.js `>= 20` and `npm ci` at repository root.
2. Authenticated Wrangler CLI (`npx wrangler login`, or `CLOUDFLARE_API_TOKEN` + `CLOUDFLARE_ACCOUNT_ID` exported in CI).
3. Supabase PostgreSQL 16 database with `pgvector` enabled and migrations `0001`–`0016` applied (`npm run migrate` using `DIRECT_URL`).
4. GitHub App credentials, AI provider API key (`GROQ_API_KEY` / `NVIDIA_NIM_API_KEY`), and optional Stripe billing credentials.

---

## 2. Provision Stateful Cloudflare Bindings (One-Time Per Environment)

### 2.1 Hyperdrive (Connection Pooling for Supabase Postgres)
Hyperdrive maintains warm PostgreSQL connections at Cloudflare's edge and is required in staging/production so Workers requests avoid cold TLS handshakes (`pg >= 8.16.3`):

```bash
# Production Hyperdrive config pointing at Supabase pooled or primary Postgres URI
npx wrangler hyperdrive create hopper-postgres-prod \
  --connection-string="postgresql://hopper_app:<password>@<db-host>:5432/postgres?sslmode=require"
```

Add the returned `<hyperdrive-config-id>` into `wrangler.jsonc` under `env.production.hyperdrive`:

```jsonc
"hyperdrive": [
  { "binding": "HYPERDRIVE", "id": "<hyperdrive-config-id>" }
]
```

> **Schema Migrations:** Always run `npm run migrate` against `DIRECT_URL` directly from Node or `.github/workflows/database-migrations.yml` — never route DDL through Hyperdrive or Worker HTTP routes.

### 2.2 Optional Cloudflare Queues Push Accelerator (Workers Paid Plan)
Hopper's durable outbox (`hopper_job_queue`) works on **every** Cloudflare plan using Cron Triggers (`scheduled()`). On Workers Paid plans, create optional queues for sub-second push dispatch:

```bash
npx wrangler queues create hopper-ci-events
npx wrangler queues create hopper-ci-events-dlq
```

Uncomment `"queues"` in `wrangler.jsonc` (`env.production.queues`). When bound, `QUEUE_TRANSPORT=auto` pushes wake-up messages immediately after the durable Postgres insert and acknowledges/retries batches in `queue()`.

---

## 3. Configure Secrets (`wrangler secret` or Vercel Env Sync)

Never commit secrets to `.dev.vars` or `wrangler.jsonc` `vars`. If Vercel environment variables are readable (not marked `"sensitive"` in Vercel), `npm run cf:sync-env` transfers them cleanly; variables marked `"type": "sensitive"` on Vercel cannot be read back via CLI/API (Vercel emits `"[SENSITIVE]"` and the sync script will reject uploading placeholders), so upload those directly from your secret store via `wrangler secret put`:

```bash
# Authenticate Cloudflare first (one-time)
npx wrangler login

# Sync Vercel production env vars -> Cloudflare Worker secrets
npm run cf:sync-env -- --origin https://<your-worker>.<subdomain>.workers.dev
# Or target staging:
# npm run cf:sync-env -- --env staging --origin https://hopper-staging.<subdomain>.workers.dev
```

Alternatively, upload secrets manually per target environment:

```bash
for key in \
  DATABASE_URL \
  JWT_SECRET \
  SUPABASE_URL \
  SUPABASE_JWT_SECRET \
  GITHUB_APP_ID \
  GITHUB_APP_CLIENT_ID \
  GITHUB_APP_CLIENT_SECRET \
  GITHUB_APP_WEBHOOK_SECRET \
  GITHUB_APP_PRIVATE_KEY \
  GROQ_API_KEY \
  NVIDIA_NIM_API_KEY \
  CRON_SECRET \
  APP_URL \
  FRONTEND_URL \
  CORS_ALLOWED_ORIGINS; do
  npx wrangler secret put "$key" --env production
done
```

For local `wrangler dev`, copy `.dev.vars.example` -> `.dev.vars` (git-ignored).

---

## 4. Build, Dry-Run & Deploy

```bash
# 1. Build frontend Vite SPA (into frontend/dist) and backend Worker bundle (backend/dist/worker.js)
npm run build

# 2. Validate Worker bundle + Static Assets without publishing
npx wrangler deploy --dry-run --env production --outdir .wrangler/dry-run

# 3. Deploy to staging or production
npx wrangler deploy --env staging
npx wrangler deploy --env production
```

Frontend build-time variables (`VITE_SUPABASE_URL`, `VITE_SUPABASE_ANON_KEY`) must be present in the environment when `npm run build:frontend` executes (`VITE_API_BASE_URL` remains empty `""` for unified same-origin routing).

---

## 5. Post-Deploy Cutover Checklist

1. **GitHub App Webhook URL:** `https://<production-domain>/api/webhooks/github`
2. **GitHub OAuth Callback Allowlist:** `https://<production-domain>/api/auth/github/callback`
3. **Supabase Auth Redirect URLs:** Add `https://<production-domain>/**`
4. **Verification Script:**
   ```bash
   bash scripts/ci/verify-deployment.sh https://<production-domain> https://<production-domain> production
   ```
5. **Workers Observability:** Tail live traces via `npx wrangler tail --env production` or inspect Cloudflare **Workers Logs** (`observability.enabled: true`).
