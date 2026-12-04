import type { WorkflowFailure, DiagnosisHistoryItem } from '../../api/schema';
import { countByCategory } from '../../lib/filters';

export type TrendDirection = 'improving' | 'steady' | 'worsening' | 'unknown';

export type VerdictTone = 'success' | 'warning' | 'danger' | 'neutral';

export interface HealthVerdict {
  label: string;
  tone: VerdictTone;
  sentence: string;
}

export interface HealthSummary {
  verdict: HealthVerdict;
  /** 0-100 heuristic; null when there is no data to score at all. */
  score: number | null;
  trend: TrendDirection;
  trendSentence: string;
  recentCount: number;
  previousCount: number;
  /** Share of diagnoses that repeat a signature (0-1); null without diagnoses. */
  repeatShare: number | null;
  topCategories: Array<{ category: string; count: number }>;
}

const clamp = (value: number, min: number, max: number) => Math.min(max, Math.max(min, value));

/**
 * Splits a failure feed into the most recent window and the equally sized
 * period before it. Both halves are returned so the page can chart the whole
 * window while the summary compares the halves.
 */
export function splitByWindow(
  failures: WorkflowFailure[],
  now: Date,
  windowDays: number
): { recent: WorkflowFailure[]; previous: WorkflowFailure[] } {
  const windowMs = windowDays * 24 * 60 * 60 * 1000;
  const recentCutoff = now.getTime() - windowMs;
  const previousCutoff = recentCutoff - windowMs;

  const recent: WorkflowFailure[] = [];
  const previous: WorkflowFailure[] = [];
  for (const failure of failures) {
    const failedAt = new Date(failure.failedAt).getTime();
    if (Number.isNaN(failedAt)) continue;
    if (failedAt >= recentCutoff) recent.push(failure);
    else if (failedAt >= previousCutoff) previous.push(failure);
  }
  return { recent, previous };
}

function trendOf(recentCount: number, previousCount: number): TrendDirection {
  // Without a prior baseline there is no comparison to make — one burst is not
  // a trend, so report unknown rather than a direction.
  if (previousCount === 0) return 'unknown';
  if (recentCount < previousCount) return 'improving';
  if (recentCount > previousCount) return 'worsening';
  return 'steady';
}

const TREND_SENTENCES: Record<TrendDirection, string> = {
  improving: 'Failure activity is easing compared with the prior period.',
  worsening: 'Failure activity is climbing compared with the prior period.',
  steady: 'Failure activity is holding level with the prior period.',
  unknown: 'Not enough history yet to establish a trend.',
};

/**
 * Turns raw feeds into a qualitative verdict. The score is a transparent,
 * deterministic heuristic — recent failure pressure, direction of travel, and
 * how much of the history is the same failure happening again — not a claimed
 * statistical measure.
 */
export function computeHealthSummary(input: {
  failures: WorkflowFailure[];
  diagnoses: DiagnosisHistoryItem[];
  now?: Date;
  windowDays?: number;
}): HealthSummary {
  const now = input.now ?? new Date();
  const windowDays = input.windowDays ?? 14;
  const { recent, previous } = splitByWindow(input.failures, now, windowDays);

  const signatureCounts = new Map<string, number>();
  for (const diagnosis of input.diagnoses) {
    const key = diagnosis.signatureHash ?? diagnosis.id;
    signatureCounts.set(key, (signatureCounts.get(key) ?? 0) + 1);
  }
  // Share of diagnoses that belong to a signature seen more than once.
  const repeatShare =
    input.diagnoses.length > 0
      ? [...signatureCounts.values()].reduce((sum, count) => (count > 1 ? sum + count : sum), 0) /
        input.diagnoses.length
      : null;

  const hasData = recent.length + previous.length + input.diagnoses.length > 0;
  if (!hasData) {
    return {
      verdict: {
        label: 'No signal yet',
        tone: 'neutral',
        sentence: 'Connect a repository and let one workflow run through Hopper to see health here.',
      },
      score: null,
      trend: 'unknown',
      trendSentence: TREND_SENTENCES.unknown,
      recentCount: recent.length,
      previousCount: previous.length,
      repeatShare,
      topCategories: [],
    };
  }

  const trend = trendOf(recent.length, previous.length);
  let score = 100;
  score -= clamp(recent.length * 6, 0, 40);
  if (trend === 'worsening') score -= 15;
  if (trend === 'improving') score += 10;
  if (repeatShare !== null) score -= clamp(repeatShare * 30, 0, 15);
  score = clamp(Math.round(score), 0, 100);

  const verdict: HealthVerdict =
    score >= 80
      ? { label: 'Calm', tone: 'success', sentence: 'Failures are rare and mostly one-off. Nothing is asking for attention.' }
      : score >= 55
        ? { label: 'Watch', tone: 'warning', sentence: 'Some failures are clustering. Worth a look before they harden into habits.' }
        : {
            label: 'Under pressure',
            tone: 'danger',
            sentence: 'Failures are frequent or repeating. Start with the top recurring signature.',
          };

  return {
    verdict,
    score,
    trend,
    trendSentence: TREND_SENTENCES[trend],
    recentCount: recent.length,
    previousCount: previous.length,
    repeatShare,
    topCategories: countByCategory(input.diagnoses).slice(0, 5),
  };
}
