import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { ZodError } from 'zod';
import {
  handleQueueMessage,
  drainQueue,
  scheduleImmediateDrain,
  waitForImmediateDrain,
} from '../src/queue/consumer.js';
import {
  InMemoryCoordination,
  setCoordinationBackend,
  claimProcessedEvent,
  acquireDiagnosisLock,
  releaseDiagnosisLock,
} from '../src/queue/coordination.js';
import { InMemoryJobStore, setJobStore } from '../src/queue/job-store.js';
import { enqueueSlackAlertJob } from '../src/queue/ci-queue.js';
import { WorkflowJobEventData, QueueMessage } from '../src/queue/types.js';
import { sliceFailedStepLog } from '../src/lib/parser/log-slicer.js';
import { computeFailureSignature } from '../src/lib/parser/fingerprinter.js';
import { OrganizationRepository } from '../src/db/repositories/organization.repository.js';
import { RepositoryRepository } from '../src/db/repositories/repository.repository.js';
import { FailureSignatureRepository } from '../src/db/repositories/failure-signature.repository.js';
import { WorkflowFailureRepository } from '../src/db/repositories/workflow-failure.repository.js';

/**
 * Consumer contract tests for handleQueueMessage: duplicate suppression,
 * deferred rescheduling, claim release on failure, and poison rejection.
 * Coordination runs in-memory so the assertions are deterministic; the
 * processor's success path is exercised with injected repositories so no
 * diagnosis or database write is needed.
 */
const runSuffix = Math.floor(Math.random() * 899999 + 100000).toString();

const buildPayload = (overrides: Partial<WorkflowJobEventData> = {}): WorkflowJobEventData => ({
  installationId: 515151,
  orgLogin: `consumer-org-${runSuffix}`,
  accountType: 'Organization',
  repoFullName: `consumer-org-${runSuffix}/service`,
  githubRepoId: 424242,
  workflowName: 'CI',
  jobName: 'unit-tests',
  stepName: 'vitest run',
  githubRunId: 700001,
  githubJobId: 800001,
  githubRunAttempt: 1,
  commitSha: 'c'.repeat(40),
  branch: 'main',
  conclusion: 'success',
  ...overrides,
});

const buildMessage = (idempotencyKey: string, payload: WorkflowJobEventData): QueueMessage => ({
  jobType: 'process-workflow-job',
  idempotencyKey,
  payload,
  enqueuedAt: new Date().toISOString(),
  schemaVersion: 1,
});

/** Minimal repositories so the success path runs without touching Postgres. */
const offlineDeps = () => {
  const org = {
    id: `00000000-0000-4000-8000-${runSuffix}000010`,
    github_account_login: `consumer-org-${runSuffix}`,
  };
  const repo = {
    id: `00000000-0000-4000-8000-${runSuffix}000011`,
    default_branch: 'main',
  };
  return {
    orgRepo: {
      upsert: vi.fn(async () => org),
    } as unknown as OrganizationRepository,
    repoRepo: {
      upsert: vi.fn(async () => repo),
      findByGithubRepoId: vi.fn(async () => repo),
    } as unknown as RepositoryRepository,
    workflowFailureRepo: {
      findByCommitSha: vi.fn(async () => []),
    } as unknown as WorkflowFailureRepository,
  };
};

describe('Queue consumer (handleQueueMessage)', () => {
  beforeEach(() => {
    setCoordinationBackend(new InMemoryCoordination());
  });

  afterEach(() => {
    setCoordinationBackend(null);
    setJobStore(null);
  });

  it('ignores a duplicate delivery of an already-handled event', async () => {
    const key = `consumer-dup-${runSuffix}`;
    const message = buildMessage(key, buildPayload());

    const first = await handleQueueMessage(message, { deps: offlineDeps() });
    expect(first.duplicate).toBe(false);
    expect(first.result.status).not.toBe('duplicate_ignored');

    const second = await handleQueueMessage(message, { deps: offlineDeps() });
    expect(second.duplicate).toBe(true);
    expect(second.result.status).toBe('duplicate_ignored');
    expect(second.result.reason).toBe('Event already handled');
  });

  it('defers on diagnosis-lock contention and releases the claim so the retry can run', async () => {
    const key = `consumer-deferred-${runSuffix}`;
    const payload = buildPayload({ conclusion: 'failure', rawLog: 'AssertionError: expected true to be false' });
    const message = buildMessage(key, payload);

    // Freeze the exact fingerprint the processor will compute, then hold the
    // lock as a sibling matrix job would. The processor resolves the repo id
    // through the injected repoRepo, so mirror that exact id here.
    const repoId = `00000000-0000-4000-8000-${runSuffix}000011`;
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
      const first = await handleQueueMessage(message, { deps: offlineDeps() });
      expect(first.deferred).toBe(true);
      expect(first.duplicate).toBe(false);
      expect(first.result.status).toBe('deferred');

      // The deferred attempt must have released its idempotency claim:
      // otherwise the retry below would be swallowed as a duplicate.
      const retry = await handleQueueMessage(message, { deps: offlineDeps() });
      expect(retry.duplicate).toBe(false);
      expect(retry.deferred).toBe(true);
    } finally {
      await releaseDiagnosisLock(held.key, held.token);
    }
  });

  it('releases the idempotency claim when processing throws so the retry is allowed', async () => {
    const key = `consumer-throw-${runSuffix}`;
    const message = buildMessage(key, buildPayload());

    const failingDeps = {
      ...offlineDeps(),
      orgRepo: {
        upsert: vi.fn(async () => {
          throw new Error('simulated database outage');
        }),
      } as unknown as OrganizationRepository,
    };

    await expect(handleQueueMessage(message, { deps: failingDeps })).rejects.toThrow(
      'simulated database outage'
    );

    // The claim was released in the catch path: a retry may claim the event
    // again instead of being dropped as a duplicate.
    expect(await claimProcessedEvent(key)).toBe(true);
  });

  it('rejects a malformed payload as a poison message before claiming anything', async () => {
    const poison = {
      jobType: 'process-workflow-job',
      idempotencyKey: `consumer-poison-${runSuffix}`,
      payload: { conclusion: 'catastrophe' },
      enqueuedAt: new Date().toISOString(),
      schemaVersion: 1,
    };

    await expect(handleQueueMessage(poison)).rejects.toThrow(ZodError);

    // A missing payload fails the same way — validation precedes any claim.
    await expect(
      handleQueueMessage({ jobType: 'process-workflow-job', idempotencyKey: 'x', schemaVersion: 1 })
    ).rejects.toThrow(ZodError);
  });

  it('dispatches a queued process-slack-alert payload to the Slack processor', async () => {
    setJobStore(new InMemoryJobStore());

    // The Slack processor records the failure signature through this repo —
    // observing the call proves the payload reached processSlackAlert.
    const failureSigRepo = {
      findByHash: vi.fn(async () => null),
      upsert: vi.fn(async (input: Record<string, unknown>) => ({ id: 'sig-slack-1', ...input })),
    } as unknown as FailureSignatureRepository;

    const payload = buildPayload({
      conclusion: 'failure',
      rawLog: 'AssertionError: expected true to be false',
    });

    const enqueued = await enqueueSlackAlertJob(payload);
    expect(enqueued.duplicate).toBe(false);
    expect(enqueued.idempotencyKey.startsWith('slack:')).toBe(true);

    const drained = await drainQueue({
      workerId: 'slack-dispatch-worker',
      limit: 10,
      deps: { ...offlineDeps(), failureSigRepo },
    });

    expect(drained).toEqual({ claimed: 1, completed: 1, failed: 0, deferred: 0 });
    expect(failureSigRepo.upsert).toHaveBeenCalledTimes(1);
    expect(failureSigRepo.upsert).toHaveBeenCalledWith(
      expect.objectContaining({ signatureHash: expect.any(String) })
    );

    // Redelivery of the same alert job is suppressed by the idempotency claim.
    const duplicate = await enqueueSlackAlertJob(payload);
    expect(duplicate.duplicate).toBe(true);
  });
});

describe('scheduleImmediateDrain', () => {
  it('stays disabled by default in NODE_ENV=test so tests control claiming', () => {
    const drainFn = vi.fn(async () => ({ claimed: 0, completed: 0, failed: 0, deferred: 0 }));
    const started = scheduleImmediateDrain('test-default', { drainFn });
    expect(started).toBe(false);
    expect(drainFn).not.toHaveBeenCalled();
  });

  it('coalesces concurrent triggers into one active drain plus a single follow-up pass', async () => {
    let releaseFirst: () => void = () => undefined;
    const drainFn = vi.fn(async () => {
      if (drainFn.mock.calls.length === 1) {
        await new Promise<void>((resolve) => {
          releaseFirst = resolve;
        });
      }
      return { claimed: 1, completed: 1, failed: 0, deferred: 0 };
    });

    const first = scheduleImmediateDrain('burst', { force: true, drainFn, limit: 2 });
    expect(first).toBe(true);

    // Let setImmediate start the first drain pass, then trigger two more while it is in flight.
    await new Promise<void>((resolve) => setImmediate(resolve));
    expect(drainFn).toHaveBeenCalledTimes(1);

    const second = scheduleImmediateDrain('burst', { force: true, drainFn, limit: 2 });
    const third = scheduleImmediateDrain('burst', { force: true, drainFn, limit: 2 });
    expect(second).toBe(false);
    expect(third).toBe(false);

    releaseFirst();
    await waitForImmediateDrain();

    // All overlapping calls coalesced into exactly 1 initial pass + 1 follow-up pass.
    expect(drainFn).toHaveBeenCalledTimes(2);
    expect(drainFn).toHaveBeenCalledWith(
      expect.objectContaining({ limit: 2, lockSeconds: 240 })
    );
  });

  it('contains drain errors without throwing or wedging future drains', async () => {
    const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const failing = vi.fn(async () => {
      throw new Error('database momentarily unreachable');
    });

    expect(scheduleImmediateDrain('err-case', { force: true, drainFn: failing })).toBe(true);
    await waitForImmediateDrain();
    expect(failing).toHaveBeenCalledTimes(1);
    expect(warnSpy).toHaveBeenCalledTimes(1);

    const succeeding = vi.fn(async () => ({ claimed: 1, completed: 1, failed: 0, deferred: 0 }));
    expect(scheduleImmediateDrain('recovery', { force: true, drainFn: succeeding })).toBe(true);
    await waitForImmediateDrain();
    expect(succeeding).toHaveBeenCalledTimes(1);
    warnSpy.mockRestore();
  });
});
