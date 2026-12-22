import { GitHubSyncJobEventData } from '../../queue/types.js';
import { GitHubSyncError, GitHubSyncService } from '../../lib/github/sync-service.js';
import { GitHubApiError } from '../../lib/github/api-client.js';
import { WorkspaceSyncRepository } from '../../db/repositories/workspace-sync.repository.js';
import { WorkspaceRepository } from '../../db/repositories/workspace.repository.js';
import { decryptSecret } from '../../lib/security/credential-crypto.js';
import { scrubSecrets } from '../../lib/parser/secret-scrubber.js';

export interface GitHubSyncProcessorDependencies {
  syncService?: GitHubSyncService;
  syncRepo?: WorkspaceSyncRepository;
  workspaceRepo?: WorkspaceRepository;
}

export interface GitHubSyncJobOutcome {
  organizationsSynced: number;
  repositoriesSynced: number;
  terminal?: boolean;
  status: 'completed' | 'reauth_required' | 'duplicate_ignored';
}

export function classifyGitHubSyncError(err: unknown): {
  terminal: boolean;
  status: 'failed' | 'reauth_required';
  message: string;
} {
  const message = scrubSecrets(err instanceof Error ? err.message : 'GitHub synchronization failed');
  const status =
    err instanceof GitHubSyncError || err instanceof GitHubApiError
      ? err.status
      : typeof (err as any)?.status === 'number'
        ? (err as any).status
        : undefined;
  const isThrottled =
    err instanceof GitHubSyncError || err instanceof GitHubApiError
      ? err.isThrottled
      : status === 429;

  if (status === 401) {
    return {
      terminal: true,
      status: 'reauth_required',
      message: 'GitHub authorization expired or was revoked. Sign in again to resume sync.',
    };
  }

  if (status === 403 && !isThrottled) {
    const lower = message.toLowerCase();
    if (
      lower.includes('bad credentials') ||
      lower.includes('revoked') ||
      lower.includes('insufficient') ||
      lower.includes('requires authentication')
    ) {
      return {
        terminal: true,
        status: 'reauth_required',
        message: 'GitHub token lacks required authorization. Sign in again to reauthorize.',
      };
    }
  }

  return {
    terminal: false,
    status: 'failed',
    message,
  };
}

/**
 * Executes asynchronous GitHub organization/repository discovery for a workspace.
 * Never reads raw GitHub tokens from queue payloads; when a one-time encrypted
 * token is staged in `workspace_sync_states`, it is decrypted server-side and
 * retained across transient/retryable failures or worker interruptions, and cleared
 * only upon confirmed completion, explicit revocation, or terminal failure.
 */
export async function processGitHubSyncJob(
  payload: GitHubSyncJobEventData,
  deps: GitHubSyncProcessorDependencies = {}
): Promise<GitHubSyncJobOutcome> {
  const syncService = deps.syncService ?? new GitHubSyncService();
  const syncRepo = deps.syncRepo ?? new WorkspaceSyncRepository();
  const workspaceRepo = deps.workspaceRepo ?? new WorkspaceRepository();

  // Duplicate delivery / already-completed idempotency guard
  const existing = await syncRepo.getByWorkspaceId(payload.workspaceId);
  if (
    existing &&
    existing.activeSyncRequestId === payload.syncRequestId &&
    existing.status === 'completed'
  ) {
    return {
      organizationsSynced: existing.organizationsSynced,
      repositoriesSynced: existing.repositoriesSynced,
      status: 'duplicate_ignored',
    };
  }

  if (existing?.revokedAt || existing?.status === 'reauth_required') {
    await syncRepo.markTerminalFailure(
      payload.workspaceId,
      'reauth_required',
      'GitHub authorization was revoked. Sign in again to resume synchronization.',
      payload.syncRequestId
    );
    return {
      organizationsSynced: 0,
      repositoriesSynced: 0,
      terminal: true,
      status: 'reauth_required',
    };
  }

  const staged = await syncRepo.markSyncing(payload.workspaceId, payload.syncRequestId);
  if (!staged) {
    // Either no sync state exists or a newer syncRequestId superseded this job (BE-033).
    const latest = await syncRepo.getByWorkspaceId(payload.workspaceId);
    if (latest && latest.activeSyncRequestId && latest.activeSyncRequestId !== payload.syncRequestId) {
      return {
        organizationsSynced: 0,
        repositoriesSynced: 0,
        status: 'duplicate_ignored',
      };
    }
  }
  if (staged && staged.userProfileId !== payload.userProfileId) {
    await syncRepo.markTerminalFailure(
      payload.workspaceId,
      'reauth_required',
      'Credential ownership mismatch for workspace synchronization.',
      payload.syncRequestId
    );
    return {
      organizationsSynced: 0,
      repositoriesSynced: 0,
      terminal: true,
      status: 'reauth_required',
    };
  }

  if (staged?.revokedAt || staged?.status === 'reauth_required') {
    return {
      organizationsSynced: 0,
      repositoriesSynced: 0,
      terminal: true,
      status: 'reauth_required',
    };
  }

  // BE-026: Re-verify current workspace membership at execution time so a user
  // removed or demoted to viewer after enqueue cannot mutate the workspace.
  const currentRole = await workspaceRepo.getUserRoleInWorkspace(
    payload.workspaceId,
    payload.userProfileId
  );
  if (!currentRole || currentRole === 'viewer') {
    await syncRepo.markTerminalFailure(
      payload.workspaceId,
      'reauth_required',
      'User is no longer authorized to synchronize this workspace.',
      payload.syncRequestId
    );
    return {
      organizationsSynced: 0,
      repositoriesSynced: 0,
      terminal: true,
      status: 'reauth_required',
    };
  }

  let githubToken: string | null = null;
  if (staged?.encryptedToken) {
    try {
      githubToken = decryptSecret(staged.encryptedToken);
    } catch {
      await syncRepo.markTerminalFailure(
        payload.workspaceId,
        'reauth_required',
        'Unable to decrypt staged GitHub authorization token. Sign in again to reauthorize.',
        payload.syncRequestId
      );
      return {
        organizationsSynced: 0,
        repositoriesSynced: 0,
        terminal: true,
        status: 'reauth_required',
      };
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
      throwOnError: true,
    });

    await syncRepo.markCompleted(payload.workspaceId, result.stats, payload.syncRequestId);
    return {
      organizationsSynced: result.stats.organizationsSynced,
      repositoriesSynced: result.stats.repositoriesSynced,
      status: 'completed',
    };
  } catch (err: unknown) {
    const classified = classifyGitHubSyncError(err);
    if (classified.terminal) {
      await syncRepo.markTerminalFailure(
        payload.workspaceId,
        'reauth_required',
        classified.message,
        payload.syncRequestId
      );
      return {
        organizationsSynced: 0,
        repositoriesSynced: 0,
        terminal: true,
        status: 'reauth_required',
      };
    }

    await syncRepo.markRetryableFailure(
      payload.workspaceId,
      classified.message,
      payload.syncRequestId
    );
    throw err;
  }
}
