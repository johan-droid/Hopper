import { Request, Response, NextFunction } from 'express';
import { ApiError } from './error-handler.js';

const DEFAULT_API_TIMEOUT_MS = 25_000;
const EXTENDED_API_TIMEOUT_MS = 55_000;

function resolveTimeoutMs(req: Request, defaultMs: number, extendedMs: number): number | null {
  if (process.env.NODE_ENV === 'test') {
    const rawHeader = req.headers['x-test-request-timeout-ms'];
    const parsed = typeof rawHeader === 'string' ? Number.parseInt(rawHeader, 10) : NaN;
    if (Number.isFinite(parsed) && parsed > 0 && parsed <= 10_000) {
      return parsed;
    }
    return null;
  }

  const configured = process.env.API_REQUEST_TIMEOUT_MS
    ? Number.parseInt(process.env.API_REQUEST_TIMEOUT_MS, 10)
    : NaN;
  const base = Number.isFinite(configured) && configured >= 1000 ? configured : defaultMs;
  if (req.path.startsWith('/api/diagnose/adhoc') || req.path.startsWith('/api/cron/')) {
    return Math.max(base, extendedMs);
  }
  return base;
}

/**
 * Enforces an upper bound on per-request Express handler execution so stalled
 * downstream calls cannot hold HTTP sockets or serverless invocations indefinitely.
 */
export function apiTimeoutMiddleware(
  defaultMs = DEFAULT_API_TIMEOUT_MS,
  extendedMs = EXTENDED_API_TIMEOUT_MS
) {
  return (req: Request, res: Response, next: NextFunction): void => {
    if (!req.path.startsWith('/api/')) {
      next();
      return;
    }

    const timeoutMs = resolveTimeoutMs(req, defaultMs, extendedMs);
    if (!timeoutMs) {
      next();
      return;
    }

    let settled = false;
    const timer = setTimeout(() => {
      if (settled || res.headersSent || res.writableEnded) return;
      settled = true;
      next(
        new ApiError(
          504,
          'REQUEST_TIMEOUT',
          'The API request exceeded its processing deadline and timed out.'
        )
      );
    }, timeoutMs);
    timer.unref?.();

    const cleanup = () => {
      settled = true;
      clearTimeout(timer);
    };
    res.on('finish', cleanup);
    res.on('close', cleanup);
    next();
  };
}
