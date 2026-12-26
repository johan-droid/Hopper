import { useEffect, useRef } from 'react';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { api, ApiError } from './client';
import {
  AdhocDiagnoseRequest,
  FeedbackCategory,
  FeedbackPriority,
  FeedbackStatus,
  NotificationsListResponse,
  SecurityCategory,
  SecurityReportStatus,
  SecuritySeverity,
} from './schema';

/**
 * Query keys always carry the tenant/user scope. Signing out clears the whole
 * cache (see `useSignOut`), so a second account on the same browser cannot read
 * the first account's cached pages.
 */
export const queryKeys = {
  feedbackCapabilities: ['feedback', 'capabilities'] as const,
  feedbackList: (params: Record<string, unknown>) => ['feedback', 'list', params] as const,
  feedbackDetail: (id: string) => ['feedback', 'detail', id] as const,
  securityReportsList: (params: Record<string, unknown>) => ['security-reports', 'list', params] as const,
  securityReportDetail: (id: string) => ['security-reports', 'detail', id] as const,
  adminFeedbackList: (params: Record<string, unknown>) => ['admin-feedback', 'list', params] as const,
  adminFeedbackAnalytics: ['admin-feedback', 'analytics'] as const,
  adminFeedbackDetail: (id: string) => ['admin-feedback', 'detail', id] as const,
  adminSecurityList: (params: Record<string, unknown>) => ['admin-security', 'list', params] as const,
  adminSecurityDetail: (id: string) => ['admin-security', 'detail', id] as const,
  notifications: ['notifications'] as const,
  health: ['health'] as const,
  dashboard: (orgSlug: string) => ['dashboard', orgSlug] as const,
  signature: (signatureId: string) => ['signature', signatureId] as const,
  workspaces: (userId: string | null) => ['workspaces', userId] as const,
  profile: (userId: string | null) => ['profile', userId] as const,
  repositories: (workspaceId: string | null) => ['repositories', workspaceId] as const,
  githubSyncStatus: (workspaceId: string | null) => ['github-sync-status', workspaceId] as const,
  repoFailures: (repoId: string) => ['repo-failures', repoId] as const,
  diagnoses: (workspaceId: string | null) => ['diagnoses', workspaceId] as const,
  members: (workspaceId: string | null) => ['members', workspaceId] as const,
  organizations: (workspaceId: string | null) => ['organizations', workspaceId] as const,
  failure: (failureId: string) => ['failure', failureId] as const,
  telemetryOverview: (workspaceId: string | null) => ['telemetry-overview', workspaceId] as const,
  auditLogs: (workspaceId: string | null, limit: number, offset: number) =>
    ['audit-logs', workspaceId, limit, offset] as const,
};

export function useHealthQuery() {
  return useQuery({
    queryKey: queryKeys.health,
    queryFn: ({ signal }) => api.getHealth(signal),
    // Health is cheap and drives the global status indicator.
    refetchInterval: 30_000,
    retry: 1,
    staleTime: 15_000,
  });
}

export function useWorkspacesQuery(userId: string | null, enabled = true) {
  return useQuery({
    queryKey: queryKeys.workspaces(userId),
    queryFn: ({ signal }) => api.listWorkspaces(signal),
    enabled: enabled && Boolean(userId),
    staleTime: 60_000,
  });
}

export function useUserProfileQuery(userId: string | null, enabled = true) {
  return useQuery({
    queryKey: queryKeys.profile(userId),
    queryFn: ({ signal }) => api.getUserProfile(signal),
    enabled: enabled && Boolean(userId),
    staleTime: 60_000,
    retry: false,
  });
}

export function useDashboardQuery(orgSlug: string | null) {
  return useQuery({
    queryKey: queryKeys.dashboard(orgSlug ?? ''),
    queryFn: ({ signal }) => api.getDashboard(orgSlug!, signal),
    enabled: Boolean(orgSlug),
    staleTime: 30_000,
    retry: 1,
  });
}

export function useRepositoriesQuery(workspaceId: string | null) {
  return useQuery({
    queryKey: queryKeys.repositories(workspaceId),
    queryFn: ({ signal }) => api.listRepositories(workspaceId ?? undefined, signal),
    enabled: Boolean(workspaceId),
    staleTime: 30_000,
  });
}

export function getSyncPollIntervalMs(
  sync?: { status?: string | null; updatedAt?: string | null } | null,
  nowMs = Date.now()
): number | false {
  const status = sync?.status;
  if (status !== 'queued' && status !== 'syncing') return false;
  const updatedMs = sync?.updatedAt ? new Date(sync.updatedAt).getTime() : NaN;
  const ageMs = Number.isFinite(updatedMs) ? Math.max(0, nowMs - updatedMs) : 0;
  if (ageMs < 30_000) return 3_000;
  if (ageMs < 120_000) return 8_000;
  if (ageMs < 300_000) return 20_000;
  return 30_000;
}

export function useGitHubSyncStatusQuery(workspaceId: string | null) {
  return useQuery({
    queryKey: queryKeys.githubSyncStatus(workspaceId),
    queryFn: ({ signal }) => api.getGitHubSyncStatus(workspaceId, signal),
    enabled: Boolean(workspaceId),
    staleTime: 5_000,
    retry: 1,
    refetchInterval: (query) => getSyncPollIntervalMs(query.state.data?.sync),
  });
}

export function useRepoFailuresQuery(repoId: string | null) {
  return useQuery({
    queryKey: queryKeys.repoFailures(repoId ?? ''),
    queryFn: ({ signal }) => api.getRepositoryFailures(repoId!, signal),
    enabled: Boolean(repoId),
    staleTime: 20_000,
  });
}

export function useSignatureQuery(signatureId: string | null) {
  return useQuery({
    queryKey: queryKeys.signature(signatureId ?? ''),
    queryFn: ({ signal }) => api.getSignature(signatureId!, signal),
    enabled: Boolean(signatureId),
    staleTime: 60_000,
  });
}

export function useDiagnosisHistoryQuery(workspaceId: string | null) {
  return useQuery({
    queryKey: queryKeys.diagnoses(workspaceId),
    queryFn: ({ signal }) => api.listDiagnosisHistory(workspaceId ?? undefined, signal),
    enabled: Boolean(workspaceId),
    staleTime: 30_000,
  });
}

export function useWorkspaceMembersQuery(workspaceId: string | null) {
  return useQuery({
    queryKey: queryKeys.members(workspaceId),
    queryFn: ({ signal }) => api.getWorkspaceMembers(workspaceId!, signal),
    enabled: Boolean(workspaceId),
    staleTime: 60_000,
  });
}

export function useAdhocDiagnoseMutation() {
  return useMutation({
    mutationFn: (input: AdhocDiagnoseRequest) => api.diagnoseAdhoc(input),
  });
}

export function useFailureQuery(failureId: string | null) {
  return useQuery({
    queryKey: queryKeys.failure(failureId ?? ''),
    queryFn: ({ signal }) => api.getFailure(failureId!, signal),
    enabled: Boolean(failureId),
    staleTime: 60_000,
    retry: 1,
  });
}

export function useOrganizationsQuery(workspaceId: string | null) {
  return useQuery({
    queryKey: queryKeys.organizations(workspaceId),
    queryFn: ({ signal }) => api.listOrganizations(workspaceId ?? undefined, signal),
    enabled: Boolean(workspaceId),
    staleTime: 30_000,
  });
}

export function useTelemetryOverviewQuery(workspaceId: string | null) {
  return useQuery({
    queryKey: queryKeys.telemetryOverview(workspaceId),
    queryFn: ({ signal }) => api.getTelemetryOverview(workspaceId!, signal),
    enabled: Boolean(workspaceId),
    staleTime: 20_000,
    retry: 1,
  });
}

export function useWorkspaceAuditLogsQuery(
  workspaceId: string | null,
  enabled = true,
  limit = 20,
  offset = 0
) {
  return useQuery({
    queryKey: queryKeys.auditLogs(workspaceId, limit, offset),
    queryFn: ({ signal }) => api.getWorkspaceAuditLogs(workspaceId!, limit, offset, signal),
    enabled: enabled && Boolean(workspaceId),
    staleTime: 20_000,
    retry: false,
  });
}

export function useCreateWorkspaceMutation() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (input: { name: string; type?: string; description?: string; isPublic?: boolean }) =>
      api.createWorkspace(input),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ['workspaces'] });
      void qc.invalidateQueries({ queryKey: ['profile'] });
    },
  });
}

export function useUpdateWorkspaceMutation() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (input: {
      workspaceId: string;
      name?: string;
      description?: string | null;
      isPublic?: boolean;
    }) =>
      api.updateWorkspace(input.workspaceId, {
        name: input.name,
        description: input.description,
        isPublic: input.isPublic,
      }),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ['workspaces'] });
    },
  });
}

export function useUpdateUserProfileMutation() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (input: {
      username?: string;
      fullName?: string;
      bio?: string;
      avatarUrl?: string;
    }) => api.updateUserProfile(input),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ['profile'] });
    },
  });
}

export function useUpdateMemberRoleMutation() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (input: {
      workspaceId: string;
      userId: string;
      role: 'owner' | 'admin' | 'developer' | 'viewer';
    }) => api.updateWorkspaceMemberRole(input.workspaceId, input.userId, input.role),
    onSuccess: (_data, vars) => {
      void qc.invalidateQueries({ queryKey: queryKeys.members(vars.workspaceId) });
    },
  });
}

export function useRemoveMemberMutation() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (input: { workspaceId: string; userId: string }) =>
      api.removeWorkspaceMember(input.workspaceId, input.userId),
    onSuccess: (_data, vars) => {
      void qc.invalidateQueries({ queryKey: queryKeys.members(vars.workspaceId) });
    },
  });
}

export function useFeedbackCapabilitiesQuery(enabled = true) {
  return useQuery({
    queryKey: queryKeys.feedbackCapabilities,
    queryFn: ({ signal }) => api.getFeedbackCapabilities(signal),
    enabled,
    staleTime: 60_000,
    retry: false,
  });
}

export function useFeedbackListQuery(
  params: { status?: FeedbackStatus; category?: FeedbackCategory; limit?: number; offset?: number } = {},
  enabled = true
) {
  return useQuery({
    queryKey: queryKeys.feedbackList(params),
    queryFn: ({ signal }) => api.listFeedback(params, signal),
    enabled,
    staleTime: 15_000,
    retry: false,
  });
}

export function useFeedbackDetailQuery(id: string | null, enabled = true) {
  return useQuery({
    queryKey: queryKeys.feedbackDetail(id || ''),
    queryFn: ({ signal }) => api.getFeedbackDetail(id!, signal),
    enabled: enabled && Boolean(id),
    staleTime: 10_000,
    retry: false,
  });
}

export function useSecurityReportsQuery(params: { limit?: number; offset?: number } = {}, enabled = true) {
  return useQuery({
    queryKey: queryKeys.securityReportsList(params),
    queryFn: ({ signal }) => api.listSecurityReports(params, signal),
    enabled,
    staleTime: 15_000,
    retry: false,
  });
}

export function useSecurityReportDetailQuery(id: string | null, enabled = true) {
  return useQuery({
    queryKey: queryKeys.securityReportDetail(id || ''),
    queryFn: ({ signal }) => api.getSecurityReportDetail(id!, signal),
    enabled: enabled && Boolean(id),
    staleTime: 10_000,
    retry: false,
  });
}

export function useAdminFeedbackInboxQuery(
  params: {
    search?: string;
    category?: FeedbackCategory;
    status?: FeedbackStatus;
    priority?: FeedbackPriority;
    sort?: 'newest' | 'oldest' | 'priority' | 'updated';
    limit?: number;
    offset?: number;
  } = {},
  enabled = true
) {
  return useQuery({
    queryKey: queryKeys.adminFeedbackList(params),
    queryFn: () => api.listAdminFeedback(params),
    enabled,
    staleTime: 15_000,
    retry: false,
  });
}

export function useAdminFeedbackAnalyticsQuery(enabled = true) {
  return useQuery({
    queryKey: queryKeys.adminFeedbackAnalytics,
    queryFn: () => api.getAdminFeedbackAnalytics(),
    enabled,
    staleTime: 30_000,
    retry: false,
  });
}

export function useAdminFeedbackDetailQuery(id: string | null, enabled = true) {
  return useQuery({
    queryKey: queryKeys.adminFeedbackDetail(id || ''),
    queryFn: () => api.getAdminFeedbackDetail(id!),
    enabled: enabled && Boolean(id),
    staleTime: 10_000,
    retry: false,
  });
}

export function useAdminSecurityInboxQuery(
  params: {
    status?: SecurityReportStatus;
    severity?: SecuritySeverity;
    search?: string;
    limit?: number;
    offset?: number;
  } = {},
  enabled = true
) {
  return useQuery({
    queryKey: queryKeys.adminSecurityList(params),
    queryFn: () => api.listAdminSecurityReports(params),
    enabled,
    staleTime: 15_000,
    retry: false,
  });
}

export function useAdminSecurityDetailQuery(id: string | null, enabled = true) {
  return useQuery({
    queryKey: queryKeys.adminSecurityDetail(id || ''),
    queryFn: () => api.getAdminSecurityReportDetail(id!),
    enabled: enabled && Boolean(id),
    staleTime: 10_000,
    retry: false,
  });
}

export function useNotificationsQuery(enabled = true) {
  return useQuery({
    queryKey: queryKeys.notifications,
    queryFn: ({ signal }) => api.listNotifications(25, signal),
    enabled,
    staleTime: 15_000,
    retry: false,
  });
}

export function applyOptimisticMarkRead(
  current: NotificationsListResponse | undefined,
  id: string,
  nowIso = new Date().toISOString()
): NotificationsListResponse | undefined {
  if (!current) return current;
  const target = current.notifications.find((n) => n.id === id);
  const wasUnread = Boolean(target && !target.is_read);
  return {
    ...current,
    unreadCount: wasUnread ? Math.max(0, current.unreadCount - 1) : current.unreadCount,
    notifications: current.notifications.map((n) =>
      n.id === id ? { ...n, is_read: true, read_at: n.read_at ?? nowIso } : n
    ),
  };
}

export function applyOptimisticMarkAllRead(
  current: NotificationsListResponse | undefined,
  nowIso = new Date().toISOString()
): NotificationsListResponse | undefined {
  if (!current) return current;
  return {
    ...current,
    unreadCount: 0,
    notifications: current.notifications.map((n) =>
      n.is_read ? n : { ...n, is_read: true, read_at: n.read_at ?? nowIso }
    ),
  };
}

export function useMarkNotificationReadMutation() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => api.markNotificationRead(id),
    onMutate: async (id: string) => {
      await qc.cancelQueries({ queryKey: queryKeys.notifications });
      const previous = qc.getQueryData<NotificationsListResponse>(queryKeys.notifications);
      const next = applyOptimisticMarkRead(previous, id);
      if (next) {
        qc.setQueryData<NotificationsListResponse>(queryKeys.notifications, next);
      }
      return { previous };
    },
    onError: (_err, _id, context) => {
      if (context?.previous) {
        qc.setQueryData(queryKeys.notifications, context.previous);
      }
    },
    onSettled: () => {
      void qc.invalidateQueries({ queryKey: queryKeys.notifications });
    },
  });
}

export function useMarkAllNotificationsReadMutation() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: () => api.markAllNotificationsRead(),
    onMutate: async () => {
      await qc.cancelQueries({ queryKey: queryKeys.notifications });
      const previous = qc.getQueryData<NotificationsListResponse>(queryKeys.notifications);
      const next = applyOptimisticMarkAllRead(previous);
      if (next) {
        qc.setQueryData<NotificationsListResponse>(queryKeys.notifications, next);
      }
      return { previous };
    },
    onError: (_err, _vars, context) => {
      if (context?.previous) {
        qc.setQueryData(queryKeys.notifications, context.previous);
      }
    },
    onSettled: () => {
      void qc.invalidateQueries({ queryKey: queryKeys.notifications });
    },
  });
}

export function useSubmitFeedbackMutation() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (input: {
      category: FeedbackCategory;
      title: string;
      description: string;
      priority?: FeedbackPriority;
      workspaceId?: string | null;
      affectedRoute?: string | null;
      stepsToReproduce?: string | null;
      expectedBehavior?: string | null;
      actualBehavior?: string | null;
      problemStatement?: string | null;
      diagnosticContext?: Record<string, unknown>;
      idempotencyKey?: string;
    }) => api.submitFeedback(input),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ['feedback'] });
      void qc.invalidateQueries({ queryKey: ['notifications'] });
    },
  });
}

export function useSubmitSecurityReportMutation() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (input: {
      title: string;
      vulnerabilityCategory: SecurityCategory;
      affectedComponent: string;
      severity: SecuritySeverity;
      description: string;
      reproductionSteps: string;
      potentialImpact: string;
      pocDescription?: string | null;
      idempotencyKey?: string;
    }) => api.submitSecurityReport(input),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ['security-reports'] });
      void qc.invalidateQueries({ queryKey: ['notifications'] });
    },
  });
}

export type SyncErrorKind = 'reauth_required' | 'already_active' | 'failed';

export function classifySyncError(error: unknown): { kind: SyncErrorKind; message: string } {
  const code = error instanceof ApiError ? error.code : (error as { code?: string })?.code;
  const status = error instanceof ApiError ? error.status : (error as { status?: number })?.status;
  if (code === 'SYNC_REAUTH_REQUIRED' || status === 401) {
    return {
      kind: 'reauth_required',
      message:
        error instanceof Error && error.message
          ? error.message
          : 'GitHub authorization expired. Reconnect GitHub to resume sync.',
    };
  }
  if (code === 'SYNC_ALREADY_ACTIVE') {
    return {
      kind: 'already_active',
      message: 'Repository discovery is active. Wait for the current sync to finish.',
    };
  }
  return {
    kind: 'failed',
    message:
      error instanceof Error && error.message
        ? error.message
        : 'Could not start GitHub synchronization.',
  };
}

/**
 * Shared mutation to enqueue GitHub repository/organization synchronization
 * and keep workspace sync status & repository caches consistent across views.
 */
export function useSyncGitHubMutation(workspaceId: string | null) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: () => api.syncGitHub({ workspaceId: workspaceId ?? undefined }),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: queryKeys.githubSyncStatus(workspaceId) });
      void qc.invalidateQueries({ queryKey: queryKeys.repositories(workspaceId) });
    },
    onError: () => {
      void qc.invalidateQueries({ queryKey: queryKeys.githubSyncStatus(workspaceId) });
    },
  });
}

/**
 * Fires `onComplete` once whenever background sync transitions from `queued` or
 * `syncing` to `completed`. Used to refresh repository lists automatically.
 */
export function useOnSyncComplete(
  status: string | undefined,
  onComplete: () => void
): void {
  const prevStatusRef = useRef<string | undefined>(undefined);
  const callbackRef = useRef(onComplete);
  callbackRef.current = onComplete;

  useEffect(() => {
    if (
      (prevStatusRef.current === 'queued' || prevStatusRef.current === 'syncing') &&
      status === 'completed'
    ) {
      callbackRef.current();
    }
    prevStatusRef.current = status;
  }, [status]);
}
