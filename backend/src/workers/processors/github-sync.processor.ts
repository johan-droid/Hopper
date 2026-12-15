import { GitHubSyncJobEventData } from '../../queue/types.js';
import { GitHubSyncService } from '../../lib/github/sync-service.js';
import { WorkspaceSyncRepository } from '../../db/repositories/workspace-sync.repository.js';
import { decryptSecret } from '../../lib/security/credential-crypto.js';

export interface GitHubSyncProcessorDependencies {
  syncService?: GitHubSyncService;
  syncRepo?: WorkspaceSyncRepository;
}

/**
 * Executes asynchronous GitHub organization/repository discovery for a workspace.
 * Never reads raw GitHub tokens from queue payloads; when a one-time encrypted
 * token is staged in `workspace_sync_states`, it is decrypted server-side and
 * cleared immediately on completion or failure.
 */
export async function processGitHubSyncJob(
  payload: GitHubSyncJobEventData,
  deps: GitHubSyncProcessorDependencies = {}
): Promise<{ organizationsSynced: number; repositoriesSynced: number }> {
  const syncService = deps.syncService ?? new GitHubSyncService();
  const syncRepo = deps.syncRepo ?? new WorkspaceSyncRepository();

  const staged = await syncRepo.markSyncing(payload.workspaceId);
  let githubToken: string | null = null;
  if (staged?.encryptedToken) {
    try {
      githubToken = decryptSecret(staged.encryptedToken);
    } catch (err) {
      await syncRepo.markFailed(
        payload.workspaceId,
        'Unable to decrypt staged GitHub authorization token'
      );
      throw err;
    }
  }

  try {
    const result = await syncService.syncUserGitHubResources({
      githubToken,
      githubUser: {
        id: payload.githubUser.id,
        login: payload.githubUser.login,
        name: payload.githubUser.name ?? payload.githubUser.login,
        email: payload.githubUser.email ?? null,
        avatarUrl: payload.githubUser.avatarUrl ?? '',
        htmlUrl: `https://github.com/${payload.githubUser.login}`,
        company: payload.githubUser.company ?? null,
      },
      userProfileId: payload.userProfileId,
      workspaceId: payload.workspaceId,
    });

    await syncRepo.markCompleted(payload.workspaceId, result.stats);
    return result.stats;
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : 'GitHub synchronization failed';
    await syncRepo.markFailed(payload.workspaceId, message);
    throw err;
  }
}
