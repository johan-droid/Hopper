/**
 * Hopper Local API Server Bootstrap.
 *
 * Only this entrypoint binds a TCP port. It is the entrypoint of the backend
 * container service declared in `vercel.json` (`services.backend`, Dockerfile
 * `CMD node dist/server/index.js`).
 */

import dotenv from 'dotenv';
dotenv.config({ path: '.env.local' });
dotenv.config();

import { createApp } from './app.js';
import { closeDatabasePool } from '../db/client.js';
import { runMigrations } from '../db/migrator.js';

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
    // Align keep-alive timeouts above typical load balancer idle windows (60s)
    // and enforce bounded header/request timeouts against slowloris stalls.
    server.keepAliveTimeout = 61_000;
    server.headersTimeout = 65_000;
    server.requestTimeout = 120_000;

    let shuttingDown = false;
    const shutdown = async (signal: string) => {
      if (shuttingDown) return;
      shuttingDown = true;
      console.log(`[Hopper] ${signal} received; draining HTTP server...`);
      const forceExitTimer = setTimeout(() => {
        console.error('[Hopper] Forced shutdown after 10s drain timeout');
        process.exit(1);
      }, 10_000);
      forceExitTimer.unref?.();

      await new Promise<void>((resolve) => {
        server.close(() => resolve());
        server.closeIdleConnections?.();
      });
      await closeDatabasePool().catch(() => undefined);
      clearTimeout(forceExitTimer);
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
