import { describe, it, expect } from 'vitest';
import { synthesizeDeterministicDiagnosis } from '../src/lib/ai/diagnose.js';
import { assessFlakinessHeuristic } from '../src/lib/moat/flakiness-engine.js';

interface BenchmarkCase {
  name: string;
  expectedCategory: string;
  snippet: string;
  exitCode?: number | null;
  sameShaRetryPasses?: number;
  computedFlakinessScore?: number;
}

const BENCHMARK_FIXTURES: BenchmarkCase[] = [
  {
    name: 'dependency_outage',
    expectedCategory: 'dependency_resolution',
    snippet: 'npm error code E404\nnpm error 404 Not Found - GET https://registry.npmjs.org/@hopper/missing-pkg',
  },
  {
    name: 'postgres_outage',
    expectedCategory: 'database_connectivity',
    snippet: 'Error: connect ECONNREFUSED 127.0.0.1:5432\n    at TCPConnectWrap.afterConnect',
  },
  {
    name: 'dns_failure',
    expectedCategory: 'network_infra',
    snippet: 'FetchError: request to https://api.github.com failed, reason: getaddrinfo EAI_AGAIN api.github.com',
  },
  {
    name: 'auth_failure',
    expectedCategory: 'auth_permission',
    snippet: 'HttpError: Resource not accessible by integration (HTTP 403: Forbidden)',
  },
  {
    name: 'missing_env_var',
    expectedCategory: 'env_config',
    snippet: 'Error: Missing required environment variable: DATABASE_URL',
  },
  {
    name: 'build_failure',
    expectedCategory: 'build_compile',
    snippet: 'Rollup failed to resolve import "./missing-module" from "src/index.ts"',
  },
  {
    name: 'test_assertion_failure',
    expectedCategory: 'test_assertion',
    snippet: 'FAIL tests/auth.test.ts\nAssertionError: expect(received).toEqual(expected)',
  },
  {
    name: 'typescript_failure',
    expectedCategory: 'build_compile',
    snippet: 'src/server/app.ts(42,5): error TS2345: Argument of type "number" is not assignable to parameter of type "string".',
  },
  {
    name: 'resource_exhaustion',
    expectedCategory: 'resource_exhaustion',
    snippet: 'FATAL ERROR: Reached heap limit Allocation failed - JavaScript heap out of memory',
    exitCode: 137,
  },
  {
    name: 'rate_limiting',
    expectedCategory: 'network_infra',
    snippet: 'GitHub API returned 429 Too Many Requests: API rate limit exceeded for installation',
  },
  {
    name: 'transient_network_error',
    expectedCategory: 'network_infra',
    snippet: 'Error: connect ETIMEDOUT 10.0.0.12:443',
  },
  {
    name: 'flaky_test',
    expectedCategory: 'flaky_test',
    snippet: 'Test timeout of 30000ms exceeded.\nwaiting for locator("button")',
    sameShaRetryPasses: 1,
    computedFlakinessScore: 75,
  },
  {
    name: 'unknown_failure',
    expectedCategory: 'unknown',
    snippet: 'Custom runner step exited unexpectedly with status 42',
    exitCode: 42,
  },
];

describe('Diagnosis Evaluation Benchmark (13 Labelled Fixtures)', () => {
  it('achieves 100% classification accuracy, 0 unsupported Redis/Mongo claims, and bounded heuristic confidence', () => {
    let correct = 0;
    let unsupportedClaims = 0;

    for (const fx of BENCHMARK_FIXTURES) {
      const diag = synthesizeDeterministicDiagnosis({
        workflowName: 'CI',
        jobName: 'verify',
        stepName: fx.name,
        exitCode: fx.exitCode ?? 1,
        commitSha: 'a'.repeat(40),
        modifiedFiles: [],
        historicalStats: {
          totalOccurrences: fx.sameShaRetryPasses ? 3 : 1,
          uniquePrsAffected: 1,
          sameShaRetryPasses: fx.sameShaRetryPasses ?? 0,
          computedFlakinessScore: fx.computedFlakinessScore ?? 2,
        },
        slicedLogSnippet: fx.snippet,
      });

      if (diag.error_category === fx.expectedCategory) {
        correct++;
      }

      // Must never fabricate Redis/MongoDB or 90%+ confidence in deterministic fallback
      if (/redis|mongodb/i.test(diag.root_cause_clues) && !/redis|mongodb/i.test(fx.snippet)) {
        unsupportedClaims++;
      }
      expect(diag.confidence.score).toBeLessThanOrEqual(65);
      expect(diag.confirmed_observations.length).toBeGreaterThan(0);
      expect(diag.alternative_hypotheses.length).toBeGreaterThan(0);
      expect(diag.disproving_evidence.length).toBeGreaterThan(0);

      if (fx.expectedCategory === 'unknown') {
        expect(diag.confidence.level).toBe('low');
        expect(diag.confidence.score).toBeLessThanOrEqual(25);
        expect(diag.uncertainty_warnings.length).toBeGreaterThan(0);
      }
    }

    expect(correct).toBe(BENCHMARK_FIXTURES.length);
    expect(unsupportedClaims).toBe(0);
  });

  it('distinguishes insufficient history from observed determinism in heuristic flakiness scoring', () => {
    const singleRun = assessFlakinessHeuristic({
      sameShaRetryPasses: 0,
      uniquePrsAffected: 1,
      totalOccurrences: 1,
      mainBranchOccurrences: 0,
      cleanedSnippet: 'Assertion failed',
    });
    expect(singleRun.modelType).toBe('heuristic');
    expect(singleRun.historyStatus).toBe('insufficient_history');

    // Aggregate counters alone cannot establish the recency of every sample.
    const aggregatesOnly = assessFlakinessHeuristic({
      sameShaRetryPasses: 1,
      uniquePrsAffected: 2,
      totalOccurrences: 4,
      mainBranchOccurrences: 1,
      cleanedSnippet: 'Assertion failed',
    });
    expect(aggregatesOnly.historyStatus).toBe('insufficient_history');
    expect(aggregatesOnly.classification).toBe('insufficient_data');

    const now = new Date();
    const observed = assessFlakinessHeuristic({
      sameShaRetryPasses: 1,
      uniquePrsAffected: 2,
      totalOccurrences: 4,
      mainBranchOccurrences: 1,
      cleanedSnippet: 'Assertion failed',
      observations: [
        { timestamp: new Date(now.getTime() - 3 * 24 * 60 * 60 * 1000), status: 'fail' },
        { timestamp: new Date(now.getTime() - 2 * 24 * 60 * 60 * 1000), status: 'pass' },
        { timestamp: new Date(now.getTime() - 1 * 24 * 60 * 60 * 1000), status: 'fail' },
      ],
      now,
    });
    expect(observed.historyStatus).toBe('observed');
    expect(observed.signals.length).toBeGreaterThanOrEqual(2);
  });
});
