'use client';

import { useEffect, useRef, useState } from 'react';
import { Check, Copy, Search } from 'lucide-react';
import { ClickPulseOverlay, useClickPulse } from '../../../components/ui/MotionPrimitives';
import { BentoCard } from './BentoCard';
import { SectionTitle } from './SectionTitle';
import {
  AGENT_FIX_PROMPT,
  AGENT_FIX_PROMPT_LINES,
  FLAKINESS_ROWS,
  PROVENANCE_ROWS,
  SCRUBBER_DIFF_LINES,
  SYNC_ROWS,
} from './landing-presets';

export function BentoFeaturesSection() {
  const [tileCopyStatus, setTileCopyStatus] = useState<'idle' | 'copied' | 'error'>('idle');
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const { pulses, triggerPulse, removePulse } = useClickPulse();

  useEffect(() => {
    return () => {
      if (timerRef.current) clearTimeout(timerRef.current);
    };
  }, []);

  const handleCopyPrompt = async () => {
    if (timerRef.current) clearTimeout(timerRef.current);
    try {
      if (!navigator.clipboard?.writeText) {
        throw new Error('Clipboard API unavailable');
      }
      await navigator.clipboard.writeText(AGENT_FIX_PROMPT);
      setTileCopyStatus('copied');
    } catch {
      setTileCopyStatus('error');
    }
    timerRef.current = setTimeout(() => {
      setTileCopyStatus('idle');
    }, 2500);
  };

  return (
    <section
      id="bento-features"
      className="lp-section-anchor border-t border-[var(--lp-border)] py-20 sm:py-24 lg:py-28"
    >
      <div className="mx-auto w-full max-w-[1160px] px-5 sm:px-8">
        <SectionTitle
          align="left"
          eyebrow="Capabilities"
          headline="Built for evidence-driven CI triage"
          subtitle="From raw GitHub Actions log ingestion to pull-request handoff, each stage emphasizes signal, traceability, and predictable failure handling."
        />

        {/* Exact flush Bento Grid: 12 cols on lg (7+5, 5+7, 4+4+4), 6 cols on md */}
        <div className="mt-12 grid grid-cols-1 md:grid-cols-6 lg:grid-cols-12 gap-4">
          {/* TILE 1: Pre-LLM Secret Scrubbing (Wide primary panel) */}
          <BentoCard className="md:col-span-6 lg:col-span-7 min-h-[296px]">
            <div className="flex flex-col gap-1.5 sm:max-w-[54ch]">
              <p className="font-mono text-[11px] uppercase tracking-[0.12em] text-[var(--lp-text-muted)]">
                01 · Pre-LLM redaction
              </p>
              <h3 className="text-[16.5px] font-semibold tracking-[-0.015em] text-[var(--lp-text)]">
                Secrets scrubbed before analysis runs
              </h3>
              <p className="text-sm leading-[1.58] text-[var(--lp-text-secondary)]">
                Redacts GitHub tokens, API keys, JWTs, private key blocks, and database
                URIs before storage, vector indexing, or model requests.
              </p>
            </div>

            <div
              tabIndex={0}
              role="region"
              aria-label="Secret scrubbing diff example"
              className="lp-terminal-surface mt-6 overflow-x-auto rounded-lg border border-[var(--lp-border)] p-4 font-mono text-[11.5px] space-y-2.5"
            >
              <div className="flex flex-wrap items-center justify-between gap-2 pb-2 border-b border-white/10">
                <span className="text-[#A1A1AA]">secret-scrubber.ts</span>
                <span className="text-[11px] text-[#8B8B99]">3 tokens redacted</span>
              </div>

              <div className="space-y-2">
                {SCRUBBER_DIFF_LINES.map((entry) => (
                  <div key={entry.redactedChip} className="space-y-0.5 whitespace-pre">
                    <div className="text-[#8B8B99] line-through">{entry.before}</div>
                    <div className="text-[#D4D4D8]">
                      <span>{entry.afterPrefix}</span>
                      <span className="inline-flex items-center rounded border border-[#10B981]/30 bg-[#10B981]/12 px-1 py-0 text-[#6EE7B7]">
                        {entry.redactedChip}
                      </span>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          </BentoCard>

          {/* TILE 2: Flakiness & Signature History (Ledger composition) */}
          <BentoCard className="md:col-span-3 lg:col-span-5 min-h-[296px]">
            <div className="flex flex-col gap-1.5">
              <p className="font-mono text-[11px] uppercase tracking-[0.12em] text-[var(--lp-text-muted)]">
                02 · Fingerprinting &amp; flakiness
              </p>
              <h3 className="text-[16.5px] font-semibold tracking-[-0.015em] text-[var(--lp-text)]">
                Separate flaky tests from new regressions
              </h3>
              <p className="text-sm leading-[1.58] text-[var(--lp-text-secondary)]">
                Normalizes volatile tokens into SHA-256 signatures to group repeats and
                score flakiness across branches with an explicit heuristic.
              </p>
            </div>

            <div className="mt-6 divide-y divide-[var(--lp-border)] rounded-lg border border-[var(--lp-border)] bg-[var(--lp-elevated)]/35">
              {FLAKINESS_ROWS.map((row) => (
                <div key={row.testFile} className="p-3.5 space-y-2.5">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="font-mono text-xs font-medium text-[var(--lp-text)]">
                      {row.testFile}
                    </span>
                    <span
                      className={`font-mono text-[11px] font-medium ${
                        row.tone === 'amber'
                          ? 'text-[var(--lp-warn-text)]'
                          : 'text-[var(--lp-danger-text)]'
                      }`}
                    >
                      {row.badgeLabel}
                    </span>
                  </div>
                  <div
                    role="img"
                    className="flex items-center gap-1"
                    aria-label={`Recent 7 runs for ${row.testFile}: ${row.runs
                      .map((r) => (r === 'pass' ? 'passed' : 'failed'))
                      .join(', ')}`}
                  >
                    {row.runs.map((outcome, idx) => (
                      <span
                        key={`${row.testFile}-${idx}`}
                        aria-hidden="true"
                        className={`h-2 flex-1 rounded-[2px] ${
                          outcome === 'pass' ? 'bg-[#10B981]/80' : 'bg-[#F43F5E]/85'
                        }`}
                      />
                    ))}
                  </div>
                </div>
              ))}
            </div>
          </BentoCard>

          {/* TILE 3: Idempotent GitHub PR Comments */}
          <BentoCard className="md:col-span-3 lg:col-span-5 min-h-[280px]">
            <div className="flex flex-col gap-1.5">
              <p className="font-mono text-[11px] uppercase tracking-[0.12em] text-[var(--lp-text-muted)]">
                03 · GitHub integration
              </p>
              <h3 className="text-[16.5px] font-semibold tracking-[-0.015em] text-[var(--lp-text)]">
                One sticky PR comment, updated in place
              </h3>
              <p className="text-sm leading-[1.58] text-[var(--lp-text-secondary)]">
                Posts grounded root-cause summaries to the pull request and edits the
                same comment on every re-run instead of flooding threads.
              </p>
            </div>

            <div className="mt-6 overflow-hidden rounded-lg border border-[var(--lp-border)] bg-[var(--lp-elevated)]/35">
              <div className="flex items-center justify-between gap-2 border-b border-[var(--lp-border)] px-3.5 py-2 font-mono text-[11px]">
                <span className="font-medium text-[var(--lp-text)]">hopper[bot]</span>
                <span className="text-[var(--lp-text-muted)]">updated in place</span>
              </div>
              <div className="space-y-2 p-3.5 text-xs">
                <div className="flex flex-wrap items-center gap-2 font-mono text-[11px]">
                  <span className="inline-flex items-center gap-1.5 text-[var(--lp-danger-text)]">
                    <span aria-hidden="true" className="h-1.5 w-1.5 rounded-full bg-[#F43F5E]" />
                    ci / test-backend
                  </span>
                  <span className="text-[var(--lp-text-muted)]">sig #a8f3c2</span>
                </div>
                <p className="text-[var(--lp-text-secondary)] leading-[1.5]">
                  Missing guard on <code className="font-mono text-[11px] text-[var(--lp-text)]">req.rawBody</code> before HMAC check (webhooks.ts:84).
                </p>
                <p className="font-mono text-[11px] text-[var(--lp-text-muted)]">
                  No duplicate comments · illustrative
                </p>
              </div>
            </div>
          </BentoCard>

          {/* TILE 4: Evidence-backed Fix Handoff (Wide primary panel) */}
          <BentoCard className="md:col-span-6 lg:col-span-7 min-h-[280px]">
            <div className="flex flex-col gap-1.5 sm:max-w-[54ch]">
              <p className="font-mono text-[11px] uppercase tracking-[0.12em] text-[var(--lp-text-muted)]">
                04 · Fix handoff
              </p>
              <h3 className="text-[16.5px] font-semibold tracking-[-0.015em] text-[var(--lp-text)]">
                Structured prompts ready for your editor
              </h3>
              <p className="text-sm leading-[1.58] text-[var(--lp-text-secondary)]">
                Packages root cause, cited log lines, and suggested next checks into a
                copy-ready prompt for Cursor, Claude, or Copilot—plus an ad-hoc log
                sandbox when you want to paste a failure directly.
              </p>
            </div>

            <div className="lp-terminal-surface mt-6 rounded-lg border border-[var(--lp-border)] p-4 font-mono text-[11.5px] text-[#D4D4D8]">
              <div className="mb-3 flex flex-wrap items-center justify-between gap-2 pb-2.5 border-b border-white/10">
                <div className="flex flex-wrap items-center gap-2 text-[11px] text-[#A1A1AA]">
                  <span>Cursor</span>
                  <span aria-hidden="true" className="text-white/20">/</span>
                  <span>Claude</span>
                  <span aria-hidden="true" className="text-white/20">/</span>
                  <span>Copilot</span>
                </div>

                <div className="flex items-center gap-2">
                  <span
                    role="status"
                    aria-live="polite"
                    aria-atomic="true"
                    className="sr-only"
                  >
                    {tileCopyStatus === 'copied'
                      ? 'Copied'
                      : tileCopyStatus === 'error'
                        ? 'Copy failed'
                        : ''}
                  </span>
                  <button
                    type="button"
                    onPointerDown={triggerPulse}
                    onClick={handleCopyPrompt}
                    className="hp-press inline-flex items-center gap-1.5 rounded-md border border-[#10B981]/35 bg-[#10B981]/14 px-2.5 py-1 text-[11px] font-medium text-[#6EE7B7] hover:bg-[#10B981]/22"
                  >
                    <ClickPulseOverlay pulses={pulses} onDone={removePulse} />
                    {tileCopyStatus === 'copied' ? (
                      <Check key="copied" className="hp-icon-pop h-3 w-3" aria-hidden="true" />
                    ) : (
                      <Copy className="h-3 w-3" aria-hidden="true" />
                    )}
                    {tileCopyStatus === 'copied'
                      ? 'Copied'
                      : tileCopyStatus === 'error'
                        ? 'Copy failed'
                        : 'Copy Prompt'}
                  </button>
                </div>
              </div>

              <div
                tabIndex={0}
                role="region"
                aria-label="Sample fix prompt"
                className="space-y-1 overflow-x-auto leading-[1.68] whitespace-pre"
              >
                {AGENT_FIX_PROMPT_LINES.map((line) => (
                  <div key={line}>{line}</div>
                ))}
              </div>
            </div>
          </BentoCard>

          {/* TILE 5: Honest AI & Fallback Provenance (Compact supporting panel) */}
          <BentoCard className="md:col-span-3 lg:col-span-4 min-h-[228px]">
            <div className="space-y-1.5">
              <h3 className="text-[15.5px] font-semibold tracking-[-0.015em] text-[var(--lp-text)]">
                Explicit provenance
              </h3>
              <p className="text-[13.5px] leading-[1.55] text-[var(--lp-text-secondary)]">
                Every diagnosis labels whether it came from live AI, workspace cache,
                or deterministic rules.
              </p>
            </div>

            <dl className="mt-5 divide-y divide-[var(--lp-border)] border-t border-[var(--lp-border)] font-mono text-xs">
              {PROVENANCE_ROWS.map((row) => (
                <div
                  key={row.label}
                  className="flex items-center justify-between gap-2 py-2.5"
                >
                  <dt className="inline-flex items-center gap-2 text-[var(--lp-text)]">
                    <span
                      aria-hidden="true"
                      className={`h-1.5 w-1.5 shrink-0 rounded-full ${
                        row.tone === 'emerald'
                          ? 'bg-[#10B981]'
                          : row.tone === 'amber'
                            ? 'bg-[#F59E0B]'
                            : 'bg-[#71717A]'
                      }`}
                    />
                    {row.label}
                  </dt>
                  <dd
                    className={
                      row.tone === 'amber'
                        ? 'text-[var(--lp-warn-text)]'
                        : 'text-[var(--lp-text-muted)]'
                    }
                  >
                    {row.meta}
                  </dd>
                </div>
              ))}
            </dl>
          </BentoCard>

          {/* TILE 6: Keyboard-First Cmd + K Navigation */}
          <BentoCard className="md:col-span-3 lg:col-span-4 min-h-[228px]">
            <div className="space-y-1.5">
              <h3 className="text-[15.5px] font-semibold tracking-[-0.015em] text-[var(--lp-text)]">
                Keyboard navigation
              </h3>
              <p className="text-[13.5px] leading-[1.55] text-[var(--lp-text-secondary)]">
                Switch workspaces, open failing repos, or jump to the log sandbox with
                the command palette.
              </p>
            </div>

            <div className="mt-5 rounded-lg border border-[var(--lp-border)] bg-[var(--lp-elevated)]/40 p-2.5 font-mono text-[11.5px] space-y-1">
              <div className="flex items-center justify-between gap-2 border-b border-[var(--lp-border)] px-1.5 pb-2">
                <span className="inline-flex items-center gap-2 text-[var(--lp-text-muted)]">
                  <Search className="h-3 w-3 shrink-0" aria-hidden="true" />
                  Jump to...
                </span>
                <kbd className="rounded border border-[var(--lp-border)] bg-[var(--lp-surface)] px-1.5 py-0.5 text-[10.5px] text-[var(--lp-text-secondary)]">
                  ⌘K
                </kbd>
              </div>
              <div className="border-l-2 border-[var(--lp-accent)] bg-[var(--lp-surface)] px-2.5 py-1.5 text-[var(--lp-text)]">
                Paste CI log to diagnose
              </div>
              <div className="px-2.5 py-1 text-[var(--lp-text-muted)]">
                Switch workspace · acme-eng
              </div>
            </div>
          </BentoCard>

          {/* TILE 7: Live Sync Health & Guarded Alerts */}
          <BentoCard className="md:col-span-6 lg:col-span-4 min-h-[228px]">
            <div className="space-y-1.5">
              <h3 className="text-[15.5px] font-semibold tracking-[-0.015em] text-[var(--lp-text)]">
                Sync health &amp; alerts
              </h3>
              <p className="text-[13.5px] leading-[1.55] text-[var(--lp-text-secondary)]">
                Surfaces expired GitHub grants cleanly and delivers SSRF-guarded Slack
                notifications.
              </p>
            </div>

            <dl className="mt-5 divide-y divide-[var(--lp-border)] border-t border-[var(--lp-border)] font-mono text-xs">
              {SYNC_ROWS.map((row) => (
                <div
                  key={row.target}
                  className="flex items-center justify-between gap-2 py-2.5"
                >
                  <dt className="truncate text-[var(--lp-text)]">{row.target}</dt>
                  <dd
                    className={`shrink-0 ${
                      row.tone === 'amber'
                        ? 'text-[var(--lp-warn-text)]'
                        : 'text-[var(--lp-text-muted)]'
                    }`}
                  >
                    {row.status}
                  </dd>
                </div>
              ))}
            </dl>
          </BentoCard>
        </div>
      </div>
    </section>
  );
}
