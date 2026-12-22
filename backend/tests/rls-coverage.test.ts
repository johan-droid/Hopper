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

  it('blocks cross-tenant NULL-workspace repository inserts and profile privilege self-escalation under hopper_app (BE-023)', async () => {
    const roleRes = await pool.query("SELECT 1 FROM pg_roles WHERE rolname = 'hopper_app'");
    if (roleRes.rowCount === 0) return;

    const client = await pool.connect();
    try {
      await client.query('BEGIN');
      await client.query(
        `INSERT INTO auth.users (id, email) VALUES
           ('11111111-1111-4111-8111-111111111123', 'a23@audit.local'),
           ('22222222-2222-4222-8222-222222222223', 'b23@audit.local')`
      );
      await client.query(
        `INSERT INTO user_profiles (id, user_id, username, role) VALUES
           ('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaa23', '11111111-1111-4111-8111-111111111123', 'audit_a23', 'developer'),
           ('bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbb23', '22222222-2222-4222-8222-222222222223', 'audit_b23', 'developer')`
      );
      await client.query(
        `INSERT INTO workspaces (id, name, type, owner_id, is_public) VALUES
           ('aaaa0000-0000-4000-8000-000000000023', 'WS A23', 'organization', 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaa23', false),
           ('bbbb0000-0000-4000-8000-000000000023', 'WS B23', 'organization', 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbb23', false)`
      );
      await client.query(
        `INSERT INTO workspace_members (workspace_id, user_id, role) VALUES
           ('aaaa0000-0000-4000-8000-000000000023', 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaa23', 'owner'),
           ('bbbb0000-0000-4000-8000-000000000023', 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbb23', 'owner')`
      );
      await client.query(
        `INSERT INTO organizations (id, workspace_id, github_installation_id, github_account_login, github_account_type) VALUES
           ('bbbb1111-0000-4000-8000-000000000023', 'bbbb0000-0000-4000-8000-000000000023', 9900023, 'audit-org-b23', 'Organization')`
      );

      await client.query('SET LOCAL ROLE hopper_app');
      await client.query(
        "SELECT set_config('request.jwt.claim.sub', '11111111-1111-4111-8111-111111111123', true)"
      );

      // Tenant A MUST NOT insert a NULL-workspace repo under Tenant B's org
      await client.query('SAVEPOINT sp_repo');
      await expect(
        client.query(
          `INSERT INTO repositories (org_id, workspace_id, github_repo_id, full_name)
           VALUES ('bbbb1111-0000-4000-8000-000000000023', NULL, 9900923, 'evil/null-ws')`
        )
      ).rejects.toThrow(/row-level security/i);
      await client.query('ROLLBACK TO SAVEPOINT sp_repo');

      // Tenant A MUST NOT self-escalate protected privilege columns
      await client.query('SAVEPOINT sp_priv');
      await expect(
        client.query(
          `UPDATE user_profiles
           SET role = 'owner', is_feedback_admin = true, is_security_reviewer = true
           WHERE id = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaa23'`
        )
      ).rejects.toThrow(/protected user profile privilege/i);
      await client.query('ROLLBACK TO SAVEPOINT sp_priv');
    } finally {
      await client.query('ROLLBACK').catch(() => undefined);
      client.release();
    }
  });
});
