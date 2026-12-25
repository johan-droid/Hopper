import crypto from 'node:crypto';
import { Request, Response, NextFunction } from 'express';

export interface TraceContext {
  traceId: string;
  spanId: string;
  parentSpanId: string | null;
  traceparent: string;
}

const TRACEPARENT_RE = /^([0-9a-f]{2})-([0-9a-f]{32})-([0-9a-f]{16})-([0-9a-f]{2})$/i;
const ZERO_TRACE_ID = '0'.repeat(32);
const ZERO_SPAN_ID = '0'.repeat(16);

export function parseTraceparent(header: string | undefined): {
  traceId: string;
  parentSpanId: string;
  flags: string;
} | null {
  if (!header) return null;
  const match = TRACEPARENT_RE.exec(header.trim());
  if (!match) return null;

  const version = match[1].toLowerCase();
  const traceId = match[2].toLowerCase();
  const parentSpanId = match[3].toLowerCase();
  const flags = match[4].toLowerCase();

  if (version === 'ff' || traceId === ZERO_TRACE_ID || parentSpanId === ZERO_SPAN_ID) {
    return null;
  }
  return { traceId, parentSpanId, flags };
}

export function createTraceContext(incomingHeader?: string | string[]): TraceContext {
  const raw = Array.isArray(incomingHeader) ? incomingHeader[0] : incomingHeader;
  const parsed = parseTraceparent(raw);

  const traceId = parsed?.traceId ?? crypto.randomBytes(16).toString('hex');
  const parentSpanId = parsed?.parentSpanId ?? null;
  const spanId = crypto.randomBytes(8).toString('hex');
  const flags = parsed?.flags ?? '01';
  const traceparent = `00-${traceId}-${spanId}-${flags}`;

  return { traceId, spanId, parentSpanId, traceparent };
}

export function getTraceContext(req: Request): TraceContext | null {
  return ((req as unknown as { traceContext?: TraceContext }).traceContext) ?? null;
}

/**
 * OpenTelemetry-compatible W3C Trace Context middleware (`traceparent`).
 * Propagates valid incoming `traceId` values or starts a fresh trace per request
 * so structured HTTP, worker, and error logs correlate cleanly end-to-end.
 */
export function tracingMiddleware(req: Request, res: Response, next: NextFunction): void {
  const context = createTraceContext(req.headers.traceparent);
  (req as unknown as { traceContext: TraceContext }).traceContext = context;
  res.setHeader('traceparent', context.traceparent);
  next();
}
