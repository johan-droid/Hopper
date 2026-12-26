'use client';

import { ArrowRight } from 'lucide-react';
import { ROUTES } from '../../../lib/routes';
import { useSession } from '../../auth/useSession';
import { InteractiveInspectorPreview } from './InteractiveInspectorPreview';

export function HeroSection() {
  const { isAuthenticated } = useSession();
  return (
    <section
      id="top"
      className="relative overflow-hidden pt-14 pb-20 sm:pt-24 sm:pb-28"
    >
      {/* Faint radial dot pattern masked softly toward edges — no gradient blobs */}
      <div aria-hidden="true" className="lp-hero-dots pointer-events-none absolute inset-0" />

      <div className="relative mx-auto w-full max-w-[1160px] px-5 sm:px-8">
        <div className="mx-auto max-w-4xl text-center">
          <div className="inline-flex items-center gap-2 rounded-full border border-[var(--lp-border)] bg-[var(--lp-surface)] px-3 py-1 text-xs font-medium text-[var(--lp-text-secondary)] shadow-[inset_0_1px_0_0_var(--lp-sheen)]">
            <span
              aria-hidden="true"
              className="h-2 w-2 rounded-full bg-[var(--lp-accent)]"
            />
            <span>Built for GitHub Actions &amp; CI teams</span>
          </div>

          <h1 className="mt-6 text-balance text-[2.25rem] sm:text-5xl lg:text-[3.5rem] font-semibold tracking-[-0.035em] leading-[1.06] text-[var(--lp-text)]">
            Find the exact root cause of red CI builds in seconds, not logs.
          </h1>

          <p className="mt-5 text-[1rem] sm:text-lg leading-[1.6] text-[var(--lp-text-secondary)] max-w-2xl mx-auto">
            Hopper scrubs secrets from failing workflow logs, isolates the exact error
            lines, detects flaky regressions, and generates copy-ready fix prompts right
            on your pull request.
          </p>

          <div className="mt-8 flex flex-wrap items-center justify-center gap-3">
            <a
              href={isAuthenticated ? ROUTES.overview : ROUTES.login}
              className="hp-press h-11 px-6 rounded-xl bg-[var(--lp-accent)] text-[var(--lp-accent-fg)] hover:bg-[var(--lp-accent-hover)] font-semibold text-sm inline-flex items-center gap-2"
            >
              <span>{isAuthenticated ? 'Open Dashboard' : 'Connect GitHub'}</span>
              <ArrowRight className="h-4 w-4" aria-hidden="true" />
            </a>
            <a
              href="#inspector-preview"
              className="hp-press h-11 px-6 rounded-xl border border-[var(--lp-border)] bg-[var(--lp-surface)] hover:border-[var(--lp-border-strong)] font-medium text-sm text-[var(--lp-text)] inline-flex items-center"
            >
              Try Live Preview
            </a>
          </div>

          <ul className="mt-6 flex flex-col sm:flex-row sm:flex-wrap items-center justify-center gap-x-5 gap-y-1.5 sm:gap-y-2 text-xs font-mono text-[var(--lp-text-muted)]">
            <li>Pre-LLM secret scrubbing</li>
            <li aria-hidden="true" className="hidden sm:inline">·</li>
            <li>AI + heuristic provenance</li>
            <li aria-hidden="true" className="hidden sm:inline">·</li>
            <li>Idempotent PR comments</li>
          </ul>
        </div>

        <InteractiveInspectorPreview />
      </div>
    </section>
  );
}
