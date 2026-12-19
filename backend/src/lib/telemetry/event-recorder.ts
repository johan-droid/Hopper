/**
 * Scrubbed Audit & Telemetry Recorder.
 * Persists structured workspace audit logs and operational telemetry to PostgreSQL
 * while redacting credentials, authorization headers, and secret tokens.
 */

import { DatabaseExecutor, getDatabaseExecutor } from '../../db/client.js';
import { scrubSecrets } from '../parser/secret-scrubber.js';

export type TelemetryCategory = 'api' | 'product' | 'integration' | 'ai' | 'job' | 'security';

export const ALLOWED_TELEMETRY_CATEGORIES: ReadonlySet<string> = new Set([
  'api',
  'product',
  'integration',
  'ai',
  'job',
  'security',
]);

/** Strict allowlist of internal telemetry event names. Unknown names are dropped. */
export const ALLOWED_TELEMETRY_EVENTS: ReadonlySet<string> = new Set([
  'security.auth_rate_limited',
  'security.oauth_state_invalid',
  'security.oauth_state_replay',
  'security.account_link_blocked_unverified_email',
  'security.csrf_origin_blocked',
  'security.revoked_token_rejected',
  'diagnosis.adhoc_executed',
  'workspace.switched',
]);

const SENSITIVE_KEY_PATTERN =
  /^(password|secret|token|api[_-]?key|private[_-]?key|authorization|cookie|set-cookie|webhook[_-]?url|github[_-]?token|access[_-]?token|refresh[_-]?token|client[_-]?secret)$/i;

/**
 * Recursively redacts credential fields and runs scrubSecrets over strings.
 */
export function sanitizeTelemetryPayload(value: unknown, depth = 0): unknown {
  if (value === null || value === undefined) return value;
  if (depth > 5) return '[TRUNCATED]';

  if (typeof value === 'string') {
    return scrubSecrets(value).slice(0, 500);
  }
  if (typeof value === 'number') {
    return Number.isFinite(value) ? value : null;
  }
  if (typeof value === 'boolean') {
    return value;
  }
  if (Array.isArray(value)) {
    return value.slice(0, 25).map((item) => sanitizeTelemetryPayload(item, depth + 1));
  }
  if (typeof value === 'object') {
    const out: Record<string, unknown> = {};
    const entries = Object.entries(value as Record<string, unknown>).slice(0, 50);
    for (const [key, val] of entries) {
      const safeKey = key.slice(0, 80);
      if (SENSITIVE_KEY_PATTERN.test(safeKey)) {
        out[safeKey] = '[REDACTED]';
      } else {
        out[safeKey] = sanitizeTelemetryPayload(val, depth + 1);
      }
    }
    return out;
  }
  return String(value).slice(0, 120);
}

export interface RecordWorkspaceAuditInput {
  workspaceId?: string | null;
  actorProfileId?: string | null;
  action: string;
  resourceType: string;
  resourceId?: string | null;
  metadata?: Record<string, unknown>;
  ipAddress?: string | null;
  requestId?: string | null;
}

export interface RecordTelemetryInput {
  workspaceId?: string | null;
  eventName: string;
  category: TelemetryCategory;
  status?: string;
  durationMs?: number | null;
  requestId?: string | null;
  attributes?: Record<string, unknown>;
}

export async function recordWorkspaceAudit(
  input: RecordWorkspaceAuditInput,
  executor?: DatabaseExecutor
): Promise<void> {
  try {
    const action = input.action.trim().slice(0, 120);
    const resourceType = input.resourceType.trim().slice(0, 60);
    if (!action || !resourceType) return;
    const db = executor || getDatabaseExecutor();
    const cleanMeta = sanitizeTelemetryPayload(input.metadata || {});
    await db.query(
      `INSERT INTO workspace_audit_logs (
         workspace_id, actor_profile_id, action, resource_type, resource_id, metadata, ip_address, request_id
       ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8)`,
      [
        input.workspaceId || null,
        input.actorProfileId || null,
        action,
        resourceType,
        input.resourceId ? String(input.resourceId).slice(0, 120) : null,
        JSON.stringify(cleanMeta),
        input.ipAddress ? String(input.ipAddress).slice(0, 64) : null,
        input.requestId ? String(input.requestId).slice(0, 120) : null,
      ]
    );
  } catch {
    // Non-fatal in mock/offline tests so audit persistence cannot break business endpoints
  }
}

export async function recordTelemetryEvent(
  input: RecordTelemetryInput,
  executor?: DatabaseExecutor
): Promise<void> {
  try {
    if (!ALLOWED_TELEMETRY_EVENTS.has(input.eventName)) return;
    if (!ALLOWED_TELEMETRY_CATEGORIES.has(input.category)) return;
    const db = executor || getDatabaseExecutor();
    const cleanAttrs = sanitizeTelemetryPayload(input.attributes || {});
    const durationMs =
      typeof input.durationMs === 'number' && Number.isFinite(input.durationMs)
        ? Math.max(0, Math.min(Math.round(input.durationMs), 86_400_000))
        : null;
    await db.query(
      `INSERT INTO system_telemetry_events (
         workspace_id, event_name, category, status, duration_ms, request_id, attributes
       ) VALUES ($1, $2, $3, $4, $5, $6, $7)`,
      [
        input.workspaceId || null,
        input.eventName,
        input.category,
        (input.status || 'ok').slice(0, 40),
        durationMs,
        input.requestId ? String(input.requestId).slice(0, 120) : null,
        JSON.stringify(cleanAttrs),
      ]
    );
  } catch {
    // Non-fatal in mock/offline tests
  }
}

export async function pruneOperationalTelemetry(
  retentionDays: number = 90,
  executor?: DatabaseExecutor
): Promise<{ deletedTelemetry: number; deletedAudit: number; deletedGateway: number }> {
  try {
    const db = executor || getDatabaseExecutor();
    const res = await db.query<{
      deleted_telemetry: string | number;
      deleted_audit: string | number;
      deleted_gateway: string | number;
    }>('SELECT * FROM public.hopper_prune_operational_records($1)', [retentionDays]);
    const row = res.rows[0];
    return {
      deletedTelemetry: Number(row?.deleted_telemetry || 0),
      deletedAudit: Number(row?.deleted_audit || 0),
      deletedGateway: Number(row?.deleted_gateway || 0),
    };
  } catch {
    return { deletedTelemetry: 0, deletedAudit: 0, deletedGateway: 0 };
  }
}

/**
 * Bounded retention cleanup for lower-volume operational tables added after
 * 0018 (GitHub integration audit trail, dead letters, stale rate-limit rows).
 * Runs from the authenticated cron drain; returns zero counts when the
 * migration has not yet been applied.
 */
export async function pruneExtendedRecords(
  retentionDays: number = 90,
  executor?: DatabaseExecutor
): Promise<{ deletedGithubAudit: number; deletedDeadLetters: number; deletedRateLimits: number }> {
  try {
    const db = executor || getDatabaseExecutor();
    const res = await db.query<{
      deleted_github_audit: string | number;
      deleted_dead_letters: string | number;
      deleted_rate_limits: string | number;
    }>('SELECT * FROM public.hopper_prune_extended_records($1)', [retentionDays]);
    const row = res.rows[0];
    return {
      deletedGithubAudit: Number(row?.deleted_github_audit || 0),
      deletedDeadLetters: Number(row?.deleted_dead_letters || 0),
      deletedRateLimits: Number(row?.deleted_rate_limits || 0),
    };
  } catch {
    return { deletedGithubAudit: 0, deletedDeadLetters: 0, deletedRateLimits: 0 };
  }
}
