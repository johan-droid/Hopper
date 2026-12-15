/**
 * Database Migration & Seeding Runner.
 * Executes initial PostgreSQL + pgvector DDL schema and seed datasets.
 */

import fs from 'node:fs';
import path from 'node:path';
import { DatabaseExecutor, getDatabaseExecutor } from './client.js';

export interface MigrationResult {
  applied: boolean;
  details: string;
}

export async function runMigrations(
  executor?: DatabaseExecutor,
  rootDir: string = process.cwd()
): Promise<MigrationResult> {
  const db = executor || getDatabaseExecutor();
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

  // Each migration is idempotent (IF NOT EXISTS), so applying all files in order is safe.
  for (const file of migrationFiles) {
    const ddlSql = fs.readFileSync(path.join(migrationsDir, file), 'utf8');
    await db.query(ddlSql);
  }

  const credentialNote = await ensureRuntimeRoleCredential(db);

  return {
    applied: true,
    details: `${migrationFiles.join(', ')} executed successfully (tables, indexes, HNSW vector index). ${credentialNote}.`,
  };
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
  const db = executor || getDatabaseExecutor();
  const seedPath = path.join(rootDir, 'supabase', 'seed.sql');

  if (!fs.existsSync(seedPath)) {
    throw new Error(`Seed file not found at: ${seedPath}`);
  }

  const seedSql = fs.readFileSync(seedPath, 'utf8');
  await db.query(seedSql);

  return {
    applied: true,
    details: 'seed.sql executed successfully (demo orgs, repo, and failure signatures seeded).',
  };
}
