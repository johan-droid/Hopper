/**
 * User Profile Data Access Repository.
 * Handles profile management, Supabase Auth user mapping, and active workspace tracking.
 */

import { DatabaseExecutor, getDatabaseExecutor, withTransaction } from '../client.js';
import { UserProfile, UpsertUserProfileInput } from '../types.js';

export type AuthIdentityProvider = 'github' | 'email' | 'supabase_github';

export type ResolveIdentityResult =
  | { status: 'resolved'; profile: UserProfile; linkedExisting: boolean }
  | { status: 'link_blocked_unverified_email'; existingProfileId: string }
  | { status: 'link_blocked_identity_conflict'; existingProfileId: string };

export class UserProfileRepository {
  constructor(private executor?: DatabaseExecutor) {}

  private get db(): DatabaseExecutor {
    return this.executor || getDatabaseExecutor();
  }

  async findById(id: string): Promise<UserProfile | null> {
    const res = await this.db.query<UserProfile>(
      'SELECT * FROM user_profiles WHERE id = $1 LIMIT 1',
      [id]
    );
    return res.rows[0] || null;
  }

  async findByUserId(userId: string): Promise<UserProfile | null> {
    const res = await this.db.query<UserProfile>(
      'SELECT * FROM user_profiles WHERE user_id = $1 LIMIT 1',
      [userId]
    );
    return res.rows[0] || null;
  }

  /**
   * Resolves a profile through a previously verified account-link record.
   * Used only after `resolveAndLinkIdentity` has proven ownership of both
   * identities (e.g. verified email on both sides).
   */
  async findByLinkedIdentity(
    provider: AuthIdentityProvider,
    providerUserId: string
  ): Promise<UserProfile | null> {
    const res = await this.db.query<UserProfile>(
      `SELECT up.*
       FROM user_auth_identities uai
       JOIN user_profiles up ON up.id = uai.user_profile_id
       WHERE uai.provider = $1 AND uai.provider_user_id = $2
       LIMIT 1`,
      [provider, providerUserId]
    );
    return res.rows[0] || null;
  }

  async findByUsername(username: string): Promise<UserProfile | null> {
    const res = await this.db.query<UserProfile>(
      'SELECT * FROM user_profiles WHERE username = $1 LIMIT 1',
      [username]
    );
    return res.rows[0] || null;
  }

  async upsert(input: UpsertUserProfileInput): Promise<UserProfile> {
    const sql = `
      INSERT INTO user_profiles (
        user_id, username, email, email_verified, github_user_id, auth_provider,
        full_name, avatar_url, bio, role, current_workspace_id, age_attested_at
      )
      VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, COALESCE($10, 'developer'), $11, CASE WHEN $12::boolean THEN NOW() ELSE NULL END)
      ON CONFLICT (user_id) DO UPDATE SET
        username = COALESCE(EXCLUDED.username, user_profiles.username),
        email = COALESCE(EXCLUDED.email, user_profiles.email),
        email_verified = user_profiles.email_verified OR EXCLUDED.email_verified,
        github_user_id = COALESCE(EXCLUDED.github_user_id, user_profiles.github_user_id),
        full_name = COALESCE(EXCLUDED.full_name, user_profiles.full_name),
        avatar_url = COALESCE(EXCLUDED.avatar_url, user_profiles.avatar_url),
        bio = COALESCE(EXCLUDED.bio, user_profiles.bio),
        role = CASE WHEN $10::text IS NULL THEN user_profiles.role ELSE EXCLUDED.role END,
        current_workspace_id = COALESCE(EXCLUDED.current_workspace_id, user_profiles.current_workspace_id),
        age_attested_at = COALESCE(user_profiles.age_attested_at, EXCLUDED.age_attested_at),
        updated_at = NOW()
      RETURNING *
    `;
    const params = [
      input.userId,
      input.username || null,
      input.email || null,
      Boolean(input.emailVerified),
      input.githubUserId ?? null,
      input.authProvider || 'github',
      input.fullName || null,
      input.avatarUrl || null,
      input.bio || null,
      // Never coerce an unspecified role into the default: a login must not
      // silently reset an existing privilege level.
      input.role ?? null,
      input.currentWorkspaceId || null,
      Boolean(input.ageAttested),
    ];

    try {
      const res = await this.db.query<UserProfile>(sql, params);
      return res.rows[0];
    } catch (err: any) {
      // Only seed local auth.users on FK violation (23503), avoiding a wasted
      // (and failing on Supabase) round trip on every returning-user login.
      if (err?.code !== '23503') throw err;
      try {
        await this.db.query(
          'INSERT INTO auth.users (id, email) VALUES ($1, $2) ON CONFLICT (id) DO NOTHING',
          [input.userId, input.email || `${input.username || 'user'}@hopper.local`]
        );
      } catch (_authErr) {
        // Ignore if auth schema is managed by Supabase managed service
      }
      const res = await this.db.query<UserProfile>(sql, params);
      return res.rows[0];
    }
  }

  async recordAgeAttestation(profileId: string): Promise<UserProfile | null> {
    const res = await this.db.query<UserProfile>(
      `UPDATE user_profiles
       SET age_attested_at = COALESCE(age_attested_at, NOW()),
           updated_at = NOW()
       WHERE id = $1
       RETURNING *`,
      [profileId]
    );
    return res.rows[0] || null;
  }

  /**
   * Resolves or safely links an authenticated identity to a Hopper profile.
   * Security invariant: NEVER merges accounts solely by unverified email or username.
   */
  async resolveAndLinkIdentity(input: {
    userId: string;
    provider: AuthIdentityProvider;
    providerUserId: string;
    username?: string | null;
    email?: string | null;
    emailVerified: boolean;
    githubUserId?: number | null;
    fullName?: string | null;
    avatarUrl?: string | null;
    bio?: string | null;
  }): Promise<ResolveIdentityResult> {
    return withTransaction(async (tx) => {
      const txRepo = new UserProfileRepository(tx);

      // 1. Authoritative user_id (Supabase auth.users.id) match
      const byUserId = await tx.query<UserProfile>(
        'SELECT * FROM user_profiles WHERE user_id = $1 LIMIT 1',
        [input.userId]
      );
      if (byUserId.rows[0]) {
        const updated = await txRepo.upsert({
          userId: input.userId,
          username: input.username,
          email: input.email,
          emailVerified: input.emailVerified,
          githubUserId: input.githubUserId,
          authProvider: input.provider,
          fullName: input.fullName,
          avatarUrl: input.avatarUrl,
          bio: input.bio,
        });
        await tx.query(
          `INSERT INTO user_auth_identities (user_profile_id, provider, provider_user_id, email, email_verified)
           VALUES ($1, $2, $3, $4, $5)
           ON CONFLICT (provider, provider_user_id) DO UPDATE SET
             email = COALESCE(EXCLUDED.email, user_auth_identities.email),
             email_verified = user_auth_identities.email_verified OR EXCLUDED.email_verified`,
          [updated.id, input.provider, input.providerUserId, input.email || null, input.emailVerified]
        );
        return { status: 'resolved', profile: updated, linkedExisting: false };
      }

      // 2. Authoritative provider identity match (e.g., returning GitHub user ID)
      const byIdentity = await tx.query<UserProfile>(
        `SELECT up.*
         FROM user_auth_identities uai
         JOIN user_profiles up ON up.id = uai.user_profile_id
         WHERE uai.provider = $1 AND uai.provider_user_id = $2
         LIMIT 1`,
        [input.provider, input.providerUserId]
      );
      if (byIdentity.rows[0]) {
        const existing = byIdentity.rows[0];
        const refreshed = await tx.query<UserProfile>(
          `UPDATE user_profiles
           SET username = COALESCE($2, username),
               email = COALESCE($3, email),
               email_verified = email_verified OR $4,
               full_name = COALESCE($5, full_name),
               avatar_url = COALESCE($6, avatar_url),
               updated_at = NOW()
           WHERE id = $1
           RETURNING *`,
          [
            existing.id,
            input.username || null,
            input.email || null,
            input.emailVerified,
            input.fullName || null,
            input.avatarUrl || null,
          ]
        );
        return { status: 'resolved', profile: refreshed.rows[0], linkedExisting: true };
      }

      // 3. Existing account with matching email: ONLY link if BOTH sides are verified
      if (input.email) {
        const byEmail = await tx.query<UserProfile>(
          'SELECT * FROM user_profiles WHERE LOWER(email) = LOWER($1) LIMIT 1',
          [input.email]
        );
        if (byEmail.rows[0]) {
          const existing = byEmail.rows[0];
          if (!input.emailVerified || !existing.email_verified) {
            return {
              status: 'link_blocked_unverified_email',
              existingProfileId: existing.id,
            };
          }

          // Link the provider identity only to the email-matched profile. If a
          // concurrent request already bound this provider identity to another
          // profile, the conditional upsert returns no row and we refuse the
          // link instead of silently resolving to the wrong account.
          const linkedIdentity = await tx.query<{ user_profile_id: string }>(
            `INSERT INTO user_auth_identities (user_profile_id, provider, provider_user_id, email, email_verified)
             VALUES ($1, $2, $3, $4, $5)
             ON CONFLICT (provider, provider_user_id) DO UPDATE SET
               email = COALESCE(EXCLUDED.email, user_auth_identities.email),
               email_verified = user_auth_identities.email_verified OR EXCLUDED.email_verified
             WHERE user_auth_identities.user_profile_id = EXCLUDED.user_profile_id
             RETURNING user_profile_id`,
            [existing.id, input.provider, input.providerUserId, input.email, true]
          );
          if (!linkedIdentity.rows[0]) {
            return {
              status: 'link_blocked_identity_conflict',
              existingProfileId: existing.id,
            };
          }

          const linked = await tx.query<UserProfile>(
            `UPDATE user_profiles
             SET github_user_id = COALESCE($2, github_user_id),
                 avatar_url = COALESCE($3, avatar_url),
                 full_name = COALESCE($4, full_name),
                 updated_at = NOW()
             WHERE id = $1
             RETURNING *`,
            [
              existing.id,
              input.githubUserId ?? null,
              input.avatarUrl || null,
              input.fullName || null,
            ]
          );
          return { status: 'resolved', profile: linked.rows[0], linkedExisting: true };
        }
      }

      // 4. Create brand-new Hopper profile + identity record
      // Seed local auth.users under a savepoint so a missing row in local/CI PG
      // satisfies the FK without aborting the outer transaction on Supabase.
      try {
        await tx.query('SAVEPOINT sp_seed_auth_user');
        await tx.query(
          'INSERT INTO auth.users (id, email) VALUES ($1, $2) ON CONFLICT (id) DO NOTHING',
          [input.userId, input.email || `${input.username || 'user'}@hopper.local`]
        );
        await tx.query('RELEASE SAVEPOINT sp_seed_auth_user');
      } catch {
        await tx.query('ROLLBACK TO SAVEPOINT sp_seed_auth_user').catch(() => undefined);
      }
      const created = await txRepo.upsert({
        userId: input.userId,
        username: input.username,
        email: input.email,
        emailVerified: input.emailVerified,
        githubUserId: input.githubUserId,
        authProvider: input.provider,
        fullName: input.fullName,
        avatarUrl: input.avatarUrl,
        bio: input.bio,
      });
      await tx.query(
        `INSERT INTO user_auth_identities (user_profile_id, provider, provider_user_id, email, email_verified)
         VALUES ($1, $2, $3, $4, $5)
         ON CONFLICT (provider, provider_user_id) DO NOTHING`,
        [created.id, input.provider, input.providerUserId, input.email || null, input.emailVerified]
      );
      return { status: 'resolved', profile: created, linkedExisting: false };
    });
  }

  async updateCurrentWorkspace(userProfileId: string, workspaceId: string | null): Promise<UserProfile> {
    const sql = `
      UPDATE user_profiles 
      SET current_workspace_id = $1, updated_at = NOW() 
      WHERE id = $2 
      RETURNING *
    `;
    const res = await this.db.query<UserProfile>(sql, [workspaceId, userProfileId]);
    if (!res.rows[0]) {
      throw new Error(`User profile with id ${userProfileId} not found`);
    }
    return res.rows[0];
  }
}
