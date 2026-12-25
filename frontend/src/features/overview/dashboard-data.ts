import type { DiagnosisHistoryItem, Repository, WorkflowFailure } from '../../api/schema';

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
  now: Date = new Date()
): RepoPulse[] {
  const cutoff = now.getTime() - days * DAY_MS;
  return repos
    .map((repo) => {
      const inWindow = (failuresByRepo.get(repo.id) ?? []).filter((failure) => {
        const at = new Date(failure.failedAt).getTime();
        return !Number.isNaN(at) && at >= cutoff;
      });
      const times = inWindow.map((failure) => new Date(failure.failedAt).getTime());
      return {
        repoId: repo.id,
        fullName: repo.full_name,
        isActive: repo.is_active,
        failures: inWindow.length,
        lastFailureAt: times.length ? new Date(Math.max(...times)).toISOString() : null,
        trend: dailySeries(inWindow, days, now).map((point) => point.value),
      };
    })
    .sort((a, b) => b.failures - a.failures || a.fullName.localeCompare(b.fullName));
}

/** Mean duration (ms) of failures that report one; null without any. */
export function meanFailureDuration(failures: WorkflowFailure[]): number | null {
  const durations = failures
    .map((failure) => failure.durationMs)
    .filter((value): value is number => typeof value === 'number' && value > 0);
  if (durations.length === 0) return null;
  return Math.round(durations.reduce((sum, value) => sum + value, 0) / durations.length);
}
