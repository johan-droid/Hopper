#!/usr/bin/env node
/**
 * Hopper — Phase-Aware Validation Runner
 *
 * Replaces silent chained npm scripts (`npm --prefix backend run lint && ...`)
 * with an observable, bounded, supervised execution ladder:
 *
 *   HOPPER VALIDATION
 *   [1/2] Backend typecheck …… started 20:31:02
 *   [backend] (live tsc output, streamed)
 *   [1/2] Backend typecheck …… ok (4.1s)
 *   [2/2] Frontend typecheck …… ok (6.6s)
 *
 * Guarantees:
 * - Explicit phase labels with start time and elapsed duration.
 * - Child stdout/stderr are streamed live; compiler output is never swallowed.
 * - Every phase has a hard timeout (SIGTERM → grace → SIGKILL on the process
 *   tree; unrelated processes are never touched).
 * - Fail-fast: a failed backend phase is never hidden by a later success, and
 *   the original exit code is propagated (124 on timeout, matching GNU
 *   `timeout` convention).
 * - Success is only reported after the child process has actually exited.
 *
 * Usage:
 *   node scripts/local/validate.mjs lint        # backend + frontend typecheck
 *   node scripts/local/validate.mjs build       # backend + frontend builds
 *   node scripts/local/validate.mjs verify      # full ladder (lint+test+build)
 *   node scripts/local/validate.mjs lint --parallel   # bounded concurrency 2
 */

import { REPO_ROOT, TIMEOUTS } from './config.mjs';
import { runStreaming } from './process-manager.mjs';
import { COLORS } from './logger.mjs';

const PHASES = {
  lint: [
    { id: 'backend-typecheck', label: 'Backend typecheck', command: 'npm', args: ['--prefix', 'backend', 'run', 'lint'] },
    { id: 'frontend-typecheck', label: 'Frontend typecheck', command: 'npm', args: ['--prefix', 'frontend', 'run', 'lint'] },
  ],
  build: [
    { id: 'backend-build', label: 'Backend build', command: 'npm', args: ['--prefix', 'backend', 'run', 'build'] },
    { id: 'frontend-build', label: 'Frontend build', command: 'npm', args: ['--prefix', 'frontend', 'run', 'build'] },
  ],
  test: [
    { id: 'backend-tests', label: 'Backend tests', command: 'npm', args: ['--prefix', 'backend', 'run', 'test'] },
    { id: 'frontend-tests', label: 'Frontend tests', command: 'npm', args: ['--prefix', 'frontend', 'run', 'test'] },
  ],
};
PHASES.typecheck = PHASES.lint;
PHASES.verify = [...PHASES.lint, ...PHASES.test, ...PHASES.build];

function formatSeconds(ms) {
  return `${(ms / 1000).toFixed(1)}s`;
}

function formatClock(ms) {
  return new Date(ms).toTimeString().slice(0, 8);
}

async function runPhase(phase, index, total, { timeoutMs, warnAfterMs }) {
  const startedAt = Date.now();
  console.log(
    `\n${COLORS.bold}[${index + 1}/${total}]${COLORS.reset} ${phase.label} ${COLORS.gray}… started ${formatClock(startedAt)}${COLORS.reset}`
  );

  const result = await runStreaming(phase.command, phase.args, {
    label: phase.id,
    cwd: REPO_ROOT,
    timeoutMs,
    warnAfterMs,
  });

  const elapsed = formatSeconds(result.durationMs);
  if (result.timedOut) {
    console.error(
      `${COLORS.red}[FAIL]${COLORS.reset} ${phase.label} — TIMED OUT after ${formatSeconds(timeoutMs)} (process tree terminated; exit code 124)`
    );
    if (result.tail.length) {
      console.error(`${COLORS.gray}Last output before timeout:${COLORS.reset}`);
      for (const line of result.tail.slice(-10)) console.error(`  ${COLORS.gray}${line}${COLORS.reset}`);
    }
    return { phase, ok: false, exitCode: 124, timedOut: true, durationMs: result.durationMs };
  }

  if (result.code === 0) {
    console.log(`${COLORS.green}[OK]${COLORS.reset} ${phase.label} — ok (${elapsed})`);
    return { phase, ok: true, exitCode: 0, durationMs: result.durationMs };
  }

  const reason = result.spawnError
    ? `failed to start: ${result.spawnError.message}`
    : `exit code ${result.code}${result.signal ? ` (signal ${result.signal})` : ''}`;
  console.error(`${COLORS.red}[FAIL]${COLORS.reset} ${phase.label} — FAILED (${reason}, ${elapsed})`);
  return { phase, ok: false, exitCode: result.code ?? 1, durationMs: result.durationMs };
}

async function runSequential(phases, options) {
  const results = [];
  for (let i = 0; i < phases.length; i++) {
    const result = await runPhase(phases[i], i, phases.length, options);
    results.push(result);
    if (!result.ok) break; // fail fast — never hide a backend failure behind a frontend success
  }
  return results;
}

async function runParallel(phases, options, concurrency = 2) {
  // Bounded-concurrency pool. Only used with --parallel: independent typecheck
  // phases run together, results are reported in completion order, and a
  // failure does not cancel already-running siblings (they finish and report).
  const results = new Array(phases.length).fill(null);
  let nextIndex = 0;
  let failed = false;

  async function worker() {
    while (nextIndex < phases.length) {
      const index = nextIndex++;
      const result = await runPhase(phases[index], index, phases.length, options);
      results[index] = result;
      if (!result.ok) failed = true;
    }
  }

  await Promise.all(Array.from({ length: Math.min(concurrency, phases.length) }, worker));
  // On failure in parallel mode, mark not-yet-run trailing phases as skipped
  // so the summary is complete and honest.
  return results.map((r) =>
    r ?? { phase: { label: 'phase' }, ok: false, exitCode: 1, skipped: true }
  );
}

function printSummary(results, wallMs, parallel) {
  console.log(`\n${COLORS.bold}HOPPER VALIDATION SUMMARY${COLORS.reset} ${COLORS.gray}(${parallel ? 'parallel' : 'sequential'}, wall ${formatSeconds(wallMs)})${COLORS.reset}`);
  for (const r of results) {
    const status = r.skipped
      ? `${COLORS.yellow}SKIPPED${COLORS.reset}`
      : r.ok
        ? `${COLORS.green}ok${COLORS.reset}`
        : `${COLORS.red}FAILED${COLORS.reset} (exit ${r.exitCode})`;
    const time = r.durationMs != null ? ` — ${formatSeconds(r.durationMs)}` : '';
    console.log(`  ${r.phase.label.padEnd(22)} ${status}${time}`);
  }
}

async function main() {
  const argv = process.argv.slice(2);
  const parallel = argv.includes('--parallel');
  const suiteName = argv.find((a) => !a.startsWith('--'));
  const phases = PHASES[suiteName];

  if (!phases) {
    console.error(`Unknown validation suite: '${suiteName ?? ''}'. Available: ${Object.keys(PHASES).join(', ')}`);
    process.exit(2);
  }

  const options = {
    timeoutMs: TIMEOUTS.validationTimeoutMs,
    warnAfterMs: TIMEOUTS.validationWarnAfterMs,
  };

  console.log(`${COLORS.bold}HOPPER VALIDATION${COLORS.reset} — suite: ${suiteName} (${phases.length} phase${phases.length > 1 ? 's' : ''}, per-phase timeout ${Math.round(options.timeoutMs / 1000)}s)`);

  const wallStart = Date.now();
  const results = parallel ? await runParallel(phases, options) : await runSequential(phases, options);
  const wallMs = Date.now() - wallStart;

  printSummary(results, wallMs, parallel);

  const failed = results.find((r) => !r.ok);
  if (failed) {
    process.exit(failed.timedOut ? 124 : failed.exitCode || 1);
  }
  process.exit(0);
}

main().catch((err) => {
  console.error(`Validation runner crashed: ${err.message}`);
  process.exit(1);
});
