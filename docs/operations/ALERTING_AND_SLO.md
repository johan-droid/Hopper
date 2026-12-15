# Hopper — Alerting & SLO (`ALERTING_AND_SLO.md`)

> **Checkpoint:** M4-08 (OPS-001) · **Scope:** alert evaluation, delivery, dedupe/retry,
> escalation, thresholds, and SLO definitions.
> **External channel: NOT CONFIGURED locally** (`ALERT_WEBHOOK_URL`/`DISCORD_WEBHOOK_URL` empty) —
> delivery is verified against a mock receiver in tests; configuring the real channel is an
> operator step (§7).

## 1. Architecture

```
buildMetricsSnapshot()  (backend/src/lib/observability/metrics-snapshot.ts)
   │  single source of truth for BOTH endpoints — the alert an operator sees in
   │  /api/metrics is byte-for-byte the alert the dispatcher delivers
   ├──▶ GET /api/metrics            (METRICS_TOKEN or CRON_SECRET bearer; 503 fail-closed)
   └──▶ POST /api/cron/alert-dispatch  (CRON_SECRET bearer)
          └──▶ dispatchOperationalAlerts()
                 · upserts hopper_alert_state (migration 0023) — dedupe/cooldown/retry state
                 · SSRF-guarded POST (assertSafeOutboundUrl: https-only, no private/metadata IPs)
                 · ≤3 attempts with backoff; failures persisted sanitized (redacted tokens)
                 └──▶ ALERT_WEBHOOK_URL (falls back to DISCORD_WEBHOOK_URL)
```

`POST /api/cron/queue-drain` also runs a dispatch as a daily backstop (never fails the drain).

**No recursive loops:** delivery outcomes are persisted as *state* only; they are surfaced in
`alertDelivery` on `/api/metrics` but are **never** fed back into `buildMetricsSnapshot()` as
alert inputs.

## 2. Signals, thresholds, severity

| Code | Signal | Default threshold (env override) | Severity |
|---|---|---|---|
| `DATABASE_UNHEALTHY` / `DATABASE_UNREACHABLE` | `checkDatabaseHealth()` | unhealthy/unreachable | critical |
| `HTTP_5XX_RATE` | process HTTP telemetry | ≥ 5% of ≥ 20 samples (`ALERT_HTTP_5XX_RATE`, `ALERT_HTTP_MIN_SAMPLES`) | warning |
| `API_LATENCY_P95_HIGH` | latency reservoir p95 | > 2000 ms with ≥ 20 samples (`ALERT_API_P95_MS`) | warning |
| `QUEUE_DEPTH_HIGH` | pending jobs | > 1000 (`ALERT_QUEUE_DEPTH`) | warning |
| `QUEUE_OLDEST_JOB_AGE` | oldest pending `created_at` | > 300 s (`ALERT_QUEUE_AGE_SECONDS`) | warning |
| `QUEUE_FAILED_JOBS` / `QUEUE_DEAD_LETTERS` | job-store counters | > 0 | warning |
| `QUEUE_METRICS_UNAVAILABLE` | job-store errors | any | warning |
| `AI_GATEWAY_FAILURE_RATE` | `ai_gateway_requests` 24 h | ≥ 20% with ≥ 5 samples (`ALERT_AI_FAILURE_RATE`) | warning |
| `AI_CIRCUIT_OPEN` | gateway circuit-breaker snapshot | any provider `open` | warning |
| `AI_BUDGET_EXHAUSTED` | active `ai_budget_ledgers` at/over limit | > 0 orgs | warning |

Only signals Hopper actually collects are evaluated; HTTP telemetry is process-local
(single-instance scope, documented). No synthetic or fabricated measurements.

## 3. Delivery payload schema

```json
{
  "alertId": "HOP-<CODE>",
  "severity": "critical | warning",
  "environment": "production | preview | development",
  "subsystem": "observability",
  "timestamp": "ISO-8601",
  "correlationId": null,
  "description": "<alert message>",
  "metric": "<metric path>",
  "threshold": "<threshold description>",
  "recommendedAction": "<operator action>",
  "text": "<Slack-compatible full text>",
  "content": "<Discord-compatible full text>",
  "username": "Hopper Alerts"
}
```

Payloads contain **only** alert metadata — no secrets, tokens, raw logs, repository content,
or tenant data. Failure `last_error` text is sanitized (Bearer/sk_/gh*_ patterns redacted,
truncated to 200 chars) before persistence (verified by test).

## 4. Dedupe, cooldown, escalation, retry

| Mechanism | Behavior | Default |
|---|---|---|
| Dedupe | one row per `alert_code` in `hopper_alert_state`; a **delivered** alert inside cooldown → `suppressed` (no re-send) | — |
| Cooldown | per severity | critical 5 min (`ALERT_COOLDOWN_CRITICAL_MS`), warning 30 min (`ALERT_COOLDOWN_WARNING_MS`) |
| Escalation | warning → critical for the same code **bypasses** cooldown and sends immediately | — |
| Retry | ≤ 3 attempts per dispatch with backoff (250 ms, 1 s) | failed → `last_status='failed'`, `consecutive_failures++` |
| Failed-delivery recovery | failed rows are **not** in cooldown (only `delivered` suppresses) → retried on next cycle | — |
| No channel | `last_status='not_configured'`, counted in metrics — never silently pretends | — |

## 5. Reliability & delivery-health verification

| Property | Evidence |
|---|---|
| Same alerts in metrics and delivery | shared `buildMetricsSnapshot()` — test "evaluates the same snapshot the metrics endpoint reports" |
| Required payload schema | test asserts every schema field |
| Cooldown suppression | test: second dispatch → `suppressed`, no second webhook call |
| Escalation bypass | test: warning then critical → 2 webhook calls |
| Retry bound + failure state | test: receiver 500 → exactly 3 attempts, `last_failure` recorded, error sanitized |
| Fail-closed auth | 503 without `CRON_SECRET`/`METRICS_TOKEN`; 401 wrong bearer (tests) |
| SSRF guard | production path calls `assertSafeOutboundUrl` (https-only, blocks private/metadata targets); tests use injected receiver |
| No recursive alert loops | delivery outcomes read only by `getAlertDeliveryHealth()` (metrics display), never by the evaluator |
| Migration | `0023_operational_alert_state.sql`: RLS enabled+forced, `hopper_app`-only policy (repository rule) |

Test file: `backend/tests/alert-dispatch.test.ts` (7 tests, green).

## 6. SLO definitions (proposed — not measured)

Reported by `/api/metrics` under `slo.targets`, all `measured: false`:

| SLO | Target | Status |
|---|---|---|
| API availability | 99.5% over rolling 30 days | proposed; needs 30 d of production metrics |
| Webhook durable-accept latency | p95 < 500 ms (excluding external delivery) | proposed |
| Queue processing age | p95 < 5 min under defined normal workload | proposed |
| Silent job loss | 0 accepted webhooks silently dropped | proposed; durable outbox + dedupe designed to support it |
| Cross-tenant exposure | 0 cross-tenant records exposed | asserted by tenant-isolation tests; production verification needs pentest |

Measurement starts once production traffic flows; SLOs must not be marked "met" before then.

## 7. Operator setup (external channel)

```bash
# Slack: create an Incoming Webhook; Discord: Server Settings → Integrations → Webhooks
ALERT_WEBHOOK_URL=https://hooks.slack.com/services/...   # or Discord webhook URL
# Optional tuning
ALERT_COOLDOWN_CRITICAL_MS=300000
ALERT_QUEUE_DEPTH=1000
```

Then schedule delivery:
- `POST /api/cron/alert-dispatch` every 5 min (Vercel Schedules / cron), bearer `CRON_SECRET`; and/or
- the daily `POST /api/cron/queue-drain` backstop already dispatches.

**Verification once configured (BLOCKED locally — no channel URL):**
1. Temporarily set `ALERT_QUEUE_DEPTH=0` on staging → next dispatch must deliver `QUEUE_DEPTH_HIGH`.
2. Confirm the message renders in the channel with `alertId`, severity, metric, action.
3. Re-run within cooldown → no duplicate (check `hopper_alert_state.last_sent_at`).
4. Reset `ALERT_QUEUE_DEPTH` and confirm recovery on the next cycle.

**Local proof without a channel:** `alert-dispatch.test.ts` delivers to an injected receiver and
asserts schema, dedupe, escalation, retry, and sanitization (§5).
