'use client';


import { SectionTitle } from './SectionTitle';

const STEPS = [
  {
    title: 'Connect GitHub or paste a log',
    body:
      'Install the GitHub App on chosen repos in one click, or test immediately with any raw .log/.txt file in the Investigate sandbox.',
  },
  {
    title: 'Scrub, slice & fingerprint',
    body:
      'Hopper keeps its 300 KB tail, loses ANSI codes, and passes a secret scrubber before storage. Volatile tokens become SHA-256 signatures so recurrences collapse into one record.',
  },
  {
    title: 'Triage in Split Inspector or PR',
    body:
      'Inspect cited log lines side-by-side with root cause, flakiness history, an idempotent PR comment, and a copy-ready fix prompt.',
  },
];

/* Zero-hustle onboarding rail right after the Bento Grid.
   Centered header + 3-step grid with mono badges.
*/
export function HowItWorksSection() {
  return (
    <section
      id="how-it-works"
      className="border-t border-[var(--lp-border)] py-20 sm:py-28 lg:py-32"
    >
      <div className="mx-auto max-w-6xl px-4 sm:px-6">
        <SectionTitle
          eyebrow="ZERO-HUSTLE SETUP"
          headline="From red build to root cause in under 60 seconds"
          subtitle="No YAML rewrites, no custom CI runners, and no mandatory onboarding walls."
        />

        <div className="mt-12 grid grid-cols-1 md:grid-cols-3 gap-6">
          {STEPS.map((item, i) => (
            <div
              key={i}
              className="rounded-2xl border border-[var(--lp-border)] bg-[var(--lp-surface)] p-6 sm:p-7"
            >
              <div className="flex items-start gap-3">
                <span
                  className="mt-1 flex h-7 w-7 items-center justify-center rounded-2xl border border-[var(--lp-border)] bg-[var(--lp-elevated)] font-mono text-[11px] font-medium"
                >
                  {i + 1}
                </span>
                <div className="flex-1">
                  <h3
                    className="text-[17px] font-semibold tracking-[-0.015em] text-[var(--lp-text)]"
                  >
                    {item.title}
                  </h3>
                  <p
                    className="mt-1.5 text-sm leading-relaxed text-[var(--lp-text-secondary)]"
                  >
                    {item.body}
                  </p>
                </div>
              </div>
            </div>
          ))}
        </div>
      </div>
    </section>
  );
}