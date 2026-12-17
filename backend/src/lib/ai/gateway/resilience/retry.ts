import { ProviderError, isRetryableProviderError } from '../contracts.js';

/**
 * Retry with bounded exponential backoff + nonzero jitter, honoring Retry-After.
 * Only transient failures are retried; permanent classes (auth, invalid request,
 * model not found) and non-transient 5xx fail fast / fail over immediately.
 */

export interface RetryOptions {
  readonly maxRetries: number;
  readonly initialDelayMs: number;
  readonly maxDelayMs: number;
  /** Jitter by default; set false for deterministic backoff (tests). */
  readonly jitter?: boolean;
  readonly sleep?: (ms: number) => Promise<void>;
  /** Cooperative cancellation for the whole request. */
  readonly signal?: AbortSignal;
}

export function isRetryable(error: unknown): boolean {
  return error instanceof ProviderError && isRetryableProviderError(error);
}

const defaultSleep = (ms: number): Promise<void> =>
  new Promise((resolve) => {
    setTimeout(resolve, ms);
  });

export function computeBackoffMs(
  attempt: number,
  options: RetryOptions,
  retryAfterMs?: number,
  random: () => number = Math.random,
): number {
  if (retryAfterMs !== undefined) {
    // Provider told us when to come back; cap so we never wait unboundedly.
    return Math.max(0, Math.min(retryAfterMs, options.maxDelayMs));
  }
  const base = Math.max(0, Math.min(options.initialDelayMs * 2 ** attempt, options.maxDelayMs));
  if (options.jitter === false) return base;
  // Nonzero bounded jitter: uniform in [base/2, base] (base=0 stays 0).
  const half = base / 2;
  return Math.floor(half + random() * (base - half));
}

async function sleepWithSignal(
  ms: number,
  sleep: (ms: number) => Promise<void>,
  signal?: AbortSignal,
): Promise<void> {
  if (!signal) {
    await sleep(ms);
    return;
  }
  if (signal.aborted) throw signal.reason ?? new Error('Request aborted');
  let onAbort: (() => void) | undefined;
  const aborted = new Promise<never>((_, reject) => {
    onAbort = () => reject(signal.reason ?? new Error('Request aborted'));
    signal.addEventListener('abort', onAbort, { once: true });
  });
  try {
    await Promise.race([sleep(ms), aborted]);
  } finally {
    if (onAbort) signal.removeEventListener('abort', onAbort);
  }
}

/**
 * Run `fn` with bounded retries. `fn` receives the 0-based attempt number so
 * callers can adjust the request (e.g. drop json mode after repeated failures).
 */
export async function withRetries<T>(
  fn: (attempt: number) => Promise<T>,
  options: RetryOptions,
  onRetry?: (error: unknown, attempt: number, delayMs: number) => void,
): Promise<T> {
  const sleep = options.sleep ?? defaultSleep;
  const maxRetries = Math.max(0, Math.floor(options.maxRetries));
  let lastError: unknown;
  for (let attempt = 0; attempt <= maxRetries; attempt++) {
    if (options.signal?.aborted) {
      if (lastError !== undefined) throw lastError;
      throw options.signal.reason ?? new Error('Request aborted');
    }
    try {
      return await fn(attempt);
    } catch (error) {
      lastError = error;
      if (attempt === maxRetries || !isRetryable(error) || options.signal?.aborted) break;
      const retryAfterMs = error instanceof ProviderError ? error.retryAfterMs : undefined;
      const delayMs = computeBackoffMs(attempt, options, retryAfterMs);
      onRetry?.(error, attempt, delayMs);
      await sleepWithSignal(delayMs, sleep, options.signal);
    }
  }
  throw lastError;
}
