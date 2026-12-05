/**
 * Cloudflare Queues Push Bridge & Batch Consumer.
 *
 * The PostgreSQL durable outbox (`hopper_job_queue`) remains the system of
 * record so Hopper works identically on Workers Free tier (via Cron Triggers)
 * and local Node containers without requiring a separate paid queue.
 *
 * When a Cloudflare Queue producer binding (`CI_EVENTS_QUEUE`) is bound and
 * `QUEUE_TRANSPORT !== 'postgres'`, webhooks push a wake-up message after
 * durable DB persistence and the Worker `queue()` handler executes batches
 * through the same idempotent `handleQueueMessage` pipeline.
 */

import { AsyncLocalStorage } from 'node:async_hooks';
import { getJobStore } from './job-store.js';
import { handleQueueMessage, ConsumeOutcome } from './consumer.js';
import { QueueMessage } from './types.js';
import { ProcessorDependencies } from '../workers/processors/workflow-job.processor.js';

export interface CloudflareQueueProducer {
  send(message: QueueMessage, options?: { delaySeconds?: number }): Promise<void>;
}

export interface CloudflareQueueMessageLike<T = unknown> {
  id: string;
  body: T;
  ack(): void;
  retry(options?: { delaySeconds?: number }): void;
}

export interface CloudflareQueueBatchLike<T = unknown> {
  queue: string;
  messages: readonly CloudflareQueueMessageLike<T>[];
}

const producerStorage = new AsyncLocalStorage<CloudflareQueueProducer | null>();

export function runWithQueueProducer<T>(
  producer: CloudflareQueueProducer | null | undefined,
  fn: () => Promise<T>
): Promise<T> {
  return producerStorage.run(producer ?? null, fn);
}

export function getActiveQueueProducer(): CloudflareQueueProducer | null {
  return producerStorage.getStore() ?? null;
}

export async function publishToCloudflareQueue(
  message: QueueMessage
): Promise<{ published: boolean; reason?: string }> {
  const mode = (process.env.QUEUE_TRANSPORT || 'auto').toLowerCase();
  if (mode === 'off' || mode === 'postgres' || mode === 'disabled') {
    return { published: false, reason: 'postgres_outbox_only' };
  }

  const producer = getActiveQueueProducer();
  if (!producer) {
    return { published: false, reason: 'no_queue_binding' };
  }

  try {
    await producer.send(message);
    return { published: true };
  } catch (err: any) {
    // Non-fatal: the PostgreSQL outbox row already exists and will be drained by Cron.
    console.warn(`[CloudflareQueue] Push failed (falling back to Postgres outbox): ${err?.message || err}`);
    return { published: false, reason: err?.message || 'publish_failed' };
  }
}

export async function handleCloudflareQueueBatch(
  batch: CloudflareQueueBatchLike,
  deps?: ProcessorDependencies
): Promise<{ processed: number; acked: number; retried: number; Outcomes: ConsumeOutcome[] }> {
  const store = getJobStore();
  let acked = 0;
  let retried = 0;
  const Outcomes: ConsumeOutcome[] = [];

  for (const msg of batch.messages) {
    const rawBody = msg.body as Partial<QueueMessage> | undefined;
    const jobId = typeof rawBody?.jobId === 'string' ? rawBody.jobId : undefined;

    if (jobId && typeof store.claimById === 'function') {
      const lease = await store.claimById(jobId, `cf-queue-${msg.id}`, 240);
      if (lease.status === 'terminal') {
        msg.ack();
        acked++;
        continue;
      }
      if (lease.status === 'busy') {
        msg.retry({ delaySeconds: 10 });
        retried++;
        continue;
      }
    }

    try {
      const outcome = await handleQueueMessage(rawBody, { deps });
      Outcomes.push(outcome);

      if (outcome.deferred) {
        if (jobId) {
          await store.retry(jobId, 5, outcome.result.reason || 'deferred: diagnosis lock held').catch(() => undefined);
        }
        msg.retry({ delaySeconds: 5 });
        retried++;
        continue;
      }

      if (jobId) {
        await store.complete(jobId, outcome.result).catch(() => undefined);
      }
      msg.ack();
      acked++;
    } catch (err: any) {
      if (jobId) {
        const failState = await store
          .fail(jobId, { error: err?.message || String(err) })
          .catch(() => ({ dead: false, attempts: 1 }));
        if (failState.dead) {
          // Recorded in hopper_job_dead_letters; ack so Cloudflare Queues doesn't double-DLQ.
          msg.ack();
          acked++;
          continue;
        }
      }
      msg.retry({ delaySeconds: 10 });
      retried++;
    }
  }

  return {
    processed: batch.messages.length,
    acked,
    retried,
    Outcomes,
  };
}
