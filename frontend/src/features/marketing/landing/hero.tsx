import { ArrowRight, CheckCircle2, GitPullRequest, Terminal } from 'lucide-react';
import { Reveal } from './reveal';

const STATS = [
  { value: '50 MB to 300 KB', label: 'log extraction, tail-capped' },
  { value: '< 50 ms', label: 'verified webhook ingress' },
  { value: 'SHA-256', label: 'failure fingerprints, deduped' },
  { value: '6-stage', label: 'bounded AI diagnosis' },
];

const LOG_LINES = [
  { tone: 'fail', text: 'FAIL  checkout.spec.ts:142 e2e/checkout, pays with saved card' },
  { tone: 'dim', text: 'TimeoutError: Waiting for selector "[data-testid=total]"' },
  { tone: 'dim', text: '  at Page.waitForSelector (node_modules/playwright/...' },
  { tone: 'dim', text: '2 flaky retries on main at 9f31c2a' },
];

export function LandingHero() {
  return (
    <section id="top" className="relative overflow-hidden pt-40 pb-24 sm:pt-48">
      {/* Ambient solar glow: amber core bleeding into coral at the edges */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-x-0 -top-48 mx-auto h-[520px] max-w-3xl rounded-full bg-accent/15 blur-[130px]"
      />
      <div
        aria-hidden="true"
        className="pointer-events-none absolute right-[8%] top-24 h-64 w-64 rounded-full bg-danger/10 blur-[110px]"
      />
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-x-0 top-0 h-px bg-gradient-to-r from-transparent via-accent/40 to-transparent"
      />

      <div className="relative mx-auto max-w-6xl px-4 sm:px-6">
        <Reveal className="mx-auto max-w-3xl text-center">
          <p className="mb-6 inline-flex items-center rounded-full border border-hairline bg-raised/70 px-3.5 py-1.5 text-xs text-ink-secondary">
            Now diagnosing GitHub Actions failures end to end
          </p>
          <h1 className="text-5xl font-semibold leading-[1.05] tracking-tight sm:text-7xl">
            Stop debugging CI.
            <br />
            <span className="bg-gradient-to-r from-warning via-accent to-danger bg-clip-text text-transparent">
              Read the diagnosis.
            </span>
          </h1>
          <p className="mx-auto mt-7 max-w-xl text-lg leading-relaxed text-ink-secondary">
            Hopper turns failed GitHub Actions runs into a grounded fix, posted directly on
            the pull request.
          </p>
          <div className="mt-10 flex flex-col items-center justify-center gap-3 sm:flex-row">
            <a
              href="/signup"
              className="inline-flex w-full items-center justify-center gap-2 rounded-md bg-accent px-7 py-3.5 text-sm font-medium text-accent-contrast transition-opacity hover:opacity-90 sm:w-auto"
            >
              Start free with GitHub
              <ArrowRight className="h-4 w-4" />
            </a>
            <a
              href="#how-it-works"
              className="inline-flex w-full items-center justify-center gap-2 rounded-md border border-hairline px-7 py-3.5 text-sm font-medium text-ink transition-colors hover:bg-raised sm:w-auto"
            >
              See how it works
            </a>
          </div>
          <p className="mt-5 text-xs text-ink-muted">
            Free tier, no credit card, two-minute install.
          </p>
        </Reveal>

        {/* Product visual: failed run in, PR diagnosis out */}
        <Reveal delay={150} className="mx-auto mt-20 max-w-4xl">
          <div className="overflow-hidden rounded-xl border border-hairline bg-raised shadow-raised">
            <div className="flex items-center gap-2 border-b border-hairline bg-inset/60 px-4 py-2.5">
              <span className="h-2.5 w-2.5 rounded-full bg-danger/70" aria-hidden="true" />
              <span className="h-2.5 w-2.5 rounded-full bg-warning/70" aria-hidden="true" />
              <span className="h-2.5 w-2.5 rounded-full bg-success/70" aria-hidden="true" />
              <span className="ml-3 flex items-center gap-1.5 font-mono text-xs text-ink-muted">
                <Terminal className="h-3.5 w-3.5" /> run #4821, e2e.yml
              </span>
              <span className="ml-auto rounded bg-danger/15 px-2 py-0.5 font-mono text-[11px] text-danger">
                failure
              </span>
            </div>

            <div className="grid gap-0 md:grid-cols-2">
              <div className="border-b border-hairline p-6 font-mono text-xs leading-loose md:border-b-0 md:border-r">
                {LOG_LINES.map((line) => (
                  <p
                    key={line.text}
                    className={`log-line ${
                      line.tone === 'fail' ? 'text-danger' : 'text-ink-muted'
                    }`}
                  >
                    {line.text}
                  </p>
                ))}
                <p className="mt-4 text-ink-muted/70">…48,213 more lines scrolled past</p>
              </div>

              <div className="bg-inset/40 p-6">
                <div className="flex items-center gap-2 text-sm font-medium">
                  <GitPullRequest className="h-4 w-4 text-accent" />
                  Hopper diagnosis, one sticky PR comment
                </div>
                <div className="mt-4 space-y-3 text-sm leading-relaxed">
                  <p>
                    <span className="font-medium">Root cause</span>
                    <span className="text-ink-secondary">
                      {' '}
                      — checkout total renders after SSR hydration; a race under artificial
                      latency in the test runner.
                    </span>
                  </p>
                  <p>
                    <span className="font-medium">Evidence</span>
                    <span className="text-ink-secondary">
                      {' '}
                      —{' '}
                      <span className="font-mono text-xs">checkout.spec.ts:142</span>,
                      line-grounded against the diff.
                    </span>
                  </p>
                  <p>
                    <span className="font-medium">Suggested fix</span>
                    <span className="text-ink-secondary">
                      {' '}
                      — await the total being visible before asserting the amount.
                    </span>
                  </p>
                </div>
                <div className="mt-5 flex flex-wrap items-center gap-2 font-mono text-[11px] text-ink-muted">
                  <span className="inline-flex items-center gap-1">
                    <CheckCircle2 className="h-3 w-3 text-success" aria-hidden="true" />
                    secret-scrubbed
                  </span>
                  <span aria-hidden="true">/</span>
                  <span>flaky, 3rd occurrence</span>
                  <span aria-hidden="true">/</span>
                  <span>fingerprint f3a9…c21</span>
                </div>
              </div>
            </div>
          </div>
        </Reveal>

        {/* Stats strip */}
        <Reveal delay={250}>
          <dl className="mx-auto mt-20 grid max-w-5xl grid-cols-2 gap-y-10 border-y border-hairline py-10 text-center md:grid-cols-4 md:divide-x md:divide-hairline">
            {STATS.map((stat) => (
              <div key={stat.label} className="px-4">
                <dt className="order-2 mt-2 text-xs text-ink-muted">{stat.label}</dt>
                <dd className="order-1 font-mono text-xl text-ink">{stat.value}</dd>
              </div>
            ))}
          </dl>
        </Reveal>
      </div>
    </section>
  );
}
