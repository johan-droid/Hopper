import { describe, it, expect } from 'vitest';
import {
  computeDelta,
  dailySeries,
  meanFailureDuration,
  repoPulse,
  topSignatures,
} from './dashboard-data';
import type { DiagnosisHistoryItem, WorkflowFailure } from '../../api/schema';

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
