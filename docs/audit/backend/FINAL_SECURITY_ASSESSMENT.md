# Hopper Final Security Assessment

**Branch:** `audit/backend-deep-inspection`  
**Base Commit:** `f4d3796`  
**Date:** 2026-12-22  
**Overall Security Posture:** **Strong for staging (`CONDITIONAL GO` for production pending `BE-018` decision & `SEC-003` operator rotation)**

---

## 1. Authentication & Session Security
- **GitHub OAuth / JWT verification:** HttpOnly session cookies only (verified zero `localStorage`/`sessionStorage` persistence of `hopper_auth_token` in `frontend/src/`).
- **Hardened controls (`BE-004`, `BE-005`, `BE-013`, `BE-029`, `BE-030`, `BE-032`):**
  - Explicit `emailVerified: true` strictly from GitHub `/user/emails` verified entries (never falls back to unverified `emails[0]`).
  - Production rejects missing or default (`DEFAULT_DEV_JWT_SECRET`) JWT secrets and refuses default OAuth state secrets.
  - Strict `/^\d+$/` timestamp validation + 15s fetch timeout on token exchange.
  - Safe cookie `decodeURIComponent`, RFC 7515 `ES256` `ieee-p1363` verification, and mandatory `iss` equality when `expectedIssuer` is provided.
  - `POST /api/auth/logout` rate-limited (`30`) and accepts only plausible JWT shapes (`<= 4096` chars, 3 dot-separated segments) before inserting revoked SHA-256 hashes.
- **Open note:** `BE-INFO-02` — verify Supabase Auth locks user mutation of `user_metadata.provider_id`.

## 2. Authorization & Multi-Tenant Isolation
- **Critical privilege escalation eliminated (`BE-001`):** Removed mutable `profile.username` from `HOPPER_FEEDBACK_ADMIN_USER_IDS` and `HOPPER_SECURITY_REVIEWER_USER_IDS`; only immutable IDs are checked.
- **Cross-user/cross-tenant takeover protections (`BE-002`, `BE-003`, `BE-024`, `BE-025`, `BE-026`, `BE-027`, `BE-028`):**
  - `workspace_sync_states` preserves encrypted GitHub tokens only when `user_profile_id = EXCLUDED.user_profile_id`; cross-user sync returns `409 SYNC_REAUTH_REQUIRED`.
  - GitHub sync checks existing org/repo ownership against `activeWorkspaceId` and scopes webhook removals by `org_id`.
  - Workspace member mutations use `pg_advisory_xact_lock` + `actorIsOwner` guards (prevents admin-vs-owner TOCTOU escalation).
  - Repo/org `linkWorkspace()` uses CAS `expectedWorkspaceId` and propagates `workspace_id` to leaf tables (`failure_signatures`, `workflow_failures`, `diagnostic_reports`).
  - `processGitHubSyncJob()` re-verifies active non-viewer workspace membership at worker execution time.
  - `/api/telemetry/overview` scopes queue/dead-letter joins by both `repo_full_name` and `org_login`.
- **Database kernel RLS (`BE-017`, `BE-023`, `0032`, `0033`):**
  - 40/40 `public` tables have RLS enabled (`29/40` `FORCE RLS`).
  - Zero `anon`/`authenticated` table grants and zero `PUBLIC`/`anon`/`authenticated` custom function `EXECUTE` grants (`0032` + `0034` functions verified).
  - `0033` blocks cross-tenant `NULL`-workspace repository inserts and `user_profiles` privilege self-escalation (`role`, `is_feedback_admin`, `is_security_reviewer`) under `hopper_app`.
- **Open High item (`BE-018`, partially mitigated):** Express does not yet call `withTenantContext()`/`withWorkspaceContext()`; see `REMAINING_RISKS.md` for deployment implications.

## 3. Ingress, Headers, CORS & SSRF Defense
- **Express hardening (`BE-012`, `BE-015`, `BE-016`):**
  - `x-powered-by` disabled; `Content-Security-Policy` present (verified in prod-parity smoke test).
  - `req.headers['x-request-id']` overwritten with validated correlation ID (`/^[A-Za-z0-9._:-]{1,128}$/`).
  - Wildcard CORS refused in production (`CORS_ALLOWED_ORIGINS` strictly validated); CSRF origin protection bypassed only for non-empty `Bearer` tokens.
  - `trust proxy = 1` aligned with Vercel TLS termination.
- **SSRF defense (`BE-009`):** Blocks IPv4/IPv6 private, link-local, metadata, NAT64 (`64:ff9b::/96`), 6to4 (`2002::/16`), IPv4-compatible (`::a.b.c.d`), and trailing-dot hostnames; production `GitHubApiClient` requires `https:`, forbids embedded credentials, and blocks loopback. `BE-INFO-01` (DNS rebinding pinning via `undici`) remains deferred.
- **Path traversal & webhook security (`BE-007`, `BE-035`, `BE-036`):** Strict `repoFullName`/`commitSha`/`ref`/`prNumber`/`runId`/`installationId`/`githubJobId` validation; HMAC-SHA256 verified over raw body; `CRON_SECRET`/`METRICS_TOKEN` verified via `timingSafeEqual`, failing closed (`503` when unset).

## 4. Secret Hygiene, Log Scrubbing & Prompt-Injection Defense
- **Zero committed secrets:** `python3 scripts/ci/verify-no-committed-secrets.py` clean; `git ls-files` confirms zero tracked `.env` files.
- **Comprehensive secret scrubbing (`BE-031`, `BE-035`, `BE-038`, `BE-040`, `BE-044`, `BE-045`, `BE-048`, `BE-058`):**
  - Covers GitHub, Slack, Google, Anthropic, OpenAI, Groq (`gsk_`), NVIDIA NIM (`nvapi-`), npm (`npm_`), AWS, DB URIs, HTTP embedded creds, JWT, Bearer, Cookie/Set-Cookie, env secrets, full PEM blocks, and **truncated PEM blocks** missing `END`.
  - Applied consistently across log ingestion, webhook/cron/sync/queue/coordination errors, Check Run/Rerun outputs, and `metrics-snapshot.ts`.
- **Prompt-injection containment (`BE-049`, `BE-056`):**
  - Both `prompt-builder.ts` and `tool-registry.ts` strip `</?untrusted_ci_log>` breakout tags and scrub secrets before wrapping untrusted CI logs.
  - All agent tools are strictly read-only (`get_*`), reject unregistered tools, enforce `10 KB` arg caps and `5s` timeouts.
  - `verifyDiagnosisGrounding()` rejects whitespace-only and `<6`-char punctuation reverse-substring matches.

## 5. Supply Chain & Container Security
- **Production dependency audit:** `npm audit --omit=dev --audit-level=high` → **`found 0 vulnerabilities`**.
- **Runtime credential guard (`SEC-003`):** `validateRuntimeConfig()` rejects the retired `0008` `hopper_app` baseline password in production. Operator out-of-band rotation remains a staging/prod gate.
- **Container note (Phase 13):** `backend/Dockerfile` uses multi-stage `node:20-alpine` with `npm ci --omit=dev`, but does not yet set `USER node` (runs as `root` inside the container). Tracked in `REMAINING_RISKS.md`.
