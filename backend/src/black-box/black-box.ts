/**
 * Black Box 1.0 — Unified Backend Orchestration Entry Point.
 *
 * Provides a single versioned, Zod-validated internal orchestration boundary
 * over Hopper's existing engine and diagnosis capabilities.
 *
 * Guarantees:
 * - Zero silent success on invalid inputs or dependency failures.
 * - Explicit distinction between `complete`, `partial` (fallback / warnings),
 *   `skipped`, `deferred`, `duplicate_ignored`, and `failed`.
 * - Scrubbed structured observability with correlation identifiers.
 * - No exposure of raw database records, credentials, or secrets.
 */

import { ZodError } from 'zod';
import { ObservabilityEngine } from '../engine/observability/observability.engine.js';
import { scrubSecrets } from '../lib/parser/secret-scrubber.js';
import { PermanentJobError, TransientRetryableError } from '../queue/types.js';
import {
  executeAdhocDiagnosisAdapter,
  executeCiEventAdapter,
  type AdhocDiagnosisAdapterDeps,
  type CiEventAdapterDeps,
} from './adapters.js';
import {
  BLACK_BOX_VERSION,
  BlackBoxRequestSchema,
  type BlackBox,
  type BlackBoxOperation,
  type BlackBoxPayload,
  type BlackBoxRequest,
  type BlackBoxResult,
} from './contracts.js';

export interface BlackBoxOptions {
  ciEvent?: CiEventAdapterDeps;
  adhoc?: AdhocDiagnosisAdapterDeps;
  observability?: ObservabilityEngine;
}

export interface BlackBoxExecutionOutcome<TPayload = BlackBoxPayload> {
  result: BlackBoxResult<TPayload>;
  /**
   * Original error object when an adapter threw. Kept separate from
   * `BlackBoxResult` so public/serializable result envelopes never leak raw
   * exceptions, while existing callers (Express error middleware, queue drain)
   * can preserve exact error classification and retry semantics.
   */
  cause?: unknown;
}

function classifyError(error: unknown): { code: string; retryable: boolean; message: string } {
  const rawMessage = error instanceof Error ? error.message : String(error ?? 'Unknown error');
  const message = scrubSecrets(rawMessage).slice(0, 500);

  if (error instanceof PermanentJobError) {
    return { code: 'PERMANENT_JOB_ERROR', retryable: false, message };
  }
  if (error instanceof TransientRetryableError) {
    return { code: 'TRANSIENT_ERROR', retryable: true, message };
  }
  if (error instanceof ZodError) {
    return { code: 'INVALID_REQUEST', retryable: false, message: 'Input failed schema validation' };
  }

  if (error && typeof error === 'object') {
    const status = (error as { status?: unknown; statusCode?: unknown }).status ??
      (error as { statusCode?: unknown }).statusCode;
    const isRetryable = (error as { isRetryable?: unknown }).isRetryable;
    if (
      typeof status === 'number' &&
      status >= 400 &&
      status < 500 &&
      status !== 429 &&
      isRetryable !== true
    ) {
      return { code: `HTTP_${status}`, retryable: false, message };
    }
  }

  return { code: 'ORCHESTRATION_ERROR', retryable: true, message };
}

function extractCorrelationId(raw: unknown): string {
  if (raw && typeof raw === 'object') {
    const id = (raw as { correlationId?: unknown }).correlationId;
    if (typeof id === 'string' && id.trim().length > 0) {
      return scrubSecrets(id.trim()).slice(0, 128);
    }
  }
  return 'unknown';
}

function extractOperation(raw: unknown): BlackBoxOperation | 'unknown' {
  if (raw && typeof raw === 'object') {
    const op = (raw as { operation?: unknown }).operation;
    if (op === 'ci_event' || op === 'adhoc_diagnosis') return op;
  }
  return 'unknown';
}

export class DefaultBlackBox implements BlackBox {
  public readonly version = BLACK_BOX_VERSION;
  private readonly observability: ObservabilityEngine;

  constructor(private readonly options: BlackBoxOptions = {}) {
    this.observability = options.observability ?? new ObservabilityEngine('hopper-black-box');
  }

  async process(request: BlackBoxRequest): Promise<BlackBoxResult> {
    const outcome = await this.execute(request);
    return outcome.result;
  }

  /**
   * Executes a validated request and returns both the clean BlackBoxResult and
   * any thrown `cause` separately so existing callers can preserve queue retry
   * or Express HTTP error semantics without mutating the result envelope.
   */
  async execute(request: BlackBoxRequest): Promise<BlackBoxExecutionOutcome> {
    const startedAt = performance.now();
    const parsed = BlackBoxRequestSchema.safeParse(request);

    if (!parsed.success) {
      const correlationId = extractCorrelationId(request);
      const operation = extractOperation(request);
      const firstIssue = parsed.error.issues[0];
      const detail = firstIssue
        ? `${firstIssue.path.join('.') || 'request'}: ${firstIssue.message}`
        : 'Invalid Black Box request';
      const safeMessage = scrubSecrets(detail).slice(0, 300);

      this.observability.warn('Black Box rejected invalid request', {
        correlationId,
        operation,
        version: this.version,
        reason: safeMessage,
      });

      return {
        result: {
          schemaVersion: this.version,
          operation,
          correlationId,
          status: 'failed',
          completion: 'none',
          durationMs: Math.max(0, Math.round((performance.now() - startedAt) * 100) / 100),
          reason: safeMessage,
          evidence: [],
          stages: [
            {
              stage: 'validation',
              status: 'failed',
              durationMs: Math.max(0, Math.round((performance.now() - startedAt) * 100) / 100),
              detail: safeMessage,
            },
          ],
          warnings: [],
          error: {
            code: 'INVALID_REQUEST',
            message: safeMessage,
            retryable: false,
            stage: 'validation',
          },
        },
      };
    }

    const validRequest = parsed.data;
    try {
      const result =
        validRequest.operation === 'ci_event'
          ? await executeCiEventAdapter(validRequest, this.options.ciEvent)
          : await executeAdhocDiagnosisAdapter(validRequest, this.options.adhoc);

      const level =
        result.status === 'failed'
          ? 'error'
          : result.status === 'partial'
          ? 'warn'
          : 'info';

      this.observability.log(level, `Black Box ${validRequest.operation} finished (${result.status})`, {
        correlationId: validRequest.correlationId,
        idempotencyKey: validRequest.idempotencyKey,
        operation: validRequest.operation,
        version: this.version,
        status: result.status,
        completion: result.completion,
        durationMs: result.durationMs,
        warningCount: result.warnings.length,
      });

      return { result };
    } catch (err: unknown) {
      const classified = classifyError(err);
      const durationMs = Math.max(0, Math.round((performance.now() - startedAt) * 100) / 100);

      this.observability.error(`Black Box ${validRequest.operation} failed`, {
        correlationId: validRequest.correlationId,
        idempotencyKey: validRequest.idempotencyKey,
        operation: validRequest.operation,
        version: this.version,
        errorCode: classified.code,
        retryable: classified.retryable,
        message: classified.message,
        durationMs,
      });

      return {
        result: {
          schemaVersion: this.version,
          operation: validRequest.operation,
          correlationId: validRequest.correlationId,
          idempotencyKey: validRequest.idempotencyKey,
          status: 'failed',
          completion: 'none',
          durationMs,
          reason: classified.message,
          evidence: [],
          stages: [
            {
              stage: validRequest.operation,
              status: 'failed',
              durationMs,
              detail: classified.message,
            },
          ],
          warnings: [],
          error: {
            code: classified.code,
            message: classified.message,
            retryable: classified.retryable,
            stage: validRequest.operation,
          },
        },
        cause: err,
      };
    }
  }
}

export function createBlackBox(options: BlackBoxOptions = {}): DefaultBlackBox {
  return new DefaultBlackBox(options);
}
