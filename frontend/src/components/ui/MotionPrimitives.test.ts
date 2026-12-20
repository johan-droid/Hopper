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
});
