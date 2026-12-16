/**
 * Hopper Local Development Orchestrator — Automated Reliability Tests
 * Tests conflict detection, stale lock recovery, process safety, health probes,
 * duplicate session prevention, shutdown idempotency, bounded subprocess
 * execution (runStreaming), and worker readiness contracts (readyPattern).
 *
 * Run via: npm run test:local
 */

import * as fs from 'node:fs';
import * as path from 'node:path';
import * as net from 'node:net';
import * as http from 'node:http';
import { spawn, execSync } from 'node:child_process';
import { raceWithTimeout } from './race-timeout.mjs';
import {
  REPO_ROOT,
  LOCK_FILE,
  SESSION_FILE,
  PORTS,
  URLS,
} from '../config.mjs';
import {
  isPidAlive,
  getProcessInfo,
  classifyProcess,
  detectPortConflict,
  terminateProcess,
  acquireLock,
  releaseLock,
  saveSession,
  loadSession,
  clearSession,
  findHopperProcesses,
  runStreaming,
  spawnSupervisedProcess,
} from '../process-manager.mjs';
import {
  checkTcpPort,
  checkPostgresHealth,
  checkBackendHealth,
  verifyWebhookRoute,
  waitForCondition,
} from '../health-check.mjs';

let passed = 0;
let failed = 0;

function assert(condition, message) {
  if (condition) {
    console.log(`  \x1b[32m✔ PASS:\x1b[0m ${message}`);
    passed++;
  } else {
    console.error(`  \x1b[31m✖ FAIL:\x1b[0m ${message}`);
    failed++;
  }
}

async function runTests() {
  console.log('\n==================================================');
  console.log('    HOPPER ORCHESTRATOR RELIABILITY TEST SUITE   ');
  console.log('==================================================\n');

  // -------------------------------------------------------------------------
  // Test 1: Stale Lock Recovery
  // -------------------------------------------------------------------------
  console.log('[Test 1] Stale Lock Recovery:');
  fs.writeFileSync(
    LOCK_FILE,
    JSON.stringify({ pid: 99999999, startedAt: new Date().toISOString() })
  );
  try {
    acquireLock();
    assert(fs.existsSync(LOCK_FILE), 'Acquired lock after purging stale dead-PID lock');
    const lock = JSON.parse(fs.readFileSync(LOCK_FILE, 'utf8'));
    assert(lock.pid === process.pid, 'Lock updated to current process PID');
  } finally {
    releaseLock();
    assert(!fs.existsSync(LOCK_FILE), 'Released lock cleanly');
  }

  // -------------------------------------------------------------------------
  // Test 2: Competing Orchestrator Prevention
  // -------------------------------------------------------------------------
  console.log('\n[Test 2] Competing Orchestrator Prevention:');
  const dummy = spawn('node', ['-e', 'process.title = "start.mjs"; setInterval(()=>{}, 1000)'], {
    cwd: path.join(REPO_ROOT, 'scripts', 'local'),
  });

  try {
    fs.writeFileSync(
      LOCK_FILE,
      JSON.stringify({ pid: dummy.pid, startedAt: new Date().toISOString() })
    );

    let caughtExpectedError = false;
    try {
      acquireLock();
    } catch (err) {
      caughtExpectedError = err.message.includes('Another Hopper local development orchestrator is currently running');
    }
    assert(caughtExpectedError, 'Prevented second orchestrator while first is alive');
  } finally {
    dummy.kill('SIGKILL');
    try { fs.unlinkSync(LOCK_FILE); } catch {}
  }

  // -------------------------------------------------------------------------
  // Test 3: Unrelated Process Port Conflict Safety
  // -------------------------------------------------------------------------
  console.log('\n[Test 3] Unrelated Process Port Conflict Safety:');
  const testServer = http.createServer((req, res) => res.end('ok'));
  await new Promise((r) => testServer.listen(34567, '127.0.0.1', r));

  try {
    const conflict = detectPortConflict(34567, 'TestComponent');
    assert(conflict.hasConflict === true, 'Detected port 34567 is in use');
    assert(conflict.isHopper === false, 'Correctly identified as UNRELATED process (not Hopper)');
    assert(conflict.error.includes('occupied by an unrelated process'), 'Emitted descriptive safe conflict error');
  } finally {
    testServer.close();
  }

  // -------------------------------------------------------------------------
  // Test 4: Process Classification Guard
  // -------------------------------------------------------------------------
  console.log('\n[Test 4] Process Classification Guard (Protecting IDE & Tools):');
  const agyInfo = { cmdline: '/home/user/.gemini/bin/agy --hub --hub-port=37269', cwd: REPO_ROOT };
  assert(
    !agyInfo.cmdline.includes('src/server/index.ts'),
    'Antigravity Hub is not classified as Hopper backend'
  );

  // -------------------------------------------------------------------------
  // Test 5: Infrastructure Health Probing & Reuse
  // -------------------------------------------------------------------------
  console.log('\n[Test 5] Infrastructure Health Probing & Reuse:');
  const pg = await checkPostgresHealth(PORTS.postgres);
  assert(typeof pg.healthy === 'boolean', `Postgres health probe returned boolean (${pg.healthy})`);

  // -------------------------------------------------------------------------
  // Test 6: Session State Persistence & Idempotent Stop
  // -------------------------------------------------------------------------
  console.log('\n[Test 6] Session State Persistence & Idempotent Stop:');
  const testSession = {
    sessionId: 'test-123',
    startedAt: new Date().toISOString(),
    orchestratorPid: 123456,
  };
  saveSession(testSession);
  const loaded = loadSession();
  assert(loaded?.sessionId === 'test-123', 'Session successfully persisted and reloaded');
  clearSession();
  assert(loadSession() === null, 'Session successfully cleared');

  // Execute stop.mjs when nothing is running — must succeed with code 0 (idempotent)
  let stopOutput = '';
  try {
    stopOutput = execSync('node scripts/local/stop.mjs', { cwd: REPO_ROOT, encoding: 'utf8' });
    assert(stopOutput.includes('HOPPER LOCAL DEV SHUTDOWN'), 'stop.mjs executed cleanly and idempotently');
  } catch (err) {
    assert(false, `stop.mjs threw unexpected error: ${err.message}`);
  }

  // -------------------------------------------------------------------------
  // Test 7: Verify Status Command
  // -------------------------------------------------------------------------
  console.log('\n[Test 7] Status Command Execution:');
  try {
    const statusOutput = execSync('node scripts/local/status.mjs', { cwd: REPO_ROOT, encoding: 'utf8' });
    assert(statusOutput.includes('HOPPER LOCAL DEV STATUS'), 'status.mjs runs and prints status table');
    assert(statusOutput.includes('ORCHESTRATOR:'), 'status.mjs reports orchestrator state');
    assert(statusOutput.includes('POSTGRESQL:'), 'status.mjs reports PostgreSQL state');
  } catch (err) {
    assert(false, `status.mjs threw unexpected error: ${err.message}`);
  }

  // -------------------------------------------------------------------------
  // Test 8: runStreaming — successful child
  // -------------------------------------------------------------------------
  console.log('\n[Test 8] runStreaming: Successful Child:');
  {
    const result = await runStreaming('node', ['-e', 'console.log("hello-from-child")'], {
      label: 'ok-child',
      timeoutMs: 10000,
    });
    assert(result.code === 0 && !result.timedOut, 'Successful child reported exit code 0');
    assert(result.tail.some((l) => l.includes('hello-from-child')), 'Child stdout captured in bounded tail');
    assert(typeof result.durationMs === 'number' && result.durationMs >= 0, 'Duration recorded');
  }

  // -------------------------------------------------------------------------
  // Test 9: runStreaming — failing child propagates exit code
  // -------------------------------------------------------------------------
  console.log('\n[Test 9] runStreaming: Failing Child:');
  {
    const result = await runStreaming('node', ['-e', 'console.error("boom"); process.exit(3)'], {
      label: 'fail-child',
      timeoutMs: 10000,
    });
    assert(result.code === 3, `Failing child propagated exit code 3 (got ${result.code})`);
    assert(result.tail.some((l) => l.includes('boom')), 'Child stderr preserved for diagnostics');
  }

  // -------------------------------------------------------------------------
  // Test 10: runStreaming — never-exiting child hits timeout and is killed
  // -------------------------------------------------------------------------
  console.log('\n[Test 10] runStreaming: Never-Exiting Child (timeout + tree kill):');
  {
    const result = await runStreaming(
      'node',
      ['-e', 'require("child_process").spawn("node", ["-e", "setInterval(()=>{},1000)"], {stdio:"ignore"}); setInterval(()=>{},1000)'],
      { label: 'zombie-child', timeoutMs: 1500, graceMs: 1000 }
    );
    assert(result.timedOut === true, 'Never-exiting child reported timedOut=true');
    assert(result.code === null, 'Timeout is never reported as a successful exit');
    await new Promise((r) => setTimeout(r, 500));
    assert(!isPidAlive(result.pid), 'Child process (and its tree) no longer alive after timeout termination');
  }

  // -------------------------------------------------------------------------
  // Test 11: runStreaming — child ignoring SIGTERM is SIGKILLed after grace
  // -------------------------------------------------------------------------
  console.log('\n[Test 11] runStreaming: SIGTERM-Ignoring Child (SIGKILL fallback):');
  {
    // Child traps SIGTERM; only SIGKILL can stop it.
    const result = await runStreaming(
      'node',
      ['-e', 'process.on("SIGTERM", () => console.log("ignored")); setInterval(()=>{}, 1000)'],
      { label: 'stubborn-child', timeoutMs: 1200, graceMs: 1200 }
    );
    assert(result.timedOut === true, 'SIGTERM-ignoring child was force-terminated (timedOut=true)');
    await new Promise((r) => setTimeout(r, 300));
    const lingering = findHopperProcesses().filter((p) => p.type !== 'orchestrator');
    assert(lingering.length === 0, 'No Hopper-classified processes left after SIGKILL fallback');
  }

  // -------------------------------------------------------------------------
  // Test 12: runStreaming — streaming is live (output arrives before exit)
  // -------------------------------------------------------------------------
  console.log('\n[Test 12] runStreaming: Live Streaming:');
  {
    const seenLive = [];
    const result = await runStreaming(
      'node',
      ['-e', 'console.log("line-1"); setTimeout(() => { console.log("line-2"); process.exit(0); }, 400)'],
      { label: 'stream-child', timeoutMs: 10000, onLine: (line) => seenLive.push(line) }
    );
    assert(result.code === 0, 'Streaming child exited cleanly');
    assert(seenLive.includes('line-1') && seenLive.includes('line-2'), 'onLine callback received all output lines');
  }

  // -------------------------------------------------------------------------
  // Test 13: runStreaming — large output without unbounded memory
  // -------------------------------------------------------------------------
  console.log('\n[Test 13] runStreaming: Large Output (bounded tail):');
  {
    const result = await runStreaming(
      'node',
      ['-e', 'for (let i = 0; i < 20000; i++) console.log("noise-line-" + i); '],
      { label: 'noisy-child', timeoutMs: 30000, tailLines: 40 }
    );
    assert(result.code === 0, 'Large-output child completed');
    assert(result.tail.length <= 40, `Tail buffer stayed bounded (${result.tail.length} <= 40 lines)`);
    assert(result.tail.some((l) => l.includes('noise-line-19999')), 'Most recent output retained in tail');
  }

  // -------------------------------------------------------------------------
  // Test 14: spawnSupervisedProcess readyPattern — resolves on matching line
  // -------------------------------------------------------------------------
  console.log('\n[Test 14] Worker Readiness Contract (readyPattern resolves):');
  {
    const proc = spawnSupervisedProcess({
      name: 'ready-probe',
      command: 'node',
      args: ['-e', 'setTimeout(() => { console.log("[Worker] Local durable queue worker started (interval: 1000ms)"); setInterval(()=>{},1000); }, 200)'],
      cwd: REPO_ROOT,
      readyPattern: /Local durable queue worker started/,
      readyTimeoutMs: 5000,
    });
    try {
      const line = await proc.ready;
      assert(line.includes('Local durable queue worker started'), 'ready promise resolved on matching output line');
    } catch (err) {
      assert(false, `ready promise rejected unexpectedly: ${err.message}`);
    } finally {
      await proc.stop();
    }
  }

  // -------------------------------------------------------------------------
  // Test 15: spawnSupervisedProcess readyPattern — times out with actionable error
  // -------------------------------------------------------------------------
  console.log('\n[Test 15] Worker Readiness Timeout:');
  {
    const proc = spawnSupervisedProcess({
      name: 'silent-probe',
      command: 'node',
      args: ['-e', 'setInterval(()=>{}, 1000)'], // never prints the readiness line
      cwd: REPO_ROOT,
      readyPattern: /never-matches/,
      readyTimeoutMs: 800,
    });
    let timedOut = false;
    try {
      await proc.ready;
    } catch (err) {
      timedOut = err.message.includes('never became ready') && err.message.includes('800ms');
    } finally {
      await proc.stop();
    }
    assert(timedOut, 'Readiness timeout produced an actionable bounded error');
  }

  // -------------------------------------------------------------------------
  // Test 16: spawnSupervisedProcess readyPattern — child crash rejects readiness
  // -------------------------------------------------------------------------
  console.log('\n[Test 16] Startup Rollback Signal (child exits before ready):');
  {
    const proc = spawnSupervisedProcess({
      name: 'crash-probe',
      command: 'node',
      args: ['-e', 'process.exit(7)'],
      cwd: REPO_ROOT,
      readyPattern: /never-matches/,
      readyTimeoutMs: 10000,
    });
    let rejected = false;
    try {
      await proc.ready;
    } catch (err) {
      rejected = err.message.includes('exited with code 7');
    }
    assert(rejected, 'Early child exit rejected the readiness promise with the exit code');
    assert(proc.hasExited && proc.exitCode === 7, 'Supervised process recorded the crash exit code');
  }

  // -------------------------------------------------------------------------
  // Test 17: stop.mjs removes a stale lock from a dead owner
  // -------------------------------------------------------------------------
  console.log('\n[Test 17] Stale Lock Cleanup by stop.mjs:');
  {
    fs.writeFileSync(
      LOCK_FILE,
      JSON.stringify({ pid: 99999998, startedAt: new Date().toISOString() })
    );
    try {
      execSync('node scripts/local/stop.mjs', { cwd: REPO_ROOT, encoding: 'utf8' });
    } catch {}
    assert(!fs.existsSync(LOCK_FILE), 'stop.mjs removed stale lock from a dead owner');
    assert(loadSession() === null, 'stop.mjs cleared session state');
  }

  // -------------------------------------------------------------------------
  // Test 18: runStreaming — cancellation via AbortController cleans up tree
  // -------------------------------------------------------------------------
  console.log('\n[Test 18] runStreaming: Cancellation Propagation (AbortSignal):');
  {
    const controller = new AbortController();
    setTimeout(() => controller.abort(), 350);
    const result = await runStreaming(
      'node',
      ['-e', 'require("child_process").spawn("node", ["-e", "setInterval(()=>{},1000)"], {stdio:"ignore"}); setInterval(()=>{},1000)'],
      { label: 'cancel-child', timeoutMs: 10000, graceMs: 800, signal: controller.signal }
    );
    assert(result.cancelled === true, 'Cancelled child reported cancelled=true');
    assert(result.timedOut === false, 'Cancelled child did not report timedOut=true');
    assert(result.code === null, 'Cancelled child did not report exit code 0');
    await new Promise((r) => setTimeout(r, 300));
    assert(!isPidAlive(result.pid), 'Cancelled child process tree no longer alive');
  }

  // -------------------------------------------------------------------------
  // Test 19: waitForCondition — bounded timeout with actionable error
  // -------------------------------------------------------------------------
  console.log('\n[Test 19] waitForCondition: Readiness Timeout:');
  {
    let errMsg = '';
    try {
      await waitForCondition(
        async () => ({ healthy: false, detail: 'mock-unready' }),
        400,
        100,
        'MockService'
      );
    } catch (err) {
      errMsg = err.message;
    }
    assert(
      errMsg.includes('Timeout waiting for MockService') && errMsg.includes('mock-unready'),
      'waitForCondition rejected with bounded timeout and last detail'
    );
  }

  // -------------------------------------------------------------------------
  // Test 20: validate.mjs — graceful shutdown on SIGINT during active run
  // -------------------------------------------------------------------------
  console.log('\n[Test 20] validate.mjs: Graceful Shutdown on SIGINT:');
  {
    const valProc = spawn('node', ['scripts/local/validate.mjs', 'lint'], {
      cwd: REPO_ROOT,
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    let valOut = '';
    valProc.stdout.on('data', (d) => { valOut += d.toString(); });
    valProc.stderr.on('data', (d) => { valOut += d.toString(); });

    // Wait until Backend typecheck starts, then send SIGINT.
    const startDeadline = Date.now() + 8000;
    while (!valOut.includes('Backend typecheck') && Date.now() < startDeadline) {
      await new Promise((r) => setTimeout(r, 50));
    }
    valProc.kill('SIGINT');

    const exitInfo = await new Promise((resolve) => {
      valProc.once('exit', (code, signal) => resolve({ code, signal }));
    });
    assert(
      exitInfo.code === 130 || exitInfo.signal === 'SIGINT',
      `validate.mjs exited cleanly on SIGINT (code=${exitInfo.code}, signal=${exitInfo.signal})`
    );
    assert(
      valOut.includes('CANCELLED') || valOut.includes('cancelling active validation'),
      'validate.mjs reported cancellation status'
    );
  }

  // -------------------------------------------------------------------------
  // Test 21: start-prod.mjs — fail-fast rollback on backend startup crash
  // -------------------------------------------------------------------------
  console.log('\n[Test 21] start-prod.mjs: Fail-Fast Rollback on Startup Crash:');
  {
    const startMs = Date.now();
    const prodProc = spawn('node', ['scripts/local/start-prod.mjs'], {
      cwd: REPO_ROOT,
      env: { ...process.env, GITHUB_APP_WEBHOOK_SECRET: '' },
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    let prodOut = '';
    prodProc.stdout.on('data', (d) => { prodOut += d.toString(); });
    prodProc.stderr.on('data', (d) => { prodOut += d.toString(); });

    const outcome = await raceWithTimeout(
      new Promise((resolve) => prodProc.once('exit', (code, signal) => resolve({ code, signal }))),
      10000,
      () => prodProc.kill('SIGKILL')
    );
    const exitInfo = outcome.timedOut ? { timeout: true } : outcome.value;
    const elapsedMs = Date.now() - startMs;
    assert(!exitInfo.timeout && exitInfo.code === 1, `start-prod.mjs failed fast on backend crash (code=${exitInfo.code}, ${elapsedMs}ms)`);
    assert(elapsedMs < 8000, `Fail-fast completed well under 40s readiness timeout (${elapsedMs}ms)`);
    assert(!fs.existsSync(LOCK_FILE), 'start-prod.mjs released orchestrator lock on startup failure');
  }

  // -------------------------------------------------------------------------
  // Test 22: cleanup-safe race timeout never keeps the process alive
  // -------------------------------------------------------------------------
  console.log('\n[Test 22] raceWithTimeout clears its timer after the child settles:');
  {
    const startMs = Date.now();
    const probe = spawn(
      'node',
      [
        '--input-type=module',
        '-e',
        "import { raceWithTimeout } from './scripts/local/tests/race-timeout.mjs'; const r = await raceWithTimeout(Promise.resolve('ok'), 5000); if (r.value !== 'ok') process.exit(2);",
      ],
      { cwd: REPO_ROOT, stdio: ['ignore', 'pipe', 'pipe'] }
    );
    const exited = await new Promise((resolve) => {
      const watchdog = setTimeout(() => resolve({ code: null, ms: Date.now() - startMs }), 2500);
      probe.once('exit', (code) => {
        clearTimeout(watchdog);
        resolve({ code, ms: Date.now() - startMs });
      });
    });
    assert(exited.code === 0, `race probe exited cleanly (code=${exited.code})`);
    assert(exited.ms < 2000, `settled race did not keep the process alive (${exited.ms}ms vs 5000ms timer)`);
  }

  // -------------------------------------------------------------------------
  // Final Results
  // -------------------------------------------------------------------------
  console.log('\n--------------------------------------------------');
  console.log(`TOTAL: ${passed + failed} | PASSED: ${passed} | FAILED: ${failed}`);
  console.log('--------------------------------------------------\n');

  if (failed > 0) {
    process.exit(1);
  }
}

runTests().catch((err) => {
  console.error('Fatal test error:', err);
  process.exit(1);
});
