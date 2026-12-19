/**
 * Protected operational metrics endpoint.
 *
 * Exposes real queue, database, AI gateway, circuit-breaker, budget, and process
 * HTTP telemetry for alerting and SLO evaluation, plus alert-delivery health.
 * Secured with METRICS_TOKEN or CRON_SECRET; fails closed (503) when neither
 * is configured. Alert computation lives in lib/observability/metrics-snapshot.ts
 * so it is shared byte-for-byte with the alert dispatcher (M4-08).
 */

import crypto from 'node:crypto';
import { Router, Request, Response } from 'express';
import { buildMetricsSnapshot } from '../../lib/observability/metrics-snapshot.js';
import { getAlertDeliveryHealth } from '../../lib/observability/alert-dispatch.js';
import { scrubSecrets } from '../../lib/parser/secret-scrubber.js';

function isValidBearerToken(headerValue: string, expectedSecret: string): boolean {
  const expectedHeader = `Bearer ${expectedSecret}`;
  const a = Buffer.from(headerValue, 'utf8');
  const b = Buffer.from(expectedHeader, 'utf8');
  if (a.length !== b.length) return false;
  return crypto.timingSafeEqual(a, b);
}

export function createMetricsRouter(): Router {
  const router = Router();

  router.get('/', async (req: Request, res: Response) => {
    const secret = process.env.METRICS_TOKEN || process.env.CRON_SECRET;
    if (!secret) {
      return res.status(503).json({
        success: false,
        error: { code: 'METRICS_NOT_CONFIGURED', message: 'METRICS_TOKEN or CRON_SECRET is not configured' },
      });
    }

    const authorization = req.headers.authorization || '';
    if (!isValidBearerToken(authorization, secret)) {
      return res.status(401).json({
        success: false,
        error: { code: 'UNAUTHORIZED', message: 'Unauthorized' },
      });
    }

    res.setHeader('Cache-Control', 'private, no-store');

    try {
      const snapshot = await buildMetricsSnapshot();
      let alertDelivery: Awaited<ReturnType<typeof getAlertDeliveryHealth>> | { unavailable: string };
      try {
        alertDelivery = await getAlertDeliveryHealth();
      } catch (error: any) {
        alertDelivery = {
          unavailable: scrubSecrets(error instanceof Error ? error.message : 'unavailable').slice(0, 200),
        };
      }

      return res.status(200).json({
        success: true,
        generatedAt: snapshot.generatedAt,
        scope: 'process',
        process: {
          uptimeSeconds: Math.floor(process.uptime()),
          nodeVersion: process.version,
          environment: process.env.VERCEL_ENV || process.env.NODE_ENV || 'development',
        },
        http: snapshot.http,
        database: snapshot.database,
        queue: snapshot.queue,
        aiGateway24h: snapshot.aiGateway24h,
        circuitBreakers: snapshot.circuitBreakers,
        budget: snapshot.budget,
        alerts: snapshot.alerts,
        alertDelivery,
        slo: {
          status: 'proposed',
          note: 'Targets are proposed service objectives and are not yet measured availability guarantees.',
          targets: [
            { name: 'api_availability', target: '99.5% over rolling 30 days', measured: false },
            { name: 'webhook_durable_accept_latency', target: 'p95 < 500 ms (excluding external delivery)', measured: false },
            { name: 'queue_processing_age', target: 'p95 < 5 minutes under defined normal workload', measured: false },
            { name: 'silent_job_loss', target: '0 accepted webhooks silently dropped', measured: false },
            { name: 'cross_tenant_exposure', target: '0 cross-tenant records exposed', measured: false },
          ],
        },
      });
    } catch (error: any) {
      return res.status(500).json({
        success: false,
        error: {
          code: 'METRICS_COLLECTION_FAILED',
          message: scrubSecrets(error instanceof Error ? error.message : 'metrics collection failed').slice(0, 200),
        },
      });
    }
  });

  return router;
}
