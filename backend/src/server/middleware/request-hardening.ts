/**
 * Express Request Hardening Middleware:
 * 1. Prototype Pollution Defense: recursively strips `__proto__`, `constructor`, `prototype` keys.
 * 2. Cookie-Auth CSRF Origin Check: verifies Origin/Referer for browser cookie mutations
 *    without affecting external signed webhooks, cron, or explicit Bearer API clients.
 */

import { Request, Response, NextFunction } from 'express';
import { ApiError } from './error-handler.js';
import { recordTelemetryEvent } from '../../lib/telemetry/event-recorder.js';

const POISON_KEYS = new Set(['__proto__', 'constructor', 'prototype']);
const MUTATING_METHODS = new Set(['POST', 'PUT', 'PATCH', 'DELETE']);

function stripPoisonKeys(value: unknown, depth = 0): unknown {
  if (value === null || value === undefined || depth > 12) return value;
  if (typeof value !== 'object') return value;

  if (Array.isArray(value)) {
    for (let i = 0; i < value.length; i++) {
      value[i] = stripPoisonKeys(value[i], depth + 1);
    }
    return value;
  }

  const record = value as Record<string, unknown>;
  for (const key of Object.keys(record)) {
    if (POISON_KEYS.has(key)) {
      delete record[key];
    } else {
      record[key] = stripPoisonKeys(record[key], depth + 1);
    }
  }
  return record;
}

export function sanitizePrototypeMiddleware(req: Request, _res: Response, next: NextFunction): void {
  if (req.body && typeof req.body === 'object') {
    stripPoisonKeys(req.body);
  }
  if (req.query && typeof req.query === 'object') {
    stripPoisonKeys(req.query);
  }
  next();
}

function getAllowedOriginsSet(): Set<string> {
  const origins = new Set<string>();
  const rawList = (process.env.CORS_ALLOWED_ORIGINS || '')
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);
  for (const origin of rawList) {
    origins.add(origin);
  }
  for (const candidate of [process.env.FRONTEND_URL, process.env.APP_URL]) {
    if (candidate) {
      try {
        origins.add(new URL(candidate).origin);
      } catch {
        // Ignore malformed env fallback
      }
    }
  }
  if (process.env.VERCEL_URL) {
    origins.add(`https://${process.env.VERCEL_URL.replace(/^https?:\/\//, '')}`);
  }
  return origins;
}

function isOriginAllowed(origin: string, isProduction: boolean): boolean {
  if (!isProduction && /^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(origin)) {
    return true;
  }
  return getAllowedOriginsSet().has(origin);
}

/**
 * Enforces CSRF origin validation whenever a browser state-changing request
 * authenticates via the `hopper_session` cookie (without an explicit Bearer token).
 */
export function csrfOriginProtectionMiddleware(req: Request, _res: Response, next: NextFunction): void {
  if (!MUTATING_METHODS.has(req.method)) {
    return next();
  }

  // External machine webhooks and cron endpoints rely on HMAC/CRON_SECRET, not session cookies
  if (req.path.startsWith('/api/webhooks/') || req.path.startsWith('/api/cron/')) {
    return next();
  }

  // Explicit Bearer authorization headers cannot be sent automatically by CSRF form posts
  const authHeader = req.headers.authorization;
  if (authHeader && authHeader.startsWith('Bearer ')) {
    return next();
  }

  const cookieHeader = req.headers.cookie || '';
  const hasSessionCookie = /(?:^|;\s*)hopper_session=/.test(cookieHeader);
  if (!hasSessionCookie) {
    return next();
  }

  const originHeader = req.headers.origin as string | undefined;
  const refererHeader = req.headers.referer as string | undefined;
  let candidateOrigin = originHeader;

  if (!candidateOrigin && refererHeader) {
    try {
      candidateOrigin = new URL(refererHeader).origin;
    } catch {
      candidateOrigin = undefined;
    }
  }

  const isProduction = process.env.NODE_ENV === 'production';

  if (!candidateOrigin || !isOriginAllowed(candidateOrigin, isProduction)) {
    void recordTelemetryEvent({
      eventName: 'security.csrf_origin_blocked',
      category: 'security',
      status: 'blocked',
      requestId: req.headers['x-request-id'] as string | undefined,
      attributes: {
        path: req.path,
        method: req.method,
        hasOrigin: Boolean(originHeader),
      },
    });
    return next(
      new ApiError(403, 'CSRF_ORIGIN_MISMATCH', 'Cross-origin cookie-authenticated mutation rejected')
    );
  }

  return next();
}
