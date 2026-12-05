# Hopper — Cloudflare Staging Acceptance Matrix (Tasks 5–8)

> **Environment Target:** Cloudflare `staging` (`wrangler.jsonc` -> `env.staging`, Worker name `hopper-staging`)  
> **Current Acceptance Status:** **LOCAL `workerd` RUNTIME PASSED · LIVE REMOTE STAGING `BLOCKED` (Pending Cloudflare Auth)**

---

## 1. Environment Variable Parity Matrix (Vercel vs Cloudflare)

| Variable Key | Vercel Status (`prj_nlXgF5GcfmIsopOUV1ncQK9HCPTC`) | Visibility / Classification | Cloudflare Target (`wrangler.jsonc` / Secret) | Verified Status |
|---|---|---|---|---|
| `DATABASE_URL` | Set (`production`, `preview`) | **Secret** | `HYPERDRIVE.connectionString` (auto-propagated) + optional `wrangler secret` | Verified locally vs Postgres 16 in `workerd` |
| `DIRECT_URL` | Set (`production`, `preview`) | **Secret** | GitHub Actions / CLI `npm run migrate` ONLY | Verified via migration suite |
| `JWT_SECRET` | Set (`production`) | **Secret** | `wrangler secret put JWT_SECRET` | Verified in Express + `workerd` |
| `SUPABASE_URL`, `SUPABASE_JWT_SECRET` | Set (`production`, `preview`) | Config / **Secret** | `vars` (`SUPABASE_URL`) / `wrangler secret` (`SUPABASE_JWT_SECRET`) | JWT logic tested in `auth-verification.test.ts` |
| `SUPABASE_SECRET_KEY` | Set in Vercel | **Unused** | Not read anywhere in `backend/src` or `frontend/src` | Confirmed unused |
| `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` | Set (`production`, `preview`) | **Public (FE Build)** | Vite `envPrefix: ['VITE_', 'NEXT_PUBLIC_']` (`VITE_SUPABASE_*` recommended) | Verified in `supabase.ts` |
| `GITHUB_APP_ID`, `GITHUB_APP_CLIENT_ID`, `GITHUB_APP_CLIENT_SECRET`, `GITHUB_APP_WEBHOOK_SECRET`, `GITHUB_APP_PRIVATE_KEY` | Set (`production`, `preview`) | Config / **Secret** | `wrangler secret put GITHUB_APP_*` | HMAC ingress verified in `workerd`; live GitHub API `NOT TESTED` (no staging keys) |
| `GROQ_API_KEY`, `NVIDIA_NIM_API_KEY` | Set (`production`) | **Secret** | `wrangler secret put` | Gateway mock/unit tested; live keys `NOT TESTED` |
| `APP_URL`, `FRONTEND_URL`, `CORS_ALLOWED_ORIGINS` | Set (`production`) | Origin Config | Must be staging origin (`https://hopper-staging.<sub >.workers.dev`) | Validated by `validateRuntimeConfig()` |
| `CRON_SECRET` | **Missing in Vercel** | **Secret** | Optional HTTP fallback secret (`scheduled()` runs natively without HTTP) | Native `scheduled()` tested in `workerd` |
| `STRIPE_SECRET_KEY`, `STRIPE_WEBHOOK_SECRET` | Unset (`validation_free_tier`) | **Secret** (Optional) | Optional (`validation_free_tier` when unset) | Tested offline in `stripe-billing.test.ts` |

---

## 2. Staging Acceptance Checklist

| Acceptance Gate | Local `workerd` Evidence | Remote Cloudflare Staging |
|---|---|---|
| Homepage (`GET /`) & Static Assets | **PASS** (`200`, `id="root"`, `_headers`) | **BLOCKED** (requires `wrangler login` / API token) |
| SPA Deep Routing & Fallback (`GET /app/overview`, `/auth?token=forged`) | **PASS** (`200`, Playwright 59/60 pass, 1 skip) | **BLOCKED** |
| Security Headers (`X-Frame-Options: DENY`, CSP, `nosniff`) | **PASS** (checked on `/` and `/app/overview`) | **BLOCKED** |
| Database + `pgvector` + Concurrency in `workerd` | **PASS** (`PostgreSQL 16.15`, `hasPgvector: true`, 6 concurrent requests) | **BLOCKED** (Hyperdrive provisioning needed) |
| GitHub Webhook HMAC -> Durable Outbox | **PASS** (`202 queued`, 6/6 burst requests) | **BLOCKED** |
| Cron Trigger Outbox Drain (`scheduled()`) | **PASS** (`claimed=1 completed=1`, `/cdn-cgi/local/scheduled`) | **BLOCKED** |
| Free-Tier Eligibility Check | Unified Worker + Static Assets + Cron Triggers fit Cloudflare Workers Free tier (`<= 10ms` CPU per request, `<= 3 MiB` gzipped — current upload `563.26 KiB`); **Cloudflare Queues requires Workers Paid plan** and stays optional/commented until paid plan confirmed | Operator verification before creating Queues |
