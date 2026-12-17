import { getDatabaseExecutor } from '../../../db/index.js';
import type { CircuitSnapshot } from './resilience/circuit-breaker.js';
import type { GatewayAttemptTrace, GatewayResult, ProviderErrorClass } from './contracts.js';

/**
 * AI telemetry — persists one row per gateway request.
 *
 * Design: telemetry is best-effort and must never fail a request. Writes are
 * fire-and-forget (swallow-on-error); the in-memory ring buffer always holds
 * the record even when PostgreSQL is unavailable.
 */

export type TelemetryStatus = 'success' | 'failed' | 'exhausted' | 'budget_rejected';

export interface TelemetryRecord {
  readonly requestId: string;
  readonly taskId: string;
  readonly taskType: string;
  readonly providerId: string;
  readonly model: string;
  readonly status: TelemetryStatus;
  readonly errorClass?: ProviderErrorClass;
  readonly errorKind?: string;
  readonly latencyMs: number;
  readonly promptTokens: number | null;
  readonly completionTokens: number | null;
  readonly estimatedUsage: boolean;
  readonly attempts: number;
  readonly failoverPath: string[];
  readonly fallbackReason?: string;
  readonly attemptedProviders?: string[];
  readonly failureCodes?: string[];
  readonly attemptTraces?: GatewayAttemptTrace[];
  readonly organizationId?: string;
  readonly createdAt: number;
}

export interface TelemetrySink {
  record(entry: TelemetryRecord): void;
  recent(limit?: number): TelemetryRecord[];
  /** Optional best-effort circuit-breaker snapshot persistence (0014 table). */
  recordCircuit?(snapshot: CircuitSnapshot, detail?: { lastError?: string | null }): void;
}

const RING_SIZE = 500;

export class InMemoryTelemetrySink implements TelemetrySink {
  private readonly ring: TelemetryRecord[] = [];

  record(entry: TelemetryRecord): void {
    this.ring.push(entry);
    if (this.ring.length > RING_SIZE) this.ring.shift();
  }

  recent(limit = 50): TelemetryRecord[] {
    return this.ring.slice(-limit);
  }
}

/**
 * PostgreSQL sink — INSERTs into ai_gateway_requests and mirrors circuit state
 * into ai_circuit_breakers (migration 0014). Falls back silently to memory-only
 * when the table/DB is unavailable.
 */
export class PostgresTelemetrySink implements TelemetrySink {
  private readonly memory = new InMemoryTelemetrySink();

  constructor(private readonly executor = getDatabaseExecutor()) {}

  record(entry: TelemetryRecord): void {
    this.memory.record(entry);
    void this.persist(entry).catch(() => {
      // Best-effort only — telemetry never breaks a request.
    });
  }

  recordCircuit(snapshot: CircuitSnapshot, detail?: { lastError?: string | null }): void {
    void this.persistCircuit(snapshot, detail).catch(() => {
      // Best-effort only — in-memory breaker remains authoritative.
    });
  }

  recent(limit = 50): TelemetryRecord[] {
    return this.memory.recent(limit);
  }

  private async persist(entry: TelemetryRecord): Promise<void> {
    const orgId =
      entry.organizationId &&
      /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(entry.organizationId)
        ? entry.organizationId
        : null;
    await this.executor.query(
      `INSERT INTO ai_gateway_requests (
         request_id, task_id, task_type, provider_id, model, status,
         error_class, error_kind, latency_ms, prompt_tokens, completion_tokens,
         estimated_usage, attempts, failover_path, created_at, organization_id
       ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,to_timestamp($15/1000.0),$16)
       ON CONFLICT (request_id) DO NOTHING`,
      [
        entry.requestId,
        entry.taskId,
        entry.taskType,
        entry.providerId,
        entry.model,
        entry.status,
        entry.errorClass ?? null,
        entry.errorKind ??
          ([
            entry.fallbackReason ? `fallback_reason=${entry.fallbackReason}` : null,
            entry.attemptedProviders?.length
              ? `attempted_providers=${entry.attemptedProviders.join(',')}`
              : null,
            entry.failureCodes?.length ? `failure_codes=${entry.failureCodes.join(',')}` : null,
          ]
            .filter(Boolean)
            .join(' | ')
            .slice(0, 500) || null),
        Math.round(entry.latencyMs),
        entry.promptTokens,
        entry.completionTokens,
        entry.estimatedUsage,
        entry.attempts,
        JSON.stringify(entry.failoverPath),
        entry.createdAt,
        orgId,
      ],
    );
  }

  private async persistCircuit(
    snapshot: CircuitSnapshot,
    detail?: { lastError?: string | null },
  ): Promise<void> {
    const isSuccess = snapshot.state === 'closed';
    await this.executor.query(
      `INSERT INTO ai_circuit_breakers (
         provider_id, state, consecutive_failures, opened_at,
         last_success_at, last_failure_at, last_error, updated_at
       ) VALUES (
         $1, $2, $3,
         CASE WHEN $4::bigint IS NULL THEN NULL ELSE to_timestamp($4 / 1000.0) END,
         CASE WHEN $5::boolean THEN NOW() ELSE NULL END,
         CASE WHEN $5::boolean THEN NULL ELSE NOW() END,
         $6, NOW()
       )
       ON CONFLICT (provider_id) DO UPDATE SET
         state = EXCLUDED.state,
         consecutive_failures = EXCLUDED.consecutive_failures,
         opened_at = EXCLUDED.opened_at,
         last_success_at = COALESCE(EXCLUDED.last_success_at, ai_circuit_breakers.last_success_at),
         last_failure_at = COALESCE(EXCLUDED.last_failure_at, ai_circuit_breakers.last_failure_at),
         last_error = COALESCE(EXCLUDED.last_error, ai_circuit_breakers.last_error),
         updated_at = NOW()`,
      [
        snapshot.providerId,
        snapshot.state,
        snapshot.consecutiveFailures,
        snapshot.openedAt,
        isSuccess,
        detail?.lastError ?? null,
      ],
    );
  }
}

/** Build the telemetry record from a gateway result (or failure summary). */
export function toTelemetryRecord(
  params: {
    requestId: string;
    taskId: string;
    taskType: string;
    status: TelemetryStatus;
    providerId: string;
    model: string;
    latencyMs: number;
    attempts: number;
    failoverPath: string[];
    createdAt: number;
    errorClass?: ProviderErrorClass;
    errorKind?: string;
    fallbackReason?: string;
    attemptedProviders?: string[];
    failureCodes?: string[];
    attemptTraces?: GatewayAttemptTrace[];
    organizationId?: string;
    usage?: { promptTokens: number | null; completionTokens: number | null; estimated: boolean };
  },
): TelemetryRecord {
  return {
    requestId: params.requestId,
    taskId: params.taskId,
    taskType: params.taskType,
    providerId: params.providerId,
    model: params.model,
    status: params.status,
    errorClass: params.errorClass,
    errorKind: params.errorKind,
    latencyMs: params.latencyMs,
    promptTokens: params.usage?.promptTokens ?? null,
    completionTokens: params.usage?.completionTokens ?? null,
    estimatedUsage: params.usage?.estimated ?? true,
    attempts: params.attempts,
    failoverPath: params.failoverPath,
    fallbackReason: params.fallbackReason,
    attemptedProviders: params.attemptedProviders,
    failureCodes: params.failureCodes,
    attemptTraces: params.attemptTraces,
    organizationId: params.organizationId,
    createdAt: params.createdAt,
  };
}

/** Convenience overload for a successful GatewayResult. */
export function recordFromResult(
  sink: TelemetrySink,
  result: GatewayResult<unknown>,
  meta: { requestId: string; taskId: string; taskType: string; createdAt: number },
): void {
  sink.record(
    toTelemetryRecord({
      ...meta,
      status: 'success',
      providerId: result.provider,
      model: result.model,
      latencyMs: result.latencyMs,
      attempts: result.attempts,
      failoverPath: result.failoverPath,
      fallbackReason: result.fallbackReason,
      attemptedProviders: result.attemptedProviders,
      failureCodes: result.failureCodes,
      attemptTraces: result.attemptTraces,
      usage: result.usage,
    }),
  );
}
