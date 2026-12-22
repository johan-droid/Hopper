/**
 * Workspace Data Access Repository.
 * Handles workspace multi-tenant lifecycles, membership, and RBAC associations.
 */

import { DatabaseExecutor, getDatabaseExecutor, withTransaction } from '../client.js';
import {
  Workspace,
  WorkspaceMember,
  CreateWorkspaceInput,
  UpdateWorkspaceInput,
  AddWorkspaceMemberInput,
  UserRole,
} from '../types.js';

export interface WorkspaceMemberDetail extends WorkspaceMember {
  username?: string | null;
  full_name?: string | null;
  avatar_url?: string | null;
}

/** Raised when a demotion or removal would leave a workspace without an owner. */
export class LastOwnerConflictError extends Error {
  readonly code = 'LAST_OWNER_CONFLICT';
  constructor() {
    super('A workspace must retain at least one owner');
    this.name = 'LastOwnerConflictError';
  }
}

/** Raised when a non-owner attempts to grant, change, or remove an owner role. */
export class OwnerPrivilegeRequiredError extends Error {
  readonly code = 'OWNER_PRIVILEGE_REQUIRED';
  constructor(message = 'Only workspace owners can modify an owner role') {
    super(message);
    this.name = 'OwnerPrivilegeRequiredError';
  }
}

/** Raised when the target member row does not exist. */
export class WorkspaceMemberNotFoundError extends Error {
  readonly code = 'WORKSPACE_MEMBER_NOT_FOUND';
  constructor(workspaceId: string, userId: string) {
    super(`Member with user_id ${userId} not found in workspace ${workspaceId}`);
    this.name = 'WorkspaceMemberNotFoundError';
  }
}

export class WorkspaceRepository {
  constructor(private executor?: DatabaseExecutor) {}

  private get db(): DatabaseExecutor {
    return this.executor || getDatabaseExecutor();
  }

  async findById(id: string): Promise<Workspace | null> {
    const res = await this.db.query<Workspace>(
      'SELECT * FROM workspaces WHERE id = $1 LIMIT 1',
      [id]
    );
    return res.rows[0] || null;
  }

  async listByUserId(userProfileId: string): Promise<Workspace[]> {
    const sql = `
      SELECT DISTINCT w.*
      FROM workspaces w
      LEFT JOIN workspace_members wm ON w.id = wm.workspace_id
      WHERE w.owner_id = $1 OR wm.user_id = $1
      ORDER BY w.created_at DESC
    `;
    const res = await this.db.query<Workspace>(sql, [userProfileId]);
    return res.rows;
  }

  async create(input: CreateWorkspaceInput): Promise<Workspace> {
    const execute = async (db: DatabaseExecutor) => {
      const sql = `
        INSERT INTO workspaces (name, type, owner_id, parent_workspace_id, description, is_public)
        VALUES ($1, $2, $3, $4, $5, $6)
        RETURNING *
      `;
      const res = await db.query<Workspace>(sql, [
        input.name,
        input.type || 'organization',
        input.ownerId,
        input.parentWorkspaceId || null,
        input.description || null,
        input.isPublic || false,
      ]);
      const workspace = res.rows[0];

      // Automatically assign owner as member with 'owner' role inside the same atomic transaction
      const memberSql = `
        INSERT INTO workspace_members (workspace_id, user_id, role)
        VALUES ($1, $2, $3)
        ON CONFLICT (workspace_id, user_id) DO UPDATE SET role = EXCLUDED.role
        RETURNING *
      `;
      await db.query(memberSql, [
        workspace.id,
        input.ownerId,
        'owner',
      ]);

      return workspace;
    };

    if (this.executor) {
      return execute(this.executor);
    }
    return withTransaction((tx) => execute(tx));
  }

  async update(id: string, input: UpdateWorkspaceInput): Promise<Workspace> {
    const updates: string[] = [];
    const values: any[] = [];
    let paramIndex = 1;

    if (input.name !== undefined) {
      updates.push(`name = $${paramIndex++}`);
      values.push(input.name);
    }
    if (input.description !== undefined) {
      updates.push(`description = $${paramIndex++}`);
      values.push(input.description);
    }
    if (input.isPublic !== undefined) {
      updates.push(`is_public = $${paramIndex++}`);
      values.push(input.isPublic);
    }

    updates.push(`updated_at = NOW()`);
    values.push(id);

    const sql = `UPDATE workspaces SET ${updates.join(', ')} WHERE id = $${paramIndex} RETURNING *`;
    const res = await this.db.query<Workspace>(sql, values);
    if (!res.rows[0]) {
      throw new Error(`Workspace with id ${id} not found`);
    }
    return res.rows[0];
  }

  async delete(id: string): Promise<boolean> {
    const res = await this.db.query('DELETE FROM workspaces WHERE id = $1', [id]);
    return (res.rowCount ?? 0) > 0;
  }

  async getMembers(workspaceId: string): Promise<WorkspaceMemberDetail[]> {
    const sql = `
      SELECT 
        wm.*,
        up.username,
        up.full_name,
        up.avatar_url
      FROM workspace_members wm
      JOIN user_profiles up ON wm.user_id = up.id
      WHERE wm.workspace_id = $1
      ORDER BY wm.joined_at ASC
    `;
    const res = await this.db.query<WorkspaceMemberDetail>(sql, [workspaceId]);
    return res.rows;
  }

  async addMember(input: AddWorkspaceMemberInput): Promise<WorkspaceMember> {
    const sql = `
      INSERT INTO workspace_members (workspace_id, user_id, role)
      VALUES ($1, $2, $3)
      ON CONFLICT (workspace_id, user_id) DO UPDATE SET role = EXCLUDED.role
      RETURNING *
    `;
    const res = await this.db.query<WorkspaceMember>(sql, [
      input.workspaceId,
      input.userId,
      input.role,
    ]);
    return res.rows[0];
  }

  async removeMember(workspaceId: string, userId: string): Promise<boolean> {
    const sql = 'DELETE FROM workspace_members WHERE workspace_id = $1 AND user_id = $2';
    const res = await this.db.query(sql, [workspaceId, userId]);
    return (res.rowCount ?? 0) > 0;
  }

  async updateMemberRole(workspaceId: string, userId: string, role: UserRole): Promise<WorkspaceMember> {
    const sql = `
      UPDATE workspace_members 
      SET role = $1 
      WHERE workspace_id = $2 AND user_id = $3 
      RETURNING *
    `;
    const res = await this.db.query<WorkspaceMember>(sql, [role, workspaceId, userId]);
    if (!res.rows[0]) {
      throw new Error(`Member with user_id ${userId} not found in workspace ${workspaceId}`);
    }
    return res.rows[0];
  }

  /**
   * Serialises owner-invariant mutations for one workspace inside the active
   * transaction. A per-workspace advisory lock makes concurrent demotions or
   * removals of the last two owners run one after the other, so the owner
   * count check and the mutation always see the same committed state.
   */
  private async lockWorkspaceOwnerInvariant(
    db: DatabaseExecutor,
    workspaceId: string
  ): Promise<{ ownerId: string | null; ownerSet: Set<string> } | null> {
    await db.query('SELECT pg_advisory_xact_lock(hashtextextended($1, 0))', [
      `hopper:workspace-owner-invariant:${workspaceId}`,
    ]);

    const workspace = await db.query<{ owner_id: string | null }>(
      'SELECT owner_id FROM workspaces WHERE id = $1 FOR UPDATE',
      [workspaceId]
    );
    if (!workspace.rows[0]) return null;
    const ownerId = workspace.rows[0].owner_id ?? null;

    const members = await db.query<{ user_id: string }>(
      `SELECT user_id FROM workspace_members
        WHERE workspace_id = $1 AND role = 'owner'
        FOR UPDATE`,
      [workspaceId]
    );

    // `workspaces.owner_id` is always an owner (mirrors getUserRoleInWorkspace),
    // so the effective owner set is the member owners plus the explicit owner.
    const ownerSet = new Set(members.rows.map((row) => row.user_id));
    if (ownerId) ownerSet.add(ownerId);
    return { ownerId, ownerSet };
  }

  /**
   * Ensures an owner-removing mutation never leaves zero owners. When the
   * explicit workspace owner loses the owner role, ownership transfers to a
   * remaining owner member. Returns the next explicit owner id when a transfer
   * is required.
   */
  private assertOwnerRemains(
    invariant: { ownerId: string | null; ownerSet: Set<string> } | null,
    userId: string
  ): string | null {
    if (!invariant) return null;
    const remaining = new Set(invariant.ownerSet);
    remaining.delete(userId);
    if (remaining.size === 0) {
      throw new LastOwnerConflictError();
    }
    if (invariant.ownerId === userId) {
      const nextOwner = [...remaining][0];
      return nextOwner ?? null;
    }
    return null;
  }

  /**
   * Atomically adds or updates a member role inside the workspace advisory-lock
   * transaction so concurrent owner promotions cannot be overwritten by an admin
   * or bypass the last-owner invariant.
   */
  async addMemberGuarded(
    input: AddWorkspaceMemberInput,
    options: { actorIsOwner: boolean }
  ): Promise<WorkspaceMember> {
    const execute = async (db: DatabaseExecutor): Promise<WorkspaceMember> => {
      const invariant = await this.lockWorkspaceOwnerInvariant(db, input.workspaceId);

      if (input.role === 'owner' && !options.actorIsOwner) {
        throw new OwnerPrivilegeRequiredError('Only workspace owners can grant the owner role');
      }

      const current = await db.query<{ role: UserRole }>(
        `SELECT role FROM workspace_members
          WHERE workspace_id = $1 AND user_id = $2
          FOR UPDATE`,
        [input.workspaceId, input.userId]
      );
      const isCurrentOwner =
        current.rows[0]?.role === 'owner' || invariant?.ownerId === input.userId;

      if (isCurrentOwner && !options.actorIsOwner) {
        throw new OwnerPrivilegeRequiredError('Only workspace owners can change an owner role');
      }

      let nextOwnerId: string | null = null;
      if (isCurrentOwner && input.role !== 'owner') {
        nextOwnerId = this.assertOwnerRemains(invariant, input.userId);
      }

      const res = await db.query<WorkspaceMember>(
        `INSERT INTO workspace_members (workspace_id, user_id, role)
         VALUES ($1, $2, $3)
         ON CONFLICT (workspace_id, user_id) DO UPDATE SET role = EXCLUDED.role
         RETURNING *`,
        [input.workspaceId, input.userId, input.role]
      );
      if (nextOwnerId) {
        await db.query(
          'UPDATE workspaces SET owner_id = $2, updated_at = NOW() WHERE id = $1',
          [input.workspaceId, nextOwnerId]
        );
      }
      return res.rows[0];
    };

    if (this.executor) {
      return execute(this.executor);
    }
    return withTransaction((tx) => execute(tx));
  }

  /**
   * Atomically changes a member role while preserving the last-owner invariant.
   * Throws LastOwnerConflictError instead of leaving the workspace ownerless.
   */
  async updateMemberRoleGuarded(
    workspaceId: string,
    userId: string,
    role: UserRole,
    options?: { actorIsOwner?: boolean }
  ): Promise<WorkspaceMember> {
    const execute = async (db: DatabaseExecutor): Promise<WorkspaceMember> => {
      const invariant = await this.lockWorkspaceOwnerInvariant(db, workspaceId);

      const current = await db.query<{ role: UserRole }>(
        `SELECT role FROM workspace_members
          WHERE workspace_id = $1 AND user_id = $2
          FOR UPDATE`,
        [workspaceId, userId]
      );
      if (!current.rows[0]) {
        throw new WorkspaceMemberNotFoundError(workspaceId, userId);
      }

      const isCurrentOwner =
        current.rows[0].role === 'owner' || invariant?.ownerId === userId;
      if (
        options?.actorIsOwner === false &&
        (role === 'owner' || isCurrentOwner)
      ) {
        throw new OwnerPrivilegeRequiredError('Only workspace owners can change an owner role');
      }

      let nextOwnerId: string | null = null;
      if (isCurrentOwner && role !== 'owner') {
        nextOwnerId = this.assertOwnerRemains(invariant, userId);
      }

      const updated = await db.query<WorkspaceMember>(
        `UPDATE workspace_members
            SET role = $1
          WHERE workspace_id = $2 AND user_id = $3
          RETURNING *`,
        [role, workspaceId, userId]
      );
      if (nextOwnerId) {
        await db.query(
          'UPDATE workspaces SET owner_id = $2, updated_at = NOW() WHERE id = $1',
          [workspaceId, nextOwnerId]
        );
      }
      return updated.rows[0];
    };

    if (this.executor) {
      return execute(this.executor);
    }
    return withTransaction((tx) => execute(tx));
  }

  /**
   * Atomically removes a member while preserving the last-owner invariant.
   * Returns false when the member does not exist.
   */
  async removeMemberGuarded(
    workspaceId: string,
    userId: string,
    options?: { actorIsOwner?: boolean }
  ): Promise<boolean> {
    const execute = async (db: DatabaseExecutor): Promise<boolean> => {
      const invariant = await this.lockWorkspaceOwnerInvariant(db, workspaceId);

      const current = await db.query<{ role: UserRole }>(
        `SELECT role FROM workspace_members
          WHERE workspace_id = $1 AND user_id = $2
          FOR UPDATE`,
        [workspaceId, userId]
      );
      if (!current.rows[0]) {
        return false;
      }

      const isCurrentOwner =
        current.rows[0].role === 'owner' || invariant?.ownerId === userId;
      if (options?.actorIsOwner === false && isCurrentOwner) {
        throw new OwnerPrivilegeRequiredError('Only workspace owners can remove an owner');
      }

      let nextOwnerId: string | null = null;
      if (isCurrentOwner) {
        nextOwnerId = this.assertOwnerRemains(invariant, userId);
      }

      const deleted = await db.query(
        'DELETE FROM workspace_members WHERE workspace_id = $1 AND user_id = $2',
        [workspaceId, userId]
      );
      if (nextOwnerId) {
        await db.query(
          'UPDATE workspaces SET owner_id = $2, updated_at = NOW() WHERE id = $1',
          [workspaceId, nextOwnerId]
        );
      }
      return (deleted.rowCount ?? 0) > 0;
    };

    if (this.executor) {
      return execute(this.executor);
    }
    return withTransaction((tx) => execute(tx));
  }

  async getUserRoleInWorkspace(workspaceId: string, userProfileId: string): Promise<UserRole | null> {
    const ownerRes = await this.db.query<{ owner_id: string }>(
      'SELECT owner_id FROM workspaces WHERE id = $1 LIMIT 1',
      [workspaceId]
    );
    if (ownerRes.rows[0]?.owner_id === userProfileId) {
      return 'owner';
    }

    const sql = `
      SELECT role FROM workspace_members 
      WHERE workspace_id = $1 AND user_id = $2 
      LIMIT 1
    `;
    const res = await this.db.query<{ role: UserRole }>(sql, [workspaceId, userProfileId]);
    if (res.rows[0]?.role) {
      return res.rows[0].role;
    }

    return null;
  }

  /**
   * Returns the user's personal workspace, creating it exactly once.
   *
   * Onboarding must never dead-end on "no workspace", but concurrent first
   * requests (parallel API calls right after a login redirect) must not create
   * duplicate personal tenants. A per-profile advisory lock serialises the
   * check-and-create, so the second caller observes the first caller's row.
   */
  async ensurePersonalWorkspace(
    ownerId: string,
    options: { displayName?: string | null } = {}
  ): Promise<Workspace> {
    const execute = async (db: DatabaseExecutor): Promise<Workspace> => {
      await db.query('SELECT pg_advisory_xact_lock(hashtextextended($1, 0))', [
        `hopper:personal-workspace:${ownerId}`,
      ]);

      const existing = await db.query<Workspace>(
        `SELECT * FROM workspaces WHERE owner_id = $1 ORDER BY created_at ASC LIMIT 1`,
        [ownerId]
      );
      if (existing.rows[0]) {
        return existing.rows[0];
      }

      const label = (options.displayName || '').trim();
      const created = await db.query<Workspace>(
        `INSERT INTO workspaces (name, type, owner_id, description, is_public)
         VALUES ($1, 'personal', $2, $3, FALSE)
         RETURNING *`,
        [
          label ? `${label}'s Workspace` : 'My Workspace',
          ownerId,
          'Default personal workspace',
        ]
      );
      const workspace = created.rows[0];
      await db.query(
        `INSERT INTO workspace_members (workspace_id, user_id, role)
         VALUES ($1, $2, 'owner')
         ON CONFLICT (workspace_id, user_id) DO UPDATE SET role = 'owner'`,
        [workspace.id, ownerId]
      );
      return workspace;
    };

    if (this.executor) {
      return execute(this.executor);
    }
    return withTransaction((tx) => execute(tx));
  }
}

