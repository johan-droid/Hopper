'use client';

import { useEffect, useState } from 'react';
import { CheckCircle2, GitPullRequest, Terminal } from 'lucide-react';
import { useInViewOnce, useReducedMotion } from '../../../components/ui/motion';

const LOG_LINES = [
  { tone: 'fail', text: 'FAIL  checkout.spec.ts:142 e2e/checkout, pays with saved card' },
  { tone: 'dim', text: 'TimeoutError: Waiting for selector "[data-testid=total]"' },
  { tone: 'dim', text: '  at Page.waitForSelector (node_modules/playwright/...' },
  { tone: 'dim', text: '2 flaky retries on main at 9f31c2a' },
];

/** Stages advance one step at a time; the last stage is the full diagnosis. */
const TOTAL_STAGES = 6;
const STAGE_INTERVAL_MS = 800;

const STATUS = [
  'Reading the log tail…',
  'Redacting secrets…',
  'Scrubbing credentials…',
  'Secret-scrubbed · nothing left the tenant',
  'Fingerprint f3a9…c21',
  'Evidence line-grounded against the diff',
  'PR comment ready',
] as const;

/**
 * Illustrative diagnostic story used by the marketing hero. This is sample
 * content, not a live workflow — the caption says so and no telemetry is
 * implied. The sequence runs once when it scrolls into view and stays complete.
 */
export function DiagnosisDemo() {
  const reduced = useReducedMotion();
  const { ref, inView } = useInViewOnce<HTMLDivElement>({ threshold: 0.35 });
  const [stage, setStage] = useState(reduced ? TOTAL_STAGES : 0);

  useEffect(() => {
    if (reduced) setStage(TOTAL_STAGES);
  }, [reduced]);

  useEffect(() => {
    if (!inView || reduced || stage >= TOTAL_STAGES) return;
    const timer = window.setTimeout(
      () => setStage((current) => Math.min(TOTAL_STAGES, current + 1)),
      STAGE_INTERVAL_MS
    );
    return () => window.clearTimeout(timer);
  }, [inView, reduced, stage]);

  const shown = (index: number) => stage >= index;
  const reveal = (index: number) =>
    `transition-[opacity,transform] duration-panel ease-enter ${
      shown(index) ? 'opacity-100 translate-y-0' : 'opacity-0 translate-y-1'
    }`;

  return (
    <div
      ref={ref}
      data-demo-stage={stage}
      data-demo-state={stage >= TOTAL_STAGES ? 'complete' : 'running'}
      className="overflow-hidden rounded-xl border border-hairline bg-raised shadow-raised"
    >
      <div className="flex flex-wrap items-center gap-2 border-b border-hairline bg-inset/60 px-4 py-2.5">
        <span className="h-2.5 w-2.5 rounded-full bg-danger/70" aria-hidden="true" />
        <span className="h-2.5 w-2.5 rounded-full bg-warning/70" aria-hidden="true" />
        <span className="h-2.5 w-2.5 rounded-full bg-success/70" aria-hidden="true" />
        <span className="ml-3 flex items-center gap-1.5 font-mono text-xs text-ink-muted">
          <Terminal className="h-3.5 w-3.5" /> run #4821, e2e.yml
        </span>
        <span className="ml-auto rounded bg-danger/15 px-2 py-0.5 font-mono text-[11px] text-danger">
          failure
        </span>
        <span className="rounded border border-hairline px-2 py-0.5 text-[10px] uppercase tracking-wide text-ink-muted">
          illustrative
        </span>
      </div>

      <div className="grid gap-0 md:grid-cols-2">
        <div className="border-b border-hairline p-6 font-mono text-xs leading-loose md:border-b-0 md:border-r">
          <p className={`log-line ${LOG_LINES[0]?.tone === 'fail' ? 'text-danger' : 'text-ink-muted'} ${reveal(0)}`}>
            {LOG_LINES[0]?.text}
          </p>
          {LOG_LINES.slice(1, 3).map((line) => (
            <p key={line.text} className={`log-line text-ink-muted ${reveal(1)}`}>
              {line.text}
            </p>
          ))}
          <p className={`log-line text-ink-muted ${reveal(2)}`}>{LOG_LINES[3]?.text}</p>
          <p className={`mt-4 text-ink-muted/70 ${reveal(2)}`}>…48,213 more lines scrolled past</p>
        </div>

        <div className="bg-inset/40 p-6">
          <div className="flex items-center gap-2 text-sm font-medium">
            <GitPullRequest className="h-4 w-4 text-accent" />
            Hopper diagnosis, one sticky PR comment
          </div>

          <p
            aria-live="off"
            className="mt-3 flex items-center gap-2 font-mono text-[11px] text-ink-muted"
          >
            <span
              className={`h-1.5 w-1.5 rounded-full ${
                stage >= TOTAL_STAGES ? 'bg-success' : 'bg-warning'
              }`}
              aria-hidden="true"
            />
            {STATUS[stage] ?? STATUS[STATUS.length - 1]}
          </p>

          <div className="mt-4 space-y-3 text-sm leading-relaxed">
            <p className={reveal(4)}>
              <span className="font-medium">Root cause</span>
              <span className="text-ink-secondary">
                {' '}
                — checkout total renders after SSR hydration; a race under artificial latency in
                the test runner.
              </span>
            </p>
            <p className={reveal(5)}>
              <span className="font-medium">Evidence</span>
              <span className="text-ink-secondary">
                {' '}
                — <span className="font-mono text-xs">checkout.spec.ts:142</span>, line-grounded
                against the diff.
              </span>
            </p>
            <p className={reveal(6)}>
              <span className="font-medium">Suggested fix</span>
              <span className="text-ink-secondary">
                {' '}
                — await the total being visible before asserting the amount.
              </span>
            </p>
          </div>

          <div
            className={`mt-5 flex flex-wrap items-center gap-2 font-mono text-[11px] text-ink-muted ${reveal(6)}`}
          >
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

      <p className="border-t border-hairline px-4 py-2 text-[11px] text-ink-muted">
        Illustrative diagnosis from a sample run. Not live customer data.
      </p>
    </div>
  );
}
