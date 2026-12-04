/**
 * Onboarding Guidance State Repository.
 * Persists per-user (and optionally per-workspace) guidance lifecycle states,
 * suppression timestamps, and version metadata without storing any secrets.
 */

import { DatabaseExecutor, getDatabaseExecutor } from '../client.js';

export type GuidanceLifecycleStatus =
  | 'not_seen'
  | 'shown'
  | 'dismissed'
  | 'skipped'
  | 'completed'
  | 'expired'
  | 'superseded';

export interface OnboardingStateRecord {
  id: string;
  user_profile_id: string;
  workspace_id: string | null;
  guidance_id: string;
  guidance_version: number;
  lifecycle_status: GuidanceLifecycleStatus;
  first_shown_at: string | null;
  last_shown_at: string | null;
  completed_at: string | null;
  dismissed_at: string | null;
  expires_at: string | null;
  updated_at: string;
}

export interface UpsertOnboardingStateInput {
  userProfileId: string;
  workspaceId?: string | null;
  guidanceId: string;
  guidanceVersion: number;
  lifecycleStatus: GuidanceLifecycleStatus;
  firstShownAt?: string | null;
  lastShownAt?: string | null;
  completedAt?: string | null;
  dismissedAt?: string | null;
  expiresAt?: string | null;
}

export class OnboardingRepository {
  constructor(private executor?: DatabaseExecutor) {}

  private get db(): DatabaseExecutor {
    return this.executor || getDatabaseExecutor();
  }

  async listForUser(userProfileId: string, workspaceId?: string | null): Promise<OnboardingStateRecord[]> {
    if (workspaceId) {
      const res = await this.db.query<OnboardingStateRecord>(
        `SELECT * FROM user_onboarding_states
         WHERE user_profile_id = $1
           AND (workspace_id IS NULL OR workspace_id = $2)
         ORDER BY updated_at DESC`,
        [userProfileId, workspaceId]
      );
      return res.rows;
    }

    const res = await this.db.query<OnboardingStateRecord>(
      `SELECT * FROM user_onboarding_states
       WHERE user_profile_id = $1
         AND workspace_id IS NULL
       ORDER BY updated_at DESC`,
      [userProfileId]
    );
    return res.rows;
  }

  async upsert(input: UpsertOnboardingStateInput): Promise<OnboardingStateRecord> {
    const workspaceId = input.workspaceId ?? null;
    if (workspaceId) {
      const res = await this.db.query<OnboardingStateRecord>(
        `INSERT INTO user_onboarding_states (
           user_profile_id, workspace_id, guidance_id, guidance_version,
           lifecycle_status, first_shown_at, last_shown_at,
           completed_at, dismissed_at, expires_at, updated_at
         )
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, NOW())
         ON CONFLICT (user_profile_id, workspace_id, guidance_id) WHERE workspace_id IS NOT NULL
         DO UPDATE SET
           guidance_version = EXCLUDED.guidance_version,
           lifecycle_status = EXCLUDED.lifecycle_status,
           first_shown_at = COALESCE(user_onboarding_states.first_shown_at, EXCLUDED.first_shown_at),
           last_shown_at = COALESCE(EXCLUDED.last_shown_at, user_onboarding_states.last_shown_at),
           completed_at = COALESCE(EXCLUDED.completed_at, user_onboarding_states.completed_at),
           dismissed_at = COALESCE(EXCLUDED.dismissed_at, user_onboarding_states.dismissed_at),
           expires_at = EXCLUDED.expires_at,
           updated_at = NOW()
         RETURNING *`,
        [
          input.userProfileId,
          workspaceId,
          input.guidanceId,
          input.guidanceVersion,
          input.lifecycleStatus,
          input.firstShownAt ?? null,
          input.lastShownAt ?? null,
          input.completedAt ?? null,
          input.dismissedAt ?? null,
          input.expiresAt ?? null,
        ]
      );
      return res.rows[0];
    }

    const res = await this.db.query<OnboardingStateRecord>(
      `INSERT INTO user_onboarding_states (
         user_profile_id, workspace_id, guidance_id, guidance_version,
         lifecycle_status, first_shown_at, last_shown_at,
         completed_at, dismissed_at, expires_at, updated_at
       )
       VALUES ($1, NULL, $2, $3, $4, $5, $6, $7, $8, $9, NOW())
       ON CONFLICT (user_profile_id, guidance_id) WHERE workspace_id IS NULL
       DO UPDATE SET
         guidance_version = EXCLUDED.guidance_version,
         lifecycle_status = EXCLUDED.lifecycle_status,
         first_shown_at = COALESCE(user_onboarding_states.first_shown_at, EXCLUDED.first_shown_at),
         last_shown_at = COALESCE(EXCLUDED.last_shown_at, user_onboarding_states.last_shown_at),
         completed_at = COALESCE(EXCLUDED.completed_at, user_onboarding_states.completed_at),
         dismissed_at = COALESCE(EXCLUDED.dismissed_at, user_onboarding_states.dismissed_at),
         expires_at = EXCLUDED.expires_at,
         updated_at = NOW()
       RETURNING *`,
      [
        input.userProfileId,
        input.guidanceId,
        input.guidanceVersion,
        input.lifecycleStatus,
        input.firstShownAt ?? null,
        input.lastShownAt ?? null,
        input.completedAt ?? null,
        input.dismissedAt ?? null,
        input.expiresAt ?? null,
      ]
    );
    return res.rows[0];
  }

  async resetForUser(userProfileId: string, workspaceId?: string | null): Promise<number> {
    if (workspaceId) {
      const res = await this.db.query(
        `DELETE FROM user_onboarding_states
         WHERE user_profile_id = $1
           AND (workspace_id IS NULL OR workspace_id = $2)`,
        [userProfileId, workspaceId]
      );
      return res.rowCount ?? 0;
    }

    const res = await this.db.query(
      `DELETE FROM user_onboarding_states WHERE user_profile_id = $1`,
      [userProfileId]
    );
    return res.rowCount ?? 0;
  }
}
