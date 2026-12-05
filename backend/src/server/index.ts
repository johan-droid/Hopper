/**
 * Hopper Local API Server Bootstrap.
 *
 * Only this entrypoint binds a TCP port. The deployed equivalent is
 * `api/index.ts` (Vercel Node.js Function), which imports the same `createApp`.
 */

import dotenv from 'dotenv';
dotenv.config({ path: '.env.local' });
dotenv.config();

import { createApp } from './app.js';
import { closeDatabasePool } from '../db/client.js';
import { runMigrations } from '../db/migrator.js';
import { startWorkers, stopWorkers } from '../workers/index.js';

export { createApp } from './app.js';

/** Backwards-compatible alias used by the existing test suites. */
export const createServer = createApp;

function isExecutedDirectly(): boolean {
  const entry = process.argv[1] || '';
  return /server[\\/]index\.(ts|js)$/.test(entry) || entry.includes('dist/server/index');
}

if (isExecutedDirectly()) {
  const port = Number(process.env.PORT || 3000);

  try {
    if (process.env.AUTO_MIGRATE !== 'false' && process.env.NODE_ENV !== 'test') {
      runMigrations()
        .then((res) => console.log(`[Hopper] Auto-migration check: ${res.details}`))
        .catch((err) => console.warn(`[Hopper] Auto-migration skipped: ${err?.message || err}`));
    }

    const app = createApp();
    const server = app.listen(port, () => {
      console.log(`[Hopper] API gateway listening on http://localhost:${port}`);
      console.log(`[Hopper] Health: http://localhost:${port}/api/health`);
    });

    // The deployed container runs this entrypoint as its only process, so the
    // PostgreSQL outbox needs an in-process drainer. Local dev sets
    // WORKER_IN_PROCESS=false because it spawns a dedicated worker instead.
    if (process.env.WORKER_IN_PROCESS !== 'false') {
      startWorkers();
    }

    const shutdown = async (signal: string) => {
      console.log(`[Hopper] ${signal} received; closing HTTP server...`);
      await stopWorkers().catch(() => undefined);
      server.close();
      await closeDatabasePool().catch(() => undefined);
      process.exit(0);
    };

    process.on('SIGINT', () => void shutdown('SIGINT'));
    process.on('SIGTERM', () => void shutdown('SIGTERM'));
  } catch (err: any) {
    // Startup misconfiguration is fatal for a local server (but never for a
    // serverless import, which is why the throw happens in createApp).
    console.error(`[Hopper] Failed to start API server: ${err.message}`);
    process.exit(1);
  }
}
