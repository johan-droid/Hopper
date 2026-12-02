import { Reveal } from './reveal';

const PAINS = [
  {
    title: 'Fifty megabytes of noise',
    body: 'One failed matrix job emits tens of megabytes of logs. The real error sits between retry spam and ANSI codes.',
  },
  {
    title: 'Flaky tests, rerun forever',
    body: 'Non-deterministic failures get rerun until green instead of diagnosed. The same signature returns on every commit.',
  },
  {
    title: 'Pull requests full of bots',
    body: 'CI tools post a comment on every retry. Nobody reads them, and the useful context scrolls away.',
  },
];

export function ProblemSection() {
  return (
    <section id="problem" className="border-t border-hairline py-28">
      <div className="mx-auto max-w-6xl px-4 sm:px-6">
        <div className="grid gap-12 lg:grid-cols-[2fr_3fr] lg:gap-20">
          <Reveal>
            <h2 className="text-4xl font-semibold leading-tight tracking-tight sm:text-5xl">
              CI failures are an archaeology problem.
            </h2>
            <p className="mt-6 max-w-md text-lg leading-relaxed text-ink-secondary">
              Your team pays for CI twice: once to run it, once to dig through what it
              produced.
            </p>
          </Reveal>

          <div>
            {PAINS.map((pain, i) => (
              <Reveal key={pain.title} delay={i * 100}>
                <div className="grid grid-cols-[3rem_1fr] gap-4 border-t border-hairline py-8 sm:grid-cols-[4rem_10rem_1fr] sm:gap-6">
                  <span className="font-mono text-sm text-ink-muted">
                    {String(i + 1).padStart(2, '0')}
                  </span>
                  <h3 className="text-base font-medium leading-snug">{pain.title}</h3>
                  <p className="col-start-2 text-sm leading-relaxed text-ink-secondary sm:col-start-3">
                    {pain.body}
                  </p>
                </div>
              </Reveal>
            ))}
          </div>
        </div>
      </div>
    </section>
  );
}
