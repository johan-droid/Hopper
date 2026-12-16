#!/usr/bin/env node
/**
 * Hopper — Production-Parity Local Start
 *
 * Runs the COMPILED application: backend from `backend/dist`, the built frontend
 * from `vite preview`, and the compiled queue worker. Use after `npm run build`.
 */

import * as fs from 'node:fs';
import * as path from 'node:path';
import { REPO_ROOT, BACKEND_DIR, FRONTEND_DIR, PORTS, URLS, TIMEOUTS, LOCAL_RUNTIME_ENV } from './config.mjs';
import { COLORS, printBanner, orchestratorLog } from './logger.mjs';
import { checkPostgresHealth, checkBackendHealth, checkFrontendHealth, waitForCondition } from './health-check.mjs';
import {
  acquireLock,
  releaseLock,
  saveSession,
  clearSession,
  detectPortConflict,
  terminateProcess,
  spawnSupervisedProcess,
} from './process-manager.mjs';

const processes = { backend: null, worker: null, frontend: null };
const componentStates = { backend: 'starting', worker: 'starting', frontend: 'starting' };
const startupAbort = new AbortController();
let shuttingDown = false;

function fail(message) {
  console.error(`${COLORS.red}[FAIL]${COLORS.reset} ${message}`);
  releaseLock();
  clearSession();
  process.exit(1);
}

async function shutdown(exitCode = 0, reason = null) {
  if (shuttingDown) return;
  shuttingDown = true;
  startupAbort.abort();
  if (reason) {
    orchestratorLog(`${reason} received; stopping production-parity stack...`);
  }
  for (const name of ['frontend', 'backend', 'worker']) {
    const proc = processes[name];
    if (!proc) continue;
    componentStates[name] = 'stopping';
    await proc.stop().catch(() => undefined);
    componentStates[name] = 'stopped';
  }
  releaseLock();
  clearSession();
  orchestratorLog('Hopper production-parity stack stopped.', 'success');
  process.exit(exitCode);
}

process.on('SIGINT', () => void shutdown(0, 'SIGINT'));
process.on('SIGTERM', () => void shutdown(0, 'SIGTERM'));

async function main() {
  printBanner();

  const backendEntry = path.join(BACKEND_DIR, 'dist', 'server', 'index.js');
  const workerEntry = path.join(BACKEND_DIR, 'dist', 'workers', 'worker-entry.js');
  const frontendBuildId = path.join(FRONTEND_DIR, '.next', 'BUILD_ID');

  if (!fs.existsSync(backendEntry)) {
    fail(`Compiled backend missing at ${backendEntry}. Run 'npm run build' first.`);
  }
  if (!fs.existsSync(frontendBuildId)) {
    fail(`Compiled frontend missing at ${frontendBuildId}. Run 'npm run build' first.`);
  }

  acquireLock();

  for (const [port, name] of [
    [PORTS.backend, 'Backend'],
    [PORTS.frontend, 'Frontend'],
  ]) {
    const conflict = detectPortConflict(port, name);
    if (!conflict.hasConflict) continue;
    if (conflict.isHopper) {
      orchestratorLog(`Reclaiming port ${port} from stale Hopper ${conflict.component} (PID ${conflict.pid})`);
      await terminateProcess(conflict.pid, { label: `stale ${conflict.component}` });
    } else {
      fail(conflict.error);
    }
  }

  const pg = await checkPostgresHealth(PORTS.postgres);
  if (!pg.healthy) {
    fail(`PostgreSQL is not reachable on port ${PORTS.postgres} (${pg.detail}). Run 'npm run infra:up' first.`);
  }
  console.log(`${COLORS.green}[OK]${COLORS.reset} PostgreSQL healthy (${pg.detail})`);

  const onFatalExit = async ({ name, pid, code, error }) => {
    if (shuttingDown) return;
    componentStates[name] = 'failed';
    orchestratorLog(
      `CRITICAL: ${name} [PID ${pid}] exited unexpectedly (${error ? error.message : `code ${code}`})`,
      'error'
    );
    await shutdown(1, 'CHILD_CRASH');
  };

  componentStates.backend = 'initializing';
  processes.backend = spawnSupervisedProcess({
    name: 'backend',
    command: 'node',
    args: [backendEntry],
    cwd: BACKEND_DIR,
    env: { ...LOCAL_RUNTIME_ENV, NODE_ENV: 'production', PORT: String(PORTS.backend) },
    onFatalExit,
  });

  await waitForCondition(
    () => checkBackendHealth(URLS.backendHealth),
    TIMEOUTS.backendReadyMs,
    500,
    'compiled API',
    startupAbort.signal
  );
  componentStates.backend = 'ready';
  console.log(`${COLORS.green}[OK]${COLORS.reset} Compiled API healthy on ${URLS.backend}`);

  if (fs.existsSync(workerEntry)) {
    componentStates.worker = 'initializing';
    processes.worker = spawnSupervisedProcess({
      name: 'worker',
      command: 'node',
      args: [workerEntry],
      cwd: BACKEND_DIR,
      env: { ...LOCAL_RUNTIME_ENV, NODE_ENV: 'production' },
      onFatalExit,
      readyPattern: /Local durable queue worker started/,
      readyTimeoutMs: TIMEOUTS.workerReadyMs,
    });
    const readyLine = await processes.worker.ready;
    componentStates.worker = 'ready';
    console.log(`${COLORS.green}[OK]${COLORS.reset} Compiled queue worker ready (${readyLine.trim().slice(0, 80)})`);
  } else {
    componentStates.worker = 'stopped';
    console.log(`${COLORS.yellow}[WARN]${COLORS.reset} Compiled worker missing; webhook inline processing only`);
  }

  componentStates.frontend = 'initializing';
  processes.frontend = spawnSupervisedProcess({
    name: 'frontend',
    command: 'npm',
    args: ['--prefix', 'frontend', 'run', 'start', '--', '-p', String(PORTS.frontend)],
    cwd: REPO_ROOT,
    onFatalExit,
  });

  await waitForCondition(
    () => checkFrontendHealth(URLS.frontend),
    TIMEOUTS.frontendReadyMs,
    500,
    'compiled frontend',
    startupAbort.signal
  );
  componentStates.frontend = 'ready';
  console.log(`${COLORS.green}[OK]${COLORS.reset} Compiled frontend at ${URLS.frontend}`);

  saveSession({
    sessionId: `hopper-prod-${Date.now()}`,
    mode: 'production-parity',
    orchestratorPid: process.pid,
    startedAt: new Date().toISOString(),
    processes: {
      backend: { pid: processes.backend?.pid, port: PORTS.backend, state: componentStates.backend },
      worker: { pid: processes.worker?.pid, state: componentStates.worker },
      frontend: { pid: processes.frontend?.pid, port: PORTS.frontend, state: componentStates.frontend },
    },
    urls: {
      frontend: URLS.frontend,
      backend: URLS.backend,
      health: URLS.backendHealth,
      webhookPath: URLS.webhookPath,
    },
  });

  console.log(`\n${COLORS.bold}Production-parity stack running.${COLORS.reset} Ctrl+C to stop.\n`);
}

main().catch((err) => {
  if (!shuttingDown) {
    console.error(`${COLORS.red}[FAIL]${COLORS.reset} ${err.message}`);
    void shutdown(1);
  }
});
