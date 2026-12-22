/**
 * Database Connection Pool & Client Management.
 * Supports connection pooling, transactional execution, and health checks
 * for PostgreSQL 16 with pgvector extension.
 */

import fs from 'node:fs';
import tls from 'node:tls';
import pg from 'pg';
import type { ConnectionOptions } from 'node:tls';
import { SUPABASE_ROOT_2021_CA_PEM } from './supabase-ca.js';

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

const LOCAL_DATABASE_URL = 'postgresql://postgres:postgres@localhost:5432/hopper_db';

/**
 * Runtime traffic uses DATABASE_URL (the pooled, least-privilege app role).
 * DIRECT_URL is a local development fallback only; production callers must
 * never silently switch to the direct/admin connection.
 */
export function getDatabaseConnectionString(env: NodeJS.ProcessEnv = process.env): string {
  const runtimeUrl = env.DATABASE_URL?.trim();
  if (env.NODE_ENV === 'production' && !runtimeUrl) {
    throw new Error('[Hopper] DATABASE_URL is required for production runtime database connections');
  }

  return runtimeUrl || (env.NODE_ENV !== 'production' ? env.DIRECT_URL?.trim() : '') || LOCAL_DATABASE_URL;
}

/**
 * DDL uses the direct administrative connection. Local development can reuse
 * DATABASE_URL or the repository's local PostgreSQL default when DIRECT_URL is
 * not configured, but production migrations must provide DIRECT_URL explicitly.
 */
export function getMigrationConnectionString(env: NodeJS.ProcessEnv = process.env): string {
  const directUrl = env.DIRECT_URL?.trim();
  if (directUrl) return directUrl;

  if (env.NODE_ENV === 'production') {
    throw new Error('[Hopper] DIRECT_URL is required for production database migrations');
  }

  return env.DATABASE_URL?.trim() || LOCAL_DATABASE_URL;
}

const SUPABASE_HOST_SUFFIXES = ['supabase.co', 'supabase.com'] as const;
const MANAGED_DB_HOST_SUFFIXES = [...SUPABASE_HOST_SUFFIXES, 'neon.tech'] as const;

function hasMatchingHostSuffix(
  hostname: string | null | undefined,
  suffixes: readonly string[]
): boolean {
  if (!hostname) return false;
  const normalized = hostname.trim().toLowerCase().replace(/\.$/, '');
  return suffixes.some((suffix) => normalized === suffix || normalized.endsWith(`.${suffix}`));
}

export function isManagedDatabaseHost(hostname: string | null | undefined): boolean {
  return hasMatchingHostSuffix(hostname, MANAGED_DB_HOST_SUFFIXES);
}

export function isSupabaseDatabaseHost(hostname: string | null | undefined): boolean {
  return hasMatchingHostSuffix(hostname, SUPABASE_HOST_SUFFIXES);
}

export function resolveDatabaseSslConfig(
  connectionString: string,
  env: NodeJS.ProcessEnv = process.env
): ConnectionOptions | undefined {
  let hostname = '';
  let urlSslMode = '';
  try {
    const parsed = new URL(connectionString);
    hostname = parsed.hostname;
    urlSslMode = (parsed.searchParams.get('sslmode') || '').trim().toLowerCase();
  } catch {
    const match = connectionString.match(/[?&]sslmode=([^&]+)/i);
    urlSslMode = (match ? match[1] : '').trim().toLowerCase();
  }

  const envSslMode = (env.PGSSLMODE || '').trim().toLowerCase();
  const isManagedHost = isManagedDatabaseHost(hostname);
  const isProduction = env.NODE_ENV === 'production';
  const normalizedHost = hostname.trim().toLowerCase().replace(/^\[|\]$/g, '');
  // Loopback is allowed to run without TLS only for local production-parity
  // tests; every remote production database connection must use verified TLS.
  const isLoopback = ['localhost', '127.0.0.1', '::1'].includes(normalizedHost);

  const hasDisableMode = urlSslMode === 'disable' || envSslMode === 'disable';
  const hasDowngradeMode = ['allow', 'prefer'].includes(urlSslMode) || ['allow', 'prefer'].includes(envSslMode);
  const hasInsecureOverride =
    urlSslMode === 'no-verify' ||
    envSslMode === 'no-verify' ||
    env.DATABASE_SSL_REJECT_UNAUTHORIZED === 'false';
  const hasExplicitCa = Boolean(env.DATABASE_SSL_CA?.trim() || env.PGSSLROOTCERT?.trim());
  const requestsTls =
    isManagedHost ||
    ['require', 'verify-ca', 'verify-full', 'no-verify'].includes(urlSslMode) ||
    ['require', 'verify-ca', 'verify-full', 'no-verify'].includes(envSslMode) ||
    hasExplicitCa;

  if (isProduction) {
    if ((isManagedHost || !isLoopback) && (hasDisableMode || hasDowngradeMode)) {
      throw new Error(
        `[Hopper] Refusing to disable or downgrade TLS for database host "${hostname}" in production`
      );
    }
    if (hasInsecureOverride && (isManagedHost || urlSslMode || envSslMode || hasExplicitCa)) {
      throw new Error(
        '[Hopper] Refusing insecure PostgreSQL TLS override (no-verify / rejectUnauthorized=false) in production'
      );
    }
    if (!isLoopback && !requestsTls) {
      throw new Error(
        `[Hopper] TLS is required for PostgreSQL connections in production (add sslmode=verify-full or DATABASE_SSL_CA for host "${hostname}")`
      );
    }
  }

  const effectiveMode = urlSslMode || envSslMode;
  if (effectiveMode === 'disable' && !(isProduction && (isManagedHost || !isLoopback))) {
    return undefined;
  }

  const isSsl = requestsTls;

  if (!isSsl) {
    return undefined;
  }

  const sslConfig: ConnectionOptions = {
    rejectUnauthorized: isProduction ? true : !hasInsecureOverride,
  };

  if (env.DATABASE_SSL_CA?.trim()) {
    const pem = env.DATABASE_SSL_CA.replace(/\\n/g, '\n').trim();
    if (!pem.includes('-----BEGIN CERTIFICATE-----')) {
      throw new Error('[Hopper] Invalid DATABASE_SSL_CA: expected PEM certificate');
    }
    sslConfig.ca = pem;
  } else if (env.PGSSLROOTCERT?.trim()) {
    const caPath = env.PGSSLROOTCERT.trim();
    if (!fs.existsSync(caPath)) {
      throw new Error(`[Hopper] PGSSLROOTCERT file not found: ${caPath}`);
    }
    const pem = fs.readFileSync(caPath, 'utf8').trim();
    if (!pem.includes('-----BEGIN CERTIFICATE-----')) {
      throw new Error(`[Hopper] Invalid PGSSLROOTCERT certificate file: ${caPath}`);
    }
    sslConfig.ca = pem;
  } else if (isSupabaseDatabaseHost(hostname)) {
    // Supabase database/pooler certificates chain to Supabase Root 2021 CA
    // (`prod-ca-2021.crt`), which is absent from Node's default trust store.
    sslConfig.ca = [...tls.rootCertificates, SUPABASE_ROOT_2021_CA_PEM];
  }

  return sslConfig;
}

export function createPool(connectionString = getDatabaseConnectionString()): pg.Pool {
  const ssl = resolveDatabaseSslConfig(connectionString, process.env);

  // Strip connection-string SSL parameters when supplying an explicit ssl object
  // so pg-connection-string cannot silently override our TLS options.
  if (ssl) {
    try {
      const parsed = new URL(connectionString);
      for (const param of ['sslmode', 'sslrootcert', 'sslcert', 'sslkey']) {
        parsed.searchParams.delete(param);
      }
      connectionString = parsed.toString();
    } catch {
      connectionString = connectionString.replace(/[?&](?:sslmode|sslrootcert|sslcert|sslkey)=[^&]+/g, '');
    }
  }

  const parseBoundedInt = (raw: string | undefined, fallback: number, min: number, max: number): number => {
    const parsed = Number(raw);
    if (!Number.isFinite(parsed)) return fallback;
    return Math.min(max, Math.max(min, Math.trunc(parsed)));
  };
  const statementTimeoutMs = parseBoundedInt(
    process.env.DB_STATEMENT_TIMEOUT_MS,
    15000,
    1000,
    120000
  );

  return new Pool({
    connectionString,
    max: parseBoundedInt(process.env.DB_POOL_MAX, 10, 1, 50),
    idleTimeoutMillis: 30000,
    connectionTimeoutMillis: parseBoundedInt(
      process.env.DB_CONNECTION_TIMEOUT_MS,
      10000,
      1000,
      60000
    ),
    statement_timeout: statementTimeoutMs,
    query_timeout: statementTimeoutMs,
    idle_in_transaction_session_timeout: 30000,
    ssl,
  });
}

/** Create a short-lived pool for migrations without changing the runtime pool. */
export function createMigrationPool(): pg.Pool {
  return createPool(getMigrationConnectionString());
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

  let releaseErr: Error | undefined;
  try {
    await client.query('BEGIN');
    const result = await callback(client);
    await client.query('COMMIT');
    return result;
  } catch (err) {
    try {
      await client.query('ROLLBACK');
    } catch (rbErr) {
      releaseErr = rbErr instanceof Error ? rbErr : new Error(String(rbErr));
    }
    throw err;
  } finally {
    client.release(releaseErr);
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

  let releaseErr: Error | undefined;
  try {
    await client.query('BEGIN');
    await client.query('SELECT set_config($1, $2, true)', ['request.jwt.claim.sub', userId.trim()]);
    const result = await callback(client);
    await client.query('COMMIT');
    return result;
  } catch (err) {
    try {
      await client.query('ROLLBACK');
    } catch (rbErr) {
      releaseErr = rbErr instanceof Error ? rbErr : new Error(String(rbErr));
    }
    throw err;
  } finally {
    client.release(releaseErr);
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

  let releaseErr: Error | undefined;
  try {
    await client.query('BEGIN');
    await client.query('SELECT set_config($1, $2, true)', ['request.jwt.claim.sub', userId.trim()]);
    await client.query('SELECT set_config($1, $2, true)', ['app.current_workspace_id', workspaceId.trim()]);
    const result = await callback(client);
    await client.query('COMMIT');
    return result;
  } catch (err) {
    try {
      await client.query('ROLLBACK');
    } catch (rbErr) {
      releaseErr = rbErr instanceof Error ? rbErr : new Error(String(rbErr));
    }
    throw err;
  } finally {
    client.release(releaseErr);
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
      error: String(err?.message || 'Database connection error').replace(/postgres(?:ql)?:\/\/[^\s]+/gi, '[REDACTED_DB_URI]').slice(0, 200),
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
