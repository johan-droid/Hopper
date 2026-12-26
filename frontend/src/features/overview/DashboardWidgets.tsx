import React from 'react';
import { Link } from 'react-router-dom';
import { motion } from 'motion/react';
import { ArrowDownRight, ArrowRight, ArrowUpRight, Minus } from 'lucide-react';
import { cn } from '../../lib/cn';
import { Badge, Card, CardHeader, EmptyState, StatusDot } from '../../components/ui/primitives';
import type { Tone } from '../../components/ui/primitives';
import { MOTION_SPRING, useReducedMotion } from '../../components/ui/motion';
import { flakinessLabel, formatNumber, formatRelativeTime, shortSha, truncate } from '../../lib/format';
import { ROUTES } from '../../lib/routes';
import type { HealthSummary } from './health';
import type { DataState, DayPoint, Delta, RepoPulse, SignatureRow } from './dashboard-data';

/* -------------------------------------------------------------------------- */
/* Tone maps (token-backed utilities only, no raw colours)                    */
/* -------------------------------------------------------------------------- */

const TONE_STROKE: Record<Tone, string> = {
  neutral: 'stroke-ink-muted',
  accent: 'stroke-accent',
  success: 'stroke-success',
  warning: 'stroke-warning',
  danger: 'stroke-danger',
  info: 'stroke-info',
};

const TONE_FILL: Record<Tone, string> = {
  neutral: 'bg-ink-muted',
  accent: 'bg-accent',
  success: 'bg-success',
  warning: 'bg-warning',
  danger: 'bg-danger',
  info: 'bg-info',
};

const TONE_TEXT: Record<Tone, string> = {
  neutral: 'text-ink',
  accent: 'text-accent',
  success: 'text-success',
  warning: 'text-warning',
  danger: 'text-danger',
  info: 'text-info',
};

const RAIL: Record<Tone, string> = {
  neutral: 'bg-ink-muted/60',
  accent: 'brand-surface',
  success: 'bg-success',
  warning: 'bg-warning',
  danger: 'bg-danger',
  info: 'bg-info',
};

/* -------------------------------------------------------------------------- */
/* CountUp                                                                    */
/* -------------------------------------------------------------------------- */

/**
 * Eases a whole number up to its value once, then tweens between later values.
 * The digits are decoration; the final value is always present for assistive
 * tech and reduced-motion users get the value immediately.
 */
export const CountUp: React.FC<{ value: number; suffix?: string; duration?: number }> = ({
  value,
  suffix = '',
  duration = 640,
}) => {
  const reduced = useReducedMotion();
  const [display, setDisplay] = React.useState<number>(reduced ? value : 0);
  const shown = React.useRef<number>(reduced ? value : 0);

  React.useEffect(() => {
    if (reduced) {
      shown.current = value;
      setDisplay(value);
      return;
    }
    const from = shown.current;
    if (from === value) return;
    const startedAt = performance.now();
    let frame = 0;
    const tick = (now: number) => {
      const t = Math.min(1, (now - startedAt) / duration);
      const eased = 1 - Math.pow(1 - t, 3);
      const next = Math.round(from + (value - from) * eased);
      shown.current = next;
      setDisplay(next);
      if (t < 1) frame = requestAnimationFrame(tick);
    };
    frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
  }, [value, reduced, duration]);

  return (
    <>
      <span aria-hidden>
        {formatNumber(display)}
        {suffix}
      </span>
      <span className="sr-only">
        {formatNumber(value)}
        {suffix}
      </span>
    </>
  );
};

/* -------------------------------------------------------------------------- */
/* Sparkline                                                                  */
/* -------------------------------------------------------------------------- */

/**
 * Decorative trend line, always paired with a figure in text. The line eases in
 * with opacity and scaleX only; the stroke stays 1.5px at any width.
 */
export const Sparkline: React.FC<{
  values: number[];
  tone?: Tone;
  className?: string;
}> = ({ values, tone = 'accent', className }) => {
  const reduced = useReducedMotion();
  if (values.length < 2) return <span aria-hidden className={cn('block h-6', className)} />;
  const max = Math.max(...values, 1);
  const W = 100;
  const H = 24;
  const pad = 2;
  const step = W / (values.length - 1);
  const coords = values.map(
    (value, index) => [index * step, H - pad - (value / max) * (H - pad * 2)] as const
  );
  const pathData = coords
    .map(([x, y], index) => `${index === 0 ? 'M' : 'L'}${x.toFixed(2)},${y.toFixed(2)}`)
    .join(' ');
  const baseline = `0,${H - pad} ${W},${H - pad}`;
  return (
    <svg
      aria-hidden
      viewBox={`0 0 ${W} ${H}`}
      preserveAspectRatio="none"
      className={cn('h-6 w-full overflow-visible', className)}
    >
      <polyline
        points={baseline}
        fill="none"
        strokeWidth="1"
        vectorEffect="non-scaling-stroke"
        className="stroke-hairline"
      />
      <motion.path
        d={pathData}
        fill="none"
        strokeWidth="1.5"
        strokeLinecap="round"
        strokeLinejoin="round"
        vectorEffect="non-scaling-stroke"
        className={TONE_STROKE[tone]}
        initial={reduced ? false : { pathLength: 0, opacity: 0.4 }}
        animate={{ pathLength: 1, opacity: 1 }}
        transition={reduced ? { duration: 0 } : { duration: 0.55, ease: [0.16, 1, 0.3, 1] }}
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
    return <span className="text-[11px] text-ink-muted">No prior period to compare</span>;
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
  /** A number animates; anything else renders as given (loading dots, labels). */
  value: number | string;
  suffix?: string;
  hint?: React.ReactNode;
  tone?: Tone;
  stagger?: number;
  delta?: Delta;
  goodWhen?: 'down' | 'up';
  spark?: number[];
  testId?: string;
  to?: string;
}> = ({ label, value, suffix, hint, tone = 'neutral', stagger = 0, delta, goodWhen, spark, testId, to }) => {
  const inner = (
    <>
      <span aria-hidden className={cn('metric-rail', RAIL[tone])} />
      <div className="flex items-center justify-between gap-2">
        <span className="text-xs font-medium text-ink-muted">{label}</span>
        <div className="flex items-center gap-1.5">
          {to ? (
            <ArrowUpRight
              className="h-3 w-3 text-ink-muted transition-[transform,color] duration-fast group-hover:-translate-y-0.5 group-hover:translate-x-0.5 group-hover:text-accent"
              aria-hidden
            />
          ) : null}
          <StatusDot tone={tone} />
        </div>
      </div>
      <p className="mt-2 font-mono text-[28px] font-semibold leading-none tracking-display text-ink tabular-nums">
        {typeof value === 'number' ? <CountUp value={value} suffix={suffix} /> : value}
      </p>
      <div className="mt-2 min-h-5">{delta ? <DeltaChip delta={delta} goodWhen={goodWhen} /> : null}</div>
      {spark ? <Sparkline values={spark} tone={tone === 'neutral' ? 'accent' : tone} className="mt-2" /> : null}
      {hint ? <p className="mt-2 text-xs leading-snug text-ink-muted">{hint}</p> : null}
    </>
  );

  const sharedClasses =
    'surface group relative flex h-full flex-col overflow-hidden rounded-lg px-4 py-3.5 transition-[border-color,transform] duration-fast hover:border-[var(--hp-border-strong)]';

  if (to) {
    return (
      <Link
        to={to}
        data-testid={testId}
        style={{ '--stagger': stagger } as React.CSSProperties}
        className={cn(sharedClasses, 'hp-press focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent')}
      >
        {inner}
      </Link>
    );
  }

  return (
    <div
      data-testid={testId}
      style={{ '--stagger': stagger } as React.CSSProperties}
      className={sharedClasses}
    >
      {inner}
    </div>
  );
};

/* -------------------------------------------------------------------------- */
/* Day strip (calendar heat)                                                  */
/* -------------------------------------------------------------------------- */

function heatClass(value: number, max: number): string {
  if (value === 0) return 'bg-overlay ring-1 ring-inset ring-hairline';
  const ratio = value / Math.max(max, 1);
  if (ratio > 0.75) return 'bg-danger';
  if (ratio > 0.5) return 'bg-danger/70';
  if (ratio > 0.25) return 'bg-danger/45';
  return 'bg-danger/25';
}

/**
 * One cell per day. Shape carries the information (a run of dark cells reads as
 * a bad week); a hover readout and the screen-reader summary carry the digits.
 */
export const DayStrip: React.FC<{ points: DayPoint[]; className?: string }> = ({ points, className }) => {
  const [active, setActive] = React.useState<number | null>(null);
  const max = Math.max(...points.map((point) => point.value), 0);
  const total = points.reduce((sum, point) => sum + point.value, 0);
  const hovered = active !== null ? points[active] : null;
  return (
    <div className={className}>
      <p className="mb-1.5 h-4 text-xs tabular-nums text-ink-muted" aria-hidden>
        {hovered ? (
          <span className="text-ink">
            {hovered.date}: {hovered.value} {hovered.value === 1 ? 'failure' : 'failures'}
          </span>
        ) : (
          'Hover a day to inspect'
        )}
      </p>
      <div
        role="img"
        aria-label={`${total} failures across the last ${points.length} days. Busiest day had ${max}.`}
        className="grid gap-1"
        style={{ gridTemplateColumns: `repeat(${points.length}, minmax(0, 1fr))` }}
        onMouseLeave={() => setActive(null)}
      >
        {points.map((point, index) => (
          <span
            key={point.date}
            style={{ '--cell': index } as React.CSSProperties}
            onMouseEnter={() => setActive(index)}
            className={cn(
              'hp-cell-rise h-8 rounded-sm transition-shadow duration-fast ease-standard',
              heatClass(point.value, max),
              active === index && 'ring-1 ring-ink-secondary'
            )}
          />
        ))}
      </div>
      <div className="mt-2 flex items-center justify-between text-[11px] tabular-nums text-ink-muted">
        <span>{points[0]?.label}</span>
        <span className="inline-flex items-center gap-3">
          <span className="inline-flex items-center gap-1">
            <span aria-hidden className="h-2 w-2 rounded-sm bg-overlay ring-1 ring-inset ring-hairline" />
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

/**
 * Typographic verdict, not a gauge: the label is the headline, the score a
 * mono figure, and a hairline meter fills with scaleX. The score is rule-engine
 * output and says so.
 */
export const HealthHero: React.FC<{
  summary: HealthSummary;
  windowDays: number;
  strip: DayPoint[];
  loading: boolean;
  delta: Delta;
  dataState?: DataState;
  sampledRepoCount?: number;
  totalRepoCount?: number;
  respondedRepoCount?: number;
}> = ({
  summary,
  windowDays,
  strip,
  loading,
  delta,
  dataState = 'complete',
  sampledRepoCount = 0,
  totalRepoCount = 0,
  respondedRepoCount = 0,
}) => {
  const reduced = useReducedMotion();
  const tone: Tone = summary.verdict.tone;
  const score = summary.score;
  const unavailable = !loading && dataState === 'unavailable';
  const partial = !loading && dataState === 'partial';
  const sampled = !loading && dataState === 'sampled';
  const hideDelta = unavailable || partial;

  const scopeNote = sampled
    ? `Health is calculated from ${sampledRepoCount} of ${totalRepoCount} sampled repositories and all stored diagnoses.`
    : partial
      ? `Health reflects ${respondedRepoCount} of ${sampledRepoCount} repository feeds that responded; missing repositories are not counted as zero failures.`
      : null;

  return (
    <Card
      variant="focus"
      className="hp-enter relative overflow-hidden"
      data-testid="health-hero"
      data-state={loading ? 'loading' : dataState}
      data-tour="overview-health"
    >
      <span aria-hidden className={cn('metric-rail', RAIL[tone])} />
      <div className="grid gap-6 p-5 lg:grid-cols-[minmax(0,5fr)_minmax(0,7fr)] lg:gap-0 lg:p-0">
        <div className="lg:p-6">
          <div className="flex items-center gap-2">
            <StatusDot tone={tone} pulse={!loading && !unavailable && tone === 'danger'} />
            <p className="text-xs font-medium text-ink-muted">Workspace health</p>
          </div>
          <div className="mt-3 flex items-end gap-4">
            <p
              className={cn(
                'text-[34px] font-semibold leading-none tracking-display sm:text-[40px]',
                loading || unavailable ? 'text-ink-muted' : TONE_TEXT[tone]
              )}
            >
              {loading ? 'Reading signal…' : unavailable ? 'Unavailable' : summary.verdict.label}
            </p>
            {score !== null && !loading && !unavailable ? (
              <p className="pb-1 font-mono text-sm tabular-nums text-ink-secondary">
                <span className="text-lg font-semibold text-ink">
                  <CountUp value={score} />
                </span>
                /100
              </p>
            ) : null}
          </div>

          <div
            role="presentation"
            aria-hidden
            className="mt-4 h-1.5 w-full max-w-sm overflow-hidden rounded-full bg-overlay ring-1 ring-inset ring-hairline"
          >
            {score !== null && !loading && !unavailable ? (
              <motion.div
                key={score}
                initial={{ scaleX: 0 }}
                animate={{ scaleX: 1 }}
                transition={reduced ? { duration: 0 } : MOTION_SPRING.gentle}
                className={cn('h-full origin-left rounded-full', TONE_FILL[tone])}
                style={{ width: `${score}%` }}
              />
            ) : null}
          </div>

          <p className="mt-4 max-w-sm text-sm leading-relaxed text-ink-secondary">
            {loading
              ? 'Collecting failures and diagnoses.'
              : unavailable
                ? 'Repository failure data could not be loaded. No health verdict is reported from missing data.'
                : summary.verdict.sentence}
          </p>
          {scopeNote ? (
            <p className="mt-2 max-w-sm text-xs leading-relaxed text-ink-muted" data-testid="health-scope-note">
              {scopeNote}
            </p>
          ) : null}
          <div className="mt-3 flex flex-wrap items-center gap-2">
            {!loading && !hideDelta ? <DeltaChip delta={delta} /> : null}
            {sampled ? <Badge tone="info">Sampled scope</Badge> : null}
            {partial ? <Badge tone="warning">Partial data</Badge> : null}
            {unavailable ? <Badge tone="warning">Data unavailable</Badge> : null}
            <Badge tone="neutral">Deterministic rule engine</Badge>
          </div>
        </div>

        <div className="min-w-0 border-hairline lg:border-l lg:p-6">
          <div className="mb-3 flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
            <p className="text-xs font-medium text-ink-muted">
              Failures per day, last {windowDays} days
              {sampled ? ' (sampled repositories)' : partial ? ' (responding repositories)' : ''}
            </p>
            {!unavailable ? (
              <p className="font-mono text-xs tabular-nums text-ink-secondary">
                {formatNumber(summary.recentCount)} now · {formatNumber(summary.previousCount)} before
              </p>
            ) : null}
          </div>
          {unavailable ? (
            <p className="rounded-md border border-hairline bg-inset/60 px-3 py-6 text-center text-xs text-ink-muted">
              Failure activity is unavailable until the repository feeds respond.
            </p>
          ) : (
            <>
              <DayStrip points={strip} />
              <p className="mt-3 text-xs leading-relaxed text-ink-muted">
                {summary.trendSentence}
                {summary.repeatShare !== null
                  ? ` ${Math.round(summary.repeatShare * 100)}% of diagnoses repeat a known signature.`
                  : ''}
              </p>
            </>
          )}
        </div>
      </div>
    </Card>
  );
};

/* -------------------------------------------------------------------------- */
/* Shared card link                                                           */
/* -------------------------------------------------------------------------- */

const HeaderLink: React.FC<{ to: string; children: React.ReactNode }> = ({ to, children }) => (
  <Link
    to={to}
    className="group inline-flex h-7 items-center gap-1 rounded-md px-2 text-xs font-medium text-accent transition-colors duration-fast hover:bg-overlay/70 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
  >
    {children}
    <ArrowRight className="hp-row-arrow h-3 w-3" aria-hidden />
  </Link>
);

const ROW_LINK =
  'group hp-enter relative transition-colors duration-fast ease-standard hover:bg-overlay/60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-accent';

/* -------------------------------------------------------------------------- */
/* Recurring signatures                                                       */
/* -------------------------------------------------------------------------- */

export const TopSignaturesCard: React.FC<{
  rows: SignatureRow[];
  loading?: boolean;
  unavailable?: boolean;
  className?: string;
}> = ({ rows, loading, unavailable, className }) => (
  <Card className={cn('hp-enter flex flex-col', className)} data-testid="top-signatures" style={{ '--stagger': 4 } as React.CSSProperties}>
    <CardHeader
      title="Recurring signatures"
      description="Canonical SHA-256 signatures ranked by how often the same failure returns."
      actions={<HeaderLink to={ROUTES.diagnoses}>All diagnoses</HeaderLink>}
    />
    {loading ? (
      <div className="space-y-px" aria-busy>
        {[0, 1, 2].map((key) => (
          <div key={key} className="px-5 py-3.5">
            <div className="h-3.5 w-3/4 motion-safe:animate-pulse rounded-sm bg-overlay" />
            <div className="mt-2 h-3 w-1/2 motion-safe:animate-pulse rounded-sm bg-overlay" />
          </div>
        ))}
      </div>
    ) : unavailable ? (
      <EmptyState
        title="Signatures unavailable"
        description="Stored diagnoses could not be retrieved, so recurring signatures are not shown."
        className="flex-1 py-10"
      />
    ) : rows.length === 0 ? (
      <EmptyState
        title="No signatures yet"
        description="Signatures appear after Hopper diagnoses a failure."
        className="flex-1 py-10"
      />
    ) : (
      <ol className="divide-y divide-hairline">
        {rows.map((row, index) => {
          const flaky = flakinessLabel(row.maxFlakiness);
          return (
            <li key={row.signature}>
              <Link
                to={ROUTES.investigation(row.signature)}
                style={{ '--stagger': index + 5 } as React.CSSProperties}
                className={cn(ROW_LINK, 'flex items-start gap-3 px-5 py-3')}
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
                <span className="flex shrink-0 items-center gap-2 text-right">
                  <span>
                    <span className="block font-mono text-lg font-semibold leading-none tabular-nums text-ink">
                      {row.occurrences}×
                    </span>
                    <span className="mt-1 block text-[11px] text-ink-muted">seen</span>
                  </span>
                  <ArrowUpRight
                    className="h-3.5 w-3.5 text-ink-muted transition-[transform,color] duration-fast ease-standard group-hover:-translate-y-0.5 group-hover:translate-x-0.5 group-hover:text-accent"
                    aria-hidden
                  />
                </span>
              </Link>
            </li>
          );
        })}
      </ol>
    )}
    <p className="mt-auto border-t border-hairline px-5 py-2.5 text-[11px] text-ink-faint">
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
  const max = Math.max(...visible.filter((row) => row.available).map((row) => row.failures), 1);
  return (
    <Card className={cn('hp-enter flex flex-col', className)} data-testid="repo-pulse" style={{ '--stagger': 5 } as React.CSSProperties}>
      <CardHeader
        title="Repository pulse"
        description={`Failures per repository in the last ${windowDays} days. ${note}`}
        actions={<HeaderLink to={ROUTES.repositories}>Manage</HeaderLink>}
      />
      {loading ? (
        <div className="space-y-px" aria-busy>
          {[0, 1, 2].map((key) => (
            <div key={key} className="px-5 py-3.5">
              <div className="h-3.5 w-2/3 motion-safe:animate-pulse rounded-sm bg-overlay" />
              <div className="mt-2 h-3 w-1/3 motion-safe:animate-pulse rounded-sm bg-overlay" />
            </div>
          ))}
        </div>
      ) : visible.length === 0 ? (
        <EmptyState
          title="No repositories connected"
          description="Install the GitHub App to see per-repository failure activity."
          className="flex-1 py-10"
        />
      ) : (
        <ul className="divide-y divide-hairline">
          {visible.map((row, index) => {
            const tone: Tone = row.failures === 0 ? 'success' : row.failures / max > 0.6 ? 'danger' : 'warning';
            return (
              <li key={row.repoId} data-available={row.available}>
                <Link
                  to={ROUTES.repository(row.repoId)}
                  style={{ '--stagger': index + 5 } as React.CSSProperties}
                  className={cn(ROW_LINK, 'grid grid-cols-[minmax(0,1fr)_88px_36px] items-center gap-3 px-5 py-2.5')}
                >
                  <span className="min-w-0">
                    <span className="flex items-center gap-2">
                      <StatusDot tone={row.available ? tone : 'neutral'} />
                      <span className="truncate text-sm text-ink">{row.fullName}</span>
                    </span>
                    <span className="mt-0.5 block pl-3.5 text-[11px] text-ink-muted">
                      {!row.available
                        ? 'Failure data unavailable · not counted as zero'
                        : row.lastFailureAt
                          ? `Last failure ${formatRelativeTime(row.lastFailureAt)}`
                          : 'No failures in window'}
                      {row.isActive ? '' : ' · inactive'}
                    </span>
                  </span>
                  {row.available ? (
                    <Sparkline values={row.trend} tone={tone} />
                  ) : (
                    <span className="text-center text-[10px] uppercase tracking-wider text-ink-faint">n/a</span>
                  )}
                  <span className="text-right font-mono text-sm font-semibold tabular-nums text-ink">
                    {row.available ? row.failures : '—'}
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
