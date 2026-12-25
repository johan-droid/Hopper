/**
 * GitHub Resource Synchronization Service.
 * Syncs GitHub user organizations, installations, and accessible repositories
 * into Hopper workspaces with strict tenant isolation, bounded pagination,
 * and lifecycle tracking.
 */

import { OrganizationRepository } from '../../db/repositories/organization.repository.js';
import { RepositoryRepository } from '../../db/repositories/repository.repository.js';
import { WorkspaceRepository } from '../../db/repositories/workspace.repository.js';
import { UserProfileRepository } from '../../db/repositories/user-profile.repository.js';
import { GitHubUserProfile, isSyntheticGitHubToken } from './user-auth.js';
import { GitHubApiClient, GitHubApiError, defaultGitHubApiClient } from './api-client.js';
import { RequestPriority } from './rate-limiter.js';
import { scrubSecrets } from '../parser/secret-scrubber.js';

export class GitHubSyncError extends Error {
  constructor(
    message: string,
    public readonly status?: number,
    public readonly isRetryable: boolean = true,
    public readonly isThrottled: boolean = false
  ) {
    super(message);
    this.name = 'GitHubSyncError';
  }
}

export interface SyncOptions {
  githubToken?: string | null;
  githubUser: GitHubUserProfile;
  userProfileId: string;
  workspaceId?: string | null;
  throwOnError?: boolean;
}

export interface SyncedOrgSummary {
  id: string;
  login: string;
  type: string;
  installationId: number;
}

export interface SyncedRepoSummary {
  id: string;
  githubRepoId: number;
  fullName: string;
  defaultBranch: string;
  orgLogin: string;
}

export interface GitHubSyncResult {
  success: boolean;
  syncedAt: string;
  user: {
    login: string;
    githubId: number;
    email: string | null;
  };
  workspaceId: string;
  stats: {
    organizationsSynced: number;
    repositoriesSynced: number;
  };
  organizations: SyncedOrgSummary[];
  repositories: SyncedRepoSummary[];
}

export class GitHubSyncService {
  constructor(
    private orgRepo: OrganizationRepository = new OrganizationRepository(),
    private repoRepo: RepositoryRepository = new RepositoryRepository(),
    private workspaceRepo: WorkspaceRepository = new WorkspaceRepository(),
    private profileRepo: UserProfileRepository = new UserProfileRepository(),
    private apiClient: GitHubApiClient = defaultGitHubApiClient
  ) {}

  /**
   * Syncs user organizations and repositories from GitHub into Hopper.
   * Follows GitHub pagination up to 1000 repositories (10 pages).
   */
  async syncUserGitHubResources(options: SyncOptions): Promise<GitHubSyncResult> {
    const { githubToken, githubUser, userProfileId } = options;

    // 1. Resolve or create active personal workspace
    let activeWorkspaceId = options.workspaceId;
    if (!activeWorkspaceId) {
      const userWorkspaces = await this.workspaceRepo.listByUserId(userProfileId);
      if (userWorkspaces.length > 0) {
        activeWorkspaceId = userWorkspaces[0].id;
      } else {
        const newWs = await this.workspaceRepo.create({
          name: `${githubUser.login}'s Workspace`,
          type: 'personal',
          ownerId: userProfileId,
          description: `Personal workspace for @${githubUser.login}`,
          isPublic: false,
        });
        activeWorkspaceId = newWs.id;
      }
    }

    // Update active workspace on profile
    await this.profileRepo.updateCurrentWorkspace(userProfileId, activeWorkspaceId);

    // 2. Discover GitHub Organizations & Repositories
    let rawOrgs: Array<{ id: number; login: string; type: string }> = [];
    let rawRepos: Array<{
      id: number;
      full_name: string;
      default_branch: string;
      private?: boolean;
      archived?: boolean;
      visibility?: 'public' | 'private' | 'internal';
      owner: { login: string; type: string };
    }> = [];

    const hasInjectedClient = this.apiClient !== defaultGitHubApiClient;
    const isMock =
      !hasInjectedClient &&
      process.env.NODE_ENV !== 'production' &&
      (!githubToken ||
        isSyntheticGitHubToken(githubToken) ||
        githubToken.includes('mock') ||
        process.env.AI_PROVIDER === 'mock' ||
        process.env.NODE_ENV === 'test');

    if (!isMock && githubToken) {
      try {
        const fetchAllOrgs = async () => {
          const collected: Array<{ id: number; login: string; type: string }> = [];
          let orgPage = 1;
          while (orgPage <= 5) {
            const orgsRes = await this.apiClient.request<any[]>(
              `https://api.github.com/user/orgs?per_page=100&page=${orgPage}`,
              {
                headers: { Authorization: `Bearer ${githubToken}` },
                priority: RequestPriority.TIER_4_LOW,
              }
            );
            const orgBatch = orgsRes.data || [];
            for (const o of orgBatch) {
              collected.push({ id: o.id, login: o.login, type: 'Organization' });
            }
            if (orgBatch.length < 100) break;
            orgPage += 1;
          }
          return collected;
        };

        const fetchAllRepos = async () => {
          const collected: typeof rawRepos = [];
          let repoPage = 1;
          while (repoPage <= 10) {
            const reposRes = await this.apiClient.request<any[]>(
              `https://api.github.com/user/repos?per_page=100&page=${repoPage}&sort=updated&affiliation=owner,collaborator,organization_member`,
              {
                headers: { Authorization: `Bearer ${githubToken}` },
                priority: RequestPriority.TIER_4_LOW,
              }
            );
            const repoBatch = reposRes.data || [];
            collected.push(...repoBatch);
            if (repoBatch.length < 100) break;
            repoPage += 1;
          }
          return collected;
        };

        const [fetchedOrgs, fetchedRepos] = await Promise.all([fetchAllOrgs(), fetchAllRepos()]);
        rawOrgs = fetchedOrgs;
        rawRepos = fetchedRepos;
      } catch (err: any) {
        if (process.env.NODE_ENV === 'production' || options.throwOnError || hasInjectedClient) {
          const apiErr = err instanceof GitHubApiError ? err : null;
          const status = apiErr?.status ?? (typeof err?.status === 'number' ? err.status : undefined);
          const isThrottled = apiErr?.isThrottled ?? status === 429;
          const isRetryable =
            apiErr?.isRetryable ??
            (status === undefined || status === 429 || status >= 500 || isThrottled);
          const prefix =
            process.env.NODE_ENV === 'production'
              ? '[GitHubSync] Production repository sync failed'
              : '[GitHubSync] Repository sync failed';
          throw new GitHubSyncError(`${prefix}: ${scrubSecrets(String(err?.message || 'unknown'))}`, status, isRetryable, isThrottled);
        }
        console.warn(`[GitHubSync] Network sync failed (${err.message}). Using local deterministic sync.`);
      }
    }

    // In mock mode or offline test only, provide synthetic sample data
    if (isMock) {
      if (rawOrgs.length === 0) {
        rawOrgs = [
          {
            id: githubUser.id + 1000000,
            login: githubUser.login,
            type: 'User',
          },
        ];
      }

      if (rawRepos.length === 0) {
        rawRepos = [
          {
            id: 88291024,
            full_name: `${githubUser.login}/Hopper`,
            default_branch: 'main',
            private: false,
            archived: false,
            visibility: 'public',
            owner: {
              login: githubUser.login,
              type: 'User',
            },
          },
        ];
      }
    }

    // 3. Sync Organizations to Hopper Database
    const syncedOrgs: SyncedOrgSummary[] = [];
    const orgMap = new Map<string, string>(); // login -> Hopper org.id
    const orgWorkspaceMap = new Map<string, string | null>(); // login -> owning workspace
    const skippedOrgLogins = new Set<string>();

    // Always include user personal account as an organization tenant when it is
    // unowned or already belongs to this workspace (never cross-tenant overwrite).
    const userPersonalInstallationId = githubUser.id;
    const existingPersonalOrg =
      typeof this.orgRepo.findByGithubInstallationId === 'function'
        ? await this.orgRepo.findByGithubInstallationId(userPersonalInstallationId)
        : null;
    const personalOrg =
      existingPersonalOrg?.workspace_id && existingPersonalOrg.workspace_id !== activeWorkspaceId
        ? null
        : await this.orgRepo.upsert({
            githubInstallationId: userPersonalInstallationId,
            githubAccountLogin: githubUser.login,
            githubAccountType: 'User',
            plan: 'free',
            workspaceId: activeWorkspaceId,
          });
    if (personalOrg && (!personalOrg.workspace_id || personalOrg.workspace_id === activeWorkspaceId)) {
      orgMap.set(githubUser.login.toLowerCase(), personalOrg.id);
      orgWorkspaceMap.set(githubUser.login.toLowerCase(), personalOrg.workspace_id ?? null);
      syncedOrgs.push({
        id: personalOrg.id,
        login: personalOrg.github_account_login,
        type: personalOrg.github_account_type,
        installationId: personalOrg.github_installation_id,
      });
    } else {
      skippedOrgLogins.add(githubUser.login.toLowerCase());
    }

    for (const org of rawOrgs) {
      if (org.login.toLowerCase() === githubUser.login.toLowerCase()) continue;

      const installationKey = org.id || Math.abs(hashCode(org.login));
      const existingOrg =
        typeof this.orgRepo.findByGithubInstallationId === 'function'
          ? await this.orgRepo.findByGithubInstallationId(installationKey)
          : null;
      // Tenant isolation: never mutate status or attach repositories to an org
      // already owned by another workspace during a user-initiated sync.
      if (existingOrg?.workspace_id && existingOrg.workspace_id !== activeWorkspaceId) {
        skippedOrgLogins.add(org.login.toLowerCase());
        continue;
      }

      const synced = await this.orgRepo.upsert({
        githubInstallationId: installationKey,
        githubAccountLogin: org.login,
        githubAccountType: 'Organization',
        plan: 'free',
        workspaceId: activeWorkspaceId,
      });

      if (synced.workspace_id && synced.workspace_id !== activeWorkspaceId) {
        skippedOrgLogins.add(org.login.toLowerCase());
        continue;
      }

      orgMap.set(org.login.toLowerCase(), synced.id);
      orgWorkspaceMap.set(org.login.toLowerCase(), synced.workspace_id ?? null);
      syncedOrgs.push({
        id: synced.id,
        login: synced.github_account_login,
        type: synced.github_account_type,
        installationId: synced.github_installation_id,
      });
    }

    // 4. Sync Repositories to Hopper Database in bounded concurrent batches
    const syncedRepos: SyncedRepoSummary[] = [];
    const BATCH_SIZE = 10;

    for (let i = 0; i < rawRepos.length; i += BATCH_SIZE) {
      const batch = rawRepos.slice(i, i + BATCH_SIZE);
      const batchResults = await Promise.all(
        batch.map(async (repo) => {
          const ownerLogin = repo.owner?.login?.toLowerCase() || githubUser.login.toLowerCase();
          if (skippedOrgLogins.has(ownerLogin)) {
            return null;
          }
          const orgId = orgMap.get(ownerLogin) ?? personalOrg?.id;
          if (!orgId) {
            return null;
          }
          // Never move an existing repository into a different tenant workspace.
          const repoWorkspaceId = orgWorkspaceMap.get(ownerLogin) ?? activeWorkspaceId;
          if (repoWorkspaceId !== activeWorkspaceId) {
            return null;
          }

          const existingRepo =
            typeof this.repoRepo.findByGithubRepoId === 'function'
              ? await this.repoRepo.findByGithubRepoId(repo.id)
              : null;
          if (existingRepo?.workspace_id && existingRepo.workspace_id !== activeWorkspaceId) {
            return null;
          }

          const synced = await this.repoRepo.upsert({
            orgId,
            githubRepoId: repo.id,
            fullName: repo.full_name,
            defaultBranch: repo.default_branch || 'main',
            workspaceId: repoWorkspaceId,
            isActive: true,
          });

          if (synced.workspace_id && synced.workspace_id !== activeWorkspaceId) {
            return null;
          }

          const visibility: 'public' | 'private' | 'internal' =
            repo.visibility || (repo.private ? 'private' : 'public');
          await this.repoRepo.updateSyncMetadata(repo.id, {
            visibility,
            isArchived: repo.archived ?? false,
            lastSyncedAt: new Date(),
            fullName: repo.full_name,
            defaultBranch: repo.default_branch || 'main',
          });

          return {
            id: synced.id,
            githubRepoId: Number(synced.github_repo_id),
            fullName: synced.full_name,
            defaultBranch: synced.default_branch,
            orgLogin: ownerLogin,
          };
        })
      );
      for (const entry of batchResults) {
        if (entry) syncedRepos.push(entry);
      }
    }

    return {
      success: true,
      syncedAt: new Date().toISOString(),
      user: {
        login: githubUser.login,
        githubId: githubUser.id,
        email: githubUser.email,
      },
      workspaceId: activeWorkspaceId,
      stats: {
        organizationsSynced: syncedOrgs.length,
        repositoriesSynced: syncedRepos.length,
      },
      organizations: syncedOrgs,
      repositories: syncedRepos,
    };
  }

  // ---------------------------------------------------------------------------
  // Lifecycle Webhook Handlers
  // ---------------------------------------------------------------------------

  async handleInstallationCreated(payload: any, ipAddress?: string): Promise<void> {
    const installation = payload.installation;
    if (!installation || typeof installation.id !== 'number' || installation.id <= 0) return;

    const account = installation.account || {};
    const orgLogin = typeof account.login === 'string' ? account.login.trim() : '';
    if (!orgLogin) return;
    const accountType = account.type === 'Organization' ? 'Organization' : 'User';

    let org: Awaited<ReturnType<OrganizationRepository['upsert']>> | null = null;
    if (
      typeof this.orgRepo.findByGithubInstallationId === 'function' &&
      typeof this.orgRepo.findByLogin === 'function' &&
      typeof this.orgRepo.attachInstallationId === 'function'
    ) {
      const existingByInstall = await this.orgRepo.findByGithubInstallationId(installation.id);
      if (!existingByInstall) {
        const existingByLogin = await this.orgRepo.findByLogin(orgLogin);
        if (
          existingByLogin &&
          existingByLogin.github_account_type === accountType
        ) {
          org = await this.orgRepo.attachInstallationId({
            id: existingByLogin.id,
            githubInstallationId: installation.id,
            permissions: installation.permissions || {},
            repositorySelection: installation.repository_selection || 'all',
          });
        }
      }
    }

    if (!org) {
      org = await this.orgRepo.upsert({
        githubInstallationId: installation.id,
        githubAccountLogin: orgLogin,
        githubAccountType: accountType,
        plan: 'free',
        installationStatus: 'active',
        permissions: installation.permissions || {},
        repositorySelection: installation.repository_selection || 'all',
      } as any);
    }

    await this.orgRepo.recordAuditEvent({
      organizationId: org.id,
      installationId: installation.id,
      eventType: 'installation.created',
      actorLogin: payload.sender?.login || null,
      details: {
        accountLogin: orgLogin,
        accountType,
        repositorySelection: installation.repository_selection,
        repositoriesCount: payload.repositories?.length ?? 0,
      },
      ipAddress,
    });

    // If repositories list is supplied in payload, sync them
    if (Array.isArray(payload.repositories)) {
      for (const repo of payload.repositories) {
        if (!repo || typeof repo.id !== 'number' || typeof repo.full_name !== 'string') continue;
        const existingRepo =
          typeof this.repoRepo.findByGithubRepoId === 'function'
            ? await this.repoRepo.findByGithubRepoId(repo.id)
            : null;
        if (existingRepo && existingRepo.org_id !== org.id) continue;
        await this.repoRepo.upsert({
          orgId: org.id,
          githubRepoId: repo.id,
          fullName: repo.full_name,
          defaultBranch: 'main',
          workspaceId: org.workspace_id,
          isActive: true,
        });
        await this.repoRepo.updateSyncMetadata(repo.id, {
          visibility: repo.private ? 'private' : 'public',
          lastSyncedAt: new Date(),
        });
      }
    }
  }

  async handleInstallationDeleted(payload: any, ipAddress?: string): Promise<void> {
    const installationId = payload.installation?.id;
    if (!installationId) return;

    const org = await this.orgRepo.findByGithubInstallationId(installationId);
    if (org) {
      await this.orgRepo.updateInstallationStatus(installationId, 'deleted');
      await this.repoRepo.deactivateByOrgId(org.id);

      await this.orgRepo.recordAuditEvent({
        organizationId: org.id,
        installationId,
        eventType: 'installation.deleted',
        actorLogin: payload.sender?.login || null,
        details: { accountLogin: org.github_account_login },
        ipAddress,
      });
    }
  }

  async handleInstallationSuspended(payload: any, ipAddress?: string): Promise<void> {
    const installationId = payload.installation?.id;
    if (!installationId) return;

    const org = await this.orgRepo.findByGithubInstallationId(installationId);
    if (org) {
      await this.orgRepo.updateInstallationStatus(installationId, 'suspended');

      await this.orgRepo.recordAuditEvent({
        organizationId: org.id,
        installationId,
        eventType: 'installation.suspend',
        actorLogin: payload.sender?.login || null,
        details: { accountLogin: org.github_account_login },
        ipAddress,
      });
    }
  }

  async handleInstallationUnsuspended(payload: any, ipAddress?: string): Promise<void> {
    const installationId = payload.installation?.id;
    if (!installationId) return;

    const org = await this.orgRepo.findByGithubInstallationId(installationId);
    if (org) {
      await this.orgRepo.updateInstallationStatus(installationId, 'active');

      await this.orgRepo.recordAuditEvent({
        organizationId: org.id,
        installationId,
        eventType: 'installation.unsuspend',
        actorLogin: payload.sender?.login || null,
        details: { accountLogin: org.github_account_login },
        ipAddress,
      });
    }
  }

  async handleRepositoriesAdded(payload: any, ipAddress?: string): Promise<void> {
    const installationId = payload.installation?.id;
    if (!installationId) return;

    const org = await this.orgRepo.findByGithubInstallationId(installationId);
    if (!org) return;

    const reposAdded = Array.isArray(payload.repositories_added) ? payload.repositories_added : [];
    const acceptedRepos: Array<{ id: number; fullName: string }> = [];
    for (const repo of reposAdded) {
      if (!repo || typeof repo.id !== 'number' || typeof repo.full_name !== 'string') continue;
      const existingRepo =
        typeof this.repoRepo.findByGithubRepoId === 'function'
          ? await this.repoRepo.findByGithubRepoId(repo.id)
          : null;
      if (existingRepo && existingRepo.org_id !== org.id) continue;
      await this.repoRepo.upsert({
        orgId: org.id,
        githubRepoId: repo.id,
        fullName: repo.full_name,
        defaultBranch: 'main',
        workspaceId: org.workspace_id,
        isActive: true,
      });
      await this.repoRepo.updateSyncMetadata(repo.id, {
        visibility: repo.private ? 'private' : 'public',
        lastSyncedAt: new Date(),
        fullName: repo.full_name,
      });
      acceptedRepos.push({ id: repo.id, fullName: repo.full_name });
    }

    await this.orgRepo.recordAuditEvent({
      organizationId: org.id,
      installationId,
      eventType: 'installation_repositories.added',
      actorLogin: payload.sender?.login || null,
      details: {
        added: acceptedRepos,
      },
      ipAddress,
    });
  }

  async handleRepositoriesRemoved(payload: any, ipAddress?: string): Promise<void> {
    const installationId = payload.installation?.id;
    if (!installationId) return;

    const org = await this.orgRepo.findByGithubInstallationId(installationId);
    if (!org) return;

    const reposRemoved = Array.isArray(payload.repositories_removed) ? payload.repositories_removed : [];
    const acceptedRemoved: Array<{ id: number; fullName: string | null }> = [];
    for (const repo of reposRemoved) {
      if (!repo || typeof repo.id !== 'number') continue;
      await this.repoRepo.deactivateByGithubRepoId(repo.id, org.id);
      acceptedRemoved.push({
        id: repo.id,
        fullName: typeof repo.full_name === 'string' ? repo.full_name : null,
      });
    }

    await this.orgRepo.recordAuditEvent({
      organizationId: org.id,
      installationId,
      eventType: 'installation_repositories.removed',
      actorLogin: payload.sender?.login || null,
      details: {
        removed: acceptedRemoved,
      },
      ipAddress,
    });
  }
}

function hashCode(str: string): number {
  let hash = 0;
  for (let i = 0; i < str.length; i++) {
    hash = (hash << 5) - hash + str.charCodeAt(i);
    hash |= 0;
  }
  return hash;
}
