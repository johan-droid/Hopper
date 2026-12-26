import crypto from 'node:crypto';
import { Router, Request, Response, NextFunction } from 'express';
import { drainQueue } from '../../queue/consumer.js';
import { getJobStore } from '../../queue/job-store.js';
import { pruneCoordination } from '../../queue/coordination.js';
import { pruneExtendedRecords, pruneOperationalTelemetry } from '../../lib/telemetry/event-recorder.js';
import { dispatchOperationalAlerts } from '../../lib/observability/alert-dispatch.js';
import { AiBudgetController } from '../../lib/ai/budget-controller.js';
import { scrubSecrets } from '../../lib/parser/secret-scrubber.js';
import { ApiError } from '../middleware/error-handler.js';

function isValidBearerToken(headerValue: string, expectedSecret: string): boolean {
  const expectedHeader = `Bearer ${expectedSecret}`;
  const a = Buffer.from(headerValue, 'utf8');
  const b = Buffer.from(expectedHeader, 'utf8');
  if (a.length !== b.length) return false;
  return crypto.timingSafeEqual(a, b);
}

export function createCronRouter(): Router {
  const router = Router();

  router.all('/queue-drain', async (req: Request, res: Response, next: NextFunction) => {
    const secret = process.env.CRON_SECRET;
    if (!secret) {
      return next(new ApiError(503, 'CRON_NOT_CONFIGURED', 'CRON_SECRET is not configured'));
    }

    const authorization = req.headers.authorization || '';
    if (!isValidBearerToken(authorization, secret)) {
      return next(ApiError.unauthorized('Unauthorized'));
    }

    try {
      const store = getJobStore();
      const reaped = await store.reapExpired();
      const parsedBatch = Number(process.env.QUEUE_DRAIN_BATCH || 10);
      const batchLimit = Number.isFinite(parsedBatch) ? Math.max(1, Math.min(100, Math.floor(parsedBatch))) : 10;
      const drained = await drainQueue({
        workerId: `cron-drain-${crypto.randomUUID()}`,
        limit: batchLimit,
        lockSeconds: 240,
      });
      const pruned = await pruneCoordination(24);
      const retentionPruned = await pruneOperationalTelemetry(90);
      const extendedRetentionPruned = await pruneExtendedRecords(90);
      let budgetReconciled = 0;
      try {
        budgetReconciled = await new AiBudgetController().reconcileExpiredReservations();
      } catch {
        // Best-effort in offline/mock environments; never blocks queue draining.
      }
      const metrics = await store.metrics();
      const deadLetters = await store.deadLetterCount();

      // Backstop: also evaluate + deliver operational alerts on the daily drain.
      // Never fails the drain itself (delivery errors are recorded in state).
      let alertDispatch: unknown = null;
      try {
        alertDispatch = await dispatchOperationalAlerts();
      } catch (err: any) {
        alertDispatch = {
          error: scrubSecrets(String(err?.message || 'dispatch failed')).slice(0, 200),
        };
      }

      return res.status(200).json({
        ok: true,
        reaped,
        ...drained,
        pruned,
        retentionPruned,
        extendedRetentionPruned,
        budgetReconciled,
        metrics,
        deadLetters,
        alertDispatch,
      });
    } catch (err: any) {
      console.error(`[CronDrain] failed: ${scrubSecrets(String(err?.message || 'unknown')).slice(0, 200)}`);
      return next(ApiError.internal('Queue drain failed'));
    }
  });

  // Standalone alert dispatch (M4-08): evaluate operational alerts and deliver
  // them to ALERT_WEBHOOK_URL with dedupe/cooldown + retry. CRON_SECRET-gated.
  router.all('/alert-dispatch', async (req: Request, res: Response, next: NextFunction) => {
    const secret = process.env.CRON_SECRET;
    if (!secret) {
      return next(new ApiError(503, 'CRON_NOT_CONFIGURED', 'CRON_SECRET is not configured'));
    }

    const authorization = req.headers.authorization || '';
    if (!isValidBearerToken(authorization, secret)) {
      return next(ApiError.unauthorized('Unauthorized'));
    }

    try {
      const summary = await dispatchOperationalAlerts();
      return res.status(200).json({ ok: true, ...summary });
    } catch (err: any) {
      console.error(`[CronAlertDispatch] failed: ${scrubSecrets(String(err?.message || 'unknown')).slice(0, 200)}`);
      return next(ApiError.internal('Alert dispatch failed'));
    }
  });

  return router;
}

