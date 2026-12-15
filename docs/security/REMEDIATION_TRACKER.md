# Hopper — Security Remediation Tracker (`REMEDIATION_TRACKER.md`)

> **Last Updated:** December 15, 2026  
> **Target Branch:** `main`

---

## 1. Completed Hardening Actions

| Action ID | Target Files | Outcome | Evidence |
|---|---|---|---|
| **REM-01** | `backend/src/server/middleware/tenant-access.ts`, `dashboard.ts`, `repositories.ts`, `signatures.ts`, `billing.ts` | Closed all unlinked-org (`workspace_id IS NULL`) BOLA/IDOR fail-open paths | `security-tenant-isolation.test.ts`, `full-stack-integration.test.ts`, `billing-security.test.ts` |
| **REM-02** | `backend/supabase/migrations/0018_revoked_sessions_and_security_hardening.sql`, `session-revocation.ts`, `routes/auth.ts`, `middleware/auth.ts` | Implemented SHA-256 server-side JWT revocation on logout + unique `jti` claims | `owasp-asvs-security.test.ts` (`revokes JWT session server-side...`) |
| **REM-03** | `backend/src/server/middleware/request-hardening.ts`, `app.ts`, `routes/workspaces.ts`, `error-handler.ts` | Enforced cookie CSRF origin check, `__proto__` stripping, `.strict()` Zod workspace schemas, and production 5xx message redaction | `owasp-asvs-security.test.ts` |
| **REM-04** | `backend/src/lib/security/ssrf-guard.ts`, `api-client.ts`, `slack-alert.processor.ts` | Enforced IPv4/IPv6 private/metadata CIDR + DNS rebinding validation on redirects & Slack webhooks | `owasp-asvs-security.test.ts`, `github-rate-limiting.test.ts` |
| **REM-05** | `backend/src/server/routes/auth.ts` | Enforced non-test OAuth `state` requirement, single-use replay prevention, and per-IP rate limiting (`429`) | `owasp-asvs-security.test.ts`, `github-auth-sync.test.ts` |
| **REM-06** | `frontend/next.config.mjs`, `backend/src/server/middleware/security.ts`, `.github/workflows/security.yml` | Added edge CSP, `X-Frame-Options`, `Permissions-Policy`, HSTS, and automated CI security gate assertions | Next build + Playwright E2E + `owasp-asvs-security.test.ts` |

---

## 2. Operational Items Requiring Owner Approval Before Production Cutover

1. **Database Credential Rotation (`SEC-F11`):** Rotate `hopper_app` PostgreSQL role credentials out-of-band on the production Supabase instance (`ALTER ROLE hopper_app WITH PASSWORD '...'`) rather than using the dev baseline in migration `0008`.
2. **Production Secrets Provisioning:** Supply strong `JWT_SECRET`, `HOPPER_ENCRYPTION_KEY` (32-byte random hex/base64), `GITHUB_APP_PRIVATE_KEY`, `GITHUB_APP_WEBHOOK_SECRET`, `GITHUB_CLIENT_ID`/`GITHUB_CLIENT_SECRET`, `STRIPE_SECRET_KEY`, and `STRIPE_WEBHOOK_SECRET` in Vercel environment configuration.
3. **Production Origins Allowlist:** Configure explicit `CORS_ALLOWED_ORIGINS` and `FRONTEND_URL` values pointing strictly to the production web origin before setting `NODE_ENV=production`.
4. **Cookie-Only Auth Completion (`SEC-F09`):** **DONE** — browser auth is cookie-only; programmatic tokens are memory-only; the legacy `localStorage` `hopper_auth_token` key is purged and ignored. Verified by `auth.test.ts`, `auth.spec.ts`, and `github-auth-sync.test.ts`.
