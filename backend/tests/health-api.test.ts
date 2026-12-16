import { describe, it, expect, beforeAll, afterAll, afterEach, vi } from 'vitest';
import * as dbClient from '../src/db/client.js';
import * as coordination from '../src/queue/coordination.js';
import * as consumer from '../src/queue/consumer.js';
import { createServer } from '../src/server/index.js';

describe('/api/health dependency matrix', () => {
  let server: ReturnType<ReturnType<typeof createServer>['listen']>;
  let port: number;

  beforeAll(async () => {
    const app = createServer();
    server = app.listen(0);
    await new Promise<void>((resolve) => server.once('listening', () => resolve()));
    const addr = server.address();
    port = typeof addr === 'object' && addr ? addr.port : 0;
  });

  afterAll(async () => {
    if (server) {
      await new Promise<void>((resolve) => server.close(() => resolve()));
    }
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  const cases: Array<{ db: boolean; coord: boolean; queue: boolean }> = [
    { db: true, coord: true, queue: true },
    { db: true, coord: true, queue: false },
    { db: true, coord: false, queue: true },
    { db: false, coord: true, queue: true },
    { db: true, coord: false, queue: false },
    { db: false, coord: true, queue: false },
    { db: false, coord: false, queue: true },
    { db: false, coord: false, queue: false },
  ];

  for (const c of cases) {
    it(`reports ${c.db && c.coord && c.queue ? 'healthy' : 'degraded'} when db=${c.db}, coord=${c.coord}, queue=${c.queue}`, async () => {
      vi.spyOn(dbClient, 'checkDatabaseHealth').mockResolvedValue({
        isHealthy: c.db,
        latencyMs: 1,
        error: c.db ? undefined : 'db down',
      });
      vi.spyOn(coordination, 'checkCoordinationHealth').mockResolvedValue({
        isHealthy: c.coord,
        backend: 'postgres',
        latencyMs: 1,
        error: c.coord ? undefined : 'coord down',
      });
      vi.spyOn(consumer, 'checkQueueHealth').mockResolvedValue({
        isHealthy: c.queue,
        backend: 'postgres',
        error: c.queue ? undefined : 'queue down',
      });

      const res = await fetch(`http://127.0.0.1:${port}/api/health`);
      expect(res.status).toBe(200);
      const body = (await res.json()) as any;
      const expectedAllHealthy = c.db && c.coord && c.queue;
      expect(body.status).toBe(expectedAllHealthy ? 'healthy' : 'degraded');
      expect(body.dependencies.database.status).toBe(c.db ? 'healthy' : 'degraded');
      expect(body.dependencies.coordination.status).toBe(c.coord ? 'healthy' : 'degraded');
      expect(body.dependencies.queue.status).toBe(c.queue ? 'healthy' : 'degraded');

      if (!expectedAllHealthy) {
        expect(res.headers.get('cache-control')).toBe('no-store');
      }
    });
  }
});
