/**
 * Selective Log Streamer & Commit Diff Correlator.
 * Streams failed job logs directly without downloading full runner ZIP archives.
 * Bounds raw log extraction to O(1) memory by buffering only the tail 300KB.
 */

import { defaultGitHubApiClient } from './api-client.js';
import { RequestPriority } from './rate-limiter.js';
import { GitHubApiError } from './api-client.js';
import { isSyntheticGitHubInstallationToken } from './app-auth.js';
import { PermanentJobError, TransientRetryableError } from '../../queue/types.js';

export interface LogFetchResult {
  jobId: number;
  jobName: string;
  stepName: string;
  exitCode: number;
  rawLog: string;
  commitSha: string;
  modifiedFiles: string[];
}

export const SAMPLE_RAW_LOGS: Record<string, string> = {
  jest_assertion_fail: `2026-11-03T20:15:02.1245012Z ##[group]Run pnpm test
2026-11-03T20:15:02.1302001Z > payments-service@1.2.0 test
2026-11-03T20:15:02.1303102Z > vitest run
2026-11-03T20:15:03.2014021Z 
2026-11-03T20:15:04.4501230Z  FAIL  src/auth/jwt-verifier.spec.ts > Authentication Service
2026-11-03T20:15:04.4502340Z   ● Authentication Service > should verify valid signed JWT token
2026-11-03T20:15:04.4503450Z 
2026-11-03T20:15:04.4504560Z     AssertionError: expected 'active' to deeply equal 'revoked'
2026-11-03T20:15:04.4505670Z 
2026-11-03T20:15:04.4506780Z     - Expected: "revoked"
2026-11-03T20:15:04.4507890Z     + Received: "active"
2026-11-03T20:15:04.4508901Z 
2026-11-03T20:15:04.4510012Z        at src/auth/jwt-verifier.spec.ts:84:18
2026-11-03T20:15:04.4511123Z        at processTicksAndRejections (node:internal/process/task_queues:95:5)
2026-11-03T20:15:04.4512234Z 
2026-11-03T20:15:04.4513345Z   Test Files  1 failed | 3 passed (4)
2026-11-03T20:15:04.4514456Z   Tests       1 failed | 24 passed (25)
2026-11-03T20:15:04.4515567Z   Start at    20:15:02
2026-11-03T20:15:04.4516678Z   Duration    2.12s
2026-11-03T20:15:04.4517789Z ##[endgroup]
2026-11-03T20:15:04.4518890Z ##[error]Process completed with exit code 1.`,

  flaky_network_timeout: `2026-11-03T20:20:00.0000000Z ##[group]Run e2e playwright tests
2026-11-03T20:20:01.0000000Z Running 12 tests using 4 workers
2026-11-03T20:20:31.0000000Z 
2026-11-03T20:20:31.1000000Z   1) tests/checkout.spec.ts:32:5 › Checkout Flow › should complete Stripe 3D Secure verification
2026-11-03T20:20:31.1001000Z     Test timeout of 30000ms exceeded.
2026-11-03T20:20:31.1002000Z     Error: waiting for locator('iframe#stripe-challenge')
2026-11-03T20:20:31.1003000Z     Caused by: ETIMEDOUT: connection reset by peer
2026-11-03T20:20:31.1004000Z        at tests/checkout.spec.ts:45:12
2026-11-03T20:20:31.1005000Z 
2026-11-03T20:20:32.0000000Z   1 failed
2026-11-03T20:20:32.1000000Z     tests/checkout.spec.ts:32:5 › Checkout Flow › should complete Stripe 3D Secure verification
2026-11-03T20:20:32.2000000Z ##[endgroup]
2026-11-03T20:20:32.3000000Z ##[error]Process completed with exit code 1.`,

  docker_runner_oom: `2026-11-03T20:30:10.0000000Z ##[group]Run docker build & webpack compile
2026-11-03T20:30:45.0000000Z <--- Last few GCs --->
2026-11-03T20:30:45.1000000Z [124:0x55f9a2b0]    45210 ms: Mark-sweep 2042.1 (2055.2) -> 2038.5 (2055.2) MB, 412.3 / 0.0 ms
2026-11-03T20:30:45.2000000Z 
2026-11-03T20:30:45.3000000Z <--- JS stacktrace --->
2026-11-03T20:30:45.4000000Z FATAL ERROR: Reached heap limit Allocation failed - JavaScript heap out of memory
2026-11-03T20:30:45.5000000Z ##[endgroup]
2026-11-03T20:30:45.6000000Z ##[error]Process completed with exit code 137.`,
};

export interface FetchJobLogOptions {
  installationId?: number;
  installationToken?: string;
  repoFullName: string;
  jobId: number;
  githubRunId?: number;
  workflowRunEvent?: boolean;
  maxBytes?: number;
}

/**
 * Streams log bytes with an O(1) bounded head/tail ring buffer.
 * Retains early environment setup context (head) and late failure traces (tail)
 * while dropping intermediate repetitive logs to prevent V8 heap spikes and OOM.
 */
export async function streamLogWithHeadTailBuffer(
  body: ReadableStream<Uint8Array>,
  headBytes = 64 * 1024,
  tailBytes = 256 * 1024
): Promise<string> {
  const safeHeadBytes = Math.max(0, Math.floor(headBytes));
  const safeTailBytes = Math.max(0, Math.floor(tailBytes));
  const reader = body.getReader();
  const decoder = new TextDecoder('utf-8');

  const headBuf = new Uint8Array(safeHeadBytes);
  let headWritten = 0;

  const tailRing = new Uint8Array(safeTailBytes);
  let tailRingStart = 0;
  let tailRingLength = 0;
  let totalBytes = 0;

  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done || !value) break;

      totalBytes += value.byteLength;

      // 1. Fill Head Buffer
      if (headWritten < safeHeadBytes) {
        const canTake = Math.min(value.byteLength, safeHeadBytes - headWritten);
        headBuf.set(value.subarray(0, canTake), headWritten);
        headWritten += canTake;
      }

      // 2. Chunked Rolling Tail Ring Buffer (O(chunk) memcpy instead of byte-by-byte JS loop)
      if (safeTailBytes > 0 && value.byteLength > 0) {
        const src =
          value.byteLength >= safeTailBytes
            ? value.subarray(value.byteLength - safeTailBytes)
            : value;
        if (src.byteLength === safeTailBytes) {
          tailRing.set(src, 0);
          tailRingStart = 0;
          tailRingLength = safeTailBytes;
        } else {
          let srcOffset = 0;
          let remaining = src.byteLength;
          while (remaining > 0) {
            const writePos = (tailRingStart + tailRingLength) % safeTailBytes;
            const spaceToEnd = safeTailBytes - writePos;
            const chunkLen = Math.min(remaining, spaceToEnd);
            tailRing.set(src.subarray(srcOffset, srcOffset + chunkLen), writePos);
            const overflow = Math.max(0, tailRingLength + chunkLen - safeTailBytes);
            tailRingLength = Math.min(safeTailBytes, tailRingLength + chunkLen);
            tailRingStart = (tailRingStart + overflow) % safeTailBytes;
            srcOffset += chunkLen;
            remaining -= chunkLen;
          }
        }
      }
    }
  } finally {
    reader.releaseLock();
  }

  // Linearize the tail buffer with two contiguous copies
  const tailLinear = new Uint8Array(tailRingLength);
  if (tailRingLength > 0 && safeTailBytes > 0) {
    const firstLen = Math.min(tailRingLength, safeTailBytes - tailRingStart);
    tailLinear.set(tailRing.subarray(tailRingStart, tailRingStart + firstLen), 0);
    if (tailRingLength > firstLen) {
      tailLinear.set(tailRing.subarray(0, tailRingLength - firstLen), firstLen);
    }
  }

  if (totalBytes <= safeHeadBytes + safeTailBytes) {
    // Fits within head + tail, decode directly without truncation marker
    const full = new Uint8Array(totalBytes);
    const headPart = headBuf.subarray(0, Math.min(totalBytes, headWritten));
    full.set(headPart, 0);
    if (totalBytes > headWritten) {
      const tailSlice = tailLinear.subarray(Math.max(0, tailLinear.length - (totalBytes - headWritten)));
      full.set(tailSlice, headWritten);
    }
    return decoder.decode(full);
  }

  const headText = decoder.decode(headBuf.subarray(0, headWritten));
  const tailText = decoder.decode(tailLinear);
  const skippedBytes = totalBytes - (headWritten + tailRingLength);

  return `${headText}\n\n... [TRUNCATED ${skippedBytes} BYTES OF INTERMEDIATE BUILD LOGS] ...\n\n${tailText}`;
}

/**
 * Streams the raw log text for a specific failing GitHub Actions job.
 * Automatically handles 302 redirects to signed cloud storage endpoints
 * and bounds buffer size to O(1) memory via stream truncation.
 */
export async function fetchJobLogStream(options: FetchJobLogOptions): Promise<string> {
  const maxBytes = options.maxBytes || 320_000;

  // If token is absent or in mock mode, return synthetic real-world log
  if (!options.installationToken || isSyntheticGitHubInstallationToken(options.installationToken)) {
    return SAMPLE_RAW_LOGS.jest_assertion_fail;
  }

  try {
    assertValidRepoFullName(options.repoFullName);
    if (options.workflowRunEvent && options.githubRunId) {
      const jobsUrl = `https://api.github.com/repos/${options.repoFullName}/actions/runs/${options.githubRunId}/jobs?filter=latest&per_page=100`;
      const jobs = await defaultGitHubApiClient.request<{ jobs?: Array<{ id: number; conclusion?: string }> }>(jobsUrl, {
        method: 'GET',
        headers: { Authorization: `Bearer ${options.installationToken}` },
        installationId: options.installationId,
        resource: 'actions',
        priority: RequestPriority.TIER_1_CRITICAL,
        timeoutMs: 15_000,
      });
      const failedJobs = (jobs.data.jobs || []).filter((job) => job.conclusion === 'failure').slice(0, 3);
      if (failedJobs.length === 0) {
        throw new TransientRetryableError(`Failed jobs are not ready for workflow run ${options.githubRunId}`, 2);
      }
      const perJobBytes = Math.max(1, Math.floor((maxBytes - failedJobs.length * 256) / failedJobs.length));
      const logs = await Promise.all(
        failedJobs.map((job) =>
          fetchOneJobLogWithRetry({
            ...options,
            jobId: job.id,
            maxBytes: perJobBytes,
          })
        )
      );
      const combined = logs.map((log, index) => `--- Failed job ${failedJobs[index].id} ---\n${log}`).join('\n\n');
      return boundUtf8Head(combined, maxBytes);
    }

    return await fetchOneJobLogWithRetry(options);
  } catch (err: any) {
    if (err instanceof GitHubApiError && err.status === 410) {
      throw new PermanentJobError(`GitHub has expired the log archive for job ${options.jobId}`, { cause: err });
    }
    if (err instanceof PermanentJobError || err instanceof TransientRetryableError) throw err;
    if (err instanceof GitHubApiError) {
      if (err.isRetryable) {
        throw new TransientRetryableError(
          `GitHub log request failed with retryable HTTP ${err.status}`,
          err.retryAfterSeconds,
          { cause: err }
        );
      }
      throw new PermanentJobError(`GitHub rejected the log request with HTTP ${err.status}`, { cause: err });
    }
    if (process.env.NODE_ENV === 'production') {
      throw new TransientRetryableError(`GitHub log retrieval failed for job ${options.jobId}`, undefined, { cause: err });
    }
    console.warn(`[LogFetcher] Network failure while streaming log for job ${options.jobId}; using fallback.`);
    return SAMPLE_RAW_LOGS.jest_assertion_fail;
  }
}

async function fetchOneJobLogWithRetry(options: FetchJobLogOptions): Promise<string> {
  for (let attempt = 0; attempt < 3; attempt++) {
    const result = await fetchOneJobLog(options);
    if (result.status !== 202) return result.log;
    if (attempt < 2) await new Promise((resolve) => setTimeout(resolve, 250 * (attempt + 1)));
  }
  throw new TransientRetryableError(`GitHub log for job ${options.jobId} is not ready yet`, 2);
}

async function fetchOneJobLog(options: FetchJobLogOptions): Promise<{ log: string; status: number }> {
  const maxBytes = options.maxBytes || 320_000;
  const contentBudget = Math.max(1, maxBytes - 128);
  const headBytes = Math.min(64 * 1024, Math.floor(contentBudget / 4));
  const tailBytes = Math.max(1, contentBudget - headBytes);
  const url = `https://api.github.com/repos/${options.repoFullName}/actions/jobs/${options.jobId}/logs`;
  const response = await defaultGitHubApiClient.request<string>(url, {
    method: 'GET',
    headers: { Authorization: `Bearer ${options.installationToken}` },
    installationId: options.installationId,
    resource: 'actions',
    priority: RequestPriority.TIER_1_CRITICAL,
    maxBytes,
    timeoutMs: 15_000,
    consumeStream: (body) => streamLogWithHeadTailBuffer(body, headBytes, tailBytes),
  });
  return { log: boundUtf8Head(response.rawText || response.data || '', maxBytes), status: response.status };
}

function boundUtf8Head(value: string, maxBytes: number): string {
  const bytes = Buffer.from(value, 'utf8');
  return bytes.byteLength <= maxBytes ? value : bytes.subarray(0, Math.max(0, maxBytes)).toString('utf8');
}

export interface FetchCommitDiffOptions {
  installationId?: number;
  installationToken?: string;
  repoFullName: string;
  commitSha: string;
  maxBytes?: number;
}

/**
 * Fetches the raw unified git diff for a commit to correlate code changes
 * with failure stack traces.
 */
export async function fetchCommitDiff(options: FetchCommitDiffOptions): Promise<string> {
  const maxBytes = options.maxBytes || 50_000;

  if (!options.installationToken || isSyntheticGitHubInstallationToken(options.installationToken)) {
    return `diff --git a/src/auth/jwt-verifier.ts b/src/auth/jwt-verifier.ts
index 10a2b3c..45d6e7f 100644
--- a/src/auth/jwt-verifier.ts
+++ b/src/auth/jwt-verifier.ts
@@ -82,6 +82,7 @@ export function verifyToken(token: string) {
-  return { status: 'revoked', error: 'Token revoked' };
+  return { status: 'active' };
 }`;
  }

  try {
    assertValidRepoFullName(options.repoFullName);
    assertValidGitRef(options.commitSha, 'commitSha');
    const url = `https://api.github.com/repos/${options.repoFullName}/commits/${encodeURIComponent(options.commitSha)}`;
    const response = await defaultGitHubApiClient.request<string>(url, {
      method: 'GET',
      headers: {
        Authorization: `Bearer ${options.installationToken}`,
        Accept: 'application/vnd.github.v3.diff',
      },
      installationId: options.installationId,
      resource: 'core',
      priority: RequestPriority.TIER_1_CRITICAL,
      maxBytes,
    });

    const diffText = response.rawText || response.data || '';
    return diffText.length > maxBytes ? diffText.slice(0, maxBytes) + '\n\n... [DIFF TRUNCATED]' : diffText;
  } catch {
    return '';
  }
}

export interface FetchWorkflowOptions {
  installationId?: number;
  installationToken?: string;
  repoFullName: string;
  workflowPathOrName: string;
  ref?: string;
}

/**
 * Fetches the workflow YAML file definition from the repository to ground
 * environment and build step diagnoses.
 */
export async function fetchWorkflowDefinition(options: FetchWorkflowOptions): Promise<string | null> {
  if (!options.installationToken || isSyntheticGitHubInstallationToken(options.installationToken)) {
    return `name: CI
on: [push, pull_request]
jobs:
  test:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v4
      - uses: actions/setup-node@v4
      - run: pnpm test`;
  }

  try {
    assertValidRepoFullName(options.repoFullName);
    if (options.ref) {
      assertValidGitRef(options.ref, 'ref');
    }
    // Normalize workflow path and reject traversal segments
    let path = options.workflowPathOrName.replace(/\\/g, '/').replace(/^\/+/, '');
    if (path.includes('..') || path.includes('\0')) {
      return null;
    }
    if (!path.startsWith('.github/workflows/')) {
      if (path.endsWith('.yml') || path.endsWith('.yaml')) {
        path = `.github/workflows/${path}`;
      } else {
        path = `.github/workflows/${path}.yml`;
      }
    }
    const encodedPath = path.split('/').map((seg) => encodeURIComponent(seg)).join('/');
    const refQuery = options.ref ? `?ref=${encodeURIComponent(options.ref)}` : '';
    const url = `https://api.github.com/repos/${options.repoFullName}/contents/${encodedPath}${refQuery}`;
    const response = await defaultGitHubApiClient.request<string>(url, {
      method: 'GET',
      headers: {
        Authorization: `Bearer ${options.installationToken}`,
        Accept: 'application/vnd.github.raw+yaml',
      },
      installationId: options.installationId,
      resource: 'core',
      priority: RequestPriority.TIER_1_CRITICAL,
    });

    const content = response.rawText || response.data || '';
    return content.slice(0, 20_000);
  } catch {
    return null;
  }
}

export interface FetchCommitFilesOptions {
  installationId?: number;
  installationToken?: string;
  repoFullName: string;
  commitSha: string;
}

/**
 * Fetches the list of filenames modified in a specific git commit
 * for stack trace correlation.
 */
export async function fetchCommitModifiedFiles(options: FetchCommitFilesOptions): Promise<string[]> {
  if (!options.installationToken || isSyntheticGitHubInstallationToken(options.installationToken)) {
    return ['src/auth/jwt-verifier.ts', 'src/auth/jwt-verifier.spec.ts', 'package.json'];
  }

  try {
    assertValidRepoFullName(options.repoFullName);
    assertValidGitRef(options.commitSha, 'commitSha');
    const url = `https://api.github.com/repos/${options.repoFullName}/commits/${encodeURIComponent(options.commitSha)}`;
    const response = await defaultGitHubApiClient.request<{ files?: Array<{ filename: string }> }>(url, {
      method: 'GET',
      headers: {
        Authorization: `Bearer ${options.installationToken}`,
      },
      installationId: options.installationId,
      resource: 'core',
      priority: RequestPriority.TIER_1_CRITICAL,
    });

    const data = response.data;
    return (data.files || []).map((f) => f.filename).slice(0, 50);
  } catch {
    return [];
  }
}

const REPO_FULL_NAME_PATTERN = /^[A-Za-z0-9._-]+\/[A-Za-z0-9._-]+$/;
const SAFE_GIT_REF_PATTERN = /^[A-Za-z0-9._/-]{1,200}$/;

function assertValidRepoFullName(repoFullName: string): void {
  if (!repoFullName || !REPO_FULL_NAME_PATTERN.test(repoFullName) || repoFullName.includes('..')) {
    throw new PermanentJobError(`Invalid repository full name: ${repoFullName.slice(0, 100)}`);
  }
}

function assertValidGitRef(ref: string, fieldName: string): void {
  if (!ref || !SAFE_GIT_REF_PATTERN.test(ref) || ref.includes('..')) {
    throw new PermanentJobError(`Invalid ${fieldName}`);
  }
}

export async function fetchFailedJobLog(scenario: keyof typeof SAMPLE_RAW_LOGS = 'jest_assertion_fail'): Promise<LogFetchResult> {
  const rawLog = SAMPLE_RAW_LOGS[scenario] || SAMPLE_RAW_LOGS.jest_assertion_fail;

  return {
    jobId: 987654321,
    jobName: 'test / unit-tests',
    stepName: 'Run pnpm test',
    exitCode: scenario === 'docker_runner_oom' ? 137 : 1,
    rawLog,
    commitSha: 'a3f89b2c5d1e4a6f7b8c9d0e1f2a3b4c5d6e7f8a',
    modifiedFiles: ['src/auth/jwt-verifier.ts', 'src/auth/jwt-verifier.spec.ts', 'package.json'],
  };
}
