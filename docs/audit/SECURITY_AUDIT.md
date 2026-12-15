# Hopper — Security Audit

> **Method:** source review of the API, auth middleware, queue, migrations and frontend auth; plus a runtime role-isolation experiment against a disposable local PostgreSQL 16 instance.
> **Scope:** `backend/src`, `backend/supabase/migrations`, `frontend/src`, `vercel.json`, CI workflows.
> **Date:** December 15, 2026 (remediation update).
> **Note:** no production credentials, accounts or infrastructure were used. Production-only claims are marked **NOT VERIFIED**.

Severity: **Critical / High / Medium / Low / Informational**. Every finding lists evidence, scenario, impact, remediation and its verification state.

---

## SEC-001 — Anonymous PostgREST access to `public` tables (Critical) — FIXED

**Affected:** `backend/supabase/migrations/0010_durable_queue_and_coordination.sql`, `0014_ai_gateway_and_circuit_breakers.sql`, `0013_github_integration_and_rate_limiting.sql`, `0005_rls_policies.sql`.

**Evidence**

1. Six tables had RLS disabled entirely: `hopper_job_queue`, `hopper_job_dead_letters`, `hopper_webhook_deliveries`, `hopper_rate_limits`, `hopper_processed_events`, `hopper_diagnosis_locks`. They store CI log snippets, delivery ids and tenant keys.
2. Tenant policies use `auth.uid() IS NULL OR ...` as a "service context" escape (28 occurrences across 0005/0007/0012/0013). An anonymous PostgREST request also has `auth.uid() = NULL`, so the clause matches anonymous traffic.
3. Supabase grants `anon` and `authenticated` access to new `public` tables by default.

**Runtime proof (local PostgreSQL 16):** after creating `anon`/`authenticated` and applying Supabase-style grants:

```
anon queue rows:        ALLOWED (0 rows)
anon tenant failures:   ALLOWED (0 rows)
anon tenant diagnoses:  ALLOWED (0 rows)
```

**Attack scenario:** anyone holding the project's public anon key (shipped to browsers by design) queries `https://<project>.supabase.co/rest/v1/hopper_job_queue` and reads queued CI log payloads, or `workflow_failures` / `diagnostic_reports` across tenants.

**Remediation (implemented):** `0016_close_anonymous_access_and_cover_infrastructure_tables.sql`

- `REVOKE ALL` on all public tables/sequences/functions from `anon` and `authenticated` (guarded by role existence).
- Revokes the matching default privileges so future tables do not inherit access.
- Enables RLS on all six infrastructure tables.
- Adds `TO hopper_app` full-access policies so the runtime role keeps working.

**Post-fix runtime proof:**

```
anon queue rows:        DENIED (42501)
anon tenant failures:   DENIED (42501)
anon tenant diagnoses:  DENIED (42501)
hopper_app queue rows:  ALLOWED
```

**Regression test:** `backend/tests/rls-coverage.test.ts` (every public table has RLS; `anon`/`authenticated` hold no table grants) — passing.

**Residual risk:** the `auth.uid() IS NULL` clauses remain. They are now unreachable for anonymous traffic because the grants are gone, and they are what keep the backend working when it connects as `hopper_app`. Any future grant to `anon`/`authenticated` would re-open the exposure; the regression test is the guard.

---

## SEC-002 — Unauthenticated AI-spending endpoint (High) — FIXED

**Affected:** `backend/src/server/routes/diagnose.ts` (`POST /api/diagnose/adhoc`).

**Evidence:** the route had no `auth` middleware; its only control was an in-process `Map` keyed by IP (15/min). It calls `synthesizeDiagnosis`, which spends provider tokens.

**Attack scenario:** anonymous internet traffic posts large logs and burns the AI budget; the limiter resets per serverless instance and never frees its map entries.

**Remediation (implemented):** route now requires a session (`auth`), and the limiter uses the shared coordination store (`checkTenantRateLimit('adhoc:<profileId>', 15, 60)`). Errors use the `ApiError` envelope; 413 and 429 are explicit.

**Regression test:** `backend/tests/adhoc-auth.test.ts` (anonymous → `401`, `success:false`, `error.code:'UNAUTHORIZED'`, `requestId` present) — passing. `phase15-journeys-h-to-j.test.ts` and `workspace-org-bridge.test.ts` updated to authenticate.

---

## SEC-003 — Default runtime-role password committed (Medium) — OPEN (operational)

**Affected:** `0008_dedicated_runtime_role_and_rls_hardening.sql` (`CREATE ROLE hopper_app … PASSWORD '<literal default>'`).

**Impact:** if production uses `hopper_app` with the shipped password, the credential is public in the repository history.

**Remediation:** rotate the role password out-of-band in every deployed database and keep `DATABASE_URL` in the platform secret store. Do not edit applied migrations. **Not changed here** because a forward migration cannot read the deployment's secret and setting a password to NULL would break documented deployments.

---

## SEC-004 — Session JWT also stored in `localStorage` (Medium) — FIXED

**Affected:** `frontend/src/features/auth/useSession.ts`, `frontend/src/api/client.ts`, `frontend/src/features/auth/tokenStore.ts`.

**Evidence:** the backend set an HttpOnly `hopper_session` cookie, but the client also persisted `hopper_auth_token` in `localStorage` and sent it as `Authorization: Bearer`. Any XSS could steal the token.

**Remediation (implemented):** browser auth is cookie-only. The OAuth callback JSON no longer returns a token; programmatic tokens live in memory only (`tokenStore.ts`); Supabase session storage is tab-scoped `sessionStorage`; the legacy `hopper_auth_token` key is purged on bootstrap and never trusted; sign-out clears the TanStack Query cache, selected workspace, memory token, and session state.

**Verification:** `frontend/src/features/auth/auth.test.ts` (9 tests), `frontend/e2e/auth.spec.ts` (legacy-token purge/ignore), `backend/tests/github-auth-sync.test.ts` (callback sets HttpOnly cookie and returns no token). CI rejects new `localStorage/sessionStorage.setItem('hopper_auth_token')` calls in `frontend/src`.

---

## SEC-005 — `?token=` login injection (Medium) — FIXED

**Affected:** `frontend/src/features/auth/AuthScreen.tsx`.

**Evidence:** the screen wrote any `?token=` query value into `localStorage` and redirected. The backend no longer returns tokens in URLs, so the branch was dead but exploitable as login CSRF / session fixation.
**Fix (this pass):** every URL-token handoff was removed — `AuthScreen`, the `/auth` `LoginPage`, the global `useSessionBootstrap`, and the backend `/login/callback` HTML route (plus its `vercel.json` rewrite). The session now arrives only via the HttpOnly cookie set by `/api/auth/github/callback`; the JSON code-exchange response remains for the client exchange only. Regression guard: `auth.spec.ts › a URL-supplied token is ignored and never persisted`.

**Remediation:** removed the branch. The genuine code-exchange response now sets the HttpOnly cookie and returns no token; `SESSION_TOKEN_KEY` is no longer used for browser persistence.

---

## SEC-006 — No Content-Security-Policy (Low) — FIXED (finding was stale)

**Affected:** `backend/src/server/middleware/security.ts`, `frontend/next.config.mjs`.

**Evidence:** the original audit inspected an older revision. The current code enforces a CSP in both the Next.js frontend headers and the API security middleware, alongside `nosniff`, `X-Frame-Options: DENY`, `Referrer-Policy`, and HSTS in production.

**Verification:** header configuration is present in both files; the production build and browser suite pass with it enforced. A preview-deployment violation sweep is still recommended when staging exists.

---

## SEC-007 — Inconsistent error contract / missing request id (Low) — FIXED

**Evidence:** `errorHandlerMiddleware` nested `requestId` under `error` while `AGENTS.md` requires a top-level `requestId`; webhook/adhoc routes returned bare `{ error: string }`.

**Remediation:** top-level `requestId` added to the envelope (nested copy kept for compatibility); the ad-hoc route now throws `ApiError`. Webhook ingress keeps its bare shape deliberately — GitHub/Stripe do not consume it, and changing it risks their retry semantics. Documented as an accepted exception.

---

## SEC-009 — Production could run the deterministic mock AI provider (High) — FIXED

**Affected:** `backend/src/server/app.ts` (`validateRuntimeConfig`).

**Evidence:** `AI_PROVIDER=mock` was accepted in production, which would present deterministic fallback output as a live diagnosis.

**Remediation:** production startup now rejects `AI_PROVIDER=mock` with a configuration error. Regression test: `backend/tests/runtime-config.test.ts` (4 tests).

---

## SEC-010 — Metrics endpoint could expose operational data (Medium) — FIXED

**Affected:** `backend/src/server/routes/metrics.ts`.

**Evidence:** a metrics endpoint without authentication would expose queue depth, database health, AI spend, and alert state.

**Remediation:** `/api/metrics` requires `Authorization: Bearer <METRICS_TOKEN>` or `<CRON_SECRET>`; missing/incorrect credentials return `401`. Regression test: `backend/tests/metrics-api.test.ts` (3 tests).

---

## SEC-011 — RLS is not the API authorization boundary (Medium) — DOCUMENTED / ACCEPTED

**Evidence:** backend pooled queries connect as `hopper_app` without setting a JWT claim, so PostgreSQL RLS does not scope API queries. API routes enforce workspace membership and tenant scoping; RLS blocks cross-tenant assigned rows when a claim is present (Supabase/PostgREST paths).

**Remediation:** runtime-role probes prove the RLS behavior, and `docs/security/SECURITY_OVERVIEW.md` §3 states the boundary honestly. Do not claim kernel-level RLS for API queries. A future change could set a per-request tenant GUC, but that is not implemented.

---

## SEC-008 — Dependency advisories (Informational) — OPEN

`npm audit --omit=dev --audit-level=high` → exit 0. Two **moderate** advisories remain: `@vercel/queue` → `minimatch` (ReDoS). No high/critical. Fix requires the upstream package bump; tracked as P2.

---

## Controls verified as present

| Control | Evidence |
|---|---|
| GitHub webhook HMAC-SHA256 over raw body, constant-time compare | `lib/github/app-auth.ts`, `webhook.test.ts` |
| Replay dedup by `x-github-delivery`, fail-closed (503) when dedup unavailable | `routes/webhooks.ts`, `queue/coordination.ts` |
| JWT algorithm allowlist (`HS256/RS256/ES256`), `none` rejected, timing-safe compare, production refuses the dev secret | `server/middleware/auth.ts` |
| OAuth state HMAC-signed, redirect sanitised to same-site relative paths | `routes/auth.ts`, `AuthScreen.tsx` |
| `dev-login` forbidden in production | `routes/auth.ts` |
| CORS allowlist; production refuses wildcard | `server/app.ts`, `validateRuntimeConfig` |
| Bounded bodies (1 MB default, 256 KB urlencoded) with raw buffer only for HMAC | `server/app.ts` |
| Security headers (nosniff, DENY framing, referrer, HSTS) + enforced CSP | `server/middleware/security.ts`, `frontend/next.config.mjs` |
| Cron endpoint requires `CRON_SECRET` bearer | `routes/cron.ts` |
| Metrics endpoint requires `METRICS_TOKEN`/`CRON_SECRET` | `routes/metrics.ts`, `metrics-api.test.ts` |
| Production rejects `AI_PROVIDER=mock` | `server/app.ts`, `runtime-config.test.ts` |
| Browser session is HttpOnly cookie; legacy localStorage token purged/ignored | `features/auth/tokenStore.ts`, `auth.test.ts`, `auth.spec.ts` |
| Workspace RBAC middleware on mutating routes | `middleware/rbac.ts`, `workspaces.ts` |
| Secret scrubbing before persistence or AI calls | `lib/parser/secret-scrubber.ts`, `scrubber.test.ts` |
| Untrusted-log boundaries in prompts | `lib/ai/prompt*`, `ai-gateway.test.ts` |
| Tenant isolation tests | `security-tenant-isolation.test.ts`, `authorization-matrix.test.ts` |

## Honest scope limits

- No pen-test of a deployed instance; no Supabase project was used. SEC-001 was proven against a local PostgreSQL with Supabase-equivalent roles and grants.
- RLS is tested locally as `postgres` (superuser) in application tests, so application-level tests do not exercise RLS. `rls-coverage.test.ts` checks configuration; `SET ROLE` probes check behaviour. Runtime-role probes with a JWT claim prove cross-tenant assigned rows are blocked, but pooled API queries do not set that claim — API authorization is the primary boundary (SEC-011).
- Production CSP violation sweeps, live OAuth, Stripe, and provider calls remain **NOT VERIFIED** without staging credentials.
- No production secrets were used or printed.
