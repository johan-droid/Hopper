/**
 * Coordination primitives (replaces Redis).
 *
 * Redis previously provided rate limiting, GitHub delivery deduplication and
 * diagnosis locks. All three are now atomic PostgreSQL operations so the
 * production architecture needs no Redis-compatible service:
 *
 *   rate limit      -> hopper_consume_rate_limit()      (fixed window, atomic)
 *   delivery claim  -> hopper_claim_webhook_delivery()  (INSERT ... ON CONFLICT)
 *   diagnosis lock  -> hopper_acquire_diagnosis_lock()  (time-bounded upsert)
 *   event idempotency -> hopper_claim_processed_event()
 *
 * An in-memory backend is available for local development and tests, and is
 * never used in production.
 */

import crypto from 'node:crypto';
import { DatabaseExecutor, getDatabaseExecutor } from '../db/client.js';
import { scrubSecrets } from '../lib/parser/secret-scrubber.js';

export interface DiagnosisLock {
  acquired: boolean;
  key: string;
  token: string;
  error?: string;
}

export interface CoordinationHealth {
  isHealthy: boolean;
  latencyMs: number;
  backend: 'postgres' | 'memory';
  error?: string;
}

export type WebhookDeliveryState =
  | 'received'
  | 'processing'
  | 'completed'
  | 'retryable_failed'
  | 'dead_lettered';

export interface WebhookDeliveryClaim {
  accepted: boolean;
  state: WebhookDeliveryState;
  leaseToken: string | null;
  attempts: number;
  reason: string;
}

export interface BeginWebhookDeliveryOptions {
  source?: string;
  leaseSeconds?: number;
  maxAttempts?: number;
}

export interface FailWebhookDeliveryOptions {
  maxAttempts?: number;
  /** FALSE refunds the attempt (transient backpressure must not burn budget). */
  consumeAttempt?: boolean;
}

export const WEBHOOK_DELIVERY_MAX_ATTEMPTS = 5;
export const WEBHOOK_DELIVERY_LEASE_SECONDS = 60;

export interface CoordinationBackend {
  readonly kind: 'postgres' | 'memory';
  checkTenantRateLimit(
    tenantKey: string,
    maxRequests?: number,
    windowSeconds?: number
  ): Promise<{ allowed: boolean; remaining: number }>;
  claimWebhookDelivery(deliveryId: string, ttlSeconds?: number): Promise<boolean>;
  beginWebhookDelivery(
    deliveryId: string,
    options?: BeginWebhookDeliveryOptions
  ): Promise<WebhookDeliveryClaim>;
  completeWebhookDelivery(deliveryId: string, leaseToken: string): Promise<boolean>;
  failWebhookDelivery(
    deliveryId: string,
    leaseToken: string,
    error: string,
    options?: FailWebhookDeliveryOptions
  ): Promise<WebhookDeliveryState | 'lease_lost'>;
  acquireDiagnosisLock(
    repoId: string,
    fingerprintHash: string,
    ttlSeconds?: number
  ): Promise<DiagnosisLock>;
  completeDiagnosisLock(key: string, token: string, reportId: string): Promise<boolean>;
  getCoalescedDiagnosis(key: string): Promise<string | null>;
  releaseDiagnosisLock(key: string, token: string): Promise<void>;
  claimProcessedEvent(eventKey: string): Promise<boolean>;
  completeProcessedEvent?(eventKey: string): Promise<void>;
  releaseProcessedEvent(eventKey: string): Promise<void>;
  checkHealth(): Promise<CoordinationHealth>;
  prune(retentionHours?: number): Promise<number>;
}

const DEFAULT_RATE_LIMIT = 120;
const DEFAULT_RATE_WINDOW_SECONDS = 60;
const DEFAULT_LOCK_TTL_SECONDS = 45;

function buildLockKey(repoId: string, fingerprintHash: string): string {
  return `diagnose:${repoId}:${fingerprintHash}`;
}

function buildToken(): string {
  return `${Date.now()}-${crypto.randomBytes(8).toString('hex')}`;
}

export class PostgresCoordination implements CoordinationBackend {
  readonly kind = 'postgres' as const;

  constructor(private readonly executor?: DatabaseExecutor) {}

  private get db(): DatabaseExecutor {
    return this.executor || getDatabaseExecutor();
  }

  async checkTenantRateLimit(
    tenantKey: string,
    maxRequests = DEFAULT_RATE_LIMIT,
    windowSeconds = DEFAULT_RATE_WINDOW_SECONDS
  ): Promise<{ allowed: boolean; remaining: number }> {
    try {
      const res = await this.db.query<{ allowed: boolean; remaining: number }>(
        `SELECT allowed, remaining FROM hopper_consume_rate_limit($1, $2, $3)`,
        [tenantKey, maxRequests, windowSeconds]
      );
      const row = res.rows[0];
      return {
        allowed: row ? Boolean(row.allowed) : true,
        remaining: row ? Number(row.remaining) : maxRequests,
      };
    } catch (err) {
      // Rate limiting is a security boundary for auth and mutation endpoints.
      // Callers must return a retryable service error when the durable limiter is unavailable.
      console.error('[Coordination] rate limit unavailable');
      throw err;
    }
  }

  async claimWebhookDelivery(deliveryId: string): Promise<boolean> {
    // Fail closed: if we cannot prove a delivery is new, the caller returns 5xx
    // so GitHub retries instead of us double-processing the event.
    // Legacy single-shot claim; ingress uses the state machine below.
    const res = await this.db.query<{ claimed: boolean }>(
      `SELECT hopper_claim_webhook_delivery($1, 'github') AS claimed`,
      [deliveryId]
    );
    return Boolean(res.rows[0]?.claimed);
  }

  async beginWebhookDelivery(
    deliveryId: string,
    options: BeginWebhookDeliveryOptions = {}
  ): Promise<WebhookDeliveryClaim> {
    const leaseToken = `lease-${crypto.randomUUID()}`;
    const res = await this.db.query<{
      accepted: boolean;
      state: WebhookDeliveryState;
      lease_token: string | null;
      attempts: number;
      reason: string;
    }>(
      `SELECT out_accepted AS accepted,
              out_state AS state,
              out_lease_token AS lease_token,
              out_attempts AS attempts,
              out_reason AS reason
         FROM hopper_begin_webhook_delivery($1, $2, $3, $4, $5)`,
      [
        deliveryId,
        options.source || 'github',
        leaseToken,
        options.leaseSeconds ?? WEBHOOK_DELIVERY_LEASE_SECONDS,
        options.maxAttempts ?? WEBHOOK_DELIVERY_MAX_ATTEMPTS,
      ]
    );
    const row = res.rows[0];
    if (!row) {
      return {
        accepted: false,
        state: 'received',
        leaseToken: null,
        attempts: 0,
        reason: 'no_result',
      };
    }
    return {
      accepted: Boolean(row.accepted),
      state: row.state,
      leaseToken: row.accepted ? row.lease_token || leaseToken : null,
      attempts: Number(row.attempts ?? 0),
      reason: row.reason,
    };
  }

  async completeWebhookDelivery(deliveryId: string, leaseToken: string): Promise<boolean> {
    const res = await this.db.query<{ completed: boolean }>(
      `SELECT hopper_complete_webhook_delivery($1, $2) AS completed`,
      [deliveryId, leaseToken]
    );
    return Boolean(res.rows[0]?.completed);
  }

  async failWebhookDelivery(
    deliveryId: string,
    leaseToken: string,
    error: string,
    options: FailWebhookDeliveryOptions = {}
  ): Promise<WebhookDeliveryState | 'lease_lost'> {
    const res = await this.db.query<{ state: WebhookDeliveryState | 'lease_lost' }>(
      `SELECT hopper_fail_webhook_delivery($1, $2, $3, $4, $5) AS state`,
      [
        deliveryId,
        leaseToken,
        error,
        options.maxAttempts ?? WEBHOOK_DELIVERY_MAX_ATTEMPTS,
        options.consumeAttempt !== false,
      ]
    );
    return res.rows[0]?.state || 'lease_lost';
  }

  async acquireDiagnosisLock(
    repoId: string,
    fingerprintHash: string,
    ttlSeconds = DEFAULT_LOCK_TTL_SECONDS
  ): Promise<DiagnosisLock> {
    const key = buildLockKey(repoId, fingerprintHash);
    const token = buildToken();

    try {
      const res = await this.db.query<{ acquired: boolean }>(
        `SELECT hopper_acquire_diagnosis_lock($1, $2, $3) AS acquired`,
        [key, token, ttlSeconds]
      );
      return { acquired: Boolean(res.rows[0]?.acquired), key, token };
    } catch (err: any) {
      // Fail closed: expensive AI diagnosis coordination must never assume lock ownership during outages.
      const scrubbed = scrubSecrets(String(err?.message || 'unknown'));
      console.error(`[Coordination] diagnosis lock unavailable: ${scrubbed}`);
      return { acquired: false, key, token, error: scrubbed };
    }
  }

  async completeDiagnosisLock(key: string, token: string, reportId: string): Promise<boolean> {
    const isUuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(reportId);
    if (!isUuid) return false;
    try {
      const res = await this.db.query<{ completed: boolean }>(
        `SELECT hopper_complete_diagnosis_lock($1, $2, $3::uuid) AS completed`,
        [key, token, reportId]
      );
      return Boolean(res.rows[0]?.completed);
    } catch (err: any) {
      console.warn(`[Coordination] failed to complete diagnosis lock: ${scrubSecrets(String(err?.message || 'unknown'))}`);
      return false;
    }
  }

  async getCoalescedDiagnosis(key: string): Promise<string | null> {
    try {
      const res = await this.db.query<{ report_id: string }>(
        `SELECT hopper_get_coalesced_diagnosis($1) AS report_id`,
        [key]
      );
      return res.rows[0]?.report_id || null;
    } catch (err: any) {
      console.warn(`[Coordination] failed to get coalesced diagnosis: ${scrubSecrets(String(err?.message || 'unknown'))}`);
      return null;
    }
  }

  async releaseDiagnosisLock(key: string, token: string): Promise<void> {
    try {
      await this.db.query(`SELECT hopper_release_diagnosis_lock($1, $2)`, [key, token]);
    } catch (err: any) {
      // Locks self-expire; a failed release must not fail the diagnosis.
      console.warn(`[Coordination] lock release failed: ${scrubSecrets(String(err?.message || 'unknown'))}`);
    }
  }

  async claimProcessedEvent(eventKey: string): Promise<boolean> {
    const res = await this.db.query<{ claimed: boolean }>(
      `SELECT hopper_claim_processed_event($1) AS claimed`,
      [eventKey]
    );
    return Boolean(res.rows[0]?.claimed);
  }

  async completeProcessedEvent(eventKey: string): Promise<void> {
    await this.db.query(`SELECT hopper_complete_processed_event($1)`, [eventKey]);
  }

  async releaseProcessedEvent(eventKey: string): Promise<void> {
    await this.db.query(`SELECT hopper_release_processed_event($1)`, [eventKey]);
  }

  async checkHealth(): Promise<CoordinationHealth> {
    const start = Date.now();
    try {
      await this.db.query('SELECT 1');
      return { isHealthy: true, latencyMs: Date.now() - start, backend: 'postgres' };
    } catch (err: any) {
      return {
        isHealthy: false,
        latencyMs: Date.now() - start,
        backend: 'postgres',
        error: 'PostgreSQL coordination check failed',
      };
    }
  }

  async prune(retentionHours = 24): Promise<number> {
    const res = await this.db.query<{ pruned: number }>(
      `SELECT hopper_prune_queue_coordination($1) AS pruned`,
      [retentionHours]
    );
    return Number(res.rows[0]?.pruned ?? 0);
  }
}

/**
 * Volatile backend for unit tests and local development only.
 */
export class InMemoryCoordination implements CoordinationBackend {
  readonly kind = 'memory' as const;

  private deliveries = new Map<
    string,
    {
      state: WebhookDeliveryState;
      attempts: number;
      leaseToken: string | null;
      leaseExpiresAt: number | null;
      lastError?: string;
      updatedAt: number;
    }
  >();
  private rateWindows = new Map<string, { windowStart: number; count: number }>();
  private locks = new Map<string, { token: string; expiresAt: number; reportId?: string }>();
  private processed = new Set<string>();

  async checkTenantRateLimit(
    tenantKey: string,
    maxRequests = DEFAULT_RATE_LIMIT,
    windowSeconds = DEFAULT_RATE_WINDOW_SECONDS
  ): Promise<{ allowed: boolean; remaining: number }> {
    const windowMs = Math.max(1, windowSeconds) * 1000;
    const windowStart = Math.floor(Date.now() / windowMs) * windowMs;
    const current = this.rateWindows.get(tenantKey);

    const entry =
      current && current.windowStart === windowStart
        ? current
        : { windowStart, count: 0 };
    entry.count += 1;
    this.rateWindows.set(tenantKey, entry);

    return {
      allowed: entry.count <= maxRequests,
      remaining: Math.max(0, maxRequests - entry.count),
    };
  }

  async claimWebhookDelivery(deliveryId: string, ttlSeconds = 86400): Promise<boolean> {
    const now = Date.now();
    const existing = this.deliveries.get(deliveryId);
    if (existing) {
      if (existing.state === 'completed' || existing.state === 'dead_lettered') {
        return false;
      }
      if (existing.state === 'processing' && existing.leaseExpiresAt && existing.leaseExpiresAt > now) {
        return false;
      }
    }
    this.deliveries.set(deliveryId, {
      state: 'processing',
      attempts: 1,
      leaseToken: buildToken(),
      leaseExpiresAt: now + ttlSeconds * 1000,
      updatedAt: now,
    });
    return true;
  }

  async beginWebhookDelivery(
    deliveryId: string,
    options: BeginWebhookDeliveryOptions = {}
  ): Promise<WebhookDeliveryClaim> {
    const now = Date.now();
    const leaseMs = Math.max(1, options.leaseSeconds ?? WEBHOOK_DELIVERY_LEASE_SECONDS) * 1000;
    const maxAttempts = Math.max(1, options.maxAttempts ?? WEBHOOK_DELIVERY_MAX_ATTEMPTS);
    const existing = this.deliveries.get(deliveryId);

    if (!existing) {
      const leaseToken = buildToken();
      this.deliveries.set(deliveryId, {
        state: 'processing',
        attempts: 1,
        leaseToken,
        leaseExpiresAt: now + leaseMs,
        updatedAt: now,
      });
      return {
        accepted: true,
        state: 'processing',
        leaseToken,
        attempts: 1,
        reason: 'claimed',
      };
    }

    const leaseExpired =
      existing.state === 'processing' &&
      existing.leaseExpiresAt !== null &&
      existing.leaseExpiresAt <= now;

    if (existing.state === 'received' || existing.state === 'retryable_failed' || leaseExpired) {
      if (existing.attempts >= maxAttempts) {
        existing.state = 'dead_lettered';
        existing.leaseToken = null;
        existing.leaseExpiresAt = null;
        existing.updatedAt = now;
        return {
          accepted: false,
          state: 'dead_lettered',
          leaseToken: null,
          attempts: existing.attempts,
          reason: 'dead_lettered',
        };
      }
      const leaseToken = buildToken();
      existing.state = 'processing';
      existing.attempts += 1;
      existing.leaseToken = leaseToken;
      existing.leaseExpiresAt = now + leaseMs;
      existing.lastError = undefined;
      existing.updatedAt = now;
      return {
        accepted: true,
        state: 'processing',
        leaseToken,
        attempts: existing.attempts,
        reason: 'claimed',
      };
    }

    if (existing.state === 'processing') {
      return {
        accepted: false,
        state: 'processing',
        leaseToken: null,
        attempts: existing.attempts,
        reason: 'in_flight',
      };
    }

    return {
      accepted: false,
      state: existing.state,
      leaseToken: null,
      attempts: existing.attempts,
      reason: existing.state,
    };
  }

  async completeWebhookDelivery(deliveryId: string, leaseToken: string): Promise<boolean> {
    const existing = this.deliveries.get(deliveryId);
    if (!existing || existing.state !== 'processing' || existing.leaseToken !== leaseToken) {
      return false;
    }
    existing.state = 'completed';
    existing.leaseToken = null;
    existing.leaseExpiresAt = null;
    existing.lastError = undefined;
    existing.updatedAt = Date.now();
    return true;
  }

  async failWebhookDelivery(
    deliveryId: string,
    leaseToken: string,
    error: string,
    options: FailWebhookDeliveryOptions = {}
  ): Promise<WebhookDeliveryState | 'lease_lost'> {
    const existing = this.deliveries.get(deliveryId);
    if (!existing || existing.state !== 'processing' || existing.leaseToken !== leaseToken) {
      return 'lease_lost';
    }
    const maxAttempts = Math.max(1, options.maxAttempts ?? WEBHOOK_DELIVERY_MAX_ATTEMPTS);
    if (options.consumeAttempt === false) {
      existing.attempts = Math.max(0, existing.attempts - 1);
    }
    existing.lastError = error;
    existing.leaseToken = null;
    existing.leaseExpiresAt = null;
    existing.state = existing.attempts >= maxAttempts ? 'dead_lettered' : 'retryable_failed';
    existing.updatedAt = Date.now();
    return existing.state;
  }

  async acquireDiagnosisLock(
    repoId: string,
    fingerprintHash: string,
    ttlSeconds = DEFAULT_LOCK_TTL_SECONDS
  ): Promise<DiagnosisLock> {
    const key = buildLockKey(repoId, fingerprintHash);
    const token = buildToken();
    const now = Date.now();
    const existing = this.locks.get(key);

    if (existing && existing.expiresAt > now) {
      return { acquired: false, key, token };
    }

    this.locks.set(key, { token, expiresAt: now + ttlSeconds * 1000 });
    return { acquired: true, key, token };
  }

  async completeDiagnosisLock(key: string, token: string, reportId: string): Promise<boolean> {
    const existing = this.locks.get(key);
    if (existing && existing.token === token) {
      existing.reportId = reportId;
      existing.expiresAt = Date.now() + 5 * 60 * 1000;
      return true;
    }
    return false;
  }

  async getCoalescedDiagnosis(key: string): Promise<string | null> {
    const existing = this.locks.get(key);
    if (existing && existing.reportId && existing.expiresAt > Date.now()) {
      return existing.reportId;
    }
    return null;
  }

  async releaseDiagnosisLock(key: string, token: string): Promise<void> {
    const existing = this.locks.get(key);
    if (existing && existing.token === token) {
      this.locks.delete(key);
    }
  }

  async claimProcessedEvent(eventKey: string): Promise<boolean> {
    if (this.processed.has(eventKey)) return false;
    this.processed.add(eventKey);
    return true;
  }

  async completeProcessedEvent(eventKey: string): Promise<void> {
    this.processed.add(eventKey);
  }

  async releaseProcessedEvent(eventKey: string): Promise<void> {
    this.processed.delete(eventKey);
  }

  async checkHealth(): Promise<CoordinationHealth> {
    return { isHealthy: true, latencyMs: 0, backend: 'memory' };
  }

  async prune(retentionHours = 24): Promise<number> {
    const now = Date.now();
    const retentionMs = Math.max(1, retentionHours) * 60 * 60 * 1000;
    let pruned = 0;
    for (const [key, delivery] of this.deliveries) {
      const activeProcessing =
        delivery.state === 'processing' &&
        delivery.leaseExpiresAt !== null &&
        delivery.leaseExpiresAt > now;
      if (activeProcessing) continue;
      const stale =
        delivery.state === 'processing' ||
        now - delivery.updatedAt >= retentionMs;
      if (stale) {
        this.deliveries.delete(key);
        pruned++;
      }
    }
    for (const [key, lock] of this.locks) {
      if (lock.expiresAt <= now) {
        this.locks.delete(key);
        pruned++;
      }
    }
    return pruned;
  }

  reset(): void {
    this.deliveries.clear();
    this.rateWindows.clear();
    this.locks.clear();
    this.processed.clear();
  }
}

let customBackend: CoordinationBackend | null = null;

export function setCoordinationBackend(backend: CoordinationBackend | null): void {
  customBackend = backend;
}

export function getCoordination(): CoordinationBackend {
  if (customBackend) return customBackend;

  const requested = (process.env.COORDINATION_BACKEND || '').toLowerCase();
  const isProduction = process.env.NODE_ENV === 'production';

  if (requested === 'memory') {
    if (isProduction) {
      throw new Error(
        'COORDINATION_BACKEND=memory is forbidden in production: rate limits and locks require PostgreSQL'
      );
    }
    customBackend = new InMemoryCoordination();
    return customBackend;
  }

  customBackend = new PostgresCoordination();
  return customBackend;
}

/* -------------------------------------------------------------------------- */
/* Backwards-compatible function surface used across engines and routes.      */
/* -------------------------------------------------------------------------- */

export function checkTenantRateLimit(
  tenantKey: string,
  maxRequests = DEFAULT_RATE_LIMIT,
  windowSeconds = DEFAULT_RATE_WINDOW_SECONDS
): Promise<{ allowed: boolean; remaining: number }> {
  return getCoordination().checkTenantRateLimit(tenantKey, maxRequests, windowSeconds);
}

export function claimWebhookDelivery(deliveryId: string, ttlSeconds?: number): Promise<boolean> {
  return getCoordination().claimWebhookDelivery(deliveryId, ttlSeconds);
}

export function beginWebhookDelivery(
  deliveryId: string,
  options?: BeginWebhookDeliveryOptions
): Promise<WebhookDeliveryClaim> {
  return getCoordination().beginWebhookDelivery(deliveryId, options);
}

export function completeWebhookDelivery(deliveryId: string, leaseToken: string): Promise<boolean> {
  return getCoordination().completeWebhookDelivery(deliveryId, leaseToken);
}

export function failWebhookDelivery(
  deliveryId: string,
  leaseToken: string,
  error: string,
  options?: FailWebhookDeliveryOptions
): Promise<WebhookDeliveryState | 'lease_lost'> {
  return getCoordination().failWebhookDelivery(deliveryId, leaseToken, error, options);
}

export function acquireDiagnosisLock(
  repoId: string,
  fingerprintHash: string,
  ttlSeconds?: number
): Promise<DiagnosisLock> {
  return getCoordination().acquireDiagnosisLock(repoId, fingerprintHash, ttlSeconds);
}

export function completeDiagnosisLock(
  key: string,
  token: string,
  reportId: string
): Promise<boolean> {
  const backend = getCoordination();
  if (typeof backend?.completeDiagnosisLock === 'function') {
    return backend.completeDiagnosisLock(key, token, reportId);
  }
  return Promise.resolve(false);
}

export function getCoalescedDiagnosis(key: string): Promise<string | null> {
  const backend = getCoordination();
  if (typeof backend?.getCoalescedDiagnosis === 'function') {
    return backend.getCoalescedDiagnosis(key);
  }
  return Promise.resolve(null);
}

export function releaseDiagnosisLock(key: string, token: string): Promise<void> {
  return getCoordination().releaseDiagnosisLock(key, token);
}

export function claimProcessedEvent(eventKey: string): Promise<boolean> {
  return getCoordination().claimProcessedEvent(eventKey);
}

export function completeProcessedEvent(eventKey: string): Promise<void> {
  const backend = getCoordination();
  if (typeof backend?.completeProcessedEvent === 'function') {
    return backend.completeProcessedEvent(eventKey);
  }
  return Promise.resolve();
}

export function releaseProcessedEvent(eventKey: string): Promise<void> {
  return getCoordination().releaseProcessedEvent(eventKey);
}

export function checkCoordinationHealth(): Promise<CoordinationHealth> {
  return getCoordination().checkHealth();
}

export function pruneCoordination(retentionHours?: number): Promise<number> {
  return getCoordination().prune(retentionHours);
}
