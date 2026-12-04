import { describe, it, expect, afterEach, vi } from 'vitest';
import {
  streamLogWithHeadTailBuffer,
  fetchJobLogStream,
  SAMPLE_RAW_LOGS,
} from '../src/lib/github/log-fetcher.js';
import { defaultGitHubApiClient } from '../src/lib/github/api-client.js';

const streamOf = (...chunks: string[]): ReadableStream<Uint8Array> => {
  const encoder = new TextEncoder();
  return new ReadableStream({
    start(controller) {
      for (const chunk of chunks) controller.enqueue(encoder.encode(chunk));
      controller.close();
    },
  });
};

describe('log-fetcher', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  describe('streamLogWithHeadTailBuffer', () => {
    it('returns the exact content when the log fits in head + tail buffers', async () => {
      const content = 'HEAD-MARKER'.padEnd(64, 'a') + 'TAIL-MARKER'.padEnd(86, 'b');
      const result = await streamLogWithHeadTailBuffer(streamOf(content), 64, 128);
      expect(result).toBe(content);
    });

    it('keeps head and tail of a large log and reports the truncated byte count', async () => {
      const head = 'H'.repeat(64);
      const middle = 'm'.repeat(808);
      const tail = 'T'.repeat(128);
      const result = await streamLogWithHeadTailBuffer(streamOf(head + middle + tail), 64, 128);

      expect(result.startsWith(head)).toBe(true);
      expect(result.endsWith(tail)).toBe(true);
      expect(result).toContain('... [TRUNCATED 808 BYTES OF INTERMEDIATE BUILD LOGS] ...');
      // Bounded output: head + marker + tail, never the whole input.
      expect(result.length).toBeLessThan(64 + 128 + 200);
    });

    it('reassembles correctly across many small chunks', async () => {
      const parts = Array.from({ length: 50 }, (_, i) => `line-${i};`);
      const content = parts.join('');
      const result = await streamLogWithHeadTailBuffer(streamOf(...parts), 1_000, 1_000);
      expect(result).toBe(content);
    });
  });

  describe('fetchJobLogStream error and size paths', () => {
    const options = {
      installationToken: 'ghs_live_test_token',
      repoFullName: 'acme/service',
      jobId: 424242,
    };

    it('falls back to the synthetic sample on a 404 outside production', async () => {
      vi.spyOn(defaultGitHubApiClient, 'request').mockRejectedValue(
        Object.assign(new Error('Not Found'), { status: 404 })
      );

      const log = await fetchJobLogStream(options);
      expect(log).toBe(SAMPLE_RAW_LOGS.jest_assertion_fail);
    });

    it('falls back to the synthetic sample when GitHub rate-limits the installation', async () => {
      vi.spyOn(defaultGitHubApiClient, 'request').mockRejectedValue(
        new Error('API rate limit exceeded for installation 12345')
      );

      const log = await fetchJobLogStream(options);
      expect(log).toBe(SAMPLE_RAW_LOGS.jest_assertion_fail);
    });

    it('bounds an oversized response to the tail maxBytes', async () => {
      const oversized = 'x'.repeat(2_500);
      vi.spyOn(defaultGitHubApiClient, 'request').mockResolvedValue({
        rawText: oversized,
        data: '',
      } as never);

      const log = await fetchJobLogStream({ ...options, maxBytes: 1_000 });
      expect(log).toHaveLength(1_000);
      expect(log).toBe('x'.repeat(1_000));
    });

    it('returns the sample immediately for mock tokens without contacting GitHub', async () => {
      const requestSpy = vi.spyOn(defaultGitHubApiClient, 'request');

      const log = await fetchJobLogStream({ ...options, installationToken: 'ghs_mock_token' });
      expect(log).toBe(SAMPLE_RAW_LOGS.jest_assertion_fail);
      expect(requestSpy).not.toHaveBeenCalled();
    });
  });
});
