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

export function normalizeOrigin(raw: string): string | null {
  const trimmed = raw.trim();
  if (!trimmed || trimmed === '*') return null;
  try {
    const parsed = new URL(trimmed);
    if ((parsed.protocol !== 'http:' && parsed.protocol !== 'https:') || parsed.origin === 'null') {
      return null;
    }
    return parsed.origin;
  } catch {
    return null;
  }
}

export function parseAllowedOriginsEnv(
  raw: string | undefined,
  options: { rejectWildcard?: boolean; strict?: boolean } = {}
): string[] {
  const origins = new Set<string>();
  const entries = (raw || '')
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);

  for (const entry of entries) {
    if (entry.includes('*')) {
      if (options.rejectWildcard) {
        throw new Error(
          '[Hopper] CORS_ALLOWED_ORIGINS must not contain wildcard entries (wildcard CORS is refused)'
        );
      }
      continue;
    }
    const normalized = normalizeOrigin(entry);
    if (!normalized) {
      if (options.strict) {
        throw new Error(`[Hopper] Invalid origin in CORS_ALLOWED_ORIGINS: ${entry}`);
      }
      continue;
    }
    origins.add(normalized);
  }
  return Array.from(origins);
}

function getAllowedOriginsSet(): Set<string> {
  const origins = new Set<string>(parseAllowedOriginsEnv(process.env.CORS_ALLOWED_ORIGINS));
  for (const candidate of [process.env.FRONTEND_URL, process.env.APP_URL]) {
    if (candidate) {
      const normalized = normalizeOrigin(candidate);
      if (normalized) origins.add(normalized);
    }
  }
  if (process.env.VERCEL_URL) {
    const normalized = normalizeOrigin(`https://${process.env.VERCEL_URL.replace(/^https?:\/\//, '')}`);
    if (normalized) origins.add(normalized);
  }
  return origins;
}

function isOriginAllowed(origin: string, isProduction: boolean): boolean {
  const normalized = normalizeOrigin(origin);
  if (!normalized) return false;
  if (!isProduction && /^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(normalized)) {
    return true;
  }
  return getAllowedOriginsSet().has(normalized);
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
  if (authHeader && authHeader.startsWith('Bearer ') && authHeader.slice(7).trim().length > 0) {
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
