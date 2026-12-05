import type { CSSProperties } from 'react';
import { ArrowRight } from 'lucide-react';
import { DiagnosisDemo } from './diagnosis-demo';

const STATS = [
  { value: '50 MB to 300 KB', label: 'log extraction, tail-capped' },
  { value: '< 50 ms', label: 'verified webhook ingress' },
  { value: 'SHA-256', label: 'failure fingerprints, deduped' },
  { value: '6-stage', label: 'bounded AI diagnosis' },
];

const index = (value: number) => ({ '--seq-index': value }) as CSSProperties;

export function LandingHero() {
  return (
    <section id="top" className="relative overflow-hidden pt-40 pb-24 sm:pt-48">
      {/* Ambient accent glow: accent core bleeding into danger at the edges */}
      <div
        aria-hidden="true"
        className="seq-enter pointer-events-none absolute inset-x-0 -top-48 mx-auto h-[520px] max-w-3xl rounded-full bg-accent/15 blur-[130px]"
        style={index(0)}
      />
      <div
        aria-hidden="true"
        className="seq-enter pointer-events-none absolute right-[8%] top-24 h-64 w-64 rounded-full bg-signal/10 blur-[110px]"
        style={index(1)}
      />
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-x-0 top-0 h-px edge-highlight"
      />
      {/* Technical grid fades out before it reaches the copy. */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-x-0 top-0 h-[38rem] ambient-grid opacity-70"
      />

      <div className="relative mx-auto max-w-6xl px-4 sm:px-6">
        <div className="mx-auto max-w-3xl text-center">
          <p
            className="seq-enter mb-6 inline-flex items-center rounded-full border border-hairline bg-raised/70 px-3.5 py-1.5 text-xs text-ink-secondary"
            style={index(1)}
          >
            Now diagnosing GitHub Actions failures end to end
          </p>
          <h1
            className="seq-enter text-[2.75rem] font-semibold leading-[1.03] tracking-display sm:text-7xl"
            style={index(2)}
          >
            Stop debugging CI.
            <br />
            <span className="brand-text">Read the diagnosis.</span>
          </h1>
          <p
            className="seq-enter mx-auto mt-7 max-w-xl text-lg leading-relaxed text-ink-secondary"
            style={index(3)}
          >
            Hopper turns failed GitHub Actions runs into a grounded fix, posted directly on the
            pull request.
          </p>
          <div
            className="seq-enter mt-10 flex flex-col items-center justify-center gap-3 sm:flex-row"
            style={index(3)}
          >
            <a
              href="/signup"
              className="inline-flex w-full items-center justify-center gap-2 rounded-md bg-accent px-7 py-3.5 text-sm font-medium text-accent-contrast transition-[opacity,transform] duration-fast ease-standard hover:opacity-90 motion-safe:active:scale-[0.99] sm:w-auto"
            >
              Start free with GitHub
              <ArrowRight className="h-4 w-4" />
            </a>
            <a
              href="#how-it-works"
              className="inline-flex w-full items-center justify-center gap-2 rounded-md border border-hairline px-7 py-3.5 text-sm font-medium text-ink transition-[background-color,border-color] duration-fast ease-standard hover:bg-raised sm:w-auto"
            >
              See how it works
            </a>
          </div>
          <p className="seq-enter mt-5 text-xs text-ink-muted" style={index(4)}>
            Free tier, no credit card, two-minute install.
          </p>
        </div>

        {/*
         * Product visual: failed run in, PR diagnosis out. The glow sits
         * behind the frame so the demo reads as lifted off the page.
         */}
        <div className="seq-enter relative mx-auto mt-20 max-w-4xl" style={index(5)}>
          <div
            aria-hidden="true"
            className="pointer-events-none absolute inset-x-8 -top-6 bottom-6 rounded-[2rem] bg-accent/10 blur-2xl"
          />
          <div className="relative">
            <DiagnosisDemo />
          </div>
        </div>

        {/* Stats strip */}
        <div className="seq-enter" style={index(6)}>
          <dl className="mx-auto mt-20 grid max-w-5xl grid-cols-2 gap-y-10 border-y border-hairline py-10 md:grid-cols-4 md:divide-x md:divide-hairline">
            {STATS.map((stat) => (
              <div key={stat.label} className="px-4 text-center">
                <dt className="text-[11px] uppercase tracking-eyebrow text-ink-faint">{stat.label}</dt>
                <dd className="mt-2 font-mono text-lg tracking-display text-ink">{stat.value}</dd>
              </div>
            ))}
          </dl>
        </div>
      </div>
    </section>
  );
}
