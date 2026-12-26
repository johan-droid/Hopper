import { describe, it, expect } from 'vitest';
import {
  computeDelta,
  computeDiagnosedRate,
  dailySeries,
  deriveDataState,
  meanFailureDuration,
  repoPulse,
  selectReposForAggregate,
  topSignatures,
} from './dashboard-data';
import type { DiagnosisHistoryItem, Repository, WorkflowFailure } from '../../api/schema';

const NOW = new Date('2026-11-06T12:00:00Z');
const DAY = 24 * 60 * 60 * 1000;

const failure = (overrides: Partial<WorkflowFailure> = {}): WorkflowFailure => ({
  id: 'f1',
  githubRunId: 1,
  commitSha: 'abc1234',
  branch: 'main',
  failedAt: '2026-11-05T10:00:00Z',
  sanitizedLogSnippet: 'boom',
  ...overrides,
});

const diagnosis = (overrides: Partial<DiagnosisHistoryItem> = {}): DiagnosisHistoryItem => ({
  id: 'd1',
  rootCauseClues: 'database unreachable',
  createdAt: '2026-11-05T10:00:00Z',
  errorCategory: 'infra',
  flakinessScore: 10,
  ...overrides,
});

describe('dailySeries', () => {
  it('zero-fills every day in the window, oldest first', () => {
    const points = dailySeries([failure({ failedAt: '2026-11-05T01:00:00Z' })], 3, NOW);
    expect(points.map((p) => p.date)).toEqual(['2026-11-04', '2026-11-05', '2026-11-06']);
    expect(points.map((p) => p.value)).toEqual([0, 1, 0]);
  });

  it('ignores unparseable timestamps', () => {
    const points = dailySeries([failure({ failedAt: 'nope' })], 2, NOW);
    expect(points.every((p) => p.value === 0)).toBe(true);
  });
});

describe('computeDelta', () => {
  it('reports no baseline instead of inventing a percentage', () => {
    expect(computeDelta(4, 0)).toEqual({ percent: null, direction: 'none' });
    expect(computeDelta(0, 0)).toEqual({ percent: null, direction: 'flat' });
  });

  it('reports signed change against the previous period', () => {
    expect(computeDelta(6, 4)).toEqual({ percent: 50, direction: 'up' });
    expect(computeDelta(2, 4)).toEqual({ percent: -50, direction: 'down' });
    expect(computeDelta(4, 4)).toEqual({ percent: 0, direction: 'flat' });
  });
});

describe('topSignatures', () => {
  it('groups by signature and ranks by recurrence', () => {
    const rows = topSignatures([
      diagnosis({ id: 'a', signatureHash: 'sig-a', flakinessScore: 20 }),
      diagnosis({ id: 'b', signatureHash: 'sig-b' }),
      diagnosis({ id: 'c', signatureHash: 'sig-a', flakinessScore: 70, createdAt: '2026-11-06T09:00:00Z' }),
    ]);
    expect(rows[0]).toMatchObject({ signature: 'sig-a', occurrences: 2, maxFlakiness: 70 });
    expect(rows[1]).toMatchObject({ signature: 'sig-b', occurrences: 1 });
  });

  it('skips diagnoses without a signature and honours the limit', () => {
    const rows = topSignatures(
      [
        diagnosis({ id: 'a', signatureHash: null }),
        diagnosis({ id: 'b', signatureHash: 'x' }),
        diagnosis({ id: 'c', signatureHash: 'y' }),
      ],
      1
    );
    expect(rows).toHaveLength(1);
  });
});

describe('repoPulse', () => {
  it('counts only failures inside the window and sorts busiest first', () => {
    const repos = [
      { id: 'r1', full_name: 'acme/api', is_active: true },
      { id: 'r2', full_name: 'acme/web', is_active: true },
    ];
    const byRepo = new Map<string, WorkflowFailure[]>([
      ['r1', [failure({ id: 'old', failedAt: new Date(NOW.getTime() - 20 * DAY).toISOString() })]],
      [
        'r2',
        [
          failure({ id: 'n1', failedAt: new Date(NOW.getTime() - 1 * DAY).toISOString() }),
          failure({ id: 'n2', failedAt: new Date(NOW.getTime() - 2 * DAY).toISOString() }),
        ],
      ],
    ]);
    const pulse = repoPulse(repos, byRepo, 7, NOW);
    expect(pulse.map((p) => [p.fullName, p.failures])).toEqual([
      ['acme/web', 2],
      ['acme/api', 0],
    ]);
    expect(pulse[0].trend).toHaveLength(7);
  });
});

describe('meanFailureDuration', () => {
  it('averages reported durations and returns null without any', () => {
    expect(meanFailureDuration([failure({ durationMs: 1000 }), failure({ durationMs: 3000 })])).toBe(2000);
    expect(meanFailureDuration([failure()])).toBeNull();
  });
});

const repo = (id: string, fullName: string): Repository => ({
  id,
  org_id: 'org-1',
  github_repo_id: 1,
  full_name: fullName,
  default_branch: 'main',
  is_active: true,
  created_at: '2026-11-01T00:00:00Z',
});

describe('selectReposForAggregate', () => {
  it('caps aggregation at 8 and prioritizes repositories with diagnoses', () => {
    const repositories = Array.from({ length: 12 }, (_, index) =>
      repo(`r${index}`, `acme/repo-${index}`)
    );
    const diagnoses = [
      diagnosis({ id: 'd-hot', repoFullName: 'acme/repo-11' }),
      diagnosis({ id: 'd-warm', repoFullName: 'acme/repo-9' }),
    ];
    const selected = selectReposForAggregate(repositories, diagnoses, 8);
    expect(selected).toHaveLength(8);
    expect(selected.slice(0, 2).map((item) => item.full_name)).toEqual([
      'acme/repo-11',
      'acme/repo-9',
    ]);
    expect(new Set(selected.map((item) => item.id)).size).toBe(8);
  });

  it('returns every repository when there are 8 or fewer', () => {
    const repositories = Array.from({ length: 8 }, (_, index) =>
      repo(`r${index}`, `acme/repo-${index}`)
    );
    expect(selectReposForAggregate(repositories, [], 8)).toHaveLength(8);
  });
});

describe('deriveDataState', () => {
  const base = {
    repositoryStatus: 'success' as const,
    repositoryCount: 2,
    sampledCount: 2,
    failureStatuses: ['success', 'success'] as Array<'loading' | 'error' | 'success'>,
    diagnosesStatus: 'success' as const,
    diagnosisCount: 1,
  };

  it('distinguishes loading, empty, complete, and sampled', () => {
    expect(deriveDataState({ ...base, failureStatuses: ['loading', 'success'] })).toBe('loading');
    expect(deriveDataState({ ...base, diagnosesStatus: 'loading' })).toBe('loading');
    expect(
      deriveDataState({
        ...base,
        repositoryCount: 0,
        sampledCount: 0,
        failureStatuses: [],
        diagnosisCount: 0,
      })
    ).toBe('empty');
    expect(deriveDataState(base)).toBe('complete');
    expect(
      deriveDataState({
        ...base,
        repositoryCount: 12,
        sampledCount: 8,
        failureStatuses: Array.from({ length: 8 }, () => 'success' as const),
      })
    ).toBe('sampled');
  });

  it('marks partial when some queries fail and unavailable when no failure data loads', () => {
    expect(deriveDataState({ ...base, failureStatuses: ['error', 'success'] })).toBe('partial');
    expect(deriveDataState({ ...base, diagnosesStatus: 'error' })).toBe('partial');
    expect(
      deriveDataState({
        ...base,
        failureStatuses: ['error', 'error'],
        diagnosesStatus: 'error',
        diagnosisCount: 0,
      })
    ).toBe('unavailable');
    expect(
      deriveDataState({
        ...base,
        repositoryStatus: 'error',
        failureStatuses: [],
      })
    ).toBe('unavailable');
  });

  it('keeps partial precedence over sampled and unavailable over empty when diagnoses fail', () => {
    expect(
      deriveDataState({
        repositoryCount: 12,
        sampledCount: 8,
        repositoryStatus: 'success',
        failureStatuses: ['error', 'success', 'success', 'success', 'success', 'success', 'success', 'success'],
        diagnosesStatus: 'success',
        diagnosisCount: 3,
      })
    ).toBe('partial');
    expect(
      deriveDataState({
        repositoryCount: 0,
        sampledCount: 0,
        repositoryStatus: 'success',
        failureStatuses: [],
        diagnosesStatus: 'error',
        diagnosisCount: 0,
      })
    ).toBe('unavailable');
  });
});

describe('computeDiagnosedRate', () => {
  it('returns null without failures and ignores diagnoses that match no failure', () => {
    expect(computeDiagnosedRate([], [diagnosis({ failureId: 'f1' })])).toEqual({
      rate: null,
      matched: 0,
      total: 0,
    });
    const result = computeDiagnosedRate(
      [failure({ id: 'f1' }), failure({ id: 'f2' }), failure({ id: 'f3' })],
      [
        diagnosis({ id: 'd1', failureId: 'f1' }),
        diagnosis({ id: 'd2', failureId: 'other-failure' }),
        diagnosis({ id: 'd3' }),
      ]
    );
    expect(result).toEqual({ rate: 33, matched: 1, total: 3 });
  });

  it('rounds the share of failures with a stored diagnosis', () => {
    expect(
      computeDiagnosedRate(
        [failure({ id: 'f1' }), failure({ id: 'f2' }), failure({ id: 'f3' })],
        [diagnosis({ failureId: 'f1' }), diagnosis({ failureId: 'f2' })]
      )
    ).toEqual({ rate: 67, matched: 2, total: 3 });
  });
});

describe('repoPulse availability', () => {
  it('marks failed repository feeds unavailable instead of reporting zero failures', () => {
    const repos = [
      { id: 'r1', full_name: 'acme/api', is_active: true },
      { id: 'r2', full_name: 'acme/web', is_active: true },
    ];
    const byRepo = new Map<string, WorkflowFailure[]>([
      ['r1', [failure({ failedAt: '2026-11-05T10:00:00Z' })]],
    ]);
    const pulse = repoPulse(repos, byRepo, 7, NOW, new Set(['r2']));
    expect(pulse[0]).toMatchObject({ repoId: 'r1', available: true, failures: 1 });
    expect(pulse[1]).toMatchObject({ repoId: 'r2', available: false, failures: 0, trend: [] });
    expect(pulse[1].trend).toEqual([]);
  });
});
