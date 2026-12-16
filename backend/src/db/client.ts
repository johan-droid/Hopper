/**
 * Database Connection Pool & Client Management.
 * Supports connection pooling, transactional execution, and health checks
 * for PostgreSQL 16 with pgvector extension.
 */

import fs from 'node:fs';
import pg from 'pg';
import type { ConnectionOptions } from 'node:tls';

const { Pool } = pg;

export interface QueryResultLike<T = any> {
  rows: T[];
  rowCount: number | null;
}

export interface DatabaseExecutor {
  query<T = any>(sql: string, params?: any[]): Promise<QueryResultLike<T>>;
}

let activePool: pg.Pool | null = null;
let customExecutor: DatabaseExecutor | null = null;

export function getDatabaseConnectionString(): string {
  return (
    process.env.DIRECT_URL ||
    process.env.DATABASE_URL ||
    'postgresql://postgres:postgres@localhost:5432/hopper_db'
  );
}

export function resolveDatabaseSslConfig(
  connectionString: string,
  env: NodeJS.ProcessEnv = process.env
): ConnectionOptions | undefined {
  let sslMode: string | null = null;
  try {
    sslMode = new URL(connectionString).searchParams.get('sslmode');
  } catch {
    const match = connectionString.match(/[?&]sslmode=([^&]+)/i);
    sslMode = match ? match[1] : null;
  }
  const normalizedMode = (sslMode || env.PGSSLMODE || '').toLowerCase();

  if (normalizedMode === 'disable') {
    return undefined;
  }

  const isManagedHost =
    connectionString.includes('supabase.co') ||
    connectionString.includes('supabase.com') ||
    connectionString.includes('neon.tech');

  const isSsl =
    isManagedHost ||
    ['require', 'verify-ca', 'verify-full', 'no-verify'].includes(normalizedMode) ||
    Boolean(env.DATABASE_SSL_CA || env.PGSSLROOTCERT);

  if (!isSsl) {
    return undefined;
  }

  const isProduction = env.NODE_ENV === 'production';
  const explicitInsecureOverride =
    !isProduction &&
    (env.DATABASE_SSL_REJECT_UNAUTHORIZED === 'false' || normalizedMode === 'no-verify');

  const sslConfig: ConnectionOptions = {
    rejectUnauthorized: !explicitInsecureOverride,
  };

  if (env.DATABASE_SSL_CA?.trim()) {
    sslConfig.ca = env.DATABASE_SSL_CA.replace(/\\n/g, '\n');
  } else if (env.PGSSLROOTCERT?.trim() && fs.existsSync(env.PGSSLROOTCERT.trim())) {
    sslConfig.ca = fs.readFileSync(env.PGSSLROOTCERT.trim(), 'utf8');
  }

  return sslConfig;
}

export function createPool(): pg.Pool {
  let connectionString = getDatabaseConnectionString();
  const ssl = resolveDatabaseSslConfig(connectionString, process.env);

  // Strip sslmode from connectionString when supplying an explicit ssl object so
  // pg-connection-string does not override CA/verification options.
  if (ssl) {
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

  return new Pool({
    connectionString,
    max: parseInt(process.env.DB_POOL_MAX || '10', 10),
    idleTimeoutMillis: 30000,
    connectionTimeoutMillis: parseInt(process.env.DB_CONNECTION_TIMEOUT_MS || '10000', 10),
    ssl,
  });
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
 * Returns the current active database executor (custom mock or live pg pool).
 */
export function getDatabaseExecutor(): DatabaseExecutor {
  if (customExecutor) {
    return customExecutor;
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
 * connection pool leakage. Fails closed when userId is missing.
 */
export async function withTenantContext<T>(
  userId: string,
  callback: (executor: DatabaseExecutor) => Promise<T>
): Promise<T> {
  if (!userId || !userId.trim()) {
    throw new Error('[Hopper] Missing tenant context: userId is required');
  }
  if (customExecutor) {
    return callback(customExecutor);
  }

  const pool = getDatabasePool();
  const client = await pool.connect();

  try {
    await client.query('BEGIN');
    await client.query('SELECT set_config($1, $2, true)', ['request.jwt.claim.sub', userId.trim()]);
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
 * Execute a series of statements inside a single transaction with both user and
 * workspace tenant context scoped transaction-locally (set_config(..., true)).
 * Fails closed when either userId or workspaceId is missing.
 */
export async function withWorkspaceContext<T>(
  userId: string,
  workspaceId: string,
  callback: (executor: DatabaseExecutor) => Promise<T>
): Promise<T> {
  if (!userId || !userId.trim()) {
    throw new Error('[Hopper] Missing tenant context: userId is required');
  }
  if (!workspaceId || !workspaceId.trim()) {
    throw new Error('[Hopper] Missing tenant context: workspaceId is required');
  }
  if (customExecutor) {
    return callback(customExecutor);
  }

  const pool = getDatabasePool();
  const client = await pool.connect();

  try {
    await client.query('BEGIN');
    await client.query('SELECT set_config($1, $2, true)', ['request.jwt.claim.sub', userId.trim()]);
    await client.query('SELECT set_config($1, $2, true)', ['app.current_workspace_id', workspaceId.trim()]);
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
