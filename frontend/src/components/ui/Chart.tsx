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

/* SVG gradient stops need explicit stop-color, not background utilities. */
const TONE_STOP: Record<Tone, string> = {
  neutral: '[stop-color:rgb(var(--text-muted))]',
  accent: '[stop-color:rgb(var(--accent))]',
  success: '[stop-color:rgb(var(--success))]',
  warning: '[stop-color:rgb(var(--warning))]',
  danger: '[stop-color:rgb(var(--danger))]',
  info: '[stop-color:rgb(var(--info))]',
};

/**
 * Dependency-free SVG area chart with Motion.dev one-time SVG `pathLength` line-draw
 * entrance. The viewBox stretches with `preserveAspectRatio="none"` while strokes opt out
 * via `vector-effect="non-scaling-stroke"`. Data is mirrored in an accessible table.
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
  const mid = max / 2;
  const formatTick = (value: number) => (Number.isInteger(value) ? String(value) : value.toFixed(1));
  const W = 100;
  const H = 40;
  const top = 2;
  const usable = H - top - 2;
  const stepX = data.length > 1 ? W / (data.length - 1) : 0;
  const points = data.map((point, index) => {
    const x = data.length === 1 ? W / 2 : index * stepX;
    const y = top + usable - (point.value / max) * usable;
    return [x, y] as const;
  });
  const linePath = points
    .map(([x, y], idx) => `${idx === 0 ? 'M' : 'L'}${x.toFixed(2)},${y.toFixed(2)}`)
    .join(' ');
  const areaPoints = points.map(([x, y]) => `${x.toFixed(2)},${y.toFixed(2)}`).join(' ');
  const area = `0,${H} ${areaPoints} ${W},${H}`;
  const hovered = hoveredIdx !== null ? data[hoveredIdx] : null;
  const hoveredPoint = hoveredIdx !== null ? points[hoveredIdx] : null;

  return (
    <figure className={cn('px-5 pb-4 pt-2', className)}>
      <figcaption className="sr-only">
        {title}. {valueLabel}.
      </figcaption>
      <div className="mb-1.5 flex items-center justify-between text-xs text-ink-muted">
        <span className="font-mono text-[11px] tabular-nums">Peak: {max}</span>
        {hovered ? (
          <span className="rounded bg-overlay px-2 py-0.5 font-mono text-[11px] tabular-nums text-ink ring-1 ring-hairline">
            {hovered.label}: {hovered.value} {valueLabel.toLowerCase()}
          </span>
        ) : (
          <span>Hover chart to inspect</span>
        )}
      </div>
      <div className="flex items-stretch gap-2">
        <div className="flex flex-col justify-between py-0.5 text-right font-mono text-[11px] text-ink-muted tabular-nums">
          <span>{formatTick(max)}</span>
          <span>{formatTick(mid)}</span>
          <span>0</span>
        </div>
        <div className="relative flex-1">
          <svg
            viewBox={`0 0 ${W} ${H}`}
            preserveAspectRatio="none"
            style={{ height }}
            className="w-full cursor-crosshair"
            onMouseLeave={() => setHoveredIdx(null)}
            onMouseMove={(e) => {
              const rect = e.currentTarget.getBoundingClientRect();
              const ratio = Math.min(1, Math.max(0, (e.clientX - rect.left) / rect.width));
              const idx = Math.round(ratio * (data.length - 1));
              setHoveredIdx(idx);
            }}
            aria-hidden
          >
            <defs>
              <linearGradient id={gradientId} x1="0" y1="0" x2="0" y2="1">
                <stop offset="0%" className={TONE_STOP[tone]} style={{ stopOpacity: 'var(--chart-fill-opacity)' }} />
                <stop offset="100%" stopColor="transparent" stopOpacity="0" />
              </linearGradient>
            </defs>
            {[0.25, 0.5, 0.75].map((fraction) => (
              <line
                key={fraction}
                x1="0"
                x2={W}
                y1={top + usable * fraction}
                y2={top + usable * fraction}
                className="stroke-hairline"
                strokeWidth="1"
                vectorEffect="non-scaling-stroke"
              />
            ))}
            <motion.polygon
              points={area}
              fill={`url(#${gradientId})`}
              initial={reduced ? false : { opacity: 0 }}
              animate={{ opacity: 1 }}
              transition={reduced ? { duration: 0 } : { duration: 0.45, delay: 0.1 }}
            />
            <motion.path
              d={linePath}
              fill="none"
              strokeWidth="2"
              strokeLinejoin="round"
              strokeLinecap="round"
              vectorEffect="non-scaling-stroke"
              className={TONE_STROKE[tone]}
              initial={reduced ? false : { pathLength: 0, opacity: 0.35 }}
              animate={{ pathLength: 1, opacity: 1 }}
              transition={reduced ? { duration: 0 } : { duration: 0.65, ease: [0.16, 1, 0.3, 1] }}
            />
            {hoveredPoint ? (
              <>
                <line
                  x1={hoveredPoint[0]}
                  x2={hoveredPoint[0]}
                  y1={0}
                  y2={H}
                  className="stroke-ink-muted"
                  strokeWidth="1"
                  strokeDasharray="2 2"
                  vectorEffect="non-scaling-stroke"
                />
                <circle
                  cx={hoveredPoint[0]}
                  cy={hoveredPoint[1]}
                  r="1.6"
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
      <div className="mt-2 flex justify-between pl-5 font-mono text-[11px] text-ink-muted tabular-nums">
        <span>{data[0]?.label}</span>
        {data.length > 2 ? <span>{data[Math.floor(data.length / 2)]?.label}</span> : null}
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
        className="flex h-3 w-full gap-px overflow-hidden rounded-full ring-1 ring-inset ring-hairline"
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
  const radius = 15.9155; // circumference === 100
  const compact = size <= 64;

  return (
    <div className={cn('relative shrink-0', className)} style={{ width: size, height: size }}>
      <svg viewBox="0 0 36 36" width={size} height={size} aria-hidden>
        <circle cx="18" cy="18" r={radius} fill="none" className="stroke-hairline" strokeWidth="3.6" />
        <motion.circle
          cx="18"
          cy="18"
          r={radius}
          fill="none"
          strokeWidth="3.6"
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
 * Minimal SVG bar chart with restrained spring bar-rise entrance and interactive tooltip readout.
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
        <span className="font-mono text-[11px] tabular-nums">Peak: {max}</span>
        {hovered ? (
          <span className="rounded bg-overlay px-2 py-0.5 font-mono text-[11px] tabular-nums text-ink ring-1 ring-hairline">
            {hovered.label}: {hovered.value} {valueLabel.toLowerCase()}
          </span>
        ) : (
          <span>Hover a bar to inspect</span>
        )}
      </div>
      <div
        className="flex items-end gap-1.5"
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
                  'mx-auto w-full max-w-10 origin-bottom rounded-t-sm transition-colors',
                  tone === 'danger' ? 'bg-danger/70 group-hover:bg-danger' : 'bg-accent/70 group-hover:bg-accent'
                )}
                style={{ height: `${Math.max(ratio * 100, 3)}%` }}
                title={`${point.label}: ${point.value}`}
              />
            </div>
          );
        })}
      </div>
      <div className="mt-2 flex justify-between font-mono text-[11px] text-ink-muted tabular-nums">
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
  items: Array<{ label: string; value: number }>;
  total: number;
  emptyMessage?: string;
}> = ({ items, total, emptyMessage }) => {
  const reduced = useReducedMotion();
  if (total === 0 || items.length === 0) {
    return <p className="px-5 py-8 text-center text-xs text-ink-muted">{emptyMessage ?? 'No data.'}</p>;
  }

  return (
    <ul className="space-y-2.5 px-5 pb-5 pt-2">
      {items.map((item, index) => {
        const percent = Math.round((item.value / total) * 100);
        return (
          <li key={item.label}>
            <div className="mb-1 flex items-center justify-between gap-3 text-xs">
              <span className="truncate text-ink-secondary">{item.label}</span>
              <span className="shrink-0 font-mono tabular-nums text-ink-muted">
                {item.value} ({percent}%)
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
                className="h-full origin-left rounded-full bg-accent/80"
                style={{ width: `${percent}%` }}
              />
            </div>
          </li>
        );
      })}
    </ul>
  );
};
