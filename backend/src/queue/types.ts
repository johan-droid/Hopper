/**
 * Queue Payload Types & Validation (Vercel Queues + PostgreSQL durable outbox).
 *
 * Every message crossing the queue boundary is validated with Zod so that a
 * malformed or tampered payload can never reach the diagnosis pipeline.
 */

import { z } from 'zod';

/** Errors that should return to the durable queue with an optional delay. */
export class TransientRetryableError extends Error {
  readonly isRetryable = true;

  constructor(
    message: string,
    public readonly retryAfterSeconds?: number,
    options?: ErrorOptions
  ) {
    super(message, options);
    this.name = 'TransientRetryableError';
  }
}

/** Errors that cannot succeed on a redelivery and should be dead-lettered. */
export class PermanentJobError extends Error {
  readonly isRetryable = false;

  constructor(message: string, options?: ErrorOptions) {
    super(message, options);
    this.name = 'PermanentJobError';
  }
}

export const CI_EVENTS_TOPIC = 'hopper-ci-events';
export const CI_EVENTS_QUEUE_NAME = 'ci-events';

export const WorkflowJobEventSchema = z.object({
  installationId: z.number().int(),
  orgLogin: z.string().min(1).max(255),
  accountType: z.enum(['Organization', 'User']),
  repoFullName: z.string().min(1).max(255),
  githubRepoId: z.number().int(),
  workflowName: z.string().min(1).max(255),
  jobName: z.string().min(1).max(255),
  stepName: z.string().min(1).max(255),
  githubRunId: z.number().int(),
  githubJobId: z.number().int(),
  githubRunAttempt: z.number().int().min(1),
  commitSha: z.string().min(1).max(64),
  branch: z.string().min(1).max(255),
  prNumber: z.number().int().nullable().optional(),
  actorLogin: z.string().max(255).nullable().optional(),
  conclusion: z.enum(['failure', 'success']),
  /** Webhook event family lets the integration layer fetch run-level failures correctly. */
  sourceEvent: z.enum(['workflow_job', 'workflow_run']).optional(),
  /** GitHub's completion timestamp, preserved through delayed queue processing. */
  observedAt: z.string().datetime().optional(),
  // Raw CI logs are untrusted input: bound them so a single message cannot
  // exceed queue payload limits or exhaust consumer memory.
  rawLog: z.string().max(1_000_000).optional(),
  modifiedFiles: z.array(z.string().max(1024)).max(200).optional(),
  runUrl: z.string().max(2048).optional(),
});

export type WorkflowJobEventData = z.infer<typeof WorkflowJobEventSchema>;

/**
 * Asynchronous GitHub workspace/repository sync job payload.
 * Security invariant: NEVER place raw GitHub OAuth or PAT tokens in queue payloads.
 */
export const GitHubSyncJobEventSchema = z.object({
  workspaceId: z.string().uuid(),
  userProfileId: z.string().uuid(),
  syncRequestId: z.string().min(1).max(128),
  githubUser: z.object({
    id: z.number().int(),
    login: z.string().min(1).max(255),
    name: z.string().max(255).nullable().optional(),
    email: z.string().max(320).nullable().optional(),
    avatarUrl: z.string().max(2048).optional(),
    company: z.string().max(255).nullable().optional(),
  }),
});

export type GitHubSyncJobEventData = z.infer<typeof GitHubSyncJobEventSchema>;

export type QueueJobType = 'process-workflow-job' | 'process-slack-alert' | 'process-github-sync';
export type QueueJobPayload = WorkflowJobEventData | GitHubSyncJobEventData;

/**
 * Canonical queue message envelope. `idempotencyKey` is derived from GitHub
 * delivery/job identity so a redelivered webhook can never create a second job.
 */
export interface QueueMessage<T = QueueJobPayload> {
  jobType: QueueJobType;
  idempotencyKey: string;
  payload: T;
  enqueuedAt: string;
  schemaVersion: 1;
  /** Durable job row id, when the message originated from the job store. */
  jobId?: string;
}

export const QueueMessageSchema = z.discriminatedUnion('jobType', [
  z.object({
    jobType: z.literal('process-workflow-job'),
    idempotencyKey: z.string().min(1).max(255),
    payload: WorkflowJobEventSchema,
    enqueuedAt: z.string(),
    schemaVersion: z.literal(1),
    jobId: z.string().optional(),
  }),
  z.object({
    jobType: z.literal('process-slack-alert'),
    idempotencyKey: z.string().min(1).max(255),
    payload: WorkflowJobEventSchema,
    enqueuedAt: z.string(),
    schemaVersion: z.literal(1),
    jobId: z.string().optional(),
  }),
  z.object({
    jobType: z.literal('process-github-sync'),
    idempotencyKey: z.string().min(1).max(255),
    payload: GitHubSyncJobEventSchema,
    enqueuedAt: z.string(),
    schemaVersion: z.literal(1),
    jobId: z.string().optional(),
  }),
]);

/** Deterministic idempotency key: one job per GitHub job + run attempt. */
export function buildWorkflowJobIdempotencyKey(event: {
  githubJobId: number;
  githubRunAttempt: number;
}): string {
  return `gh:job:${event.githubJobId}:run:${event.githubRunAttempt}`;
}

export interface JobDiagnosticResult {
  status:
    | 'diagnosed'
    | 'flakiness_updated'
    | 'skipped'
    | 'quota_exceeded'
    | 'deferred'
    | 'duplicate_ignored';
  signatureHash?: string;
  flakinessScore?: number;
  failureId?: string;
  reportId?: string;
  prComment?: string;
  reason?: string;
  flakinessClassification?: 'deterministic' | 'flaky' | 'infra_transient' | 'insufficient_data';
  deliveryWarning?: string;
}
