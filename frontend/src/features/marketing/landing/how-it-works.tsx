import { Reveal } from './reveal';

const STEPS = [
  {
    title: 'Verified webhook ingest',
    body: 'Signed GitHub webhooks land in a durable Postgres outbox, under 50 ms from delivery.',
  },
  {
    title: 'Slice, strip, scrub',
    body: 'The log keeps its 300 KB tail, loses ANSI codes, and passes a secret scrubber before it is stored.',
  },
  {
    title: 'Fingerprint the failure',
    body: 'Volatile tokens become SHA-256 signatures, so recurrences collapse into one record.',
  },
  {
    title: 'Diagnose with a bounded agent',
    body: 'A six-stage agent runs read-only tools with line-grounded validation against the diff.',
  },
  {
    title: 'Comment on the PR',
    body: 'One sticky comment carries the root cause, the evidence and the suggested fix.',
  },
];

/**
 * The pipeline read as a list, not a diagram: a lime numeral in a fixed
 * column keeps the five stages scannable at any width.
 */
export function HowItWorksSection() {
  return (
    <section id="how-it-works" className="border-t border-lh-ink/15 py-24 sm:py-32">
      <div className="mx-auto max-w-6xl px-4 sm:px-6">
        <div className="grid gap-10 lg:grid-cols-12 lg:gap-16">
          <div className="lg:col-span-4">
            <Reveal>
              <h2 className="max-w-[16ch] text-[clamp(2rem,4.4vw,2.9rem)] leading-[1.04] font-semibold tracking-[-0.035em] text-balance break-words text-lh-ink">
                From red X to root cause.
              </h2>
            </Reveal>
            <Reveal delay={80}>
              <p className="mt-6 max-w-[30ch] text-lg leading-relaxed text-lh-ink-2">
                One automated pipeline, no dashboard required.
              </p>
            </Reveal>
            <Reveal delay={140}>
              <p className="lh-meta mt-8 max-w-[26ch]">
                Install the GitHub App once. Nothing changes in your workflow files.
              </p>
            </Reveal>
          </div>

          <ol className="lg:col-span-8">
            {STEPS.map((item, i) => (
              <Reveal
                key={item.title}
                as="li"
                delay={i * 50}
                className="border-t border-lh-ink/15 last:border-b"
              >
                <div className="grid grid-cols-[2rem_1fr] gap-x-4 gap-y-1.5 py-6 sm:grid-cols-[3rem_1fr] sm:gap-x-6 sm:py-7">
                  <span
                    aria-hidden="true"
                    className="mt-0.5 flex h-7 w-7 items-center justify-center bg-lh-fern font-mono text-[11px] leading-none text-lh-lime"
                  >
                    {String(i + 1).padStart(2, '0')}
                  </span>
                  <h3 className="text-[1.0625rem] leading-snug font-semibold tracking-[-0.015em] text-lh-ink">
                    {item.title}
                  </h3>
                  <p className="col-start-2 max-w-[52ch] text-sm leading-relaxed text-lh-ink-2">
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
