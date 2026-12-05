# Hopper — Security Audit

> **Method:** source review of the API, auth middleware, queue, migrations and frontend auth; plus a runtime role-isolation experiment against a disposable local PostgreSQL 16 instance.
> **Scope:** `backend/src`, `backend/supabase/migrations`, `frontend/src`, `vercel.json`, CI workflows.
> **Date:** December 5, 2026.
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

## SEC-004 — Session JWT also stored in `localStorage` (Medium) — OPEN

**Affected:** `frontend/src/features/auth/useSession.ts`, `frontend/src/api/client.ts`.

**Evidence:** the backend sets an HttpOnly `hopper_session` cookie, but the client also persists `hopper_auth_token` in `localStorage` and sends it as `Authorization: Bearer`. Any XSS yields token theft.

**Mitigation already present:** HttpOnly cookie path exists; no `dangerouslySetInnerHTML` of log content (React escapes); CSP is absent (see SEC-006).

**Remediation:** drop the `localStorage` token and rely on the cookie for `/api` calls (same origin), or keep the token in memory only. Not implemented in this pass because it changes the auth data path and needs its own runtime verification of OAuth round-trips.

---

## SEC-005 — `?token=` login injection (Medium) — FIXED

**Affected:** `frontend/src/features/auth/AuthScreen.tsx`.

**Evidence:** the screen wrote any `?token=` query value into `localStorage` and redirected. The backend no longer returns tokens in URLs, so the branch was dead but exploitable as login CSRF / session fixation.
**Fix (this pass):** every URL-token handoff was removed — `AuthScreen`, the `/auth` `LoginPage`, the global `useSessionBootstrap`, and the backend `/login/callback` HTML route (plus its `vercel.json` rewrite). The session now arrives only via the HttpOnly cookie set by `/api/auth/github/callback`; the JSON code-exchange response remains for the client exchange only. Regression guard: `auth.spec.ts › a URL-supplied token is ignored and never persisted`.

**Remediation:** removed the branch. `SESSION_TOKEN_KEY` remains only for the genuine code-exchange response.

---

## SEC-006 — No Content-Security-Policy (Low) — OPEN

**Affected:** `backend/src/server/middleware/security.ts` (sets `nosniff`, `X-Frame-Options: DENY`, `Referrer-Policy`, HSTS in production, no CSP), Next.js frontend headers.

**Remediation:** add a report-only CSP first (Next.js inline bootstrap requires a nonce or hash), verify in a preview, then enforce. Not implemented here because a wrong policy would break hydration and cannot be validated without a preview deployment.

---

## SEC-007 — Inconsistent error contract / missing request id (Low) — FIXED

**Evidence:** `errorHandlerMiddleware` nested `requestId` under `error` while `AGENTS.md` requires a top-level `requestId`; webhook/adhoc routes returned bare `{ error: string }`.

**Remediation:** top-level `requestId` added to the envelope (nested copy kept for compatibility); the ad-hoc route now throws `ApiError`. Webhook ingress keeps its bare shape deliberately — GitHub/Stripe do not consume it, and changing it risks their retry semantics. Documented as an accepted exception.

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
| Security headers (nosniff, DENY framing, referrer, HSTS) | `server/middleware/security.ts` |
| Cron endpoint requires `CRON_SECRET` bearer | `routes/cron.ts` |
| Workspace RBAC middleware on mutating routes | `middleware/rbac.ts`, `workspaces.ts` |
| Secret scrubbing before persistence or AI calls | `lib/parser/secret-scrubber.ts`, `scrubber.test.ts` |
| Untrusted-log boundaries in prompts | `lib/ai/prompt*`, `ai-gateway.test.ts` |
| Tenant isolation tests | `security-tenant-isolation.test.ts`, `authorization-matrix.test.ts` |

## Honest scope limits

- No pen-test of a deployed instance; no Supabase project was used. SEC-001 was proven against a local PostgreSQL with Supabase-equivalent roles and grants.
- RLS is tested locally as `postgres` (superuser) in application tests, so application-level tests do not exercise RLS. `rls-coverage.test.ts` checks configuration; `SET ROLE` probes check behaviour.
- No production secrets were used or printed.
