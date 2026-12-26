import React, { useEffect, useId, useMemo, useRef, useState } from 'react';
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
  /** Optional caption shown in the terminal header bar (defaults to `CI output`). */
  terminalTitle?: string;
}

export type InferredSeverity = 'error' | 'warn' | 'info';

interface RenderedLine {
  number: number;
  text: string;
  /**
   * Severity inferred from the log line text. Hopper's backend does not store
   * per-line severity, so this is presentation-only and never treated as
   * authoritative backend metadata.
   */
  inferredSeverity: InferredSeverity;
}

/** Infers a display severity from log text; kept separate from stored data. */
export function inferLogSeverity(text: string): InferredSeverity {
  if (/\b(ERR!|ERROR|FAIL(?:ED)?|FATAL|Exception|AssertionError|TS\d{4})\b/i.test(text)) {
    return 'error';
  }
  if (/\b(WARN(?:ING)?|deprecated|timeout)\b/i.test(text)) {
    return 'warn';
  }
  return 'info';
}

/**
 * Above this many lines the list is windowed. Short excerpts render as a plain
 * ordered list so the DOM stays simple for the common case.
 */
const VIRTUALIZE_AFTER = 200;
const ESTIMATED_ROW_HEIGHT = 20;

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
    data-severity-source="inferred"
    data-inferred-severity={line.inferredSeverity}
    style={style}
    className={cn(
      'flex items-baseline gap-3 border-l-2 px-3 py-0.5 transition-colors duration-fast',
      isFlashing
        ? 'hp-line-flash border-l-[var(--hp-accent)]'
        : isEvidence
          ? 'border-l-danger bg-danger/10'
          : isMatch
            ? 'border-l-warning bg-warning/10'
            : line.inferredSeverity === 'error'
              ? 'border-l-danger/50 bg-danger/[0.04]'
              : 'border-l-transparent hover:bg-white/[0.03]'
    )}
  >
    <span className="w-10 shrink-0 select-none text-right font-mono text-[10.5px] text-ink-muted/70 tabular-nums" aria-hidden>
      {line.number}
    </span>
    {isEvidence ? (
      <span
        className="shrink-0 rounded bg-danger/20 px-1 py-0 text-[9px] font-semibold uppercase tracking-wider text-danger"
        aria-hidden
      >
        EVIDENCE
      </span>
    ) : null}
    {line.inferredSeverity === 'error' ? (
      <span
        className="shrink-0 rounded bg-danger/15 px-1 py-0 text-[9px] font-medium uppercase tracking-wider text-danger/90"
        aria-hidden
        title="Inferred from log text; not backend severity"
      >
        ERR
      </span>
    ) : line.inferredSeverity === 'warn' ? (
      <span
        className="shrink-0 rounded bg-warning/15 px-1 py-0 text-[9px] font-medium uppercase tracking-wider text-warning/90"
        aria-hidden
        title="Inferred from log text; not backend severity"
      >
        WARN
      </span>
    ) : null}
    <span
      className={cn(
        'log-line text-ink-secondary',
        isEvidence && 'text-ink',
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
  terminalTitle = 'CI output',
}) => {
  const [query, setQuery] = useState('');
  const [wrap, setWrap] = useState(true);
  const [flashingLine, setFlashingLine] = useState<number | null>(null);
  const scrollRef = useRef<HTMLDivElement>(null);
  const searchId = useId();

  const lines = useMemo<RenderedLine[]>(() => {
    if (content.length === 0) return [];
    return content
      .replace(/\r\n/g, '\n')
      .split('\n')
      .map((text, index) => ({
        number: startLine + index,
        text,
        inferredSeverity: inferLogSeverity(text),
      }));
  }, [content, startLine]);

  const highlightSet = useMemo(() => new Set(highlightLines), [highlightLines]);
  const normalizedQuery = query.trim().toLowerCase();
  const matchedLineNumbers = useMemo(() => {
    const matches = new Set<number>();
    if (!normalizedQuery) return matches;
    for (const line of lines) {
      if (line.text.toLowerCase().includes(normalizedQuery)) matches.add(line.number);
    }
    return matches;
  }, [lines, normalizedQuery]);
  const matchCount = matchedLineNumbers.size;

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
    <div
      data-testid="log-viewer"
      className={cn('hop-log-surface hop-terminal-well overflow-hidden rounded-lg', className)}
    >
      <div className="hop-terminal-header flex flex-wrap items-center justify-between gap-2 px-3 py-2">
        <div className="flex items-center gap-2.5">
          <span className="hidden items-center gap-1.5 sm:inline-flex" aria-hidden>
            <span className="h-2.5 w-2.5 rounded-full bg-white/15" />
            <span className="h-2.5 w-2.5 rounded-full bg-white/15" />
            <span className="h-2.5 w-2.5 rounded-full bg-accent/60" />
          </span>
          <span className="font-mono text-[11px] font-medium text-ink-secondary">{terminalTitle}</span>
          <span className="font-mono text-[10.5px] tabular-nums text-ink-muted">
            {lines.length.toLocaleString()} {lines.length === 1 ? 'line' : 'lines'}
            {virtual ? ' · windowed' : ''}
          </span>
          <span
            className="hidden font-mono text-[10px] text-ink-faint lg:inline"
            title="ERR / WARN tags are inferred from log text, not stored backend severity"
          >
            severity inferred
          </span>
          {highlightLines.length > 0 ? (
            <span className="rounded bg-danger/15 px-1.5 py-0.5 font-mono text-[10px] font-medium text-danger tabular-nums">
              {highlightLines.length} highlighted
            </span>
          ) : null}
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <label className="sr-only" htmlFor={searchId}>
            Search log lines
          </label>
          <Input
            id={searchId}
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder="Search log lines…"
            className="h-7 w-40 text-xs sm:w-48"
          />
          {normalizedQuery ? (
            <span
              className="text-xs tabular-nums text-ink-muted"
              aria-live="polite"
              data-testid="log-match-count"
            >
              {matchCount === 0
                ? 'No matches'
                : `${matchCount} match${matchCount === 1 ? '' : 'es'}`}
            </span>
          ) : null}
          <button
            type="button"
            aria-pressed={wrap}
            onClick={() => setWrap((current) => !current)}
            className="hp-press inline-flex min-h-7 items-center rounded-md border border-hairline bg-raised px-2 text-[11px] font-medium text-ink-secondary hover:border-ink-muted/50 hover:text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/60"
            title="Toggle line wrapping"
          >
            Wrap lines
          </button>
          <CopyButton value={content} label="Copy log" />
        </div>
      </div>

      <div
        ref={scrollRef}
        className="overflow-auto py-1 font-mono text-[11.5px] leading-[1.65]"
        style={{ maxHeight }}
        tabIndex={0}
        role="region"
        aria-label="CI log output"
      >
        {lines.length === 0 ? (
          <p
            className="px-3 py-8 text-center font-mono text-xs text-ink-muted"
            data-testid="log-empty"
          >
            No log lines captured for this excerpt.
          </p>
        ) : virtual ? (
          <ol className="relative min-w-full" style={{ height: virtualizer.getTotalSize() }}>
            {virtualizer.getVirtualItems().map((virtualRow) => {
              const line = lines[virtualRow.index];
              return (
                <LogLine
                  key={`${line.number}-${flashingLine === line.number ? flashTick : 0}`}
                  line={line}
                  index={virtualRow.index}
                  measureRef={virtualizer.measureElement}
                  isMatch={matchedLineNumbers.has(line.number)}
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
                isMatch={matchedLineNumbers.has(line.number)}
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
