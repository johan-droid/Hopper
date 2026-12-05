/**
 * Cloudflare Worker Entrypoint for Hopper.
 *
 * Unifies:
 *   1. Express 4 API Gateway via `cloudflare:node` (`handleAsNodeRequest`)
 *   2. Workers Static Assets SPA (`env.ASSETS`) for frontend routes
 *   3. Request-scoped PostgreSQL / Hyperdrive client lifecycle (`AsyncLocalStorage`)
 *   4. Scheduled Cron Trigger outbox drain (`scheduled`)
 *   5. Optional Cloudflare Queues consumer (`queue`)
 *
 * Local Node development and Docker deployments continue to use
 * `backend/src/server/index.ts` directly.
 */

import { createServer, type Server } from 'node:http';
import { handleAsNodeRequest } from 'cloudflare:node';
import { createApp } from './server/app.js';
import {
  createRequestScopedClientExecutor,
  runWithDatabaseExecutor,
} from './db/client.js';
import {
  runWithQueueProducer,
  handleCloudflareQueueBatch,
  type CloudflareQueueProducer,
  type CloudflareQueueBatchLike,
} from './queue/cloudflare-queue.js';
import { getJobStore } from './queue/job-store.js';
import { drainQueue } from './queue/consumer.js';
import { pruneCoordination } from './queue/coordination.js';

export interface WorkerFetcher {
  fetch(request: Request): Promise<Response>;
}

export interface WorkerExecutionContext {
  waitUntil(promise: Promise<unknown>): void;
  passThroughOnException(): void;
}

export interface WorkerScheduledController {
  cron: string;
  scheduledTime: number;
  noRetry?(): void;
}

export interface HopperWorkerEnv {
  ASSETS?: WorkerFetcher;
  HYPERDRIVE?: { connectionString: string };
  CI_EVENTS_QUEUE?: CloudflareQueueProducer;
  [key: string]: unknown;
}

const WORKER_NODE_PORT = 8080;

let serverInitPromise: Promise<Server> | null = null;

/**
 * Copy string runtime variables and secrets from Cloudflare `env` into
 * `process.env` before reading config in `createApp()` / routes / gateway.
 */
export function syncWorkerEnv(env: HopperWorkerEnv): void {
  for (const [key, value] of Object.entries(env)) {
    if (typeof value === 'string') {
      process.env[key] = value;
    }
  }
  if (env.HYPERDRIVE?.connectionString) {
    process.env.DATABASE_URL = env.HYPERDRIVE.connectionString;
  }
}

async function ensureNodeServer(env: HopperWorkerEnv): Promise<Server> {
  syncWorkerEnv(env);
  if (!serverInitPromise) {
    serverInitPromise = new Promise<Server>((resolve) => {
      const app = createApp({ serverless: true });
      const server = createServer(app);
      server.listen(WORKER_NODE_PORT, () => resolve(server));
    });
  }
  return serverInitPromise;
}

export async function runWithWorkerBindings<T>(
  env: HopperWorkerEnv,
  fn: () => Promise<T>
): Promise<T> {
  syncWorkerEnv(env);

  const connectionString =
    env.HYPERDRIVE?.connectionString ||
    process.env.DATABASE_URL ||
    process.env.DIRECT_URL;

  const invokeWithQueue = () => runWithQueueProducer(env.CI_EVENTS_QUEUE ?? null, fn);

  if (!connectionString || process.env.QUEUE_STORE === 'memory') {
    return invokeWithQueue();
  }

  const scoped = createRequestScopedClientExecutor(connectionString);
  try {
    return await runWithDatabaseExecutor(scoped.executor, invokeWithQueue);
  } finally {
    await scoped.close();
  }
}

function isWorkerApiPath(url: URL): boolean {
  if (url.pathname === '/api' || url.pathname.startsWith('/api/')) {
    return true;
  }
  if (
    url.pathname === '/auth' &&
    (url.searchParams.has('code') || url.searchParams.has('error'))
  ) {
    return true;
  }
  return false;
}

const workerHandler = {
  async fetch(
    request: Request,
    env: HopperWorkerEnv,
    _ctx: WorkerExecutionContext
  ): Promise<Response> {
    const url = new URL(request.url);

    if (isWorkerApiPath(url)) {
      await ensureNodeServer(env);
      return runWithWorkerBindings(env, () => handleAsNodeRequest(WORKER_NODE_PORT, request));
    }

    if (env.ASSETS) {
      return env.ASSETS.fetch(request);
    }

    return new Response(
      JSON.stringify({
        success: false,
        error: { code: 'ASSETS_UNAVAILABLE', message: 'Frontend assets binding unavailable' },
      }),
      { status: 404, headers: { 'Content-Type': 'application/json' } }
    );
  },

  async scheduled(
    controller: WorkerScheduledController,
    env: HopperWorkerEnv,
    ctx: WorkerExecutionContext
  ): Promise<void> {
    const drainPromise = runWithWorkerBindings(env, async () => {
      const store = getJobStore();
      const reaped = await store.reapExpired();
      const drained = await drainQueue({
        workerId: `cf-cron-${controller.scheduledTime}`,
        limit: Number(process.env.QUEUE_DRAIN_BATCH || 10),
        lockSeconds: 240,
      });
      const pruned = await pruneCoordination(24);
      console.log(
        `[CloudflareCron] cron="${controller.cron}" reaped=${reaped} claimed=${drained.claimed} completed=${drained.completed} failed=${drained.failed} deferred=${drained.deferred} pruned=${pruned}`
      );
    });

    ctx.waitUntil(drainPromise);
    await drainPromise;
  },

  async queue(
    batch: CloudflareQueueBatchLike,
    env: HopperWorkerEnv,
    _ctx: WorkerExecutionContext
  ): Promise<void> {
    await runWithWorkerBindings(env, async () => {
      const summary = await handleCloudflareQueueBatch(batch);
      console.log(
        `[CloudflareQueue] queue="${batch.queue}" processed=${summary.processed} acked=${summary.acked} retried=${summary.retried}`
      );
    });
  },
};

export default workerHandler;
