'use client';

import { ArrowRight, GitBranch, Hash, History } from 'lucide-react';
import { ROUTES } from '../../../lib/routes';
import { useAuthModalStore } from '../../auth/hooks/useAuthModal';
import { useSession } from '../../auth/useSession';
import { InteractiveInspectorPreview } from './InteractiveInspectorPreview';

function HeroIncidentCard() {
  return (
    <div
      aria-label="Illustrative CI incident preview"
      className="lp-window-shadow overflow-hidden rounded-xl border border-[var(--lp-border)] bg-[var(--lp-surface)] shadow-[inset_0_1px_0_0_var(--lp-sheen)]"
    >
      {/* Top chrome */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--lp-border)] bg-[var(--lp-elevated)]/50 px-4 py-2.5">
        <div className="flex min-w-0 items-center gap-2 font-mono text-[11px] text-[var(--lp-text-secondary)]">
          <GitBranch className="h-3.5 w-3.5 shrink-0 text-[var(--lp-text-muted)]" aria-hidden="true" />
          <span className="truncate">acme/api-core · ci / test-backend</span>
        </div>
        <span className="shrink-0 font-mono text-[11px] text-[var(--lp-text-muted)]">
          Illustrative sample
        </span>
      </div>

      {/* Incident summary */}
      <div className="divide-y divide-[var(--lp-border)]">
        <div className="px-4 py-3.5 space-y-2.5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="inline-flex items-center gap-1.5 font-mono text-[11px] font-medium text-[var(--lp-danger-text)]">
              <span aria-hidden="true" className="h-1.5 w-1.5 rounded-full bg-[#F43F5E]" />
              Failed · exit code 1
            </span>
            <span className="font-mono text-[11px] text-[var(--lp-text-muted)]">
              PR #418 · commit 9c2e41f
            </span>
          </div>

          <p className="text-[13.5px] font-medium leading-[1.45] text-[var(--lp-text)]">
            HMAC verification crashes when <code className="rounded bg-[var(--lp-elevated)] px-1 py-0.5 font-mono text-[12px]">req.rawBody</code> is undefined
          </p>

          <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5 font-mono text-[11px] text-[var(--lp-text-muted)]">
            <span className="inline-flex items-center gap-1">
              <Hash className="h-3 w-3 shrink-0" aria-hidden="true" />
              sha256:a8f3c2…91d4
            </span>
            <span className="inline-flex items-center gap-1">
              <History className="h-3 w-3 shrink-0" aria-hidden="true" />
              Seen 4× in 7d · main
            </span>
          </div>
        </div>

        {/* Mini scrubbed log evidence */}
        <div className="lp-terminal-surface overflow-x-auto px-4 py-3 font-mono text-[11.5px] leading-[1.65]">
          <div className="flex gap-2.5 whitespace-pre text-[#A1A1AA]">
            <span aria-hidden="true" className="w-6 shrink-0 select-none text-right text-[#8B8B99]">142</span>
            <span>
              TOKEN=<span className="text-[#6EE7B7]">[REDACTED_GITHUB_TOKEN]</span>
            </span>
          </div>
          <div className="flex gap-2.5 whitespace-pre border-l-2 border-[#FB7185] bg-[#F43F5E]/10 pl-1.5 text-[#FECDD3]">
            <span aria-hidden="true" className="w-5 shrink-0 select-none text-right text-[#A1A1AA]">143</span>
            <span>src/routes/webhooks.ts(84,12): TS2345</span>
          </div>
          <div className="flex gap-2.5 whitespace-pre border-l-2 border-[#FB7185] bg-[#F43F5E]/10 pl-1.5 text-[#FECDD3]">
            <span aria-hidden="true" className="w-5 shrink-0 select-none text-right text-[#A1A1AA]">144</span>
            <span>&apos;Buffer | undefined&apos; not assignable</span>
          </div>
        </div>

        {/* Diagnosis & provenance */}
        <div className="px-4 py-3.5 space-y-2.5">
          <div className="flex flex-wrap items-center justify-between gap-2 font-mono text-[11px]">
            <span className="uppercase tracking-[0.12em] text-[var(--lp-text-muted)]">
              Diagnosis
            </span>
            <span className="text-[var(--lp-text-secondary)]">
              AI hypothesis · cited L143–L144
            </span>
          </div>
          <p className="text-[12.5px] leading-[1.55] text-[var(--lp-text-secondary)]">
            Narrow <code className="rounded bg-[var(--lp-elevated)] px-1 py-0.5 font-mono text-[11.5px] text-[var(--lp-text)]">rawBody</code> with an early 400 guard before calling <code className="rounded bg-[var(--lp-elevated)] px-1 py-0.5 font-mono text-[11.5px] text-[var(--lp-text)]">crypto.createHmac()</code>.
          </p>

          {/* Reliability / flakiness bar */}
          <div className="pt-1">
            <div className="flex items-center justify-between gap-2 font-mono text-[11px] text-[var(--lp-text-muted)]">
              <span>Flakiness score (heuristic)</span>
              <span className="tabular-nums text-[var(--lp-warn-text)]">68 / 100</span>
            </div>
            <div
              aria-hidden="true"
              className="mt-1.5 h-1.5 w-full overflow-hidden rounded-full bg-[var(--lp-elevated)]"
            >
              <div className="h-full w-[68%] rounded-full bg-[#F59E0B]/80" />
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}

export function HeroSection() {
  const { isAuthenticated } = useSession();
  const openAuthModal = useAuthModalStore((state) => state.openModal);

  return (
    <section
      id="top"
      className="relative overflow-x-clip pt-12 pb-16 sm:pt-20 sm:pb-24 lg:pt-24 lg:pb-28"
    >
      {/* Ultra-faint architectural grid masked toward edges — zero glowing orbs */}
      <div aria-hidden="true" className="lp-hero-dots pointer-events-none absolute inset-0" />

      <div className="relative mx-auto w-full max-w-[1160px] px-5 sm:px-8">
        <div className="grid grid-cols-1 items-center gap-10 lg:grid-cols-12 lg:gap-12">
          {/* Left: headline, description, actions */}
          <div className="lp-fade-in lg:col-span-6">
            <p className="inline-flex items-center gap-2 font-mono text-[11px] font-medium uppercase tracking-[0.14em] text-[var(--lp-text-muted)]">
              <span
                aria-hidden="true"
                className="h-1.5 w-1.5 rounded-full bg-[var(--lp-accent)]"
              />
              <span>CI/CD failure intelligence</span>
            </p>

            <h1 className="mt-5 text-balance text-[clamp(2.2rem,1.45rem+2.4vw,3.5rem)] font-semibold tracking-[-0.036em] leading-[1.06] text-[var(--lp-text)]">
              Know why your CI fails. Fix what actually matters.
            </h1>

            <p className="mt-5 max-w-[52ch] text-[15.5px] sm:text-[16.5px] leading-[1.6] text-[var(--lp-text-secondary)]">
              Hopper turns noisy CI/CD failures into traceable incidents,
              evidence-backed diagnoses and actionable engineering intelligence.
            </p>

            <div className="mt-8 flex flex-wrap items-center gap-3">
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
                href="#how-it-works"
                className="hp-press inline-flex h-10 items-center rounded-lg border border-[var(--lp-border)] bg-[var(--lp-surface)] px-5 text-sm font-medium text-[var(--lp-text)] hover:border-[var(--lp-border-strong)]"
              >
                Explore how it works
              </a>
            </div>

            <ul className="mt-7 flex flex-col sm:flex-row sm:flex-wrap sm:items-center gap-x-3 gap-y-1 font-mono text-[11.5px] text-[var(--lp-text-muted)]">
              <li>Signed webhooks</li>
              <li aria-hidden="true" className="hidden sm:inline">·</li>
              <li>Pre-LLM scrubbing</li>
              <li aria-hidden="true" className="hidden sm:inline">·</li>
              <li>Sticky PR comments</li>
            </ul>
          </div>

          {/* Right: credible product-interface snapshot */}
          <div className="lp-fade-in lg:col-span-6">
            <HeroIncidentCard />
          </div>
        </div>

        {/* Section C: Interactive Product Preview centerpiece */}
        <InteractiveInspectorPreview />
      </div>
    </section>
  );
}
