/**
 * Operational alert delivery (M4-08 / OPS-001).
 *
 * Reliability contract:
 *  - Dedupe/cooldown: one row per alert code in `hopper_alert_state`; repeated
 *    occurrences inside the cooldown window are suppressed (no notification storms).
 *  - Escalation bypass: a warning→critical escalation sends immediately.
 *  - Retry: failed deliveries are retried up to 3 times in-call with backoff,
 *    and again on the next dispatch cycle (failed rows skip the cooldown).
 *  - Delivery health: outcomes are persisted and exposed via /api/metrics;
 *    a failed delivery is observable and recoverable.
 *  - No recursive loops: delivery outcomes are never evaluated as new alerts.
 *  - Payloads contain only alert metadata (code, severity, metric, threshold,
 *    action, environment, timestamp) — never secrets, tokens, raw logs, or
 *    repository content.
 *
 * Channel: `ALERT_WEBHOOK_URL` (falls back to the existing `DISCORD_WEBHOOK_URL`).
 * Slack- and Discord-compatible receivers both accept `{ text }` / `{ content }`.
 */

import { getDatabaseExecutor, DatabaseExecutor } from '../../db/client.js';
import { assertSafeOutboundUrl } from '../security/ssrf-guard.js';
import { scrubSecrets } from '../parser/secret-scrubber.js';
import { buildMetricsSnapshot, OperationalAlert, AlertSeverity } from './metrics-snapshot.js';

export interface DispatchOptions {
  /** Override the webhook (tests). Defaults to env ALERT_WEBHOOK_URL || DISCORD_WEBHOOK_URL. */
  webhookUrl?: string | null;
  /** Skip outbound URL validation — test only; production always validates. */
  skipUrlValidation?: boolean;
  /** Injected fetch (tests). */
  fetchImpl?: typeof fetch;
  executor?: DatabaseExecutor;
  /** Evaluate these alerts instead of the live snapshot (tests only). */
  alertsOverride?: OperationalAlert[];
}

export interface AlertDispatchResult {
  code: string;
  outcome: 'delivered' | 'suppressed' | 'failed' | 'not_configured';
}

export interface DispatchSummary {
  webhookConfigured: boolean;
  evaluated: number;
  delivered: number;
  suppressed: number;
  failed: number;
  notConfigured: number;
  results: AlertDispatchResult[];
}

function parseCooldownMs(raw: string | undefined, fallback: number): number {
  const n = Number(raw);
  return Number.isFinite(n) && n >= 0 ? n : fallback;
}

const COOLDOWN_MS: Record<AlertSeverity, number> = {
  critical: parseCooldownMs(process.env.ALERT_COOLDOWN_CRITICAL_MS, 5 * 60 * 1000),
  warning: parseCooldownMs(process.env.ALERT_COOLDOWN_WARNING_MS, 30 * 60 * 1000),
};

const MAX_ATTEMPTS = 3;
const RETRY_BACKOFF_MS = [250, 1000];

/** Strip anything token-shaped from error text before persisting. */
function sanitizeError(message: string): string {
  return scrubSecrets(
    message
      .replace(/Bearer\s+\S+/gi, 'Bearer <redacted>')
      .replace(/\bsk[-_][A-Za-z0-9_-]{8,}/g, '<redacted>')
      .replace(/\bgh[pousr]_[A-Za-z0-9]{8,}/g, '<redacted>')
  )
    .slice(0, 200);
}

function buildPayload(alert: OperationalAlert, environment: string): Record<string, unknown> {
  const alertId = `HOP-${alert.code}`;
  const lines = [
    `[Hopper ${alert.severity.toUpperCase()}] ${alertId}: ${alert.message}`,
    `Subsystem: observability | Environment: ${environment} | Time: ${new Date().toISOString()}`,
    `Metric: ${alert.metric} | Threshold: ${alert.threshold}`,
    `Action: ${alert.action}`,
  ];
  const text = lines.join('\n');
  return {
    // Slack-compatible
    text,
    // Discord-compatible
    content: text,
    username: 'Hopper Alerts',
    // Structured fields for capable receivers
    alertId,
    severity: alert.severity,
    environment,
    subsystem: 'observability',
    timestamp: new Date().toISOString(),
    correlationId: null,
    description: alert.message,
    metric: alert.metric,
    threshold: alert.threshold,
    recommendedAction: alert.action,
  };
}

async function sendWithRetry(
  url: string,
  payload: Record<string, unknown>,
  fetchImpl: typeof fetch,
  skipUrlValidation: boolean
): Promise<void> {
  let lastError = 'unknown error';
  for (let attempt = 0; attempt < MAX_ATTEMPTS; attempt++) {
    if (attempt > 0) {
      await new Promise((resolve) => setTimeout(resolve, RETRY_BACKOFF_MS[attempt - 1] ?? 1000));
    }
    try {
      if (!skipUrlValidation) {
        // Production path: SSRF-guarded (https-only, no private/metadata targets).
        await assertSafeOutboundUrl(url);
      }
      const res = await fetchImpl(url, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(payload),
        signal: AbortSignal.timeout(10_000),
        redirect: 'error',
      });
      if (res.ok) return;
      try {
        await res.body?.cancel();
      } catch {
        // best effort: release socket before retrying
      }
      lastError = `webhook responded ${res.status}`;
    } catch (error: any) {
      lastError = error instanceof Error ? error.message : String(error);
    }
  }
  throw new Error(sanitizeError(lastError));
}

export async function dispatchOperationalAlerts(options: DispatchOptions = {}): Promise<DispatchSummary> {
  const db = options.executor || getDatabaseExecutor();
  const fetchImpl = options.fetchImpl || fetch;
  const url =
    options.webhookUrl !== undefined
      ? options.webhookUrl
      : process.env.ALERT_WEBHOOK_URL || process.env.DISCORD_WEBHOOK_URL || '';
  const environment = process.env.VERCEL_ENV || process.env.NODE_ENV || 'development';
  const skipUrlValidation = options.skipUrlValidation ?? false;

  const alerts = options.alertsOverride ?? (await buildMetricsSnapshot()).alerts;
  const summary: DispatchSummary = {
    webhookConfigured: Boolean(url),
    evaluated: alerts.length,
    delivered: 0,
    suppressed: 0,
    failed: 0,
    notConfigured: 0,
    results: [],
  };

  const now = Date.now();

  for (const alert of alerts) {
    // Persist active-alert state (delivery bookkeeping only — no tenant data).
    // Capture the PRIOR severity in the same statement so a warning→critical
    // escalation can bypass the cooldown (upsert alone would overwrite it).
    const existing = await db.query<{
      prior_severity: AlertSeverity | null;
      last_sent_at: Date | null;
      last_status: string | null;
      consecutive_failures: number;
    }>(
      `WITH prior AS (
         SELECT severity, last_sent_at, last_status, consecutive_failures
         FROM hopper_alert_state WHERE alert_code = $1
       ),
       upsert AS (
         INSERT INTO hopper_alert_state (alert_code, severity)
         VALUES ($1, $2)
         ON CONFLICT (alert_code) DO UPDATE SET last_seen_at = NOW(), severity = EXCLUDED.severity
       )
       SELECT prior.severity AS prior_severity, prior.last_sent_at, prior.last_status,
              prior.consecutive_failures
       FROM prior`,
      [alert.code, alert.severity]
    );
    const prior = existing.rows[0];
    let stateRow: {
      prior_severity: AlertSeverity | null;
      last_sent_at: Date | null;
      last_status: string | null;
      consecutive_failures: number;
    };
    if (prior) {
      stateRow = prior;
    } else {
      // First sighting: the row was just created by the unreferenced upsert CTE.
      const created = await db.query<{ last_sent_at: Date | null; last_status: string | null; consecutive_failures: number }>(
        `SELECT last_sent_at, last_status, consecutive_failures FROM hopper_alert_state WHERE alert_code = $1`,
        [alert.code]
      );
      stateRow = { prior_severity: null, ...(created.rows[0] ?? {}) };
    }

    if (!url) {
      // Never silently pretend: record that no channel exists for this alert.
      await db.query(
        `UPDATE hopper_alert_state SET last_status = 'not_configured' WHERE alert_code = $1`,
        [alert.code]
      );
      summary.notConfigured += 1;
      summary.results.push({ code: alert.code, outcome: 'not_configured' });
      continue;
    }

    // Cooldown / dedupe: a delivered alert inside its window is suppressed,
    // unless it just escalated warning→critical (escalation always sends).
    const escalated = alert.severity === 'critical' && stateRow.prior_severity === 'warning';
    const inCooldown =
      stateRow.last_sent_at != null &&
      !escalated &&
      now - new Date(stateRow.last_sent_at).getTime() < COOLDOWN_MS[alert.severity];
    const previouslyDelivered = stateRow.last_status === 'delivered';
    if (inCooldown && previouslyDelivered) {
      summary.suppressed += 1;
      summary.results.push({ code: alert.code, outcome: 'suppressed' });
      continue;
    }

    try {
      await sendWithRetry(url, buildPayload(alert, environment), fetchImpl, skipUrlValidation);
      await db.query(
        `UPDATE hopper_alert_state
         SET last_sent_at = NOW(), last_status = 'delivered',
             send_count = send_count + 1, consecutive_failures = 0, last_error = NULL
         WHERE alert_code = $1`,
        [alert.code]
      );
      summary.delivered += 1;
      summary.results.push({ code: alert.code, outcome: 'delivered' });
    } catch (error: any) {
      const message = sanitizeError(error instanceof Error ? error.message : String(error));
      await db.query(
        `UPDATE hopper_alert_state
         SET last_status = 'failed', consecutive_failures = consecutive_failures + 1, last_error = $2
         WHERE alert_code = $1`,
        [alert.code, message]
      );
      summary.failed += 1;
      summary.results.push({ code: alert.code, outcome: 'failed' });
    }
  }

  return summary;
}

/** Delivery health for /api/metrics (never feeds back into alert evaluation). */
export async function getAlertDeliveryHealth(executor?: DatabaseExecutor): Promise<{
  webhookConfigured: boolean;
  tracked: number;
  failed: number;
  lastDeliveredAt: string | null;
  lastFailure: { code: string; error: string; at: string } | null;
}> {
  const db = executor || getDatabaseExecutor();
  const rows = await db.query<{
    tracked: string;
    failed: string;
    last_delivered_at: Date | null;
    last_failed_code: string | null;
    last_failed_error: string | null;
    last_failed_at: Date | null;
  }>(
    `SELECT
       COUNT(*)::text AS tracked,
       COUNT(*) FILTER (WHERE last_status = 'failed')::text AS failed,
       MAX(last_sent_at) AS last_delivered_at,
       (SELECT alert_code FROM hopper_alert_state WHERE last_status = 'failed'
        ORDER BY last_seen_at DESC LIMIT 1) AS last_failed_code,
       (SELECT last_error FROM hopper_alert_state WHERE last_status = 'failed'
        ORDER BY last_seen_at DESC LIMIT 1) AS last_failed_error,
       (SELECT last_seen_at FROM hopper_alert_state WHERE last_status = 'failed'
        ORDER BY last_seen_at DESC LIMIT 1) AS last_failed_at
     FROM hopper_alert_state`
  );
  const row = rows.rows[0];
  return {
    webhookConfigured: Boolean(process.env.ALERT_WEBHOOK_URL || process.env.DISCORD_WEBHOOK_URL),
    tracked: Number(row?.tracked || 0),
    failed: Number(row?.failed || 0),
    lastDeliveredAt: row?.last_delivered_at ? new Date(row.last_delivered_at).toISOString() : null,
    lastFailure:
      row?.last_failed_code != null
        ? { code: row.last_failed_code, error: row.last_failed_error || '', at: row.last_failed_at ? new Date(row.last_failed_at).toISOString() : '' }
        : null,
  };
}
