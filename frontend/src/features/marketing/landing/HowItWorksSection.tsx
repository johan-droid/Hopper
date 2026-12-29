'use client';

import { SectionTitle } from './SectionTitle';

const STEPS = [
  {
    number: '01',
    title: 'Connect your repository',
    body: 'Install the GitHub App on selected repositories, or paste a raw workflow log in the Investigations sandbox.',
  },
  {
    number: '02',
    title: 'Capture CI/CD failures',
    body: 'Failed workflow events arrive via HMAC-verified webhooks and are persisted to a durable PostgreSQL outbox.',
  },
  {
    number: '03',
    title: 'Group recurring failures',
    body: 'ANSI codes and secrets are scrubbed before volatile tokens are normalized into SHA-256 failure signatures.',
  },
  {
    number: '04',
    title: 'Analyze historical evidence',
    body: 'Hopper compares occurrences across commits, retries, and branches to score flakiness with a transparent heuristic.',
  },
  {
    number: '05',
    title: 'Generate a diagnosis',
    body: 'Multi-provider AI reasoning produces line-cited root-cause clues, falling back to deterministic rules when unavailable.',
  },
  {
    number: '06',
    title: 'Surface actionable results',
    body: 'Review evidence side by side in the Split Inspector, update one sticky PR comment, or copy a structured fix prompt.',
  },
] as const;

export function HowItWorksSection() {
  return (
    <section
      id="how-it-works"
      className="lp-section-anchor border-t border-[var(--lp-border)] py-20 sm:py-24 lg:py-28"
    >
      <div className="mx-auto w-full max-w-[1160px] px-5 sm:px-8">
        <SectionTitle
          align="left"
          eyebrow="Workflow"
          headline="How Hopper turns failed runs into signal"
          subtitle="A predictable six-stage pipeline with no custom CI runners and no hidden reasoning steps."
        />

        <ol className="mt-12 grid grid-cols-1 border-t border-[var(--lp-border)] sm:grid-cols-2 lg:grid-cols-3">
          {STEPS.map((step, index) => {
            const isLastColLg = (index + 1) % 3 === 0;
            const isLastColSm = (index + 1) % 2 === 0;
            return (
              <li
                key={step.number}
                className={[
                  'border-b border-[var(--lp-border)] py-7 pr-6',
                  index % 2 === 1 ? 'sm:pl-6' : '',
                  isLastColSm ? 'sm:border-r-0' : 'sm:border-r sm:border-[var(--lp-border)]',
                  index % 3 !== 0 ? 'lg:pl-6' : 'lg:pl-0',
                  isLastColLg
                    ? 'lg:border-r-0 lg:pr-0'
                    : 'lg:border-r lg:border-[var(--lp-border)] lg:pr-6',
                ]
                  .filter(Boolean)
                  .join(' ')}
              >
                <span className="font-mono text-[11px] font-medium tabular-nums text-[var(--lp-text-muted)]">
                  {step.number}
                </span>
                <h3 className="mt-3 text-[15.5px] font-semibold tracking-[-0.015em] text-[var(--lp-text)]">
                  {step.title}
                </h3>
                <p className="mt-1.5 max-w-[38ch] text-sm leading-[1.6] text-[var(--lp-text-secondary)]">
                  {step.body}
                </p>
              </li>
            );
          })}
        </ol>
      </div>
    </section>
  );
}
