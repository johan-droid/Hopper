#!/usr/bin/env node
/**
 * CI-only PostgreSQL role bootstrap for disposable pgvector/pg16 containers.
 *
 * Supabase Cloud provisions `anon` and `authenticated` roles by default, whereas
 * upstream `pgvector/pgvector:pg16` does not. Migrations 0016, 0017, 0019, 0021,
 * 0022, and 0024 reference `anon` and `authenticated` (with 0022 revoking
 * function EXECUTE directly from those roles).
 *
 * This script idempotently creates only those two least-privilege NOLOGIN roles
 * before migrations run in CI / disposable test databases. It refuses to run in
 * production environments.
 */

import { createRequire } from 'node:module';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

if (process.env.NODE_ENV === 'production') {
  console.error('[CI Bootstrap] Refusing to run CI role bootstrap in NODE_ENV=production.');
  process.exit(1);
}

const connectionString = process.env.DIRECT_URL || process.env.DATABASE_URL;
if (!connectionString) {
  console.error('[CI Bootstrap] DATABASE_URL or DIRECT_URL is required.');
  process.exit(1);
}

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const require = createRequire(path.resolve(__dirname, '../../backend/package.json'));
const { Client } = require('pg');

const SQL = `
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon') THEN
    CREATE ROLE anon NOLOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOINHERIT;
  END IF;

  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'authenticated') THEN
    CREATE ROLE authenticated NOLOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOINHERIT;
  END IF;
END $$;
`;

const client = new Client({ connectionString });
try {
  await client.connect();
  await client.query(SQL);
  console.log('[CI Bootstrap] Provisioned least-privilege Supabase compatibility roles (anon, authenticated).');
} finally {
  await client.end().catch(() => undefined);
}
