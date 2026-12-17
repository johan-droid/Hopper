import { describe, it, expect } from 'vitest';
import {
  renderGitHubPrComment,
  STICKY_COMMENT_MARKER,
  createGitHubCheckRun,
  triggerWorkflowRerun,
} from '../src/lib/github/pr-reporter.js';
import { DiagnosisOutputSchema } from '../src/lib/ai/diagnose.js';

describe('Sticky PR Comment Reporter', () => {
  const mockDiagnosis = DiagnosisOutputSchema.parse({
    error_category: 'test_assertion' as const,
    root_cause_clues: 'JWT token expired unexpectedly.',
    likely_flaky_test: {
      test_name: 'src/auth/jwt.spec.ts',
      is_likely_flaky: false,
      reasoning: 'Deterministic assertion error.',
    },
    relevant_log_lines: [
      { line_number: 14, content: 'FAIL auth.spec.ts', explanation: 'Suite failure' },
      { line_number: 15, content: 'AssertionError: expected true', explanation: 'Mismatch' },
      { line_number: 16, content: 'exit code 1', explanation: 'Exit status' },
    ],
    suggested_next_check: 'Check JWT expiration setting.',
    local_repro_command: 'npx vitest run src/auth/jwt.spec.ts',
  });

  it('should render sticky marker tag and markdown table', () => {
    const comment = renderGitHubPrComment({
      repoFullName: 'acme/repo',
      workflowName: 'CI',
      jobName: 'test',
      stepName: 'run vitest',
      commitSha: 'a1b2c3d4e5f6',
      runUrl: 'https://github.com/acme/repo/actions/runs/1',
      dashboardReportUrl: 'https://hopper.dev/reports/123',
      flakinessScore: 20,
      historicalStats: { totalOccurrences: 1, uniquePrsAffected: 1, sameShaRetryPasses: 0 },
      diagnosis: mockDiagnosis,
    });

    expect(comment).toContain(STICKY_COMMENT_MARKER);
    expect(comment).toContain('### ⚡ CI Failure Report');
    expect(comment).toContain('Deterministic Failure (80% confidence)');
    expect(comment).toContain('npx vitest run src/auth/jwt.spec.ts');
  });

  it('shows full cross-run history to every user with no paywall or upgrade prompt', () => {
    const comment = renderGitHubPrComment({
      repoFullName: 'acme/repo',
      workflowName: 'CI',
      jobName: 'test',
      stepName: 'run vitest',
      commitSha: 'a1b2c3d4e5f6',
      runUrl: 'https://github.com/acme/repo/actions/runs/1',
      dashboardReportUrl: 'https://hopper.dev/reports/123',
      flakinessScore: 85,
      historicalStats: { totalOccurrences: 12, uniquePrsAffected: 5, sameShaRetryPasses: 3 },
      diagnosis: mockDiagnosis,
    });

    expect(comment).toContain(
      '📊 **Cross-Run History:** Seen **12x** across **5 PRs** (3 same-SHA retry passes)'
    );
    expect(comment).not.toMatch(/unlock|\$9\/mo|upgrade to|paywall|billing/i);
  });

  it('renders structured flakiness and grounding warnings, escapes untrusted Markdown, and caps the comment', () => {
    const base = {
      repoFullName: 'acme/repo',
      workflowName: 'CI',
      jobName: 'test `\n<!-- inject -->',
      stepName: 'run vitest',
      commitSha: 'a1b2c3d4e5f6',
      runUrl: 'https://github.com/acme/repo/actions/runs/1',
      dashboardReportUrl: 'https://hopper.dev/reports/123',
      flakinessScore: 88,
      flakinessClassification: 'flaky' as const,
      historicalStats: { totalOccurrences: 12, uniquePrsAffected: 5, sameShaRetryPasses: 3 },
    };
    const diagnosis = DiagnosisOutputSchema.parse({
        ...mockDiagnosis,
        root_cause_clues: '<img src=x onerror=alert(1)>',
        grounding_verified: false,
    });
    const comment = renderGitHubPrComment({ ...base, diagnosis });

    expect(comment).toContain('Flaky Pattern (88% heuristic score)');
    expect(comment).toContain('Evidence grounding warning');
    expect(comment).toContain('&lt;img');
    expect(comment).not.toContain('<img src=');
    expect(comment).not.toContain('<!-- inject -->');

    const oversized = renderGitHubPrComment({
      ...base,
      diagnosis: DiagnosisOutputSchema.parse({ ...diagnosis, root_cause_clues: 'x'.repeat(70_000) }),
    });
    expect(oversized.length).toBeLessThanOrEqual(60_000);
  });

  it('should generate GitHub Check Run with inline annotations in mock mode', async () => {
    const res = await createGitHubCheckRun({
      installationToken: 'placeholder-github-installation-token:test',
      repoFullName: 'acme/repo',
      commitSha: 'a1b2c3d4e5f6',
      diagnosis: mockDiagnosis,
      flakinessScore: 85,
    });

    expect(res.checkRunId).toBe(999900001);
    expect(res.url).toContain('https://github.com/acme/repo/runs/mock');
  });

  it('should trigger workflow rerun only when auto_retry_policy is active and flakiness >= 85%', async () => {
    // 1. Policy disabled
    const disabled = await triggerWorkflowRerun({
      installationToken: 'placeholder-github-installation-token:test',
      repoFullName: 'acme/repo',
      runId: 12345,
      flakinessScore: 90,
      autoRetryPolicy: false,
    });
    expect(disabled.triggered).toBe(false);
    expect(disabled.reason).toContain('Auto-retry policy is disabled');

    // 2. Score below threshold
    const lowScore = await triggerWorkflowRerun({
      installationToken: 'placeholder-github-installation-token:test',
      repoFullName: 'acme/repo',
      runId: 12345,
      flakinessScore: 70,
      autoRetryPolicy: true,
    });
    expect(lowScore.triggered).toBe(false);
    expect(lowScore.reason).toContain('below the automated rerun threshold');

    // 3. High flakiness with policy enabled
    const triggered = await triggerWorkflowRerun({
      installationToken: 'placeholder-github-installation-token:test',
      repoFullName: 'acme/repo',
      runId: 12345,
      flakinessScore: 88,
      autoRetryPolicy: true,
    });
    expect(triggered.triggered).toBe(true);
    expect(triggered.reason).toContain('Mock rerun triggered successfully');
  });
});
