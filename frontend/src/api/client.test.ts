import { afterEach, describe, expect, it, vi } from 'vitest';
import { z } from 'zod';
import { ApiError, request, setUnauthorizedHandler } from './client';

const jsonResponse = (body: unknown, status: number) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });

describe('API unified error envelope', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    setUnauthorizedHandler(null);
  });

  it.each([
    [400, 'BAD_REQUEST'],
    [401, 'UNAUTHENTICATED'],
    [403, 'FORBIDDEN'],
    [404, 'NOT_FOUND'],
    [409, 'CONFLICT'],
    [413, 'PAYLOAD_TOO_LARGE'],
    [429, 'RATE_LIMIT_EXCEEDED'],
    [503, 'SESSION_REVOCATION_UNAVAILABLE'],
  ])('parses status %s with code, details, and requestId', async (status, code) => {
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue(
        jsonResponse(
          {
            success: false,
            error: {
              code,
              message: `Server message for ${status}`,
              details: { field: 'value' },
            },
            requestId: `req-${status}`,
          },
          status
        )
      )
    );

    await expect(
      request('/api/test', { method: 'GET' }, z.object({ ok: z.boolean() }))
    ).rejects.toMatchObject({
      name: 'ApiError',
      status,
      code,
      details: { field: 'value' },
      requestId: `req-${status}`,
      message: `Server message for ${status}`,
    });
  });

  it('exposes status helpers and falls back to x-request-id header', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue(
        new Response(JSON.stringify({ success: false, error: { code: 'INTERNAL', message: 'Boom' } }), {
          status: 500,
          headers: { 'Content-Type': 'application/json', 'x-request-id': 'hdr-500' },
        })
      )
    );

    try {
      await request('/api/test', { method: 'GET' }, z.object({ ok: z.boolean() }));
      throw new Error('expected request to fail');
    } catch (error) {
      expect(error).toBeInstanceOf(ApiError);
      const apiError = error as ApiError;
      expect(apiError.status).toBe(500);
      expect(apiError.requestId).toBe('hdr-500');
      expect(apiError.isServerError).toBe(true);
      expect(apiError.isRateLimited).toBe(false);
    }
  });

  it('calls the single 401 handler and does not loop', async () => {
    const handler = vi.fn();
    setUnauthorizedHandler(handler);
    vi.stubGlobal(
      'fetch',
      vi.fn().mockImplementation(() =>
        Promise.resolve(
          jsonResponse(
            { success: false, error: { code: 'UNAUTHENTICATED', message: 'Expired' }, requestId: 'r1' },
            401
          )
        )
      )
    );

    await expect(request('/api/repositories', { method: 'GET' }, z.any())).rejects.toMatchObject({
      status: 401,
    });
    expect(handler).toHaveBeenCalledTimes(1);
  });

  it('honours a caller AbortSignal without replacing it with the timeout controller', async () => {
    const controller = new AbortController();
    const fetchMock = vi.fn().mockImplementation((_url: string, init: RequestInit) => {
      return new Promise((_resolve, reject) => {
        const abort = () =>
          reject(Object.assign(new Error('Aborted'), { name: 'AbortError' }));
        if (init.signal?.aborted) {
          abort();
          return;
        }
        init.signal?.addEventListener('abort', abort);
      });
    });
    vi.stubGlobal('fetch', fetchMock);

    const pending = request('/api/slow', { method: 'GET', signal: controller.signal }, z.any());
    await Promise.resolve();
    controller.abort();

    await expect(pending).rejects.toMatchObject({ status: 0, code: 'aborted' });
  });
});
