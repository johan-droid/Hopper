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
import { LogViewer } from './LogViewer';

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

  it('ExecutionTimeline renders all 5 stored pipeline stages without inventing missing data', () => {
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
    expect(html).toContain('Webhook intake');
    expect(html).toContain('Log scrub');
    expect(html).toContain('SHA-256 fingerprint');
    expect(html).toContain('Root-cause synthesis');
    expect(html).toContain('Execution outcome');
    expect(html).toContain('2 lines');
    expect(html).toContain('PR #42');
    expect(html).toContain('openai/gpt-oss-120b');
  });

  it('LogViewer renders terminal header chrome and ERR classification badges cleanly', () => {
    const html = renderToStaticMarkup(
      React.createElement(LogViewer, {
        content: 'Installing packages\nERROR: build failed with exit code 1',
        terminalTitle: 'ci / build',
        highlightLines: [2],
      })
    );
    expect(html).toContain('ci / build');
    expect(html).toContain('2 lines');
    expect(html).toContain('1 highlighted');
    expect(html).toContain('EVIDENCE');
  });
});
