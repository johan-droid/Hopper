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
  /** Callers partition records by workspace/repo/workflow/job/signature. */
  partitionKey?: string;
  /** Age of newest observation; stale history is treated as insufficient. */
  newestObservationAgeDays?: number;
  observations?: Array<{ timestamp: Date; status: 'pass' | 'fail' }>;
  now?: Date;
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
  classification: 'deterministic' | 'flaky' | 'infra_transient' | 'insufficient_data';
  partitionKey?: string;
}

export function assessFlakinessHeuristic(input: FlakinessInput): FlakinessAssessment {
  let score = 0;
  const signals: string[] = [];

  const infra = /exit code 137|oom-kill|runner lost|runner.*disconnect|ECONNRESET|ETIMEDOUT|EAI_AGAIN|HTTP 5\d\d|registry.*(?:unavailable|timeout)|service unavailable/i.test(input.cleanedSnippet);
  const now = (input.now ?? new Date()).getTime();
  const windowMs = 30 * 24 * 60 * 60 * 1000;
  const recentObservations = input.observations?.filter((o) => {
    const timestamp = o.timestamp instanceof Date ? o.timestamp.getTime() : NaN;
    return Number.isFinite(timestamp) && timestamp <= now && now - timestamp <= windowMs;
  });
  // The DB stores aggregate counters plus first_seen_at/last_seen_at, not
  // per-run observations. The caller can only establish recency of the latest
  // aggregate update; it cannot claim every counter falls inside this window.
  // Aggregated counts are never treated as a count of recent samples: a fresh
  // last_seen_at only proves one recent event, not the age of every counter.
  const freshCount = recentObservations ? recentObservations.length : 0;
  const enough = freshCount >= 3;
  if (infra) return { score: 2, modelType: 'heuristic', historyStatus: enough ? 'observed' : 'insufficient_history', signals: ['infrastructure_transient'], classification: 'infra_transient', partitionKey: input.partitionKey };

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
    !enough
      ? 'insufficient_history'
      : 'observed';

  return {
    score: Math.min(99, Math.max(2, score)),
    modelType: 'heuristic',
    historyStatus,
    signals,
    classification: !enough ? 'insufficient_data' : input.sameShaRetryPasses > 0 || (input.consecutiveCleanBranchOscillations ?? 0) >= 2 ? 'flaky' : 'deterministic',
    partitionKey: input.partitionKey,
  };
}

export function calculateFlakinessScore(input: FlakinessInput): number {
  return assessFlakinessHeuristic(input).score;
}
