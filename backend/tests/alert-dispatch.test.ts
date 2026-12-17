import { describe, it, expect, beforeAll, afterAll, beforeEach } from 'vitest';
import { createServer } from '../src/server/index.js';
import { dispatchOperationalAlerts, getAlertDeliveryHealth } from '../src/lib/observability/alert-dispatch.js';
import { buildMetricsSnapshot, OperationalAlert } from '../src/lib/observability/metrics-snapshot.js';
import { getDatabaseExecutor } from '../src/db/client.js';

const alert = (overrides: Partial<OperationalAlert> = {}): OperationalAlert => ({
  severity: 'critical',
  code: 'TEST_ALERT',
  message: 'test alert',
  metric: 'test.metric',
  threshold: '1',
  action: 'test action',
  ...overrides,
});

describe('Operational alert dispatch (M4-08)', () => {
  let server: any;
  let port: number;
  const originalCronSecret = process.env.CRON_SECRET;
  const originalMetricsToken = process.env.METRICS_TOKEN;

  beforeAll(async () => {
    const app = createServer();
    server = app.listen(0, '127.0.0.1');
    await new Promise<void>((resolve) => server.once('listening', () => resolve()));
    const address = server.address();
    port = typeof address === 'object' && address ? address.port : 0;
  });

  afterAll(async () => {
    if (server) await new Promise<void>((resolve) => server.close(() => resolve()));
  });

  beforeEach(async () => {
    // Isolate state between tests.
    await getDatabaseExecutor().query('DELETE FROM hopper_alert_state WHERE alert_code LIKE \'TEST_%\'');
  });

  it('evaluates the same snapshot the metrics endpoint reports', async () => {
    const snapshot = await buildMetricsSnapshot();
    expect(Array.isArray(snapshot.alerts)).toBe(true);
    expect(snapshot.database).toBeDefined();
    expect(snapshot.queue).toBeDefined();
    expect(snapshot.aiGateway24h).toBeDefined();
    expect(snapshot.generatedAt).toBeTruthy();
  });

  it('records not_configured when no webhook exists (never silently pretends)', async () => {
    const summary = await dispatchOperationalAlerts({
      webhookUrl: '',
      alertsOverride: [alert({ code: 'TEST_NO_CHANNEL' })],
    });

    expect(summary.webhookConfigured).toBe(false);
    expect(summary.notConfigured).toBe(1);
    expect(summary.delivered).toBe(0);

    const rows = await getDatabaseExecutor().query<{ last_status: string }>(
      `SELECT last_status FROM hopper_alert_state WHERE alert_code = 'TEST_NO_CHANNEL'`
    );
    expect(rows.rows[0]?.last_status).toBe('not_configured');
  });

  it('delivers a structured, secret-free payload and dedupes inside the cooldown window', async () => {
    const bodies: Array<Record<string, unknown>> = [];
    const fetchImpl = (async (_url: any, init: any) => {
      bodies.push(JSON.parse(init.body));
      return { ok: true, status: 200 } as Response;
    }) as unknown as typeof fetch;

    const first = await dispatchOperationalAlerts({
      webhookUrl: 'https://hooks.example.test/alerts',
      skipUrlValidation: true,
      fetchImpl,
      alertsOverride: [alert({ code: 'TEST_DELIVER' })],
    });
    expect(first.delivered).toBe(1);
    expect(bodies).toHaveLength(1);

    const payload = bodies[0];
    // Required schema (docs/operations/ALERTING_AND_SLO.md).
    expect(payload.alertId).toBe('HOP-TEST_DELIVER');
    expect(payload.severity).toBe('critical');
    expect(payload.subsystem).toBe('observability');
    expect(typeof payload.environment).toBe('string');
    expect(typeof payload.timestamp).toBe('string');
    expect(payload.correlationId).toBeNull();
    expect(typeof payload.description).toBe('string');
    expect(typeof payload.recommendedAction).toBe('string');
    expect(typeof payload.text).toBe('string'); // Slack-compatible
    expect(typeof payload.content).toBe('string'); // Discord-compatible

    // Second dispatch inside cooldown: suppressed, no second webhook call.
    const second = await dispatchOperationalAlerts({
      webhookUrl: 'https://hooks.example.test/alerts',
      skipUrlValidation: true,
      fetchImpl,
      alertsOverride: [alert({ code: 'TEST_DELIVER' })],
    });
    expect(second.suppressed).toBe(1);
    expect(bodies).toHaveLength(1);
  });

  it('escalation from warning to critical bypasses the cooldown', async () => {
    const bodies: Array<Record<string, unknown>> = [];
    const fetchImpl = (async (_url: any, init: any) => {
      bodies.push(JSON.parse(init.body));
      return { ok: true, status: 200 } as Response;
    }) as unknown as typeof fetch;

    await dispatchOperationalAlerts({
      webhookUrl: 'https://hooks.example.test/alerts',
      skipUrlValidation: true,
      fetchImpl,
      alertsOverride: [alert({ code: 'TEST_ESCALATE', severity: 'warning' })],
    });
    const escalated = await dispatchOperationalAlerts({
      webhookUrl: 'https://hooks.example.test/alerts',
      skipUrlValidation: true,
      fetchImpl,
      alertsOverride: [alert({ code: 'TEST_ESCALATE', severity: 'critical' })],
    });

    expect(escalated.delivered).toBe(1);
    expect(bodies).toHaveLength(2);
    expect(bodies[1].severity).toBe('critical');
  });

  it('retries failed deliveries and records sanitized failure state', async () => {
    let calls = 0;
    const fetchImpl = (async () => {
      calls += 1;
      return { ok: false, status: 500 } as Response;
    }) as unknown as typeof fetch;

    const summary = await dispatchOperationalAlerts({
      webhookUrl: 'https://hooks.example.test/alerts',
      skipUrlValidation: true,
      fetchImpl,
      alertsOverride: [alert({ code: 'TEST_RETRY' })],
    });

    expect(summary.failed).toBe(1);
    expect(calls).toBe(3); // bounded retries

    const health = await getAlertDeliveryHealth();
    expect(health.lastFailure?.code).toBe('TEST_RETRY');
    // Sanitization: no raw token shapes in persisted error text.
    expect(health.lastFailure?.error).not.toMatch(/gh[pousr]_|\bsk[-_]/);
    expect(health.lastFailure?.error).not.toContain('Bearer ');
  });

  it('POST /api/cron/alert-dispatch enforces CRON_SECRET and dispatches', async () => {
    process.env.CRON_SECRET = 'dispatch-test-secret';
    const url = `http://127.0.0.1:${port}/api/cron/alert-dispatch`;

    const noAuth = await fetch(url, { method: 'POST' });
    expect(noAuth.status).toBe(401);

    const badAuth = await fetch(url, { method: 'POST', headers: { authorization: 'Bearer wrong' } });
    expect(badAuth.status).toBe(401);

    const ok = await fetch(url, { method: 'POST', headers: { authorization: 'Bearer dispatch-test-secret' } });
    expect(ok.status).toBe(200);
    const body: any = await ok.json();
    expect(body.ok).toBe(true);
    expect(typeof body.evaluated).toBe('number');
    expect(typeof body.delivered).toBe('number');
    expect(typeof body.suppressed).toBe('number');
  });

  it('GET /api/metrics reports alertDelivery health', async () => {
    process.env.METRICS_TOKEN = 'metrics-delivery-test';
    const url = `http://127.0.0.1:${port}/api/metrics`;
    const res = await fetch(url, { headers: { authorization: 'Bearer metrics-delivery-test' } });
    expect(res.status).toBe(200);
    const body: any = await res.json();
    expect(body.alertDelivery).toBeDefined();
    expect(typeof body.alertDelivery.webhookConfigured).toBe('boolean');
    expect(typeof body.alertDelivery.tracked).toBe('number');
    expect(body.alerts).toBeInstanceOf(Array);
  });

  afterAll(() => {
    if (originalCronSecret === undefined) delete process.env.CRON_SECRET;
    else process.env.CRON_SECRET = originalCronSecret;
    if (originalMetricsToken === undefined) delete process.env.METRICS_TOKEN;
    else process.env.METRICS_TOKEN = originalMetricsToken;
  });
});
