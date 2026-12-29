import type { DiagnosisHistoryItem, Repository, WorkflowFailure } from '../../api/schema';

/**
 * Explicit completeness states for workspace aggregates. `partial` means some
 * backend request failed while other data was still usable; `unavailable`
 * means no failure data could be loaded at all. Neither ever collapses to an
 * empty list of "zero failures".
 */
export type DataState = 'loading' | 'empty' | 'complete' | 'sampled' | 'partial' | 'unavailable';

export interface DataStateInput {
  repositoryStatus: 'loading' | 'error' | 'success';
  repositoryCount: number;
  sampledCount: number;
  failureStatuses: Array<'loading' | 'error' | 'success'>;
  diagnosesStatus: 'loading' | 'error' | 'success';
  diagnosisCount?: number;
}

export function deriveDataState({
  repositoryStatus,
  repositoryCount,
  sampledCount,
  failureStatuses,
  diagnosesStatus,
  diagnosisCount = 0,
}: DataStateInput): DataState {
  if (
    repositoryStatus === 'loading' ||
    diagnosesStatus === 'loading' ||
    failureStatuses.some((status) => status === 'loading')
  ) {
    return 'loading';
  }
  if (repositoryStatus === 'error') return 'unavailable';

  const failureErrors = failureStatuses.filter((status) => status === 'error').length;
  const failureSuccesses = failureStatuses.filter((status) => status === 'success').length;
  if (failureErrors > 0 || diagnosesStatus === 'error') {
    const hasUsableData =
      failureSuccesses > 0 || (diagnosesStatus === 'success' && diagnosisCount > 0);
    return hasUsableData ? 'partial' : 'unavailable';
  }

  if (repositoryCount === 0 && failureSuccesses === 0 && diagnosisCount === 0) {
    return 'empty';
  }
  if (sampledCount < repositoryCount) return 'sampled';
  return 'complete';
}

export interface DiagnosedRate {
  /** Percent 0-100; null when there are no failures to score. */
  rate: number | null;
  matched: number;
  total: number;
}

/**
 * Matches stored diagnoses to failures strictly by `failureId`; diagnoses that
 * belong to other failures (or have no failure link) never inflate the rate.
 */
export function computeDiagnosedRate(
  failures: WorkflowFailure[],
  diagnoses: DiagnosisHistoryItem[]
): DiagnosedRate {
  const diagnosedFailureIds = new Set<string>();
  for (const diagnosis of diagnoses) {
    if (diagnosis.failureId) diagnosedFailureIds.add(diagnosis.failureId);
  }
  const matched = failures.filter((failure) => diagnosedFailureIds.has(failure.id)).length;
  return {
    rate: failures.length > 0 ? Math.round((matched / failures.length) * 100) : null,
    matched,
    total: failures.length,
  };
}

/**
 * Selects up to `maxRepos` repositories for dashboard aggregation, prioritizing
 * repositories that actually have recent diagnoses (so active repos like
 * `Fire-Crow-` are never pushed out by alphabetical ordering).
 */
export function selectReposForAggregate(
  repositories: Repository[],
  diagnoses: DiagnosisHistoryItem[],
  maxRepos = 8
): Repository[] {
  if (repositories.length <= maxRepos) return repositories;
  const byName = new Map(repositories.map((repo) => [repo.full_name.toLowerCase(), repo]));
  const selected: Repository[] = [];
  const seen = new Set<string>();

  for (const diag of diagnoses) {
    const name = diag.repoFullName?.toLowerCase();
    if (!name) continue;
    const repo = byName.get(name);
    if (repo && !seen.has(repo.id)) {
      seen.add(repo.id);
      selected.push(repo);
      if (selected.length >= maxRepos) return selected;
    }
  }

  for (const repo of repositories) {
    if (!seen.has(repo.id)) {
      seen.add(repo.id);
      selected.push(repo);
      if (selected.length >= maxRepos) break;
    }
  }
  return selected;
}

const DAY_MS = 24 * 60 * 60 * 1000;

export interface DayPoint {
  /** ISO calendar day (UTC), `YYYY-MM-DD`. */
  date: string;
  /** Short axis label, `MM-DD`. */
  label: string;
  value: number;
}

/**
 * One point per calendar day (UTC) for the last `days` days, oldest first,
 * zero-filled. A day with no recorded failure is a real zero for the sampled
 * repositories, so the strip never has gaps.
 */
export function dailySeries(failures: WorkflowFailure[], days: number, now: Date = new Date()): DayPoint[] {
  const todayStart = Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate());
  const counts = new Map<string, number>();
  for (const failure of failures) {
    const at = new Date(failure.failedAt).getTime();
    if (Number.isNaN(at)) continue;
    const key = new Date(at).toISOString().slice(0, 10);
    counts.set(key, (counts.get(key) ?? 0) + 1);
  }
  const points: DayPoint[] = [];
  for (let offset = days - 1; offset >= 0; offset -= 1) {
    const date = new Date(todayStart - offset * DAY_MS).toISOString().slice(0, 10);
    points.push({ date, label: date.slice(5), value: counts.get(date) ?? 0 });
  }
  return points;
}

export interface Delta {
  /** Signed change versus the previous period; null when there is no baseline. */
  percent: number | null;
  direction: 'up' | 'down' | 'flat' | 'none';
}

/** Percent change from `previous` to `recent`. No baseline means no claim. */
export function computeDelta(recent: number, previous: number): Delta {
  if (previous === 0) return { percent: null, direction: recent === 0 ? 'flat' : 'none' };
  const percent = Math.round(((recent - previous) / previous) * 100);
  return { percent, direction: percent > 0 ? 'up' : percent < 0 ? 'down' : 'flat' };
}

export interface SignatureRow {
  signature: string;
  category: string;
  occurrences: number;
  maxFlakiness: number;
  rootCause: string;
  repoFullName: string | null;
  lastSeenAt: string;
}

/**
 * Groups stored diagnoses by canonical signature and ranks by recurrence.
 * Signatures seen only once are kept (ranked last) so a quiet workspace still
 * shows its newest findings instead of an empty card.
 */
export function topSignatures(diagnoses: DiagnosisHistoryItem[], limit = 5): SignatureRow[] {
  const groups = new Map<string, SignatureRow>();
  for (const diagnosis of diagnoses) {
    const signature = diagnosis.signatureHash;
    if (!signature) continue;
    const flakiness = Number(diagnosis.flakinessScore) || 0;
    const existing = groups.get(signature);
    if (!existing) {
      groups.set(signature, {
        signature,
        category: diagnosis.errorCategory || 'unknown',
        occurrences: 1,
        maxFlakiness: flakiness,
        rootCause: diagnosis.rootCauseClues,
        repoFullName: diagnosis.repoFullName ?? null,
        lastSeenAt: diagnosis.createdAt,
      });
      continue;
    }
    existing.occurrences += 1;
    existing.maxFlakiness = Math.max(existing.maxFlakiness, flakiness);
    if (new Date(diagnosis.createdAt).getTime() > new Date(existing.lastSeenAt).getTime()) {
      existing.lastSeenAt = diagnosis.createdAt;
      existing.rootCause = diagnosis.rootCauseClues;
      existing.repoFullName = diagnosis.repoFullName ?? existing.repoFullName;
    }
  }
  return [...groups.values()]
    .sort(
      (a, b) =>
        b.occurrences - a.occurrences ||
        new Date(b.lastSeenAt).getTime() - new Date(a.lastSeenAt).getTime()
    )
    .slice(0, limit);
}

export interface RepoPulse {
  repoId: string;
  fullName: string;
  isActive: boolean;
  /** False when the per-repository failure request failed; counts are unknown, not zero. */
  available: boolean;
  failures: number;
  lastFailureAt: string | null;
  /** Daily counts across the window, for the row sparkline. */
  trend: number[];
}

/** Failure counts per repository inside the window, busiest first. */
export function repoPulse(
  repos: Array<{ id: string; full_name: string; is_active: boolean }>,
  failuresByRepo: Map<string, WorkflowFailure[]>,
  days: number,
  now: Date = new Date(),
  unavailableRepoIds: ReadonlySet<string> = new Set()
): RepoPulse[] {
  const cutoff = now.getTime() - days * DAY_MS;
  return repos
    .map((repo) => {
      const available = !unavailableRepoIds.has(repo.id);
      const inWindow = available
        ? (failuresByRepo.get(repo.id) ?? []).filter((failure) => {
            const at = new Date(failure.failedAt).getTime();
            return !Number.isNaN(at) && at >= cutoff;
          })
        : [];
      const times = inWindow.map((failure) => new Date(failure.failedAt).getTime());
      return {
        repoId: repo.id,
        fullName: repo.full_name,
        isActive: repo.is_active,
        available,
        failures: inWindow.length,
        lastFailureAt: times.length ? new Date(Math.max(...times)).toISOString() : null,
        trend: available ? dailySeries(inWindow, days, now).map((point) => point.value) : [],
      };
    })
    .sort(
      (a, b) =>
        Number(b.available) - Number(a.available) ||
        b.failures - a.failures ||
        a.fullName.localeCompare(b.fullName)
    );
}

/** Mean duration (ms) of failures that report one; null without any. */
export function meanFailureDuration(failures: WorkflowFailure[]): number | null {
  const durations = failures
    .map((failure) => failure.durationMs)
    .filter((value): value is number => typeof value === 'number' && value > 0);
  if (durations.length === 0) return null;
  return Math.round(durations.reduce((sum, value) => sum + value, 0) / durations.length);
}

export interface DailyOutcomePoint {
  /** ISO calendar day (UTC), `YYYY-MM-DD`. */
  date: string;
  /** Short axis label, `MM-DD`. */
  label: string;
  /** Recorded events with non-zero exit code (or missing exit code). */
  failed: number;
  /** Recorded events with exit code 0. */
  passed: number;
  /** Total recorded events on this UTC day (`failed + passed`). */
  total: number;
  /**
   * True when `failed >= 3` and `failed >= priorWindowMean * 2`.
   * Explicit, deterministic rule — never marks small 0→1 blips as regressions.
   */
  isRegressionSpike: boolean;
}

/**
 * Daily UTC outcome counts across the selected `days` window, oldest first.
 * Uses only real recorded events; never fabricates or smooths counts.
 */
export function dailyOutcomeSeries(
  failures: WorkflowFailure[],
  days: number,
  now: Date = new Date()
): DailyOutcomePoint[] {
  const todayStart = Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate());
  const failedCounts = new Map<string, number>();
  const passedCounts = new Map<string, number>();

  for (const failure of failures) {
    const at = new Date(failure.failedAt).getTime();
    if (Number.isNaN(at)) continue;
    const key = new Date(at).toISOString().slice(0, 10);
    if (failure.exitCode === 0) {
      passedCounts.set(key, (passedCounts.get(key) ?? 0) + 1);
    } else {
      failedCounts.set(key, (failedCounts.get(key) ?? 0) + 1);
    }
  }

  const raw: Array<Omit<DailyOutcomePoint, 'isRegressionSpike'>> = [];
  for (let offset = days - 1; offset >= 0; offset -= 1) {
    const date = new Date(todayStart - offset * DAY_MS).toISOString().slice(0, 10);
    const failed = failedCounts.get(date) ?? 0;
    const passed = passedCounts.get(date) ?? 0;
    raw.push({
      date,
      label: date.slice(5),
      failed,
      passed,
      total: failed + passed,
    });
  }

  return raw.map((point, index) => {
    const prior = raw.slice(0, index);
    const priorMean =
      prior.length > 0 ? prior.reduce((sum, item) => sum + item.failed, 0) / prior.length : 0;
    const isRegressionSpike =
      prior.length >= 3 && point.failed >= 3 && point.failed >= Math.max(priorMean * 2, 3);
    return { ...point, isRegressionSpike };
  });
}
