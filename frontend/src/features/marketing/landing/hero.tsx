import type { CSSProperties } from 'react';
import { DiagnosisDemo } from './diagnosis-demo';

const FACTS = [
  { value: '300 KB', label: 'log tail' },
  { value: '< 50 ms', label: 'ingress' },
  { value: 'SHA-256', label: 'fingerprint' },
  { value: '6', label: 'stages' },
];

const index = (value: number) => ({ '--seq-index': value }) as CSSProperties;

/**
 * The hero is the page's signature: a bento whose wide tile carries the
 * headline, the one action and the pipeline's own numbers at its foot, and
 * whose narrow tile carries the product itself. Both tiles share a height,
 * so the window sits on the text's centre line.
 */
export function LandingHero() {
  return (
    <section
      id="top"
      className="relative flex flex-col pt-28 pb-24 lg:min-h-[calc(100dvh-6.5rem)] lg:pt-28 lg:pb-6"
    >
      <div aria-hidden="true" className="pointer-events-none absolute inset-x-0 top-0 h-px edge-highlight" />

      <div className="relative mx-auto flex w-full max-w-6xl flex-1 flex-col px-4 sm:px-6">
        <div className="grid gap-4 lg:flex-1 lg:grid-cols-12">
          {/* Lead tile: type and the pipeline's numbers, no picture. */}
          <div className="flex flex-col justify-between gap-10 rounded-xl border border-hairline px-6 py-10 lg:col-span-7 sm:px-10 sm:py-12">
            <div className="flex flex-1 flex-col justify-center">
              <h1
                className="seq-enter max-w-[16ch] text-[2.75rem] leading-[1.02] font-semibold tracking-display text-balance break-words sm:text-[3.5rem]"
                style={index(0)}
              >
                Stop debugging CI.
                <br />
                Read the diagnosis.
              </h1>
              <p
                className="seq-enter mt-7 max-w-[46ch] text-lg leading-relaxed text-ink-secondary"
                style={index(1)}
              >
                Every failed run becomes a fix on the pull request.
              </p>
              <div className="seq-enter mt-9 flex flex-col gap-3 sm:flex-row" style={index(2)}>
                <a
                  href="/signup"
                  className="inline-flex h-12 w-full items-center justify-center rounded-md bg-accent px-6 text-sm font-medium text-accent-contrast transition-[background-color,opacity] duration-fast ease-standard hover:bg-accent-bright active:bg-accent-deep focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent motion-safe:active:scale-[0.99] sm:w-auto"
                >
                  Start free with GitHub
                </a>
                <a
                  href="#how-it-works"
                  className="inline-flex h-12 w-full items-center justify-center rounded-md border border-hairline px-6 text-sm font-medium text-ink transition-colors duration-fast ease-standard hover:bg-raised focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent sm:w-auto"
                >
                  See how it works
                </a>
              </div>
              <p className="seq-enter mt-6 text-sm text-ink-muted" style={index(3)}>
                Free tier. No credit card.
              </p>
            </div>
          </div>

          {/* The product, live: a sample run whittled down to its diagnosis. */}
          <div className="seq-enter lg:col-span-5" style={index(2)}>
            <figure className="h-full">
              <DiagnosisDemo />
            </figure>
          </div>
        </div>

        {/* The numbers the pipeline actually produces, across the full width. */}
        <dl
          className="seq-enter mt-6 grid grid-cols-2 gap-x-8 gap-y-5 border-t border-hairline pt-6 sm:grid-cols-4"
          style={index(4)}
        >
          {FACTS.map((fact) => (
            <div key={fact.label} className="min-w-0">
              <dt className="text-xs leading-snug text-ink-secondary">{fact.label}</dt>
              <dd className="mt-1 font-mono text-lg tracking-display text-ink tabular-nums">
                {fact.value}
              </dd>
            </div>
          ))}
        </dl>
      </div>
    </section>
  );
}
