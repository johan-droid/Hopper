import { Reveal } from './reveal';

const PAINS = [
  {
    title: 'Fifty megabytes of noise',
    body: 'Tens of megabytes of logs for one failed matrix job.',
  },
  {
    title: 'Flaky tests, rerun forever',
    body: 'Non-deterministic failures are rerun, never diagnosed.',
  },
  {
    title: 'Pull requests full of bots',
    body: 'Every retry posts a comment. Nobody reads them.',
  },
];

/**
 * A quiet three up after the hero's dense bento: the head and its one line
 * are split across the top, the three pains share the container's full
 * width, parted by hairlines.
 */
export function ProblemSection() {
  return (
    <section id="problem" className="border-t border-hairline py-40">
      <div className="mx-auto max-w-6xl px-4 sm:px-6">
        <div className="grid gap-6 lg:grid-cols-12 lg:gap-16">
          <Reveal className="lg:col-span-6">
            <h2 className="max-w-[18ch] text-[2.5rem] leading-[1.04] font-semibold tracking-tight text-balance break-words sm:text-[3rem]">
              CI failures are an archaeology problem.
            </h2>
          </Reveal>
          <Reveal className="lg:col-span-6 lg:pt-3" delay={80}>
            <p className="max-w-[42ch] text-lg leading-relaxed text-ink-secondary">
              Your team pays for CI twice: once to run it, once to dig through it.
            </p>
          </Reveal>
        </div>

        <div className="mt-16 grid border-t border-hairline sm:grid-cols-3 sm:divide-x sm:divide-hairline">
          {PAINS.map((pain, i) => (
            <Reveal key={pain.title} delay={i * 60}>
              <div className="border-b border-hairline py-10 sm:border-b-0 sm:px-8 sm:py-14 sm:first:pl-0">
                <h3 className="max-w-[18ch] text-[1.0625rem] leading-snug font-medium">
                  {pain.title}
                </h3>
                <p className="mt-3 max-w-[34ch] text-sm leading-relaxed text-ink-secondary">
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
