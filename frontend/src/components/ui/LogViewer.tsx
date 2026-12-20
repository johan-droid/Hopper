import React, { useEffect, useMemo, useRef, useState } from 'react';
import { useVirtualizer } from '@tanstack/react-virtual';
import { CopyButton, Input } from './primitives';
import { cn } from '../../lib/cn';

export interface LogViewerProps {
  /** Raw text. It is always rendered as text nodes — never as HTML. */
  content: string;
  /** 1-based first line number, so extracted excerpts keep their real numbering. */
  startLine?: number;
  className?: string;
  maxHeight?: string;
  /** Lines highlighted as evidence (for example from a diagnosis). */
  highlightLines?: number[];
  /** Line number to scroll into view and flash briefly when clicked in evidence list. */
  focusedLine?: number | null;
  /** Incrementing token to re-trigger the flash animation on repeat clicks. */
  flashTick?: number;
}

interface RenderedLine {
  number: number;
  text: string;
}

/**
 * Above this many lines the list is windowed. Short excerpts render as a plain
 * ordered list so the DOM stays simple for the common case.
 */
const VIRTUALIZE_AFTER = 200;
const ESTIMATED_ROW_HEIGHT = 19;

const LogLine: React.FC<{
  line: RenderedLine;
  isMatch: boolean;
  isEvidence: boolean;
  isFlashing: boolean;
  wrap: boolean;
  measureRef?: (element: HTMLLIElement | null) => void;
  index?: number;
  style?: React.CSSProperties;
}> = ({ line, isMatch, isEvidence, isFlashing, wrap, measureRef, index, style }) => (
  <li
    ref={measureRef}
    data-index={index}
    data-line-number={line.number}
    data-evidence={isEvidence || undefined}
    data-flashing={isFlashing || undefined}
    style={style}
    className={cn(
      'flex gap-3 border-l-2 px-3',
      isFlashing
        ? 'hp-line-flash border-l-[var(--hp-accent)]'
        : isEvidence
          ? 'border-l-danger bg-danger/5'
          : isMatch
            ? 'border-l-warning bg-warning/5'
            : 'border-l-transparent'
    )}
  >
    <span className="w-10 shrink-0 select-none text-right text-ink-muted/70" aria-hidden>
      {line.number}
    </span>
    <span
      className={cn(
        'log-line text-ink-secondary',
        wrap ? 'whitespace-pre-wrap break-words' : 'whitespace-pre'
      )}
    >
      {line.text || '\u00a0'}
    </span>
  </li>
);

export const LogViewer: React.FC<LogViewerProps> = ({
  content,
  startLine = 1,
  className,
  maxHeight = '24rem',
  highlightLines = [],
  focusedLine = null,
  flashTick = 0,
}) => {
  const [query, setQuery] = useState('');
  const [wrap, setWrap] = useState(true);
  const [flashingLine, setFlashingLine] = useState<number | null>(null);
  const scrollRef = useRef<HTMLDivElement>(null);

  const lines = useMemo<RenderedLine[]>(() => {
    const raw = content.replace(/\r\n/g, '\n').split('\n');
    return raw.map((text, index) => ({ number: startLine + index, text }));
  }, [content, startLine]);

  const highlightSet = useMemo(() => new Set(highlightLines), [highlightLines]);
  const normalizedQuery = query.trim().toLowerCase();
  const matchCount = normalizedQuery
    ? lines.filter((line) => line.text.toLowerCase().includes(normalizedQuery)).length
    : 0;

  const virtual = lines.length > VIRTUALIZE_AFTER;

  const virtualizer = useVirtualizer({
    count: lines.length,
    getScrollElement: () => scrollRef.current,
    estimateSize: () => ESTIMATED_ROW_HEIGHT,
    overscan: 16,
    enabled: virtual,
  });

  useEffect(() => {
    if (focusedLine === null || focusedLine === undefined) return;
    const targetIndex = lines.findIndex((line) => line.number === focusedLine);
    if (targetIndex < 0) return;
    if (virtual) {
      virtualizer.scrollToIndex(targetIndex, { align: 'center' });
    } else {
      const container = scrollRef.current;
      const el = container?.querySelector<HTMLElement>(`[data-line-number="${focusedLine}"]`);
      el?.scrollIntoView({ block: 'center', behavior: 'smooth' });
    }
    setFlashingLine(focusedLine);
    const timer = window.setTimeout(() => {
      setFlashingLine((current) => (current === focusedLine ? null : current));
    }, 900);
    return () => window.clearTimeout(timer);
  }, [focusedLine, flashTick, lines, virtual, virtualizer]);

  return (
    <div className={cn('hop-log-surface overflow-hidden rounded-md border border-hairline', className)}>
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-hairline px-3 py-2">
        <div className="flex items-center gap-2">
          <label className="sr-only" htmlFor="log-search">
            Search log lines
          </label>
          <Input
            id="log-search"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder="Search log lines…"
            className="h-7 w-48 text-xs"
          />
          {normalizedQuery ? (
            <span className="text-xs tabular-nums text-ink-muted" aria-live="polite">
              {matchCount} match{matchCount === 1 ? '' : 'es'}
            </span>
          ) : null}
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {virtual ? (
            <span className="text-[11px] tabular-nums text-ink-muted">
              {lines.length.toLocaleString()} lines (windowed)
            </span>
          ) : null}
          <button
            type="button"
            aria-pressed={wrap}
            onClick={() => setWrap((current) => !current)}
            className="inline-flex min-h-7 items-center rounded-md border border-hairline bg-raised px-2 text-[11px] font-medium text-ink-secondary transition-colors duration-fast ease-standard hover:border-ink-muted/50 hover:text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/60"
            title="Toggle line wrapping"
          >
            Wrap lines
          </button>
          <CopyButton value={content} label="Copy log" />
        </div>
      </div>

      <div
        ref={scrollRef}
        className="overflow-auto font-mono text-[11.5px] leading-[1.65]"
        style={{ maxHeight }}
        tabIndex={0}
        role="region"
        aria-label="CI log output"
      >
        {virtual ? (
          <ol className="relative min-w-full" style={{ height: virtualizer.getTotalSize() }}>
            {virtualizer.getVirtualItems().map((virtualRow) => {
              const line = lines[virtualRow.index];
              return (
                <LogLine
                  key={`${line.number}-${flashingLine === line.number ? flashTick : 0}`}
                  line={line}
                  index={virtualRow.index}
                  measureRef={virtualizer.measureElement}
                  isMatch={Boolean(
                    normalizedQuery && line.text.toLowerCase().includes(normalizedQuery)
                  )}
                  isEvidence={highlightSet.has(line.number)}
                  isFlashing={flashingLine === line.number}
                  wrap={wrap}
                  style={{
                    position: 'absolute',
                    top: 0,
                    left: 0,
                    width: '100%',
                    transform: `translateY(${virtualRow.start}px)`,
                  }}
                />
              );
            })}
          </ol>
        ) : (
          <ol className="min-w-full">
            {lines.map((line) => (
              <LogLine
                key={`${line.number}-${flashingLine === line.number ? flashTick : 0}`}
                line={line}
                isMatch={Boolean(
                  normalizedQuery && line.text.toLowerCase().includes(normalizedQuery)
                )}
                isEvidence={highlightSet.has(line.number)}
                isFlashing={flashingLine === line.number}
                wrap={wrap}
              />
            ))}
          </ol>
        )}
      </div>
    </div>
  );
};
