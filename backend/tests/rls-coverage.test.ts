/**
 * Regression guard for the tenant-isolation boundary.
 *
 * The product's only data path is the Express API. Supabase's PostgREST
 * endpoint is reachable with the public anon key, so every table in `public`
 * must either be covered by RLS or have no grants for `anon`/`authenticated`.
 * Migration 0016 revoked those grants and enabled RLS on the infrastructure
 * tables (queue, dead letters, webhook dedup, rate limits, locks).
 */
import { describe, it, expect, afterAll } from 'vitest';
import { getDatabasePool } from '../src/db/client.js';

const pool = getDatabasePool();

afterAll(async () => {
  await pool.end().catch(() => undefined);
});

describe('RLS coverage', () => {
  it('enables RLS on every public table', async () => {
    const { rows } = await pool.query<{ tablename: string }>(
      "select tablename from pg_tables where schemaname = 'public' and not rowsecurity order by 1"
    );
    expect(rows.map((row) => row.tablename)).toEqual([]);
  });

  it('grants no table access to anon or authenticated', async () => {
    const roles = await pool.query<{ rolname: string }>(
      "select rolname from pg_roles where rolname in ('anon', 'authenticated')"
    );

    for (const role of roles.rows) {
      const { rows } = await pool.query(
        `select table_name, privilege_type
           from information_schema.role_table_grants
          where grantee = $1
            and table_schema = 'public'
            and privilege_type in ('SELECT', 'INSERT', 'UPDATE', 'DELETE', 'TRUNCATE', 'REFERENCES', 'TRIGGER')`,
        [role.rolname]
      );
      expect(rows, `${role.rolname} still holds public-schema table grants`).toEqual([]);
    }
  });
});
