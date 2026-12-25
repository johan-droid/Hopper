/**
 * Repository Data Access Repository.
 * Manages GitHub repository records linked to organizations.
 */

import { DatabaseExecutor, getDatabaseExecutor } from '../client.js';
import { Repository, UpsertRepositoryInput } from '../types.js';

export class RepositoryRepository {
  constructor(private executor?: DatabaseExecutor) {}

  private get db(): DatabaseExecutor {
    return this.executor || getDatabaseExecutor();
  }

  async findById(id: string): Promise<Repository | null> {
    const res = await this.db.query<Repository>(
      'SELECT * FROM repositories WHERE id = $1 LIMIT 1',
      [id]
    );
    return res.rows[0] || null;
  }

  async findByGithubRepoId(githubRepoId: number): Promise<Repository | null> {
    const res = await this.db.query<Repository>(
      'SELECT * FROM repositories WHERE github_repo_id = $1 LIMIT 1',
      [githubRepoId]
    );
    return res.rows[0] || null;
  }

  async findByFullName(fullName: string): Promise<Repository | null> {
    const res = await this.db.query<Repository>(
      'SELECT * FROM repositories WHERE full_name = $1 LIMIT 1',
      [fullName]
    );
    return res.rows[0] || null;
  }

  async upsert(input: UpsertRepositoryInput): Promise<Repository> {
    const sql = `
      INSERT INTO repositories (
        org_id,
        github_repo_id,
        full_name,
        default_branch,
        is_active,
        workspace_id
      )
      VALUES ($1, $2, $3, $4, $5, $6)
      ON CONFLICT (github_repo_id)
      DO UPDATE SET
        full_name = EXCLUDED.full_name,
        default_branch = EXCLUDED.default_branch,
        is_active = EXCLUDED.is_active,
        workspace_id = COALESCE(repositories.workspace_id, EXCLUDED.workspace_id)
      RETURNING *;
    `;

    const res = await this.db.query<Repository>(sql, [
      input.orgId,
      input.githubRepoId,
      input.fullName,
      input.defaultBranch || 'main',
      input.isActive ?? true,
      input.workspaceId ?? null,
    ]);

    return res.rows[0];
  }

  private async attachFailureCounts(repos: Repository[]): Promise<Repository[]> {
    if (repos.length === 0) return repos;
    const repoIds = repos.map((r) => r.id);
    const countsRes = await this.db.query<{ repo_id: string; failure_count: number }>(
      `SELECT repo_id, COUNT(*)::int AS failure_count
       FROM workflow_failures
       WHERE repo_id = ANY($1::uuid[])
       GROUP BY repo_id`,
      [repoIds]
    );
    const countMap = new Map(countsRes.rows.map((row) => [row.repo_id, Number(row.failure_count || 0)]));
    return repos.map((repo) => ({
      ...repo,
      failure_count: countMap.get(repo.id) ?? 0,
    }));
  }

  async listByOrgId(
    orgId: string,
    options?: { limit?: number; offset?: number }
  ): Promise<Repository[]> {
    if (options?.limit !== undefined || options?.offset !== undefined) {
      const limit = Math.min(200, Math.max(1, options.limit ?? 100));
      const offset = Math.max(0, options.offset ?? 0);
      const res = await this.db.query<Repository>(
        'SELECT * FROM repositories WHERE org_id = $1 ORDER BY full_name ASC LIMIT $2 OFFSET $3',
        [orgId, limit, offset]
      );
      return this.attachFailureCounts(res.rows);
    }

    const res = await this.db.query<Repository>(
      'SELECT * FROM repositories WHERE org_id = $1 ORDER BY full_name ASC',
      [orgId]
    );
    return this.attachFailureCounts(res.rows);
  }

  async countByOrgId(orgId: string): Promise<number> {
    const res = await this.db.query<{ total: string }>(
      'SELECT COUNT(*)::text AS total FROM repositories WHERE org_id = $1',
      [orgId]
    );
    return Number(res.rows[0]?.total || 0);
  }

  async listByWorkspaceId(
    workspaceId: string,
    options?: { limit?: number; offset?: number }
  ): Promise<Repository[]> {
    if (options?.limit !== undefined || options?.offset !== undefined) {
      const limit = Math.min(200, Math.max(1, options.limit ?? 100));
      const offset = Math.max(0, options.offset ?? 0);
      const res = await this.db.query<Repository>(
        `SELECT r.* FROM repositories r
         LEFT JOIN organizations o ON r.org_id = o.id
         WHERE COALESCE(r.workspace_id, o.workspace_id) = $1
         ORDER BY r.full_name ASC
         LIMIT $2 OFFSET $3`,
        [workspaceId, limit, offset]
      );
      return this.attachFailureCounts(res.rows);
    }

    const res = await this.db.query<Repository>(
      `SELECT r.* FROM repositories r
       LEFT JOIN organizations o ON r.org_id = o.id
       WHERE COALESCE(r.workspace_id, o.workspace_id) = $1
       ORDER BY r.full_name ASC`,
      [workspaceId]
    );
    return this.attachFailureCounts(res.rows);
  }

  async countByWorkspaceId(workspaceId: string): Promise<number> {
    const res = await this.db.query<{ total: string }>(
      `SELECT COUNT(*)::text AS total
       FROM repositories r
       LEFT JOIN organizations o ON r.org_id = o.id
       WHERE COALESCE(r.workspace_id, o.workspace_id) = $1`,
      [workspaceId]
    );
    return Number(res.rows[0]?.total || 0);
  }

  /**
   * Lists deduplicated repositories across all workspaces accessible to `userProfileId`
   * in a single SQL query (eliminates workspace N+1 query loops).
   */
  async listByUserId(
    userProfileId: string,
    options?: { limit?: number; offset?: number }
  ): Promise<Repository[]> {
    const hasPagination = options?.limit !== undefined || options?.offset !== undefined;
    const limit = Math.min(200, Math.max(1, options?.limit ?? 100));
    const offset = Math.max(0, options?.offset ?? 0);
    const params: unknown[] = [userProfileId];
    const limitClause = hasPagination ? 'LIMIT $2 OFFSET $3' : '';
    if (hasPagination) {
      params.push(limit, offset);
    }

    const res = await this.db.query<Repository>(
      `SELECT DISTINCT ON (r.id) r.*
       FROM repositories r
       LEFT JOIN organizations o ON r.org_id = o.id
       JOIN workspaces w ON w.id = COALESCE(r.workspace_id, o.workspace_id)
       LEFT JOIN workspace_members wm ON wm.workspace_id = w.id AND wm.user_id = $1
       WHERE w.owner_id = $1 OR wm.user_id = $1
       ORDER BY r.id, r.full_name ASC
       ${limitClause}`,
      params
    );
    const sorted = res.rows.sort((a, b) => a.full_name.localeCompare(b.full_name));
    return this.attachFailureCounts(sorted);
  }

  async countByUserId(userProfileId: string): Promise<number> {
    const res = await this.db.query<{ total: string }>(
      `SELECT COUNT(DISTINCT r.id)::text AS total
       FROM repositories r
       LEFT JOIN organizations o ON r.org_id = o.id
       JOIN workspaces w ON w.id = COALESCE(r.workspace_id, o.workspace_id)
       LEFT JOIN workspace_members wm ON wm.workspace_id = w.id AND wm.user_id = $1
       WHERE w.owner_id = $1 OR wm.user_id = $1`,
      [userProfileId]
    );
    return Number(res.rows[0]?.total || 0);
  }

  async linkWorkspace(
    repoId: string,
    workspaceId: string,
    expectedWorkspaceId?: string | null
  ): Promise<Repository> {
    const res =
      expectedWorkspaceId !== undefined
        ? await this.db.query<Repository>(
            'UPDATE repositories SET workspace_id = $2 WHERE id = $1 AND workspace_id IS NOT DISTINCT FROM $3 RETURNING *',
            [repoId, workspaceId, expectedWorkspaceId]
          )
        : await this.db.query<Repository>(
            'UPDATE repositories SET workspace_id = $2 WHERE id = $1 RETURNING *',
            [repoId, workspaceId]
          );
    if (!res.rows[0]) {
      throw new Error(
        expectedWorkspaceId !== undefined
          ? `Repository with id ${repoId} was removed or changed during workspace linking`
          : `Repository with id ${repoId} not found`
      );
    }

    // Keep denormalized tenant workspace_id aligned on leaf diagnostic tables (BE-025).
    await this.db.query(
      'UPDATE failure_signatures SET workspace_id = $2 WHERE repo_id = $1 AND workspace_id IS DISTINCT FROM $2',
      [repoId, workspaceId]
    );
    await this.db.query(
      'UPDATE workflow_failures SET workspace_id = $2 WHERE repo_id = $1 AND workspace_id IS DISTINCT FROM $2',
      [repoId, workspaceId]
    );
    await this.db.query(
      `UPDATE diagnostic_reports dr
       SET workspace_id = $2
       FROM workflow_failures wf
       WHERE dr.failure_id = wf.id AND wf.repo_id = $1 AND dr.workspace_id IS DISTINCT FROM $2`,
      [repoId, workspaceId]
    );

    return res.rows[0];
  }

  async deactivateByOrgId(orgId: string): Promise<number> {
    const res = await this.db.query(
      'UPDATE repositories SET is_active = FALSE WHERE org_id = $1',
      [orgId]
    );
    return res.rowCount ?? 0;
  }

  async deactivateByGithubRepoId(githubRepoId: number, orgId?: string): Promise<boolean> {
    const res = orgId
      ? await this.db.query(
          'UPDATE repositories SET is_active = FALSE WHERE github_repo_id = $1 AND org_id = $2',
          [githubRepoId, orgId]
        )
      : await this.db.query(
          'UPDATE repositories SET is_active = FALSE WHERE github_repo_id = $1',
          [githubRepoId]
        );
    return (res.rowCount ?? 0) > 0;
  }

  async updateSyncMetadata(
    githubRepoId: number,
    metadata: {
      visibility?: 'public' | 'private' | 'internal';
      isArchived?: boolean;
      lastSyncedAt?: Date;
      fullName?: string;
      defaultBranch?: string;
    }
  ): Promise<Repository | null> {
    const res = await this.db.query<Repository>(
      `UPDATE repositories
       SET visibility = COALESCE($2, visibility),
           is_archived = COALESCE($3, is_archived),
           last_synced_at = COALESCE($4, last_synced_at),
           full_name = COALESCE($5, full_name),
           default_branch = COALESCE($6, default_branch)
       WHERE github_repo_id = $1
       RETURNING *;`,
      [
        githubRepoId,
        metadata.visibility || null,
        metadata.isArchived ?? null,
        metadata.lastSyncedAt ? metadata.lastSyncedAt.toISOString() : null,
        metadata.fullName || null,
        metadata.defaultBranch || null,
      ]
    );
    return res.rows[0] || null;
  }
}
