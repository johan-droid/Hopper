import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import {
  ClickPulseOverlay,
  SlidingPillGroup,
  TactileButton,
} from './MotionPrimitives';
import { ExecutionTimeline } from './ExecutionTimeline';
import { LogViewer, inferLogSeverity } from './LogViewer';

describe('MotionPrimitives', () => {
  it('TactileButton renders hp-press, children, and aria-busy loading state', () => {
    const idleHtml = renderToStaticMarkup(
      React.createElement(TactileButton, { type: 'button' }, 'Continue with GitHub')
    );
    expect(idleHtml).toContain('hp-press');
    expect(idleHtml).toContain('Continue with GitHub');
    expect(idleHtml).not.toContain('aria-busy="true"');

    const loadingHtml = renderToStaticMarkup(
      React.createElement(TactileButton, { type: 'button', loading: true }, 'Redirecting')
    );
    expect(loadingHtml).toContain('aria-busy="true"');
    expect(loadingHtml).toContain('disabled=""');
    expect(loadingHtml).toContain('hp-icon-pop');
  });

  it('ClickPulseOverlay renders aria-hidden pointer-events-none pulse rings and empty when idle', () => {
    expect(
      renderToStaticMarkup(
        React.createElement(ClickPulseOverlay, { pulses: [], onDone: () => undefined })
      )
    ).toBe('');

    const html = renderToStaticMarkup(
      React.createElement(ClickPulseOverlay, {
        pulses: [{ id: 1, x: 24, y: 12, size: 64 }],
        onDone: () => undefined,
      })
    );
    expect(html).toContain('hp-pulse-ring');
    expect(html).toContain('aria-hidden="true"');
    expect(html).toContain('left:24px');
    expect(html).toContain('top:12px');
  });

  it('SlidingPillGroup renders children inside a relative positioning container', () => {
    const html = renderToStaticMarkup(
      React.createElement(SlidingPillGroup, {
        activeKey: 'all',
        orientation: 'horizontal',
        children: React.createElement('button', { type: 'button', 'aria-pressed': true }, 'All'),
      })
    );
    expect(html).toContain('relative');
    expect(html).toContain('All');
  });

  it('motion.css enforces GPU-only rules and prefers-reduced-motion override', () => {
    const css = readFileSync(
      resolve(process.cwd(), 'src/styles/motion.css'),
      'utf8'
    );
    expect(css).toContain('--ease-spring');
    expect(css).toContain('@media (prefers-reduced-motion: reduce)');
    expect(css).toContain('pointer-events: none');
    expect(css).toContain('.hp-line-flash');
    expect(css).toContain('.hp-alert-enter');
    expect(css).toContain('.hp-collapse');
    expect(css).toContain('.hp-live-ping');
  });

  it('ExecutionTimeline presents a pipeline execution summary, never a recorded stage timeline', () => {
    const html = renderToStaticMarkup(
      React.createElement(ExecutionTimeline, {
        failedAt: '2026-12-26T08:00:00.000Z',
        commitSha: 'abcdef1234567890abcdef1234567890abcdef12',
        exitCode: 1,
        durationMs: 12400,
        snippet: 'line 1\nERROR TS2345: Type mismatch',
        signatureHash: '1234567890abcdef1234567890abcdef',
        errorCategory: 'build_compile',
        flakinessScore: 12,
        hasDiagnosis: true,
        provenanceLabel: 'AI analysis',
        modelName: 'openai/gpt-oss-120b',
        prNumber: 42,
      })
    );
    expect(html).toContain('Pipeline execution summary');
    expect(html).toContain('no persisted stage events');
    expect(html).not.toContain('Recorded execution stages');
    expect(html).not.toContain('Recorded pipeline execution stages');
    expect(html).not.toContain('Stored backend telemetry');
    expect(html).toContain('Failure recorded');
    expect(html).toContain('Log scrub');
    expect(html).toContain('SHA-256 fingerprint');
    expect(html).toContain('Root-cause synthesis');
    expect(html).toContain('Execution outcome');
    expect(html).toContain('2 lines');
    expect(html).toContain('PR #42');
    expect(html).toContain('12s');
    expect(html).toContain('openai/gpt-oss-120b');
    expect(html).toContain('data-evidence="known"');
    expect(html).toContain('data-evidence="inferred"');
    expect(html).toContain('Known');
    expect(html).toContain('Inferred');
  });

  it('ExecutionTimeline reports missing fields honestly without invented durations or diagnoses', () => {
    const html = renderToStaticMarkup(
      React.createElement(ExecutionTimeline, {
        failedAt: '2026-12-26T08:00:00.000Z',
        commitSha: '',
        exitCode: null,
        durationMs: null,
        snippet: '',
        signatureHash: null,
        hasDiagnosis: false,
      })
    );
    expect(html).toContain('Not available');
    expect(html).toContain('Duration not recorded');
    expect(html).toContain('Exit code not recorded');
    expect(html).toContain('Not assigned');
    expect(html).toContain('No excerpt');
    expect(html).not.toContain('Pending');
    expect(html).not.toContain('Completed');
    expect(html).not.toContain('Duration n/a');
  });

  it('ExecutionTimeline handles successful runs and legacy rows without stage events', () => {
    const html = renderToStaticMarkup(
      React.createElement(ExecutionTimeline, {
        failedAt: '2026-12-26T08:00:00.000Z',
        commitSha: 'abcdef1',
        exitCode: 0,
        durationMs: 0,
        snippet: 'ok',
        signatureHash: null,
        hasDiagnosis: false,
        provenanceLabel: null,
      })
    );
    expect(html).toContain('Passed (0)');
    expect(html).toContain('Pipeline execution summary');
    expect(html).toContain('0ms');
    expect(html).toContain('No diagnosis report stored');
  });

  it('LogViewer renders terminal header chrome and inferred severity badges cleanly', () => {
    const html = renderToStaticMarkup(
      React.createElement(LogViewer, {
        content: 'Installing packages\nERROR: build failed with exit code 1\nWARN deprecated flag',
        terminalTitle: 'ci / build',
        highlightLines: [2],
      })
    );
    expect(html).toContain('ci / build');
    expect(html).toContain('3 lines');
    expect(html).toContain('1 highlighted');
    expect(html).toContain('EVIDENCE');
    expect(html).toContain('data-severity-source="inferred"');
    expect(html).toContain('data-inferred-severity="error"');
    expect(html).toContain('data-inferred-severity="warn"');
    expect(html).toContain('severity inferred');
  });

  it('LogViewer gives simultaneous instances unique search input ids', () => {
    const html = renderToStaticMarkup(
      React.createElement(
        React.Fragment,
        null,
        React.createElement(LogViewer, { content: 'alpha', terminalTitle: 'first' }),
        React.createElement(LogViewer, { content: 'beta', terminalTitle: 'second' })
      )
    );
    expect(html).not.toContain('id="log-search"');
    const ids = [...html.matchAll(/<input[^>]*id="([^"]+)"/g)].map((match) => match[1]);
    expect(ids).toHaveLength(2);
    expect(new Set(ids).size).toBe(2);
    for (const id of ids) expect(html).toContain(`for="${id}"`);
  });

  it('LogViewer renders an explicit empty state for empty content', () => {
    const html = renderToStaticMarkup(React.createElement(LogViewer, { content: '' }));
    expect(html).toContain('0 lines');
    expect(html).toContain('data-testid="log-empty"');
    expect(html).toContain('No log lines captured for this excerpt.');
    expect(html).not.toContain('data-line-number');
  });

  it('LogViewer windows very large logs instead of dumping every line into the DOM', () => {
    const content = Array.from({ length: 250 }, (_, index) => `line ${index + 1}`).join('\n');
    const html = renderToStaticMarkup(React.createElement(LogViewer, { content }));
    expect(html).toContain('250 lines');
    expect(html).toContain('windowed');
  });

  it('infers severity from log text without claiming backend severity', () => {
    expect(inferLogSeverity('ERROR: boom')).toBe('error');
    expect(inferLogSeverity('Warning: slow')).toBe('warn');
    expect(inferLogSeverity('Installing packages')).toBe('info');
  });
});
