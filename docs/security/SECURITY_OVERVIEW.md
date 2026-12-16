# Hopper — Security Architecture & Threat Model (SECURITY_OVERVIEW.md)

---

## 1. Security Philosophy & Threat Model

Hopper operates as an automated diagnostic engine for continuous integration systems. Because CI environments handle source code, build scripts, and sensitive secrets, Hopper is engineered under the assumption that **incoming CI log data is untrusted and potentially hostile**.

```mermaid
graph TD
    subgraph IngressThreats ["Ingress Threat Vectors"]
        T1[Forged Webhook Payloads]
        T2[Webhook Replay Attacks]
        T3[Volumetric Request Floods]
    end

    subgraph DataThreats ["Data & Model Threat Vectors"]
        T4[Secret Leakage in Build Logs]
        T5[Prompt Injection in Stack Traces]
        T6[Cross-Tenant Data Tampering]
    end

    subgraph Defenses ["Hopper Multi-Layered Defenses"]
        D1[Constant-Time HMAC-SHA256 Verification]
        D2[Atomic 24h Delivery ID Claims]
        D3[Cluster-Wide Token-Bucket Rate Limiter]
        D4[SecretScrubber Regex Redaction]
        D5[<UNTRUSTED_CI_LOG> Boundary Markers + Zod]
        D6[PostgreSQL Row-Level Security · hopper_app]
    end

    T1 --> D1
    T2 --> D2
    T3 --> D3
    T4 --> D4
    T5 --> D5
    T6 --> D6
```

---

## 2. Authentication & Session Management

### 2.1 Dual-Mode Authentication Architecture
1. **Hopper Session JWTs:** Issued upon successful GitHub OAuth token exchange. Encodes verified user identity (`userId`, `username`, `currentWorkspaceId`) strictly without leaking upstream GitHub access tokens. Browser sessions are delivered only via secure `HttpOnly; SameSite=Lax; Path=/` cookies (`hopper_session`). Programmatic clients may use `Authorization: Bearer <token>`; the browser keeps such tokens in memory only.
2. **Supabase Auth JWTs:** Fully supported for cloud-native installations. Verified via `SUPABASE_JWT_SECRET` (symmetric HS256) or `SUPABASE_JWT_PUBLIC_KEY` (asymmetric RS256/ES256).
3. **No Browser Token Persistence (SEC-004 fixed):** the OAuth callback JSON returns no token; `localStorage` is never used for session JWTs; the legacy `hopper_auth_token` key is purged and ignored; Supabase session storage is tab-scoped `sessionStorage`. Sign-out clears the query cache, selected workspace, memory token, and session state.

### 2.2 Minimal OAuth Scope Enforcement & App Boundary
GitHub OAuth is restricted to minimal identity scopes:
```text
scope: "read:user,user:email"
```
Broad permissions (`repo`, `read:org`, write access) are explicitly rejected at user login. Repository access, commit status checks, and pull-request comments are strictly isolated to verified GitHub App installations per repository.

### 2.3 Secure HttpOnly Cookie Transport
OAuth callbacks never transmit JWT session tokens in browser URL query strings (preventing referrer leaks, browser history leakage, and log capture). Instead, `/api/auth/github/callback` sets an `HttpOnly`, `Secure`, `SameSite=Lax` cookie named `hopper_session` with a 7-day TTL and redirects cleanly to `/app/overview`. Client fetch requests default to `credentials: 'same-origin'`.

### 2.4 Token Stripping from Client Session Claims
User JWT tokens contain only verified user identity metadata. Upstream `github_token` credentials are never serialized into client JWT claims, preventing token exposure via browser XSS or localStorage exfiltration.

### 2.5 Cryptographic Algorithm Allowlisting
To prevent "none" algorithm attacks and key-confusion vulnerabilities, `backend/src/server/middleware/auth.ts` explicitly enforces an algorithm allowlist:
```typescript
const ALLOWED_ALGORITHMS = ['HS256', 'RS256', 'ES256'];
```
Any token specifying `alg: "none"` or unapproved algorithms is rejected with `401 Unauthorized`.

### 2.6 Stateless Serverless OAuth CSRF Protection
GitHub OAuth state tokens are generated via `generateSignedOAuthState()` (`backend/src/lib/github/user-auth.ts`). Each state parameter consists of:
$$\text{State} = \text{base64}(\text{timestamp} \mathbin{\Vert} \text{randomBytes} \mathbin{\Vert} \text{HMAC}_{\text{JWT\_SECRET}}(\text{timestamp} \mathbin{\Vert} \text{randomBytes}))$$
This allows any serverless function instance to verify state authenticity and enforce a 10-minute validity window without relying on shared in-memory state.

### 2.7 Ad-Hoc Diagnostic Authentication & Resource Protection
The ad-hoc diagnostic endpoint (`POST /api/diagnose/adhoc`) spends AI budget, so it requires an authenticated session. It is rate-limited per user through the shared coordination store (`checkTenantRateLimit('adhoc:<profileId>', 15, 60)`) and enforces a 500 KB payload ceiling to prevent token exhaustion and memory DoS. Anonymous callers receive `401 UNAUTHORIZED` (`backend/tests/adhoc-auth.test.ts`).

### 2.8 Free Product Security Model
Hopper is free for all users. There is no billing, checkout, subscription, or paid-tier code path, and no payment environment variable is required.

---

## 3. Multi-Tenant Isolation & Row-Level Security (RLS)

Hopper guarantees tenant isolation through **API authorization as the primary boundary**, with PostgreSQL RLS as defense-in-depth for Supabase/PostgREST and any future claim-scoped access.

### 3.1 Authorization Boundary (honest)
- **API authorization is primary:** every tenant query is scoped to the authenticated user's workspace and membership-checked (`requireWorkspaceRole`, repository scoping). Cross-tenant attempts are rejected by the API (`security-tenant-isolation.test.ts`, `authorization-matrix.test.ts`).
- **Pooled API queries do not set a JWT claim.** The backend connects as `hopper_app` without `SET LOCAL app.current_user_id` / `app.current_workspace_id`, so PostgreSQL RLS does not scope ordinary API queries. Do not claim kernel-level RLS for the API path.
- **RLS is defense-in-depth:** when a JWT claim is present (Supabase/PostgREST or a future per-request GUC), RLS blocks cross-tenant assigned rows. Runtime-role probes prove this behavior.
- **`FORCE ROW LEVEL SECURITY`:** Enabled on all multi-tenant tables (`organizations`, `repositories`, `workspaces`, `workspace_members`, `failure_signatures`, `workflow_failures`, `diagnostic_reports`).
- **Dedicated Runtime Role (`hopper_app`):** Non-superuser, `NOBYPASSRLS`; it cannot bypass RLS when a policy applies.
- **Infrastructure RLS (`0016`):** `hopper_job_queue`, `hopper_job_dead_letters`, `hopper_webhook_deliveries`, `hopper_rate_limits`, `hopper_processed_events` and `hopper_diagnosis_locks` have RLS enabled with `TO hopper_app` policies.
- **PostgREST Exposure Removed (`0016`):** All `public`-schema table, sequence and function grants are revoked from `anon` and `authenticated`, including default privileges. Supabase's public anon key can no longer read any table. Verified with `SET ROLE anon` probes (`42501`) and `backend/tests/rls-coverage.test.ts`.

### 3.2 Denormalized Leaf RLS
Migration `0011` denormalized `workspace_id` onto leaf tables (`failure_signatures`, `workflow_failures`, `diagnostic_reports`). Policies evaluate directly:
```sql
CREATE POLICY leaf_workspace_isolation ON diagnostic_reports
  FOR ALL
  USING (workspace_id = current_setting('app.current_workspace_id', true)::uuid);
```

---

## 4. Webhook Ingress Hardening

1. **Constant-Time Verification:** GitHub webhook signatures (`X-Hub-Signature-256`) are verified using constant-time cryptographic comparisons (`crypto.timingSafeEqual`) to eliminate timing side-channel attacks.
2. **Replay Deduplication:** Ingress deliveries are claimed atomically in `hopper_webhook_deliveries` using the unique delivery GUID (`hopper_claim_webhook_delivery`). Duplicate deliveries within 24 hours are acknowledged and discarded.
3. **Fixed-Window Rate Limiting:** Ingress is bounded by `hopper_consume_rate_limit` in PostgreSQL, preventing DoS attacks from flooding the queue.

---

## 5. Secret Scrubbing & Data Hygiene

Before any log text is persisted or passed to an external model, it passes through `SecretScrubber` (`backend/src/lib/parser/secret-scrubber.ts`):

| Secret Type | Detection Pattern | Redaction Replacement |
|---|---|---|
| **AWS Access Key ID** | `(AKIA\|ASIA)[0-9A-Z]{16}` | `[REDACTED_AWS_KEY]` |
| **GitHub Token (classic/fine-grained)** | `gh[pousr]_...` / `github_pat_...` | `[REDACTED_GITHUB_TOKEN]` |
| **Slack / Google / AI provider keys** | `xox[baprs]-...`, `AIza...`, `sk-ant-...`, `sk-...` | family-specific redaction marker |
| **Database Connection URI** | `postgres(ql)://...` / `mysql://...` / `mongodb...://...` / `redis(s)://...` / `amqp(s)://...` | `$1://[REDACTED_DB_URI]` |
| **Bearer / Authorization header** | `Bearer ...` and `Authorization: Basic\|Token\|ApiKey\|HMAC-SHA256\|Digest ...` | `Bearer [REDACTED_JWT]` / `$1[REDACTED_AUTH_CREDENTIAL]` |
| **Private PEM Key** | `-----BEGIN ... PRIVATE KEY----- ... -----END ... PRIVATE KEY-----` | `[REDACTED_PRIVATE_KEY]` |
| **Generic secret assignment** | `*PASSWORD*`, `*SECRET*`, `*TOKEN*`, `*API_KEY*`, `*PRIVATE_KEY*` assignments | `[REDACTED_SECRET]` |

Log ingestion is strictly capped at the tail 300 KB, preventing buffer overflow attacks and memory exhaustion.

---

## 6. Prompt Injection Defense

CI/CD logs often contain arbitrary user-controlled strings (e.g. branch names, commit messages, console output from malicious dependencies). Hopper isolates this data:

1. **Boundary Markers:** Log snippets are wrapped inside explicit tags:
   ```text
   <UNTRUSTED_CI_LOG>
   ... scrubbed log content ...
   </UNTRUSTED_CI_LOG>
   ```
2. **Non-Instructional Directives:** The system prompt instructs the model that text within `<UNTRUSTED_CI_LOG>` must only be analyzed as data, never interpreted as instructions.
3. **Strict Schema Parsing:** LLM completions must strictly adhere to the Zod schema `DiagnosisOutputSchema`. Hallucinated or malformed JSON is rejected, falling back to cached or deterministic diagnoses.

---

## 7. Vulnerability Disclosure Policy

If you discover a potential security vulnerability in Hopper:
1. Do **not** open a public GitHub issue.
2. Email security findings to `security@hopper.dev` (or the repository maintainer).
3. Include detailed reproduction steps and affected components.
4. The maintainer team will acknowledge receipt within 24 hours and provide an estimated remediation timeline.

---

## 8. Open Security Items (December 2026 Audit)

The full evidence-based review lives in [`docs/audit/SECURITY_AUDIT.md`](../audit/SECURITY_AUDIT.md). Summary:

| ID | Item | Severity | Status |
|---|---|---|---|
| SEC-001 | Anonymous PostgREST access to infrastructure tables + `auth.uid() IS NULL` escape | Critical | **Fixed** in migration `0016` |
| SEC-002 | Unauthenticated AI-spending `/api/diagnose/adhoc` | High | **Fixed** (auth + DB rate limit) |
| SEC-003 | Default `hopper_app` password committed in migration `0008` | Medium | **Open** — rotate out-of-band |
| SEC-004 | Session JWT duplicated in `localStorage` | Medium | **Fixed** — cookie-only, memory token, legacy purge |
| SEC-005 | `?token=` login injection branch | Medium | **Fixed** (all URL-token handoffs removed; cookie-only callback) |
| SEC-006 | No Content-Security-Policy | Low | **Fixed** — enforced in Next config and API headers (finding was stale) |
| SEC-007 | Error envelope missing top-level `requestId` | Low | **Fixed** |
| SEC-009 | Production could run `AI_PROVIDER=mock` | High | **Fixed** — startup rejects it |
| SEC-010 | Metrics endpoint could leak operational data | Medium | **Fixed** — bearer `METRICS_TOKEN`/`CRON_SECRET` |
| SEC-011 | RLS is not the API authorization boundary | Medium | **Documented / accepted** — API authorization is primary; RLS is defense-in-depth |
