'use client';

import { ArrowRight } from 'lucide-react';
import { ROUTES } from '../../../lib/routes';
import { useAuthModalStore } from '../../auth/hooks/useAuthModal';
import { useSession } from '../../auth/useSession';

export function FinalCtaSection() {
  const { isAuthenticated } = useSession();
  const openAuthModal = useAuthModalStore((state) => state.openModal);

  return (
    <section className="border-t border-[var(--lp-border)] py-20 sm:py-24 lg:py-28">
      <div className="mx-auto w-full max-w-[1160px] px-5 sm:px-8">
        <div className="mx-auto max-w-2xl text-center">
          <h2 className="text-balance text-[clamp(1.75rem,1.35rem+1.6vw,2.5rem)] font-semibold tracking-[-0.032em] leading-[1.1] text-[var(--lp-text)]">
            Spend less time reading logs. Fix the build.
          </h2>

          <p className="mx-auto mt-4 max-w-[46ch] text-[15px] leading-[1.6] text-[var(--lp-text-secondary)]">
            Connect your GitHub repositories or drop a raw CI log into the sandbox to see Hopper work on real output.
          </p>

          <div className="mt-8 flex flex-col items-center justify-center gap-4 sm:flex-row">
            <a
              href={isAuthenticated ? ROUTES.overview : ROUTES.login}
              onClick={
                isAuthenticated
                  ? undefined
                  : (e) => {
                      e.preventDefault();
                      openAuthModal({
                        mode: 'signup',
                        destination: ROUTES.overview,
                        openerEl: e.currentTarget,
                      });
                    }
              }
              className="hp-press inline-flex h-10 items-center gap-2 rounded-lg bg-[var(--lp-accent)] px-5 text-sm font-medium text-[var(--lp-accent-fg)] hover:bg-[var(--lp-accent-hover)]"
            >
              <span>{isAuthenticated ? 'Open Dashboard' : 'Get started'}</span>
              <ArrowRight className="h-4 w-4" aria-hidden="true" />
            </a>
            <a
              href={isAuthenticated ? ROUTES.investigations : ROUTES.login}
              onClick={
                isAuthenticated
                  ? undefined
                  : (e) => {
                      e.preventDefault();
                      openAuthModal({
                        mode: 'signin',
                        destination: ROUTES.investigations,
                        openerEl: e.currentTarget,
                      });
                    }
              }
              className="text-sm font-medium text-[var(--lp-text-secondary)] transition-colors hover:text-[var(--lp-text)]"
            >
              Open log sandbox
            </a>
          </div>
        </div>
      </div>
    </section>
  );
}
