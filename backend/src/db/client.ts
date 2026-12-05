/**
 * Database Connection Pool & Request-Scoped Client Management.
 * Supports connection pooling (local Node/container), request-scoped Hyperdrive
 * pg.Client execution (Cloudflare Workers isolates), transactional execution,
 * and PostgreSQL 16 + pgvector health checks.
 */

import { AsyncLocalStorage } from 'node:async_hooks';
import pg from 'pg';

const { Pool, Client } = pg;

export interface QueryResultLike<T = any> {
  rows: T[];
  rowCount: number | null;
}

export interface DatabaseExecutor {
  query<T = any>(sql: string, params?: any[]): Promise<QueryResultLike<T>>;
  withTransaction?: <T>(callback: (executor: DatabaseExecutor) => Promise<T>) => Promise<T>;
}

export interface RequestScopedDatabaseHandle {
  executor: DatabaseExecutor;
  close(): Promise<void>;
}

let activePool: pg.Pool | null = null;
let customExecutor: DatabaseExecutor | null = null;
const scopedExecutorStorage = new AsyncLocalStorage<DatabaseExecutor>();

export function getDatabaseConnectionString(): string {
  return (
    process.env.DIRECT_URL ||
    process.env.DATABASE_URL ||
    'postgresql://postgres:postgres@localhost:5432/hopper_db'
  );
}

/**
 * Shared pg connection configuration builder for both Pool (Node) and Client (Workers/Hyperdrive).
 * Strips `?sslmode=...` so pg-connection-string does not override `ssl.rejectUnauthorized`.
 */
export function buildPgConnectionConfig(rawConnectionString: string): pg.ClientConfig {
  let connectionString = rawConnectionString;
  const isSsl =
    connectionString.includes('sslmode=require') ||
    connectionString.includes('supabase.co') ||
    connectionString.includes('supabase.com') ||
    connectionString.includes('neon.tech') ||
    process.env.PGSSLMODE === 'require';

  if (isSsl) {
    try {
      const parsed = new URL(connectionString);
      if (parsed.searchParams.has('sslmode')) {
        parsed.searchParams.delete('sslmode');
        connectionString = parsed.toString();
      }
    } catch {
      connectionString = connectionString.replace(/[?&]sslmode=[^&]+/g, '');
    }
  }

  return {
    connectionString,
    connectionTimeoutMillis: parseInt(process.env.DB_CONNECTION_TIMEOUT_MS || '10000', 10),
    ssl: isSsl ? { rejectUnauthorized: false } : undefined,
  };
}

export function createPool(): pg.Pool {
  const baseConfig = buildPgConnectionConfig(getDatabaseConnectionString());
  return new Pool({
    ...baseConfig,
    max: parseInt(process.env.DB_POOL_MAX || '10', 10),
    idleTimeoutMillis: 30000,
  });
}

/**
 * Create a single-request PostgreSQL client executor for Cloudflare Workers + Hyperdrive.
 * Connects lazily on the first query/transaction and serializes operations on the request client
 * so concurrent promises within one request never interleave `BEGIN`/`COMMIT` statements.
 */
export function createRequestScopedClientExecutor(
  connectionString: string
): RequestScopedDatabaseHandle {
  let client: pg.Client | null = null;
  let connectPromise: Promise<pg.Client> | null = null;
  let mutex: Promise<void> = Promise.resolve();

  const ensureClient = async (): Promise<pg.Client> => {
    if (client) return client;
    if (!connectPromise) {
      const nextClient = new Client(buildPgConnectionConfig(connectionString));
      connectPromise = nextClient.connect().then(() => {
        client = nextClient;
        return nextClient;
      });
    }
    return connectPromise;
  };

  const runExclusive = <T>(work: (connected: pg.Client) => Promise<T>): Promise<T> => {
    const run = mutex.then(async () => {
      const connected = await ensureClient();
      return work(connected);
    });
    mutex = run.then(
      () => undefined,
      () => undefined
    );
    return run;
  };

  const executor: DatabaseExecutor = {
    query<T = any>(sql: string, params: any[] = []): Promise<QueryResultLike<T>> {
      return runExclusive(
        (connected) => connected.query(sql, params) as unknown as Promise<QueryResultLike<T>>
      );
    },
    withTransaction<T>(callback: (txExecutor: DatabaseExecutor) => Promise<T>): Promise<T> {
      return runExclusive(async (connected) => {
        const txExecutor: DatabaseExecutor = {
          query<R = any>(sql: string, params: any[] = []) {
            return connected.query(sql, params) as unknown as Promise<QueryResultLike<R>>;
          },
        };
        await connected.query('BEGIN');
        try {
          const result = await callback(txExecutor);
          await connected.query('COMMIT');
          return result;
        } catch (err) {
          await connected.query('ROLLBACK').catch(() => undefined);
          throw err;
        }
      });
    },
  };

  return {
    executor,
    async close() {
      await mutex.catch(() => undefined);
      const active = client || (connectPromise ? await connectPromise.catch(() => null) : null);
      client = null;
      connectPromise = null;
      if (active) {
        await active.end().catch(() => undefined);
      }
    },
  };
}

/**
 * Bind a DatabaseExecutor for the current async execution tree (used by Cloudflare Worker requests).
 */
export function runWithDatabaseExecutor<T>(
  executor: DatabaseExecutor,
  fn: () => Promise<T>
): Promise<T> {
  return scopedExecutorStorage.run(executor, fn);
}

export function getDatabasePool(): pg.Pool {
  if (!activePool) {
    activePool = createPool();
  }
  return activePool;
}

/**
 * Set a custom executor for testing or dependency injection.
 */
export function setDatabaseExecutor(executor: DatabaseExecutor | null): void {
  customExecutor = executor;
}

/**
 * Returns the current active database executor (custom mock, request-scoped Hyperdrive client, or pg Pool).
 */
export function getDatabaseExecutor(): DatabaseExecutor {
  if (customExecutor) {
    return customExecutor;
  }
  const scoped = scopedExecutorStorage.getStore();
  if (scoped) {
    return scoped;
  }
  return getDatabasePool();
}

/**
 * Execute a parameterized query.
 */
export async function query<T = any>(
  sql: string,
  params: any[] = []
): Promise<QueryResultLike<T>> {
  const executor = getDatabaseExecutor();
  return executor.query<T>(sql, params);
}

/**
 * Execute a series of statements inside a single transaction.
 */
export async function withTransaction<T>(
  callback: (executor: DatabaseExecutor) => Promise<T>
): Promise<T> {
  if (customExecutor) {
    return callback(customExecutor);
  }

  const scoped = scopedExecutorStorage.getStore();
  if (scoped) {
    if (scoped.withTransaction) {
      return scoped.withTransaction(callback);
    }
    return callback(scoped);
  }

  const pool = getDatabasePool();
  const client = await pool.connect();

  try {
    await client.query('BEGIN');
    const result = await callback(client);
    await client.query('COMMIT');
    return result;
  } catch (err) {
    await client.query('ROLLBACK');
    throw err;
  } finally {
    client.release();
  }
}

/**
 * Execute a series of statements inside a single transaction with authenticated tenant context.
 * Scopes PostgreSQL session setting 'request.jwt.claim.sub' locally to the transaction,
 * ensuring database kernel-level Row-Level Security (RLS) policies are enforced without
 * connection pool leakage.
 */
export async function withTenantContext<T>(
  userId: string,
  callback: (executor: DatabaseExecutor) => Promise<T>
): Promise<T> {
  if (customExecutor) {
    return callback(customExecutor);
  }

  return withTransaction(async (txExecutor) => {
    await txExecutor.query('SELECT set_config($1, $2, true)', ['request.jwt.claim.sub', userId]);
    return callback(txExecutor);
  });
}

export interface DatabaseHealthStatus {
  isHealthy: boolean;
  latencyMs: number;
  pgVersion?: string;
  hasPgvector?: boolean;
  error?: string;
}

/**
 * Verify database connectivity and pgvector extension readiness.
 */
export async function checkDatabaseHealth(): Promise<DatabaseHealthStatus> {
  const start = Date.now();
  try {
    const executor = getDatabaseExecutor();
    const verRes = await executor.query<{ version: string }>('SELECT version()');
    const pgVersion = verRes.rows[0]?.version || 'unknown';

    // Verify pgvector extension
    const extRes = await executor.query<{ extname: string }>(
      "SELECT extname FROM pg_extension WHERE extname = 'vector'"
    );
    const hasPgvector = extRes.rows.length > 0;

    return {
      isHealthy: true,
      latencyMs: Date.now() - start,
      pgVersion,
      hasPgvector,
    };
  } catch (err: any) {
    return {
      isHealthy: false,
      latencyMs: Date.now() - start,
      error: err.message || 'Database connection error',
    };
  }
}

/**
 * Gracefully close the database connection pool.
 */
export async function closeDatabasePool(): Promise<void> {
  if (activePool) {
    await activePool.end();
    activePool = null;
  }
  customExecutor = null;
}
