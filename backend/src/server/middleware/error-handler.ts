import { Request, Response, NextFunction } from 'express';
import { scrubSecrets } from '../../lib/parser/secret-scrubber.js';
import { getTraceContext } from './tracing.js';

export class ApiError extends Error {
  public statusCode: number;
  public code: string;
  public details?: any;

  constructor(statusCode: number, code: string, message: string, details?: any) {
    super(message);
    this.name = 'ApiError';
    this.statusCode = statusCode;
    this.code = code;
    this.details = details;
    Object.setPrototypeOf(this, ApiError.prototype);
  }

  static badRequest(message: string = 'Bad Request', details?: any) {
    return new ApiError(400, 'BAD_REQUEST', message, details);
  }

  static unauthorized(message: string = 'Unauthorized', details?: any) {
    return new ApiError(401, 'UNAUTHORIZED', message, details);
  }

  static forbidden(message: string = 'Forbidden', details?: any) {
    return new ApiError(403, 'FORBIDDEN', message, details);
  }

  static notFound(message: string = 'Resource Not Found', details?: any) {
    return new ApiError(404, 'NOT_FOUND', message, details);
  }

  static conflict(message: string = 'Resource Conflict', details?: any) {
    return new ApiError(409, 'CONFLICT', message, details);
  }

  static internal(message: string = 'Internal Server Error', details?: any) {
    return new ApiError(500, 'INTERNAL_SERVER_ERROR', message, details);
  }
}

/**
 * Global Standardized Error Handling Middleware.
 * Catches all thrown exceptions and formats a uniform JSON error response.
 */
export function errorHandlerMiddleware(
  err: any,
  req: Request,
  res: Response,
  _next: NextFunction
): void {
  const candidateStatus = Number(err?.statusCode || err?.status);
  const statusCode = Number.isInteger(candidateStatus) && candidateStatus >= 400 && candidateStatus <= 599
    ? candidateStatus
    : 500;
  const apiError = err instanceof ApiError;
  const knownMessages: Record<number, string> = {
    400: 'Invalid request',
    401: 'Authentication required',
    403: 'Request is not permitted',
    404: 'Resource not found',
    409: 'Request conflicts with the current resource state',
    413: 'Request body is too large',
    415: 'Unsupported request content type',
    429: 'Too many requests. Please retry shortly.',
    503: 'Service temporarily unavailable. Please retry shortly.',
  };
  const message = scrubSecrets(
    apiError ? err.message : statusCode >= 500 ? 'An unexpected internal error occurred' : knownMessages[statusCode] || 'Invalid request'
  );
  const code = apiError
    ? err.code
    : statusCode === 413
      ? 'PAYLOAD_TOO_LARGE'
      : statusCode === 429
        ? 'RATE_LIMIT_EXCEEDED'
        : statusCode === 503
          ? 'SERVICE_UNAVAILABLE'
          : statusCode === 404
            ? 'NOT_FOUND'
            : statusCode >= 500
              ? 'INTERNAL_ERROR'
              : 'BAD_REQUEST';
  const rawHeaderId = req.headers['x-request-id'];
  const safeHeaderId =
    typeof rawHeaderId === 'string' && /^[A-Za-z0-9._:-]{1,128}$/.test(rawHeaderId)
      ? rawHeaderId
      : undefined;
  const requestId = (res.getHeader('x-request-id') as string) || safeHeaderId || 'unknown';
  const traceId = getTraceContext(req)?.traceId ?? null;

  if (statusCode >= 500) {
    console.error(
      `[Hopper Error] [${requestId}${traceId ? ` trace=${traceId}` : ''}] ${req.method} ${req.path}:`,
      scrubSecrets(String(err?.stack || err?.message || err))
    );
  }

  let safeDetails: unknown;
  if (apiError && err.details !== undefined) {
    try {
      safeDetails = JSON.parse(scrubSecrets(JSON.stringify(err.details)));
    } catch {
      safeDetails = undefined;
    }
  }

  res.status(statusCode).json({
    success: false,
    status: 'error',
    requestId,
    error: {
      code,
      message,
      path: req.path,
      method: req.method,
      requestId,
      ...(safeDetails !== undefined ? { details: safeDetails } : {}),
    },
  });
}

