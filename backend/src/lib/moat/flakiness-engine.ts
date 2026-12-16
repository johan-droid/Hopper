/**
 * Heuristic Flakiness Engine: Computes a 2-99 additive heuristic score (not a
 * calibrated probability) based on observed CI signals:
 * 1. Same-SHA Retry Passes (Commit failed on attempt 1, passed on attempt 2)
 * 2. Cross-PR Spread (Same error signature across unrelated PRs)
 * 3. Default branch failure frequency (Occurring on main)
 * 4. Transient error pattern recognition (Timeouts, network resets, OOM, race conditions)
 */

export interface FlakinessInput {
  sameShaRetryPasses: number;
  uniquePrsAffected: number;
  totalOccurrences: number;
  mainBranchOccurrences: number;
  cleanedSnippet: string;
  /** Git branch partition: default_branch (e.g. main/master) vs feature pr_branch */
  branchClass?: 'default_branch' | 'pr_branch';
  /** CI rerun attempt (e.g. attempt 2 on the same commit SHA) */
  runAttempt?: number;
  commitSha?: string;
  /** Whether the files touched in the commit intersect with the failing test file/module */
  hasCodeChangeIntersection?: boolean;
  /** Consecutive clean commits on the default branch where pass/fail oscillated */
  consecutiveCleanBranchOscillations?: number;
}

export const TRANSIENT_PATTERNS: RegExp[] = [
  /timeout\s+of\s+\d+ms\s+exceeded/i,
  /ECONNRESET|ECONNREFUSED|ETIMEDOUT|EAI_AGAIN/i,
  /Test timeout of \d+ms exceeded/i,
  /waiting for (?:selector|locator|navigation)/i,
  /exit code 137/i, // Docker OOM / SIGKILL
  /Deadlock found when trying to get lock/i,
  /rate limit exceeded|429 Too Many Requests/i,
  /Connection reset by peer/i,
  /Socket closed unexpectedly/i,
];

export interface FlakinessAssessment {
  score: number;
  modelType: 'heuristic';
  historyStatus: 'insufficient_history' | 'observed';
  signals: string[];
}

export function assessFlakinessHeuristic(input: FlakinessInput): FlakinessAssessment {
  let score = 0;
  const signals: string[] = [];

  if (input.sameShaRetryPasses >= 2) {
    score += 75;
    signals.push(`same_sha_retry_passes=${input.sameShaRetryPasses} (+75)`);
  } else if (input.sameShaRetryPasses === 1) {
    score += 55;
    signals.push('same_sha_retry_passes=1 (+55)');
  } else if (input.runAttempt && input.runAttempt > 1) {
    score += 20;
    signals.push(`run_attempt=${input.runAttempt} (+20)`);
  }

  if (input.branchClass === 'default_branch') {
    if (input.hasCodeChangeIntersection === false) {
      score += 35;
      signals.push('default_branch_without_code_intersection (+35)');
    }
    if (input.consecutiveCleanBranchOscillations && input.consecutiveCleanBranchOscillations >= 1) {
      score += 20;
      signals.push(`branch_oscillations=${input.consecutiveCleanBranchOscillations} (+20)`);
    }
    if (input.mainBranchOccurrences >= 2) {
      score += 10;
      signals.push(`main_branch_occurrences=${input.mainBranchOccurrences} (+10)`);
    }
  }

  if (input.uniquePrsAffected >= 4) {
    score += 25;
    signals.push(`cross_pr_spread=${input.uniquePrsAffected} (+25)`);
  } else if (input.uniquePrsAffected >= 2) {
    score += 15;
    signals.push(`cross_pr_spread=${input.uniquePrsAffected} (+15)`);
  }

  const matchesTransient = TRANSIENT_PATTERNS.some((rx) => rx.test(input.cleanedSnippet));
  if (matchesTransient) {
    score += 20;
    signals.push('transient_log_pattern (+20)');
  }

  if (
    input.branchClass === 'pr_branch' &&
    input.hasCodeChangeIntersection === true &&
    input.sameShaRetryPasses === 0
  ) {
    score = Math.min(score, 15);
    signals.push('pr_branch_code_intersection_cap (<=15)');
  }

  const historyStatus: 'insufficient_history' | 'observed' =
    input.totalOccurrences < 2 && input.sameShaRetryPasses === 0
      ? 'insufficient_history'
      : 'observed';

  return {
    score: Math.min(99, Math.max(2, score)),
    modelType: 'heuristic',
    historyStatus,
    signals,
  };
}

export function calculateFlakinessScore(input: FlakinessInput): number {
  return assessFlakinessHeuristic(input).score;
}
