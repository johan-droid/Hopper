/**
 * Ad-hoc diagnosis spends AI budget, so it must not be reachable anonymously.
 * Regression guard for the pre-0016 behaviour where the route was public.
 */
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { createServer } from '../src/server/index.js';

describe('POST /api/diagnose/adhoc', () => {
  let server: any;
  let port: number;

  beforeAll(async () => {
    server = createServer().listen(0);
    await new Promise<void>((resolve) => server.once('listening', () => resolve()));
    const address = server.address();
    port = typeof address === 'object' && address ? address.port : 0;
  });

  afterAll(async () => {
    await new Promise<void>((resolve) => server.close(() => resolve()));
  });

  it('rejects anonymous callers with the standard error envelope', async () => {
    const res = await fetch(`http://127.0.0.1:${port}/api/diagnose/adhoc`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ rawLog: 'FAIL src/a.spec.ts\nError: boom' }),
    });

    expect(res.status).toBe(401);
    const body = (await res.json()) as any;
    expect(body.success).toBe(false);
    expect(body.error.code).toBe('UNAUTHORIZED');
    expect(body.requestId).toBeDefined();
  });
});
