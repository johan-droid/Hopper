# Hopper — STRIDE Threat Model & Attack Surface Inventory (`THREAT_MODEL.md`)

> **Scope:** `johan-droid/Hopper` (Next.js frontend, Express API, PostgreSQL 16 + pgvector, Durable Queue Workers, AI Gateway)  
> **Standard:** OWASP ASVS 5.0.0 Level 2  
> **Last Updated:** December 15, 2026

---

## 1. Threat Actors & Assets

- **Threat Actors:** Unauthenticated external attackers, authenticated malicious users in another workspace, low-privilege (`viewer`/`developer`) members attempting escalation, compromised OAuth/webhook inputs, malicious CI workflow log authors, and malicious outbound redirect servers.
- **High-Value Assets:** GitHub App private keys & webhooks secrets, Supabase/JWT signing keys, `hopper_encryption_key`, user session JWTs, cross-tenant CI terminal logs/diagnostics, Stripe customer/billing records, and `workspace_audit_logs`.

---

## 2. STRIDE Matrix & Mitigated Controls

| Category | Threat Vector | Boundary | Status | Mitigating Control |
|---|---|---|---|---|
| **Spoofing** | Forged JWT, `alg: none`, or reused JWT after logout | `middleware/auth.ts`, `session-revocation.ts` | **PASS** | Strict `HS256`/`RS256`/`ES256` allowlist + timing-safe HMAC + `hopper_revoked_tokens` server-side revocation (`0018`) |
| **Spoofing** | OAuth CSRF / replay of valid `state` parameter within 10m TTL | `routes/auth.ts`, `user-auth.ts` | **PASS** | Non-test `state` required + single-use claim (`oauth_state:<sha256>`) via `claimWebhookDelivery` |
| **Tampering** | Cross-tenant IDOR / BOLA across orgs, repos, failures, billing, telemetry | `tenant-access.ts`, `routes/*`, Postgres RLS | **PASS** | Fail-closed workspace/org/repo authorization helpers + `FORCE ROW LEVEL SECURITY` + `hopper_app` role |
| **Tampering** | Cross-site cookie mutation (CSRF) & prototype pollution (`__proto__`) | `request-hardening.ts`, `workspaces.ts` | **PASS** | `csrfOriginProtectionMiddleware` on cookie mutations + recursive `sanitizePrototypeMiddleware` + `.strict()` Zod schemas |
| **Repudiation** | Webhook replay, missing audit trail on admin actions | `webhooks.ts`, `event-recorder.ts`, `0017` | **PASS** | HMAC constant-time check + durable dedup + `workspace_audit_logs` on workspace/member/profile/billing mutations |
| **Info Disclosure** | Production SQL/stack trace leakage, secret leakage in telemetry/logs | `error-handler.ts`, `secret-scrubber.ts`, `event-recorder.ts` | **PASS** | Production `5xx` redaction, recursive credential key redaction, `scrubSecrets`, sanitized `/api/organizations` |
| **Info Disclosure** | Outbound redirect / webhook SSRF (`169.254.169.254`, RFC1918, IPv6 loopback) | `ssrf-guard.ts`, `api-client.ts`, `slack-alert.processor.ts` | **PASS** | `assertSafeOutboundUrl` IPv4/IPv6 CIDR & DNS rebinding check before redirect/webhook calls |
| **DoS** | Brute-force auth requests & oversized payloads | `routes/auth.ts`, `routes/diagnose.ts`, `app.ts` | **PASS** | Per-IP rate limits on auth routes (`429`), 15/min on `/diagnose/adhoc`, 1MB JSON / 500KB log ceiling |
| **Elevation** | Developer/viewer updating workspace settings, reading audit logs, or billing | `rbac.ts`, `telemetry.ts`, `billing.ts` | **PASS** | `owner`/`admin` role gate on billing checkout, audit logs, workspace updates, and member mutations |
