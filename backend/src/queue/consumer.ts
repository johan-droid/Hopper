/**
 * CI Event Consumer — transport-agnostic, idempotent execution.
 *
 * Shared by:
 *   - the scheduled production drain (`POST /api/cron/queue-drain`, declared in
 *     `vercel.json` → `schedules.queue-drain`)
 *   - the local polling worker (`src/workers/index.ts`)
 *
 * Guarantees:
 *   - At-least-once delivery with business-level idempotency
 *     (`hopper_processed_events`), so a duplicate delivery cannot create a
 *     second diagnosis or a second PR comment.
 *   - A failed attempt releases its idempotency claim so the retry can proceed.
 *   - Deferred work (diagnosis lock held by a sibling matrix job) is rescheduled
 *     without consuming an attempt.
 */

import { getJobStore, QueuedJob } from './job-store.js';
import { claimProcessedEvent, completeProcessedEvent, releaseProcessedEvent } from './coordination.js';
import { QueueMessageSchema, JobDiagnosticResult, QueueMessage } from './types.js';
import { processWorkflowJob, ProcessorDependencies } from '../workers/processors/workflow-job.processor.js';
import { processSlackAlert } from '../workers/processors/slack-alert.processor.js';
import { processGitHubSyncJob } from '../workers/processors/github-sync.processor.js';
import { WorkspaceSyncRepository } from '../db/repositories/workspace-sync.repository.js';
import { getDatabaseExecutor } from '../db/client.js';
import { scrubSecrets } from '../lib/parser/secret-scrubber.js';
import { ZodError } from 'zod';
import { PermanentJobError, TransientRetryableError } from './types.js';

export interface ConsumeOptions {
  deps?: ProcessorDependencies;
  /** Called when a job must be retried (lock contention). */
  deferSeconds?: number;
}

export interface ConsumeOutcome {
  result: JobDiagnosticResult;
  duplicate: boolean;
  deferred: boolean;
}

/**
 * Execute one queue message. Never completes the DB job row itself — the caller
 * owns the job lifecycle so that transport acknowledgements stay explicit.
 */
export async function handleQueueMessage(
  rawMessage: unknown,
  options: ConsumeOptions = {}
): Promise<ConsumeOutcome> {
  // 1. Strict schema validation: a malformed payload is a poison message.
  const message = QueueMessageSchema.parse(rawMessage);

  // 2. Business-level idempotency claim.
  const claimed = await claimProcessedEvent(message.idempotencyKey);
  if (!claimed) {
    return {
      result: { status: 'duplicate_ignored', reason: 'Event already handled' },
      duplicate: true,
      deferred: false,
    };
  }

  try {
    if (message.jobType === 'process-github-sync') {
      const outcome = await processGitHubSyncJob(message.payload);
      if (outcome.status !== 'duplicate_ignored') {
        await completeProcessedEvent(message.idempotencyKey).catch(() => undefined);
      }
      return {
        result: {
          status: 'skipped',
          reason:
            outcome.status === 'reauth_required'
              ? 'GitHub sync requires reauthorization'
              : `GitHub sync ${outcome.status} (${outcome.organizationsSynced} orgs, ${outcome.repositoriesSynced} repos)`,
        },
        duplicate: outcome.status === 'duplicate_ignored',
        deferred: false,
      };
    }

    // Slack alerts share the idempotency claim so a redelivered message can
    // never notify twice; they carry the same payload schema.
    if (message.jobType === 'process-slack-alert') {
      const alertOutcome = await processSlackAlert(message.payload, options.deps);
      await completeProcessedEvent(message.idempotencyKey).catch(() => undefined);
      return {
        result: {
          status: 'skipped',
          reason: alertOutcome.status === 'failed' ? 'Slack alert delivery failed' : 'Slack alert handled',
          deliveryWarning: alertOutcome.warning,
        },
        duplicate: false,
        deferred: false,
      };
    }

    const result = await processWorkflowJob(message.payload, options.deps || {});

    if (result.status === 'deferred') {
      // Release the claim so the rescheduled attempt can run.
      await releaseProcessedEvent(message.idempotencyKey);
      return { result, duplicate: false, deferred: true };
    }

    await completeProcessedEvent(message.idempotencyKey).catch(() => undefined);
    return { result, duplicate: false, deferred: false };
  } catch (err) {
    // Release the claim so the retry is allowed to process this event.
    await releaseProcessedEvent(message.idempotencyKey).catch(() => undefined);
    throw err;
  }
}

/**
 * Claim and process a batch of durable jobs. Used by the cron drain and the
 * local worker; Vercel push deliveries bypass claiming.
 */
export async function drainQueue(options: {
  workerId: string;
  limit?: number;
  lockSeconds?: number;
  deps?: ProcessorDependencies;
}): Promise<{ claimed: number; completed: number; failed: number; deferred: number }> {
  const store = getJobStore();
  const leaseSeconds = options.lockSeconds ?? 240;
  const jobs = await store.claim({
    workerId: options.workerId,
    limit: options.limit ?? 5,
    lockSeconds: leaseSeconds,
  });

  let completed = 0;
  let failed = 0;
  let deferred = 0;

  for (const job of jobs) {
    // Heartbeat: renew the processing lease while this worker is still alive
    // so a slow healthy job is never reclaimed by another consumer.
    const heartbeatIntervalMs = Math.max(1000, Math.floor((leaseSeconds * 1000) / 3));
    let leaseLost = false;
    const heartbeat = setInterval(() => {
      void store
        .renewLease(job.id, options.workerId, leaseSeconds)
        .then((renewed) => {
          if (!renewed && !leaseLost) {
            leaseLost = true;
            console.warn(`[QueueConsumer] Lost processing lease for job ${job.id} (worker=${options.workerId})`);
          }
        })
        .catch(() => false);
    }, heartbeatIntervalMs);
    heartbeat.unref?.();

    try {
      const outcome = await handleQueueMessage(
        {
          jobType: job.jobType,
          idempotencyKey: job.idempotencyKey,
          payload: job.payload,
          enqueuedAt: new Date().toISOString(),
          schemaVersion: 1,
          jobId: job.id,
        },
        { deps: options.deps }
      );

      if (outcome.deferred) {
        await store.retry(
          job.id,
          5,
          outcome.result.reason || 'deferred: diagnosis lock held',
          options.workerId
        );
        deferred++;
        continue;
      }

      await store.complete(job.id, outcome.result, options.workerId);
      completed++;
    } catch (err: any) {
      const permanent = isPermanentJobFailure(err);
      const retryAfterSeconds = getRetryAfterSeconds(err);
      const failOutcome = await store.fail(
        job.id,
        {
          error: err?.message || String(err),
          delaySeconds: permanent ? 0 : retryAfterSeconds,
          maxAttempts: permanent ? job.attempts : undefined,
        },
        options.workerId
      );
      if (failOutcome.dead && job.jobType === 'process-github-sync') {
        const p = job.payload as { workspaceId?: string; syncRequestId?: string };
        if (p?.workspaceId) {
          await new WorkspaceSyncRepository()
            .markTerminalFailure(
              p.workspaceId,
              'failed',
              scrubSecrets(String(err?.message || 'Maximum synchronization retry attempts exhausted')),
              p.syncRequestId
            )
            .catch(() => undefined);
        }
      }
      failed++;
    } finally {
      clearInterval(heartbeat);
    }
  }

  return { claimed: jobs.length, completed, failed, deferred };
}

function isPermanentJobFailure(error: unknown): boolean {
  if (error instanceof PermanentJobError || error instanceof ZodError) return true;
  if (!error || typeof error !== 'object') return false;
  const record = error as { status?: unknown; isRetryable?: unknown };
  return (
    typeof record.status === 'number' &&
    record.status >= 400 &&
    record.status < 500 &&
    record.status !== 429 &&
    record.isRetryable !== true
  );
}

function getRetryAfterSeconds(error: unknown): number | undefined {
  if (error instanceof TransientRetryableError) return error.retryAfterSeconds;
  if (!error || typeof error !== 'object') return undefined;
  const delay = (error as { retryAfterSeconds?: unknown }).retryAfterSeconds;
  return typeof delay === 'number' && Number.isFinite(delay) && delay >= 0 ? delay : undefined;
}

/**
 * Process an explicit job id (used by the push handler after it has the durable
 * job row in hand).
 */
export async function processQueuedJob(
  job: QueuedJob,
  deps: ProcessorDependencies = {},
  workerId?: string
): Promise<ConsumeOutcome> {
  const store = getJobStore();
  const outcome = await handleQueueMessage(
    {
      jobType: job.jobType,
      idempotencyKey: job.idempotencyKey,
      payload: job.payload,
      enqueuedAt: new Date().toISOString(),
      schemaVersion: 1,
      jobId: job.id,
    },
    { deps }
  );

  if (outcome.deferred) {
    await store.retry(job.id, 5, outcome.result.reason || 'deferred: diagnosis lock held', workerId);
    return outcome;
  }

  await store.complete(job.id, outcome.result, workerId);
  return outcome;
}

/**
 * Queue + coordination health, surfaced by /api/health.
 */
export async function checkQueueHealth(): Promise<{
  isHealthy: boolean;
  backend: string;
  metrics?: Record<string, number>;
  deadLetters?: number;
  error?: string;
}> {
  try {
    const store = getJobStore();
    const metrics = await store.metrics();
    const deadLetters = await store.deadLetterCount();
    return {
      isHealthy: true,
      backend: process.env.QUEUE_STORE === 'memory' ? 'memory' : 'postgres',
      metrics: metrics as unknown as Record<string, number>,
      deadLetters,
    };
  } catch (err: any) {
    return {
      isHealthy: false,
      backend: 'postgres',
      error: scrubSecrets(String(err?.message || 'Queue health check failed')).slice(0, 200),
    };
  }
}

export { getDatabaseExecutor };
