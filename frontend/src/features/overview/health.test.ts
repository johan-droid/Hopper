import { describe, it, expect } from 'vitest';
import { computeHealthSummary, splitByWindow } from './health';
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

describe('splitByWindow', () => {
  it('splits failures into the recent window and the equally sized prior one', () => {
    const rows = [
      failure({ id: 'new', failedAt: new Date(NOW.getTime() - 1 * DAY).toISOString() }),
      failure({ id: 'edge', failedAt: new Date(NOW.getTime() - 14 * DAY).toISOString() }),
      failure({ id: 'old', failedAt: new Date(NOW.getTime() - 15 * DAY).toISOString() }),
      failure({ id: 'ancient', failedAt: new Date(NOW.getTime() - 40 * DAY).toISOString() }),
    ];

    const { recent, previous } = splitByWindow(rows, NOW, 14);
    expect(recent.map((row) => row.id)).toEqual(['new', 'edge']);
    expect(previous.map((row) => row.id)).toEqual(['old']);
  });

  it('ignores rows with unparseable timestamps instead of guessing', () => {
    const { recent, previous } = splitByWindow([failure({ failedAt: 'not-a-date' })], NOW, 14);
    expect(recent).toHaveLength(0);
    expect(previous).toHaveLength(0);
  });
});

describe('computeHealthSummary', () => {
  it('reports no signal when there is nothing to score', () => {
    const summary = computeHealthSummary({ failures: [], diagnoses: [], now: NOW });
    expect(summary.score).toBeNull();
    expect(summary.verdict.tone).toBe('neutral');
    expect(summary.trend).toBe('unknown');
    expect(summary.topCategories).toEqual([]);
  });

  it('scores a quiet, improving workspace as calm', () => {
    const summary = computeHealthSummary({
      failures: [
        failure({ id: 'old1', failedAt: new Date(NOW.getTime() - 20 * DAY).toISOString() }),
        failure({ id: 'old2', failedAt: new Date(NOW.getTime() - 22 * DAY).toISOString() }),
        failure({ id: 'old3', failedAt: new Date(NOW.getTime() - 24 * DAY).toISOString() }),
        failure({ id: 'new1', failedAt: new Date(NOW.getTime() - 2 * DAY).toISOString() }),
      ],
      diagnoses: [diagnosis({ id: 'd1' })],
      now: NOW,
      windowDays: 14,
    });

    expect(summary.trend).toBe('improving');
    expect(summary.recentCount).toBe(1);
    expect(summary.previousCount).toBe(3);
    expect(summary.verdict.label).toBe('Calm');
    expect(summary.score).toBeGreaterThanOrEqual(80);
  });

  it('scores a worsening, repeating workspace as under pressure', () => {
    const summary = computeHealthSummary({
      failures: [
        failure({ id: 'new1', failedAt: new Date(NOW.getTime() - 1 * DAY).toISOString() }),
        failure({ id: 'new2', failedAt: new Date(NOW.getTime() - 2 * DAY).toISOString() }),
        failure({ id: 'new3', failedAt: new Date(NOW.getTime() - 3 * DAY).toISOString() }),
        failure({ id: 'old1', failedAt: new Date(NOW.getTime() - 18 * DAY).toISOString() }),
        failure({ id: 'old2', failedAt: new Date(NOW.getTime() - 20 * DAY).toISOString() }),
      ],
      diagnoses: [
        diagnosis({ id: 'd1', signatureHash: 'sig-a', errorCategory: 'timeout' }),
        diagnosis({ id: 'd2', signatureHash: 'sig-a', errorCategory: 'timeout' }),
        diagnosis({ id: 'd3', signatureHash: 'sig-b', errorCategory: 'infra' }),
      ],
      now: NOW,
      windowDays: 14,
    });

    expect(summary.trend).toBe('worsening');
    expect(summary.repeatShare).toBeCloseTo(2 / 3);
    expect(summary.verdict.label).toBe('Under pressure');
    expect(summary.score).toBeLessThan(55);
    expect(summary.topCategories[0]).toEqual({ category: 'timeout', count: 2 });
  });

  it('treats a first burst with no prior baseline as unknown, not a trend', () => {
    const summary = computeHealthSummary({
      failures: [failure({ failedAt: new Date(NOW.getTime() - 1 * DAY).toISOString() })],
      diagnoses: [],
      now: NOW,
      windowDays: 14,
    });

    expect(summary.trend).toBe('unknown');
    expect(summary.verdict.label).toBe('Calm');
  });
});
