/**
 * Shared operational metrics + alert snapshot (M4-08).
 *
 * Single source of truth used by BOTH `GET /api/metrics` and the alert
 * dispatcher (`POST /api/cron/alert-dispatch`), so the alert that an operator
 * sees in metrics is byte-for-byte the alert that gets delivered.
 *
 * Signals are computed only from data Hopper already collects — nothing here
 * fabricates a measurement. Signals that are not yet collected are documented
 * as gaps in docs/operations/ALERTING_AND_SLO.md instead of being invented.
 */

import { checkDatabaseHealth, getDatabaseExecutor } from '../../db/client.js';
import { getJobStore } from '../../queue/job-store.js';
import { getHttpMetrics, HttpMetricsSnapshot } from './http-metrics.js';
import { getAiGateway } from '../ai/gateway/gateway.js';
import { scrubSecrets } from '../parser/secret-scrubber.js';

export type AlertSeverity = 'critical' | 'warning';

export interface OperationalAlert {
  severity: AlertSeverity;
  code: string;
  message: string;
  /** The metric that fired, for the delivery payload. */
  metric: string;
  /** Threshold that was crossed. */
  threshold: string;
  /** Recommended operational action (no secrets, no tenant content). */
  action: string;
}

export interface QueueSnapshot {
  pending: number;
  processing: number;
  completed: number;
  failed: number;
  dead: number;
  deadLetters: number;
  oldestPendingAgeSeconds: number | null;
}

export interface MetricsSnapshot {
  generatedAt: string;
  alerts: OperationalAlert[];
  http: HttpMetricsSnapshot;
  database: { healthy: boolean; latencyMs?: number | null; pgVersion?: string | null; hasPgvector?: boolean | null; error?: string };
  queue: QueueSnapshot | { unavailable: true; error: string };
  aiGateway24h: {
    windowHours: number;
    totalRequests: number;
    successCount: number;
    failedCount: number;
    avgLatencyMs: number | null;
    promptTokens: number;
    completionTokens: number;
  } | { unavailable: true; error: string };
  circuitBreakers: Array<{ providerId: string; state: string; consecutiveFailures: number }>;
  budget: { orgsOverLimit: number; checked: boolean };
}

/** Alert thresholds — one place, tunable by env where it matters. */
const THRESHOLDS = {
  queueDepth: Number(process.env.ALERT_QUEUE_DEPTH || 1000),
  queueOldestAgeSeconds: Number(process.env.ALERT_QUEUE_AGE_SECONDS || 300),
  http5xxRate: Number(process.env.ALERT_HTTP_5XX_RATE || 0.05),
  httpMinSamples: Number(process.env.ALERT_HTTP_MIN_SAMPLES || 20),
  apiP95Ms: Number(process.env.ALERT_API_P95_MS || 2000),
  aiFailureRate: Number(process.env.ALERT_AI_FAILURE_RATE || 0.2),
  aiMinSamples: 5,
};

export async function buildMetricsSnapshot(): Promise<MetricsSnapshot> {
  const alerts: OperationalAlert[] = [];

  // --- Database ---
  let database: MetricsSnapshot['database'];
  try {
    const health = await checkDatabaseHealth();
    database = health.isHealthy
      ? { healthy: true, latencyMs: health.latencyMs ?? null, pgVersion: health.pgVersion ?? null, hasPgvector: health.hasPgvector ?? null }
      : { healthy: false, error: 'Database health check reported unhealthy' };
    if (!health.isHealthy) {
      alerts.push({
        severity: 'critical',
        code: 'DATABASE_UNHEALTHY',
        message: 'Database health check reported unhealthy',
        metric: 'database.healthy',
        threshold: 'true',
        action: 'Check database connections and Supabase project status; inspect API logs for DB errors.',
      });
    }
  } catch (error: any) {
    database = {
      healthy: false,
      error: scrubSecrets(error instanceof Error ? error.message : 'Unknown database health error').slice(0, 200),
    };
    alerts.push({
      severity: 'critical',
      code: 'DATABASE_UNREACHABLE',
      message: 'Database health check failed',
      metric: 'database.reachable',
      threshold: 'true',
      action: 'Verify DATABASE_URL/DIRECT_URL and network connectivity; check connection pool exhaustion.',
    });
  }

  // --- Queue (depth, failures, dead letters, oldest pending age) ---
  let queue: MetricsSnapshot['queue'];
  try {
    const store = getJobStore();
    const [metrics, deadLetters, oldest] = await Promise.all([
      store.metrics(),
      store.deadLetterCount(),
      getDatabaseExecutor().query<{ age_seconds: string | null }>(
        `SELECT EXTRACT(EPOCH FROM (NOW() - MIN(created_at)))::text AS age_seconds
         FROM hopper_job_queue WHERE status = 'pending'`
      ),
    ]);
    const oldestPendingAgeSeconds =
      oldest.rows[0]?.age_seconds == null ? null : Math.round(Number(oldest.rows[0].age_seconds));
    queue = { ...metrics, deadLetters, oldestPendingAgeSeconds };

    if (metrics.failed > 0) {
      alerts.push({
        severity: 'warning',
        code: 'QUEUE_FAILED_JOBS',
        message: `${metrics.failed} queue job(s) in failed state`,
        metric: 'queue.failed',
        threshold: '0',
        action: 'Inspect job payloads and last_error; retry or dead-letter via the worker.',
      });
    }
    if (deadLetters > 0) {
      alerts.push({
        severity: 'warning',
        code: 'QUEUE_DEAD_LETTERS',
        message: `${deadLetters} dead-letter record(s) require triage`,
        metric: 'queue.deadLetters',
        threshold: '0',
        action: 'Triage hopper_job_dead_letters rows; fix root cause before re-driving.',
      });
    }
    if (metrics.pending > THRESHOLDS.queueDepth) {
      alerts.push({
        severity: 'warning',
        code: 'QUEUE_DEPTH_HIGH',
        message: `Queue depth ${metrics.pending} exceeds threshold ${THRESHOLDS.queueDepth}`,
        metric: 'queue.pending',
        threshold: String(THRESHOLDS.queueDepth),
        action: 'Check worker liveness and drain rate; scale WORKER_CONCURRENCY if sustained.',
      });
    }
    if (oldestPendingAgeSeconds !== null && oldestPendingAgeSeconds > THRESHOLDS.queueOldestAgeSeconds) {
      alerts.push({
        severity: 'warning',
        code: 'QUEUE_OLDEST_JOB_AGE',
        message: `Oldest queued job is ${oldestPendingAgeSeconds}s old (threshold ${THRESHOLDS.queueOldestAgeSeconds}s)`,
        metric: 'queue.oldestPendingAgeSeconds',
        threshold: String(THRESHOLDS.queueOldestAgeSeconds),
        action: 'Verify the worker/consumer is running and not stuck on a lock.',
      });
    }
  } catch (error: any) {
    queue = {
      unavailable: true,
      error: scrubSecrets(error instanceof Error ? error.message : 'Unknown queue metrics error').slice(0, 200),
    };
    alerts.push({
      severity: 'warning',
      code: 'QUEUE_METRICS_UNAVAILABLE',
      message: 'Queue metrics could not be loaded',
      metric: 'queue.available',
      threshold: 'true',
      action: 'Check database connectivity; queue state is unknown until this clears.',
    });
  }

  // --- AI gateway 24h (failure rate) + budget + circuit breakers ---
  let aiGateway24h: MetricsSnapshot['aiGateway24h'];
  try {
    const result = await getDatabaseExecutor().query<{
      total_requests: string;
      failed_count: string;
      avg_latency_ms: string | null;
      success_count: string;
      prompt_tokens: string;
      completion_tokens: string;
    }>(
      `SELECT
         COUNT(*)::text AS total_requests,
         COUNT(*) FILTER (WHERE status = 'success')::text AS success_count,
         COUNT(*) FILTER (WHERE status <> 'success')::text AS failed_count,
         ROUND(AVG(latency_ms))::text AS avg_latency_ms,
         COALESCE(SUM(prompt_tokens), 0)::text AS prompt_tokens,
         COALESCE(SUM(completion_tokens), 0)::text AS completion_tokens
       FROM ai_gateway_requests
       WHERE created_at >= NOW() - INTERVAL '24 hours'`
    );
    const row = result.rows[0];
    const totalRequests = Number(row?.total_requests || 0);
    const failedCount = Number(row?.failed_count || 0);
    aiGateway24h = {
      windowHours: 24,
      totalRequests,
      successCount: Number(row?.success_count || 0),
      failedCount,
      avgLatencyMs: row?.avg_latency_ms == null ? null : Number(row.avg_latency_ms),
      promptTokens: Number(row?.prompt_tokens || 0),
      completionTokens: Number(row?.completion_tokens || 0),
    };
    if (totalRequests >= THRESHOLDS.aiMinSamples && failedCount / totalRequests >= THRESHOLDS.aiFailureRate) {
      alerts.push({
        severity: 'warning',
        code: 'AI_GATEWAY_FAILURE_RATE',
        message: `AI gateway failure rate ${Math.round((failedCount / totalRequests) * 100)}% over the last 24h`,
        metric: 'aiGateway24h.failedRate',
        threshold: `${Math.round(THRESHOLDS.aiFailureRate * 100)}% (min ${THRESHOLDS.aiMinSamples} samples)`,
        action: 'Check provider status pages and API keys; the gateway should fail over automatically.',
      });
    }
  } catch (error: any) {
    aiGateway24h = {
      unavailable: true,
      error: scrubSecrets(error instanceof Error ? error.message : 'Unknown AI gateway metrics error').slice(0, 200),
    };
  }

  // Budget exhaustion (active ledgers at/over limit) + circuit breaker state.
  let budget: MetricsSnapshot['budget'] = { orgsOverLimit: 0, checked: false };
  try {
    const res = await getDatabaseExecutor().query<{ over_limit: string }>(
      `SELECT COUNT(*)::text AS over_limit
       FROM ai_budget_ledgers
       WHERE is_active = TRUE
         AND period_start <= NOW() AND period_end > NOW()
         AND (COALESCE(settled_spend_usd,0) + COALESCE(reserved_spend_usd,0) + COALESCE(uncertain_spend_usd,0))
             >= COALESCE(budget_limit_usd, 0)`
    );
    const orgsOverLimit = Number(res.rows[0]?.over_limit || 0);
    budget = { orgsOverLimit, checked: true };
    if (orgsOverLimit > 0) {
      alerts.push({
        severity: 'warning',
        code: 'AI_BUDGET_EXHAUSTED',
        message: `${orgsOverLimit} organization budget(s) at or over limit`,
        metric: 'budget.orgsOverLimit',
        threshold: '0',
        action: 'Review AI spend; raise limits intentionally or let budget gating block further spend.',
      });
    }
  } catch {
    budget = { orgsOverLimit: 0, checked: false };
  }

  let circuitBreakers: MetricsSnapshot['circuitBreakers'] = [];
  try {
    circuitBreakers = getAiGateway()
      .healthSnapshot()
      .map((h) => ({ providerId: h.providerId, state: h.circuit.state, consecutiveFailures: h.circuit.consecutiveFailures }));
    const open = circuitBreakers.filter((c) => c.state === 'open');
    if (open.length > 0) {
      alerts.push({
        severity: 'warning',
        code: 'AI_CIRCUIT_OPEN',
        message: `Circuit breaker open for: ${open.map((c) => c.providerId).join(', ')}`,
        metric: 'circuitBreakers.open',
        threshold: '0 open',
        action: 'Provider is failing; verify keys/quota. Breaker half-opens automatically after cooldown.',
      });
    }
  } catch {
    circuitBreakers = [];
  }

  // --- HTTP (process-local) ---
  const http = getHttpMetrics();
  const samples = http.byStatusClass['2xx'] + http.byStatusClass['3xx'] + http.byStatusClass['4xx'] + http.byStatusClass['5xx'] + http.byStatusClass['other'];
  if (samples >= THRESHOLDS.httpMinSamples && http.errorsTotal / samples >= THRESHOLDS.http5xxRate) {
    alerts.push({
      severity: 'warning',
      code: 'HTTP_5XX_RATE',
      message: `API 5xx rate ${Math.round((http.errorsTotal / samples) * 100)}% over ${samples} requests`,
      metric: 'http.5xxRate',
      threshold: `${Math.round(THRESHOLDS.http5xxRate * 100)}% (min ${THRESHOLDS.httpMinSamples} samples)`,
      action: 'Inspect structured request logs by requestId; check DB and provider dependencies.',
    });
  }
  if (http.latencyMs.sampleCount >= THRESHOLDS.httpMinSamples && (http.latencyMs.p95 ?? 0) > THRESHOLDS.apiP95Ms) {
    alerts.push({
      severity: 'warning',
      code: 'API_LATENCY_P95_HIGH',
      message: `API p95 latency ${http.latencyMs.p95}ms exceeds ${THRESHOLDS.apiP95Ms}ms`,
      metric: 'http.latencyMs.p95',
      threshold: `${THRESHOLDS.apiP95Ms}ms`,
      action: 'Identify slow endpoints from logs; check DB query plans and connection pool.',
    });
  }

  return {
    generatedAt: new Date().toISOString(),
    alerts,
    http,
    database,
    queue,
    aiGateway24h,
    circuitBreakers,
    budget,
  };
}
