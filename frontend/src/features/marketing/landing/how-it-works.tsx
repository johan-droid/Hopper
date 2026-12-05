import { Reveal } from './reveal';

const STEPS = [
  {
    title: 'Verified webhook ingest',
    body: 'Signed GitHub webhooks land in a durable Postgres outbox, under 50 ms.',
  },
  {
    title: 'Slice, strip, scrub',
    body: 'Logs keep the 300 KB tail, lose ANSI codes, and pass a secret scrubber.',
  },
  {
    title: 'Fingerprint the failure',
    body: 'Volatile tokens become SHA-256 signatures, so recurrences collapse into one record.',
  },
  {
    title: 'Diagnose with a bounded agent',
    body: 'A six-stage agent runs read-only tools with line-grounded validation.',
  },
  {
    title: 'Comment on the PR',
    body: 'One sticky comment carries the root cause, evidence and suggested fix.',
  },
];

/**
 * The pipeline read as a list, not a diagram: the numeral is the list's own
 * marker in a fixed column, so the five stages stay scannable at any width.
 */
export function HowItWorksSection() {
  return (
    <section id="how-it-works" className="border-t border-hairline py-32">
      <div className="mx-auto max-w-6xl px-4 sm:px-6">
        <div className="grid gap-10 lg:grid-cols-12">
          <div className="lg:col-span-4">
            <Reveal>
              <h2 className="max-w-[18ch] text-[2.5rem] leading-[1.06] font-semibold tracking-tight text-balance break-words sm:text-[3rem]">
                From red X to root cause.
              </h2>
            </Reveal>
            <Reveal delay={80}>
              <p className="mt-6 max-w-[32ch] text-lg leading-relaxed text-ink-secondary">
                One automated pipeline, no dashboard required.
              </p>
            </Reveal>
          </div>

          <ol className="lg:col-span-7 lg:col-start-6">
            {STEPS.map((item, i) => (
              <Reveal
                key={item.title}
                as="li"
                delay={i * 50}
                className="border-t border-hairline last:border-b"
              >
                <div className="grid grid-cols-[2.5rem_1fr] gap-x-4 gap-y-1 py-7 sm:grid-cols-[3.5rem_1fr] sm:gap-x-6">
                  <span
                    aria-hidden="true"
                    className="font-mono text-sm leading-7 text-ink-muted tabular-nums"
                  >
                    {String(i + 1).padStart(2, '0')}
                  </span>
                  <h3 className="text-[1rem] leading-snug font-medium">{item.title}</h3>
                  <p className="col-start-2 max-w-[52ch] text-sm leading-relaxed text-ink-secondary">
                    {item.body}
                  </p>
                </div>
              </Reveal>
            ))}
          </ol>
        </div>
      </div>
    </section>
  );
}
