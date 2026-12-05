'use client';

import { useInViewOnce } from '../../../components/ui/motion';
import { Reveal } from './reveal';

const STEPS = [
  {
    title: 'Verified webhook ingest',
    body: 'Signed GitHub webhooks persist to a durable Postgres outbox with at-least-once delivery and replay deduplication, under 50 ms.',
  },
  {
    title: 'Slice, strip, scrub',
    body: 'Logs stream, slice to the actionable tail 300 KB, lose their ANSI codes, and pass a secret scrubber before anything leaves your tenant.',
  },
  {
    title: 'Fingerprint the failure',
    body: 'UUIDs, memory addresses, timestamps and line numbers normalize into canonical SHA-256 signatures so recurring failures collapse into one record.',
  },
  {
    title: 'Diagnose with a bounded agent',
    body: 'A 6-stage orchestrator runs read-only tools and multi-provider AI with line-grounded validation, or a deterministic local fallback.',
  },
  {
    title: 'Comment on the PR',
    body: 'A single sticky comment posts the root cause, evidence and suggested fix, and updates in place on every retry.',
  },
];

export function HowItWorksSection() {
  const { ref, inView } = useInViewOnce<HTMLOListElement>({ threshold: 0.15 });
  const active = () =>
    `transition-colors duration-panel ease-standard ${
      inView ? 'text-accent' : 'text-ink-muted'
    }`;

  return (
    <section id="how-it-works" className="border-t border-hairline py-28">
      <div className="mx-auto max-w-6xl px-4 sm:px-6">
        <Reveal className="max-w-2xl">
          <h2 className="text-4xl font-semibold leading-tight tracking-tight sm:text-5xl">
            From red X to root cause.
          </h2>
          <p className="mt-6 max-w-md text-lg leading-relaxed text-ink-secondary">
            One automated pipeline. No dashboard required to get value on day one.
          </p>
        </Reveal>

        <ol ref={ref} data-progress={inView} className="mt-16 border-t border-hairline">
          {STEPS.map((item, i) => (
            <Reveal key={item.title} delay={i * 60} as="li">
              <div className="group grid grid-cols-[3rem_1fr] items-baseline gap-4 border-b border-hairline py-7 transition-colors duration-fast hover:bg-raised/20 sm:grid-cols-[4rem_16rem_1fr] sm:gap-6">
                <span
                  className={`font-mono text-sm ${active()}`}
                  style={{ transitionDelay: `${i * 90}ms` }}
                >
                  {String(i + 1).padStart(2, '0')}
                </span>
                <h3 className="text-base font-medium leading-snug transition-colors duration-fast group-hover:text-ink">
                  {item.title}
                </h3>
                <p className="col-start-2 max-w-xl text-sm leading-relaxed text-ink-secondary sm:col-start-3">
                  {item.body}
                </p>
              </div>
            </Reveal>
          ))}
        </ol>

        <Reveal delay={120}>
          <p className="mt-10 max-w-xl text-sm leading-relaxed text-ink-muted">
            Every log is scrubbed of AWS keys, GitHub tokens and database URIs before it
            reaches any AI provider.
          </p>
        </Reveal>
      </div>
    </section>
  );
}
