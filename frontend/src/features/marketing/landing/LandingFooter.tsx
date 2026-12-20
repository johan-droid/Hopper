'use client';


import { HopperBadge } from '@/features/marketing/brand';
/* LandingFooter — minimal developer footer. No crowded link lists. Every
   external link carries rel="noopener noreferrer". */

export function LandingFooter() {
  return (
    <section
      className="border-t border-[var(--lp-border)] py-12 sm:py-16"
    >
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-8">
        {/* Col 1: Logo + tagline */}
        <div className="col-span-2 sm:col-span-1">
          <HopperBadge className="h-10 w-10 mb-4" />
          <p>
            CI/CD failure diagnosis and flakiness intelligence for engineering
            teams.
          </p>
        </div>

        {/* Col 2: Product */}
        <div>
          <p
            className="font-semibold text-[var(--lp-text)] mb-3"
          >
            Product
          </p>
          <nav>
            <ul className="space-y-2 text-xs text-[var(--lp-text-muted)]">
              <li>
                <a
                  href="#bento-features"
                  className="hover:text-[var(--lp-text)] transition-colors"
                >
                  Features
                </a>
              </li>
              <li>
                <a
                  href="#inspector-preview"
                  className="hover:text-[var(--lp-text)] transition-colors"
                >
                  Live Inspector
                </a>
              </li>
              <li>
                <a
                  href="#how-it-works"
                  className="hover:text-[var(--lp-text)] transition-colors"
                >
                  How it works
                </a>
              </li>
              <li>
                <a
                  href="/login"
                  className="hover:text-[var(--lp-text)] transition-colors"
                >
                  Sign in
                </a>
              </li>
            </ul>
          </nav>
        </div>

        {/* Col 3: Platform */}
        <div>
          <p
            className="font-semibold text-[var(--lp-text)] mb-3"
          >
            Platform
          </p>
          <nav>
            <ul className="space-y-2 text-xs text-[var(--lp-text-muted)]">
              <li>
                <a
                  className="hover:text-[var(--lp-text)] transition-colors"
                >
                  Split Inspector
                </a>
              </li>
              <li>
                <a
                  className="hover:text-[var(--lp-text)] transition-colors"
                >
                  Flakiness Tracking
                </a>
              </li>
              <li>
                <a
                  className="hover:text-[var(--lp-text)] transition-colors"
                >
                  Log Sandbox
                </a>
              </li>
              <li>
                <a
                  className="hover:text-[var(--lp-text)] transition-colors"
                >
                  PR Bot
                </a>
              </li>
            </ul>
          </nav>
        </div>

        {/* Col 4: Trust & Support */}
        <div>
          <p
            className="font-semibold text-[var(--lp-text)] mb-3"
          >
            Trust & Support
          </p>
          <nav>
            <ul className="space-y-2 text-xs text-[var(--lp-text-muted)]">
              <li>
                <a
                  href="#security-architecture"
                  className="hover:text-[var(--lp-text)] transition-colors"
                >
                  Security Architecture
                </a>
              </li>
            </ul>
          </nav>
        </div>
      </div>

      {/* Bottom bar */}
      <div
        className="mt-12 pt-6 border-t border-[var(--lp-border)] flex flex-col sm:flex-row items-center justify-between gap-4 text-xs text-[var(--lp-text-muted)]"
      >
        <span>&copy; 2026 Hopper. Built for fast CI triage.</span>
        <div></div>
      </div>
    </section>
  );
}