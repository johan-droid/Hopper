'use client';

import { useEffect, useState } from 'react';
import { CheckCircle2, GitPullRequest } from 'lucide-react';
import { useInViewOnce, useReducedMotion } from '../../../components/ui/motion';

const LOG_LINES = [
  { tone: 'fail', text: 'FAIL  checkout.spec.ts:142, pays with saved card' },
  { tone: 'dim', text: 'TimeoutError: waiting for [data-testid=total]' },
  { tone: 'dim', text: '2 flaky retries on main' },
];

/** Stages advance one step at a time; the last stage is the full diagnosis. */
const TOTAL_STAGES = 6;
const STAGE_INTERVAL_MS = 800;

const STATUS = [
  'Reading the log tail',
  'Redacting secrets',
  'Scrubbing credentials',
  'Secret-scrubbed, nothing left the tenant',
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
  // Starts at zero on both sides of hydration; the effect below settles it
  // for a visitor who asked for reduced motion.
  const [stage, setStage] = useState(0);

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
      data-slot="diagnosis-window"
      className="surface flex h-full flex-col overflow-hidden rounded-xl shadow-e2"
    >
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1 border-b border-hairline px-4 py-3">
        <span className="font-mono text-xs text-ink-secondary">e2e.yml</span>
        <span className="font-mono text-xs text-ink-secondary">run #4821</span>
        <span className="ml-auto rounded bg-danger/12 px-2 py-0.5 text-xs font-medium text-danger">
          failure
        </span>
        <span className="text-xs text-ink-secondary">illustrative</span>
      </div>

      {/* The log tail, as it arrives: 300 KB sliced down to four lines. */}
      <div className="border-b border-hairline bg-inset px-4 py-4 font-mono text-xs leading-relaxed">
        <p className={`log-line break-words text-danger ${reveal(0)}`}>{LOG_LINES[0].text}</p>
        {LOG_LINES.slice(1).map((line) => (
          <p key={line.text} className={`log-line break-words text-ink-muted ${reveal(1)}`}>
            {line.text}
          </p>
        ))}
      </div>

      <p className={`border-b border-hairline px-4 py-2 text-xs text-ink-secondary ${reveal(2)}`}>
        48,213 lines dropped first.
      </p>

      <div className="flex flex-1 flex-col p-4 sm:p-5">
        <p className="flex items-center gap-2 text-sm font-medium">
          <GitPullRequest className="h-4 w-4 shrink-0 text-accent" aria-hidden="true" />
          One sticky comment on the pull request
        </p>

        <p
          aria-live="off"
          className="mt-2.5 flex items-center gap-2 text-xs text-ink-secondary"
        >
          <span
            className={`h-1.5 w-1.5 shrink-0 rounded-full ${
              stage >= TOTAL_STAGES ? 'bg-success' : 'bg-warning'
            }`}
            aria-hidden="true"
          />
          {STATUS[stage] ?? STATUS[STATUS.length - 1]}
        </p>

        <dl className="mt-4 space-y-3 text-sm leading-relaxed">
          <div className={reveal(4)}>
            <dt className="font-medium">Root cause</dt>
            <dd className="text-ink-secondary">
              The total renders after hydration, so the assertion races it.
            </dd>
          </div>
          <div className={reveal(5)}>
            <dt className="font-medium">Evidence</dt>
            <dd className="text-ink-secondary">
              <code className="font-mono text-xs">checkout.spec.ts:142</code>, grounded against
              the diff.
            </dd>
          </div>
          <div className={reveal(6)}>
            <dt className="font-medium">Suggested fix</dt>
            <dd className="text-ink-secondary">
              Await the total before asserting the amount.
            </dd>
          </div>
        </dl>

        <div
          className={`mt-5 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-ink-secondary ${reveal(6)}`}
        >
          <span className="inline-flex items-center gap-1.5">
            <CheckCircle2 className="h-3.5 w-3.5 shrink-0 text-success" aria-hidden="true" />
            secret-scrubbed
          </span>
          <span>flaky, 3rd occurrence</span>
          <span className="font-mono">f3a9…c21</span>
        </div>
      </div>

      <p className="border-t border-hairline px-4 py-2.5 text-xs text-ink-secondary">
        Illustrative diagnosis from a sample run.
      </p>
    </div>
  );
}
