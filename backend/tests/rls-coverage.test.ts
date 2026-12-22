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

  it('grants no custom function EXECUTE privilege to PUBLIC, anon, or authenticated (BE-017)', async () => {
    const { rows } = await pool.query<{ proname: string; anon_exec: boolean; auth_exec: boolean; pub_exec: boolean }>(`
      SELECT p.proname,
             CASE WHEN EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon')
                  THEN has_function_privilege('anon', p.oid, 'EXECUTE')
                  ELSE false END AS anon_exec,
             CASE WHEN EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'authenticated')
                  THEN has_function_privilege('authenticated', p.oid, 'EXECUTE')
                  ELSE false END AS auth_exec,
             EXISTS (
               SELECT 1
               FROM aclexplode(COALESCE(p.proacl, acldefault('f', p.proowner))) priv
               WHERE priv.grantee = 0 AND priv.privilege_type = 'EXECUTE'
             ) AS pub_exec
      FROM pg_proc p
      JOIN pg_namespace n ON n.oid = p.pronamespace
      WHERE n.nspname = 'public'
        AND (
          p.proname LIKE 'hopper_%'
          OR p.proname LIKE 'get_user_%'
          OR p.proname LIKE 'is_workspace_%'
          OR p.proname LIKE 'inherit_%'
          OR p.proname LIKE 'trg_%'
        )
      ORDER BY p.proname
    `);

    const exposed = rows.filter((r) => r.anon_exec || r.auth_exec || r.pub_exec);
    expect(exposed, 'custom functions remain executable by PUBLIC/anon/authenticated').toEqual([]);
  });

  it('allows hopper_app runtime role to persist AI gateway telemetry and circuit state (BE-018)', async () => {
    const roleRes = await pool.query("SELECT 1 FROM pg_roles WHERE rolname = 'hopper_app'");
    if (roleRes.rowCount === 0) return;

    const client = await pool.connect();
    try {
      await client.query('BEGIN');
      await client.query('SET LOCAL ROLE hopper_app');
      await client.query(
        `INSERT INTO ai_circuit_breakers (provider_id, state) VALUES ('__rls_probe__', 'closed')`
      );
      await client.query(
        `INSERT INTO ai_gateway_requests (request_id, task_id, task_type, provider_id, model, status)
         VALUES ('00000000-0000-0000-0000-000000009998'::uuid, 'probe', 'diagnosis', 'groq', 'probe', 'success')`
      );
    } finally {
      await client.query('ROLLBACK').catch(() => undefined);
      client.release();
    }
  });
});
