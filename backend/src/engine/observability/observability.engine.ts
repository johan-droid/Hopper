/**
 * B8. Observability Engine — Telemetry, Metrics & Structured Logging.
 * Responsibilities:
 * - Emits structured JSON log records with correlation IDs.
 * - Records latency, token accounting, and cost telemetry.
 * - Tracks job lifecycle transitions (ingested -> queued -> diagnosed).
 * - Enforces security scrubbing: NEVER logs passwords, JWTs, or full secrets.
 */

import { scrubSecrets } from '../../lib/parser/secret-scrubber.js';

export interface LogContext {
  correlationId?: string;
  orgId?: string;
  repoId?: string;
  jobId?: string | number;
  [key: string]: any;
}

const SENSITIVE_KEY_FRAGMENTS = ['secret', 'token', 'key', 'password', 'authorization', 'cookie'];
const SAFE_KEY_ALLOWLIST = new Set(['idempotencykey', 'partitionkey', 'scopekey']);

function isSensitiveKey(key: string): boolean {
  const lower = key.toLowerCase();
  if (SAFE_KEY_ALLOWLIST.has(lower)) return false;
  return SENSITIVE_KEY_FRAGMENTS.some((s) => lower.includes(s));
}

export class ObservabilityEngine {
  constructor(private serviceName: string = 'hopper-engine') {}

  log(level: 'info' | 'warn' | 'error' | 'debug', message: string, context: LogContext = {}): void {
    const record = {
      timestamp: new Date().toISOString(),
      service: this.serviceName,
      level,
      message: scrubSecrets(message),
      ...this.sanitizeContext(context),
    };

    if (level === 'error') {
      console.error(JSON.stringify(record));
    } else if (level === 'warn') {
      console.warn(JSON.stringify(record));
    } else {
      console.log(JSON.stringify(record));
    }
  }

  info(message: string, context?: LogContext): void {
    this.log('info', message, context);
  }

  warn(message: string, context?: LogContext): void {
    this.log('warn', message, context);
  }

  error(message: string, context?: LogContext): void {
    this.log('error', message, context);
  }

  private sanitizeValue(value: unknown, depth: number): unknown {
    if (value === null || value === undefined) return value;
    if (depth > 5) return '[TRUNCATED]';
    if (typeof value === 'string') return scrubSecrets(value);
    if (typeof value === 'number' || typeof value === 'boolean') return value;
    if (Array.isArray(value)) {
      return value.slice(0, 25).map((item) => this.sanitizeValue(item, depth + 1));
    }
    if (typeof value === 'object') {
      const out: Record<string, unknown> = {};
      for (const [key, val] of Object.entries(value as Record<string, unknown>).slice(0, 50)) {
        if (isSensitiveKey(key)) {
          out[key] = '[REDACTED]';
        } else {
          out[key] = this.sanitizeValue(val, depth + 1);
        }
      }
      return out;
    }
    return scrubSecrets(String(value));
  }

  private sanitizeContext(context: LogContext): LogContext {
    return this.sanitizeValue(context, 0) as LogContext;
  }
}

