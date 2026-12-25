/**
 * Organization Data Access Repository.
 * Handles tenant lifecycle and GitHub installation mappings.
 */

import { DatabaseExecutor, getDatabaseExecutor } from '../client.js';
import { Organization, PlanTier, UpsertOrganizationInput } from '../types.js';

export class OrganizationRepository {
  constructor(private executor?: DatabaseExecutor) {}

  private get db(): DatabaseExecutor {
    return this.executor || getDatabaseExecutor();
  }

  async findById(id: string): Promise<Organization | null> {
    const res = await this.db.query<Organization>(
      'SELECT * FROM organizations WHERE id = $1 LIMIT 1',
      [id]
    );
    return res.rows[0] || null;
  }

  async findByGithubInstallationId(installationId: number): Promise<Organization | null> {
    const res = await this.db.query<Organization>(
      'SELECT * FROM organizations WHERE github_installation_id = $1 LIMIT 1',
      [installationId]
    );
    return res.rows[0] || null;
  }

  async findByLogin(login: string): Promise<Organization | null> {
    const res = await this.db.query<Organization>(
      'SELECT * FROM organizations WHERE LOWER(github_account_login) = LOWER($1) LIMIT 1',
      [login]
    );
    return res.rows[0] || null;
  }

  /**
   * Attaches a real GitHub App installation ID to an existing organization row
   * (e.g. one previously seeded by OAuth user sync using githubUser.id) while
   * preserving its UUID, workspace_id, and linked repositories.
   */
  async attachInstallationId(input: {
    id: string;
    githubInstallationId: number;
    permissions?: Record<string, string>;
    repositorySelection?: 'all' | 'selected';
  }): Promise<Organization | null> {
    const res = await this.db.query<Organization>(
      `UPDATE organizations
       SET github_installation_id = $2,
           installation_status = 'active',
           permissions = COALESCE($3::jsonb, permissions),
           repository_selection = COALESCE($4, repository_selection),
           updated_at = NOW()
       WHERE id = $1
       RETURNING *`,
      [
        input.id,
        input.githubInstallationId,
        input.permissions ? JSON.stringify(input.permissions) : null,
        input.repositorySelection ?? null,
      ]
    );
    return res.rows[0] || null;
  }

  async findByWorkspaceId(workspaceId: string): Promise<Organization[]> {
    const res = await this.db.query<Organization>(
      'SELECT * FROM organizations WHERE workspace_id = $1 ORDER BY created_at DESC',
      [workspaceId]
    );
    return res.rows;
  }

  async linkWorkspace(orgId: string, workspaceId: string, expectedWorkspaceId: string | null): Promise<Organization> {
    const sql = `
      UPDATE organizations
      SET workspace_id = $2, updated_at = NOW()
      WHERE id = $1 AND workspace_id IS NOT DISTINCT FROM $3
      RETURNING *;
    `;
    const res = await this.db.query<Organization>(sql, [orgId, workspaceId, expectedWorkspaceId]);
    if (!res.rows[0]) {
      throw new Error(`Organization with id ${orgId} was removed or changed during workspace linking`);
    }

    // Also update all existing repositories for this organization to link to this workspace
    await this.db.query(
      'UPDATE repositories SET workspace_id = $2 WHERE org_id = $1 AND workspace_id IS NULL',
      [orgId, workspaceId]
    );
    // Propagate denormalized workspace_id to leaf diagnostic tables for unlinked rows (BE-025).
    await this.db.query(
      `UPDATE failure_signatures fs
       SET workspace_id = $2
       FROM repositories r
       WHERE fs.repo_id = r.id AND r.org_id = $1 AND r.workspace_id = $2 AND fs.workspace_id IS NULL`,
      [orgId, workspaceId]
    );
    await this.db.query(
      `UPDATE workflow_failures wf
       SET workspace_id = $2
       FROM repositories r
       WHERE wf.repo_id = r.id AND r.org_id = $1 AND r.workspace_id = $2 AND wf.workspace_id IS NULL`,
      [orgId, workspaceId]
    );
    await this.db.query(
      `UPDATE diagnostic_reports dr
       SET workspace_id = $2
       FROM workflow_failures wf
       JOIN repositories r ON r.id = wf.repo_id
       WHERE dr.failure_id = wf.id AND r.org_id = $1 AND r.workspace_id = $2 AND dr.workspace_id IS NULL`,
      [orgId, workspaceId]
    );

    return res.rows[0];
  }

  async upsert(input: UpsertOrganizationInput): Promise<Organization> {
    // Hopper is free for all users: no paid tiers or commercial quotas exist.
    const sql = `
      INSERT INTO organizations (
        github_installation_id,
        github_account_login,
        github_account_type,
        plan,
        workspace_id,
        installation_status,
        permissions,
        repository_selection
      )
      VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
      ON CONFLICT (github_installation_id)
      DO UPDATE SET
        github_account_login = EXCLUDED.github_account_login,
        github_account_type = EXCLUDED.github_account_type,
        installation_status = EXCLUDED.installation_status,
        permissions = COALESCE(EXCLUDED.permissions, organizations.permissions),
        repository_selection = COALESCE(EXCLUDED.repository_selection, organizations.repository_selection),
        workspace_id = COALESCE(organizations.workspace_id, EXCLUDED.workspace_id),
        updated_at = NOW()
      RETURNING *;
    `;

    try {
      const res = await this.db.query<Organization>(sql, [
        input.githubInstallationId,
        input.githubAccountLogin,
        input.githubAccountType,
        input.plan || 'free',
        input.workspaceId ?? null,
        (input as any).installationStatus || 'active',
        JSON.stringify((input as any).permissions || {}),
        (input as any).repositorySelection || 'all',
      ]);

      return res.rows[0];
    } catch (err: any) {
      // Graceful fallback if migration 0013 (installation_status) has not yet been applied
      if (err?.code === '42703' || String(err?.message || '').includes('installation_status')) {
        console.warn('[OrganizationRepository] Column installation_status missing; falling back to pre-0013 upsert. Run `npm run migrate` to apply 0013+.');
        const legacySql = `
          INSERT INTO organizations (
            github_installation_id,
            github_account_login,
            github_account_type,
            plan,
            workspace_id
          )
          VALUES ($1, $2, $3, $4, $5)
          ON CONFLICT (github_installation_id)
          DO UPDATE SET
            github_account_login = EXCLUDED.github_account_login,
            github_account_type = EXCLUDED.github_account_type,
            workspace_id = COALESCE(organizations.workspace_id, EXCLUDED.workspace_id),
            updated_at = NOW()
          RETURNING *;
        `;
        const legacyRes = await this.db.query<Organization>(legacySql, [
          input.githubInstallationId,
          input.githubAccountLogin,
          input.githubAccountType,
          input.plan || 'free',
          input.workspaceId ?? null,
        ]);
        return legacyRes.rows[0];
      }
      throw err;
    }
  }

  async updateInstallationStatus(
    installationId: number,
    status: 'active' | 'suspended' | 'deleted',
    metadata: {
      permissions?: any;
      repositorySelection?: string;
    } = {}
  ): Promise<Organization | null> {
    const isSuspended = status === 'suspended';
    const sql = `
      UPDATE organizations
      SET 
        installation_status = $2,
        suspended_at = CASE WHEN $3 = TRUE THEN NOW() ELSE NULL END,
        permissions = COALESCE($4, permissions),
        repository_selection = COALESCE($5, repository_selection),
        updated_at = NOW()
      WHERE github_installation_id = $1
      RETURNING *;
    `;

    const res = await this.db.query<Organization>(sql, [
      installationId,
      status,
      isSuspended,
      metadata.permissions ? JSON.stringify(metadata.permissions) : null,
      metadata.repositorySelection || null,
    ]);

    return res.rows[0] || null;
  }

  async recordAuditEvent(params: {
    organizationId?: string | null;
    installationId?: number | null;
    eventType: string;
    actorLogin?: string | null;
    details?: any;
    ipAddress?: string | null;
  }): Promise<void> {
    try {
      const sql = `
        INSERT INTO github_integration_audit_events (
          organization_id, installation_id, event_type, actor_login, details, ip_address
        ) VALUES ($1, $2, $3, $4, $5, $6);
      `;
      await this.db.query(sql, [
        params.organizationId || null,
        params.installationId || null,
        params.eventType,
        params.actorLogin || null,
        JSON.stringify(params.details || {}),
        params.ipAddress || null,
      ]);
    } catch {
      // Non-fatal if offline
    }
  }

  async updateSlackWebhook(orgId: string, slackWebhookUrl: string | null): Promise<Organization> {
    const sql = 'UPDATE organizations SET slack_webhook_url = $2, updated_at = NOW() WHERE id = $1 RETURNING *';
    const res = await this.db.query<Organization>(sql, [orgId, slackWebhookUrl]);
    if (!res.rows[0]) {
      throw new Error(`Organization with id ${orgId} not found`);
    }
    return res.rows[0];
  }

  async updateDiscordWebhook(orgId: string, discordWebhookUrl: string | null): Promise<Organization> {
    const sql = 'UPDATE organizations SET discord_webhook_url = $2, updated_at = NOW() WHERE id = $1 RETURNING *';
    const res = await this.db.query<Organization>(sql, [orgId, discordWebhookUrl]);
    if (!res.rows[0]) {
      throw new Error(`Organization with id ${orgId} not found`);
    }
    return res.rows[0];
  }

  async updateAutoRetryPolicy(orgId: string, autoRetryPolicy: boolean): Promise<Organization> {
    const sql = 'UPDATE organizations SET auto_retry_policy = $2, updated_at = NOW() WHERE id = $1 RETURNING *';
    const res = await this.db.query<Organization>(sql, [orgId, autoRetryPolicy]);
    if (!res.rows[0]) {
      throw new Error(`Organization with id ${orgId} not found`);
    }
    return res.rows[0];
  }

  async listByWorkspaceId(workspaceId: string): Promise<Organization[]> {
    const sql = `
      SELECT *
      FROM organizations
      WHERE workspace_id = $1
      ORDER BY github_account_login ASC;
    `;
    const res = await this.db.query<Organization>(sql, [workspaceId]);
    return res.rows;
  }

  async listByUserWorkspaces(userProfileId: string): Promise<Organization[]> {
    const sql = `
      SELECT DISTINCT o.*
      FROM organizations o
      INNER JOIN workspaces w ON w.id = o.workspace_id
      LEFT JOIN workspace_members wm ON wm.workspace_id = w.id
      WHERE w.owner_id = $1 OR wm.user_id = $1
      ORDER BY o.github_account_login ASC;
    `;
    const res = await this.db.query<Organization>(sql, [userProfileId]);
    return res.rows;
  }
}
