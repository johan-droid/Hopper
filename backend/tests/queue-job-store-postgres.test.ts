import { describe, it, expect, afterAll } from 'vitest';
import { PostgresJobStore } from '../src/queue/job-store.js';
import { WorkflowJobEventData } from '../src/queue/types.js';
import { query } from '../src/db/client.js';

/**
 * Integration tests for the PostgreSQL durable outbox against a real database:
 * claiming, deferred retry, dead-lettering and crash-lock reaping. Rows are
 * namespaced by a per-run idempotency prefix and removed in afterAll.
 */
const runSuffix = Math.floor(Math.random() * 899999 + 100000).toString();
const KEY_PREFIX = `pg-store-test-${runSuffix}`;

const payload = (jobId: number): WorkflowJobEventData => ({
  installationId: 616161,
  orgLogin: 'pg-store-org',
  accountType: 'Organization',
  repoFullName: 'pg-store-org/service',
  githubRepoId: 616161,
  workflowName: 'CI',
  jobName: 'unit-tests',
  stepName: 'vitest run',
  githubRunId: jobId,
  githubJobId: jobId,
  githubRunAttempt: 1,
  commitSha: 'd'.repeat(40),
  branch: 'main',
  conclusion: 'failure',
});

describe('PostgresJobStore (real PostgreSQL outbox)', () => {
  const store = new PostgresJobStore();

  afterAll(async () => {
    await query('DELETE FROM hopper_job_dead_letters WHERE idempotency_key LIKE $1', [`${KEY_PREFIX}%`]);
    await query('DELETE FROM hopper_job_queue WHERE idempotency_key LIKE $1', [`${KEY_PREFIX}%`]);
  });

  it('enqueues idempotently: the same key returns the same job row', async () => {
    const key = `${KEY_PREFIX}-enqueue`;
    const first = await store.enqueue({ idempotencyKey: key, payload: payload(910001) });
    const second = await store.enqueue({ idempotencyKey: key, payload: payload(910001) });

    expect(first.duplicate).toBe(false);
    expect(second.duplicate).toBe(true);
    expect(second.id).toBe(first.id);
  });

  it('claims a job exactly once: a second claim sees it locked in processing', async () => {
    const key = `${KEY_PREFIX}-claim`;
    const { id } = await store.enqueue({ idempotencyKey: key, payload: payload(910002) });

    const [a, b] = await Promise.all([
      store.claim({ workerId: 'worker-a', limit: 100 }),
      store.claim({ workerId: 'worker-b', limit: 100 }),
    ]);
    const claimed = [...a, ...b].filter((job) => job.id === id);
    expect(claimed).toHaveLength(1);
    expect(claimed[0].attempts).toBe(1);

    // Still locked: no other worker can take it before the lock expires.
    const again = await store.claim({ workerId: 'worker-c', limit: 100 });
    expect(again.some((job) => job.id === id)).toBe(false);
  });

  it('schedules a deferred retry without consuming an attempt', async () => {
    const key = `${KEY_PREFIX}-retry`;
    const { id } = await store.enqueue({ idempotencyKey: key, payload: payload(910003) });

    const claimedJob = (await store.claim({ workerId: 'worker-a', limit: 100 })).find((j) => j.id === id);
    expect(claimedJob).toBeDefined();
    expect(claimedJob!.attempts).toBe(1);

    await store.retry(id, 60, 'deferred: diagnosis lock held');

    // Backoff window: not claimable while available_at is in the future…
    const duringBackoff = await store.claim({ workerId: 'worker-a', limit: 100 });
    expect(duringBackoff.some((j) => j.id === id)).toBe(false);

    const row = await query<{ attempts: number; status: string }>(
      'SELECT attempts, status FROM hopper_job_queue WHERE id = $1',
      [id]
    );
    expect(Number(row.rows[0].attempts)).toBe(0);
    expect(row.rows[0].status).toBe('failed');

    // …and claimable again afterwards with the attempt budget intact.
    await query('UPDATE hopper_job_queue SET available_at = NOW() WHERE id = $1', [id]);
    const reclaimed = (await store.claim({ workerId: 'worker-b', limit: 100 })).find((j) => j.id === id);
    expect(reclaimed).toBeDefined();
    expect(reclaimed!.attempts).toBe(1);
  });

  it('moves a job to the dead-letter ledger once attempts are exhausted', async () => {
    const key = `${KEY_PREFIX}-dead`;
    const { id } = await store.enqueue({
      idempotencyKey: key,
      payload: payload(910004),
      maxAttempts: 1,
    });
    const before = await store.deadLetterCount();

    const job = (await store.claim({ workerId: 'worker-a', limit: 100 })).find((j) => j.id === id);
    expect(job).toBeDefined();
    expect(job!.attempts).toBe(1);

    const outcome = await store.fail(id, { error: 'processor crashed' });
    expect(outcome).toEqual({ dead: true, attempts: 1 });

    expect(await store.deadLetterCount()).toBe(before + 1);
    const dead = await query<{ status: string }>('SELECT status FROM hopper_job_queue WHERE id = $1', [id]);
    expect(dead.rows[0].status).toBe('dead');

    // Dead jobs are never claimable again.
    const claimed = await store.claim({ workerId: 'worker-a', limit: 100 });
    expect(claimed.some((j) => j.id === id)).toBe(false);
  });

  it('reaps an expired lock so a crashed consumer cannot lose the job', async () => {
    const key = `${KEY_PREFIX}-reap`;
    const { id } = await store.enqueue({ idempotencyKey: key, payload: payload(910005) });

    const job = (await store.claim({ workerId: 'crashed-worker', limit: 100, lockSeconds: 240 })).find(
      (j) => j.id === id
    );
    expect(job).toBeDefined();

    // Simulate a consumer that died mid-flight: the lock ages out.
    await query('UPDATE hopper_job_queue SET lock_expires_at = NOW() - INTERVAL \'1 minute\' WHERE id = $1', [id]);

    const reaped = await store.reapExpired();
    expect(reaped).toBeGreaterThanOrEqual(1);

    const row = await query<{ status: string; locked_by: string | null }>(
      'SELECT status, locked_by FROM hopper_job_queue WHERE id = $1',
      [id]
    );
    expect(row.rows[0].status).toBe('failed');
    expect(row.rows[0].locked_by).toBeNull();

    // The job is back in the queue for any worker to pick up.
    const reclaimed = (await store.claim({ workerId: 'worker-b', limit: 100 })).find((j) => j.id === id);
    expect(reclaimed).toBeDefined();
    expect(reclaimed!.attempts).toBe(2);
  });

  it('renewLease extends the lock only for the owning worker', async () => {
    const key = `${KEY_PREFIX}-renew`;
    const { id } = await store.enqueue({ idempotencyKey: key, payload: payload(910006) });
    const job = (await store.claim({ workerId: 'renew-owner', limit: 100, lockSeconds: 60 })).find(
      (j) => j.id === id
    );
    expect(job).toBeDefined();

    await query(
      "UPDATE hopper_job_queue SET lock_expires_at = NOW() + INTERVAL '5 seconds' WHERE id = $1",
      [id]
    );
    const before = await query<{ lock_expires_at: Date }>(
      'SELECT lock_expires_at FROM hopper_job_queue WHERE id = $1',
      [id]
    );

    expect(await store.renewLease(id, 'not-owner', 240)).toBe(false);
    expect(await store.renewLease(id, 'renew-owner', 240)).toBe(true);

    const after = await query<{ lock_expires_at: Date }>(
      'SELECT lock_expires_at FROM hopper_job_queue WHERE id = $1',
      [id]
    );
    expect(new Date(after.rows[0].lock_expires_at).getTime()).toBeGreaterThan(
      new Date(before.rows[0].lock_expires_at).getTime() + 60_000
    );
  });

  it('fences completion and failure from a worker whose lease was reclaimed', async () => {
    const key = `${KEY_PREFIX}-fence`;
    const { id } = await store.enqueue({ idempotencyKey: key, payload: payload(910007) });
    await store.claim({ workerId: 'stale-worker', limit: 100, lockSeconds: 60 });
    await query(
      "UPDATE hopper_job_queue SET lock_expires_at = NOW() - INTERVAL '1 minute' WHERE id = $1",
      [id]
    );
    await store.reapExpired();
    const reclaimed = (await store.claim({ workerId: 'new-worker', limit: 100, lockSeconds: 60 })).find(
      (j) => j.id === id
    );
    expect(reclaimed).toBeDefined();

    await store.complete(id, { ok: true }, 'stale-worker');
    const staleFail = await store.fail(id, { error: 'late' }, 'stale-worker');
    expect(staleFail.dead).toBe(false);

    const row = await query<{ status: string; locked_by: string | null }>(
      'SELECT status, locked_by FROM hopper_job_queue WHERE id = $1',
      [id]
    );
    expect(row.rows[0].status).toBe('processing');
    expect(row.rows[0].locked_by).toBe('new-worker');

    await store.complete(id, { ok: true }, 'new-worker');
    const done = await query<{ status: string }>('SELECT status FROM hopper_job_queue WHERE id = $1', [id]);
    expect(done.rows[0].status).toBe('completed');
  });

  it('dead-letters a reaped job whose attempts are exhausted', async () => {
    const key = `${KEY_PREFIX}-reap-dead`;
    const { id } = await store.enqueue({
      idempotencyKey: key,
      payload: payload(910008),
      maxAttempts: 1,
    });
    await store.claim({ workerId: 'crashed-worker', limit: 100, lockSeconds: 60 });
    await query(
      "UPDATE hopper_job_queue SET lock_expires_at = NOW() - INTERVAL '1 minute' WHERE id = $1",
      [id]
    );

    expect(await store.reapExpired()).toBeGreaterThanOrEqual(1);

    const jobRow = await query<{ status: string }>('SELECT status FROM hopper_job_queue WHERE id = $1', [id]);
    expect(jobRow.rows[0].status).toBe('dead');

    const deadRow = await query<{ id: string }>(
      'SELECT id FROM hopper_job_dead_letters WHERE idempotency_key = $1',
      [key]
    );
    expect(deadRow.rows.length).toBeGreaterThanOrEqual(1);
  });
});
