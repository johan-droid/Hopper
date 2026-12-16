/**
 * CI Events Queue Producer.
 *
 * Enqueues jobs directly into the durable PostgreSQL outbox (`hopper_job_queue`),
 * which is drained by the scheduled `/api/cron/queue-drain` endpoint in production
 * and by the local polling adapter in development.
 */

import { getJobStore } from './job-store.js';
import {
  CI_EVENTS_QUEUE_NAME,
  GitHubSyncJobEventData,
  WorkflowJobEventData,
  buildWorkflowJobIdempotencyKey,
} from './types.js';

export { CI_EVENTS_QUEUE_NAME };

export interface EnqueueWorkflowJobResult {
  jobId: string;
  idempotencyKey: string;
  duplicate: boolean;
}

/**
 * Enqueue a GitHub Action job event for asynchronous diagnosis.
 * The deterministic idempotency key prevents duplicate processing of a
 * redelivered webhook or a matrix re-run of the same attempt.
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
  return { jobId: id, idempotencyKey, duplicate };
}

/**
 * Enqueue a high-flakiness Slack alert for a failed job.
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
  return { jobId: id, idempotencyKey, duplicate };
}

/**
 * Enqueue an asynchronous GitHub repository/organization sync job into the
 * durable PostgreSQL outbox. Raw GitHub tokens are NEVER included in the payload.
 */
export async function enqueueGitHubSyncJob(
  event: GitHubSyncJobEventData
): Promise<EnqueueWorkflowJobResult> {
  const store = getJobStore();
  const idempotencyKey = `gh:sync:${event.workspaceId}:${event.syncRequestId}`;
  const { id, duplicate } = await store.enqueue({
    payload: event,
    idempotencyKey,
    queueName: CI_EVENTS_QUEUE_NAME,
    jobType: 'process-github-sync',
    maxAttempts: 3,
  });
  return { jobId: id, idempotencyKey, duplicate };
}
