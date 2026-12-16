/**
 * Production queue wiring contract.
 *
 * Hopper's backend is a Vercel container service. A `queue/v2beta` trigger can
 * only be attached to a Serverless Function (`functions`), so Vercel Queues
 * push delivery cannot be registered against this topology. The durable
 * PostgreSQL outbox (`hopper_job_queue`) is therefore the real queue, and the
 * real production consumer is a Vercel schedule that POSTs the CRON_SECRET-gated
 * drain route.
 *
 * Without that schedule nothing ever drains the outbox in production: a webhook
 * is durably persisted, acknowledged with 202, and the failure is never
 * diagnosed. These tests pin the wiring down.
 */

import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import * as fs from 'node:fs';
import * as path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createServer } from '../src/server/index.js';
import { getQueueTransportMode } from '../src/queue/transport.js';

const BACKEND_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const REPO_ROOT = path.resolve(BACKEND_ROOT, '..');
const DRAIN_PATH = '/api/cron/queue-drain';
const CRON_EXPRESSION = /^(\S+\s+){4}\S+$/;

function readVercelJson(): {
  schedules?: Record<string, Record<string, unknown>>;
  crons?: Array<{ path: string }>;
} {
  return JSON.parse(fs.readFileSync(path.join(REPO_ROOT, 'vercel.json'), 'utf8'));
}

describe('Production queue consumer wiring', () => {
  let server: ReturnType<ReturnType<typeof createServer>['listen']>;
  let port: number;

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

  it('schedules the durable outbox drain in vercel.json', () => {
    const { schedules = {} } = readVercelJson();

    const drainSchedules = Object.entries(schedules).filter(
      ([, schedule]) => schedule?.path === DRAIN_PATH
    );

    expect(drainSchedules).toHaveLength(1);
    const [, schedule] = drainSchedules[0];
    expect(schedule.schedule).toMatch(CRON_EXPRESSION);
    // The route accepts any method, but a POST matches the documented default
    // and never depends on Vercel's GET fallback.
    expect(schedule.requestMethod).toBe('POST');
  });

  it('does not double-fire the drain through a legacy crons entry', () => {
    const { crons = [] } = readVercelJson();
    expect(crons.filter((cron) => cron.path === DRAIN_PATH)).toEqual([]);
  });

  it('exposes no unauthenticated queue callback route', async () => {
    // A container service cannot be air-gapped by a queue trigger, so mounting
    // a push callback here would let anyone trigger paid diagnosis work.
    const res = await fetch(`http://127.0.0.1:${port}/api/queue/consume`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ jobType: 'process-workflow-job' }),
    });

    expect(res.status).toBe(404);
  });

  it('leaves push publishing opt-in because no consumer is registered', () => {
    const originalTransport = process.env.QUEUE_TRANSPORT;
    const originalVercel = process.env.VERCEL;

    try {
      delete process.env.QUEUE_TRANSPORT;
      process.env.VERCEL = '1';
      expect(getQueueTransportMode()).toBe('disabled');

      process.env.QUEUE_TRANSPORT = 'vercel';
      expect(getQueueTransportMode()).toBe('vercel-queue');
    } finally {
      if (originalTransport === undefined) delete process.env.QUEUE_TRANSPORT;
      else process.env.QUEUE_TRANSPORT = originalTransport;
      if (originalVercel === undefined) delete process.env.VERCEL;
      else process.env.VERCEL = originalVercel;
    }
  });
});
