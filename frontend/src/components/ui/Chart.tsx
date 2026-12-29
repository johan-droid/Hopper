'use client';

import React from 'react';
import { motion } from 'motion/react';
import { cn } from '../../lib/cn';
import type { Tone } from './primitives';
import { MOTION_SPRING, useReducedMotion } from './motion';

export interface SeriesPoint {
  label: string;
  value: number;
}

export interface MultiSeriesPoint {
  date: string;
  label: string;
  failed: number;
  passed: number;
  total: number;
  isRegressionSpike?: boolean;
}

const TONE_STROKE: Record<Tone, string> = {
  neutral: 'stroke-ink-muted',
  accent: 'stroke-accent',
  success: 'stroke-success',
  warning: 'stroke-warning',
  danger: 'stroke-danger',
  info: 'stroke-info',
};

const TONE_TEXT: Record<Tone, string> = {
  neutral: 'text-ink-secondary',
  accent: 'text-accent',
  success: 'text-success',
  warning: 'text-warning',
  danger: 'text-danger',
  info: 'text-info',
};

const TONE_FILL_SOFT: Record<Tone, string> = {
  neutral: 'bg-ink-muted',
  accent: 'bg-accent',
  success: 'bg-success',
  warning: 'bg-warning',
  danger: 'bg-danger',
  info: 'bg-info',
};

const TONE_STOP: Record<Tone, string> = {
  neutral: '[stop-color:rgb(var(--text-muted))]',
  accent: '[stop-color:rgb(var(--accent))]',
  success: '[stop-color:rgb(var(--success))]',
  warning: '[stop-color:rgb(var(--warning))]',
  danger: '[stop-color:rgb(var(--danger))]',
  info: '[stop-color:rgb(var(--info))]',
};

/**
 * Dependency-free thin-line SVG area chart. Never synthesizes a triangle slope
 * for single-point datasets; supports mouse crosshair and keyboard inspection.
 */
export const AreaChart: React.FC<{
  data: SeriesPoint[];
  title: string;
  valueLabel: string;
  tone?: Tone;
  height?: number;
  className?: string;
  emptyMessage?: string;
}> = ({ data, title, valueLabel, tone = 'accent', height = 160, className, emptyMessage }) => {
  const gradientId = React.useId();
  const [activeIdx, setActiveIdx] = React.useState<number | null>(null);
  const reduced = useReducedMotion();

  if (data.length === 0) {
    return (
      <p className={cn('px-5 py-10 text-center text-xs text-ink-muted', className)}>
        {emptyMessage ?? 'No data for this period.'}
      </p>
    );
  }

  const max = Math.max(...data.map((point) => point.value), 1);
  const mid = max / 2;
  const formatTick = (value: number) => (Number.isInteger(value) ? String(value) : value.toFixed(1));
  const W = 100;
  const H = 40;
  const top = 3;
  const bottom = 37;
  const usable = bottom - top;
  const stepX = data.length > 1 ? W / (data.length - 1) : 0;
  const points = data.map((point, index) => {
    const x = data.length === 1 ? W / 2 : index * stepX;
    const y = top + usable - (point.value / max) * usable;
    return [x, y] as const;
  });

  const singlePoint = data.length === 1;
  const linePath = singlePoint
    ? ''
    : points.map(([x, y], idx) => `${idx === 0 ? 'M' : 'L'}${x.toFixed(2)},${y.toFixed(2)}`).join(' ');
  const areaPoints = points.map(([x, y]) => `${x.toFixed(2)},${y.toFixed(2)}`).join(' ');
  const area = `${points[0][0].toFixed(2)},${bottom} ${areaPoints} ${points[points.length - 1][0].toFixed(2)},${bottom}`;

  const active = activeIdx !== null ? data[activeIdx] : null;
  const activePoint = activeIdx !== null ? points[activeIdx] : null;

  const handleKeyDown = (event: React.KeyboardEvent<HTMLDivElement>) => {
    if (event.key === 'ArrowRight') {
      event.preventDefault();
      setActiveIdx((prev) => (prev === null ? 0 : Math.min(data.length - 1, prev + 1)));
    } else if (event.key === 'ArrowLeft') {
      event.preventDefault();
      setActiveIdx((prev) => (prev === null ? data.length - 1 : Math.max(0, prev - 1)));
    } else if (event.key === 'Escape') {
      setActiveIdx(null);
    }
  };

  return (
    <figure className={cn('px-5 pb-4 pt-3', className)}>
      <figcaption className="sr-only">
        {title}. {valueLabel}.
      </figcaption>
      <div className="mb-2 flex min-h-[20px] items-center justify-between gap-2 text-xs text-ink-muted">
        <span className="font-mono text-[11px] tabular-nums">Peak {max}</span>
        {active ? (
          <span className="rounded border border-hairline bg-overlay px-2 py-0.5 font-mono text-[11px] tabular-nums text-ink">
            {active.label}: {active.value} {valueLabel.toLowerCase()}
          </span>
        ) : (
          <span className="text-[11px] text-ink-faint">
            {singlePoint ? 'Single observation recorded' : 'Hover or use arrow keys to inspect'}
          </span>
        )}
      </div>
      <div className="flex items-stretch gap-2.5">
        <div className="flex w-6 shrink-0 flex-col justify-between py-0.5 text-right font-mono text-[10.5px] text-ink-muted tabular-nums">
          <span>{formatTick(max)}</span>
          <span>{formatTick(mid)}</span>
          <span>0</span>
        </div>
        <div
          tabIndex={0}
          role="region"
          aria-label={`${title} interactive chart`}
          onKeyDown={handleKeyDown}
          onBlur={() => setActiveIdx(null)}
          onMouseLeave={() => setActiveIdx(null)}
          onMouseMove={(e) => {
            const rect = e.currentTarget.getBoundingClientRect();
            const ratio = Math.min(1, Math.max(0, (e.clientX - rect.left) / rect.width));
            setActiveIdx(Math.round(ratio * (data.length - 1)));
          }}
          className="relative flex-1 rounded-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
        >
          <svg
            viewBox={`0 0 ${W} ${H}`}
            preserveAspectRatio="none"
            style={{ height }}
            className="w-full cursor-crosshair overflow-visible"
            aria-hidden
          >
            <defs>
              <linearGradient id={gradientId} x1="0" y1="0" x2="0" y2="1">
                <stop offset="0%" className={TONE_STOP[tone]} style={{ stopOpacity: '0.14' }} />
                <stop offset="100%" stopColor="transparent" stopOpacity="0" />
              </linearGradient>
            </defs>
            {[0, 0.5, 1].map((fraction) => (
              <line
                key={fraction}
                x1="0"
                x2={W}
                y1={top + usable * fraction}
                y2={top + usable * fraction}
                className="stroke-hairline"
                strokeWidth="1"
                strokeDasharray={fraction === 0.5 ? '2 3' : undefined}
                vectorEffect="non-scaling-stroke"
              />
            ))}
            {!singlePoint ? (
              <>
                <motion.polygon
                  points={area}
                  fill={`url(#${gradientId})`}
                  initial={reduced ? false : { opacity: 0 }}
                  animate={{ opacity: 1 }}
                  transition={reduced ? { duration: 0 } : { duration: 0.35 }}
                />
                <motion.path
                  d={linePath}
                  fill="none"
                  strokeWidth="1.5"
                  strokeLinejoin="round"
                  strokeLinecap="round"
                  vectorEffect="non-scaling-stroke"
                  className={TONE_STROKE[tone]}
                  initial={reduced ? false : { pathLength: 0, opacity: 0.4 }}
                  animate={{ pathLength: 1, opacity: 1 }}
                  transition={reduced ? { duration: 0 } : { duration: 0.55, ease: [0.16, 1, 0.3, 1] }}
                />
              </>
            ) : (
              <line
                x1={points[0][0]}
                x2={points[0][0]}
                y1={points[0][1]}
                y2={bottom}
                strokeWidth="1.5"
                vectorEffect="non-scaling-stroke"
                className={TONE_STROKE[tone]}
              />
            )}
            {singlePoint ? (
              <circle
                cx={points[0][0]}
                cy={points[0][1]}
                r="2.2"
                strokeWidth="2"
                fill="rgb(var(--surface-raised))"
                className={TONE_STROKE[tone]}
                vectorEffect="non-scaling-stroke"
              />
            ) : null}
            {activePoint ? (
              <>
                <line
                  x1={activePoint[0]}
                  x2={activePoint[0]}
                  y1={top}
                  y2={bottom}
                  className="stroke-ink-muted"
                  strokeWidth="1"
                  strokeDasharray="2 2"
                  vectorEffect="non-scaling-stroke"
                />
                <circle
                  cx={activePoint[0]}
                  cy={activePoint[1]}
                  r="2.2"
                  strokeWidth="2"
                  fill="rgb(var(--surface-raised))"
                  className={TONE_STROKE[tone]}
                  vectorEffect="non-scaling-stroke"
                />
              </>
            ) : null}
          </svg>
        </div>
      </div>
      <div className="mt-2 flex justify-between pl-8 font-mono text-[10.5px] text-ink-muted tabular-nums">
        <span>{data[0]?.label}</span>
        {data.length > 2 ? <span>{data[Math.floor(data.length / 2)]?.label}</span> : null}
        {data.length > 1 ? <span>{data[data.length - 1]?.label}</span> : null}
      </div>
      <table className="sr-only">
        <caption>{title}</caption>
        <thead>
          <tr>
            <th scope="col">Bucket</th>
            <th scope="col">{valueLabel}</th>
          </tr>
        </thead>
        <tbody>
          {data.map((point) => (
            <tr key={point.label}>
              <th scope="row">{point.label}</th>
              <td>{point.value}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </figure>
  );
};

/**
 * Multi-series thin-line SVG observability chart with legend toggles,
 * crosshair tooltip, keyboard arrow navigation, and explicit regression-spike
 * markers (`failed >= 3 && failed >= priorMean * 2`).
 */
export const MultiSeriesLineChart: React.FC<{
  data: MultiSeriesPoint[];
  title: string;
  height?: number;
  className?: string;
  emptyMessage?: string;
}> = ({ data, title, height = 200, className, emptyMessage }) => {
  const reduced = useReducedMotion();
  const [activeIdx, setActiveIdx] = React.useState<number | null>(null);
  const [visible, setVisible] = React.useState<{ failed: boolean; passed: boolean; total: boolean }>({
    failed: true,
    passed: true,
    total: false,
  });

  if (data.length === 0) {
    return (
      <p className={cn('px-5 py-12 text-center text-xs text-ink-muted', className)}>
        {emptyMessage ?? 'No recorded events in this window.'}
      </p>
    );
  }

  const maxCandidates = [1];
  for (const point of data) {
    if (visible.failed) maxCandidates.push(point.failed);
    if (visible.passed) maxCandidates.push(point.passed);
    if (visible.total) maxCandidates.push(point.total);
  }
  const max = Math.max(...maxCandidates);
  const mid = max / 2;
  const formatTick = (value: number) => (Number.isInteger(value) ? String(value) : value.toFixed(1));

  const W = 100;
  const H = 44;
  const top = 3;
  const bottom = 41;
  const usable = bottom - top;
  const stepX = data.length > 1 ? W / (data.length - 1) : 0;

  const coordFor = (value: number, index: number): readonly [number, number] => {
    const x = data.length === 1 ? W / 2 : index * stepX;
    const y = top + usable - (value / max) * usable;
    return [x, y] as const;
  };

  const buildPath = (key: 'failed' | 'passed' | 'total') =>
    data
      .map((point, idx) => {
        const [x, y] = coordFor(point[key], idx);
        return `${idx === 0 ? 'M' : 'L'}${x.toFixed(2)},${y.toFixed(2)}`;
      })
      .join(' ');

  const spikes = data
    .map((point, index) => ({ point, index }))
    .filter(({ point }) => point.isRegressionSpike && visible.failed);

  const active = activeIdx !== null ? data[activeIdx] : null;
  const activeRatio = activeIdx !== null && data.length > 1 ? activeIdx / (data.length - 1) : 0.5;
  const activeX = activeIdx !== null ? coordFor(0, activeIdx)[0] : 0;

  const toggleSeries = (key: 'failed' | 'passed' | 'total') => {
    setVisible((prev) => {
      const next = { ...prev, [key]: !prev[key] };
      if (!next.failed && !next.passed && !next.total) return prev;
      return next;
    });
  };

  const handleKeyDown = (event: React.KeyboardEvent<HTMLDivElement>) => {
    if (event.key === 'ArrowRight') {
      event.preventDefault();
      setActiveIdx((prev) => (prev === null ? 0 : Math.min(data.length - 1, prev + 1)));
    } else if (event.key === 'ArrowLeft') {
      event.preventDefault();
      setActiveIdx((prev) => (prev === null ? data.length - 1 : Math.max(0, prev - 1)));
    } else if (event.key === 'Escape') {
      setActiveIdx(null);
    }
  };

  const seriesMeta = [
    { key: 'failed' as const, label: 'Failed', dot: 'bg-danger', stroke: 'stroke-danger', dashed: false },
    { key: 'passed' as const, label: 'Exit 0', dot: 'bg-success', stroke: 'stroke-success', dashed: false },
    { key: 'total' as const, label: 'Total', dot: 'bg-ink-muted', stroke: 'stroke-ink-muted', dashed: true },
  ];

  return (
    <figure className={cn('px-5 pb-4 pt-3', className)}>
      <figcaption className="sr-only">
        {title}. Daily UTC counts of failed, exit-zero, and total recorded workflow events.
      </figcaption>

      {/* Interactive legend */}
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-1.5" role="group" aria-label="Toggle chart series">
          {seriesMeta.map((series) => {
            const on = visible[series.key];
            return (
              <button
                key={series.key}
                type="button"
                aria-pressed={on}
                onClick={() => toggleSeries(series.key)}
                className={cn(
                  'inline-flex items-center gap-1.5 rounded border px-2 py-0.5 text-[11px] font-medium transition-colors',
                  on
                    ? 'border-hairline bg-overlay/70 text-ink'
                    : 'border-transparent text-ink-muted hover:bg-overlay/40 hover:text-ink-secondary'
                )}
              >
                <span
                  aria-hidden
                  className={cn('h-1.5 w-1.5 rounded-full', on ? series.dot : 'bg-ink-faint/40')}
                />
                <span>{series.label}</span>
              </button>
            );
          })}
          {spikes.length > 0 ? (
            <span className="ml-1 inline-flex items-center gap-1 font-mono text-[10.5px] text-warning">
              <span aria-hidden className="h-1.5 w-1.5 rotate-45 bg-warning" />
              {spikes.length} spike{spikes.length === 1 ? '' : 's'}
            </span>
          ) : null}
        </div>

        <span className="font-mono text-[10.5px] tabular-nums text-ink-muted">
          Peak {max} · UTC
        </span>
      </div>

      {/* Plot area */}
      <div className="flex items-stretch gap-2.5">
        <div className="flex w-6 shrink-0 flex-col justify-between py-0.5 text-right font-mono text-[10.5px] text-ink-muted tabular-nums">
          <span>{formatTick(max)}</span>
          <span>{formatTick(mid)}</span>
          <span>0</span>
        </div>

        <div
          tabIndex={0}
          role="region"
          aria-label={`${title} interactive chart`}
          onKeyDown={handleKeyDown}
          onBlur={() => setActiveIdx(null)}
          onMouseLeave={() => setActiveIdx(null)}
          onMouseMove={(e) => {
            const rect = e.currentTarget.getBoundingClientRect();
            const ratio = Math.min(1, Math.max(0, (e.clientX - rect.left) / rect.width));
            setActiveIdx(Math.round(ratio * (data.length - 1)));
          }}
          className="relative flex-1 rounded-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
        >
          <svg
            viewBox={`0 0 ${W} ${H}`}
            preserveAspectRatio="none"
            style={{ height }}
            className="w-full cursor-crosshair overflow-visible"
            aria-hidden
          >
            {[0, 0.5, 1].map((fraction) => (
              <line
                key={fraction}
                x1="0"
                x2={W}
                y1={top + usable * fraction}
                y2={top + usable * fraction}
                className="stroke-hairline"
                strokeWidth="1"
                strokeDasharray={fraction === 0.5 ? '2 3' : undefined}
                vectorEffect="non-scaling-stroke"
              />
            ))}

            {seriesMeta.map((series) =>
              visible[series.key] ? (
                <motion.path
                  key={`${series.key}-${data.length}`}
                  d={buildPath(series.key)}
                  fill="none"
                  strokeWidth="1.5"
                  strokeLinejoin="round"
                  strokeLinecap="round"
                  strokeDasharray={series.dashed ? '3 3' : undefined}
                  vectorEffect="non-scaling-stroke"
                  className={series.stroke}
                  initial={reduced ? false : { pathLength: 0, opacity: 0.4 }}
                  animate={{ pathLength: 1, opacity: 1 }}
                  transition={reduced ? { duration: 0 } : { duration: 0.55, ease: [0.16, 1, 0.3, 1] }}
                />
              ) : null
            )}

            {/* Active crosshair line */}
            {activeIdx !== null && active ? (
              <line
                x1={activeX}
                x2={activeX}
                y1={top}
                y2={bottom}
                className="stroke-ink-muted/70"
                strokeWidth="1"
                strokeDasharray="2 2"
                vectorEffect="non-scaling-stroke"
              />
            ) : null}
          </svg>

          {/* Aspect-ratio-safe circular HTML markers (never squashed by preserveAspectRatio="none") */}
          <div className="pointer-events-none absolute inset-x-0 top-0" style={{ height }} aria-hidden>
            {spikes.map(({ point, index }) => {
              const [cx, cy] = coordFor(point.failed, index);
              return (
                <span
                  key={`spike-${point.date}`}
                  style={{ left: `${(cx / W) * 100}%`, top: `${(cy / H) * 100}%` }}
                  className="absolute h-2.5 w-2.5 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-raised bg-warning"
                />
              );
            })}
            {activeIdx !== null && active
              ? seriesMeta.map((series) => {
                  if (!visible[series.key]) return null;
                  const [cx, cy] = coordFor(active[series.key], activeIdx);
                  const borderColor =
                    series.key === 'failed'
                      ? 'border-danger'
                      : series.key === 'passed'
                        ? 'border-success'
                        : 'border-ink-muted';
                  return (
                    <span
                      key={`dot-${series.key}`}
                      style={{ left: `${(cx / W) * 100}%`, top: `${(cy / H) * 100}%` }}
                      className={cn(
                        'absolute h-2.5 w-2.5 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 bg-raised',
                        borderColor
                      )}
                    />
                  );
                })
              : null}
          </div>

          {/* Floating tooltip kept within viewport bounds */}
          {active ? (
            <div
              role="status"
              aria-live="polite"
              className={cn(
                'pointer-events-none absolute top-1 z-10 min-w-[144px] rounded-md border border-hairline bg-overlay px-2.5 py-2 font-mono text-[11px] shadow-e2',
                activeRatio > 0.68 ? 'right-2' : activeRatio < 0.25 ? 'left-2' : 'left-1/2 -translate-x-1/2'
              )}
            >
              <p className="mb-1 border-b border-hairline pb-1 font-medium text-ink">
                {active.date}
              </p>
              <div className="space-y-0.5 tabular-nums">
                {visible.failed ? (
                  <div className="flex items-center justify-between gap-4">
                    <span className="text-danger">Failed</span>
                    <span className="text-ink">{active.failed}</span>
                  </div>
                ) : null}
                {visible.passed ? (
                  <div className="flex items-center justify-between gap-4">
                    <span className="text-success">Exit 0</span>
                    <span className="text-ink">{active.passed}</span>
                  </div>
                ) : null}
                {visible.total ? (
                  <div className="flex items-center justify-between gap-4">
                    <span className="text-ink-muted">Total</span>
                    <span className="text-ink">{active.total}</span>
                  </div>
                ) : null}
                {active.isRegressionSpike ? (
                  <p className="mt-1 border-t border-hairline pt-1 text-[10px] text-warning">
                    Spike (≥2× prior mean, min 3)
                  </p>
                ) : null}
              </div>
            </div>
          ) : null}
        </div>
      </div>

      {/* X axis ticks */}
      <div className="mt-2 flex justify-between pl-8 font-mono text-[10.5px] text-ink-muted tabular-nums">
        <span>{data[0]?.label}</span>
        {data.length > 2 ? <span>{data[Math.floor(data.length / 2)]?.label}</span> : null}
        {data.length > 1 ? <span>{data[data.length - 1]?.label}</span> : null}
      </div>

      {/* Accessible tabular mirror */}
      <table className="sr-only">
        <caption>{title}</caption>
        <thead>
          <tr>
            <th scope="col">Date (UTC)</th>
            <th scope="col">Failed</th>
            <th scope="col">Exit 0</th>
            <th scope="col">Total</th>
            <th scope="col">Regression spike</th>
          </tr>
        </thead>
        <tbody>
          {data.map((point) => (
            <tr key={point.date}>
              <th scope="row">{point.date}</th>
              <td>{point.failed}</td>
              <td>{point.passed}</td>
              <td>{point.total}</td>
              <td>{point.isRegressionSpike ? 'Yes' : 'No'}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </figure>
  );
};

/**
 * A single proportional band showing the composition of a whole (e.g. failure
 * categories). Shares reveal smoothly from left without distorting proportions.
 */
export const StackedBand: React.FC<{
  segments: Array<{ label: string; value: number; tone: Tone }>;
  className?: string;
  emptyMessage?: string;
}> = ({ segments, className, emptyMessage }) => {
  const reduced = useReducedMotion();
  const total = segments.reduce((sum, segment) => sum + segment.value, 0);
  if (total === 0 || segments.length === 0) {
    return <p className={cn('px-5 py-8 text-center text-xs text-ink-muted', className)}>{emptyMessage ?? 'No data.'}</p>;
  }

  return (
    <div className={cn('px-5 pb-5 pt-2', className)}>
      <div
        className="flex h-2 w-full gap-px overflow-hidden rounded-full ring-1 ring-inset ring-hairline"
        role="img"
        aria-label={segments.map((segment) => `${segment.label} ${Math.round((segment.value / total) * 100)}%`).join(', ')}
      >
        {segments.map((segment, index) => (
          <motion.div
            key={segment.label}
            initial={reduced ? false : { scaleX: 0 }}
            animate={{ scaleX: 1 }}
            transition={
              reduced ? { duration: 0 } : { ...MOTION_SPRING.panel, delay: Math.min(index, 6) * 0.04 }
            }
            className={cn(
              'h-full min-w-[3%] origin-left transition-opacity duration-panel ease-standard',
              'first:rounded-l-full last:rounded-r-full',
              TONE_FILL_SOFT[segment.tone],
              'opacity-85 hover:opacity-100'
            )}
            style={{ width: `${(segment.value / total) * 100}%` }}
          />
        ))}
      </div>
      <ul className="mt-3 flex flex-wrap gap-x-4 gap-y-1.5">
        {segments.map((segment) => (
          <li key={segment.label} className="flex items-center gap-1.5 text-xs text-ink-secondary">
            <span className={cn('h-2 w-2 rounded-full', TONE_FILL_SOFT[segment.tone])} aria-hidden />
            <span className="max-w-[10rem] truncate">{segment.label}</span>
            <span className="font-mono tabular-nums text-ink-muted">{Math.round((segment.value / total) * 100)}%</span>
          </li>
        ))}
      </ul>
    </div>
  );
};

/**
 * Radial gauge for a single 0-100 score.
 */
export const HealthRing: React.FC<{
  percent: number;
  tone: Tone;
  caption?: string;
  size?: number;
  className?: string;
}> = ({ percent, tone, caption, size = 96, className }) => {
  const reduced = useReducedMotion();
  const clamped = Math.min(100, Math.max(0, Math.round(percent)));
  const radius = 15.9155;
  const compact = size <= 64;

  return (
    <div className={cn('relative shrink-0', className)} style={{ width: size, height: size }}>
      <svg viewBox="0 0 36 36" width={size} height={size} aria-hidden>
        <circle cx="18" cy="18" r={radius} fill="none" className="stroke-hairline" strokeWidth="2.8" />
        <motion.circle
          cx="18"
          cy="18"
          r={radius}
          fill="none"
          strokeWidth="2.8"
          strokeLinecap="round"
          strokeDashoffset="25"
          initial={reduced ? false : { strokeDasharray: '0 100' }}
          animate={{ strokeDasharray: `${clamped} ${100 - clamped}` }}
          transition={reduced ? { duration: 0 } : MOTION_SPRING.gentle}
          className={TONE_STROKE[tone]}
        />
      </svg>
      <div className="absolute inset-0 flex flex-col items-center justify-center">
        <span className={cn('font-mono font-semibold leading-none tabular-nums', compact ? 'text-sm' : 'text-xl', TONE_TEXT[tone])}>
          {clamped}
        </span>
        {caption && !compact ? (
          <span className="mt-1 max-w-[80%] text-center text-[10px] leading-tight text-ink-muted">{caption}</span>
        ) : null}
      </div>
    </div>
  );
};

/**
 * Minimal SVG bar chart with restrained spring bar-rise entrance and interactive readout.
 */
export const BarChart: React.FC<{
  data: SeriesPoint[];
  title: string;
  valueLabel: string;
  height?: number;
  tone?: 'accent' | 'danger';
  className?: string;
  emptyMessage?: string;
}> = ({ data, title, valueLabel, height = 140, tone = 'accent', className, emptyMessage }) => {
  const [hoveredIdx, setHoveredIdx] = React.useState<number | null>(null);
  const reduced = useReducedMotion();

  if (data.length === 0) {
    return (
      <p className={cn('px-5 py-10 text-center text-xs text-ink-muted', className)}>
        {emptyMessage ?? 'No data for this period.'}
      </p>
    );
  }

  const max = Math.max(...data.map((point) => point.value), 1);
  const hovered = hoveredIdx !== null ? data[hoveredIdx] : null;

  return (
    <figure className={cn('px-5 pb-4 pt-2', className)}>
      <figcaption className="sr-only">
        {title}. {valueLabel}.
      </figcaption>
      <div className="mb-1.5 flex items-center justify-between text-xs text-ink-muted">
        <span className="font-mono text-[11px] tabular-nums">Peak {max}</span>
        {hovered ? (
          <span className="rounded border border-hairline bg-overlay px-2 py-0.5 font-mono text-[11px] tabular-nums text-ink">
            {hovered.label}: {hovered.value} {valueLabel.toLowerCase()}
          </span>
        ) : (
          <span className="text-[11px] text-ink-faint">Hover a bar to inspect</span>
        )}
      </div>
      <div
        className="flex items-end gap-1"
        style={{ height }}
        aria-hidden
        onMouseLeave={() => setHoveredIdx(null)}
      >
        {data.map((point, index) => {
          const ratio = point.value / max;
          return (
            <div
              key={point.label}
              className="group flex h-full flex-1 flex-col justify-end"
              onMouseEnter={() => setHoveredIdx(index)}
            >
              <motion.div
                initial={reduced ? false : { scaleY: 0, opacity: 0.4 }}
                animate={{ scaleY: 1, opacity: 1 }}
                transition={
                  reduced
                    ? { duration: 0 }
                    : { ...MOTION_SPRING.panel, delay: Math.min(index, 14) * 0.02 }
                }
                className={cn(
                  'mx-auto w-full max-w-8 origin-bottom rounded-t-[2px] transition-colors',
                  tone === 'danger' ? 'bg-danger/70 group-hover:bg-danger' : 'bg-accent/70 group-hover:bg-accent'
                )}
                style={{ height: `${Math.max(ratio * 100, 3)}%` }}
                title={`${point.label}: ${point.value}`}
              />
            </div>
          );
        })}
      </div>
      <div className="mt-2 flex justify-between font-mono text-[10.5px] text-ink-muted tabular-nums">
        <span>{data[0]?.label}</span>
        <span>{data[data.length - 1]?.label}</span>
      </div>
      <table className="sr-only">
        <caption>{title}</caption>
        <thead>
          <tr>
            <th scope="col">Bucket</th>
            <th scope="col">{valueLabel}</th>
          </tr>
        </thead>
        <tbody>
          {data.map((point) => (
            <tr key={point.label}>
              <th scope="row">{point.label}</th>
              <td>{point.value}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </figure>
  );
};

export const DistributionBar: React.FC<{
  items: Array<{ label: string; value: number; tone?: Tone }>;
  total: number;
  emptyMessage?: string;
}> = ({ items, total, emptyMessage }) => {
  const reduced = useReducedMotion();
  if (total === 0 || items.length === 0) {
    return <p className="px-5 py-10 text-center text-xs text-ink-muted">{emptyMessage ?? 'No data.'}</p>;
  }

  return (
    <ul className="space-y-3 px-5 pb-5 pt-3">
      {items.map((item, index) => {
        const percent = Math.round((item.value / total) * 100);
        const barTone = item.tone ? TONE_FILL_SOFT[item.tone] : 'bg-accent/80';
        return (
          <li key={item.label}>
            <div className="mb-1.5 flex items-center justify-between gap-3 text-xs">
              <span className="truncate font-medium text-ink-secondary">{item.label}</span>
              <span className="shrink-0 font-mono text-[11px] tabular-nums text-ink-muted">
                {item.value} · {percent}%
              </span>
            </div>
            <div className="h-1.5 overflow-hidden rounded-full bg-overlay" aria-hidden>
              <motion.div
                initial={reduced ? false : { scaleX: 0 }}
                animate={{ scaleX: 1 }}
                transition={
                  reduced
                    ? { duration: 0 }
                    : { ...MOTION_SPRING.panel, delay: Math.min(index, 8) * 0.03 }
                }
                className={cn('h-full origin-left rounded-full', barTone)}
                style={{ width: `${Math.max(percent, 2)}%` }}
              />
            </div>
          </li>
        );
      })}
    </ul>
  );
};
