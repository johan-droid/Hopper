#!/usr/bin/env node
/**
 * Hopper — Single-Command Local Development Orchestrator
 *
 * `npm run dev` starts PostgreSQL (Docker), migrations, the API, the durable
 * queue worker and the Vite frontend, with dependency readiness gates and
 * safe cleanup. No Cloudflare account, Wrangler or cloudflared is required.
 */

import * as fs from 'node:fs';
import * as path from 'node:path';
import {
  REPO_ROOT,
  BACKEND_DIR,
  FRONTEND_DIR,
  PORTS,
  URLS,
  TIMEOUTS,
  LOCAL_RUNTIME_ENV,
} from './config.mjs';
import {
  printBanner,
  printStep,
  printStepSuccess,
  printStepWarning,
  printStepFailed,
  printDashboard,
  orchestratorLog,
} from './logger.mjs';
import {
  checkPostgresHealth,
  checkBackendHealth,
  verifyWebhookRoute,
  checkFrontendHealth,
  waitForCondition,
} from './health-check.mjs';
import {
  acquireLock,
  releaseLock,
  saveSession,
  clearSession,
  findHopperProcesses,
  detectPortConflict,
  terminateProcess,
  spawnSupervisedProcess,
  runStreaming,
} from './process-manager.mjs';
import { reclaimStalePostgresContainer } from './infra.mjs';

const TOTAL_STEPS = 8;
let isShuttingDown = false;

const activeProcesses = { backend: null, worker: null, frontend: null };
const infrastructureState = { postgresManaged: false };

/**
 * Component lifecycle states, reported in the summary dashboard and the
 * session file. States: starting → ready | degraded | failed → stopping → stopped.
 */
const componentStates = { backend: 'starting', worker: 'starting', frontend: 'starting' };
function setComponentState(name, state) {
  componentStates[name] = state;
}

async function gracefulShutdown(signal = 'SIGINT', exitCode = 0) {
  if (isShuttingDown) return;
  isShuttingDown = true;

  console.log(`\n\n[orchestrator] ${signal} received; stopping Hopper local dev...`);

  for (const name of ['frontend', 'backend', 'worker']) {
    setComponentState(name, 'stopping');
    const proc = activeProcesses[name];
    if (!proc) continue;
    try {
      orchestratorLog(`Stopping ${name}...`);
      await proc.stop();
      setComponentState(name, 'stopped');
    } catch (err) {
      orchestratorLog(`${name} shutdown warning: ${err.message}`, 'warn');
      setComponentState(name, 'failed');
    }
  }

  if (infrastructureState.postgresManaged) {
    orchestratorLog('PostgreSQL container and data volume preserved for the next session.');
  }

  releaseLock();
  clearSession();
  orchestratorLog('Hopper local development environment stopped.', 'success');
  process.exit(exitCode);
}

process.on('SIGINT', () => gracefulShutdown('SIGINT'));
process.on('SIGTERM', () => gracefulShutdown('SIGTERM'));

function ensureEnvFile(dir, label) {
  const envPath = path.join(dir, '.env');
  const examplePath = path.join(dir, '.env.example');
  if (!fs.existsSync(envPath) && fs.existsSync(examplePath)) {
    fs.copyFileSync(examplePath, envPath);
    orchestratorLog(`Created ${label}/.env from ${label}/.env.example`);
  }
}

async function main() {
  printBanner();
  const statusList = [];

  // ---------------------------------------------------------------- 1. prereqs
  printStep(1, TOTAL_STEPS, 'Checking prerequisites');

  const nodeMajor = parseInt(process.version.slice(1).split('.')[0], 10);
  if (nodeMajor < 20) {
    printStepFailed(`Node.js 20+ required. Current: ${process.version}`);
    process.exit(1);
  }

  let hasDocker = false;
  const dockerCheck = await runStreaming('docker', ['--version'], {
    label: 'docker-check',
    timeoutMs: 10000,
    onLine: () => {},
  });
  const composeCheck =
    dockerCheck.code === 0
      ? await runStreaming('docker', ['compose', 'version'], {
          label: 'compose-check',
          timeoutMs: 10000,
          onLine: () => {},
        })
      : { code: 1 };
  if (dockerCheck.code === 0 && composeCheck.code === 0) {
    hasDocker = true;
  } else {
    printStepFailed('Docker + Docker Compose are required for local PostgreSQL.');
    process.exit(1);
  }

  ensureEnvFile(BACKEND_DIR, 'backend');
  ensureEnvFile(FRONTEND_DIR, 'frontend');

  if (!fs.existsSync(path.join(REPO_ROOT, 'node_modules'))) {
    printStepFailed("Dependencies are missing. Run 'npm install' first.");
    process.exit(1);
  }

  try {
    acquireLock();
  } catch (err) {
    printStepFailed(err.message);
    process.exit(1);
  }

  printStepSuccess(`Node ${process.version}, Docker ${hasDocker ? 'ready' : 'missing'}, lock acquired`);
  statusList.push({ name: 'Environment', status: 'ok', detail: `Node ${process.version}` });

  // ------------------------------------------------------- 2. port conflicts
  printStep(2, TOTAL_STEPS, 'Inspecting ports and stale processes');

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
      printStepFailed(conflict.error);
      releaseLock();
      process.exit(1);
    }
  }

  for (const proc of findHopperProcesses()) {
    if (['worker', 'backend', 'frontend'].includes(proc.type)) {
      orchestratorLog(`Terminating orphaned ${proc.type} (PID ${proc.pid})`);
      await terminateProcess(proc.pid, { label: `orphaned ${proc.type}` });
    }
  }

  const pgConflict = detectPortConflict(PORTS.postgres, 'PostgreSQL');
  if (pgConflict.hasConflict && !pgConflict.isHopper) {
    orchestratorLog(
      `Port ${PORTS.postgres} is already in use (PID ${pgConflict.pid}); reusing that PostgreSQL instance.`,
      'warn'
    );
  }

  printStepSuccess(`Ports ${PORTS.backend} and ${PORTS.frontend} available`);
  statusList.push({ name: 'Ports', status: 'ok', detail: `${PORTS.backend}, ${PORTS.frontend}` });

  // ----------------------------------------------------------- 3. PostgreSQL
  printStep(3, TOTAL_STEPS, 'Starting PostgreSQL + pgvector');

  let pgHealth = await checkPostgresHealth(PORTS.postgres);
  if (!pgHealth.healthy) {
    orchestratorLog('Starting hopper-postgres via docker compose (output streamed live)...');
    try {
      reclaimStalePostgresContainer();
      const result = await runStreaming('docker', ['compose', 'up', '-d', 'hopper-postgres'], {
        label: 'docker-compose',
        timeoutMs: TIMEOUTS.infraReadyMs,
      });
      if (result.code !== 0) {
        throw new Error(
          `docker compose up failed (exit ${result.code}${result.timedOut ? ', timed out' : ''}): ${(result.tail.slice(-3).join(' | ') || 'no output').slice(0, 400)}`
        );
      }
      infrastructureState.postgresManaged = true;
    } catch (err) {
      printStepFailed(`docker compose failed: ${err.message}`);
      releaseLock();
      process.exit(1);
    }
  } else {
    orchestratorLog('Reusing the already-running PostgreSQL instance.');
  }

  try {
    await waitForCondition(
      () => checkPostgresHealth(PORTS.postgres),
      TIMEOUTS.infraReadyMs,
      500,
      'PostgreSQL'
    );
    printStepSuccess(`PostgreSQL healthy on port ${PORTS.postgres}`);
    statusList.push({ name: 'PostgreSQL', status: 'ok', detail: `port ${PORTS.postgres}` });
  } catch (err) {
    printStepFailed(err.message);
    releaseLock();
    process.exit(1);
  }

  // ------------------------------------------------------------ 4. migrations
  printStep(4, TOTAL_STEPS, 'Applying database migrations (streamed, bounded)');
  {
    const migrateStart = Date.now();
    const result = await runStreaming('npm', ['--prefix', 'backend', 'run', 'migrate'], {
      label: 'migrate',
      timeoutMs: TIMEOUTS.migrationTimeoutMs,
    });
    if (result.timedOut) {
      printStepFailed(`Migrations timed out after ${TIMEOUTS.migrationTimeoutMs}ms — process tree terminated (exit 124).`);
      await gracefulShutdown('MIGRATION_TIMEOUT', 1);
    } else if (result.code !== 0) {
      const tail = result.tail.slice(-5).join('\n  ');
      printStepFailed(`Migration failed (exit ${result.code}):\n  ${tail.slice(0, 600)}`);
      await gracefulShutdown('MIGRATION_FAILURE', 1);
    } else {
      const summary = result.tail.filter(Boolean).slice(-1)[0] || 'applied';
      printStepSuccess(`${summary.slice(0, 140)} (${((Date.now() - migrateStart) / 1000).toFixed(1)}s)`);
      statusList.push({ name: 'Migrations', status: 'ok', detail: 'up to date' });
    }
  }

  const onChildFatal = async ({ name, pid, code, error }) => {
    if (isShuttingDown) return;
    setComponentState(name, 'failed');
    orchestratorLog(`CRITICAL: ${name} [PID ${pid}] exited unexpectedly (code ${code})`, 'error');
    if (error) orchestratorLog(error.message, 'error');
    await gracefulShutdown('CHILD_CRASH', 1);
  };

  // -------------------------------------------------------------- 5. backend
  printStep(5, TOTAL_STEPS, 'Starting API server');
  activeProcesses.backend = spawnSupervisedProcess({
    name: 'backend',
    command: 'npm',
    args: ['--prefix', 'backend', 'run', 'dev'],
    cwd: REPO_ROOT,
    env: LOCAL_RUNTIME_ENV,
    onFatalExit: onChildFatal,
  });
  setComponentState('backend', 'initializing');

  try {
    const health = await waitForCondition(
      () => checkBackendHealth(URLS.backendHealth),
      TIMEOUTS.backendReadyMs,
      500,
      'Backend API'
    );
    setComponentState('backend', 'ready');
    printStepSuccess(`API healthy (${health.detail})`);
    statusList.push({ name: 'API', status: 'ok', detail: `port ${PORTS.backend}` });
  } catch (err) {
    setComponentState('backend', 'failed');
    printStepFailed(err.message);
    await gracefulShutdown('BACKEND_INIT_FAILURE', 1);
  }

  const webhook = await verifyWebhookRoute(URLS.backend, URLS.webhookPath);
  if (!webhook.verified) {
    printStepWarning(`Webhook route probe: ${webhook.detail}`);
  }

  // --------------------------------------------------------------- 6. worker
  printStep(6, TOTAL_STEPS, 'Starting durable queue worker (readiness-gated)');
  activeProcesses.worker = spawnSupervisedProcess({
    name: 'worker',
    command: 'npm',
    args: ['--prefix', 'backend', 'run', 'worker'],
    cwd: REPO_ROOT,
    env: LOCAL_RUNTIME_ENV,
    onFatalExit: onChildFatal,
    // Real readiness contract: the worker logs this line once startWorkers()
    // has begun draining the PostgreSQL outbox — not a fixed sleep.
    readyPattern: /Local durable queue worker started/,
    readyTimeoutMs: TIMEOUTS.workerReadyMs,
  });
  setComponentState('worker', 'initializing');

  try {
    const readyLine = await activeProcesses.worker.ready;
    setComponentState('worker', 'ready');
    printStepSuccess(`Worker ready and draining the PostgreSQL job queue (${readyLine.trim().slice(0, 100)})`);
    statusList.push({ name: 'Queue worker', status: 'ok', detail: 'postgres outbox' });
  } catch (err) {
    setComponentState('worker', 'failed');
    printStepFailed(err.message);
    await gracefulShutdown('WORKER_INIT_FAILURE', 1);
  }

  // ------------------------------------------------------------- 7. frontend
  printStep(7, TOTAL_STEPS, 'Starting frontend');
  activeProcesses.frontend = spawnSupervisedProcess({
    name: 'frontend',
    command: 'npm',
    args: ['--prefix', 'frontend', 'run', 'dev', '--', '-p', String(PORTS.frontend)],
    cwd: REPO_ROOT,
    env: { VITE_API_URL: URLS.backend },
    onFatalExit: onChildFatal,
  });
  setComponentState('frontend', 'initializing');

  try {
    await waitForCondition(
      () => checkFrontendHealth(URLS.frontend),
      TIMEOUTS.frontendReadyMs,
      500,
      'Frontend'
    );
    setComponentState('frontend', 'ready');
    printStepSuccess(`Frontend ready at ${URLS.frontend}`);
    statusList.push({ name: 'Frontend', status: 'ok', detail: `port ${PORTS.frontend}` });
  } catch (err) {
    setComponentState('frontend', 'degraded');
    printStepWarning(`Frontend warm-up: ${err.message}`);
    statusList.push({ name: 'Frontend', status: 'warn', detail: 'still compiling' });
  }

  // -------------------------------------------------------------- 8. summary
  printStep(8, TOTAL_STEPS, 'Local environment ready');

  const session = {
    sessionId: `hopper-${Date.now()}`,
    orchestratorPid: process.pid,
    startedAt: new Date().toISOString(),
    processes: {
      backend: { pid: activeProcesses.backend?.pid, port: PORTS.backend, state: componentStates.backend },
      worker: { pid: activeProcesses.worker?.pid, state: componentStates.worker },
      frontend: { pid: activeProcesses.frontend?.pid, port: PORTS.frontend, state: componentStates.frontend },
    },
    infrastructure: {
      postgres: { port: PORTS.postgres, managed: infrastructureState.postgresManaged },
    },
    urls: {
      frontend: URLS.frontend,
      backend: URLS.backend,
      health: URLS.backendHealth,
      webhookPath: URLS.webhookPath,
    },
  };

  saveSession(session);
  printDashboard({ statusList, urls: session.urls });
}

main().catch(async (err) => {
  console.error('\n[orchestrator] Fatal startup error:', err.message);
  releaseLock();
  await gracefulShutdown('STARTUP_ERROR', 1);
});
