'use client';


import { useState, useRef } from 'react';

// Synthetic log lines (zero real keys — whitelisted in security guards)
import { SAMPLE_LOG_LINES } from './landing-presets';

export function HeroSection() {
  const [activeTab, setActiveTab] = useState<'ts' | 'vitest' | 'docker'>('ts');
  const [copied, setCopied] = useState<'none' | 'copied'>('none');
  const copyRegionRef = useRef<HTMLDivElement>(null);

  // Copy text to clipboard with accessible live region announcement
  const handleCopy = async (text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopied('copied');
      // Announce via aria-live (non-null assertion - ref is set after render)
      copyRegionRef.current!.textContent = 'Copied';
      setTimeout(() => {
        copyRegionRef.current!.textContent = '';
        setCopied('none');
      }, 2500);
    } catch {
      // Fallback: try textarea selection
      setCopied('none');
      setTimeout(() => setCopied('none'), 2500);
    }
  };

  // Window tab click handler (updates active tab + log lines)
  const handleTabClick = (tab: 'ts' | 'vitest' | 'docker') => {
    setActiveTab(tab);
  };

  // Accessible copy fix prompt with live region announcement

  return (
    <section
      id="top"
      className="relative overflow-hidden pt-28 pb-16 sm:pt-32 lg:pt-36"
    >
      <div aria-hidden="true" className="lh-grid pointer-events-none absolute inset-0" />

      <div className="relative mx-auto w-full max-w-6xl px-4 sm:px-6">
        <div className="grid items-center gap-10 lg:grid-cols-12 lg:gap-10">
          <div className="lg:col-span-7">
            <h1
              className="text-[2.25rem] sm:text-5xl lg:text-[3.5rem] font-semibold tracking-[-0.035em] leading-[1.06] text-[var(--lp-text)]"
            >
              Stop reading logs.<span className="lh-highlight">Read the diagnosis.</span>
            </h1>
            <p
              className="mt-5 text-base sm:text-lg leading-[1.6] text-[var(--lp-text-secondary)] max-w-2xl mx-auto"
            >
              Every failed run: a root cause, the evidence, and a fix.
            </p>
            <div className="mt-8 flex flex-col sm:flex-row gap-3">
              <a
                href="/login"
                className="h-11 px-6 rounded-xl bg-[var(--lp-accent)] text-[var(--lp-accent-fg)] hover:bg-[var(--lp-accent-hover)] font-semibold text-sm inline-flex items-center gap-2"
              >
                <span className="sr-only">Connect GitHub</span>
                Connect GitHub
              </a>
              <a
                href="#inspector-preview"
                className="h-11 px-6 rounded-xl border border-[var(--lp-border)] bg-[var(--lp-surface)] hover:border-[var(--lp-border-strong)] font-medium text-sm"
              >
                Try Live Preview
              </a>
            </div>

            <p
              className="mt-6 text-sm text-[var(--lp-text-muted)]"
            >
              Free tier. No credit card. Nothing to install into your CI.
            </p>
          </div>

          {/* Subtle radial-dot background mask — NO gradient blobs */}
          <div
            aria-hidden="true"
            className="absolute top-0 right-0 inset-0 opacity-[0.06] dark:opacity-[0.08] pointer-events-none blur-[800px] rounded-full transform -translate-x-1/2 -translate-y-1/2"
          />

          {/* Centerpiece: framed SaaS application window */}
          <div
            className="mt-14 sm:mt-16 rounded-2xl border border-[var(--lp-border)] bg-[var(--lp-surface)] overflow-hidden shadow-[0_24px_80px_-24px_rgba(0,0,0,0.45)] dark:shadow-[0_20px_60px_-24px_rgba(9,9,11,0.12]]"
          >
            {/* Window top bar */}
            <div
              className="flex flex-wrap items-center justify-between gap-3 px-4 py-3 border-b border-[var(--lp-border)] bg-[var(--lp-elevated)]/60"
            >
              <div className="flex items-center gap-2">
                <svg
                  aria-hidden="true"
                  className="h-4 w-4"
                  viewBox="0 0 12 12"
                  fill="currentColor"
                >
                  <path d="M6 1l4 4 -4 4H2V2h4V1z" />
                </svg>
                <span className="text-xs font-mono text-[var(--lp-text-muted)]">hopper / split-inspector</span>
              </div>
              <div
                role="tablist"
                aria-label="Inspector preset tabs"
                className="flex gap-2"
                aria-orientation="horizontal"
              >
                <button
                  role="tab"
                  aria-selected={activeTab === 'ts'}
                  onClick={() => handleTabClick('ts')}
                  className="rounded-md border border-[var(--lp-border)] bg-[var(--lp-elevated)] text-[var(--lp-text-secondary)] px-3 py-1.5 text-sm font-medium transition-colors duration-200"
                >
                  TypeScript Build
                </button>
                <button
                  role="tab"
                  aria-selected={activeTab === 'vitest'}
                  onClick={() => handleTabClick('vitest')}
                  className="rounded-md border border-[var(--lp-border)] bg-[var(--lp-elevated)] text-[var(--lp-text-secondary)] px-3 py-1.5 text-sm font-medium transition-colors duration-200"
                >
                  Vitest Flaky
                </button>
                <button
                  role="tab"
                  aria-selected={activeTab === 'docker'}
                  onClick={() => handleTabClick('docker')}
                  className="rounded-md border border-[var(--lp-border)] bg-[var(--lp-elevated)] text-[var(--lp-text-secondary)] px-3 py-1.5 text-sm font-medium transition-colors duration-200"
                >
                  Docker Exit 1
                </button>
              </div>
            </div>

            {/* Split body: Log pane (left) + Diagnosis pane (right) */}
            <div className="grid grid-cols-1 lg:grid-cols-12">
              {/* Left: Log Pane */}
              <div
                lg:col-span-6
                className="bg-[var(--lp-terminal)] text-[var(--lp-text-muted)] p-5 sm:p-6 border-b lg:border-b-0 lg:border-r border-[var(--lp-border)] overflow-x-auto"
              >
                <p className="text-[11px] font-mono text-[var(--lp-text-muted)] uppercase tracking-[0.1em] mb-3">Log excerpt</p>
                <pre
                  className="font-mono text-xs leading-relaxed overflow-auto max-h-[400px]"
                >
                  {SAMPLE_LOG_LINES.map((line, i) => (
                    <div key={i} className="mb-2">
                      {line}
                    </div>
                  ))}
                </pre>
                {/* Redacted tokens emerald chips */}
                <div className="mt-3">
                  <span className="inline-block rounded-md bg-[var(--lp-accent-soft)] px-2 py-1 text-[var(--lp-accent-text)] text-xs mr-1">
                    [REDACTED_GITHUB_TOKEN]
                  </span>
                  <span className="inline-block rounded-md bg-[var(--lp-accent-soft)] px-2 py-1 text-[var(--lp-accent-text)] text-xs mr-1">
                    [REDACTED_DATABASE_URI]
                  </span>
                </div>
              </div>

              {/* Right: Diagnosis Pane */}
              <div lg:col-span-6 className="p-5 sm:p-6 flex flex-col justify-between gap-5">
                {/* Root Cause */}
                <div>
                  <p className="text-[11px] font-mono uppercase tracking-[0.1em] text-[var(--lp-text-muted)] mb-2">Root Cause</p>
                  <p className="text-[var(--lp-text)] leading-relaxed">
                    In strict mode before HMAC verification, rawBody became Buffer | undefined. This
                    caused a type error when the parser attempted to pass it to
                    crypto.createHmac().
                  </p>
                </div>

                {/* Cited Evidence */}
                <div>
                  <p className="text-[11px] font-mono uppercase tracking-[0.1em] text-[var(--lp-text-muted)] mb-2">Cited Evidence</p>
                  <p className="font-mono text-xs leading-relaxed text-[var(--lp-text-secondary)]">
                    L143 src/routes/webhooks.ts(84,12): error TS2345: Argument of type 'Buffer | undefined' is not
                    assignable to parameter of type 'string'.
                  </p>
                </div>

                {/* Suggested Fix */}
                <div>
                  <p className="text-[11px] font-mono uppercase tracking-[0.1em] text-[var(--lp-text-muted)] mb-2">Suggested Fix</p>
                  <p className="text-[var(--lp-text-secondary)]">
                    Narrow rawBody with an early 400 guard before calling
                    crypto.createHmac(). Add a unit test for the empty-body case.
                  </p>
                </div>

                {/* Copy Fix Prompt area */}
                <div className="mt-4 flex gap-3">
                  {/* Copy prompt button */}
                  <button
                    onClick={() => handleCopy('Fix CI failure in src/routes/webhooks.ts:84\n\nRoot cause: rawBody may be undefined before HMAC\n\nEvidence: L143 error TS2345 Buffer | undefined is not assignable to parameter of type \'string\'\n\nTask: Add Buffer guard + unit test for empty body')}
                    className="rounded-lg bg-[var(--lp-accent-soft)] text-[var(--lp-accent-text)] px-4 py-2 text-sm font-medium transition-colors duration-200 hover:bg-[var(--lp-accent)] focus-visible:outline focus-visible:outline-2 focus-visible:outline-[var(--lp-accent)] focus-visible:outline-offset-2"
                    aria-label="Copy fix prompt to clipboard"
                  >
                    Copy Fix Prompt
                  </button>

                  {/* Live region for copy status */}
                  <div
                    ref={copyRegionRef}
                    aria-live="polite"
                    aria-atomic="true"
                    className="hidden text-sm [var(--lp-accent-text)]"
                  >
                    {copied === 'copied' && 'Copied'}
                  </div>
                </div>
              </div>
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}