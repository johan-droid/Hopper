import { DatabaseExecutor, query } from '../client.js';

export type WorkspaceSyncStatus = 'idle' | 'queued' | 'syncing' | 'completed' | 'failed';

export interface WorkspaceSyncState {
  workspaceId: string;
  userProfileId: string;
  status: WorkspaceSyncStatus;
  organizationsSynced: number;
  repositoriesSynced: number;
  lastError: string | null;
  startedAt: string | null;
  completedAt: string | null;
  updatedAt: string;
}

interface WorkspaceSyncRow {
  workspace_id: string;
  user_profile_id: string;
  status: WorkspaceSyncStatus;
  encrypted_github_token: string | null;
  organizations_synced: number;
  repositories_synced: number;
  last_error: string | null;
  started_at: Date | string | null;
  completed_at: Date | string | null;
  updated_at: Date | string;
}

function toIso(val: Date | string | null | undefined): string | null {
  if (!val) return null;
  return val instanceof Date ? val.toISOString() : String(val);
}

function toPublicState(row: WorkspaceSyncRow): WorkspaceSyncState {
  return {
    workspaceId: row.workspace_id,
    userProfileId: row.user_profile_id,
    status: row.status,
    organizationsSynced: Number(row.organizations_synced ?? 0),
    repositoriesSynced: Number(row.repositories_synced ?? 0),
    lastError: row.last_error ?? null,
    startedAt: toIso(row.started_at),
    completedAt: toIso(row.completed_at),
    updatedAt: toIso(row.updated_at) ?? new Date().toISOString(),
  };
}

export class WorkspaceSyncRepository {
  constructor(private executor: DatabaseExecutor = { query }) {}

  async enqueueSyncState(input: {
    workspaceId: string;
    userProfileId: string;
    encryptedToken?: string | null;
  }): Promise<WorkspaceSyncState> {
    const res = await this.executor.query<WorkspaceSyncRow>(
      `INSERT INTO workspace_sync_states (
         workspace_id,
         user_profile_id,
         status,
         encrypted_github_token,
         last_error,
         updated_at
       )
       VALUES ($1, $2, 'queued', $3, NULL, NOW())
       ON CONFLICT (workspace_id) DO UPDATE SET
         user_profile_id = EXCLUDED.user_profile_id,
         status = 'queued',
         encrypted_github_token = COALESCE(EXCLUDED.encrypted_github_token, workspace_sync_states.encrypted_github_token),
         last_error = NULL,
         updated_at = NOW()
       RETURNING *`,
      [input.workspaceId, input.userProfileId, input.encryptedToken ?? null]
    );
    return toPublicState(res.rows[0]);
  }

  async markSyncing(workspaceId: string): Promise<{ encryptedToken: string | null } | null> {
    const res = await this.executor.query<{ encrypted_github_token: string | null }>(
      `UPDATE workspace_sync_states
       SET status = 'syncing',
           started_at = NOW(),
           last_error = NULL,
           updated_at = NOW()
       WHERE workspace_id = $1
       RETURNING encrypted_github_token`,
      [workspaceId]
    );
    if (res.rows.length === 0) return null;
    return { encryptedToken: res.rows[0].encrypted_github_token ?? null };
  }

  async markCompleted(
    workspaceId: string,
    stats: { organizationsSynced: number; repositoriesSynced: number }
  ): Promise<void> {
    await this.executor.query(
      `UPDATE workspace_sync_states
       SET status = 'completed',
           encrypted_github_token = NULL,
           organizations_synced = $2,
           repositories_synced = $3,
           last_error = NULL,
           completed_at = NOW(),
           updated_at = NOW()
       WHERE workspace_id = $1`,
      [workspaceId, stats.organizationsSynced, stats.repositoriesSynced]
    );
  }

  async markFailed(workspaceId: string, errorMessage: string): Promise<void> {
    await this.executor.query(
      `UPDATE workspace_sync_states
       SET status = 'failed',
           encrypted_github_token = NULL,
           last_error = $2,
           updated_at = NOW()
       WHERE workspace_id = $1`,
      [workspaceId, errorMessage.slice(0, 500)]
    );
  }

  async getByWorkspaceId(workspaceId: string): Promise<WorkspaceSyncState | null> {
    const res = await this.executor.query<WorkspaceSyncRow>(
      `SELECT workspace_id, user_profile_id, status, NULL::text AS encrypted_github_token,
              organizations_synced, repositories_synced, last_error, started_at, completed_at, updated_at
       FROM workspace_sync_states
       WHERE workspace_id = $1`,
      [workspaceId]
    );
    return res.rows[0] ? toPublicState(res.rows[0]) : null;
  }
}
