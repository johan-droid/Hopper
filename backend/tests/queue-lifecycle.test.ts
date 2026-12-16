import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { send } from '@vercel/queue';
import * as queueIndex from '../src/queue/index.js';
import {
  getQueueTransportMode,
  publishQueueMessage,
  getQueueTopicName,
} from '../src/queue/transport.js';
import { drainQueue, processQueuedJob, checkQueueHealth } from '../src/queue/consumer.js';
import { InMemoryJobStore, setJobStore } from '../src/queue/job-store.js';
import { enqueueWorkflowJob } from '../src/queue/ci-queue.js';
import {
  InMemoryCoordination,
  setCoordinationBackend,
  acquireDiagnosisLock,
  releaseDiagnosisLock,
} from '../src/queue/coordination.js';
import { WorkflowJobEventData, QueueMessage, CI_EVENTS_TOPIC } from '../src/queue/types.js';
import { sliceFailedStepLog } from '../src/lib/parser/log-slicer.js';
import { computeFailureSignature } from '../src/lib/parser/fingerprinter.js';
import { OrganizationRepository } from '../src/db/repositories/organization.repository.js';
import { RepositoryRepository } from '../src/db/repositories/repository.repository.js';

import { WorkflowFailureRepository } from '../src/db/repositories/workflow-failure.repository.js';

vi.mock('@vercel/queue', () => ({ send: vi.fn() }));
const sendMock = vi.mocked(send);

const runSuffix = Math.floor(Math.random() * 899999 + 100000).toString();

const buildPayload = (overrides: Partial<WorkflowJobEventData> = {}): WorkflowJobEventData => ({
  installationId: 717171,
  orgLogin: `lifecycle-org-${runSuffix}`,
  accountType: 'Organization',
  repoFullName: `lifecycle-org-${runSuffix}/service`,
  githubRepoId: 717171,
  workflowName: 'CI',
  jobName: 'unit-tests',
  stepName: 'vitest run',
  githubRunId: 710001,
  githubJobId: 720001,
  githubRunAttempt: 1,
  commitSha: 'a'.repeat(40),
  branch: 'main',
  conclusion: 'success',
  ...overrides,
});

const offlineDeps = () => {
  const org = { id: `00000000-0000-4000-8000-${runSuffix}000020` };
  const repo = { id: `00000000-0000-4000-8000-${runSuffix}000021`, default_branch: 'main' };
  return {
    orgRepo: { upsert: vi.fn(async () => org) } as unknown as OrganizationRepository,
    repoRepo: {
      upsert: vi.fn(async () => repo),
      findByGithubRepoId: vi.fn(async () => repo),
    } as unknown as RepositoryRepository,
    workflowFailureRepo: {
      findByCommitSha: vi.fn(async () => []),
    } as unknown as WorkflowFailureRepository,
  };
};

describe('queue module re-exports (queue/index.ts)', () => {
  it('exposes the public queue surface', () => {
    expect(typeof queueIndex.getJobStore).toBe('function');
    expect(typeof queueIndex.setJobStore).toBe('function');
    expect(typeof queueIndex.publishQueueMessage).toBe('function');
    expect(typeof queueIndex.enqueueWorkflowJob).toBe('function');
    expect(typeof queueIndex.handleQueueMessage).toBe('function');
    expect(typeof queueIndex.drainQueue).toBe('function');
    expect(typeof queueIndex.setCoordinationBackend).toBe('function');
    expect(typeof queueIndex.buildWorkflowJobIdempotencyKey).toBe('function');
  });
});

describe('queue transport (publishQueueMessage)', () => {
  const originalTransport = process.env.QUEUE_TRANSPORT;
  const originalVercel = process.env.VERCEL;

  afterEach(() => {
    if (originalTransport === undefined) delete process.env.QUEUE_TRANSPORT;
    else process.env.QUEUE_TRANSPORT = originalTransport;
    if (originalVercel === undefined) delete process.env.VERCEL;
    else process.env.VERCEL = originalVercel;
    sendMock.mockReset();
  });

  const message: QueueMessage = {
    jobType: 'process-workflow-job',
    idempotencyKey: `transport-${runSuffix}`,
    payload: buildPayload(),
    enqueuedAt: new Date().toISOString(),
    schemaVersion: 1,
  };

  it('resolves the transport mode from QUEUE_TRANSPORT only', () => {
    // No serverless consumer is registered, so publishing is opt-in and
    // VERCEL=1 alone must not enable it.
    delete process.env.QUEUE_TRANSPORT;
    process.env.VERCEL = '1';
    expect(getQueueTransportMode()).toBe('disabled');

    process.env.QUEUE_TRANSPORT = 'off';
    expect(getQueueTransportMode()).toBe('disabled');
    process.env.QUEUE_TRANSPORT = 'vercel';
    expect(getQueueTransportMode()).toBe('vercel-queue');
    delete process.env.VERCEL;
    expect(getQueueTransportMode()).toBe('vercel-queue');
    expect(getQueueTopicName()).toBe(CI_EVENTS_TOPIC);
  });

  it('skips publishing entirely when the transport is disabled', async () => {
    process.env.QUEUE_TRANSPORT = 'off';
    const result = await publishQueueMessage(message);
    expect(result).toEqual({ published: false, reason: 'transport_disabled' });
    expect(sendMock).not.toHaveBeenCalled();
  });

  it('publishes with the idempotency key when the transport is enabled', async () => {
    process.env.QUEUE_TRANSPORT = 'vercel';
    sendMock.mockResolvedValue({ messageId: 'msg-123' });

    const result = await publishQueueMessage(message);
    expect(result).toEqual({ published: true, messageId: 'msg-123' });
    expect(sendMock).toHaveBeenCalledWith(
      expect.any(String),
      message,
      expect.objectContaining({ idempotencyKey: message.idempotencyKey })
    );
  });

  it('treats a duplicate publish as success', async () => {
    process.env.QUEUE_TRANSPORT = 'vercel';
    sendMock.mockRejectedValue(new Error('Duplicate message rejected by dedup window'));

    const result = await publishQueueMessage(message);
    expect(result).toEqual({ published: true, messageId: null, reason: 'duplicate' });
  });

  it('never throws on a transport failure — the durable row stays the record', async () => {
    process.env.QUEUE_TRANSPORT = 'vercel';
    sendMock.mockRejectedValue(new Error('queue endpoint unreachable'));

    const result = await publishQueueMessage(message);
    expect(result.published).toBe(false);
    expect(result.reason).toBe('queue endpoint unreachable');
  });
});

describe('consumer lifecycle (drainQueue / processQueuedJob / checkQueueHealth)', () => {
  let store: InMemoryJobStore;

  beforeEach(() => {
    store = new InMemoryJobStore();
    setJobStore(store);
    setCoordinationBackend(new InMemoryCoordination());
    sendMock.mockReset();
    process.env.QUEUE_TRANSPORT = 'off';
  });

  afterEach(async () => {
    setCoordinationBackend(null);
    setJobStore(null);
    delete process.env.QUEUE_TRANSPORT;
  });

  it('drainQueue reschedules a deferred job through store.retry without completing it', async () => {
    const payload = buildPayload({
      conclusion: 'failure',
      rawLog: 'AssertionError: expected true to be false',
    });
    await enqueueWorkflowJob(payload);

    // Hold the diagnosis lock the way a sibling matrix job would.
    const repoId = `00000000-0000-4000-8000-${runSuffix}000021`;
    const sliced = sliceFailedStepLog(payload.rawLog || '');
    const signature = computeFailureSignature(
      payload.jobName,
      payload.stepName,
      sliced.detectedTestIdentifier,
      sliced.cleanedSnippet
    );
    const held = await acquireDiagnosisLock(repoId, `${payload.commitSha}:${signature.signatureHash}`);
    expect(held.acquired).toBe(true);

    try {
      const result = await drainQueue({ workerId: 'defer-drain', limit: 5, deps: offlineDeps() });
      expect(result).toEqual({ claimed: 1, completed: 0, failed: 0, deferred: 1 });

      const metrics = await store.metrics();
      expect(metrics.completed).toBe(0);
      // A deferred job is rescheduled via store.retry: status flips to failed
      // with a future available_at and the attempt budget restored.
      expect(metrics.failed).toBe(1);
      const [deferredJob] = [...(store as any).jobs.values()];
      expect(deferredJob.attempts).toBe(0);
      expect(deferredJob.lastError).toMatch(/matrix job is diagnosing/);
    } finally {
      await releaseDiagnosisLock(held.key, held.token);
    }
  });

  it('drainQueue marks a malformed queued payload as failed instead of crashing the batch', async () => {
    await store.enqueue({
      payload: { conclusion: 'catastrophe' } as unknown as WorkflowJobEventData,
      idempotencyKey: `bad-payload-${runSuffix}`,
    });

    const result = await drainQueue({ workerId: 'poison-drain', limit: 5 });
    expect(result).toEqual({ claimed: 1, completed: 0, failed: 1, deferred: 0 });

    const metrics = await store.metrics();
    expect(metrics.failed).toBe(1);
  });

  it('processQueuedJob completes a claimed job with its diagnostic result', async () => {
    const { jobId } = await enqueueWorkflowJob(buildPayload());
    const [claimed] = await store.claim({ workerId: 'explicit-worker', limit: 5 });
    expect(claimed.id).toBe(jobId);

    const outcome = await processQueuedJob(claimed, offlineDeps());
    expect(outcome.duplicate).toBe(false);
    expect(outcome.deferred).toBe(false);

    const metrics = await store.metrics();
    expect(metrics.completed).toBe(1);
  });

  it('processQueuedJob defers and reschedules when the diagnosis lock is held', async () => {
    const payload = buildPayload({
      conclusion: 'failure',
      rawLog: 'TimeoutError: test exceeded 5000ms',
    });
    const { jobId } = await enqueueWorkflowJob(payload);
    const [claimed] = await store.claim({ workerId: 'explicit-defer-worker', limit: 5 });
    expect(claimed.id).toBe(jobId);

    const repoId = `00000000-0000-4000-8000-${runSuffix}000021`;
    const sliced = sliceFailedStepLog(payload.rawLog || '');
    const signature = computeFailureSignature(
      payload.jobName,
      payload.stepName,
      sliced.detectedTestIdentifier,
      sliced.cleanedSnippet
    );
    const held = await acquireDiagnosisLock(repoId, `${payload.commitSha}:${signature.signatureHash}`);

    try {
      const outcome = await processQueuedJob(claimed, offlineDeps());
      expect(outcome.deferred).toBe(true);

      const metrics = await store.metrics();
      expect(metrics.completed).toBe(0);
      // Rescheduled through store.retry: attempt budget restored, reason kept.
      expect(metrics.failed).toBe(1);
      const [deferredJob] = [...(store as any).jobs.values()];
      expect(deferredJob.attempts).toBe(0);
      expect(deferredJob.lastError).toMatch(/matrix job is diagnosing/);
    } finally {
      await releaseDiagnosisLock(held.key, held.token);
    }
  });

  it('checkQueueHealth reports metrics for a healthy store', async () => {
    const health = await checkQueueHealth();
    expect(health.isHealthy).toBe(true);
    expect(health.backend).toMatch(/memory|postgres/);
    expect(health.metrics).toBeTypeOf('object');
    expect(typeof health.deadLetters).toBe('number');
  });

  it('checkQueueHealth degrades gracefully when the store is broken', async () => {
    setJobStore({
      metrics: async () => {
        throw new Error('connection pool exhausted');
      },
    } as never);

    const health = await checkQueueHealth();
    expect(health.isHealthy).toBe(false);
    expect(health.backend).toBe('postgres');
    expect(health.error).toBe('connection pool exhausted');
  });
});
