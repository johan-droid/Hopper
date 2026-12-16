import { describe, it, expect } from 'vitest';
import { assessFlakinessHeuristic, calculateFlakinessScore } from '../src/lib/moat/flakiness-engine.js';

describe('Flakiness Engine', () => {
  it('should score high confidence (>70%) for multiple same-SHA retry passes', () => {
    const score = calculateFlakinessScore({
      sameShaRetryPasses: 2,
      uniquePrsAffected: 1,
      totalOccurrences: 3,
      mainBranchOccurrences: 0,
      cleanedSnippet: 'Assertion failed',
    });
    expect(score).toBeGreaterThanOrEqual(75);
  });

  it('should boost flakiness score when transient timeout / network patterns exist', () => {
    const baseScore = calculateFlakinessScore({
      sameShaRetryPasses: 0,
      uniquePrsAffected: 1,
      totalOccurrences: 1,
      mainBranchOccurrences: 0,
      cleanedSnippet: 'Deterministic syntax error in build',
    });

    const transientScore = calculateFlakinessScore({
      sameShaRetryPasses: 0,
      uniquePrsAffected: 1,
      totalOccurrences: 1,
      mainBranchOccurrences: 0,
      cleanedSnippet: 'ETIMEDOUT: Test timeout of 30000ms exceeded',
    });

    expect(transientScore).toBe(baseScore);
    expect(assessFlakinessHeuristic({
      sameShaRetryPasses: 0, uniquePrsAffected: 1, totalOccurrences: 1,
      mainBranchOccurrences: 0, cleanedSnippet: 'ETIMEDOUT: Test timeout of 30000ms exceeded',
    }).classification).toBe('infra_transient');
  });

  it('should bound score between 2 and 99', () => {
    const minScore = calculateFlakinessScore({
      sameShaRetryPasses: 0,
      uniquePrsAffected: 0,
      totalOccurrences: 0,
      mainBranchOccurrences: 0,
      cleanedSnippet: 'clean',
    });
    expect(minScore).toBeGreaterThanOrEqual(2);

    const maxScore = calculateFlakinessScore({
      sameShaRetryPasses: 10,
      uniquePrsAffected: 10,
      totalOccurrences: 100,
      mainBranchOccurrences: 10,
      cleanedSnippet: 'timeout of 5000ms exceeded ECONNRESET exit code 137',
    });
    expect(maxScore).toBeLessThanOrEqual(99);
  });

  it('should suppress flakiness score for developer-induced PR branch code breakage', () => {
    const score = calculateFlakinessScore({
      sameShaRetryPasses: 0,
      uniquePrsAffected: 1,
      totalOccurrences: 5,
      mainBranchOccurrences: 0,
      branchClass: 'pr_branch',
      hasCodeChangeIntersection: true,
      cleanedSnippet: 'AssertionError in auth.spec.ts: expected true to equal false',
    });
    expect(score).toBeLessThanOrEqual(15);
  });

  it('should boost flakiness score when default branch fails without code intersection', () => {
    const score = calculateFlakinessScore({
      sameShaRetryPasses: 0,
      uniquePrsAffected: 1,
      totalOccurrences: 2,
      mainBranchOccurrences: 2,
      branchClass: 'default_branch',
      hasCodeChangeIntersection: false,
      cleanedSnippet: 'ETIMEDOUT: Connection reset by peer',
    });
    expect(score).toBeLessThanOrEqual(2);
  });

  it('classifies history conservatively and separates infra failures', () => {
    const now = new Date('2026-12-17T00:00:00Z');
    const assess = (totalOccurrences: number, passes: number, log = 'AssertionError') => assessFlakinessHeuristic({
      sameShaRetryPasses: passes, uniquePrsAffected: 1, totalOccurrences,
      mainBranchOccurrences: 0, cleanedSnippet: log, partitionKey: 'repo:job:step:signature', newestObservationAgeDays: 0, now,
      observations: Array.from({ length: totalOccurrences }, (_, i) => ({ timestamp: new Date(now.getTime() - i * 1000), status: i % 2 ? 'pass' as const : 'fail' as const })),
    });
    expect(assess(1, 0).classification).toBe('insufficient_data');
    expect(assess(4, 1).classification).toBe('flaky');
    expect(assess(4, 0).classification).toBe('deterministic');
    expect(assess(4, 0, 'exit code 137').classification).toBe('infra_transient');
    expect(assess(4, 0).partitionKey).toBe('repo:job:step:signature');
  });

  it('uses timestamped observations and an injectable clock for its 30-day window', () => {
    const now = new Date('2026-12-17T00:00:00Z');
    const result = assessFlakinessHeuristic({
      sameShaRetryPasses: 1, uniquePrsAffected: 1, totalOccurrences: 20,
      mainBranchOccurrences: 0, cleanedSnippet: 'AssertionError', now,
      observations: [
        { timestamp: new Date('2026-12-01T00:00:00Z'), status: 'fail' },
        { timestamp: new Date('2026-12-02T00:00:00Z'), status: 'pass' },
        { timestamp: new Date('2026-12-03T00:00:00Z'), status: 'fail' },
        { timestamp: new Date('2026-11-01T00:00:00Z'), status: 'fail' },
      ],
    });
    expect(result.classification).toBe('flaky');
    expect(assessFlakinessHeuristic({
      sameShaRetryPasses: 10, uniquePrsAffected: 10, totalOccurrences: 20,
      mainBranchOccurrences: 0, cleanedSnippet: 'AssertionError', now,
      observations: [{ timestamp: new Date('2026-11-01T00:00:00Z'), status: 'fail' }],
    }).classification).toBe('insufficient_data');
  });
});
