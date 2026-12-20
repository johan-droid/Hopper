import React from 'react';
import { Link } from 'react-router-dom';
import { ArrowDownRight, ArrowRight, ArrowUpRight, Minus } from 'lucide-react';
import { cn } from '../../lib/cn';
import { Badge, Card, CardHeader, EmptyState, StatusDot } from '../../components/ui/primitives';
import type { Tone } from '../../components/ui/primitives';
import { HealthRing } from '../../components/ui/Chart';
import { flakinessLabel, formatNumber, formatRelativeTime, shortSha, truncate } from '../../lib/format';
import { ROUTES } from '../../lib/routes';
import type { HealthSummary } from './health';
import type { DayPoint, Delta, RepoPulse, SignatureRow } from './dashboard-data';

/* -------------------------------------------------------------------------- */
/* Sparkline                                                                  */
/* -------------------------------------------------------------------------- */

const TONE_STROKE: Record<Tone, string> = {
  neutral: 'stroke-ink-muted',
  accent: 'stroke-accent',
  success: 'stroke-success',
  warning: 'stroke-warning',
  danger: 'stroke-danger',
  info: 'stroke-info',
};

/**
 * Decorative trend line. Always paired with a figure in text, so it is hidden
 * from assistive tech. The viewBox stretches; the stroke stays 1.5px.
 */
export const Sparkline: React.FC<{
  values: number[];
  tone?: Tone;
  className?: string;
}> = ({ values, tone = 'accent', className }) => {
  if (values.length < 2) return <span aria-hidden className={cn('block h-6', className)} />;
  const max = Math.max(...values, 1);
  const W = 100;
  const H = 24;
  const pad = 2;
  const step = W / (values.length - 1);
  const points = values
    .map((value, index) => `${(index * step).toFixed(2)},${(H - pad - (value / max) * (H - pad * 2)).toFixed(2)}`)
    .join(' ');
  return (
    <svg
      aria-hidden
      viewBox={`0 0 ${W} ${H}`}
      preserveAspectRatio="none"
      className={cn('h-6 w-full overflow-visible', className)}
    >
      <polyline
        points={points}
        fill="none"
        strokeWidth="1.5"
        strokeLinecap="round"
        strokeLinejoin="round"
        vectorEffect="non-scaling-stroke"
        className={TONE_STROKE[tone]}
      />
    </svg>
  );
};

/* -------------------------------------------------------------------------- */
/* Delta chip                                                                 */
/* -------------------------------------------------------------------------- */

/** For failures, up is bad and down is good; the chip colours accordingly. */
export const DeltaChip: React.FC<{ delta: Delta; goodWhen?: 'down' | 'up' }> = ({ delta, goodWhen = 'down' }) => {
  if (delta.direction === 'none') {
    return <span className="text-[11px] text-ink-muted">No prior period</span>;
  }
  const Icon = delta.direction === 'up' ? ArrowUpRight : delta.direction === 'down' ? ArrowDownRight : Minus;
  const good = delta.direction === goodWhen;
  const tone: Tone = delta.direction === 'flat' ? 'neutral' : good ? 'success' : 'danger';
  const text =
    delta.percent === null
      ? 'No change'
      : `${delta.percent > 0 ? '+' : ''}${delta.percent}% vs prior period`;
  return (
    <Badge tone={tone}>
      <Icon className="h-3 w-3" aria-hidden />
      {text}
    </Badge>
  );
};

/* -------------------------------------------------------------------------- */
/* KPI tile                                                                   */
/* -------------------------------------------------------------------------- */

export const KpiTile: React.FC<{
  label: string;
  value: React.ReactNode;
  hint?: React.ReactNode;
  tone?: Tone;
  stagger?: number;
  delta?: Delta;
  goodWhen?: 'down' | 'up';
  spark?: number[];
  testId?: string;
}> = ({ label, value, hint, tone = 'neutral', stagger = 0, delta, goodWhen, spark, testId }) => (
  <div
    data-testid={testId}
    style={{ '--stagger': stagger } as React.CSSProperties}
    className="surface hp-enter flex flex-col rounded-lg px-4 py-3.5 transition-colors duration-fast hover:border-[var(--hp-border-strong)]"
  >
    <div className="flex items-center justify-between gap-2">
      <span className="text-xs font-medium text-ink-muted">{label}</span>
      <StatusDot tone={tone} />
    </div>
    <p className="mt-2 font-mono text-[28px] font-semibold leading-none tracking-display text-ink tabular-nums">
      {value}
    </p>
    <div className="mt-2 min-h-5">{delta ? <DeltaChip delta={delta} goodWhen={goodWhen} /> : null}</div>
    {spark ? <Sparkline values={spark} tone={tone === 'neutral' ? 'accent' : tone} className="mt-2" /> : null}
    {hint ? <p className="mt-2 text-xs leading-snug text-ink-muted">{hint}</p> : null}
  </div>
);

/* -------------------------------------------------------------------------- */
/* Day strip (calendar heat)                                                  */
/* -------------------------------------------------------------------------- */

function heatClass(value: number, max: number): string {
  if (value === 0) return 'bg-overlay';
  const ratio = value / Math.max(max, 1);
  if (ratio > 0.75) return 'bg-danger';
  if (ratio > 0.5) return 'bg-danger/70';
  if (ratio > 0.25) return 'bg-danger/45';
  return 'bg-danger/25';
}

/**
 * One cell per day. Shape carries the information (a run of dark cells reads as
 * a bad week), the title and the screen-reader summary carry the digits.
 */
export const DayStrip: React.FC<{ points: DayPoint[]; className?: string }> = ({ points, className }) => {
  const max = Math.max(...points.map((point) => point.value), 0);
  const total = points.reduce((sum, point) => sum + point.value, 0);
  return (
    <div className={className}>
      <div
        role="img"
        aria-label={`${total} failures across the last ${points.length} days. Busiest day had ${max}.`}
        className="grid gap-1"
        style={{ gridTemplateColumns: `repeat(${points.length}, minmax(0, 1fr))` }}
      >
        {points.map((point) => (
          <span
            key={point.date}
            title={`${point.date}: ${point.value} ${point.value === 1 ? 'failure' : 'failures'}`}
            className={cn('h-7 rounded-sm transition-opacity duration-fast hover:opacity-80', heatClass(point.value, max))}
          />
        ))}
      </div>
      <div className="mt-1.5 flex justify-between text-[11px] tabular-nums text-ink-muted">
        <span>{points[0]?.label}</span>
        <span>
          <span className="mr-2 inline-flex items-center gap-1">
            <span aria-hidden className="h-2 w-2 rounded-sm bg-overlay" />
            none
          </span>
          <span className="inline-flex items-center gap-1">
            <span aria-hidden className="h-2 w-2 rounded-sm bg-danger" />
            most
          </span>
        </span>
        <span>{points[points.length - 1]?.label}</span>
      </div>
    </div>
  );
};

/* -------------------------------------------------------------------------- */
/* Health hero                                                                */
/* -------------------------------------------------------------------------- */

export const HealthHero: React.FC<{
  summary: HealthSummary;
  windowDays: number;
  strip: DayPoint[];
  loading: boolean;
  delta: Delta;
}> = ({ summary, windowDays, strip, loading, delta }) => {
  const tone: Tone = summary.verdict.tone === 'neutral' ? 'neutral' : summary.verdict.tone;
  return (
    <Card variant="focus" className="overflow-hidden" data-testid="health-hero" data-tour="overview-health">
      <div className="grid gap-6 p-5 lg:grid-cols-[minmax(0,5fr)_minmax(0,7fr)] lg:p-6">
        <div className="flex items-center gap-5">
          {summary.score !== null && !loading ? (
            <HealthRing percent={summary.score} tone={tone} caption="health" size={112} />
          ) : (
            <div
              aria-hidden
              className="flex h-[112px] w-[112px] shrink-0 items-center justify-center rounded-full border border-hairline font-mono text-xl text-ink-muted"
            >
              {loading ? '…' : '--'}
            </div>
          )}
          <div className="min-w-0">
            <p className="text-xs font-medium text-ink-muted">Workspace health</p>
            <p className="mt-1 text-2xl font-semibold leading-tight tracking-display text-ink">
              {loading ? 'Reading signal…' : summary.verdict.label}
            </p>
            <p className="mt-1.5 max-w-sm text-sm leading-relaxed text-ink-secondary">
              {loading ? 'Collecting failures and diagnoses.' : summary.verdict.sentence}
            </p>
            <div className="mt-2.5">
              <DeltaChip delta={delta} />
            </div>
          </div>
        </div>

        <div className="min-w-0 lg:border-l lg:border-hairline lg:pl-6">
          <div className="mb-2.5 flex items-baseline justify-between gap-3">
            <p className="text-xs font-medium text-ink-muted">Failures per day, last {windowDays} days</p>
            <p className="font-mono text-xs tabular-nums text-ink-secondary">
              {formatNumber(summary.recentCount)} now · {formatNumber(summary.previousCount)} before
            </p>
          </div>
          <DayStrip points={strip} />
          <p className="mt-3 text-xs leading-relaxed text-ink-muted">
            {summary.trendSentence}
            {summary.repeatShare !== null
              ? ` ${Math.round(summary.repeatShare * 100)}% of diagnoses repeat a known signature.`
              : ''}
          </p>
          <p className="mt-1 text-[11px] text-ink-faint">
            Score is a deterministic heuristic from recent volume, direction and repeats.
          </p>
        </div>
      </div>
    </Card>
  );
};

/* -------------------------------------------------------------------------- */
/* Recurring signatures                                                       */
/* -------------------------------------------------------------------------- */

export const TopSignaturesCard: React.FC<{
  rows: SignatureRow[];
  loading?: boolean;
  className?: string;
}> = ({ rows, loading, className }) => (
  <Card className={className} data-testid="top-signatures">
    <CardHeader
      title="Recurring signatures"
      description="Canonical SHA-256 signatures ranked by how often the same failure returns."
      actions={
        <Link
          to={ROUTES.diagnoses}
          className="inline-flex items-center gap-1 text-xs font-medium text-accent hover:underline"
        >
          All diagnoses <ArrowRight className="h-3 w-3" aria-hidden />
        </Link>
      }
    />
    {loading ? (
      <p className="px-5 py-8 text-center text-xs text-ink-muted">Loading signatures…</p>
    ) : rows.length === 0 ? (
      <EmptyState
        title="No signatures yet"
        description="Signatures appear after Hopper diagnoses a failure."
        className="py-10"
      />
    ) : (
      <ol className="divide-y divide-hairline">
        {rows.map((row, index) => {
          const flaky = flakinessLabel(row.maxFlakiness);
          return (
            <li key={row.signature}>
              <Link
                to={ROUTES.investigation(row.signature)}
                className="group flex items-start gap-3 px-5 py-3 transition-colors duration-fast hover:bg-overlay/60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-accent"
              >
                <span className="mt-0.5 w-4 shrink-0 font-mono text-xs tabular-nums text-ink-muted">{index + 1}</span>
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-sm text-ink">{truncate(row.rootCause, 90)}</span>
                  <span className="mt-1.5 flex flex-wrap items-center gap-1.5">
                    <Badge tone="neutral" mono>
                      {shortSha(row.signature, 12)}
                    </Badge>
                    <Badge tone="info">{row.category}</Badge>
                    <Badge tone={flaky.tone === 'danger' ? 'danger' : flaky.tone === 'warning' ? 'warning' : 'neutral'}>
                      {flaky.label}
                    </Badge>
                    <span className="text-[11px] text-ink-muted">
                      {row.repoFullName ? `${row.repoFullName} · ` : ''}
                      {formatRelativeTime(row.lastSeenAt)}
                    </span>
                  </span>
                </span>
                <span className="shrink-0 text-right">
                  <span className="block font-mono text-lg font-semibold leading-none tabular-nums text-ink">
                    {row.occurrences}×
                  </span>
                  <span className="mt-1 block text-[11px] text-ink-muted">seen</span>
                </span>
              </Link>
            </li>
          );
        })}
      </ol>
    )}
    <p className="border-t border-hairline px-5 py-2.5 text-[11px] text-ink-faint">
      Counts come from stored diagnoses. Root-cause text is the diagnosis clue, not verified evidence.
    </p>
  </Card>
);

/* -------------------------------------------------------------------------- */
/* Repository pulse                                                           */
/* -------------------------------------------------------------------------- */

export const RepoPulseCard: React.FC<{
  rows: RepoPulse[];
  windowDays: number;
  note: string;
  loading?: boolean;
  className?: string;
}> = ({ rows, windowDays, note, loading, className }) => {
  const visible = rows.slice(0, 6);
  const max = Math.max(...visible.map((row) => row.failures), 1);
  return (
    <Card className={className} data-testid="repo-pulse">
      <CardHeader
        title="Repository pulse"
        description={`Failures per repository in the last ${windowDays} days. ${note}`}
        actions={
          <Link
            to={ROUTES.repositories}
            className="inline-flex items-center gap-1 text-xs font-medium text-accent hover:underline"
          >
            Manage <ArrowRight className="h-3 w-3" aria-hidden />
          </Link>
        }
      />
      {loading ? (
        <p className="px-5 py-8 text-center text-xs text-ink-muted">Loading repositories…</p>
      ) : visible.length === 0 ? (
        <EmptyState
          title="No repositories connected"
          description="Install the GitHub App to see per-repository failure activity."
          className="py-10"
        />
      ) : (
        <ul className="divide-y divide-hairline">
          {visible.map((row) => {
            const tone: Tone = row.failures === 0 ? 'success' : row.failures / max > 0.6 ? 'danger' : 'warning';
            return (
              <li key={row.repoId}>
                <Link
                  to={ROUTES.repository(row.repoId)}
                  className="grid grid-cols-[minmax(0,1fr)_88px_44px] items-center gap-3 px-5 py-2.5 transition-colors duration-fast hover:bg-overlay/60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-accent"
                >
                  <span className="min-w-0">
                    <span className="flex items-center gap-2">
                      <StatusDot tone={tone} />
                      <span className="truncate text-sm text-ink">{row.fullName}</span>
                    </span>
                    <span className="mt-0.5 block pl-3.5 text-[11px] text-ink-muted">
                      {row.lastFailureAt ? `Last failure ${formatRelativeTime(row.lastFailureAt)}` : 'No failures in window'}
                      {row.isActive ? '' : ' · inactive'}
                    </span>
                  </span>
                  <Sparkline values={row.trend} tone={tone} />
                  <span className="text-right font-mono text-sm font-semibold tabular-nums text-ink">
                    {row.failures}
                  </span>
                </Link>
              </li>
            );
          })}
        </ul>
      )}
    </Card>
  );
};
