import type { GuidanceLifecycleStatus } from '../../api/schema';

export type QuickStartGitHubState =
  | 'loading'
  | 'reauth_required'
  | 'syncing'
  | 'connected'
  | 'not_connected'
  | 'failed';

export interface QuickStartProgress {
  githubState: QuickStartGitHubState;
  githubLabel: string;
  githubComplete: boolean;
  diagnosisComplete: boolean;
  shouldHide: boolean;
}

export function getQuickStartProgress(params: {
  repositoryCount: number;
  diagnosisCount: number;
  syncStatus?: string | null;
  syncLoading?: boolean;
  dismissed?: boolean;
}): QuickStartProgress {
  const repositoryCount = Math.max(0, params.repositoryCount);
  const diagnosisCount = Math.max(0, params.diagnosisCount);
  let githubState: QuickStartGitHubState;

  if (params.dismissed) githubState = 'connected';
  else if (params.syncStatus === 'reauth_required') githubState = 'reauth_required';
  else if (params.syncStatus === 'failed') githubState = 'failed';
  else if (params.syncStatus === 'queued' || params.syncStatus === 'syncing') githubState = 'syncing';
  else if (params.syncLoading && repositoryCount === 0) githubState = 'loading';
  else if (repositoryCount > 0) githubState = 'connected';
  else githubState = 'not_connected';

  const githubComplete = repositoryCount > 0 && githubState === 'connected';
  const diagnosisComplete = diagnosisCount > 0;
  const githubLabel =
    githubState === 'reauth_required'
      ? 'Reconnect GitHub'
      : githubState === 'failed'
        ? 'Retry GitHub connect'
        : githubState === 'syncing'
          ? 'Syncing GitHub…'
          : githubState === 'loading'
            ? 'Checking GitHub…'
            : githubState === 'connected'
              ? `GitHub connected · ${repositoryCount} ${repositoryCount === 1 ? 'repo' : 'repos'}`
              : 'Connect GitHub repo';

  return {
    githubState,
    githubLabel,
    githubComplete,
    diagnosisComplete,
    shouldHide: Boolean(params.dismissed) || (githubComplete && diagnosisComplete),
  };
}

/** Onboarding state is workspace-private and requires a joined membership. */
export function shouldFetchWorkspaceOnboarding(params: {
  isAuthenticated: boolean;
  workspaceId: string | null | undefined;
  joinedWorkspaceIds: string[];
}): boolean {
  if (!params.isAuthenticated || !params.workspaceId) return false;
  return params.joinedWorkspaceIds.includes(params.workspaceId);
}

export function isQuickStartDismissed(
  records: Array<{ guidance_id: string; lifecycle_status: GuidanceLifecycleStatus }>,
  guidanceId: string
): boolean {
  const record = records.find((item) => item.guidance_id === guidanceId);
  return record?.lifecycle_status === 'dismissed' || record?.lifecycle_status === 'completed';
}
