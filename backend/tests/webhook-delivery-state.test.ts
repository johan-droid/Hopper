/**
 * Webhook delivery state machine (Task 3).
 *
 * The ingress route used to claim a GitHub delivery id up front and keep the
 * claim even when processing failed (429 rate limit, 503 enqueue, 500 handler
 * error). GitHub's retry carried the same delivery id and was swallowed as
 * `duplicate_ignored`, permanently losing the event.
 *
 * New contract: delivery rows move through
 *   received -> processing -> completed
 *                          -> retryable_failed (replay accepted)
 *                          -> dead_lettered (attempt budget spent)
 * with processing leases so a crashed handler's delivery can be taken over.
 */

import { describe, it, expect, beforeEach, afterEach, afterAll } from 'vitest';
import crypto from 'node:crypto';
import { createApp } from '../src/server/app.js';
import {
  InMemoryCoordination,
  PostgresCoordination,
  setCoordinationBackend,
} from '../src/queue/coordination.js';
import { query } from '../src/db/client.js';

const RUN = Math.floor(Math.random() * 899999 + 100000).toString();
const PG_DELIVERY_PREFIX = `webhook-state-pg-${RUN}-`;

describe('Webhook delivery state machine (in-memory coordination)', () => {
  let coordination: InMemoryCoordination;

  beforeEach(() => {
    coordination = new InMemoryCoordination();
    setCoordinationBackend(coordination);
  });

  afterEach(() => {
    setCoordinationBackend(null);
  });

  it('claims a fresh delivery once and rejects a concurrent in-flight duplicate', async () => {
    const first = await coordination.beginWebhookDelivery('del-1');
    expect(first.accepted).toBe(true);
    expect(first.state).toBe('processing');
    expect(first.attempts).toBe(1);
    expect(first.leaseToken).toBeTruthy();

    const second = await coordination.beginWebhookDelivery('del-1');
    expect(second.accepted).toBe(false);
    expect(second.reason).toBe('in_flight');
    expect(second.state).toBe('processing');
  });

  it('accepts a replay after a retryable failure and lets a rate-limited attempt keep its budget', async () => {
    const first = await coordination.beginWebhookDelivery('del-rate');
    expect(first.attempts).toBe(1);

    // Rate-limited: transient backpressure must not consume the event or its budget.
    await coordination.failWebhookDelivery('del-rate', first.leaseToken!, 'rate_limited', {
      consumeAttempt: false,
    });

    const retry = await coordination.beginWebhookDelivery('del-rate');
    expect(retry.accepted).toBe(true);
    expect(retry.attempts).toBe(1);

    // Enqueue failure consumes one attempt but stays replayable.
    await coordination.failWebhookDelivery('del-rate', retry.leaseToken!, 'db unavailable');
    const afterFailure = await coordination.beginWebhookDelivery('del-rate');
    expect(afterFailure.accepted).toBe(true);
    expect(afterFailure.attempts).toBe(2);
  });

  it('dead-letters a delivery after max attempts and rejects further replays', async () => {
    let claim = await coordination.beginWebhookDelivery('del-dead', { maxAttempts: 2 });
    expect(claim.accepted).toBe(true);
    expect(await coordination.failWebhookDelivery('del-dead', claim.leaseToken!, 'boom', { maxAttempts: 2 })).toBe(
      'retryable_failed'
    );

    claim = await coordination.beginWebhookDelivery('del-dead', { maxAttempts: 2 });
    expect(claim.accepted).toBe(true);
    expect(claim.attempts).toBe(2);
    expect(await coordination.failWebhookDelivery('del-dead', claim.leaseToken!, 'boom', { maxAttempts: 2 })).toBe(
      'dead_lettered'
    );

    const replay = await coordination.beginWebhookDelivery('del-dead', { maxAttempts: 2 });
    expect(replay.accepted).toBe(false);
    expect(replay.state).toBe('dead_lettered');
  });

  it('rejects completions carrying a stale lease token', async () => {
    const first = await coordination.beginWebhookDelivery('del-stale');
    expect(await coordination.completeWebhookDelivery('del-stale', 'wrong-token')).toBe(false);
    expect(await coordination.completeWebhookDelivery('del-stale', first.leaseToken!)).toBe(true);

    const replay = await coordination.beginWebhookDelivery('del-stale');
    expect(replay.accepted).toBe(false);
    expect(replay.state).toBe('completed');
  });

  it('lets a new attempt take over after the processing lease expires', async () => {
    const crashed = await coordination.beginWebhookDelivery('del-lease', { leaseSeconds: 1 });
    expect(crashed.accepted).toBe(true);
    // Simulate the lease ageing out without waiting on wall-clock time.
    (coordination as any).deliveries.get('del-lease').leaseExpiresAt = Date.now() - 1000;

    const takeover = await coordination.beginWebhookDelivery('del-lease');
    expect(takeover.accepted).toBe(true);
    expect(takeover.attempts).toBe(2);
    // The crashed handler can no longer complete the delivery with its old token.
    expect(await coordination.completeWebhookDelivery('del-lease', crashed.leaseToken!)).toBe(false);
  });
});

describe('Webhook delivery state machine (PostgreSQL)', () => {
  const coordination = new PostgresCoordination();

  afterAll(async () => {
    await query('DELETE FROM hopper_webhook_deliveries WHERE delivery_id LIKE $1', [`${PG_DELIVERY_PREFIX}%`]);
  });

  it('claims atomically and reports concurrent duplicates as in flight', async () => {
    const id = `${PG_DELIVERY_PREFIX}claim`;
    const [a, b] = await Promise.all([
      coordination.beginWebhookDelivery(id),
      coordination.beginWebhookDelivery(id),
    ]);

    const accepted = [a, b].filter((c) => c.accepted);
    const rejected = [a, b].filter((c) => !c.accepted);
    expect(accepted).toHaveLength(1);
    expect(accepted[0].leaseToken).toBeTruthy();
    expect(rejected).toHaveLength(1);
    expect(rejected[0].reason).toBe('in_flight');
  });

  it('moves retryable failures back to claimable and marks exhausted deliveries dead-lettered', async () => {
    const id = `${PG_DELIVERY_PREFIX}retry`;
    const first = await coordination.beginWebhookDelivery(id, { maxAttempts: 2 });
    expect(first.accepted).toBe(true);

    // Rate-limit failure does not consume the attempt budget.
    expect(
      await coordination.failWebhookDelivery(id, first.leaseToken!, 'rate limited', { consumeAttempt: false })
    ).toBe('retryable_failed');

    const second = await coordination.beginWebhookDelivery(id, { maxAttempts: 2 });
    expect(second.accepted).toBe(true);
    expect(second.attempts).toBe(1);

    expect(await coordination.failWebhookDelivery(id, second.leaseToken!, 'enqueue failed', { maxAttempts: 2 })).toBe(
      'retryable_failed'
    );

    const third = await coordination.beginWebhookDelivery(id, { maxAttempts: 2 });
    expect(third.accepted).toBe(true);
    expect(third.attempts).toBe(2);
    expect(await coordination.failWebhookDelivery(id, third.leaseToken!, 'enqueue failed', { maxAttempts: 2 })).toBe(
      'dead_lettered'
    );

    const afterDead = await coordination.beginWebhookDelivery(id, { maxAttempts: 2 });
    expect(afterDead.accepted).toBe(false);
    expect(afterDead.state).toBe('dead_lettered');

    const row = await query<{ state: string; last_error: string | null; lease_token: string | null }>(
      'SELECT state, last_error, lease_token FROM hopper_webhook_deliveries WHERE delivery_id = $1',
      [id]
    );
    expect(row.rows[0].state).toBe('dead_lettered');
    expect(row.rows[0].last_error).toBe('enqueue failed');
    expect(row.rows[0].lease_token).toBeNull();
  });

  it('rejects a completion with a stale lease and completes once with the live lease', async () => {
    const id = `${PG_DELIVERY_PREFIX}complete`;
    const claim = await coordination.beginWebhookDelivery(id);
    expect(await coordination.completeWebhookDelivery(id, 'stale-token')).toBe(false);
    expect(await coordination.completeWebhookDelivery(id, claim.leaseToken!)).toBe(true);

    const replay = await coordination.beginWebhookDelivery(id);
    expect(replay.accepted).toBe(false);
    expect(replay.state).toBe('completed');
  });

  it('allows a takeover after a crashed consumer lease expires', async () => {
    const id = `${PG_DELIVERY_PREFIX}lease`;
    const crashed = await coordination.beginWebhookDelivery(id, { leaseSeconds: 60 });
    expect(crashed.accepted).toBe(true);

    await query(
      "UPDATE hopper_webhook_deliveries SET lease_expires_at = NOW() - INTERVAL '1 minute' WHERE delivery_id = $1",
      [id]
    );

    const takeover = await coordination.beginWebhookDelivery(id);
    expect(takeover.accepted).toBe(true);
    expect(takeover.attempts).toBe(2);
    expect(await coordination.completeWebhookDelivery(id, crashed.leaseToken!)).toBe(false);
    expect(await coordination.completeWebhookDelivery(id, takeover.leaseToken!)).toBe(true);
  });

  it('dead-letters an expired processing lease whose attempt budget is spent', async () => {
    const id = `${PG_DELIVERY_PREFIX}expired-budget`;
    const claim = await coordination.beginWebhookDelivery(id, { leaseSeconds: 60, maxAttempts: 1 });
    expect(claim.accepted).toBe(true);

    await query(
      "UPDATE hopper_webhook_deliveries SET lease_expires_at = NOW() - INTERVAL '1 minute' WHERE delivery_id = $1",
      [id]
    );

    const replay = await coordination.beginWebhookDelivery(id, { maxAttempts: 1 });
    expect(replay.accepted).toBe(false);
    expect(replay.state).toBe('dead_lettered');

    const row = await query<{ state: string; lease_token: string | null }>(
      'SELECT state, lease_token FROM hopper_webhook_deliveries WHERE delivery_id = $1',
      [id]
    );
    expect(row.rows[0].state).toBe('dead_lettered');
    expect(row.rows[0].lease_token).toBeNull();
  });
});

describe('Webhook route replay safety', () => {
  const secret = 'webhook_state_test_secret_123456';
  const originalSecret = process.env.GITHUB_APP_WEBHOOK_SECRET;
  let server: ReturnType<ReturnType<typeof createApp>['listen']>;
  let port: number;

  class FirstCallRateLimited extends InMemoryCoordination {
    private rateCalls = 0;
    override async checkTenantRateLimit(tenantKey: string, maxRequests?: number, windowSeconds?: number) {
      this.rateCalls += 1;
      if (this.rateCalls === 1) return { allowed: false, remaining: 0 };
      return super.checkTenantRateLimit(tenantKey, maxRequests, windowSeconds);
    }
  }

  beforeEach(async () => {
    process.env.GITHUB_APP_WEBHOOK_SECRET = secret;
    const app = createApp();
    server = app.listen(0, '127.0.0.1');
    await new Promise<void>((resolve) => server.once('listening', () => resolve()));
    const address = server.address();
    port = typeof address === 'object' && address ? address.port : 0;
  });

  afterEach(async () => {
    setCoordinationBackend(null);
    if (originalSecret === undefined) delete process.env.GITHUB_APP_WEBHOOK_SECRET;
    else process.env.GITHUB_APP_WEBHOOK_SECRET = originalSecret;
    if (server) await new Promise<void>((resolve) => server.close(() => resolve()));
  });

  const signedPost = (deliveryId: string, jobId: number) => {
    const payload = JSON.stringify({
      action: 'completed',
      workflow_job: {
        id: jobId,
        run_id: jobId + 1,
        run_attempt: 1,
        conclusion: 'failure',
        name: 'unit-tests',
        head_sha: 'c'.repeat(40),
        head_branch: 'main',
        html_url: `https://github.com/acme-webhook/repo/actions/runs/${jobId}`,
      },
      organization: { login: 'acme-webhook' },
      repository: { id: 424242, full_name: 'acme-webhook/repo' },
      installation: { id: 515151 },
      sender: { login: 'octocat' },
    });
    const signature = crypto.createHmac('sha256', secret).update(payload).digest('hex');
    return fetch(`http://127.0.0.1:${port}/api/webhooks/github`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-github-event': 'workflow_job',
        'x-github-delivery': deliveryId,
        'x-hub-signature-256': `sha256=${signature}`,
      },
      body: payload,
    });
  };

  it('accepts the GitHub retry after a rate-limit rejection instead of swallowing it as duplicate', async () => {
    const coordination = new FirstCallRateLimited();
    setCoordinationBackend(coordination);
    const deliveryId = `route-rate-${RUN}`;
    const jobId = 880000000 + Number(RUN);

    try {
      const first = await signedPost(deliveryId, jobId);
      expect(first.status).toBe(429);

      // The retry must be processed, not answered with duplicate_ignored.
      const retry = await signedPost(deliveryId, jobId);
      expect(retry.status).toBe(202);
      const body = (await retry.json()) as { status?: string };
      expect(body.status).toBe('queued');

      // The delivery is now completed: another replay is ignored.
      const replay = await signedPost(deliveryId, jobId);
      expect(replay.status).toBe(200);
      expect(((await replay.json()) as { status?: string }).status).toBe('duplicate_ignored');
    } finally {
      await query('DELETE FROM hopper_job_queue WHERE idempotency_key = $1', [`gh:job:${jobId}:run:1`]);
    }
  });

  it('rejects an in-flight duplicate without enqueueing a second job', async () => {
    const coordination = new InMemoryCoordination();
    setCoordinationBackend(coordination);
    const deliveryId = `route-inflight-${RUN}`;
    await coordination.beginWebhookDelivery(deliveryId);

    const res = await signedPost(deliveryId, 880000000 + Number(RUN) + 1);
    expect(res.status).toBe(202);
    expect(await res.json()).toEqual({ status: 'duplicate_in_progress', state: 'processing' });
  });

  it('rejects replays of a dead-lettered delivery', async () => {
    const coordination = new InMemoryCoordination();
    setCoordinationBackend(coordination);
    const deliveryId = `route-dead-${RUN}`;

    const claim = await coordination.beginWebhookDelivery(deliveryId, { maxAttempts: 1 });
    expect(claim.accepted).toBe(true);
    await coordination.failWebhookDelivery(deliveryId, claim.leaseToken!, 'exhausted', { maxAttempts: 1 });

    const res = await signedPost(deliveryId, 880000000 + Number(RUN) + 2);
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ status: 'duplicate_ignored', state: 'dead_lettered' });
  });
});
