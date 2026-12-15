import { describe, it, expect, beforeEach, afterEach, afterAll } from 'vitest';
import {
  runWorkerOnce,
  startWorkers,
  stopWorkers,
  isWorkerRunning,
  isWorkerStopped,
} from '../src/workers/index.js';
import { InMemoryJobStore, setJobStore } from '../src/queue/job-store.js';
import { enqueueWorkflowJob } from '../src/queue/ci-queue.js';
import { WorkflowJobEventData } from '../src/queue/types.js';

/**
 * Local polling worker: one-shot drain, interval lifecycle (start is
 * idempotent, stop clears the timer), and end-to-end processing of a queued
 * job through the loop. The job store is in-memory so no external queue is
 * touched; the processor's success path runs against the test database.
 */
const runSuffix = Math.floor(Math.random() * 899999 + 100000).toString();

const successPayload = (n: number): WorkflowJobEventData => ({
  installationId: 909090,
  orgLogin: `worker-org-${runSuffix}`,
  accountType: 'Organization',
  repoFullName: `worker-org-${runSuffix}/service`,
  githubRepoId: 909090,
  workflowName: 'CI',
  jobName: 'unit-tests',
  stepName: 'vitest run',
  githubRunId: 920000 + n,
  githubJobId: 930000 + n,
  githubRunAttempt: 1,
  commitSha: 'f'.repeat(40),
  branch: 'main',
  conclusion: 'success',
});

describe('local queue worker (workers/index.ts)', () => {
  let store: InMemoryJobStore;

  beforeEach(() => {
    store = new InMemoryJobStore();
    setJobStore(store);
  });

  afterEach(async () => {
    await stopWorkers();
    setJobStore(null);
  });

  afterAll(async () => {
    await stopWorkers();
  });

  it('runWorkerOnce drains one batch and reports counters', async () => {
    const empty = await runWorkerOnce({ workerId: 'test-worker-empty' });
    expect(empty).toEqual({ claimed: 0, completed: 0, failed: 0, deferred: 0 });

    await enqueueWorkflowJob(successPayload(1));
    const result = await runWorkerOnce({ workerId: 'test-worker-drain' });
    expect(result).toEqual({ claimed: 1, completed: 1, failed: 0, deferred: 0 });
  });

  it('startWorkers is idempotent and the loop processes queued jobs', async () => {
    await enqueueWorkflowJob(successPayload(2));

    startWorkers({ pollIntervalMs: 25, workerId: 'loop-worker' });
    expect(isWorkerRunning()).toBe(true);
    expect(isWorkerStopped()).toBe(false);

    // Second start must not create a second timer or stop the first.
    startWorkers({ pollIntervalMs: 25, workerId: 'loop-worker' });
    expect(isWorkerRunning()).toBe(true);

    const deadline = Date.now() + 5_000;
    let metrics = await store.metrics();
    while ((metrics.completed ?? 0) < 1 && Date.now() < deadline) {
      await new Promise((resolve) => setTimeout(resolve, 25));
      metrics = await store.metrics();
    }
    expect(metrics.completed ?? 0).toBeGreaterThanOrEqual(1);
  });

  it('stopWorkers shuts the loop down and clears the running flags', async () => {
    startWorkers({ pollIntervalMs: 25, workerId: 'stop-worker' });
    expect(isWorkerRunning()).toBe(true);

    await stopWorkers();
    expect(isWorkerRunning()).toBe(false);
    expect(isWorkerStopped()).toBe(true);

    // Idempotent: stopping again is safe.
    await stopWorkers();
    expect(isWorkerRunning()).toBe(false);
  });

  it('stopWorkers awaits an in-flight poll cycle and avoids overlapping ticks', async () => {
    let activeClaims = 0;
    let maxConcurrentClaims = 0;
    const claimGate: { resolve: (() => void) | null } = { resolve: null };

    const slowStore = new InMemoryJobStore();
    const origClaim = slowStore.claim.bind(slowStore);
    slowStore.claim = async (opts) => {
      activeClaims++;
      maxConcurrentClaims = Math.max(maxConcurrentClaims, activeClaims);
      await new Promise<void>((resolve) => {
        claimGate.resolve = resolve;
      });
      activeClaims--;
      return origClaim(opts);
    };
    setJobStore(slowStore);

    startWorkers({ pollIntervalMs: 15, workerId: 'overlap-guard-worker' });
    await new Promise((r) => setTimeout(r, 60));

    // Even after multiple poll intervals, only 1 tick is in flight.
    expect(maxConcurrentClaims).toBe(1);

    let stopResolved = false;
    const stopPromise = stopWorkers().then(() => {
      stopResolved = true;
    });
    await new Promise((r) => setTimeout(r, 20));
    expect(stopResolved).toBe(false);

    // Finish the in-flight claim; stopWorkers should now resolve.
    claimGate.resolve?.();
    await stopPromise;
    expect(stopResolved).toBe(true);
    expect(isWorkerStopped()).toBe(true);
  });
});
