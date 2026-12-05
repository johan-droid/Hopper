import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';

const { handleAsNodeRequestMock } = vi.hoisted(() => ({
  handleAsNodeRequestMock: vi.fn(
    async () => new Response(JSON.stringify({ ok: true }), { status: 200 })
  ),
}));

vi.mock('cloudflare:node', () => ({
  handleAsNodeRequest: handleAsNodeRequestMock,
  httpServerHandler: vi.fn(),
}));

import {
  DatabaseExecutor,
  runWithDatabaseExecutor,
  getDatabaseExecutor,
  withTransaction,
  withTenantContext,
} from '../src/db/client.js';
import {
  runWithQueueProducer,
  getActiveQueueProducer,
  publishToCloudflareQueue,
  handleCloudflareQueueBatch,
  type CloudflareQueueProducer,
  type CloudflareQueueMessageLike,
} from '../src/queue/cloudflare-queue.js';
import { InMemoryJobStore, setJobStore } from '../src/queue/job-store.js';
import { InMemoryCoordination, setCoordinationBackend } from '../src/queue/coordination.js';
import { enqueueWorkflowJob } from '../src/queue/ci-queue.js';
import { QueueMessage, WorkflowJobEventData } from '../src/queue/types.js';
import workerHandler, { syncWorkerEnv } from '../src/worker.js';

const sampleEvent: WorkflowJobEventData = {
  installationId: 40404,
  orgLogin: 'cf-org',
  accountType: 'Organization',
  repoFullName: 'cf-org/cf-repo',
  githubRepoId: 404040,
  workflowName: 'CI',
  jobName: 'test',
  stepName: 'vitest',
  githubRunId: 5001,
  githubJobId: 6001,
  githubRunAttempt: 1,
  commitSha: 'b'.repeat(40),
  branch: 'main',
  conclusion: 'success',
};

describe('Cloudflare Worker Database & Queue Adapters', () => {
  let store: InMemoryJobStore;
  const origTransport = process.env.QUEUE_TRANSPORT;

  beforeEach(() => {
    store = new InMemoryJobStore();
    setJobStore(store);
    setCoordinationBackend(new InMemoryCoordination());
    delete process.env.QUEUE_TRANSPORT;
  });

  afterEach(() => {
    setJobStore(null);
    setCoordinationBackend(null);
    if (origTransport === undefined) delete process.env.QUEUE_TRANSPORT;
    else process.env.QUEUE_TRANSPORT = origTransport;
  });

  it('scopes DatabaseExecutor via AsyncLocalStorage and isolates transactions cleanly', async () => {
    const executed: string[] = [];
    const scopedExecutor: DatabaseExecutor = {
      async query(sql) {
        executed.push(sql);
        return { rows: [], rowCount: 0 };
      },
      async withTransaction(fn) {
        executed.push('SCOPED_BEGIN');
        const res = await fn({
          async query<T = any>(sql: string, params?: any[]) {
            executed.push(`${sql} :: ${JSON.stringify(params || [])}`);
            return { rows: [{ ok: true }] as unknown as T[], rowCount: 1 };
          },
        });
        executed.push('SCOPED_COMMIT');
        return res;
      },
    };

    const result = await runWithDatabaseExecutor(scopedExecutor, async () => {
      expect(getDatabaseExecutor()).toBe(scopedExecutor);
      await withTransaction(async (tx) => tx.query('SELECT 1'));
      return withTenantContext('user-123', async (tx) => {
        const res = await tx.query<{ ok: boolean }>('SELECT 2');
        return res.rows[0].ok;
      });
    });

    expect(result).toBe(true);
    expect(executed).toEqual([
      'SCOPED_BEGIN',
      'SELECT 1 :: []',
      'SCOPED_COMMIT',
      'SCOPED_BEGIN',
      'SELECT set_config($1, $2, true) :: ["request.jwt.claim.sub","user-123"]',
      'SELECT 2 :: []',
      'SCOPED_COMMIT',
    ]);
  });

  it('publishes to Cloudflare Queue when CI_EVENTS_QUEUE binding is active', async () => {
    const sent: QueueMessage[] = [];
    const producer: CloudflareQueueProducer = {
      async send(msg) {
        sent.push(msg);
      },
    };

    const res = await runWithQueueProducer(producer, async () => {
      expect(getActiveQueueProducer()).toBe(producer);
      return enqueueWorkflowJob(sampleEvent);
    });

    expect(res.duplicate).toBe(false);
    expect(res.delivery).toBe('cloudflare-queue');
    expect(sent).toHaveLength(1);
    expect(sent[0].idempotencyKey).toBe(res.idempotencyKey);
    expect(sent[0].jobId).toBe(res.jobId);
  });

  it('falls back gracefully to postgres-outbox when QUEUE_TRANSPORT=postgres or publish throws', async () => {
    const failingProducer: CloudflareQueueProducer = {
      async send() {
        throw new Error('queue network blip');
      },
    };

    const fallbackRes = await runWithQueueProducer(failingProducer, () =>
      enqueueWorkflowJob({ ...sampleEvent, githubJobId: 6002 })
    );
    expect(fallbackRes.delivery).toBe('postgres-outbox');

    process.env.QUEUE_TRANSPORT = 'postgres';
    const disabledRes = await runWithQueueProducer(failingProducer, () =>
      enqueueWorkflowJob({ ...sampleEvent, githubJobId: 6003 })
    );
    expect(disabledRes.delivery).toBe('postgres-outbox');
    const pub = await publishToCloudflareQueue({
      jobType: 'process-workflow-job',
      idempotencyKey: 'k',
      payload: sampleEvent,
      enqueuedAt: new Date().toISOString(),
      schemaVersion: 1,
    });
    expect(pub).toEqual({ published: false, reason: 'postgres_outbox_only' });
  });

  it('acknowledges processed batch messages and retries invalid/transient errors cleanly', async () => {
    const enqueued = await enqueueWorkflowJob(sampleEvent);
    const ackMock = vi.fn();
    const retryMock = vi.fn();
    const badAckMock = vi.fn();
    const badRetryMock = vi.fn();

    const validMsg: CloudflareQueueMessageLike<QueueMessage> = {
      id: 'msg-1',
      body: {
        jobType: 'process-workflow-job',
        idempotencyKey: enqueued.idempotencyKey,
        payload: sampleEvent,
        enqueuedAt: new Date().toISOString(),
        schemaVersion: 1,
        jobId: enqueued.jobId,
      },
      ack: ackMock,
      retry: retryMock,
    };

    const invalidMsg: CloudflareQueueMessageLike = {
      id: 'msg-bad',
      body: { invalid: true },
      ack: badAckMock,
      retry: badRetryMock,
    };

    const deps = {
      orgRepo: { upsert: vi.fn(async () => ({ id: 'org-1' })) } as any,
      repoRepo: {
        upsert: vi.fn(async () => ({ id: 'repo-1', default_branch: 'main' })),
        findByGithubRepoId: vi.fn(async () => ({ id: 'repo-1', default_branch: 'main' })),
      } as any,
      workflowFailureRepo: { findByCommitSha: vi.fn(async () => []) } as any,
    };

    const summary = await handleCloudflareQueueBatch(
      { queue: 'hopper-ci-events', messages: [validMsg, invalidMsg] },
      deps
    );

    expect(summary.processed).toBe(2);
    expect(summary.acked).toBe(1);
    expect(summary.retried).toBe(1);
    expect(ackMock).toHaveBeenCalledTimes(1);
    expect(retryMock).not.toHaveBeenCalled();
    expect(badAckMock).not.toHaveBeenCalled();
    expect(badRetryMock).toHaveBeenCalledTimes(1);
  });

  it('syncWorkerEnv copies string bindings and propagates HYPERDRIVE connectionString to DATABASE_URL', () => {
    const prev = process.env.HOPPER_TEST_CF_VAR;
    const prevDb = process.env.DATABASE_URL;
    delete process.env.DATABASE_URL;
    syncWorkerEnv({
      HOPPER_TEST_CF_VAR: 'hello-cf',
      HYPERDRIVE: { connectionString: 'postgresql://user:pass@hyperdrive.local:5432/hopper' },
    });
    expect(process.env.HOPPER_TEST_CF_VAR).toBe('hello-cf');
    expect(process.env.DATABASE_URL).toBe('postgresql://user:pass@hyperdrive.local:5432/hopper');
    if (prev === undefined) delete process.env.HOPPER_TEST_CF_VAR;
    else process.env.HOPPER_TEST_CF_VAR = prev;
    if (prevDb === undefined) delete process.env.DATABASE_URL;
    else process.env.DATABASE_URL = prevDb;
  });

  it('prevents duplicate/raced execution in handleCloudflareQueueBatch via atomic claimById lease', async () => {
    const enqueued = await enqueueWorkflowJob({ ...sampleEvent, githubJobId: 6055 });
    // Simulate Cron Trigger claiming the row first
    const claimed = await store.claim({ workerId: 'cron-1', limit: 1 });
    expect(claimed).toHaveLength(1);

    const busyAck = vi.fn();
    const busyRetry = vi.fn();
    const msg: CloudflareQueueMessageLike<QueueMessage> = {
      id: 'msg-busy',
      body: {
        jobType: 'process-workflow-job',
        idempotencyKey: enqueued.idempotencyKey,
        payload: { ...sampleEvent, githubJobId: 6055 },
        enqueuedAt: new Date().toISOString(),
        schemaVersion: 1,
        jobId: enqueued.jobId,
      },
      ack: busyAck,
      retry: busyRetry,
    };

    const busySummary = await handleCloudflareQueueBatch({ queue: 'hopper-ci-events', messages: [msg] });
    expect(busySummary).toMatchObject({ processed: 1, acked: 0, retried: 1 });
    expect(busyRetry).toHaveBeenCalledWith({ delaySeconds: 10 });
    expect(busyAck).not.toHaveBeenCalled();

    // Once completed in Postgres, redelivered Cloudflare Queue message acks immediately
    await store.complete(enqueued.jobId, { status: 'diagnosed' });
    const termAck = vi.fn();
    const termRetry = vi.fn();
    const termSummary = await handleCloudflareQueueBatch({
      queue: 'hopper-ci-events',
      messages: [{ ...msg, id: 'msg-term', ack: termAck, retry: termRetry }],
    });
    expect(termSummary).toMatchObject({ processed: 1, acked: 1, retried: 0 });
    expect(termAck).toHaveBeenCalledTimes(1);
    expect(termRetry).not.toHaveBeenCalled();
  });

  it('routes /api/* and /auth?code=* to Express while routing static/auth SPA views to ASSETS', async () => {
    const assetsFetch = vi.fn(async () => new Response('<html>SPA</html>', { status: 200 }));
    const env = {
      ASSETS: { fetch: assetsFetch },
      QUEUE_STORE: 'memory',
      COORDINATION_BACKEND: 'memory',
      AI_PROVIDER: 'mock',
    };
    const ctx = { waitUntil: vi.fn(), passThroughOnException: vi.fn() };

    handleAsNodeRequestMock.mockClear();

    await workerHandler.fetch(new Request('https://hopper.example/api/health'), env, ctx);
    await workerHandler.fetch(new Request('https://hopper.example/auth?code=abc&state=xyz'), env, ctx);
    expect(handleAsNodeRequestMock).toHaveBeenCalledTimes(2);
    expect(assetsFetch).not.toHaveBeenCalled();

    await workerHandler.fetch(new Request('https://hopper.example/app/overview'), env, ctx);
    await workerHandler.fetch(new Request('https://hopper.example/auth?token=forged'), env, ctx);
    expect(assetsFetch).toHaveBeenCalledTimes(2);
  });

  it('drains queued jobs on Cloudflare scheduled Cron invocation', async () => {
    await enqueueWorkflowJob({ ...sampleEvent, githubJobId: 6099 });
    const ctx = { waitUntil: vi.fn(), passThroughOnException: vi.fn() };
    await workerHandler.scheduled(
      { cron: '*/5 * * * *', scheduledTime: Date.now() },
      { QUEUE_STORE: 'memory', COORDINATION_BACKEND: 'memory', AI_PROVIDER: 'mock' },
      ctx
    );
    expect(ctx.waitUntil).toHaveBeenCalledTimes(1);
  });
});
