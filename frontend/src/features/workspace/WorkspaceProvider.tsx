import React, { createContext, useCallback, useContext, useEffect, useMemo } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { useSession } from '../auth/useSession';
import {
  queryKeys,
  useUserProfileQuery,
  useWorkspacesQuery,
} from '../../api/hooks';
import { api } from '../../api/client';
import { useUiStore } from '../../store/useAppStore';
import type { UserProfile, Workspace } from '../../api/schema';

interface WorkspaceContextValue {
  workspaces: Workspace[];
  workspace: Workspace | null;
  workspaceId: string | null;
  setWorkspaceId: (id: string) => void;
  profile: UserProfile | null;
  userId: string | null;
  loading: boolean;
  errorMessage: string | null;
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

  const persistWorkspaceSelection = useCallback(
    (id: string) => {
      setSelectedWorkspaceId(id);
      if (userId) {
        api
          .switchActiveWorkspace(id)
          .then(() => {
            void queryClient.invalidateQueries({ queryKey: queryKeys.profile(userId) });
          })
          .catch(() => undefined);
      }
    },
    [setSelectedWorkspaceId, userId, queryClient]
  );

  const workspacesQuery = useWorkspacesQuery(userId);
  const profileQuery = useUserProfileQuery(userId);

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
        : null,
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
