# Hopper — Cloudflare Security Hardening & Compliance Audit (Phase 10)

> **Phase:** 10 — Security Hardening & Compliance Review  
> **Updated:** December 5, 2026

---

## 1. Boundary & Control Verification Matrix

| Security Control | Pre-Migration Mechanism (Vercel) | Post-Migration Mechanism (Cloudflare) | Status |
|---|---|---|---|
| **CORS Origin Enforcement** | Express middleware in `backend/src/server/app.ts` refuses wildcards and requires explicit `CORS_ALLOWED_ORIGINS` in production | Preserved in Express Worker (`app.ts`); `validateRuntimeConfig()` throws in `NODE_ENV=production` if `CORS_ALLOWED_ORIGINS` is unset | **PASS** |
| **Security & CSP Headers** | `frontend/vercel.json` + Express `securityHeadersMiddleware` (`nosniff`, `DENY`, `HSTS`, `strict-origin-when-cross-origin`, CSP) | `frontend/public/_headers` (emitted to `frontend/dist/_headers` for Cloudflare Edge Assets) + Express `securityHeadersMiddleware` (`strict`, `HSTS` in prod) | **PASS** |
| **GitHub & Stripe Webhook HMAC** | Raw body preserved in `express.json({ verify })` + `crypto.timingSafeEqual` (`webhooks.ts`) | Identical middleware & raw body buffer over `cloudflare:node` `handleAsNodeRequest`; fails closed (`503`) if webhook secret missing | **PASS** |
| **Webhook Replay & Rate Limits** | `hopper_claim_webhook_delivery` + `hopper_consume_rate_limit` in PostgreSQL | Preserved in PostgreSQL via Hyperdrive request-scoped executor; fail-closed replay guard returns `503` on DB unavailability | **PASS** |
| **Session Cookies & Auth** | `HttpOnly; SameSite=Lax; Secure` cookie (`hopper_session`) + HMAC OAuth state (`verifySignedOAuthState`) | Single-origin Worker + Assets keeps cookies `SameSite=Lax` without loosening CORS; stateless HMAC OAuth state eliminates isolate memory reliance; `/auth?token=` session-fixation remains ignored (verified by E2E `auth.spec.ts`) | **PASS** |
| **Tenant Isolation & RLS** | `FORCE ROW LEVEL SECURITY` under `hopper_app` + `withTenantContext()` setting `request.jwt.claim.sub` transaction-locally | `withTenantContext()` runs sequentially inside a single transaction on request-scoped `pg.Client` (`runExclusive` mutex), preventing connection pool cross-tenant state leakage | **PASS** |
| **Log & AI Prompt Scrubbing** | `SecretScrubber` + `<UNTRUSTED_CI_LOG>` boundary prior to persistence or LLM dispatch | Completely unchanged in `backend/src/lib/parser/secret-scrubber.ts` | **PASS** |
| **Secret Hygiene** | `.env` git-ignored; `verify-no-committed-secrets.py` CI gate | `.dev.vars`, `.dev.vars.*` (except `.dev.vars.example`), `.wrangler/` added to `.gitignore`; `wrangler.jsonc` holds zero secrets | **PASS** |
| **Cron Endpoint Auth** | `/api/cron/queue-drain` requires `Authorization: Bearer <CRON_SECRET>` (`503` if unset) | Preserved on HTTP route; native Cloudflare `scheduled()` invokes worker logic directly without HTTP exposure | **PASS** |

---

## 2. Cloudflare-Specific Security Notes
- **`_headers` Coverage:** Cloudflare Workers Static Assets reads `_headers` from `frontend/dist/_headers`. When `run_worker_first` executes `/api/*`, `securityHeadersMiddleware` sets headers directly on API responses. Static pages and JS/CSS assets receive headers from `_headers` automatically.
- **No Secret Leakage to Frontend:** Vite `envPrefix` accepts only `VITE_*` and `NEXT_PUBLIC_*`. `verify-no-committed-secrets.py` + `gitleaks` run on CI for every push/PR.
