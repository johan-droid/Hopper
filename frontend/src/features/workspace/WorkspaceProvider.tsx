import React, { createContext, useCallback, useContext, useEffect, useMemo } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { useSession } from '../auth/useSession';
import {
  queryKeys,
  useUserProfileQuery,
  useWorkspacesQuery,
} from '../../api/hooks';
import { api, ApiError } from '../../api/client';
import { useUiStore } from '../../store/useAppStore';
import type { UserProfile, Workspace } from '../../api/schema';
import {
  isVerifiedWorkspaceId,
  recoverWorkspaceAfterSwitchFailure,
} from './workspace-switch';

interface WorkspaceContextValue {
  workspaces: Workspace[];
  workspace: Workspace | null;
  workspaceId: string | null;
  setWorkspaceId: (id: string) => void;
  profile: UserProfile | null;
  userId: string | null;
  loading: boolean;
  errorMessage: string | null;
  switchError: string | null;
  refetch: () => void;
}

const WorkspaceContext = createContext<WorkspaceContextValue | null>(null);

/**
 * Resolves the active tenant. The selected workspace is a UI preference, but it
 * is always validated against the server's workspace list before use — a stale
 * or tampered id from local storage can never address another tenant.
 */
export const WorkspaceProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const queryClient = useQueryClient();
  const { userId } = useSession();
  const selectedWorkspaceId = useUiStore((state) => state.selectedWorkspaceId);
  const setSelectedWorkspaceId = useUiStore((state) => state.setSelectedWorkspaceId);
  const [switchError, setSwitchError] = React.useState<string | null>(null);

  const workspacesQuery = useWorkspacesQuery(userId);
  const profileQuery = useUserProfileQuery(userId);

  const persistWorkspaceSelection = useCallback(
    (id: string) => {
      const available = workspacesQuery.data?.workspaces ?? [];
      if (!isVerifiedWorkspaceId(id, available)) {
        setSwitchError('That workspace is not available to your account.');
        return;
      }
      const previous = useUiStore.getState().selectedWorkspaceId;
      setSelectedWorkspaceId(id);
      setSwitchError(null);
      if (userId) {
        api
          .switchActiveWorkspace(id)
          .then((response) => {
            queryClient.setQueryData(queryKeys.profile(userId), response);
            void queryClient.invalidateQueries({ queryKey: queryKeys.profile(userId) });
          })
          .catch((error) => {
            // A 403/404/409 rejection means the optimistic selection is not
            // canonical. Recover to the server-confirmed workspace so stale
            // requests cannot overwrite the new workspace's data.
            const canonical = recoverWorkspaceAfterSwitchFailure({
              workspaces: available,
              profileWorkspaceId: profileQuery.data?.profile.current_workspace_id,
              previousWorkspaceId: previous,
              attemptedWorkspaceId: id,
            });
            setSelectedWorkspaceId(canonical);
            if (error instanceof ApiError) {
              setSwitchError(
                error.status === 403
                  ? 'You are not a member of that workspace, so Hopper kept your current workspace.'
                  : error.status === 409
                    ? 'That workspace changed concurrently. Hopper kept your current workspace and refreshed state.'
                    : error.message
              );
              if (error.status === 409 || error.status === 403) {
                void queryClient.invalidateQueries({ queryKey: ['workspaces'] });
                void queryClient.invalidateQueries({ queryKey: ['profile'] });
              }
            }
          });
      }
    },
    [setSelectedWorkspaceId, userId, queryClient, workspacesQuery.data, profileQuery.data]
  );

  const workspaces = useMemo(
    () => workspacesQuery.data?.workspaces ?? [],
    [workspacesQuery.data]
  );

  useEffect(() => {
    if (workspaces.length === 0) return;
    const current = workspaces.some((workspace) => workspace.id === selectedWorkspaceId);
    if (current) return;

    const preferred = profileQuery.data?.profile.current_workspace_id ?? null;
    const fallback = workspaces.find((workspace) => workspace.id === preferred) ?? workspaces[0];
    setSelectedWorkspaceId(fallback.id);
  }, [workspaces, selectedWorkspaceId, profileQuery.data, setSelectedWorkspaceId]);

  const workspace = useMemo(() => {
    if (workspaces.length === 0) return null;
    const selected = workspaces.find((item) => item.id === selectedWorkspaceId);
    if (selected) return selected;
    const preferred = profileQuery.data?.profile.current_workspace_id ?? null;
    return workspaces.find((item) => item.id === preferred) ?? workspaces[0];
  }, [workspaces, selectedWorkspaceId, profileQuery.data]);

  const value: WorkspaceContextValue = {
    workspaces,
    workspace,
    workspaceId: workspace?.id ?? null,
    setWorkspaceId: persistWorkspaceSelection,
    profile: profileQuery.data?.profile ?? null,
    userId,
    loading: workspacesQuery.isLoading,
    errorMessage:
      workspacesQuery.isError
        ? 'Could not load workspaces. Check that your account has a workspace and that the API is reachable.'
        : switchError,
    switchError,
    refetch: () => {
      void workspacesQuery.refetch();
      void profileQuery.refetch();
    },
  };

  return <WorkspaceContext.Provider value={value}>{children}</WorkspaceContext.Provider>;
};

export function useWorkspace(): WorkspaceContextValue {
  const context = useContext(WorkspaceContext);
  if (!context) {
    throw new Error('useWorkspace must be used inside WorkspaceProvider');
  }
  return context;
}
