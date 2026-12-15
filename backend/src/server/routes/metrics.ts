/**
 * Protected operational metrics endpoint.
 *
 * Exposes real queue, database, AI gateway, and process HTTP telemetry for
 * alerting and SLO evaluation. Secured with METRICS_TOKEN or CRON_SECRET;
 * fails closed (503) when neither is configured.
 */

import crypto from 'node:crypto';
import { Router, Request, Response } from 'express';
import { getDatabaseExecutor } from '../../db/client.js';
import { getJobStore } from '../../queue/job-store.js';
import { checkDatabaseHealth } from '../../db/client.js';
import { getHttpMetrics } from '../../lib/observability/http-metrics.js';

function isValidBearerToken(headerValue: string, expectedSecret: string): boolean {
  const expectedHeader = `Bearer ${expectedSecret}`;
  const a = Buffer.from(headerValue, 'utf8');
  const b = Buffer.from(expectedHeader, 'utf8');
  if (a.length !== b.length) return false;
  return crypto.timingSafeEqual(a, b);
}

interface QueueSnapshot {
  pending: number;
  processing: number;
  completed: number;
  failed: number;
  dead: number;
  deadLetters: number;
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

    const generatedAt = new Date().toISOString();
    const alerts: Array<{ severity: 'critical' | 'warning'; code: string; message: string }> = [];

    let health: any = null;
    let dbError: string | null = null;
    try {
      health = await checkDatabaseHealth();
      if (!health.isHealthy) {
        alerts.push({
          severity: 'critical',
          code: 'DATABASE_UNHEALTHY',
          message: 'Database health check reported unhealthy',
        });
      }
    } catch (error: any) {
      dbError = error instanceof Error ? error.message : 'Unknown database health error';
      alerts.push({
        severity: 'critical',
        code: 'DATABASE_UNREACHABLE',
        message: 'Database health check failed',
      });
    }

    let queue: QueueSnapshot | null = null;
    let queueError: string | null = null;
    try {
      const store = getJobStore();
      const [metrics, deadLetters] = await Promise.all([store.metrics(), store.deadLetterCount()]);
      queue = { ...metrics, deadLetters };
      if (metrics.failed > 0) {
        alerts.push({
          severity: 'warning',
          code: 'QUEUE_FAILED_JOBS',
          message: `${metrics.failed} queue job(s) in failed state`,
        });
      }
      if (deadLetters > 0) {
        alerts.push({
          severity: 'warning',
          code: 'QUEUE_DEAD_LETTERS',
          message: `${deadLetters} dead-letter record(s) require triage`,
        });
      }
    } catch (error: any) {
      queueError = error instanceof Error ? error.message : 'Unknown queue metrics error';
      alerts.push({
        severity: 'warning',
        code: 'QUEUE_METRICS_UNAVAILABLE',
        message: 'Queue metrics could not be loaded',
      });
    }

    let aiGateway24h: {
      windowHours: number;
      totalRequests: number;
      successCount: number;
      failedCount: number;
      avgLatencyMs: number | null;
      promptTokens: number;
      completionTokens: number;
    } | null = null;
    let aiGatewayError: string | null = null;
    try {
      const db = getDatabaseExecutor();
      const result = await db.query<{
        total_requests: string;
        success_count: string;
        failed_count: string;
        avg_latency_ms: string | null;
        prompt_tokens: string | null;
        completion_tokens: string | null;
      }>(
        `SELECT
           COUNT(*)::text AS total_requests,
           COUNT(*) FILTER (WHERE status = 'success')::text AS success_count,
           COUNT(*) FILTER (WHERE status <> 'success')::text AS failed_count,
           ROUND(AVG(latency_ms))::text AS avg_latency_ms,
           COALESCE(SUM(prompt_tokens), 0)::text AS prompt_tokens,
           COALESCE(SUM(completion_tokens), 0)::text AS completion_tokens
         FROM ai_gateway_requests
         WHERE created_at >= NOW() - INTERVAL '24 hours'`
      );
      const row = result.rows[0];
      const totalRequests = Number(row?.total_requests || 0);
      const failedCount = Number(row?.failed_count || 0);
      aiGateway24h = {
        windowHours: 24,
        totalRequests,
        successCount: Number(row?.success_count || 0),
        failedCount,
        avgLatencyMs: row?.avg_latency_ms === null || row?.avg_latency_ms === undefined ? null : Number(row.avg_latency_ms),
        promptTokens: Number(row?.prompt_tokens || 0),
        completionTokens: Number(row?.completion_tokens || 0),
      };
      if (totalRequests >= 5 && failedCount / totalRequests >= 0.2) {
        alerts.push({
          severity: 'warning',
          code: 'AI_GATEWAY_FAILURE_RATE',
          message: `AI gateway failure rate ${Math.round((failedCount / totalRequests) * 100)}% over the last 24h`,
        });
      }
    } catch (error: any) {
      aiGatewayError = error instanceof Error ? error.message : 'Unknown AI gateway metrics error';
    }

    const http = getHttpMetrics();
    if (http.errorsTotal > 0) {
      alerts.push({
        severity: 'warning',
        code: 'HTTP_5XX_OBSERVED',
        message: `${http.errorsTotal} server error response(s) observed since process start`,
      });
    }

    return res.status(200).json({
      success: true,
      generatedAt,
      scope: 'process',
      process: {
        uptimeSeconds: Math.floor(process.uptime()),
        nodeVersion: process.version,
        environment: process.env.VERCEL_ENV || process.env.NODE_ENV || 'development',
      },
      http,
      database: health
        ? {
            healthy: Boolean(health.isHealthy),
            latencyMs: health.latencyMs ?? null,
            pgVersion: health.pgVersion ?? null,
            hasPgvector: health.hasPgvector ?? null,
          }
        : { healthy: false, error: dbError || 'unavailable' },
      queue: queue ?? { unavailable: true, error: queueError || 'unavailable' },
      aiGateway24h: aiGateway24h ?? { unavailable: true, error: aiGatewayError || 'unavailable' },
      alerts,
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
  });

  return router;
}
