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
      className="lp-section-anchor border-t border-[var(--lp-border)] py-20 sm:py-28 lg:py-32"
    >
      <div className="mx-auto w-full max-w-[1160px] px-5 sm:px-8">
        <SectionTitle
          align="left"
          eyebrow="BUILT FOR MODERN CI TEAMS"
          headline="Everything you need to kill red-build guesswork"
          subtitle="Every stage from raw GitHub Actions log ingestion to PR fix handoff is engineered for speed, signal, and strict tenant safety."
        />

        {/* Exact flush Bento Grid: 12 cols on lg (7+5, 5+7, 4+4+4), 6 cols on md (6, 3+3, 6, 3+3, 6) */}
        <div className="mt-12 sm:mt-14 grid grid-cols-1 md:grid-cols-6 lg:grid-cols-12 gap-4 sm:gap-5">
          {/* TILE 1: Pre-LLM Secret Scrubbing */}
          <BentoCard className="md:col-span-6 lg:col-span-7 min-h-[300px]">
            <div>
              <p className="text-[11px] font-mono font-medium uppercase tracking-[0.16em] text-[var(--lp-accent-text)]">
                SECURITY PIPELINE
              </p>
              <h3 className="mt-2 text-[17px] font-semibold tracking-[-0.015em] text-[var(--lp-text)]">
                Secrets scrubbed before AI ever sees a byte
              </h3>
              <p className="mt-1.5 text-sm leading-[1.55] text-[var(--lp-text-secondary)]">
                Redacts GitHub PATs, API keys, JWTs, private key blocks, and Postgres
                URIs before storage, vector indexing, or LLM prompts.
              </p>
            </div>

            <div
              tabIndex={0}
              role="region"
              aria-label="Secret scrubbing diff example"
              className="lp-terminal-surface mt-6 overflow-x-auto rounded-xl border border-[var(--lp-border)] p-4 font-mono text-xs space-y-2.5"
            >
              <div className="flex flex-wrap items-center justify-between gap-2 pb-2 border-b border-white/10">
                <span className="text-[#A1A1AA]">secret-scrubber.ts</span>
                <span className="inline-flex items-center rounded-full border border-[#10B981]/30 bg-[#10B981]/12 px-2.5 py-0.5 text-[11px] text-[#6EE7B7]">
                  3 secrets redacted
                </span>
              </div>

              <div className="space-y-2">
                {SCRUBBER_DIFF_LINES.map((entry) => (
                  <div key={entry.redactedChip} className="space-y-0.5 whitespace-pre">
                    <div className="text-[#8B8B99] line-through">{entry.before}</div>
                    <div className="text-[#6EE7B7]">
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

          {/* TILE 2: Flakiness & Signature Memory */}
          <BentoCard className="md:col-span-3 lg:col-span-5 min-h-[300px]">
            <div>
              <p className="text-[11px] font-mono font-medium uppercase tracking-[0.16em] text-[var(--lp-accent-text)]">
                FLAKINESS ENGINE
              </p>
              <h3 className="mt-2 text-[17px] font-semibold tracking-[-0.015em] text-[var(--lp-text)]">
                Spot flaky tests vs. real regressions
              </h3>
              <p className="mt-1.5 text-sm leading-[1.55] text-[var(--lp-text-secondary)]">
                Fingerprints every failure across branches so you know instantly if a
                test is flaking or if your commit broke it.
              </p>
            </div>

            <div className="mt-6 rounded-xl border border-[var(--lp-border)] bg-[var(--lp-elevated)]/70 p-4 space-y-3">
              {FLAKINESS_ROWS.map((row) => (
                <div
                  key={row.testFile}
                  className="rounded-lg border border-[var(--lp-border)] bg-[var(--lp-surface)] p-3 space-y-2.5"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="font-mono text-xs font-medium text-[var(--lp-text)]">
                      {row.testFile}
                    </span>
                    <span
                      className={`inline-flex items-center rounded-full border px-2 py-0.5 font-mono text-[11px] font-medium ${
                        row.tone === 'amber'
                          ? 'border-[var(--lp-warn-border)] bg-[var(--lp-warn-soft)] text-[var(--lp-warn-text)]'
                          : 'border-[var(--lp-danger-border)] bg-[var(--lp-danger-soft)] text-[var(--lp-danger-text)]'
                      }`}
                    >
                      {row.badgeLabel}
                    </span>
                  </div>
                  <div
                    role="img"
                    className="flex items-center gap-1.5"
                    aria-label={`Recent 7 runs for ${row.testFile}: ${row.runs
                      .map((r) => (r === 'pass' ? 'passed' : 'failed'))
                      .join(', ')}`}
                  >
                    {row.runs.map((outcome, idx) => (
                      <span
                        key={`${row.testFile}-${idx}`}
                        aria-hidden="true"
                        className={`h-2.5 flex-1 rounded-[3px] ${
                          outcome === 'pass' ? 'bg-[#10B981]' : 'bg-[#F43F5E]'
                        }`}
                      />
                    ))}
                  </div>
                </div>
              ))}
            </div>
          </BentoCard>

          {/* TILE 3: Idempotent GitHub PR Comments */}
          <BentoCard className="md:col-span-3 lg:col-span-5 min-h-[300px]">
            <div>
              <p className="text-[11px] font-mono font-medium uppercase tracking-[0.16em] text-[var(--lp-accent-text)]">
                GITHUB PR BOT
              </p>
              <h3 className="mt-2 text-[17px] font-semibold tracking-[-0.015em] text-[var(--lp-text)]">
                One clean PR comment. Zero thread spam.
              </h3>
              <p className="mt-1.5 text-sm leading-[1.55] text-[var(--lp-text-secondary)]">
                Posts grounded root causes directly on your pull request and updates the
                same comment in place on every re-run.
              </p>
            </div>

            <div className="mt-6 overflow-hidden rounded-xl border border-[var(--lp-border)] bg-[var(--lp-elevated)]/60">
              <div className="flex items-center justify-between gap-2 border-b border-[var(--lp-border)] px-3.5 py-2 font-mono text-[11px]">
                <span className="font-semibold text-[var(--lp-text)]">hopper[bot]</span>
                <span className="text-[var(--lp-text-muted)]">updated 12s ago</span>
              </div>
              <div className="space-y-2.5 p-3.5 text-xs">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="inline-flex items-center gap-1.5 font-mono text-[11px] font-medium text-[var(--lp-danger-text)]">
                    <span
                      aria-hidden="true"
                      className="h-2 w-2 rounded-full bg-[#F43F5E]"
                    />
                    ci / test-backend failed
                  </span>
                  <span className="text-[var(--lp-text-muted)] font-mono text-[11px]">
                    · Sig #a8f3c2
                  </span>
                </div>
                <p className="text-[var(--lp-text-secondary)] leading-[1.5]">
                  Missing env guard in webhook parser (webhooks.ts:84)
                </p>
                <div>
                  <span className="inline-flex items-center rounded-md border border-[var(--lp-border)] bg-[var(--lp-surface)] px-2 py-0.5 font-mono text-[11px] text-[var(--lp-text-muted)]">
                    0 duplicate comments · fork-safe
                  </span>
                </div>
              </div>
            </div>
          </BentoCard>

          {/* TILE 4: One-Click Copy Fix Prompt & 500k Sandbox */}
          <BentoCard className="md:col-span-6 lg:col-span-7 min-h-[300px]">
            <div>
              <p className="text-[11px] font-mono font-medium uppercase tracking-[0.16em] text-[var(--lp-accent-text)]">
                AGENT-READY HANDOFF
              </p>
              <h3 className="mt-2 text-[17px] font-semibold tracking-[-0.015em] text-[var(--lp-text)]">
                Paste straight into Cursor, Claude, or Copilot
              </h3>
              <p className="mt-1.5 text-sm leading-[1.55] text-[var(--lp-text-secondary)]">
                Every diagnosis packages root cause, cited log lines, and suggested fix
                into one structured prompt—plus a 500,000-character log sandbox to test
                without GitHub setup.
              </p>
            </div>

            <div className="lp-terminal-surface mt-6 rounded-xl border border-[var(--lp-border)] p-4 font-mono text-xs text-[#D4D4D8]">
              <div className="mb-3 flex flex-wrap items-center justify-between gap-2 pb-2.5 border-b border-white/10">
                <div className="flex flex-wrap items-center gap-1.5">
                  {(['Cursor', 'Claude', 'Copilot'] as const).map((agent) => (
                    <span
                      key={agent}
                      className="rounded-md border border-white/15 bg-white/5 px-2 py-0.5 text-[11px] text-[#E4E4E7]"
                    >
                      {agent}
                    </span>
                  ))}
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
                    className="hp-press inline-flex items-center gap-1.5 rounded-md border border-[#10B981]/35 bg-[#10B981]/15 px-2.5 py-1 text-[11px] font-medium text-[#6EE7B7] hover:bg-[#10B981]/25"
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
                className="space-y-1 overflow-x-auto leading-[1.65] whitespace-pre"
              >
                {AGENT_FIX_PROMPT_LINES.map((line) => (
                  <div key={line}>{line}</div>
                ))}
              </div>
            </div>
          </BentoCard>

          {/* TILE 5: Honest AI & Fallback Provenance */}
          <BentoCard className="md:col-span-3 lg:col-span-4 min-h-[240px]">
            <div>
              <h3 className="text-[17px] font-semibold tracking-[-0.015em] text-[var(--lp-text)]">
                Honest provenance, never faked
              </h3>
              <p className="mt-1.5 text-sm leading-[1.55] text-[var(--lp-text-secondary)]">
                Always tells you whether an answer came from live AI, tenant-scoped
                cache, or deterministic rules.
              </p>
            </div>

            <div className="mt-5 space-y-2 font-mono text-xs">
              {PROVENANCE_ROWS.map((row) => (
                <div
                  key={row.label}
                  className="flex items-center justify-between gap-2 rounded-lg border border-[var(--lp-border)] bg-[var(--lp-elevated)]/60 px-3 py-2"
                >
                  <span className="inline-flex items-center gap-2 text-[var(--lp-text)]">
                    <span
                      aria-hidden="true"
                      className={`h-2 w-2 shrink-0 rounded-full ${
                        row.tone === 'emerald'
                          ? 'bg-[#10B981]'
                          : row.tone === 'amber'
                            ? 'bg-[#F59E0B]'
                            : 'bg-[#71717A]'
                      }`}
                    />
                    {row.label}
                  </span>
                  <span
                    className={
                      row.tone === 'emerald'
                        ? 'text-[var(--lp-accent-text)]'
                        : row.tone === 'amber'
                          ? 'text-[var(--lp-warn-text)]'
                          : 'text-[var(--lp-text-muted)]'
                    }
                  >
                    {row.meta}
                  </span>
                </div>
              ))}
            </div>
          </BentoCard>

          {/* TILE 6: Keyboard-First Cmd + K Navigation */}
          <BentoCard className="md:col-span-3 lg:col-span-4 min-h-[240px]">
            <div>
              <h3 className="text-[17px] font-semibold tracking-[-0.015em] text-[var(--lp-text)]">
                Built for keyboard speed
              </h3>
              <p className="mt-1.5 text-sm leading-[1.55] text-[var(--lp-text-secondary)]">
                Switch workspaces, jump to failing repos, or paste a CI log in two
                keystrokes.
              </p>
            </div>

            <div className="mt-5 rounded-xl border border-[var(--lp-border)] bg-[var(--lp-elevated)]/70 p-3 font-mono text-xs space-y-1.5">
              <div className="flex items-center justify-between gap-2 border-b border-[var(--lp-border)] pb-2">
                <span className="inline-flex items-center gap-2 text-[var(--lp-text-muted)]">
                  <Search className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                  Type a command...
                </span>
                <kbd className="rounded border border-[var(--lp-border)] bg-[var(--lp-surface)] px-1.5 py-0.5 text-[11px] font-medium text-[var(--lp-text-secondary)]">
                  ⌘K
                </kbd>
              </div>
              <div className="rounded-md bg-[var(--lp-accent-soft)] px-2.5 py-1.5 text-[var(--lp-accent-text)]">
                &gt; Paste CI log to diagnose
              </div>
              <div className="px-2.5 py-1 text-[var(--lp-text-muted)]">
                Switch workspace · acme-eng
              </div>
            </div>
          </BentoCard>

          {/* TILE 7: Self-Healing Sync & Guarded Alerts */}
          <BentoCard className="md:col-span-6 lg:col-span-4 min-h-[240px]">
            <div>
              <h3 className="text-[17px] font-semibold tracking-[-0.015em] text-[var(--lp-text)]">
                Live sync health &amp; Slack alerts
              </h3>
              <p className="mt-1.5 text-sm leading-[1.55] text-[var(--lp-text-secondary)]">
                Automatic token refresh, one-click reconnect on expired grants, and
                SSRF-guarded Slack alerts.
              </p>
            </div>

            <div className="mt-5 space-y-2 font-mono text-xs">
              {SYNC_ROWS.map((row) => (
                <div
                  key={row.target}
                  className="flex items-center justify-between gap-2 rounded-lg border border-[var(--lp-border)] bg-[var(--lp-elevated)]/60 px-3 py-2"
                >
                  <span className="truncate text-[var(--lp-text)]">{row.target}</span>
                  <span
                    className={`shrink-0 ${
                      row.tone === 'emerald'
                        ? 'text-[var(--lp-accent-text)]'
                        : row.tone === 'amber'
                          ? 'text-[var(--lp-warn-text)]'
                          : 'text-[var(--lp-text-muted)]'
                    }`}
                  >
                    {row.status}
                  </span>
                </div>
              ))}
            </div>
          </BentoCard>
        </div>
      </div>
    </section>
  );
}
