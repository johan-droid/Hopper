import { z } from 'zod';
import { supabase, isSupabaseConfigured } from '../lib/supabase';
import { getMemoryAuthToken } from '../features/auth/tokenStore';
import {
  HealthSchema,
  HealthData,
  DashboardSchema,
  DashboardData,
  SignatureDetailSchema,
  SignatureDetail,
  AdhocDiagnoseRequest,
  AdhocDiagnoseResponseSchema,
  AdhocDiagnoseResponse,
  Workspace,
  WorkspaceSchema,
  WorkspaceMember,
  WorkspaceMemberSchema,
  UserProfile,
  UserProfileSchema,
  Repository,
  RepositorySchema,
  WorkflowFailure,
  WorkflowFailureSchema,
  DiagnosisHistoryItem,
  DiagnosisHistoryItemSchema,
  OnboardingStateRecord,
  OnboardingStateRecordSchema,
  WorkspaceSyncStatusResponseSchema,
  type WorkspaceSyncStatusResponse,
  SyncEnqueueResponseSchema,
  type SyncEnqueueResponse,
  GuidanceLifecycleStatus,
  OrganizationSummary,
  OrganizationSummarySchema,
  FailureDetailResponse,
  FailureDetailResponseSchema,
  TelemetryOverview,
  TelemetryOverviewSchema,
  WorkspaceAuditLogsResponse,
  WorkspaceAuditLogsResponseSchema,
  FeedbackCapabilities,
  FeedbackCapabilitiesSchema,
  FeedbackCategory,
  FeedbackStatus,
  FeedbackPriority,
  FeedbackSubmission,
  FeedbackSubmissionSchema,
  FeedbackMessage,
  FeedbackMessageSchema,
  FeedbackAttachment,
  FeedbackAttachmentSchema,
  FeedbackDetailResponse,
  FeedbackDetailResponseSchema,
  FeedbackAnalyticsResponse,
  FeedbackAnalyticsResponseSchema,
  SecurityCategory,
  SecuritySeverity,
  SecurityReportStatus,
  SecurityReportSummary,
  SecurityReportSummarySchema,
  SecurityReportMessage,
  SecurityReportMessageSchema,
  SecurityReportDetailResponse,
  SecurityReportDetailResponseSchema,
  NotificationRecord,
  NotificationRecordSchema,
  NotificationsListResponse,
  NotificationsListResponseSchema,
} from './schema';

const getApiBaseUrl = (): string => {
  if (typeof process !== 'undefined' && process.env) {
    if (process.env.NEXT_PUBLIC_API_URL) return process.env.NEXT_PUBLIC_API_URL;
    if (process.env.NEXT_PUBLIC_API_BASE_URL) return process.env.NEXT_PUBLIC_API_BASE_URL;
    if (process.env.VITE_API_BASE_URL) return process.env.VITE_API_BASE_URL;
  }
  try {
    if (typeof import.meta !== 'undefined' && (import.meta as any).env) {
      return (import.meta as any).env.VITE_API_BASE_URL || '';
    }
  } catch {
    // Ignore in non-Vite environments
  }
  return '';
};

const API_BASE_URL = getApiBaseUrl().replace(/\/$/, '');
const REQUEST_TIMEOUT_MS = 20_000;

export class ApiError extends Error {
  readonly status: number;
  readonly code?: string;
  readonly details?: unknown;
  readonly requestId?: string;

  constructor(
    message: string,
    status: number,
    code?: string,
    details?: unknown,
    requestId?: string
  ) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
    this.code = code;
    this.details = details;
    this.requestId = requestId;
  }

  get isUnauthorized(): boolean {
    return this.status === 401;
  }

  get isForbidden(): boolean {
    return this.status === 403;
  }

  get isNotFound(): boolean {
    return this.status === 404;
  }

  get isBadRequest(): boolean {
    return this.status === 400;
  }

  get isConflict(): boolean {
    return this.status === 409;
  }

  get isPayloadTooLarge(): boolean {
    return this.status === 413;
  }

  get isRateLimited(): boolean {
    return this.status === 429;
  }

  get isServiceUnavailable(): boolean {
    return this.status === 503;
  }

  get isServerError(): boolean {
    return this.status >= 500;
  }
}

type UnauthorizedHandler = (error: ApiError) => void;
let unauthorizedHandler: UnauthorizedHandler | null = null;

/** Registers a single global 401 handler so expired sessions clear cleanly. */
export function setUnauthorizedHandler(handler: UnauthorizedHandler | null): () => void {
  unauthorizedHandler = handler;
  return () => {
    if (unauthorizedHandler === handler) unauthorizedHandler = null;
  };
}

export function isApiError(error: unknown): error is ApiError {
  return error instanceof ApiError;
}

/**
 * Browser sessions authenticate with the HttpOnly `hopper_session` cookie.
 * A bearer token is only attached for programmatic/explicit token sessions
 * held in memory, or for a configured Supabase session.
 */
async function getAccessToken(): Promise<string | null> {
  const memoryToken = getMemoryAuthToken();
  if (memoryToken) return memoryToken;

  if (!isSupabaseConfigured) return null;
  try {
    const { data } = await supabase.auth.getSession();
    return data.session?.access_token ?? null;
  } catch {
    return null;
  }
}

const SERVER_MESSAGE = 'Request failed';
const SAFE_STATUS_MESSAGES: Record<number, string> = {
  400: 'The request was rejected as invalid.',
  401: 'Your session has expired. Sign in again.',
  403: 'You do not have access to this resource.',
  404: 'That resource could not be found.',
  409: 'The resource changed while you were working. Reload and retry.',
  413: 'The request body is too large.',
  429: 'Rate limit reached. Wait a moment and retry.',
  503: 'The service is temporarily unavailable.',
};

export async function request<S extends z.ZodType>(
  endpoint: string,
  options: RequestInit = {},
  schema: S
): Promise<z.infer<S>> {
  const headers = new Headers(options.headers);
  headers.set('Accept', 'application/json');
  if (options.body && !headers.has('Content-Type')) {
    headers.set('Content-Type', 'application/json');
  }

  if (!headers.has('Authorization')) {
    const token = await getAccessToken();
    if (token) headers.set('Authorization', `Bearer ${token}`);
  }

  const controller = new AbortController();
  let timedOut = false;
  const timeout = setTimeout(() => {
    timedOut = true;
    controller.abort();
  }, REQUEST_TIMEOUT_MS);
  const externalSignal = options.signal ?? undefined;
  const onExternalAbort = () => controller.abort();
  if (externalSignal) {
    if (externalSignal.aborted) controller.abort();
    else externalSignal.addEventListener('abort', onExternalAbort, { once: true });
  }

  let response: Response;
  try {
    response = await fetch(`${API_BASE_URL}${endpoint}`, {
      ...options,
      headers,
      signal: controller.signal,
      credentials: options.credentials ?? 'same-origin',
    });
  } catch (error) {
    clearTimeout(timeout);
    externalSignal?.removeEventListener('abort', onExternalAbort);
    if (externalSignal?.aborted) {
      throw new ApiError('The request was cancelled.', 0, 'aborted');
    }
    if (timedOut || (error as Error)?.name === 'AbortError') {
      throw new ApiError('The request timed out. Check your connection and retry.', 408, 'timeout');
    }
    throw new ApiError('Could not reach the Hopper API.', 0, 'network_error', error);
  }
  clearTimeout(timeout);
  externalSignal?.removeEventListener('abort', onExternalAbort);

  if (!response.ok) {
    let payload: any = null;
    try {
      payload = await response.json();
    } catch {
      payload = null;
    }
    const code: string | undefined = payload?.error?.code ?? payload?.code;
    // Server text is only surfaced when it is a short, non-identifying message.
    const rawMessage: unknown = payload?.error?.message ?? payload?.message;
    const message =
      typeof rawMessage === 'string' && rawMessage.length <= 200
        ? rawMessage
        : (SAFE_STATUS_MESSAGES[response.status] ?? SERVER_MESSAGE);
    const requestId =
      (typeof payload?.requestId === 'string' && payload.requestId) ||
      response.headers.get('x-request-id') ||
      undefined;
    const details = payload?.error?.details ?? payload;

    const apiError = new ApiError(message, response.status, code, details, requestId);
    if (response.status === 401 && endpoint !== '/api/auth/session') {
      unauthorizedHandler?.(apiError);
    }
    throw apiError;
  }

  if (response.status === 204) {
    return schema.parse(undefined);
  }

  let json: unknown;
  try {
    json = await response.json();
  } catch {
    throw new ApiError('The API returned a non-JSON response.', response.status, 'invalid_response');
  }

  try {
    return schema.parse(json);
  } catch (error) {
    throw new ApiError(
      'The API response did not match the expected contract.',
      response.status,
      'contract_mismatch',
      error
    );
  }
}

export interface RepositoryListResponse {
  success: boolean;
  count: number;
  repositories: Repository[];
}

export const api = {
  getHealth: (signal?: AbortSignal): Promise<HealthData> =>
    request('/api/health', { method: 'GET', signal }, HealthSchema),

  getDashboard: (orgSlug: string, signal?: AbortSignal): Promise<DashboardData> =>
    request(`/api/dashboard/${encodeURIComponent(orgSlug)}`, { method: 'GET', signal }, DashboardSchema),

  getSignature: (signatureId: string, signal?: AbortSignal): Promise<SignatureDetail> =>
    request(
      `/api/signatures/${encodeURIComponent(signatureId)}`,
      { method: 'GET', signal },
      SignatureDetailSchema
    ),

  diagnoseAdhoc: (payload: AdhocDiagnoseRequest): Promise<AdhocDiagnoseResponse> =>
    request(
      '/api/diagnose/adhoc',
      { method: 'POST', body: JSON.stringify(payload) },
      AdhocDiagnoseResponseSchema
    ),

  listWorkspaces: (signal?: AbortSignal): Promise<{ success: boolean; count: number; workspaces: Workspace[] }> =>
    request(
      '/api/workspaces',
      { method: 'GET', signal },
      z.object({
        success: z.boolean(),
        count: z.number(),
        workspaces: z.array(WorkspaceSchema),
      })
    ),

  createWorkspace: (payload: {
    name: string;
    type?: string;
    description?: string;
    isPublic?: boolean;
  }): Promise<{ success: boolean; workspace: Workspace }> =>
    request(
      '/api/workspaces',
      { method: 'POST', body: JSON.stringify(payload) },
      z.object({ success: z.boolean(), workspace: WorkspaceSchema })
    ),

  getWorkspaceMembers: (
    workspaceId: string,
    signal?: AbortSignal
  ): Promise<{ success: boolean; count: number; members: WorkspaceMember[] }> =>
    request(
      `/api/workspaces/${encodeURIComponent(workspaceId)}/members`,
      { method: 'GET', signal },
      z.object({
        success: z.boolean(),
        count: z.number(),
        members: z.array(WorkspaceMemberSchema),
      })
    ),

  getUserProfile: (signal?: AbortSignal): Promise<{ success: boolean; profile: UserProfile }> =>
    request(
      '/api/user/profile',
      { method: 'GET', signal },
      z.object({ success: z.boolean(), profile: UserProfileSchema })
    ),

  listRepositories: (workspaceId?: string, signal?: AbortSignal): Promise<RepositoryListResponse> => {
    const query = workspaceId ? `?workspaceId=${encodeURIComponent(workspaceId)}` : '';
    return request(
      `/api/repositories${query}`,
      { method: 'GET', signal },
      z.object({
        success: z.boolean(),
        count: z.number(),
        repositories: z.array(RepositorySchema),
      })
    );
  },

  getRepositoryFailures: (
    repoId: string,
    signal?: AbortSignal
  ): Promise<{ repoId: string; failureCount: number; failures: WorkflowFailure[] }> =>
    request(
      `/api/repositories/${encodeURIComponent(repoId)}/failures`,
      { method: 'GET', signal },
      z.object({
        repoId: z.string(),
        failureCount: z.number(),
        failures: z.array(WorkflowFailureSchema),
      })
    ),

  linkRepositoryToWorkspace: (
    repoId: string,
    workspaceId: string
  ): Promise<{ success: boolean; repository: Repository }> =>
    request(
      `/api/repositories/${encodeURIComponent(repoId)}/link-workspace`,
      { method: 'POST', body: JSON.stringify({ workspaceId }) },
      z.object({ success: z.boolean(), repository: RepositorySchema })
    ),

  listDiagnosisHistory: (
    workspaceId?: string,
    signal?: AbortSignal
  ): Promise<{ success: boolean; count: number; diagnoses: DiagnosisHistoryItem[] }> => {
    const query = workspaceId ? `?workspaceId=${encodeURIComponent(workspaceId)}` : '';
    return request(
      `/api/diagnose/history${query}`,
      { method: 'GET', signal },
      z.object({
        success: z.boolean(),
        count: z.number(),
        diagnoses: z.array(DiagnosisHistoryItemSchema),
      })
    );
  },

  getAuthSession: (): Promise<{
    success?: boolean;
    authenticated: boolean;
    user: Record<string, any> | null;
    profile: UserProfile | null;
    ageAttested?: boolean;
    currentWorkspaceId?: string | null;
    currentWorkspace?: Workspace | null;
    workspaces: Workspace[];
  }> =>
    request(
      '/api/auth/session',
      { method: 'GET' },
      z.object({
        success: z.boolean().optional(),
        authenticated: z.boolean(),
        user: z.record(z.string(), z.any()).nullable().optional().default(null),
        profile: UserProfileSchema.nullable().optional().default(null),
        ageAttested: z.boolean().optional(),
        currentWorkspaceId: z.string().nullable().optional(),
        currentWorkspace: WorkspaceSchema.nullable().optional(),
        workspaces: z.array(WorkspaceSchema).optional().default([]),
      })
    ),

  getAuthMe: (): Promise<{
    success?: boolean;
    authenticated?: boolean;
    user: Record<string, any>;
    profile: UserProfile | null;
    ageAttested?: boolean;
    currentWorkspaceId?: string | null;
    currentWorkspace?: Workspace | null;
    workspaces: Workspace[];
  }> =>
    request(
      '/api/auth/me',
      { method: 'GET' },
      z.object({
        success: z.boolean().optional(),
        authenticated: z.boolean().optional(),
        user: z.record(z.string(), z.any()),
        profile: UserProfileSchema.nullable(),
        ageAttested: z.boolean().optional(),
        currentWorkspaceId: z.string().nullable().optional(),
        currentWorkspace: WorkspaceSchema.nullable().optional(),
        workspaces: z.array(WorkspaceSchema).optional().default([]),
      })
    ),

  submitAgeAttestation: (): Promise<{
    success: boolean;
    ageAttested: boolean;
    ageAttestedAt: string | null;
  }> =>
    request(
      '/api/auth/age-attestation',
      { method: 'POST', body: JSON.stringify({ confirmed: true }) },
      z.object({
        success: z.boolean(),
        ageAttested: z.boolean(),
        ageAttestedAt: z.string().nullable(),
      })
    ),

  getGitHubSyncStatus: (
    workspaceId?: string | null,
    signal?: AbortSignal
  ): Promise<WorkspaceSyncStatusResponse> =>
    request(
      workspaceId ? `/api/auth/sync-status?workspaceId=${encodeURIComponent(workspaceId)}` : '/api/auth/sync-status',
      { method: 'GET', signal },
      WorkspaceSyncStatusResponseSchema
    ),

  syncGitHub: (payload?: { workspaceId?: string }): Promise<SyncEnqueueResponse> =>
    request(
      '/api/auth/sync',
      {
        method: 'POST',
        body: JSON.stringify(payload?.workspaceId ? { workspaceId: payload.workspaceId } : {}),
      },
      SyncEnqueueResponseSchema
    ),

  logout: (): Promise<{ success: boolean; message?: string }> =>
    request(
      '/api/auth/logout',
      { method: 'POST' },
      z.object({ success: z.boolean(), message: z.string().optional() })
    ),

  getOnboardingState: (
    workspaceId?: string | null,
    signal?: AbortSignal
  ): Promise<{
    success: boolean;
    records: OnboardingStateRecord[];
  }> => {
    const query = workspaceId ? `?workspaceId=${encodeURIComponent(workspaceId)}` : '';
    return request(
      `/api/onboarding${query}`,
      { method: 'GET', signal },
      z.object({
        success: z.boolean(),
        records: z.array(OnboardingStateRecordSchema),
      })
    );
  },

  upsertOnboardingState: (payload: {
    workspaceId?: string | null;
    guidanceId: string;
    guidanceVersion: number;
    lifecycleStatus: GuidanceLifecycleStatus;
    firstShownAt?: string | null;
    lastShownAt?: string | null;
    completedAt?: string | null;
    dismissedAt?: string | null;
    expiresAt?: string | null;
  }): Promise<{ success: boolean; record: OnboardingStateRecord }> =>
    request(
      '/api/onboarding',
      {
        method: 'PUT',
        body: JSON.stringify(payload),
      },
      z.object({
        success: z.boolean(),
        record: OnboardingStateRecordSchema,
      })
    ),

  resetOnboardingState: (workspaceId?: string | null): Promise<{
    success: boolean;
    clearedCount: number;
  }> =>
    request(
      '/api/onboarding/reset',
      {
        method: 'POST',
        body: JSON.stringify({ workspaceId: workspaceId ?? null }),
      },
      z.object({
        success: z.boolean(),
        clearedCount: z.number(),
      })
    ),

  getFailure: (failureId: string, signal?: AbortSignal): Promise<FailureDetailResponse> =>
    request(
      `/api/failures/${encodeURIComponent(failureId)}`,
      { method: 'GET', signal },
      FailureDetailResponseSchema
    ),

  listOrganizations: (workspaceId?: string, signal?: AbortSignal): Promise<{
    success: boolean;
    count: number;
    organizations: OrganizationSummary[];
  }> => {
    const query = workspaceId ? `?workspaceId=${encodeURIComponent(workspaceId)}` : '';
    return request(
      `/api/organizations${query}`,
      { method: 'GET', signal },
      z.object({
        success: z.boolean(),
        count: z.number(),
        organizations: z.array(OrganizationSummarySchema),
      })
    );
  },

  updateUserProfile: (payload: {
    username?: string;
    fullName?: string;
    bio?: string;
    avatarUrl?: string;
  }): Promise<{ success: boolean; profile: UserProfile }> =>
    request(
      '/api/user/profile',
      { method: 'PUT', body: JSON.stringify(payload) },
      z.object({ success: z.boolean(), profile: UserProfileSchema })
    ),

  switchActiveWorkspace: (
    workspaceId: string
  ): Promise<{ success: boolean; profile: UserProfile }> =>
    request(
      '/api/user/profile/workspace',
      { method: 'PATCH', body: JSON.stringify({ workspaceId }) },
      z.object({ success: z.boolean(), profile: UserProfileSchema })
    ),

  updateWorkspace: (
    workspaceId: string,
    payload: { name?: string; description?: string | null; isPublic?: boolean }
  ): Promise<{ success: boolean; workspace: Workspace }> =>
    request(
      `/api/workspaces/${encodeURIComponent(workspaceId)}`,
      { method: 'PATCH', body: JSON.stringify(payload) },
      z.object({ success: z.boolean(), workspace: WorkspaceSchema })
    ),

  updateWorkspaceMemberRole: (
    workspaceId: string,
    userId: string,
    role: 'owner' | 'admin' | 'developer' | 'viewer'
  ): Promise<{ success: boolean; member: WorkspaceMember }> =>
    request(
      `/api/workspaces/${encodeURIComponent(workspaceId)}/members/${encodeURIComponent(userId)}`,
      { method: 'PATCH', body: JSON.stringify({ role }) },
      z.object({ success: z.boolean(), member: WorkspaceMemberSchema })
    ),

  removeWorkspaceMember: (
    workspaceId: string,
    userId: string
  ): Promise<{ success: boolean; message?: string }> =>
    request(
      `/api/workspaces/${encodeURIComponent(workspaceId)}/members/${encodeURIComponent(userId)}`,
      { method: 'DELETE' },
      z.object({ success: z.boolean(), message: z.string().optional() })
    ),

  getTelemetryOverview: (workspaceId: string, signal?: AbortSignal): Promise<TelemetryOverview> =>
    request(
      `/api/telemetry/overview?workspaceId=${encodeURIComponent(workspaceId)}`,
      { method: 'GET', signal },
      TelemetryOverviewSchema
    ),

  getWorkspaceAuditLogs: (
    workspaceId: string,
    limit = 25,
    offset = 0,
    signal?: AbortSignal
  ): Promise<WorkspaceAuditLogsResponse> =>
    request(
      `/api/telemetry/audit-logs?workspaceId=${encodeURIComponent(workspaceId)}&limit=${limit}&offset=${offset}`,
      { method: 'GET', signal },
      WorkspaceAuditLogsResponseSchema
    ),

  // --- Feedback, Security Disclosures & In-App Notifications ---

  getFeedbackCapabilities: (signal?: AbortSignal): Promise<FeedbackCapabilities> =>
    request('/api/feedback/capabilities', { method: 'GET', signal }, FeedbackCapabilitiesSchema),

  submitFeedback: (payload: {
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
  }): Promise<{ success: boolean; duplicate?: boolean; submission: FeedbackSubmission }> =>
    request(
      '/api/feedback',
      { method: 'POST', body: JSON.stringify(payload) },
      z.object({ success: z.boolean(), duplicate: z.boolean().optional(), submission: FeedbackSubmissionSchema })
    ),

  listFeedback: (
    params: { status?: FeedbackStatus; category?: FeedbackCategory; limit?: number; offset?: number } = {},
    signal?: AbortSignal
  ): Promise<{
    success: boolean;
    submissions: FeedbackSubmission[];
    total: number;
  }> => {
    const qs = new URLSearchParams();
    if (params.status) qs.set('status', params.status);
    if (params.category) qs.set('category', params.category);
    if (params.limit) qs.set('limit', String(params.limit));
    if (params.offset !== undefined) qs.set('offset', String(params.offset));
    const suffix = qs.toString() ? `?${qs.toString()}` : '';
    return request(
      `/api/feedback${suffix}`,
      { method: 'GET', signal },
      z.object({ success: z.boolean(), submissions: z.array(FeedbackSubmissionSchema), total: z.number() })
    );
  },

  getFeedbackDetail: (id: string, signal?: AbortSignal): Promise<FeedbackDetailResponse> =>
    request(`/api/feedback/${encodeURIComponent(id)}`, { method: 'GET', signal }, FeedbackDetailResponseSchema),

  addFeedbackMessage: (id: string, message: string): Promise<{ success: boolean; message: FeedbackMessage }> =>
    request(
      `/api/feedback/${encodeURIComponent(id)}/messages`,
      { method: 'POST', body: JSON.stringify({ message }) },
      z.object({ success: z.boolean(), message: FeedbackMessageSchema })
    ),

  uploadFeedbackAttachment: (
    id: string,
    payload: { filename: string; contentBase64: string }
  ): Promise<{ success: boolean; attachment: FeedbackAttachment }> =>
    request(
      `/api/feedback/${encodeURIComponent(id)}/attachments`,
      { method: 'POST', body: JSON.stringify(payload) },
      z.object({ success: z.boolean(), attachment: FeedbackAttachmentSchema })
    ),

  downloadProtectedAttachment: async (endpoint: string, fallbackFilename: string): Promise<void> => {
    const headers = new Headers();
    const token = await getAccessToken();
    if (token) headers.set('Authorization', `Bearer ${token}`);
    const response = await fetch(`${API_BASE_URL}${endpoint}`, {
      method: 'GET',
      headers,
      credentials: 'same-origin',
    });
    if (!response.ok) {
      throw new ApiError(SAFE_STATUS_MESSAGES[response.status] ?? 'Failed to download attachment', response.status);
    }
    const blob = await response.blob();
    const objectUrl = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = objectUrl;
    link.download = fallbackFilename;
    document.body.appendChild(link);
    link.click();
    link.remove();
    setTimeout(() => URL.revokeObjectURL(objectUrl), 1000);
  },

  submitSecurityReport: (payload: {
    title: string;
    vulnerabilityCategory: SecurityCategory;
    affectedComponent: string;
    severity: SecuritySeverity;
    description: string;
    reproductionSteps: string;
    potentialImpact: string;
    pocDescription?: string | null;
    idempotencyKey?: string;
  }): Promise<{ success: boolean; duplicate?: boolean; report: SecurityReportSummary }> =>
    request(
      '/api/security-reports',
      { method: 'POST', body: JSON.stringify(payload) },
      z.object({ success: z.boolean(), duplicate: z.boolean().optional(), report: SecurityReportSummarySchema })
    ),

  listSecurityReports: (
    params: { limit?: number; offset?: number } = {},
    signal?: AbortSignal
  ): Promise<{
    success: boolean;
    reports: SecurityReportSummary[];
    total: number;
  }> => {
    const qs = new URLSearchParams();
    if (params.limit) qs.set('limit', String(params.limit));
    if (params.offset !== undefined) qs.set('offset', String(params.offset));
    const suffix = qs.toString() ? `?${qs.toString()}` : '';
    return request(
      `/api/security-reports${suffix}`,
      { method: 'GET', signal },
      z.object({ success: z.boolean(), reports: z.array(SecurityReportSummarySchema), total: z.number() })
    );
  },

  getSecurityReportDetail: (id: string, signal?: AbortSignal): Promise<SecurityReportDetailResponse> =>
    request(
      `/api/security-reports/${encodeURIComponent(id)}`,
      { method: 'GET', signal },
      SecurityReportDetailResponseSchema
    ),

  addSecurityReportMessage: (id: string, message: string): Promise<{ success: boolean; message: SecurityReportMessage }> =>
    request(
      `/api/security-reports/${encodeURIComponent(id)}/messages`,
      { method: 'POST', body: JSON.stringify({ message }) },
      z.object({ success: z.boolean(), message: SecurityReportMessageSchema })
    ),

  uploadSecurityAttachment: (
    id: string,
    payload: { filename: string; contentBase64: string }
  ): Promise<{ success: boolean; attachment: FeedbackAttachment }> =>
    request(
      `/api/security-reports/${encodeURIComponent(id)}/attachments`,
      { method: 'POST', body: JSON.stringify(payload) },
      z.object({ success: z.boolean(), attachment: FeedbackAttachmentSchema })
    ),

  listAdminFeedback: (params: {
    search?: string;
    category?: FeedbackCategory;
    status?: FeedbackStatus;
    priority?: FeedbackPriority;
    sort?: 'newest' | 'oldest' | 'priority' | 'updated';
    limit?: number;
    offset?: number;
  } = {}): Promise<{ success: boolean; submissions: FeedbackSubmission[]; total: number }> => {
    const qs = new URLSearchParams();
    if (params.search) qs.set('search', params.search);
    if (params.category) qs.set('category', params.category);
    if (params.status) qs.set('status', params.status);
    if (params.priority) qs.set('priority', params.priority);
    if (params.sort) qs.set('sort', params.sort);
    if (params.limit) qs.set('limit', String(params.limit));
    if (params.offset !== undefined) qs.set('offset', String(params.offset));
    const suffix = qs.toString() ? `?${qs.toString()}` : '';
    return request(
      `/api/admin/feedback${suffix}`,
      { method: 'GET' },
      z.object({ success: z.boolean(), submissions: z.array(FeedbackSubmissionSchema), total: z.number() })
    );
  },

  getAdminFeedbackAnalytics: (): Promise<FeedbackAnalyticsResponse> =>
    request('/api/admin/feedback/analytics', { method: 'GET' }, FeedbackAnalyticsResponseSchema),

  getAdminFeedbackDetail: (id: string): Promise<FeedbackDetailResponse> =>
    request(`/api/admin/feedback/${encodeURIComponent(id)}`, { method: 'GET' }, FeedbackDetailResponseSchema),

  updateAdminFeedback: (
    id: string,
    payload: {
      status?: FeedbackStatus;
      priority?: FeedbackPriority;
      assignedAdminId?: string | null;
      duplicateOfId?: string | null;
    }
  ): Promise<{ success: boolean; submission: FeedbackSubmission }> =>
    request(
      `/api/admin/feedback/${encodeURIComponent(id)}`,
      { method: 'PATCH', body: JSON.stringify(payload) },
      z.object({ success: z.boolean(), submission: FeedbackSubmissionSchema })
    ),

  addAdminFeedbackMessage: (
    id: string,
    payload: { message: string; visibility: 'public' | 'internal_note' }
  ): Promise<{ success: boolean; message: FeedbackMessage }> =>
    request(
      `/api/admin/feedback/${encodeURIComponent(id)}/messages`,
      { method: 'POST', body: JSON.stringify(payload) },
      z.object({ success: z.boolean(), message: FeedbackMessageSchema })
    ),

  listAdminSecurityReports: (params: {
    status?: SecurityReportStatus;
    severity?: SecuritySeverity;
    search?: string;
    limit?: number;
    offset?: number;
  } = {}): Promise<{ success: boolean; reports: SecurityReportSummary[]; total: number }> => {
    const qs = new URLSearchParams();
    if (params.status) qs.set('status', params.status);
    if (params.severity) qs.set('severity', params.severity);
    if (params.search) qs.set('search', params.search);
    if (params.limit) qs.set('limit', String(params.limit));
    if (params.offset !== undefined) qs.set('offset', String(params.offset));
    const suffix = qs.toString() ? `?${qs.toString()}` : '';
    return request(
      `/api/admin/security-reports${suffix}`,
      { method: 'GET' },
      z.object({ success: z.boolean(), reports: z.array(SecurityReportSummarySchema), total: z.number() })
    );
  },

  getAdminSecurityReportDetail: (id: string): Promise<SecurityReportDetailResponse> =>
    request(`/api/admin/security-reports/${encodeURIComponent(id)}`, { method: 'GET' }, SecurityReportDetailResponseSchema),

  updateAdminSecurityReport: (
    id: string,
    payload: {
      status?: SecurityReportStatus;
      severity?: SecuritySeverity;
      assignedReviewerId?: string | null;
      remediationNotes?: string | null;
    }
  ): Promise<{ success: boolean; report: SecurityReportSummary }> =>
    request(
      `/api/admin/security-reports/${encodeURIComponent(id)}`,
      { method: 'PATCH', body: JSON.stringify(payload) },
      z.object({ success: z.boolean(), report: SecurityReportSummarySchema })
    ),

  addAdminSecurityMessage: (
    id: string,
    payload: { message: string; visibility: 'reporter_and_reviewers' | 'reviewer_internal' }
  ): Promise<{ success: boolean; message: SecurityReportMessage }> =>
    request(
      `/api/admin/security-reports/${encodeURIComponent(id)}/messages`,
      { method: 'POST', body: JSON.stringify(payload) },
      z.object({ success: z.boolean(), message: SecurityReportMessageSchema })
    ),

  listNotifications: (limit = 20, signal?: AbortSignal): Promise<NotificationsListResponse> =>
    request(`/api/notifications?limit=${limit}`, { method: 'GET', signal }, NotificationsListResponseSchema),

  markNotificationRead: (id: string): Promise<{ success: boolean; notification: NotificationRecord }> =>
    request(
      `/api/notifications/${encodeURIComponent(id)}/read`,
      { method: 'PATCH' },
      z.object({ success: z.boolean(), notification: NotificationRecordSchema })
    ),

  markAllNotificationsRead: (): Promise<{ success: boolean; updated: number }> =>
    request('/api/notifications/read-all', { method: 'POST' }, z.object({ success: z.boolean(), updated: z.number() })),
};
