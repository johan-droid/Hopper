# Hopper — Environment Variables, Secrets & Domains Mapping (Phase 9)

> **Phase:** 9 — Environment Variables, Secrets & Domains  
> **Updated:** December 5, 2026

---

## 1. Environment Variable & Binding Register

| Key | Classification | Vercel Location (Legacy) | Cloudflare Location | Notes / Validation |
|---|---|---|---|---|
| `NODE_ENV`, `APP_NAME`, `APP_ENV`, `QUEUE_STORE`, `QUEUE_TRANSPORT`, `COORDINATION_BACKEND`, `WORKER_IN_PROCESS`, `QUEUE_DRAIN_BATCH`, `AI_PROVIDER`, `AI_ENABLE_*`, `AI_ROUTING_MODE`, `AI_MAX_*`, `AI_MONTHLY_BUDGET_USD`, `AI_REQUEST_TIMEOUT_MS`, `AI_RETRY_INITIAL_DELAY_MS`, `EMBEDDING_MODEL`, `ENABLE_COMMERCIAL_QUOTA`, `AUTO_RETRY_POLICY_ENABLED`, `MAX_REQUEST_BODY` | Public / Non-secret config | Vercel Project Env / `backend/.env` | `wrangler.jsonc` `vars` (and `env.staging.vars` / `env.production.vars`) | Validated by `validateRuntimeConfig()` on Worker boot |
| `HYPERDRIVE` | Cloudflare Binding (`id`) | N/A (`DATABASE_URL` pooled) | `wrangler.jsonc` `hyperdrive` (`env.HYPERDRIVE.connectionString`) | Replaces direct Supabase pooler TCP dialing with Cloudflare edge pooling (`pg >= 8.16.3`). Provisioning currently `BLOCKED` until Cloudflare auth |
| `CI_EVENTS_QUEUE` | Cloudflare Binding (Queue) | Legacy `@vercel/queue` (removed) | `wrangler.jsonc` `queues` (optional push accelerator) | PostgreSQL outbox remains mandatory system of record; push enabled when binding present |
| `DATABASE_URL` | **Secret** | Vercel Env (`production`, `preview`) | `wrangler secret put DATABASE_URL` / `.dev.vars` | Fallback when Hyperdrive binding absent (local `wrangler dev`, Node/Docker) |
| `DIRECT_URL` | **Secret** | Vercel Env (`production`, `preview`) | GitHub Actions Secrets / CLI `npm run migrate` ONLY | Never needed at Worker runtime; migrations run from CI / Node CLI |
| `JWT_SECRET` | **Secret** | Vercel Env (`production`) | `wrangler secret put JWT_SECRET` / `.dev.vars` | Signs Hopper session JWTs & HMAC OAuth state tokens |
| `SUPABASE_URL`, `SUPABASE_JWT_SECRET`, `SUPABASE_JWT_PUBLIC_KEY` | Config / **Secret** | Vercel Env (`production`, `preview`) | `wrangler secret put` (`SUPABASE_JWT_SECRET`) / `vars` (`SUPABASE_URL`, public key) | Used for dual-mode Supabase JWT validation |
| `GITHUB_APP_ID`, `GITHUB_APP_CLIENT_ID`, `GITHUB_APP_CLIENT_SECRET`, `GITHUB_APP_WEBHOOK_SECRET`, `GITHUB_APP_PRIVATE_KEY` | Config / **Secret** | Vercel Env (`production`, `preview`) | `wrangler secret put GITHUB_APP_*` / `.dev.vars` | Verified mandatory in production (`validateRuntimeConfig()`) |
| `GROQ_API_KEY`, `NVIDIA_NIM_API_KEY`, `OPENAI_API_KEY`, `ANTHROPIC_API_KEY` | **Secret** | Vercel Env (`production`) | `wrangler secret put` / `.dev.vars` | Never exposed to frontend bundle (`VITE_*` / `NEXT_PUBLIC_*` prohibited) |
| `STRIPE_SECRET_KEY`, `STRIPE_WEBHOOK_SECRET`, `STRIPE_PRICE_ID_*` | **Secret** / Config | Unset in Vercel (`validation_free_tier`) | `wrangler secret put` (optional) | Free validation mode runs when Stripe keys are unset |
| `CRON_SECRET` | **Secret** | Unset in Vercel | `wrangler secret put CRON_SECRET` / `.dev.vars` | Protects manual `/api/cron/queue-drain` HTTP calls; Cloudflare `scheduled()` Cron executes directly inside Worker runtime |
| `APP_URL`, `FRONTEND_URL`, `CORS_ALLOWED_ORIGINS` | Origin Config | Vercel Env (`production`) | `wrangler.jsonc` `vars` or `wrangler secret put` per environment | Must match active Cloudflare `workers.dev` or custom domain in production (no wildcard `*`) |
| `VITE_SUPABASE_URL`, `VITE_SUPABASE_ANON_KEY`, `VITE_API_BASE_URL`, `VITE_DEMO_AUTH_ENABLED` | Frontend Build-Time Public Vars | `NEXT_PUBLIC_SUPABASE_*` in Vercel | `.env.production` / CI build env passed to `vite build` | `VITE_API_BASE_URL` remains empty `""` for unified same-origin deployment |

---

## 2. Vercel → Cloudflare Environment Parity Gaps Identified

Inspection of Vercel project `hopper` (`prj_nlXgF5GcfmIsopOUV1ncQK9HCPTC`) revealed:
1. `AI_PROVIDER` was not explicitly set in Vercel project env (defaulted in code to `mock` unless set; `wrangler.jsonc` explicitly sets `"AI_PROVIDER": "groq"` for `staging` and `production`).
2. `CRON_SECRET` was unset on Vercel (manual `/api/cron/queue-drain` returned `503`). Cloudflare's native `scheduled()` Cron Trigger bypasses HTTP auth completely and should additionally keep `CRON_SECRET` set as a secret if manual HTTP trigger fallback is desired.
3. `NEXT_PUBLIC_SUPABASE_URL` & `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` were configured on Vercel; `frontend/vite.config.ts` retains `envPrefix: ['VITE_', 'NEXT_PUBLIC_']` and `frontend/src/lib/supabase.ts` checks both `VITE_*` and `NEXT_PUBLIC_*`, guaranteeing seamless key compatibility!

---

## 3. Domain & TLS Strategy

- **Current Live Origin (Untouched Rollback):** `https://hopper-rho.vercel.app`
- **Target Cloudflare Preview / Dev Origin:** `https://hopper.<subdomain>.workers.dev` (`BLOCKED` until Cloudflare auth)
- **Target Production Custom Domain:** Configure Cloudflare Worker Custom Domain / Route once domain DNS zone is verified on the target Cloudflare account (e.g., if moving `graftai.tech` or a Hopper custom domain to Cloudflare DNS).
- **Cutover Protocol (Do Not Execute Unapproved):**
  1. Provision secrets via `wrangler secret put --env production` and Hyperdrive via `wrangler hyperdrive create`.
  2. Deploy Worker + Assets (`npx wrangler deploy --env production`).
  3. Add Cloudflare origin to GitHub App webhook URL + GitHub OAuth callback allowlist + Supabase Auth URL allowlist.
  4. Verify smoke checks (`scripts/ci/verify-deployment.sh`), then flip DNS / webhook primary to Cloudflare while retaining Vercel read-only for emergency rollback.
