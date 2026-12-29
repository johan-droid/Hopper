# Black Box 1.0 — Security Boundaries

Black Box 1.0 preserves every existing Hopper security boundary and closes one verified logging hygiene gap (`BB-BASE-05`).

## 1. Preserved Security Guarantees

| Boundary | Enforcement Point | Status in Black Box 1.0 |
|---|---|---|
| GitHub webhook HMAC-SHA256 | `server/routes/webhooks.ts` + `lib/github/app-auth.ts` (`timingSafeEqual` on raw body) | Untouched; executes before delivery lease and enqueue. |
| Webhook replay protection | `hopper_webhook_deliveries` state machine (`beginWebhookDelivery`) | Untouched; fails closed (`503`) if unavailable. |
| Queue message validation & idempotency | `QueueMessageSchema` + `hopper_processed_events` | Untouched. |
| User authentication & revocation | `server/middleware/auth.ts` (`requireAuth`, `hopper_revoked_tokens`) | Untouched; fails closed (`503`) on DB failure. |
| Tenant authorization | `server/middleware/tenant-access.ts` (`canAccess*`) | Untouched. |
| AI budget & prompt scrubbing | `AiGateway` (`scrubMessages`), `QuotaManager`, `AiBudgetController`, `ci-log-pipeline.ts` | Untouched; `organizationId` continues to propagate through Black Box ad-hoc and CI requests. |
| Secret redaction in logs/errors | `lib/parser/secret-scrubber.ts` (`scrubSecrets`) | **Extended** to `BlackBox` error/warning/detail fields and `ObservabilityEngine.sanitizeContext()` string values. |
| Input bounds | Zod schemas (`rawLog` max 1 MB for CI, 500 KB for ad-hoc; bounded array sizes) | Enforced at `BlackBoxRequestSchema`. |

## 2. Improvement Applied in Black Box 1.0

- **`ObservabilityEngine.sanitizeContext()` (`backend/src/engine/observability/observability.engine.ts`):** Previously masked only keys matching `secret|token|key|password|authorization|cookie`. It now recursively runs `scrubSecrets()` over string values (and redacts nested object keys matching the sensitive-key list, with depth bound to avoid stack overflow or cycles).

## 3. Existing Security Risks Not Modified by 1.0

These remain documented and are explicitly outside Black Box 1.0 scope:
- **`BE-018` / `LIMIT-006`:** Express does not set PostgreSQL `SET LOCAL` tenant context per request; tenant isolation relies on app-layer checks.
- **`SEC-003`:** Retired `0008` `hopper_app` password is rejected in production startup; rotate out-of-band on Supabase.
- **`BB-BASE-07`:** Non-production fallbacks in `upsertPrStickyComment` and `IntegrationEngine.fetchRawLog` simulate success/sample logs when credentials are absent (production throws / fails explicitly).
- **`webhooks.ts` vs `IngestionEngine`:** `webhooks.ts` remains authoritative; the legacy `IngestionEngine.ingestGitHubWebhook` must **not** be wired into production routes because it lacks lease-state dedup, active-installation checks, and strict identity rejection.
