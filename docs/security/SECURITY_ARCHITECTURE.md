# Hopper — Production Security Architecture (`SECURITY_ARCHITECTURE.md`)

> **Baseline Standard:** OWASP ASVS 5.0.0 Level 2  
> **Repository:** `johan-droid/Hopper` (`main`)  
> **Last Updated:** December 15, 2026

---

## 1. Platform & Trust Boundaries

Hopper operates on Vercel Multi-Service (`vercel.json`) with Next.js `16.5.0` App Router (`frontend/`), Express `4.21` (`backend/`), and PostgreSQL 16 + `pgvector` (Migrations `0001`–`0018`, `FORCE ROW LEVEL SECURITY`). Retired systems (Redis, BullMQ, Cloudflare Workers/Pages, Wrangler) remain absent and enforced by CI guards.

1. **Boundary A — Browser ↔ Next.js (`frontend/next.config.mjs`)**: Serves CSP, `X-Frame-Options: DENY`, `X-Content-Type-Options: nosniff`, `Referrer-Policy`, `Permissions-Policy`, and production HSTS headers across `/(.*)`.
2. **Boundary B — Browser / API Client ↔ Express (`backend/src/server/app.ts`)**:
   - Strict CORS origin allowlist (no wildcard credentialed origins).
   - `sanitizePrototypeMiddleware` recursively strips `__proto__`, `constructor`, and `prototype` keys across `req.body` and `req.query`.
   - `csrfOriginProtectionMiddleware` blocks cross-origin cookie-authenticated (`hopper_session`) state-changing requests (`POST`, `PUT`, `PATCH`, `DELETE`) when `Origin`/`Referer` falls outside allowed origins.
   - `securityHeadersMiddleware` sets API CSP (`default-src 'none'; frame-ancestors 'none'; sandbox`), `Permissions-Policy`, `X-Frame-Options: DENY`, and `nosniff`.
   - `errorHandlerMiddleware` strips internal error details and stack traces on `5xx` responses in `NODE_ENV=production`.
3. **Boundary C — Authentication & Session Lifecycle (`middleware/auth.ts`, `routes/auth.ts`, `session-revocation.ts`)**:
   - Enforces algorithm allowlist (`HS256`, `RS256`, `ES256`), rejects `alg: none`, verifies `exp`/`nbf`/`iss`/`aud`, and extracts unique `jti` claims.
   - Checks `hopper_revoked_tokens` (SHA-256 token hash store with bounded local fast cache, migration `0018`) before accepting any token, invalidated on `POST /api/auth/logout`.
   - Enforces single-use OAuth `state` validation (`claimWebhookDelivery('oauth_state:...')`) and per-IP rate limiting on `/api/auth/github/token`, `/api/auth/dev-login`, `/api/auth/github/callback`, and `/api/auth/sync`.
4. **Boundary D — Tenant Isolation & PostgreSQL (`tenant-access.ts`, Migrations `0005`–`0018`)**:
   - Every workspace/organization/repository/failure/signature/billing route validates membership fail-closed (`canAccessWorkspace`, `canAccessOrganization`, `canAccessRepository`).
   - All public tables enable `ROW LEVEL SECURITY` (`FORCE ROW LEVEL SECURITY` on multi-tenant, telemetry, audit, onboarding, and token-revocation tables), revoke `anon`/`authenticated` PostgREST grants, and scope runtime queries under `hopper_app`.
5. **Boundary E — Outbound SSRF & Secret Protection (`ssrf-guard.ts`, `credential-crypto.ts`, `secret-scrubber.ts`)**:
   - Outbound HTTP redirects (`GitHubApiClient`) and webhooks (`SlackAlertProcessor`) pass through `assertSafeOutboundUrl`, blocking non-HTTPS URLs, embedded credentials, localhost/RFC1918/CGNAT/link-local/cloud metadata IPs (`169.254.169.254`, `::1`, `fe80::/10`, `fc00::/7`, `::ffff:*`), numeric/hex IP encodings, and DNS rebinding.
   - Authenticated AES-256-GCM envelope encryption (`HOPPER_ENCRYPTION_KEY` + rotation keyring) and recursive secret scrubbing (`scrubSecrets`, `sanitizeTelemetryPayload`) protect logs and operational telemetry.
