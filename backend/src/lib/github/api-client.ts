/**
 * Centralized GitHub API Client.
 *
 * All outgoing GitHub HTTP requests must route through this client.
 * Features:
 *   - Pre-flight admission coordination with GitHubRateLimiter.
 *   - Post-response header synchronization (X-RateLimit-*).
 *   - Secondary throttling detection (HTTP 403 abuse/secondary rate limit & HTTP 429).
 *   - Bounded exponential backoff + jitter for transient 5xx & network errors.
 *   - Redirect security: strips Authorization headers when following redirects to external hosts (e.g., S3).
 *   - SSRF protection: validates allowable hostnames.
 *   - Bounded streaming and size limits for log content.
 */

import { GitHubRateLimiter, RequestPriority } from './rate-limiter.js';
import {
  assertSafeOutboundUrl,
  OutboundUrlValidationOptions,
} from '../security/ssrf-guard.js';

export interface GitHubRequestOptions {
  method?: 'GET' | 'POST' | 'PATCH' | 'PUT' | 'DELETE';
  headers?: Record<string, string>;
  body?: string | Record<string, any>;
  installationId?: number;
  resource?: 'core' | 'search' | 'graphql' | 'actions';
  priority?: RequestPriority;
  timeoutMs?: number;
  maxRetries?: number;
  maxBytes?: number;
  skipRateLimit?: boolean;
  /** Consume a successful streaming response without materializing its full body. */
  consumeStream?: (body: ReadableStream<Uint8Array>) => Promise<string>;
}

export interface GitHubResponse<T = any> {
  status: number;
  ok: boolean;
  headers: Headers;
  data: T;
  rawText?: string;
}

export class GitHubApiError extends Error {
  constructor(
    public readonly status: number,
    public readonly statusText: string,
    public readonly responseBody: string,
    public readonly headers: Headers,
    public readonly isRetryable: boolean = false,
    public readonly isThrottled: boolean = false,
    public readonly retryAfterSeconds?: number
  ) {
    super(`GitHub API Error (${status} ${statusText}): ${responseBody.slice(0, 300)}`);
    this.name = 'GitHubApiError';
  }
}

export class GitHubApiClient {
  private static defaultLimiter: GitHubRateLimiter = new GitHubRateLimiter();

  constructor(
    private rateLimiter: GitHubRateLimiter = GitHubApiClient.defaultLimiter,
    private readonly testSeams: {
      fetchImpl?: typeof fetch;
      validateRedirect?: (url: string, options?: OutboundUrlValidationOptions) => Promise<URL>;
    } = {}
  ) {}

  /**
   * Dispatches an HTTP request to the GitHub REST API with rate-limit admission,
   * retry management, and redirect protection.
   */
  async request<T = any>(url: string, options: GitHubRequestOptions = {}): Promise<GitHubResponse<T>> {
    const method = options.method || 'GET';
    const resource = options.resource || 'core';
    const priority = options.priority ?? RequestPriority.TIER_1_CRITICAL;
    const timeoutMs = options.timeoutMs ?? 20_000;
    const maxRetries = options.maxRetries ?? 3;
    const installationId = options.installationId;

    // Validate hostname to prevent SSRF
    this.validateTargetHost(url);

    // 1. Coordinate rate-limit admission if installationId is provided
    if (installationId && !options.skipRateLimit) {
      const admission = await this.rateLimiter.checkAdmission(installationId, resource, priority);
      if (!admission.allowed) {
        throw new GitHubApiError(
          429,
          'Rate Limit Throttled',
          `Request rejected by rate-limit coordinator: ${admission.reason}. Must wait ${admission.waitMs}ms.`,
          new Headers(),
          true,
          true
        );
      }
    }

    const defaultHeaders: Record<string, string> = {
      Accept: 'application/vnd.github+json',
      'X-GitHub-Api-Version': '2022-11-28',
      'User-Agent': 'Hopper-CI-Doctor/1.0',
    };

    if (options.body && typeof options.body === 'object' && !(options.body instanceof String)) {
      defaultHeaders['Content-Type'] = 'application/json';
    }

    const requestHeaders = { ...defaultHeaders, ...(options.headers || {}) };
    const requestBody =
      typeof options.body === 'object' ? JSON.stringify(options.body) : options.body;

    let attempt = 0;
    let lastError: any = null;
    let refreshedInstallationToken = false;

    while (attempt <= maxRetries) {
      try {
        // One deadline covers the entire redirect chain and body stream for an
        // attempt; redirect hops must not each get a fresh timeout window.
        const requestSignal = AbortSignal.timeout(timeoutMs);
        const response = await this.executeWithRedirectHandling(
          url,
          method,
          requestHeaders,
          requestBody,
          requestSignal
        );

        // A 401 on an installation-authenticated request usually means the
        // cached installation token was revoked or rotated. Force-refresh the
        // token once and replay the request before failing.
        if (
          response.status === 401 &&
          installationId !== undefined &&
          !refreshedInstallationToken &&
          typeof requestHeaders.Authorization === 'string' &&
          /^Bearer\s+/i.test(requestHeaders.Authorization)
        ) {
          refreshedInstallationToken = true;
          try {
            await response.body?.cancel();
          } catch {
            // Body cancellation is best-effort.
          }
          const { getInstallationToken } = await import('./app-auth.js');
          const freshToken = await getInstallationToken(installationId, {
            forceRefresh: true,
          });
          requestHeaders.Authorization = `Bearer ${freshToken}`;
          continue;
        }

        // Record rate-limit headers
        if (installationId) {
          await this.rateLimiter.recordResponse(
            installationId,
            resource,
            response.status,
            response.headers
          );
        }

        // Check for secondary throttling or rate-limit exhaustion
        const isThrottle =
          response.status === 429 ||
          (response.status === 403 && (await this.isRateLimitResponse(response)));
        if (isThrottle) {
          const retryAfterSec = this.parseRetryAfter(response.headers);
          if (installationId) {
            await this.rateLimiter.recordSecondaryThrottle(installationId, resource, retryAfterSec);
          }
          const text = await response.text();
          throw new GitHubApiError(
            response.status,
            response.statusText,
            text,
            response.headers,
            true,
            true,
            retryAfterSec
          );
        }

        // Retryable server errors (500, 502, 503, 504)
        if ([500, 502, 503, 504].includes(response.status)) {
          const text = await response.text();
          throw new GitHubApiError(
            response.status,
            response.statusText,
            text,
            response.headers,
            true,
            false
          );
        }

        // Non-retryable client errors (4xx)
        if (!response.ok) {
          const text = await response.text();
          throw new GitHubApiError(
            response.status,
            response.statusText,
            text,
            response.headers,
            false,
            false
          );
        }

        // Handle success response
        let data: T;
        const respHeaders =
          response.headers instanceof Headers
            ? response.headers
            : new Headers((response.headers as any) || {});
        const contentType = respHeaders.get('content-type') || 'application/json';
        if (contentType.includes('application/json')) {
          const text = await response.text();
          data = (text ? JSON.parse(text) : null) as T;
          return {
            status: response.status,
            ok: response.ok,
            headers: respHeaders,
            data,
          };
        } else {
          let text: string;
          if (response.body && options.consumeStream) {
            text = await options.consumeStream(response.body);
          } else if (response.body && options.maxBytes) {
            text = await readBoundedText(response.body, options.maxBytes);
          } else {
            text = await response.text();
            if (options.maxBytes && Buffer.byteLength(text, 'utf8') > options.maxBytes) {
              text = Buffer.from(text, 'utf8').subarray(0, options.maxBytes).toString('utf8') + '\n\n... [TRUNCATED]';
            }
          }
          return {
            status: response.status,
            ok: response.ok,
            headers: respHeaders,
            data: text as unknown as T,
            rawText: text,
          };
        }
      } catch (err: any) {
        lastError = err;

        const isRetryable =
          err.isRetryable ||
          err.code === 'ECONNRESET' ||
          err.code === 'ETIMEDOUT' ||
          err.name === 'TimeoutError' ||
          err.name === 'AbortError';

        // Do not retry non-retryable errors
        // A throttled call is returned to the durable queue with its server
        // supplied delay; sleeping inside a worker would occupy a queue lease.
        if (err.isThrottled) {
          throw err;
        }
        if (!isRetryable || attempt >= maxRetries) {
          throw err;
        }

        attempt += 1;
        const delayMs = this.calculateBackoff(attempt);
        await new Promise((resolve) => setTimeout(resolve, delayMs));
      }
    }

    throw lastError;
  }

  /**
   * Follows HTTP redirects safely. If the redirect target is on a different origin,
   * strips sensitive Authorization headers to prevent credential leakage.
   */
  private async executeWithRedirectHandling(
    url: string,
    method: string,
    headers: Record<string, string>,
    body: any,
    signal: AbortSignal,
    redirectCount: number = 0
  ): Promise<Response> {
    if (redirectCount > 5) {
      throw new Error('Too many redirects followed');
    }

    const response = await (this.testSeams.fetchImpl ?? ((input, init) => globalThis.fetch(input, init)))(url, {
      method,
      headers,
      body,
      redirect: 'manual',
      signal,
    });

    if ([301, 302, 303, 307, 308].includes(response.status)) {
      const location = response.headers.get('location');
      if (location) {
        const nextUrl = new URL(location, url).toString();
        const validateRedirect = this.testSeams.validateRedirect ?? assertSafeOutboundUrl;
        await validateRedirect(nextUrl, { allowHttp: false });

        const nextOrigin = new URL(nextUrl).origin;
        const currentOrigin = new URL(url).origin;

        // Clone headers and remove Authorization if redirected to a different host
        const safeHeaders = { ...headers };
        if (nextOrigin !== currentOrigin) {
          delete safeHeaders['Authorization'];
          delete safeHeaders['authorization'];
          delete safeHeaders['Cookie'];
          delete safeHeaders['cookie'];
          delete safeHeaders['Proxy-Authorization'];
          delete safeHeaders['proxy-authorization'];
        }

        // 303 or 301/302 for POST traditionally transforms into GET
        const nextMethod = [301, 302, 303].includes(response.status) && method === 'POST' ? 'GET' : method;
        const nextBody = nextMethod === 'GET' ? undefined : body;

        try {
          await response.body?.cancel();
        } catch {
          // Best-effort cleanup to release underlying socket on redirect hop
        }

        return this.executeWithRedirectHandling(
          nextUrl,
          nextMethod,
          safeHeaders,
          nextBody,
          signal,
          redirectCount + 1
        );
      }
    }

    return response;
  }

  private validateTargetHost(url: string): void {
    try {
      const parsed = new URL(url);
      if (parsed.username || parsed.password) {
        throw new Error('SSRF Prevention: Embedded credentials in URL are forbidden');
      }
      const isProduction = process.env.NODE_ENV === 'production';
      if (isProduction && parsed.protocol !== 'https:') {
        throw new Error(`SSRF Prevention: Disallowed protocol "${parsed.protocol}" in production`);
      }
      const host = parsed.hostname.replace(/\.+$/, '').toLowerCase();
      const isLoopbackAllowed =
        !isProduction && (host === 'localhost' || host === '127.0.0.1' || host === '[::1]');
      const isAllowed = host === 'api.github.com' || host === 'github.com' || isLoopbackAllowed;

      if (!isAllowed) {
        throw new Error(`SSRF Prevention: Disallowed target host "${host}"`);
      }
    } catch (e: any) {
      if (e.message.startsWith('SSRF Prevention')) throw e;
      throw new Error(`Invalid URL: ${url}`);
    }
  }

  private async isRateLimitResponse(response: Response): Promise<boolean> {
    if (response.headers.get('x-ratelimit-remaining') === '0') return true;
    const clone = response.clone();
    try {
      const text = await clone.text();
      const lower = text.toLowerCase();
      return (
        lower.includes('secondary rate limit') ||
        lower.includes('api rate limit exceeded') ||
        lower.includes('rate limit exceeded') ||
        lower.includes('abuse detection') ||
        lower.includes('please wait a few minutes')
      );
    } catch {
      return false;
    }
  }

  private parseRetryAfter(headers: Headers): number | undefined {
    const val = headers.get('retry-after');
    if (val) {
      const seconds = Number(val);
      if (Number.isFinite(seconds)) return Math.max(0, Math.ceil(seconds));
      const date = Date.parse(val);
      if (Number.isFinite(date)) return Math.max(0, Math.ceil((date - Date.now()) / 1000));
    }
    const reset = Number(headers.get('x-ratelimit-reset'));
    return Number.isFinite(reset) && reset > 0
      ? Math.max(0, Math.ceil(reset - Date.now() / 1000))
      : undefined;
  }

  private calculateBackoff(attempt: number): number {
    const baseMs = 500;
    const factor = Math.pow(2, attempt);
    const jitter = Math.floor(Math.random() * 200);
    return Math.min(5000, baseMs * factor + jitter);
  }
}

async function readBoundedText(body: ReadableStream<Uint8Array>, maxBytes: number): Promise<string> {
  const reader = body.getReader();
  const decoder = new TextDecoder('utf-8');
  const parts: Uint8Array[] = [];
  const marker = '\n\n... [TRUNCATED]';
  const byteLimit = Math.max(0, maxBytes);
  let retained = 0;
  let truncated = false;

  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done || !value) break;
      const remaining = byteLimit - retained;
      if (remaining <= 0) {
        truncated = true;
        await reader.cancel();
        break;
      }
      const slice = value.subarray(0, remaining);
      parts.push(slice);
      retained += slice.byteLength;
      if (slice.byteLength < value.byteLength) {
        truncated = true;
        await reader.cancel();
        break;
      }
    }
  } finally {
    reader.releaseLock();
  }

  const output = new Uint8Array(retained);
  let offset = 0;
  for (const part of parts) {
    output.set(part, offset);
    offset += part.byteLength;
  }
  const markerBytes = Buffer.byteLength(marker, 'utf8');
  const finalContent = truncated
    ? output.subarray(0, Math.max(0, byteLimit - markerBytes))
    : output;
  const decoded = decoder.decode(finalContent);
  if (!truncated) return decoded;
  const suffix = markerBytes <= byteLimit ? marker : '';
  return decoded + suffix;
}

export const defaultGitHubApiClient = new GitHubApiClient();
