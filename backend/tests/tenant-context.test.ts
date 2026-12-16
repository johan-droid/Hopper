import { describe, it, expect } from 'vitest';
import { withTenantContext, withWorkspaceContext, query } from '../src/db/client.js';

describe('Transaction-Local Tenant Context & Pool Isolation', () => {
  it('fails closed when userId or workspaceId is missing', async () => {
    await expect(withTenantContext('', async () => 'nope')).rejects.toThrow(
      /Missing tenant context: userId is required/
    );
    await expect(withTenantContext('   ', async () => 'nope')).rejects.toThrow(
      /Missing tenant context: userId is required/
    );
    await expect(withWorkspaceContext('user-1', '', async () => 'nope')).rejects.toThrow(
      /Missing tenant context: workspaceId is required/
    );
    await expect(withWorkspaceContext('', 'ws-1', async () => 'nope')).rejects.toThrow(
      /Missing tenant context: userId is required/
    );
  });

  it('scopes tenant settings transaction-locally and never leaks across pooled connections', async () => {
    const inside = await withWorkspaceContext('user-tenant-a', 'ws-tenant-a', async (exec) => {
      const res = await exec.query<{ sub: string; ws: string }>(
        "SELECT current_setting('request.jwt.claim.sub', true) AS sub, current_setting('app.current_workspace_id', true) AS ws"
      );
      return res.rows[0];
    });

    expect(inside.sub).toBe('user-tenant-a');
    expect(inside.ws).toBe('ws-tenant-a');

    // Subsequent pooled query outside the transaction must see empty settings
    const afterCommit = await query<{ sub: string; ws: string }>(
      "SELECT current_setting('request.jwt.claim.sub', true) AS sub, current_setting('app.current_workspace_id', true) AS ws"
    );
    expect(afterCommit.rows[0].sub || '').toBe('');
    expect(afterCommit.rows[0].ws || '').toBe('');

    // Rolled-back transaction must also not leak
    await expect(
      withWorkspaceContext('user-tenant-b', 'ws-tenant-b', async () => {
        throw new Error('forced rollback');
      })
    ).rejects.toThrow('forced rollback');

    const afterRollback = await query<{ sub: string; ws: string }>(
      "SELECT current_setting('request.jwt.claim.sub', true) AS sub, current_setting('app.current_workspace_id', true) AS ws"
    );
    expect(afterRollback.rows[0].sub || '').toBe('');
    expect(afterRollback.rows[0].ws || '').toBe('');
  });

  it('evaluates auth.uid() and workspace RLS helpers strictly within the active tenant transaction', async () => {
    const tenantA = 'aaaaaaaa-1111-2222-3333-444444444444';
    const tenantB = 'bbbbbbbb-1111-2222-3333-444444444444';

    const uidInsideA = await withTenantContext(tenantA, async (exec) => {
      const res = await exec.query<{ uid: string | null }>('SELECT auth.uid()::text AS uid');
      return res.rows[0]?.uid ?? null;
    });
    expect(uidInsideA).toBe(tenantA);

    const uidInsideB = await withTenantContext(tenantB, async (exec) => {
      const res = await exec.query<{ uid: string | null }>('SELECT auth.uid()::text AS uid');
      return res.rows[0]?.uid ?? null;
    });
    expect(uidInsideB).toBe(tenantB);

    // Pooled connection outside tenant context must have null auth.uid() (fail closed)
    const outside = await query<{ uid: string | null }>('SELECT auth.uid()::text AS uid');
    expect(outside.rows[0]?.uid ?? null).toBeNull();
  });
});
