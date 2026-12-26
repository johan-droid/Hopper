import { describe, it, expect, beforeAll, afterAll, afterEach } from 'vitest';
import { createServer } from '../src/server/index.js';

/**
 * Cron drain API contract: the endpoint must refuse to run without a
 * configured secret, refuse a wrong bearer token, and report queue metrics
 * when authorized. The drain itself runs against the configured job store
 * (memory in CI, PostgreSQL locally) over an empty or test-namespaced queue.
 */
describe('Cron API (/api/cron/queue-drain)', () => {
  let server: any;
  let port: number;
  const originalSecret = process.env.CRON_SECRET;

  beforeAll(async () => {
    const app = createServer();
    server = app.listen(0);
    await new Promise<void>((resolve) => server.once('listening', () => resolve()));
    const address = server.address();
    port = typeof address === 'object' && address ? address.port : 0;
  });

  afterAll(async () => {
    if (server) {
      await new Promise<void>((resolve) => server.close(() => resolve()));
    }
  });

  afterEach(() => {
    if (originalSecret === undefined) {
      delete process.env.CRON_SECRET;
    } else {
      process.env.CRON_SECRET = originalSecret;
    }
  });

  const drainUrl = () => `http://127.0.0.1:${port}/api/cron/queue-drain`;

  it('returns 503 when CRON_SECRET is not configured', async () => {
    delete process.env.CRON_SECRET;
    const res = await fetch(drainUrl());
    expect(res.status).toBe(503);
    const body = (await res.json()) as {
      success: boolean;
      requestId: string;
      error: { code: string; message: string };
    };
    expect(body.success).toBe(false);
    expect(body.requestId).toBeTruthy();
    expect(body.error.code).toBe('CRON_NOT_CONFIGURED');
    expect(body.error.message).toMatch(/CRON_SECRET is not configured/);
  });

  it('returns 401 for a missing or wrong bearer token', async () => {
    process.env.CRON_SECRET = 'cron-secret-for-test';

    const noAuth = await fetch(drainUrl());
    expect(noAuth.status).toBe(401);
    const noAuthBody = (await noAuth.json()) as {
      success: boolean;
      requestId: string;
      error: { code: string; message: string };
    };
    expect(noAuthBody.success).toBe(false);
    expect(noAuthBody.error.code).toBe('UNAUTHORIZED');
    expect(noAuthBody.error.message).toBe('Unauthorized');

    const wrongAuth = await fetch(drainUrl(), { headers: { Authorization: 'Bearer not-the-secret' } });
    expect(wrongAuth.status).toBe(401);
    const body = (await wrongAuth.json()) as {
      success: boolean;
      requestId: string;
      error: { code: string; message: string };
    };
    expect(body.success).toBe(false);
    expect(body.requestId).toBeTruthy();
    expect(body.error.code).toBe('UNAUTHORIZED');
    expect(body.error.message).toBe('Unauthorized');
  });

  it('drains the queue and reports metrics for a valid token', async () => {
    process.env.CRON_SECRET = 'cron-secret-for-test';

    const res = await fetch(drainUrl(), {
      headers: { Authorization: 'Bearer cron-secret-for-test' },
    });
    expect(res.status).toBe(200);
    const body = (await res.json()) as Record<string, unknown>;
    expect(body.ok).toBe(true);
    expect(typeof body.reaped).toBe('number');
    expect(typeof body.claimed).toBe('number');
    expect(typeof body.completed).toBe('number');
    expect(typeof body.failed).toBe('number');
    expect(typeof body.deferred).toBe('number');
    expect(typeof body.pruned).toBe('number');
    expect(body.retentionPruned).toBeTypeOf('object');
    expect(body.extendedRetentionPruned).toEqual(
      expect.objectContaining({
        deletedGithubAudit: expect.any(Number),
        deletedDeadLetters: expect.any(Number),
        deletedRateLimits: expect.any(Number),
      })
    );
    expect(body.metrics).toBeTypeOf('object');
    expect(typeof body.deadLetters).toBe('number');
  });
});
