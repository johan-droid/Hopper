/**
 * Database Migration & Seeding Runner.
 * Executes initial PostgreSQL + pgvector DDL schema and seed datasets.
 */

import fs from 'node:fs';
import path from 'node:path';
import { createMigrationPool, DatabaseExecutor } from './client.js';

const MIGRATION_LOCK_NAME = 'hopper_schema_migrations';

export interface MigrationResult {
  applied: boolean;
  details: string;
}

export async function runMigrations(
  executor?: DatabaseExecutor,
  rootDir: string = process.cwd()
): Promise<MigrationResult> {
  let migrationsDir = path.join(rootDir, 'supabase', 'migrations');

  if (!fs.existsSync(migrationsDir)) {
    const backendMigrations = path.join(rootDir, 'backend', 'supabase', 'migrations');
    if (fs.existsSync(backendMigrations)) {
      migrationsDir = backendMigrations;
    } else {
      throw new Error(`Migrations directory not found at: ${migrationsDir}`);
    }
  }

  const migrationFiles = fs
    .readdirSync(migrationsDir)
    .filter((file) => file.endsWith('.sql') && fs.statSync(path.join(migrationsDir, file)).isFile())
    .sort();

  if (migrationFiles.length === 0) {
    throw new Error(`No .sql migration files found in: ${migrationsDir}`);
  }

  // Hold one dedicated connection for the session-level advisory lock so parallel
  // deploys serialize before reading or applying any migration.
  let releaseClient: (() => void) | null = null;
  let closeMigrationPool: (() => Promise<void>) | null = null;
  let migrationDb: DatabaseExecutor;
  if (executor) {
    migrationDb = executor;
  } else {
    const migrationPool = createMigrationPool();
    closeMigrationPool = () => migrationPool.end();
    try {
      const client = await migrationPool.connect();
      migrationDb = client;
      releaseClient = () => client.release();
    } catch (error) {
      await closeMigrationPool();
      throw error;
    }
  }

  const password = process.env.HOPPER_APP_PASSWORD;
  if (password !== undefined && password !== '' && password.length < 16) {
    throw new Error('HOPPER_APP_PASSWORD must be at least 16 characters');
  }

  let lockAcquired = false;
  let migrationFailed = false;
  try {
    await migrationDb.query('SELECT pg_advisory_lock(hashtext($1))', [MIGRATION_LOCK_NAME]);
    lockAcquired = true;
    for (const file of migrationFiles) {
      const ddlSql = fs.readFileSync(path.join(migrationsDir, file), 'utf8');
      // CREATE INDEX CONCURRENTLY cannot run inside a transaction block.
      const transactional = !/CREATE\s+INDEX\s+CONCURRENTLY/i.test(ddlSql);
      if (!transactional) {
        await migrationDb.query(ddlSql);
        continue;
      }
      await migrationDb.query('BEGIN');
      try {
        await migrationDb.query(ddlSql);
        await migrationDb.query('COMMIT');
      } catch (migrationError) {
        try {
          await migrationDb.query('ROLLBACK');
        } catch {
          // Preserve the original migration error.
        }
        throw migrationError;
      }
    }

    const credentialNote = await ensureRuntimeRoleCredential(migrationDb);

    return {
      applied: true,
      details: `${migrationFiles.join(', ')} executed successfully (tables, indexes, HNSW vector index). ${credentialNote}.`,
    };
  } catch (err) {
    migrationFailed = true;
    throw err;
  } finally {
    // BE-019 fail-closed guard: migration 0008 re-applies a committed literal
    // password before 0022 clears it. If a run against a live pool fails mid-way,
    // clear hopper_app's password so the committed literal can never remain active.
    if (migrationFailed && !executor) {
      try {
        await migrationDb.query(`
          DO $$
          BEGIN
            IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'hopper_app') THEN
              ALTER ROLE hopper_app PASSWORD NULL;
            END IF;
          END $$;
        `);
      } catch {
        // Preserve the original migration error.
      }
    }
    if (lockAcquired) {
      try {
        await migrationDb.query('SELECT pg_advisory_unlock(hashtext($1))', [MIGRATION_LOCK_NAME]);
      } catch {
        // The connection is released below; session lock ends with it.
      }
    }
    releaseClient?.();
    await closeMigrationPool?.();
  }
}

/**
 * SEC-003 / M4-01: migration 0008 re-applies a committed default password for the
 * `hopper_app` role on every run, and 0022 clears it again in the same pass.
 * Re-establish the operator-supplied credential afterwards (or leave it cleared)
 * so the committed literal can never stay active after a migration run.
 *
 * The secret is passed as a bind parameter to a SECURITY DEFINER helper, so it
 * never appears in SQL text, postgres logs, or pg_stat_activity.
 */
async function ensureRuntimeRoleCredential(db: DatabaseExecutor): Promise<string> {
  const role = await db.query("SELECT 1 FROM pg_roles WHERE rolname = 'hopper_app'");
  if (role.rowCount === 0) return 'runtime role absent, credential provisioning skipped';

  const password = process.env.HOPPER_APP_PASSWORD;
  if (!password) {
    return 'runtime role password cleared (set HOPPER_APP_PASSWORD to provision login)';
  }
  if (password.length < 16) {
    throw new Error('HOPPER_APP_PASSWORD must be at least 16 characters');
  }
  await db.query('SELECT public.hopper_set_runtime_role_password($1)', [password]);
  return 'runtime role password provisioned from HOPPER_APP_PASSWORD';
}

export async function seedInitialData(
  executor?: DatabaseExecutor,
  rootDir: string = process.cwd()
): Promise<MigrationResult> {
  const seedPath = path.join(rootDir, 'supabase', 'seed.sql');

  if (!fs.existsSync(seedPath)) {
    throw new Error(`Seed file not found at: ${seedPath}`);
  }

  const seedSql = fs.readFileSync(seedPath, 'utf8');
  if (executor) {
    await executor.query(seedSql);
  } else {
    const migrationPool = createMigrationPool();
    try {
      await migrationPool.query(seedSql);
    } finally {
      await migrationPool.end();
    }
  }

  return {
    applied: true,
    details: 'seed.sql executed successfully (demo orgs, repo, and failure signatures seeded).',
  };
}
