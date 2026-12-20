'use client';

import { SectionTitle } from './SectionTitle';

const STEPS = [
  {
    number: '01',
    title: 'Connect GitHub or paste a log',
    body: 'Install the GitHub App on chosen repos in one click, or test immediately with any raw .log/.txt file in the Investigate sandbox.',
  },
  {
    number: '02',
    title: 'Scrub, slice & fingerprint',
    body: 'Hopper strips ANSI escape codes, redacts secrets locally, fingerprints the failure signature, and isolates only the error lines.',
  },
  {
    number: '03',
    title: 'Triage in Split Inspector or PR',
    body: 'Inspect cited log lines side-by-side with root cause, flakiness history, an idempotent PR comment, and a copy-ready fix prompt.',
  },
] as const;

export function HowItWorksSection() {
  return (
    <section
      id="how-it-works"
      className="lp-section-anchor border-t border-[var(--lp-border)] py-20 sm:py-28 lg:py-32"
    >
      <div className="mx-auto w-full max-w-[1160px] px-5 sm:px-8">
        <SectionTitle
          align="center"
          eyebrow="ZERO-HUSTLE SETUP"
          headline="From red build to root cause in under 60 seconds"
          subtitle="No YAML rewrites, no custom CI runners, and no mandatory onboarding walls."
        />

        <ol className="mt-12 grid grid-cols-1 md:grid-cols-3 gap-6">
          {STEPS.map((step) => (
            <li
              key={step.number}
              className="rounded-2xl border border-[var(--lp-border)] bg-[var(--lp-surface)] p-6 sm:p-7 shadow-[inset_0_1px_0_0_var(--lp-sheen)]"
            >
              <span className="inline-flex h-8 min-w-[2rem] items-center justify-center rounded-lg border border-[var(--lp-accent-border)] bg-[var(--lp-accent-soft)] px-2 font-mono text-xs font-medium text-[var(--lp-accent-text)]">
                {step.number}
              </span>
              <h3 className="mt-4 text-[17px] font-semibold tracking-[-0.015em] text-[var(--lp-text)]">
                {step.title}
              </h3>
              <p className="mt-1.5 text-sm leading-[1.55] text-[var(--lp-text-secondary)]">
                {step.body}
              </p>
            </li>
          ))}
        </ol>
      </div>
    </section>
  );
}
