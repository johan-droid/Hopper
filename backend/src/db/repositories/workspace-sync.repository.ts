import { DatabaseExecutor, query } from '../client.js';

export type WorkspaceSyncStatus =
  | 'idle'
  | 'queued'
  | 'syncing'
  | 'completed'
  | 'failed'
  | 'reauth_required';

export interface WorkspaceSyncState {
  workspaceId: string;
  userProfileId: string;
  status: WorkspaceSyncStatus;
  activeSyncRequestId: string | null;
  attemptCount: number;
  retryable: boolean;
  organizationsSynced: number;
  repositoriesSynced: number;
  lastError: string | null;
  startedAt: string | null;
  completedAt: string | null;
  revokedAt: string | null;
  updatedAt: string;
}

interface WorkspaceSyncRow {
  workspace_id: string;
  user_profile_id: string;
  status: WorkspaceSyncStatus;
  encrypted_github_token: string | null;
  active_sync_request_id: string | null;
  attempt_count: number;
  retryable: boolean;
  organizations_synced: number;
  repositories_synced: number;
  last_error: string | null;
  started_at: Date | string | null;
  completed_at: Date | string | null;
  revoked_at: Date | string | null;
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
    activeSyncRequestId: row.active_sync_request_id ?? null,
    attemptCount: Number(row.attempt_count ?? 0),
    retryable: Boolean(row.retryable ?? true),
    organizationsSynced: Number(row.organizations_synced ?? 0),
    repositoriesSynced: Number(row.repositories_synced ?? 0),
    lastError: row.last_error ?? null,
    startedAt: toIso(row.started_at),
    completedAt: toIso(row.completed_at),
    revokedAt: toIso(row.revoked_at),
    updatedAt: toIso(row.updated_at) ?? new Date().toISOString(),
  };
}

export class WorkspaceSyncRepository {
  constructor(private executor: DatabaseExecutor = { query }) {}

  async enqueueSyncState(input: {
    workspaceId: string;
    userProfileId: string;
    syncRequestId?: string;
    encryptedToken?: string | null;
    preserveExistingToken?: boolean;
    tokenExpiresAt?: Date | null;
  }): Promise<WorkspaceSyncState> {
    const syncRequestId = input.syncRequestId ?? null;
    const hasNewToken = Boolean(input.encryptedToken);

    const res = await this.executor.query<WorkspaceSyncRow>(
      `INSERT INTO workspace_sync_states (
         workspace_id,
         user_profile_id,
         status,
         encrypted_github_token,
         active_sync_request_id,
         retryable,
         token_expires_at,
         revoked_at,
         last_error,
         updated_at
       )
       VALUES ($1, $2, 'queued', $3, $4, true, $5, NULL, NULL, NOW())
       ON CONFLICT (workspace_id) DO UPDATE SET
         user_profile_id = EXCLUDED.user_profile_id,
         status = 'queued',
         encrypted_github_token = CASE
           WHEN $6::boolean THEN EXCLUDED.encrypted_github_token
           WHEN $7::boolean
             AND workspace_sync_states.revoked_at IS NULL
             AND workspace_sync_states.user_profile_id = EXCLUDED.user_profile_id
           THEN workspace_sync_states.encrypted_github_token
           ELSE NULL
         END,
         active_sync_request_id = COALESCE(EXCLUDED.active_sync_request_id, workspace_sync_states.active_sync_request_id),
         retryable = true,
         token_expires_at = CASE
           WHEN $6::boolean THEN EXCLUDED.token_expires_at
           ELSE workspace_sync_states.token_expires_at
         END,
         revoked_at = CASE
           WHEN $6::boolean THEN NULL
           ELSE workspace_sync_states.revoked_at
         END,
         last_error = NULL,
         updated_at = NOW()
       RETURNING *`,
      [
        input.workspaceId,
        input.userProfileId,
        input.encryptedToken ?? null,
        syncRequestId,
        input.tokenExpiresAt ?? null,
        hasNewToken,
        Boolean(input.preserveExistingToken),
      ]
    );
    return toPublicState(res.rows[0]);
  }

  /**
   * Transitions the workspace sync to 'syncing' and returns the staged encrypted
   * token WITHOUT clearing it, so transient failures or worker crashes retain
   * the credential for durable queue retries.
   */
  async markSyncing(
    workspaceId: string,
    syncRequestId?: string
  ): Promise<{
    encryptedToken: string | null;
    userProfileId: string;
    activeSyncRequestId: string | null;
    revokedAt: string | null;
    status: WorkspaceSyncStatus;
  } | null> {
    // BE-033: Fence against stale queued sync jobs overwriting a newer active_sync_request_id.
    const res = await this.executor.query<{
      encrypted_github_token: string | null;
      user_profile_id: string;
      active_sync_request_id: string | null;
      revoked_at: Date | string | null;
      status: WorkspaceSyncStatus;
    }>(
      `UPDATE workspace_sync_states
       SET status = CASE WHEN revoked_at IS NOT NULL THEN 'reauth_required' ELSE 'syncing' END,
           started_at = NOW(),
           attempt_count = attempt_count + 1,
           active_sync_request_id = COALESCE($2, active_sync_request_id),
           last_error = NULL,
           updated_at = NOW()
       WHERE workspace_id = $1
         AND ($2::text IS NULL OR active_sync_request_id IS NULL OR active_sync_request_id = $2::text)
       RETURNING encrypted_github_token, user_profile_id, active_sync_request_id, revoked_at, status`,
      [workspaceId, syncRequestId ?? null]
    );
    if (res.rows.length === 0) return null;
    const row = res.rows[0];
    return {
      encryptedToken: row.encrypted_github_token ?? null,
      userProfileId: row.user_profile_id,
      activeSyncRequestId: row.active_sync_request_id ?? null,
      revokedAt: toIso(row.revoked_at),
      status: row.status,
    };
  }

  /**
   * Marks sync completed and clears the staged encrypted token only if the
   * active_sync_request_id matches (fencing against concurrent/newer attempts).
   */
  async markCompleted(
    workspaceId: string,
    stats: { organizationsSynced: number; repositoriesSynced: number },
    syncRequestId?: string
  ): Promise<void> {
    await this.executor.query(
      `UPDATE workspace_sync_states
       SET status = 'completed',
           encrypted_github_token = NULL,
           organizations_synced = $2,
           repositories_synced = $3,
           retryable = false,
           last_error = NULL,
           completed_at = NOW(),
           updated_at = NOW()
       WHERE workspace_id = $1
         AND ($4::text IS NULL OR active_sync_request_id IS NOT DISTINCT FROM $4::text)`,
      [workspaceId, stats.organizationsSynced, stats.repositoriesSynced, syncRequestId ?? null]
    );
  }

  /**
   * Records a transient, retryable failure while RETAINING the staged encrypted
   * token so durable queue retries or manual retries can recover.
   */
  async markRetryableFailure(
    workspaceId: string,
    errorMessage: string,
    syncRequestId?: string
  ): Promise<void> {
    await this.executor.query(
      `UPDATE workspace_sync_states
       SET status = 'failed',
           retryable = true,
           last_error = $2,
           updated_at = NOW()
       WHERE workspace_id = $1
         AND ($3::text IS NULL OR active_sync_request_id IS NOT DISTINCT FROM $3::text)`,
      [workspaceId, errorMessage.slice(0, 500), syncRequestId ?? null]
    );
  }

  /**
   * Records a terminal failure (e.g. revoked token, invalid credentials, or
   * exhausted retries) and clears the staged encrypted token (fenced by
   * active_sync_request_id when provided).
   */
  async markTerminalFailure(
    workspaceId: string,
    status: 'failed' | 'reauth_required',
    errorMessage: string,
    syncRequestId?: string
  ): Promise<void> {
    await this.executor.query(
      `UPDATE workspace_sync_states
       SET status = $2,
           retryable = false,
           encrypted_github_token = NULL,
           last_error = $3,
           updated_at = NOW()
       WHERE workspace_id = $1
         AND ($4::text IS NULL OR active_sync_request_id IS NOT DISTINCT FROM $4::text)`,
      [workspaceId, status, errorMessage.slice(0, 500), syncRequestId ?? null]
    );
  }

  async revokeCredential(workspaceId: string): Promise<void> {
    await this.executor.query(
      `UPDATE workspace_sync_states
       SET encrypted_github_token = NULL,
           revoked_at = NOW(),
           status = 'reauth_required',
           retryable = false,
           last_error = 'GitHub authorization was revoked. Sign in again to resume synchronization.',
           updated_at = NOW()
       WHERE workspace_id = $1`,
      [workspaceId]
    );
  }

  async hasStagedCredential(workspaceId: string): Promise<boolean> {
    const res = await this.executor.query<{ has_token: boolean }>(
      `SELECT (encrypted_github_token IS NOT NULL AND revoked_at IS NULL) AS has_token
       FROM workspace_sync_states
       WHERE workspace_id = $1`,
      [workspaceId]
    );
    return Boolean(res.rows[0]?.has_token);
  }

  async getByWorkspaceId(workspaceId: string): Promise<WorkspaceSyncState | null> {
    const res = await this.executor.query<WorkspaceSyncRow>(
      `SELECT workspace_id, user_profile_id, status, NULL::text AS encrypted_github_token,
              active_sync_request_id, attempt_count, retryable,
              organizations_synced, repositories_synced, last_error,
              started_at, completed_at, revoked_at, updated_at
       FROM workspace_sync_states
       WHERE workspace_id = $1`,
      [workspaceId]
    );
    return res.rows[0] ? toPublicState(res.rows[0]) : null;
  }
}
