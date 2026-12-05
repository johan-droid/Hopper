/**
 * CI Events Queue Producer.
 *
 * Enqueueing is anchored by a single durable write to the PostgreSQL outbox,
 * idempotent on the GitHub job key. When running on Cloudflare Workers with a
 * `CI_EVENTS_QUEUE` binding, a best-effort wake-up message is pushed immediately
 * after durable persistence; otherwise Cloudflare Cron Triggers or local workers
 * claim and drain directly from PostgreSQL.
 */

import { getJobStore } from './job-store.js';
import { publishToCloudflareQueue } from './cloudflare-queue.js';
import {
  CI_EVENTS_QUEUE_NAME,
  WorkflowJobEventData,
  QueueMessage,
  buildWorkflowJobIdempotencyKey,
} from './types.js';

export interface EnqueueWorkflowJobResult {
  jobId: string;
  idempotencyKey: string;
  duplicate: boolean;
  delivery: 'cloudflare-queue' | 'postgres-outbox';
}

/**
 * Durably persist a workflow_job event into the PostgreSQL outbox and
 * optionally notify Cloudflare Queues for immediate push delivery.
 */
export async function enqueueWorkflowJob(
  event: WorkflowJobEventData
): Promise<EnqueueWorkflowJobResult> {
  const store = getJobStore();
  const idempotencyKey = buildWorkflowJobIdempotencyKey(event);

  const { id, duplicate } = await store.enqueue({
    payload: event,
    idempotencyKey,
    queueName: CI_EVENTS_QUEUE_NAME,
  });

  if (duplicate) {
    return { jobId: id, idempotencyKey, duplicate: true, delivery: 'postgres-outbox' };
  }

  const message: QueueMessage = {
    jobType: 'process-workflow-job',
    idempotencyKey,
    payload: event,
    enqueuedAt: new Date().toISOString(),
    schemaVersion: 1,
    jobId: id,
  };

  const push = await publishToCloudflareQueue(message);

  return {
    jobId: id,
    idempotencyKey,
    duplicate: false,
    delivery: push.published ? 'cloudflare-queue' : 'postgres-outbox',
  };
}

/**
 * Durably enqueue a Slack alert notification.
 */
export async function enqueueSlackAlertJob(
  event: WorkflowJobEventData
): Promise<EnqueueWorkflowJobResult> {
  const store = getJobStore();
  const idempotencyKey = `slack:${buildWorkflowJobIdempotencyKey(event)}`;

  const { id, duplicate } = await store.enqueue({
    payload: event,
    idempotencyKey,
    queueName: CI_EVENTS_QUEUE_NAME,
    jobType: 'process-slack-alert',
  });

  if (duplicate) {
    return { jobId: id, idempotencyKey, duplicate: true, delivery: 'postgres-outbox' };
  }

  const message: QueueMessage = {
    jobType: 'process-slack-alert',
    idempotencyKey,
    payload: event,
    enqueuedAt: new Date().toISOString(),
    schemaVersion: 1,
    jobId: id,
  };

  const push = await publishToCloudflareQueue(message);

  return {
    jobId: id,
    idempotencyKey,
    duplicate: false,
    delivery: push.published ? 'cloudflare-queue' : 'postgres-outbox',
  };
}

/**
 * Legacy helper retained for interface compatibility. Always returns null as Redis is purged.
 */
export function getCiEventsQueue() {
  return null;
}

export async function closeQueue(): Promise<void> {
  // No persistent Redis/BullMQ connections exist.
}
