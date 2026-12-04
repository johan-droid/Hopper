# Hopper — STRIDE Threat Model & Attack Surface Inventory (`THREAT_MODEL.md`)

> **Scope:** `johan-droid/Hopper` (Next.js frontend, Express API, PostgreSQL + pgvector, Background Workers, AI Gateway)  
> **Last Updated:** December 5, 2026

---

## 1. Trust Boundaries & Data Flows

1. **Browser ↔ Next.js / Express API**: Untrusted client input; authenticated via `Authorization: Bearer <jwt>` or `hopper_session` HttpOnly cookie.
2. **GitHub / Stripe ↔ `/api/webhooks/*`**: External signed webhooks; authenticated via constant-time HMAC-SHA256 (`X-Hub-Signature-256`) or Stripe signature (`Stripe-Signature`) over raw body buffer (`req.rawBody`).
3. **Express API / Worker ↔ PostgreSQL (`hopper_app`)**: Enforced by PostgreSQL Row-Level Security (`FORCE ROW LEVEL SECURITY`) and `app.current_user_id` / `app.current_workspace_id` session variables.
4. **AI Gateway ↔ External LLM Providers (Groq, NVIDIA NIM, Anthropic, OpenAI)**: Untrusted CI logs are scrubbed via `SecretScrubber` and wrapped in `<UNTRUSTED_CI_LOG>` delimiters before leaving Hopper.

---

## 2. STRIDE Threat Analysis

| Category | Threat | Affected Boundary | Existing Control | Gap / Remediation |
|---|---|---|---|---|
| **Spoofing** | Forged JWT or `alg: none` token | `auth.ts` (`verifyJwtToken`) | Strict `HS256`/`RS256`/`ES256` allowlist, timing-safe HMAC, fails closed in prod | Covered by `auth-verification.test.ts` & `phase14-adversarial.test.ts` |
| **Spoofing** | OAuth CSRF / open redirect | `routes/auth.ts` | HMAC-signed stateless `state`; `redirect_uri` query ignored | Covered by `github-auth-sync.test.ts` |
| **Tampering** | Cross-tenant IDOR / BOLA on repos, workspaces, onboarding | `routes/*`, PostgreSQL RLS | `requireWorkspaceRole`, `workspaceRepo` checks, `FORCE ROW LEVEL SECURITY` | Add `requireAuth` + org ownership check on `POST /api/billing/checkout`; enforce RLS on new `user_onboarding_states` table |
| **Tampering** | Prompt injection via CI logs / PR metadata | `diagnose.ts`, `ai/gateway/` | `<UNTRUSTED_CI_LOG>` delimiters, Zod output schema validation, no shell execution | Covered by `ai-gateway.test.ts`; document non-completeness of prompt-only defenses |
| **Repudiation** | Duplicate webhook replay / double diagnosis | `routes/webhooks.ts`, `coordination.ts` | `claimWebhookDelivery` durable dedup + `hopper_job_queue` idempotency key | Covered by `webhook.test.ts` & `queue.test.ts` |
| **Info Disclosure** | Secrets in CI logs sent to DB or LLM | `parser/secret-scrubber.ts` | Regex scrubbing of AWS keys, GitHub PATs, DB URIs, PEM blocks | Covered by `scrubber.test.ts`; onboarding state must never store tokens/secrets |
| **Info Disclosure** | Onboarding state leaking across users/workspaces | `/api/onboarding` | N/A (new) | Scope `user_onboarding_states` to authenticated `req.userProfileId` + RLS `FORCE ROW LEVEL SECURITY` |
| **DoS** | Oversized payloads or ad-hoc diagnosis flood | `app.ts`, `routes/diagnose.ts` | `1mb` JSON limit, `500KB` rawLog limit, 15/min IP limiter | Standardize error responses on `adhoc` |
| **Elevation** | Unauthenticated checkout or arbitrary redirect URLs | `routes/billing.ts` | None on `/checkout` at baseline | **Remediate**: Require `requireAuth`, validate `orgId` membership, validate `successUrl`/`cancelUrl` origin |
