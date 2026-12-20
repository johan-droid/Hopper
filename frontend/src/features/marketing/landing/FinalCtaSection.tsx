'use client';

import { ArrowRight } from 'lucide-react';
import { ROUTES } from '../../../lib/routes';
import { useSession } from '../../auth/useSession';

export function FinalCtaSection() {
  const { isAuthenticated } = useSession();

  return (
    <section className="border-t border-[var(--lp-border)] py-20 sm:py-28 lg:py-32">
      <div className="mx-auto w-full max-w-[1160px] px-5 sm:px-8">
        <div className="relative overflow-hidden rounded-2xl border border-[var(--lp-border)] bg-[var(--lp-surface)] px-6 py-14 sm:px-14 sm:py-20 text-center shadow-[inset_0_1px_0_0_var(--lp-sheen)]">
          {/* One crisp top 1px emerald accent hairline */}
          <div
            aria-hidden="true"
            className="pointer-events-none absolute inset-x-0 top-0 h-px bg-gradient-to-r from-transparent via-[var(--lp-accent)]/60 to-transparent"
          />

          <h2 className="mx-auto max-w-2xl text-2xl sm:text-4xl font-semibold tracking-[-0.03em] leading-[1.12] text-[var(--lp-text)]">
            Stop scrolling through ten thousand lines of red CI logs.
          </h2>

          <p className="mx-auto mt-4 max-w-xl text-sm sm:text-[1rem] leading-[1.6] text-[var(--lp-text-secondary)]">
            Connect your GitHub repositories in under a minute, or drop a failing CI
            log into the sandbox right now.
          </p>

          <div className="mt-8 flex flex-wrap items-center justify-center gap-3">
            <a
              href={isAuthenticated ? ROUTES.overview : ROUTES.login}
              className="inline-flex h-11 items-center gap-2 rounded-xl bg-[var(--lp-accent)] px-6 text-sm font-semibold text-[var(--lp-accent-fg)] transition-colors duration-150 hover:bg-[var(--lp-accent-hover)]"
            >
              <span>{isAuthenticated ? 'Open Dashboard' : 'Get started with GitHub'}</span>
              <ArrowRight className="h-4 w-4" aria-hidden="true" />
            </a>
            <a
              href={isAuthenticated ? ROUTES.investigations : ROUTES.login}
              className="inline-flex h-11 items-center rounded-xl border border-[var(--lp-border)] bg-[var(--lp-surface)] px-6 text-sm font-medium text-[var(--lp-text)] transition-colors duration-150 hover:border-[var(--lp-border-strong)]"
            >
              Open Log Sandbox
            </a>
          </div>
        </div>
      </div>
    </section>
  );
}
