import { Reveal } from './reveal';

const PAINS = [
  {
    title: 'Fifty megabytes of noise',
    body: 'One failed matrix job can bury the failing assertion under tens of megabytes of runner output.',
  },
  {
    title: 'Flaky tests, rerun forever',
    body: 'A non-deterministic failure gets rerun until it passes, never diagnosed.',
  },
  {
    title: 'Pull requests full of bots',
    body: 'Every retry pings the same thread. Nobody reads the tenth comment.',
  },
];

/**
 * A quiet three-up on the second paper tone: the head and its one line split
 * across the top, the three pains share the width under a hairline.
 */
export function ProblemSection() {
  return (
    <section id="problem" className="border-t border-lh-ink/15 bg-lh-paper-2 py-24 sm:py-32">
      <div className="mx-auto max-w-6xl px-4 sm:px-6">
        <div className="grid gap-6 lg:grid-cols-12 lg:gap-16">
          <Reveal className="lg:col-span-7">
            <h2 className="max-w-[18ch] text-[clamp(2rem,4.4vw,2.9rem)] leading-[1.04] font-semibold tracking-[-0.035em] text-balance break-words text-lh-ink">
              CI failures are an archaeology problem.
            </h2>
          </Reveal>
          <Reveal className="lg:col-span-5 lg:pt-2" delay={80}>
            <p className="max-w-[40ch] text-lg leading-relaxed text-lh-ink-2">
              Your team pays for CI twice: once to run it, once to dig through it.
            </p>
          </Reveal>
        </div>

        <div className="mt-14 grid border-t border-lh-ink/15 sm:grid-cols-3 sm:divide-x sm:divide-lh-ink/15">
          {PAINS.map((pain, i) => (
            <Reveal key={pain.title} delay={i * 60}>
              <div className="border-b border-lh-ink/15 py-8 sm:border-b-0 sm:px-7 sm:py-10 sm:first:pl-0">
                <div className="flex items-baseline justify-between gap-4">
                  <h3 className="max-w-[20ch] text-lg leading-snug font-semibold tracking-[-0.02em] text-lh-ink">
                    {pain.title}
                  </h3>
                  <span aria-hidden="true" className="lh-meta shrink-0">
                    0{i + 1}
                  </span>
                </div>
                <p className="mt-2 max-w-[34ch] text-sm leading-relaxed text-lh-ink-2">
                  {pain.body}
                </p>
              </div>
            </Reveal>
          ))}
        </div>
      </div>
    </section>
  );
}
