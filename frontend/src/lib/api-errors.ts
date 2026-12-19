import { ApiError } from '../api/client';

export interface RouteErrorCopy {
  kind: 'invalid' | 'not_found' | 'forbidden' | 'unavailable' | 'other';
  title: string;
  message: string;
}

/** Maps backend 400/404/403 route failures to clear recovery copy. */
export function describeRouteError(
  error: unknown,
  entity: string,
  listLabel: string
): RouteErrorCopy {
  const status = error instanceof ApiError ? error.status : 0;
  if (status === 400) {
    return {
      kind: 'invalid',
      title: `Invalid ${entity} ID`,
      message: `The ${entity} ID in this URL is not valid. Check the link or return to ${listLabel}.`,
    };
  }
  if (status === 403) {
    return {
      kind: 'forbidden',
      title: `Access to this ${entity} is restricted`,
      message: `You do not have access to this ${entity}. Return to ${listLabel} to see what you can reach.`,
    };
  }
  if (status === 404) {
    return {
      kind: 'not_found',
      title: `${entity} not found`,
      message: `This ${entity} does not exist, or it belongs to a workspace you cannot access.`,
    };
  }
  if (status === 503) {
    return {
      kind: 'unavailable',
      title: `Could not load this ${entity}`,
      message: `The service is temporarily unavailable. Retry in a moment or return to ${listLabel}.`,
    };
  }
  return {
    kind: 'other',
    title: `Could not resolve this ${entity}`,
    message: error instanceof Error ? error.message : `Return to ${listLabel} and try again.`,
  };
}

/** User-facing message with a copyable request ID for unexpected server errors. */
export function describeApiFailure(
  error: unknown,
  fallback = 'The request failed. Please retry.'
): string {
  if (!(error instanceof Error)) return fallback;
  const message = error.message || fallback;
  if (error instanceof ApiError && error.requestId && error.status >= 500) {
    return `${message} Request ID: ${error.requestId}`;
  }
  return message;
}

export function isAbortError(error: unknown): boolean {
  return error instanceof ApiError
    ? error.code === 'aborted'
    : (error as { name?: string } | null)?.name === 'AbortError';
}
