import { describe, it, expect, afterEach, vi } from 'vitest';
import {
  streamLogWithHeadTailBuffer,
  fetchJobLogStream,
  SAMPLE_RAW_LOGS,
} from '../src/lib/github/log-fetcher.js';
import { defaultGitHubApiClient } from '../src/lib/github/api-client.js';
import { GitHubApiError } from '../src/lib/github/api-client.js';
import { PermanentJobError, TransientRetryableError } from '../src/queue/types.js';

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

    it('captures a 10 MB stream into a small bounded head/tail result', async () => {
      const result = await streamLogWithHeadTailBuffer(streamOf('x'.repeat(10 * 1024 * 1024)), 1024, 2048);
      expect(result).toContain('[TRUNCATED');
      expect(Buffer.byteLength(result, 'utf8')).toBeLessThan(3_300);
    });
  });

  describe('fetchJobLogStream error and size paths', () => {
    const options = {
      installationToken: 'fixture-github-installation-token-live',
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

      const log = await fetchJobLogStream({ ...options, installationToken: 'placeholder-github-installation-token:test' });
      expect(log).toBe(SAMPLE_RAW_LOGS.jest_assertion_fail);
      expect(requestSpy).not.toHaveBeenCalled();
    });

    it('retries a not-ready 202 response briefly before returning the ready log', async () => {
      const requestSpy = vi.spyOn(defaultGitHubApiClient, 'request')
        .mockResolvedValueOnce({ status: 202, rawText: '', data: '' } as never)
        .mockResolvedValueOnce({ status: 200, rawText: 'FAIL test: expected true', data: '' } as never);

      await expect(fetchJobLogStream(options)).resolves.toContain('FAIL test');
      expect(requestSpy).toHaveBeenCalledTimes(2);
    });

    it('classifies 410 as permanent and an exhausted 202 race as retryable', async () => {
      vi.spyOn(defaultGitHubApiClient, 'request').mockRejectedValue(
        new GitHubApiError(410, 'Gone', 'expired', new Headers())
      );
      await expect(fetchJobLogStream(options)).rejects.toBeInstanceOf(PermanentJobError);

      vi.restoreAllMocks();
      vi.spyOn(defaultGitHubApiClient, 'request').mockResolvedValue({
        status: 202,
        rawText: '',
        data: '',
      } as never);
      await expect(fetchJobLogStream(options)).rejects.toBeInstanceOf(TransientRetryableError);
    });

    it('unwraps per-job logs for workflow_run events without [object Object] coercion and retries 202', async () => {
      let job101Calls = 0;
      const requestSpy = vi.spyOn(defaultGitHubApiClient, 'request').mockImplementation(async (url: string) => {
        if (url.includes('/actions/runs/999888/jobs')) {
          return {
            status: 200,
            data: {
              jobs: [
                { id: 101, conclusion: 'failure' },
                { id: 102, conclusion: 'success' },
                { id: 103, conclusion: 'failure' },
              ],
            },
          } as never;
        }
        if (url.includes('/actions/jobs/101/logs')) {
          job101Calls += 1;
          if (job101Calls === 1) {
            return { status: 202, rawText: '', data: '' } as never;
          }
          return { status: 200, rawText: 'FAIL backend format check', data: '' } as never;
        }
        if (url.includes('/actions/jobs/103/logs')) {
          return { status: 200, rawText: 'FAIL frontend unit test', data: '' } as never;
        }
        throw new Error(`Unexpected URL: ${url}`);
      });

      const combined = await fetchJobLogStream({
        ...options,
        githubRunId: 999888,
        workflowRunEvent: true,
      });

      expect(combined).toContain('--- Failed job 101 ---\nFAIL backend format check');
      expect(combined).toContain('--- Failed job 103 ---\nFAIL frontend unit test');
      expect(combined).not.toContain('[object Object]');
      expect(job101Calls).toBe(2);
      expect(requestSpy).toHaveBeenCalledTimes(4);
    });
  });
});
