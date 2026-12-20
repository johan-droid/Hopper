'use client';


import { BentoCard } from './BentoCard';
import { SCRUBBER_LINES, SYNC_ROWS } from './landing-presets';

/* BentoFeaturesSection — the 7-tile asymmetric Bento Grid.
   Container col-math: md:grid-cols-6 lg:grid-cols-12 gap-4 sm:gap-5.
   Every row adds up to 12 on lg, 6 on md. Absolute flush — do not change spans.
*/

export function BentoFeaturesSection() {
  return (
    <section
      id="bento-features"
      className="mt-12 sm:mt-14"
    >
      <div className="max-w-2xl">
        <p
          className="text-[11px] font-mono font-medium uppercase tracking-[0.16em] text-[var(--lp-accent-text)]"
        >
          BUILT FOR MODERN CI TEAMS
        </p>
        <h2
          className="mt-3 text-2xl sm:text-3xl lg:text-[2.25rem] font-semibold tracking-[-0.03em] leading-[1.14] text-[var(--lp-text)]"
        >
          Everything you need to kill red-build guesswork
        </h2>
        <p
          className="mt-4 text-sm sm:text-base text-[var(--lp-text-secondary)] max-w-2xl"
        >
          Every stage from raw GitHub Actions log ingestion to PR fix handoff is
          engineered for speed, signal, and strict tenant safety.
        </p>
      </div>

      <div
        className="mt-12 sm:mt-14 grid grid-cols-1 md:grid-cols-6 lg:grid-cols-12 gap-4 sm:gap-5"
      >
        {/* ---------- TILE 1: Pre-LLM Secret Scrubbing ---------- */}
        <div
          className="bento-tile md:col-span-6 lg:col-span-7"
        >
          <BentoCard>
            <div className="flex items-start justify-between">
              <div>
                <p
                  className="text-[11px] font-mono font-medium uppercase tracking-[0.16em] text-[var(--lp-accent-text)]"
                >
                  SECURITY PIPELINE
                </p>
                <h3
                  className="mt-1 text-[17px] font-semibold tracking-[-0.015em] text-[var(--lp-text)]"
                >
                  Secrets scrubbed before AI ever sees a byte
                </h3>
              </div>
              <div className="mt-2 flex gap-2">
                <span
                  className="text-xs font-mono text-[var(--lp-text-muted)]"
                >
                  3 secrets redacted
                </span>
              </div>
            </div>

            <div
              className="mt-6 rounded-xl border border-[var(--lp-border)] bg-[var(--lp-terminal)] p-4 font-mono text-xs space-y-2 overflow-x-auto"
            >
              <div className="flex items-start gap-2">
                <span className="text-[10px] font-mono text-[var(--lp-text-muted)]">secret-scrubber.ts</span>
                <span
                  className="rounded-md bg-[var(--lp-accent-soft)] px-2 py-1 text-[var(--lp-accent-text)] text-xs"
                >
                  3 secrets redacted
                </span>
              </div>

              <div className="mt-3 space-y-1">
                {SCRUBBER_LINES.map((line, i) => (
                  <div key={i} className="flex items-center gap-2">
                    <span
                      className="flex-1 text-[10px] font-mono text-[var(--lp-text-muted)] line-through"
                    >
                      {line}
                    </span>
                    <span
                      className="rounded-md bg-[var(--lp-accent-soft)] px-2 py-1 text-[var(--lp-accent-text)] text-xs"
                    >
                      [REDACTED]
                    </span>
                  </div>
                ))}
              </div>
            </div>
          </BentoCard>
        </div>

        {/* ---------- TILE 2: Flakiness & Signature Memory ---------- */}
        <div
          className="bento-tile md:col-span-3 lg:col-span-5"
        >
          <BentoCard>
            <p
              className="text-[11px] font-mono font-medium uppercase tracking-[0.16em] text-[var(--lp-accent-text)]"
            >
              FLAKINESS ENGINE
            </p>
            <h3
              className="mt-1 text-[17px] font-semibold tracking-[-0.015em] text-[var(--lp-text)]"
            >
              Spot flaky tests vs. real regressions
            </h3>
            <p
              className="mt-2 text-sm leading-relaxed text-[var(--lp-text-secondary)]"
            >
              Fingerprints every failure across branches so you know instantly if a
              test is flaking or if your commit broke it.
            </p>

            <div
              className="mt-6 rounded-xl border border-[var(--lp-border)] bg-[var(--lp-elevated)]/70 p-4 space-y-3"
            >
              {/* Row 1: auth-session.spec.ts */}
              <div className="flex items-center gap-3">
                <span
                  className="text-[10px] font-mono font-medium text-[var(--lp-text)]"
                >
                  auth-session.spec.ts
                </span>
                <span
                  className="rounded-full bg-[var(--lp-warn-soft)] px-2.5 py-0.5 text-[var(--lp-warn-text)] text-xs font-medium"
                >
                  Flaky · 4x in 7d
                </span>
                <div
                  className="flex h-2 w-28 items-center gap-1.5"
                >
                  <span
                    className="h-2 w-2 rounded-full bg-green-500"
                  />
                  <span
                    className="h-2 w-2 rounded-full bg-green-500"
                  />
                  <span
                    className="h-2 w-2 rounded-full bg-rose-500"
                  />
                  <span
                    className="h-2 w-2 rounded-full bg-green-500"
                  />
                  <span
                    className="h-2 w-2 rounded-full bg-rose-500"
                  />
                  <span
                    className="h-2 w-2 rounded-full bg-green-500"
                  />
                  <span
                    className="h-2 w-2 rounded-full bg-rose-500"
                  />
                </div>
              </div>

              {/* Row 2: webhook-hmac.test.ts */}
              <div className="flex items-center gap-3">
                <span
                  className="text-[10px] font-mono font-medium text-[var(--lp-text)]"
                >
                  webhook-hmac.test.ts
                </span>
                <span
                  className="rounded-full bg-[var(--lp-warn-soft)] px-2.5 py-0.5 text-[var(--lp-warn-text)] text-xs font-medium"
                >
                  New Regression
                </span>
                <div
                  className="flex h-2 w-28 items-center gap-1.5"
                >
                  <span
                    className="h-2 w-2 rounded-full bg-green-500"
                  />
                  <span
                    className="h-2 w-2 rounded-full bg-green-500"
                  />
                  <span
                    className="h-2 w-2 rounded-full bg-green-500"
                  />
                  <span
                    className="h-2 w-2 rounded-full bg-green-500"
                  />
                  <span
                    className="h-2 w-2 rounded-full bg-green-500"
                  />
                  <span
                    className="h-2 w-2 rounded-full bg-green-500"
                  />
                  <span
                    className="h-2 w-2 rounded-full bg-rose-500"
                  />
                </div>
              </div>
            </div>
          </BentoCard>
        </div>

        {/* ---------- TILE 3: Idempotent GitHub PR Comments ---------- */}
        <div
          className="bento-tile md:col-span-3 lg:col-span-5"
        >
          <BentoCard>
            <p
              className="text-[11px] font-mono font-medium uppercase tracking-[0.16em] text-[var(--lp-accent-text)]"
            >
              GITHUB PR BOT
            </p>
            <h3
              className="mt-1 text-[17px] font-semibold tracking-[-0.015em] text-[var(--lp-text)]"
            >
              One clean PR comment. Zero thread spam.
            </h3>
            <p
              className="mt-2 text-sm leading-relaxed text-[var(--lp-text-secondary)]"
            >
              Posts grounded root causes directly on your pull request and updates
              the same comment in place on every re-run.
            </p>

            <div
              className="mt-6 rounded-xl border border-[var(--lp-border)] bg-[var(--lp-elevated)]/60 overflow-hidden"
            >
              {/* Mini PR header */}
              <div
                className="px-3.5 py-2 border-b border-[var(--lp-border)] flex items-center justify-between text-[11px] font-mono"
              >
                <span>hopper[bot]</span>
                <span>updated 12s ago</span>
              </div>

              {/* Mini PR body */}
              <div className="p-3.5 space-y-2 text-xs">
                <div className="flex items-center gap-2">
                  <span
                    className="rounded bg-[var(--lp-warn-soft)] px-2 py-1 text-[var(--lp-warn-text)] text-xs"
                  >
                    ci / test-backend failed
                  </span>
                  <span className="text-[var(--lp-text-muted)] ml-2">Sig #a8f3c2</span>
                </div>
                <p className="text-[var(--lp-text-secondary)]">
                  Missing env guard in webhook parser (webhooks.ts:84)
                </p>
                <p
                  className="font-mono text-[10px] text-[var(--lp-text-muted)]"
                >
                  0 duplicate comments · fork-safe
                </p>
              </div>
            </div>
          </BentoCard>
        </div>

        {/* ---------- TILE 4: One-Click Copy Fix Prompt & 500k Sandbox ---------- */}
        <div
          className="bento-tile md:col-span-6 lg:col-span-7"
        >
          <BentoCard>
            <p
              className="text-[11px] font-mono font-medium uppercase tracking-[0.16em] text-[var(--lp-accent-text)]"
            >
              AGENT-READY HANDOFF
            </p>
            <h3
              className="mt-1 text-[17px] font-semibold tracking-[-0.015em] text-[var(--lp-text)]"
            >
              Paste straight into Cursor, Claude, or Copilot
            </h3>
            <p
              className="mt-2 text-sm leading-relaxed text-[var(--lp-text-secondary)]"
            >
              Every diagnosis packages root cause, cited log lines, and suggested
              fix into one structured prompt—plus a 500,000-character log sandbox
              to test without GitHub setup.
            </p>

            <div
              className="mt-6 rounded-xl border border-[var(--lp-border)] bg-[var(--lp-terminal)] p-4 text-xs font-mono text-[var(--lp-text-secondary)]"
            >
              {/* Top bar: 3 agent chips + Copy button */}
              <div
                className="flex items-center justify-between gap-3 mb-4"
              >
                <div className="flex gap-2">
                  <span
                    className="rounded-md bg-[var(--lp-accent-soft)] px-2.5 py-1.5 text-[var(--lp-accent-text)] text-xs"
                  >
                    Cursor
                  </span>
                  <span
                    className="rounded-md bg-[var(--lp-accent-soft)] px-2.5 py-1.5 text-[var(--lp-accent-text)] text-xs"
                  >
                    Claude
                  </span>
                  <span
                    className="rounded-md bg-[var(--lp-accent-soft)] px-2.5 py-1.5 text-[var(--lp-accent-text)] text-xs"
                  >
                    Copilot
                  </span>
                </div>

                <button
                  onClick={() =>
                    window.navigator.clipboard.writeText(
                      // Read from preset instead
                      ''
                    )
                  }
                  className="rounded-lg bg-[var(--lp-accent-soft)] text-[var(--lp-accent-text)] px-4 py-2 text-sm font-medium transition-colors duration-200 focus-visible:outline focus-visible:outline-2 focus-visible:outline-[var(--lp-accent)] focus-visible:outline-offset-2"
                  aria-label="Copy fix prompt"
                >
                  Copy Prompt
                </button>
              </div>

              {/* 4 code-block lines */}
              <div>
                <div className="font-mono text-xs leading-relaxed mb-1">
                  Fix CI failure in src/routes/webhooks.ts:84
                </div>
                <div className="font-mono text-xs leading-relaxed mb-1 text-[var(--lp-text-secondary)]">
                  Root cause: rawBody may be undefined before HMAC
                </div>
                <div className="font-mono text-xs leading-relaxed mb-1 text-[var(--lp-text-secondary)]">
                  Evidence: L143 error TS2345 Buffer | undefined
                </div>
                <div className="font-mono text-xs leading-relaxed">
                  Task: Add Buffer guard + unit test for empty body
                </div>
              </div>
            </div>
          </BentoCard>
        </div>

        {/* ---------- TILE 5: Honest AI & Fallback Provenance ---------- */}
        <div
          className="bento-tile md:col-span-3 lg:col-span-4"
        >
          <BentoCard>
            <p
              className="text-[11px] font-mono font-medium uppercase tracking-[0.16em] text-[var(--lp-accent-text)]"
            >
              —
            </p>
            <h3
              className="mt-1 text-[17px] font-semibold tracking-[-0.015em] text-[var(--lp-text)]"
            >
              Honest provenance, never faked
            </h3>
            <p
              className="mt-2 text-sm leading-relaxed text-[var(--lp-text-secondary)]"
            >
              Always tells you whether an answer came from live AI, tenant-scoped
              cache, or deterministic rules.
            </p>

            <div
              className="mt-5 space-y-2 text-xs font-mono"
            >
              {/* 3 stacked horizontal status rows */}
              {SYNC_ROWS.map((row) => (
                <div
                  key={row.repo}
                  className="rounded-lg border border-[var(--lp-border)] bg-[var(--lp-elevated)]/60 px-3 py-2 flex items-center justify-between"
                >
                  <span className="text-[var(--lp-text)]">
                    {row.variant === 'emerald' ? 'Live AI' : row.variant === 'amber' ? 'Heuristic Fallback' : 'Tenant Cache'}
                  </span>
                  <span
                    className={`rounded-full px-2.5 py-1 text-xs font-medium ${
                      row.variant === 'emerald'
                        ? 'text-[var(--lp-accent-text)]'
                        : row.variant === 'amber'
                          ? 'text-[var(--lp-warn-text)]'
                          : 'text-[var(--lp-text-secondary)]'
                    }`}
                  >
                    {row.variant === 'emerald' ? '94% confidence' : row.variant === 'amber' ? 'explicit reason' : 'workspace-scoped'}
                  </span>
                </div>
              ))}
            </div>
          </BentoCard>
        </div>

        {/* ---------- TILE 6: Keyboard-First Cmd + K Navigation ---------- */}
        <div
          className="bento-tile md:col-span-3 lg:col-span-4"
        >
          <BentoCard>
            <p
              className="text-[11px] font-mono font-medium uppercase tracking-[0.16em] text-[var(--lp-accent-text)]"
            >
              —
            </p>
            <h3
              className="mt-1 text-[17px] font-semibold tracking-[-0.015em] text-[var(--lp-text)]"
            >
              Built for keyboard speed
            </h3>
            <p
              className="mt-2 text-sm leading-relaxed text-[var(--lp-text-secondary)]"
            >
              Switch workspaces, jump to failing repos, or paste a CI log in two
              keystrokes.
            </p>

            <div
              className="mt-5 rounded-xl border border-[var(--lp-border)] bg-[var(--lp-elevated)]/70 p-3 font-mono text-xs space-y-1.5"
            >
              <div className="flex items-center gap-2">
                <input
                  type="text"
                  className="flex-1 rounded-md bg-[var(--lp-surface)] border border-[var(--lp-border)] px-3 py-2 text-sm focus-visible:outline focus-visible:outline-2 focus-visible:outline-[var(--lp-accent)]"
                  placeholder="Type a command..."
                />
                <kbd
                  className="rounded-md bg-[var(--lp-accent-soft)] px-2.5 py-1 text-[var(--lp-accent-text)] text-xs font-medium"
                >
                  ⌘K
                </kbd>
              </div>

              <div className="mt-2">
                <span
                  className="rounded-md bg-[var(--lp-accent-soft)] px-2.5 py-1.5 text-[var(--lp-accent-text)] text-xs font-medium"
                >
                  Paste CI log to diagnose
                </span>
                <span
                  className="px-2.5 py-1 text-[var(--lp-text-muted)] text-xs"
                >
                  Switch workspace · acme-eng
                </span>
              </div>
            </div>
          </BentoCard>
        </div>

        {/* ---------- TILE 7: Self-Healing Sync & Guarded Alerts ---------- */}
        <div
          className="bento-tile md:col-span-6 lg:col-span-4"
        >
          <BentoCard>
            <p
              className="text-[11px] font-mono font-medium uppercase tracking-[0.16em] text-[var(--lp-accent-text)]"
            >
              —
            </p>
            <h3
              className="mt-1 text-[17px] font-semibold tracking-[-0.015em] text-[var(--lp-text)]"
            >
              Live sync health & Slack alerts
            </h3>
            <p
              className="mt-2 text-sm leading-relaxed text-[var(--lp-text-secondary)]"
            >
              Automatic token refresh, one-click reconnect on expired grants, and
              SSRF-guarded Slack alerts.
            </p>

            <div
              className="mt-5 space-y-2 text-xs font-mono"
            >
              {SYNC_ROWS.map((row) => (
                <div
                  key={row.repo}
                  className="rounded-lg border border-[var(--lp-border)] bg-[var(--lp-elevated)]/60 px-3 py-2 flex items-center justify-between"
                >
                  <span className="text-[var(--lp-text)]">{row.repo}</span>
                  <span
                    className={`rounded-full px-2.5 py-1 text-xs font-medium ${
                      row.status === 'Synced'
                        ? 'text-[var(--lp-accent-text)]'
                        : row.status === 'Reconnect'
                          ? 'text-[var(--lp-warn-text)]'
                          : 'text-[var(--lp-text-secondary)]'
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

/* Bento tile helper for consistent min-height across varying col-spans */