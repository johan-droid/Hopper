import { describe, it, expect, beforeAll, afterAll, afterEach } from 'vitest';
import { createServer } from '../src/server/index.js';

/**
 * Operational metrics contract: fails closed without a configured token,
 * rejects invalid bearers, and returns real process/queue/database telemetry
 * with proposed (not measured) SLO targets when authorized.
 */
describe('Metrics API (/api/metrics)', () => {
  let server: any;
  let port: number;
  const originalCronSecret = process.env.CRON_SECRET;
  const originalMetricsToken = process.env.METRICS_TOKEN;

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
    if (originalCronSecret === undefined) delete process.env.CRON_SECRET;
    else process.env.CRON_SECRET = originalCronSecret;
    if (originalMetricsToken === undefined) delete process.env.METRICS_TOKEN;
    else process.env.METRICS_TOKEN = originalMetricsToken;
  });

  const metricsUrl = () => `http://127.0.0.1:${port}/api/metrics`;

  it('returns 503 when no metrics token or cron secret is configured', async () => {
    delete process.env.CRON_SECRET;
    delete process.env.METRICS_TOKEN;
    const res = await fetch(metricsUrl());
    expect(res.status).toBe(503);
    const body = (await res.json()) as any;
    expect(body.success).toBe(false);
    expect(body.error.code).toBe('METRICS_NOT_CONFIGURED');
  });

  it('returns 401 for a missing or wrong bearer token', async () => {
    process.env.CRON_SECRET = 'metrics-test-secret';
    const noAuth = await fetch(metricsUrl());
    expect(noAuth.status).toBe(401);
    const wrong = await fetch(metricsUrl(), { headers: { Authorization: 'Bearer wrong' } });
    expect(wrong.status).toBe(401);
  });

  it('returns real process telemetry, alert array, and proposed SLOs for an authorized request', async () => {
    process.env.METRICS_TOKEN = 'metrics-test-secret';
    const res = await fetch(metricsUrl(), {
      headers: { Authorization: 'Bearer metrics-test-secret' },
    });
    expect(res.status).toBe(200);
    expect(res.headers.get('cache-control')).toContain('no-store');

    const body = (await res.json()) as any;
    expect(body.success).toBe(true);
    expect(body.scope).toBe('process');
    expect(body.process.uptimeSeconds).toBeGreaterThanOrEqual(0);
    expect(typeof body.http.requestsTotal).toBe('number');
    expect(body.http.latencyMs.p95 === null || typeof body.http.latencyMs.p95 === 'number').toBe(true);
    expect(Array.isArray(body.alerts)).toBe(true);
    expect(body.slo.status).toBe('proposed');
    expect(Array.isArray(body.slo.targets)).toBe(true);
    expect(body.slo.targets.every((target: any) => target.measured === false)).toBe(true);
    expect(body.queue).toBeTypeOf('object');
    expect(body.aiGateway24h).toBeTypeOf('object');
  });
});
