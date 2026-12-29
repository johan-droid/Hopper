'use client';

import { HopperBadge } from '../brand';
import { ROUTES } from '../../../lib/routes';
import { useAuthModalStore } from '../../auth/hooks/useAuthModal';
import { useSession } from '../../auth/useSession';

export function LandingFooter() {
  const { isAuthenticated } = useSession();
  const openAuthModal = useAuthModalStore((state) => state.openModal);

  return (
    <footer className="border-t border-[var(--lp-border)] py-12">
      <div className="mx-auto w-full max-w-[1160px] px-5 sm:px-8">
        <div className="grid grid-cols-2 gap-8 sm:grid-cols-4">
          {/* Col 1: Brand */}
          <div className="col-span-2 sm:col-span-1">
            <a
              href={ROUTES.landing}
              className="inline-flex items-center gap-2 text-[14px] font-semibold tracking-[-0.02em] text-[var(--lp-text)]"
            >
              <span className="inline-flex h-6 w-6 shrink-0 items-center justify-center overflow-hidden rounded-[6px] border border-[var(--lp-border)]">
                <HopperBadge className="h-6 w-6" />
              </span>
              <span>Hopper</span>
            </a>
            <p className="mt-3 max-w-[24ch] text-[13px] leading-[1.55] text-[var(--lp-text-muted)]">
              CI/CD failure diagnosis and flakiness intelligence for engineering teams.
            </p>
          </div>

          {/* Col 2: Product */}
          <div>
            <p className="text-[13px] font-medium text-[var(--lp-text)]">Product</p>
            <nav aria-label="Product" className="mt-3">
              <ul className="space-y-2 text-[13px] text-[var(--lp-text-muted)]">
                <li>
                  <a href="#bento-features" className="transition-colors hover:text-[var(--lp-text)]">
                    Features
                  </a>
                </li>
                <li>
                  <a href="#inspector-preview" className="transition-colors hover:text-[var(--lp-text)]">
                    Inspector
                  </a>
                </li>
                <li>
                  <a href="#how-it-works" className="transition-colors hover:text-[var(--lp-text)]">
                    How it works
                  </a>
                </li>
                <li>
                  <a
                    href={isAuthenticated ? ROUTES.overview : ROUTES.login}
                    onClick={
                      isAuthenticated
                        ? undefined
                        : (e) => {
                            e.preventDefault();
                            openAuthModal({
                              mode: 'signin',
                              destination: ROUTES.overview,
                              openerEl: e.currentTarget,
                            });
                          }
                    }
                    className="transition-colors hover:text-[var(--lp-text)]"
                  >
                    {isAuthenticated ? 'Dashboard' : 'Sign in'}
                  </a>
                </li>
              </ul>
            </nav>
          </div>

          {/* Col 3: Platform */}
          <div>
            <p className="text-[13px] font-medium text-[var(--lp-text)]">Platform</p>
            <nav aria-label="Platform" className="mt-3">
              <ul className="space-y-2 text-[13px] text-[var(--lp-text-muted)]">
                <li>
                  <a href="#inspector-preview" className="transition-colors hover:text-[var(--lp-text)]">
                    Split Inspector
                  </a>
                </li>
                <li>
                  <a href="#bento-features" className="transition-colors hover:text-[var(--lp-text)]">
                    Flakiness Tracking
                  </a>
                </li>
                <li>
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
                    className="transition-colors hover:text-[var(--lp-text)]"
                  >
                    Log Sandbox
                  </a>
                </li>
                <li>
                  <a href="#bento-features" className="transition-colors hover:text-[var(--lp-text)]">
                    GitHub PR Bot
                  </a>
                </li>
              </ul>
            </nav>
          </div>

          {/* Col 4: Trust & Support */}
          <div>
            <p className="text-[13px] font-medium text-[var(--lp-text)]">Trust &amp; Support</p>
            <nav aria-label="Trust and Support" className="mt-3">
              <ul className="space-y-2 text-[13px] text-[var(--lp-text-muted)]">
                <li>
                  <a
                    href="#security-architecture"
                    className="transition-colors hover:text-[var(--lp-text)]"
                  >
                    Security Architecture
                  </a>
                </li>
                <li>
                  <a
                    href={ROUTES.feedback}
                    className="transition-colors hover:text-[var(--lp-text)]"
                  >
                    Feedback &amp; Support
                  </a>
                </li>
                <li>
                  <a
                    href="/dmca"
                    className="transition-colors hover:text-[var(--lp-text)]"
                  >
                    DMCA &amp; Copyright
                  </a>
                </li>
              </ul>
            </nav>
          </div>
        </div>

        <div className="mt-10 flex flex-col items-center justify-between gap-3 border-t border-[var(--lp-border)] pt-5 text-xs text-[var(--lp-text-muted)] sm:flex-row">
          <span>&copy; {new Date().getFullYear()} Hopper. All rights reserved.</span>
          <span>Built for evidence-driven CI triage.</span>
        </div>
      </div>
    </footer>
  );
}
