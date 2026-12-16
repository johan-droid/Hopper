import type { CSSProperties } from 'react';
import { DiagnosisDemo } from './diagnosis-demo';
import { HopperMark } from '../brand';

const FACTS = [
  { value: '300 KB', label: 'Log tail kept, ANSI stripped, secrets scrubbed.' },
  { value: '< 50 ms', label: 'Signed webhook to durable Postgres outbox.' },
  { value: 'SHA-256', label: 'Fingerprint that collapses repeat failures.' },
  { value: '6', label: 'Bounded diagnosis stages, read-only tools.' },
];

const index = (value: number) => ({ '--seq-index': value }) as CSSProperties;

/**
 * The hero opens on the promise, then shows the product: a specimen plate
 * carries the brand, and the diagnosis window below carries the proof.
 */
export function LandingHero() {
  return (
    <section id="top" className="relative overflow-hidden pt-28 pb-16 sm:pt-32 lg:pt-36">
      <div aria-hidden="true" className="lh-grid pointer-events-none absolute inset-0" />

      <div className="relative mx-auto w-full max-w-6xl px-4 sm:px-6">
        <div className="grid items-center gap-10 lg:grid-cols-12 lg:gap-10">
          <div className="lg:col-span-7">
            <h1
              className="seq-enter max-w-[15ch] text-[clamp(2.5rem,6.4vw,4.15rem)] leading-[0.98] font-semibold tracking-[-0.04em] text-balance break-words text-lh-ink"
              style={index(0)}
            >
              Stop reading logs. <span className="lh-highlight">Read the diagnosis.</span>
            </h1>
            <p
              className="seq-enter mt-7 max-w-[46ch] text-lg leading-relaxed text-lh-ink-2"
              style={index(1)}
            >
              Every failed run: a root cause, the evidence, and a fix.
            </p>
            <div className="seq-enter mt-9 flex flex-col gap-3 sm:flex-row" style={index(2)}>
              <a href="/signup" className="lh-btn lh-btn-primary w-full sm:w-auto">
                Start free with GitHub
              </a>
              <a href="#how-it-works" className="lh-btn lh-btn-ghost w-full sm:w-auto">
                See how it works
              </a>
            </div>
            <p className="seq-enter mt-6 text-sm text-lh-ink-3" style={index(3)}>
              Free tier. No credit card. Nothing to install into your CI.
            </p>
          </div>

          {/* Specimen plate: the brand at full size, on its own dark ground. */}
          <figure className="seq-enter lg:col-span-5" style={index(1)}>
            <div className="lh-card-dark relative overflow-hidden px-6 pt-7 pb-6 sm:px-8 sm:pt-9">
              <div aria-hidden="true" className="lh-grid-dark pointer-events-none absolute inset-0" />
              <p className="lh-meta-dark relative">fig. 01</p>
              <HopperMark
                variant="dark"
                className="pixelated relative mx-auto mt-4 h-auto w-full max-w-[19rem]"
              />
              <figcaption className="lh-hairline-dark relative mt-6 border-t pt-4 text-sm leading-relaxed text-lh-on-panel-2">
                Named for Grace Hopper, who taped the first literal computer bug into her
                logbook in 1947.
              </figcaption>
            </div>
          </figure>
        </div>

        {/* The product, at width, with the pipeline's own numbers beside it. */}
        <div className="mt-12 grid gap-8 lg:mt-16 lg:grid-cols-12 lg:gap-10">
          <figure className="seq-enter lg:col-span-8" style={index(3)}>
            <DiagnosisDemo />
          </figure>

          <div className="seq-enter lg:col-span-4" style={index(4)}>
            <p className="lh-meta border-b border-lh-ink/15 pb-3">What the pipeline produces</p>
            <dl className="mt-5 grid grid-cols-2 gap-x-6 gap-y-6 lg:grid-cols-1 lg:gap-y-5">
              {FACTS.map((fact) => (
                <div key={fact.value} className="grid">
                  <dt className="text-sm leading-snug text-lh-ink-2">{fact.label}</dt>
                  <dd className="order-first mb-1 font-mono text-xl tracking-[-0.02em] text-lh-ink tabular-nums">
                    {fact.value}
                  </dd>
                </div>
              ))}
            </dl>
            <p className="mt-6 border-t border-lh-ink/15 pt-4 text-sm leading-relaxed text-lh-ink-2">
              Hopper reads the log for you. It never needs an agent in your runner.
            </p>
          </div>
        </div>
      </div>
    </section>
  );
}
