#!/usr/bin/env node
/**
 * Hopper — Repeatable Production-Mode Lifecycle Integration Test
 *
 * Exercises the actual compiled application (`npm run build` artifacts):
 *   1. Verifies compiled backend, worker, and Next.js `.next/BUILD_ID`.
 *   2. Starts `scripts/local/start-prod.mjs` (compiled API + worker + `next start`).
 *   3. Verifies PostgreSQL, `/api/health`, worker readiness, and frontend HTTP 200.
 *   4. Enqueues a real job into PostgreSQL `hopper_job_queue` and waits for
 *      the production worker to claim and complete it.
 *   5. Sends SIGINT -> verifies clean exit 0, worker drain, and 0 orphan PIDs.
 *   6. Repeats the full cycle with SIGTERM.
 *
 * Run via: npm run test:prod
 */

import * as fs from 'node:fs';
import * as path from 'node:path';
import * as http from 'node:http';
import { spawn, execSync } from 'node:child_process';
import pg from 'pg';
import {
  REPO_ROOT,
  BACKEND_DIR,
  FRONTEND_DIR,
  BACKEND_ENV,
  PORTS,
  URLS,
} from '../config.mjs';
import { findHopperProcesses } from '../process-manager.mjs';

function assert(condition, message) {
  if (!condition) {
    throw new Error(`Assertion failed: ${message}`);
  }
  console.log(`  \x1b[32m✔ PASS:\x1b[0m ${message}`);
}

function httpGet(url) {
  return new Promise((resolve, reject) => {
    const req = http.get(url, { timeout: 4000 }, (res) => {
      let body = '';
      res.on('data', (c) => (body += c));
      res.on('end', () => resolve({ statusCode: res.statusCode, body }));
    });
    req.on('error', reject);
    req.on('timeout', () => {
      req.destroy();
      reject(new Error(`HTTP GET timeout: ${url}`));
    });
  });
}

async function waitForExit(proc, timeoutMs) {
  let timer = null;
  try {
    return await Promise.race([
      new Promise((resolve) => proc.once('exit', (code, signal) => resolve({ code, signal, timedOut: false }))),
      new Promise((resolve) => {
        timer = setTimeout(() => resolve({ code: null, signal: null, timedOut: true }), timeoutMs);
      }),
    ]);
  } finally {
    if (timer) clearTimeout(timer);
  }
}

async function runCycle(signalName, prodEnv, pool) {
  console.log(`\n=== Production Lifecycle Cycle (${signalName}) ===`);
  const tStart = Date.now();
  const proc = spawn('node', ['scripts/local/start-prod.mjs'], {
    cwd: REPO_ROOT,
    env: prodEnv,
    stdio: ['ignore', 'pipe', 'pipe'],
  });

  let ready = false;
  let workerReady = false;
  let output = '';
  proc.stdout.on('data', (d) => {
    const s = d.toString();
    output += s;
    if (s.includes('Compiled queue worker ready')) workerReady = true;
    if (s.includes('Production-parity stack running.')) ready = true;
  });
  proc.stderr.on('data', (d) => {
    output += d.toString();
  });

  const deadline = Date.now() + 45_000;
  while (!ready && proc.exitCode === null && Date.now() < deadline) {
    await new Promise((r) => setTimeout(r, 150));
  }
  assert(ready, `start-prod.mjs reached ready state in ${Date.now() - tStart}ms (${signalName})`);
  assert(workerReady, `Worker reported real readiness signal (${signalName})`);

  // Verify health & frontend
  const health = await httpGet(URLS.backendHealth);
  assert(health.statusCode === 200, `Backend /api/health returned HTTP 200 (${signalName})`);
  const healthJson = JSON.parse(health.body);
  assert(healthJson.status === 'healthy', `Health status is healthy (${signalName})`);

  const fe = await httpGet(URLS.frontend);
  assert(fe.statusCode === 200, `Next.js production frontend returned HTTP 200 (${signalName})`);

  // Deliver a real test job through PostgreSQL outbox and verify worker processes it
  const idempotencyKey = `prod-lifecycle-${Date.now()}-${signalName.toLowerCase()}`;
  const inserted = await pool.query(
    `INSERT INTO hopper_job_queue (job_type, idempotency_key, payload, status, attempts, max_attempts, available_at)
     VALUES ('process-workflow-job', $1, $2::jsonb, 'pending', 0, 1, NOW())
     RETURNING id`,
    [
      idempotencyKey,
      JSON.stringify({
        installationId: 909090,
        orgLogin: 'prod-lifecycle-org',
        accountType: 'Organization',
        repoFullName: 'prod-lifecycle-org/service',
        githubRepoId: 909090,
        workflowName: 'CI',
        jobName: 'prod-lifecycle',
        stepName: 'verify',
        githubRunId: 920001,
        githubJobId: 930001,
        githubRunAttempt: 1,
        commitSha: 'f'.repeat(40),
        branch: 'main',
        conclusion: 'success',
      }),
    ]
  );
  const jobId = inserted.rows[0].id;

  let jobRow = null;
  const jobDeadline = Date.now() + 10_000;
  while (Date.now() < jobDeadline) {
    const res = await pool.query(`SELECT status, attempts FROM hopper_job_queue WHERE id = $1`, [jobId]);
    jobRow = res.rows[0];
    if (jobRow && jobRow.status !== 'pending' && jobRow.status !== 'processing') {
      break;
    }
    await new Promise((r) => setTimeout(r, 200));
  }
  assert(
    jobRow && jobRow.status === 'completed',
    `Worker claimed and completed real outbox job (status=${jobRow?.status})`
  );
  await pool.query(`DELETE FROM hopper_job_queue WHERE id = $1`, [jobId]).catch(() => undefined);

  // Send SIGINT or SIGTERM and verify graceful drain + zero orphans
  const tStop = Date.now();
  proc.kill(signalName);
  const exit = await waitForExit(proc, 12_000);
  assert(!exit.timedOut && exit.code === 0, `${signalName} shutdown exited cleanly with code 0 (${Date.now() - tStop}ms)`);

  await new Promise((r) => setTimeout(r, 300));
  const lingering = findHopperProcesses();
  assert(lingering.length === 0, `Zero orphan Hopper processes remain after ${signalName} (found ${lingering.length})`);
}

async function main() {
  const backendEntry = path.join(BACKEND_DIR, 'dist', 'server', 'index.js');
  const workerEntry = path.join(BACKEND_DIR, 'dist', 'workers', 'worker-entry.js');
  const frontendBuildId = path.join(FRONTEND_DIR, '.next', 'BUILD_ID');

  assert(fs.existsSync(backendEntry), 'Compiled backend server artifact exists');
  assert(fs.existsSync(workerEntry), 'Compiled worker artifact exists');
  assert(fs.existsSync(frontendBuildId), 'Compiled Next.js .next/BUILD_ID artifact exists');

  const dbUrl =
    process.env.DATABASE_URL ||
    BACKEND_ENV.DATABASE_URL ||
    `postgresql://postgres:postgres@localhost:${PORTS.postgres}/hopper_db`;
  const pool = new pg.Pool({ connectionString: dbUrl });

  const prodEnv = {
    ...process.env,
    GITHUB_APP_ID: process.env.GITHUB_APP_ID || 'CHANGE_ME_LOCAL_PROD_PARITY_APP_ID',
    GITHUB_APP_WEBHOOK_SECRET: process.env.GITHUB_APP_WEBHOOK_SECRET || 'CHANGE_ME_LOCAL_PROD_PARITY_WEBHOOK_SECRET',
    GITHUB_APP_PRIVATE_KEY:
      process.env.GITHUB_APP_PRIVATE_KEY ||
      '-----BEGIN RSA PRIVATE KEY-----\nTEST_ONLY_PLACEHOLDER\n-----END RSA PRIVATE KEY-----',
    JWT_SECRET: process.env.JWT_SECRET || 'CHANGE_ME_LOCAL_PROD_PARITY_JWT_SECRET_MIN_32_BYTES',
    SUPABASE_JWT_SECRET:
      process.env.SUPABASE_JWT_SECRET || 'CHANGE_ME_LOCAL_PROD_PARITY_JWT_SECRET_MIN_32_BYTES',
    CORS_ALLOWED_ORIGINS: process.env.CORS_ALLOWED_ORIGINS || URLS.frontend,
  };

  try {
    await pool.query('SELECT 1');
    assert(true, 'PostgreSQL connection pool verified');

    await runCycle('SIGINT', prodEnv, pool);
    await runCycle('SIGTERM', prodEnv, pool);
  } finally {
    await pool.end();
    try {
      execSync('node scripts/local/stop.mjs', { cwd: REPO_ROOT, stdio: 'ignore', timeout: 10000 });
    } catch {}
  }

  console.log('\n\x1b[32m✔ Production-mode lifecycle verification PASSED (SIGINT + SIGTERM).\x1b[0m\n');
}

main().catch((err) => {
  console.error(`\n\x1b[31m✖ Production lifecycle test failed:\x1b[0m ${err.message}`);
  process.exit(1);
});
