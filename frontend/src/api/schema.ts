import { z } from 'zod';

/**
 * Runtime contracts for every response the frontend consumes.
 *
 * These mirror the Express handlers. Optional/passthrough fields are deliberate:
 * the backend may add fields, and a stricter schema would turn an additive
 * change into a broken screen. Fields the UI depends on stay required.
 */

// ---------------------------------------------------------------------------
// 1. Health
// ---------------------------------------------------------------------------

const DependencyHealthSchema = z
  .object({
    status: z.string().optional(),
    isHealthy: z.boolean().optional(),
    latencyMs: z.number().optional(),
    poolTotal: z.number().optional(),
    poolIdle: z.number().optional(),
    pgVersion: z.string().optional(),
    hasPgvector: z.boolean().optional(),
    backend: z.string().optional(),
    enabled: z.boolean().optional(),
    pending: z.number().optional(),
    failed: z.number().optional(),
  })
  .loose();

export const HealthSchema = z.object({
  status: z.string(),
  service: z.string().optional(),
  version: z.string().optional(),
  environment: z.string().optional(),
  region: z.string().nullable().optional(),
  timestamp: z.string().optional(),
  uptimeSeconds: z.number().optional(),
  dependencies: z
    .object({
      // Coordination and queue replaced Redis in the Vercel-native architecture.
      database: DependencyHealthSchema.optional(),
      coordination: DependencyHealthSchema.optional(),
      queue: DependencyHealthSchema.optional(),
      redis: DependencyHealthSchema.optional(),
    })
    .loose()
    .optional(),
});
export type HealthData = z.infer<typeof HealthSchema>;

// ---------------------------------------------------------------------------
// 2. Dashboard / flaky leaderboard
// ---------------------------------------------------------------------------

export const FlakyLeaderboardItemSchema = z.object({
  rank: z.number(),
  identifier: z.string(),
  flakinessScore: z.union([z.number(), z.string().transform((v) => parseFloat(v))]),
  occurrences30d: z.number(),
  occurrences90d: z.number(),
  sameShaRetryPasses: z.number(),
  lastSeen: z.string(),
  sigId: z.string().optional(),
});
export type FlakyLeaderboardItem = z.infer<typeof FlakyLeaderboardItemSchema>;

export const DashboardSchema = z.object({
  orgSlug: z.string(),
  plan: z.string(),
  flakyTestLeaderboard: z.array(FlakyLeaderboardItemSchema),
});
export type DashboardData = z.infer<typeof DashboardSchema>;

// ---------------------------------------------------------------------------
// 3. Failure signatures
// ---------------------------------------------------------------------------

export const SignatureTimelineItemSchema = z.object({
  id: z.string().optional(),
  githubRunId: z.union([z.string(), z.number()]),
  githubJobId: z.union([z.string(), z.number()]).optional(),
  workflowName: z.string().optional(),
  jobName: z.string().optional(),
  failedStepName: z.string().optional(),
  commitSha: z.string(),
  branch: z.string(),
  prNumber: z.number().nullable().optional(),
  exitCode: z.number().nullable().optional(),
  durationMs: z.number().nullable().optional(),
  failedAt: z.string(),
  sanitizedLogSnippet: z.string(),
});
export type SignatureTimelineItem = z.infer<typeof SignatureTimelineItemSchema>;

export const SignatureDetailSchema = z.object({
  id: z.string(),
  signatureHash: z.string(),
  normalizedTemplate: z.string(),
  testIdentifier: z.string(),
  errorCategory: z.string(),
  flakinessScore: z.union([z.number(), z.string().transform((v) => parseFloat(v))]),
  totalOccurrences: z.number(),
  mainBranchOccurrences: z.number(),
  uniquePrsAffected: z.number(),
  sameShaRetryPasses: z.number(),
  cachedRootCause: z.string().nullable().optional(),
  cachedNextCheck: z.string().nullable().optional(),
  firstSeenAt: z.string(),
  lastSeenAt: z.string(),
  occurrenceCount: z.number().optional(),
  crossRunTimeline: z.array(SignatureTimelineItemSchema),
});
export type SignatureDetail = z.infer<typeof SignatureDetailSchema>;

// ---------------------------------------------------------------------------
// 4. Ad-hoc diagnosis
// ---------------------------------------------------------------------------

export const AdhocDiagnoseRequestSchema = z.object({
  rawLog: z.string().trim().min(1, 'Paste a CI log to diagnose').max(500_000, 'Logs are capped at 500,000 characters'),
  jobName: z.string().trim().min(1).max(200).default('build'),
  stepName: z.string().trim().min(1).max(200).default('test'),
  modifiedFiles: z.array(z.string()).default([]),
});
export type AdhocDiagnoseRequest = z.infer<typeof AdhocDiagnoseRequestSchema>;

export const AdhocDiagnoseResponseSchema = z.object({
  requestId: z.string().nullable().optional(),
  source: z.enum(['ai', 'fallback', 'cache']).optional(),
  rootCause: z.string().optional(),
  confidence: z
    .object({ level: z.string(), score: z.number(), reasoning: z.string() })
    .loose()
    .optional(),
  evidence: z
    .array(
      z.object({
        line_number: z.number(),
        content: z.string(),
        explanation: z.string().optional(),
      })
    )
    .optional(),
  suggestedFix: z.string().optional(),
  signatureHash: z.string(),
  detectedFramework: z.string().optional(),
  detectedExitCode: z.number().nullable().optional(),
  flakinessScore: z.number(),
  diagnosis: z
    .object({
      root_cause_clues: z.string(),
      likely_flaky_test: z
        .object({
          is_flaky: z.boolean().optional(),
          is_likely_flaky: z.boolean().optional(),
          confidence: z.number().optional(),
          test_name: z.string().nullable().optional(),
          reasoning: z.string().optional(),
        })
        .loose()
        .optional(),
      relevant_log_lines: z.array(
        z.object({
          line_number: z.number(),
          content: z.string(),
          explanation: z.string().optional(),
        })
      ),
      recommended_next_checks: z.array(z.string()).optional().default([]),
      suggested_next_check: z.string().optional(),
      local_repro_command: z.string().nullable().optional(),
    })
    .loose(),
  // Present when the deterministic provider answered instead of a live model.
  provider: z.string().optional(),
  isFallback: z.boolean().optional(),
  fallbackReason: z.string().optional(),
});
export type AdhocDiagnoseResponse = z.infer<typeof AdhocDiagnoseResponseSchema>;

// ---------------------------------------------------------------------------
// 5. Workspaces and profile
// ---------------------------------------------------------------------------

export const WorkspaceMemberSchema = z.object({
  id: z.string(),
  workspace_id: z.string(),
  user_id: z.string(),
  role: z.string(),
  status: z.string().optional(),
  created_at: z.string().optional(),
  username: z.string().nullable().optional(),
  full_name: z.string().nullable().optional(),
  avatar_url: z.string().nullable().optional(),
});
export type WorkspaceMember = z.infer<typeof WorkspaceMemberSchema>;

export const WorkspaceSchema = z.object({
  id: z.string(),
  name: z.string(),
  type: z.string(),
  owner_id: z.string().nullable().optional(),
  parent_workspace_id: z.string().nullable().optional(),
  description: z.string().nullable().optional(),
  is_public: z.boolean(),
  created_at: z.string().optional(),
  updated_at: z.string().optional(),
});
export type Workspace = z.infer<typeof WorkspaceSchema>;

export const UserProfileSchema = z.object({
  id: z.string(),
  user_id: z.string(),
  username: z.string(),
  full_name: z.string().nullable().optional(),
  avatar_url: z.string().nullable().optional(),
  bio: z.string().nullable().optional(),
  current_workspace_id: z.string().nullable().optional(),
  age_attested_at: z.string().nullable().optional(),
  created_at: z.string().optional(),
  updated_at: z.string().optional(),
});
export type UserProfile = z.infer<typeof UserProfileSchema>;

// ---------------------------------------------------------------------------
// 7. Repositories and failures
// ---------------------------------------------------------------------------

export const RepositorySchema = z.object({
  id: z.string(),
  org_id: z.string(),
  workspace_id: z.string().nullable().optional(),
  github_repo_id: z.union([z.number(), z.string().transform((v) => Number(v))]),
  full_name: z.string(),
  default_branch: z.string(),
  is_active: z.boolean(),
  created_at: z.string().optional(),
  failure_count: z.number().int().nonnegative().optional(),
});
export type Repository = z.infer<typeof RepositorySchema>;

export const WorkflowFailureSchema = z.object({
  id: z.string(),
  githubRunId: z.union([z.string(), z.number()]),
  githubJobId: z.union([z.string(), z.number()]).optional(),
  workflowName: z.string().optional(),
  jobName: z.string().optional(),
  failedStepName: z.string().optional(),
  commitSha: z.string(),
  branch: z.string(),
  prNumber: z.number().nullable().optional(),
  actorLogin: z.string().nullable().optional(),
  exitCode: z.number().nullable().optional(),
  durationMs: z.number().nullable().optional(),
  failedAt: z.string(),
  sanitizedLogSnippet: z.string(),
});
export type WorkflowFailure = z.infer<typeof WorkflowFailureSchema>;

// ---------------------------------------------------------------------------
// 8. Diagnosis history
// ---------------------------------------------------------------------------

export const DiagnosisHistoryItemSchema = z.object({
  id: z.string(),
  failureId: z.string().optional(),
  repoFullName: z.string().nullable().optional(),
  workflowName: z.string().nullable().optional(),
  jobName: z.string().nullable().optional(),
  failedStepName: z.string().nullable().optional(),
  commitSha: z.string().nullable().optional(),
  branch: z.string().nullable().optional(),
  prNumber: z.number().nullable().optional(),
  signatureHash: z.string().nullable().optional(),
  errorCategory: z.string().default('unknown'),
  flakinessScore: z.union([z.number(), z.string().transform((v) => parseFloat(v))]).default(0),
  rootCauseClues: z.string(),
  likelyFlakyTest: z.string().nullable().optional(),
  suggestedNextCheck: z.string().nullable().optional(),
  localReproCommand: z.string().nullable().optional(),
  source: z.enum(['ai', 'fallback', 'cache']).optional(),
  confidence: z
    .object({ level: z.string(), score: z.number(), reasoning: z.string().optional() })
    .loose()
    .optional(),
  llmModelUsed: z.string().optional(),
  promptTokens: z.number().optional(),
  completionTokens: z.number().optional(),
  createdAt: z.string(),
});
export type DiagnosisHistoryItem = z.infer<typeof DiagnosisHistoryItemSchema>;

// ---------------------------------------------------------------------------
// 9. Adaptive Onboarding State
// ---------------------------------------------------------------------------

export const GuidanceLifecycleStatusSchema = z.enum([
  'not_seen',
  'shown',
  'dismissed',
  'skipped',
  'completed',
  'expired',
  'superseded',
]);
export type GuidanceLifecycleStatus = z.infer<typeof GuidanceLifecycleStatusSchema>;

export const OnboardingStateRecordSchema = z.object({
  id: z.string().optional(),
  user_profile_id: z.string().optional(),
  workspace_id: z.string().nullable().optional(),
  guidance_id: z.string(),
  guidance_version: z.number().int().default(1),
  lifecycle_status: GuidanceLifecycleStatusSchema,
  first_shown_at: z.string().nullable().optional(),
  last_shown_at: z.string().nullable().optional(),
  completed_at: z.string().nullable().optional(),
  dismissed_at: z.string().nullable().optional(),
  expires_at: z.string().nullable().optional(),
  updated_at: z.string().optional(),
});
export type OnboardingStateRecord = z.infer<typeof OnboardingStateRecordSchema>;

// ---------------------------------------------------------------------------
// 10. Organizations & Quota
// ---------------------------------------------------------------------------

export const OrganizationSummarySchema = z.object({
  id: z.string(),
  workspace_id: z.string().nullable().optional(),
  github_installation_id: z.union([z.number(), z.string().transform((v) => Number(v))]),
  slug: z.string(),
  login: z.string(),
  account_type: z.string(),
  plan: z.string(),
  installation_status: z.string().default('active'),
  auto_retry_policy: z.boolean().default(false),
  has_slack_webhook: z.boolean().default(false),
  has_discord_webhook: z.boolean().default(false),
  created_at: z.string().optional(),
  updated_at: z.string().optional(),
});
export type OrganizationSummary = z.infer<typeof OrganizationSummarySchema>;

// ---------------------------------------------------------------------------
// 11. Single Workflow Failure Detail + Attached Diagnostic Report
// ---------------------------------------------------------------------------

export const FailureDetailSchema = z.object({
  id: z.string(),
  repositoryId: z.string(),
  repoFullName: z.string().nullable().optional(),
  workflowName: z.string().optional(),
  jobName: z.string().optional(),
  failedStepName: z.string().nullable().optional(),
  branch: z.string(),
  commitSha: z.string(),
  prNumber: z.number().nullable().optional(),
  actorLogin: z.string().nullable().optional(),
  githubRunId: z.union([z.string(), z.number()]),
  githubJobId: z.union([z.string(), z.number()]).optional(),
  githubRunAttempt: z.number().optional(),
  durationMs: z.number().nullable().optional(),
  exitCode: z.number().nullable().optional(),
  failedAt: z.string(),
  sanitizedLogSnippet: z.string(),
  signatureId: z.string().nullable().optional(),
  signatureHash: z.string().nullable().optional(),
  errorCategory: z.string().nullable().optional(),
  flakinessScore: z.number().nullable().optional(),
});
export type FailureDetail = z.infer<typeof FailureDetailSchema>;

export const FailureDiagnosticReportSchema = z.object({
  id: z.string(),
  failureId: z.string(),
  rootCauseClues: z.string(),
  likelyFlakyTest: z.string().nullable().optional(),
  flakyConfidence: z.number(),
  relevantLogLines: z
    .array(
      z.object({
        line_number: z.number(),
        content: z.string(),
        explanation: z.string().optional(),
      })
    )
    .default([]),
  suggestedNextCheck: z.string().nullable().optional(),
  suggestedFix: z.string().nullable().optional(),
  source: z.enum(['ai', 'fallback', 'cache']).optional(),
  confidence: z
    .object({ level: z.string(), score: z.number(), reasoning: z.string().optional() })
    .loose()
    .optional(),
  fallbackReason: z.string().nullable().optional(),
  llmModelUsed: z.string().optional(),
  promptTokens: z.number().optional(),
  completionTokens: z.number().optional(),
  createdAt: z.string(),
});
export type FailureDiagnosticReport = z.infer<typeof FailureDiagnosticReportSchema>;

export const FailureDetailResponseSchema = z.object({
  success: z.boolean(),
  failure: FailureDetailSchema,
  report: FailureDiagnosticReportSchema.nullable(),
});
export type FailureDetailResponse = z.infer<typeof FailureDetailResponseSchema>;

// ---------------------------------------------------------------------------
// 12. Operational Telemetry & Workspace Audit Logs
// ---------------------------------------------------------------------------

export const TelemetryOverviewSchema = z.object({
  success: z.boolean(),
  workspaceId: z.string(),
  generatedAt: z.string(),
  queue: z.object({
    pending: z.number(),
    processing: z.number(),
    completed: z.number(),
    failed: z.number(),
    dead: z.number(),
    deadLetters: z.number(),
  }),
  aiGateway: z.object({
    windowDays: z.number(),
    totalRequests: z.number(),
    successCount: z.number(),
    failedCount: z.number(),
    avgLatencyMs: z.number(),
    promptTokens: z.number(),
    completionTokens: z.number(),
    circuitBreakers: z.array(
      z.object({
        providerId: z.string(),
        state: z.string(),
        consecutiveFailures: z.number(),
        lastSuccessAt: z.string().nullable().optional(),
        lastFailureAt: z.string().nullable().optional(),
      })
    ),
  }),
  pipeline: z.object({
    repositories: z.number(),
    activeRepositories: z.number(),
    failures7d: z.number(),
    diagnoses7d: z.number(),
  }),
  recentEvents: z.array(
    z.object({
      id: z.string(),
      eventName: z.string(),
      category: z.string(),
      status: z.string(),
      durationMs: z.number().nullable().optional(),
      createdAt: z.string(),
    })
  ),
});
export type TelemetryOverview = z.infer<typeof TelemetryOverviewSchema>;

export const WorkspaceAuditLogEntrySchema = z.object({
  id: z.string(),
  action: z.string(),
  resourceType: z.string(),
  resourceId: z.string().nullable().optional(),
  metadata: z.record(z.string(), z.unknown()).default({}),
  requestId: z.string().nullable().optional(),
  actorUsername: z.string().nullable().optional(),
  createdAt: z.string(),
});
export type WorkspaceAuditLogEntry = z.infer<typeof WorkspaceAuditLogEntrySchema>;

export const WorkspaceAuditLogsResponseSchema = z.object({
  success: z.boolean(),
  workspaceId: z.string(),
  logs: z.array(WorkspaceAuditLogEntrySchema),
  pagination: z.object({
    total: z.number(),
    limit: z.number(),
    offset: z.number(),
  }),
});
export type WorkspaceAuditLogsResponse = z.infer<typeof WorkspaceAuditLogsResponseSchema>;

// ---------------------------------------------------------------------------
// 13. Feedback, Security Disclosures & In-App Notifications
// ---------------------------------------------------------------------------

export const FeedbackCategoryEnum = z.enum([
  'bug_report',
  'feature_request',
  'general_feedback',
  'improvement',
  'performance',
]);
export type FeedbackCategory = z.infer<typeof FeedbackCategoryEnum>;

export const FeedbackStatusEnum = z.enum([
  'submitted',
  'under_review',
  'planned',
  'in_progress',
  'awaiting_user',
  'resolved',
  'closed',
  'declined',
]);
export type FeedbackStatus = z.infer<typeof FeedbackStatusEnum>;

export const FeedbackPriorityEnum = z.enum(['low', 'medium', 'high', 'critical']);
export type FeedbackPriority = z.infer<typeof FeedbackPriorityEnum>;

export const SecurityCategoryEnum = z.enum([
  'broken_access_control',
  'authentication',
  'authorization_idor',
  'sql_injection',
  'xss',
  'ssrf',
  'information_disclosure',
  'cryptographic_weakness',
  'business_logic',
  'other',
]);
export type SecurityCategory = z.infer<typeof SecurityCategoryEnum>;

export const SecuritySeverityEnum = z.enum(['low', 'medium', 'high', 'critical']);
export type SecuritySeverity = z.infer<typeof SecuritySeverityEnum>;

export const SecurityReportStatusEnum = z.enum([
  'submitted',
  'triaging',
  'confirmed',
  'remediating',
  'resolved',
  'closed',
  'invalid',
]);
export type SecurityReportStatus = z.infer<typeof SecurityReportStatusEnum>;

export const FeedbackCapabilitiesSchema = z.object({
  success: z.boolean(),
  capabilities: z.object({
    isFeedbackAdmin: z.boolean(),
    isSecurityReviewer: z.boolean(),
    securityStorageConfigured: z.boolean(),
  }),
});
export type FeedbackCapabilities = z.infer<typeof FeedbackCapabilitiesSchema>;

export const WorkspaceSyncStateSchema = z.object({
  workspaceId: z.string().nullable(),
  userProfileId: z.string().optional(),
  status: z.enum(['idle', 'queued', 'syncing', 'completed', 'failed', 'reauth_required']),
  activeSyncRequestId: z.string().nullable().optional(),
  attemptCount: z.number().optional(),
  retryable: z.boolean().optional(),
  organizationsSynced: z.number(),
  repositoriesSynced: z.number(),
  lastError: z.string().nullable(),
  startedAt: z.string().nullable(),
  completedAt: z.string().nullable(),
  revokedAt: z.string().nullable().optional(),
  updatedAt: z.string(),
});
export type WorkspaceSyncState = z.infer<typeof WorkspaceSyncStateSchema>;

export const WorkspaceSyncStatusResponseSchema = z.object({
  success: z.boolean(),
  sync: WorkspaceSyncStateSchema,
});
export type WorkspaceSyncStatusResponse = z.infer<typeof WorkspaceSyncStatusResponseSchema>;

export const SyncEnqueueResponseSchema = z.object({
  success: z.boolean(),
  status: z.literal('queued'),
  jobId: z.string().optional(),
  syncRequestId: z.string().optional(),
  workspaceId: z.string(),
  sync: WorkspaceSyncStateSchema.nullable().optional(),
});
export type SyncEnqueueResponse = z.infer<typeof SyncEnqueueResponseSchema>;

export const FeedbackSubmissionSchema = z.object({
  id: z.string(),
  reference_id: z.string(),
  user_profile_id: z.string(),
  workspace_id: z.string().nullable().optional(),
  category: FeedbackCategoryEnum,
  title: z.string(),
  description: z.string(),
  status: FeedbackStatusEnum,
  priority: FeedbackPriorityEnum,
  affected_route: z.string().nullable().optional(),
  steps_to_reproduce: z.string().nullable().optional(),
  expected_behavior: z.string().nullable().optional(),
  actual_behavior: z.string().nullable().optional(),
  problem_statement: z.string().nullable().optional(),
  diagnostic_context: z.record(z.string(), z.unknown()).default({}),
  assigned_admin_id: z.string().nullable().optional(),
  assigned_admin_username: z.string().nullable().optional(),
  duplicate_of_id: z.string().nullable().optional(),
  related_submission_ids: z.array(z.string()).default([]),
  created_at: z.string(),
  updated_at: z.string(),
  resolved_at: z.string().nullable().optional(),
  submitter_username: z.string().nullable().optional(),
  submitter_email: z.string().nullable().optional(),
  public_message_count: z.number().optional(),
  total_message_count: z.number().optional(),
  attachment_count: z.number().optional(),
  has_admin_response: z.boolean().optional(),
});
export type FeedbackSubmission = z.infer<typeof FeedbackSubmissionSchema>;

export const FeedbackMessageSchema = z.object({
  id: z.string(),
  submission_id: z.string(),
  author_profile_id: z.string().nullable().optional(),
  author_username: z.string().nullable().optional(),
  message: z.string(),
  visibility: z.enum(['public', 'internal_note']),
  created_at: z.string(),
});
export type FeedbackMessage = z.infer<typeof FeedbackMessageSchema>;

export const FeedbackAttachmentSchema = z.object({
  id: z.string(),
  submission_id: z.string().optional(),
  report_id: z.string().optional(),
  uploader_profile_id: z.string().nullable().optional(),
  original_filename: z.string(),
  detected_content_type: z.enum(['image/png', 'image/jpeg', 'image/webp']),
  file_size: z.number(),
  created_at: z.string(),
});
export type FeedbackAttachment = z.infer<typeof FeedbackAttachmentSchema>;

export const FeedbackStatusHistorySchema = z.object({
  id: z.string(),
  submission_id: z.string(),
  previous_status: z.string().nullable().optional(),
  new_status: z.string(),
  changed_by_profile_id: z.string().nullable().optional(),
  changed_by_username: z.string().nullable().optional(),
  created_at: z.string(),
});
export type FeedbackStatusHistory = z.infer<typeof FeedbackStatusHistorySchema>;

export const FeedbackDetailResponseSchema = z.object({
  success: z.boolean(),
  submission: FeedbackSubmissionSchema,
  messages: z.array(FeedbackMessageSchema),
  attachments: z.array(FeedbackAttachmentSchema),
  statusHistory: z.array(FeedbackStatusHistorySchema),
  auditEvents: z
    .array(
      z.object({
        id: z.string(),
        actor_profile_id: z.string().nullable().optional(),
        actor_username: z.string().nullable().optional(),
        action: z.string(),
        safe_metadata: z.record(z.string(), z.unknown()).default({}),
        created_at: z.string(),
      })
    )
    .optional(),
});
export type FeedbackDetailResponse = z.infer<typeof FeedbackDetailResponseSchema>;

export const FeedbackAnalyticsResponseSchema = z.object({
  success: z.boolean(),
  analytics: z.object({
    totalSubmissions: z.number(),
    newSubmissions: z.number(),
    underReviewSubmissions: z.number(),
    openBugReports: z.number(),
    featureRequests: z.number(),
    resolvedSubmissions: z.number(),
    avgResolutionHours: z.number().nullable(),
    byCategory: z.array(z.object({ category: z.string(), count: z.number() })),
    byStatus: z.array(z.object({ status: z.string(), count: z.number() })),
    volumeLast14Days: z.array(z.object({ day: z.string(), count: z.number() })),
  }),
});
export type FeedbackAnalyticsResponse = z.infer<typeof FeedbackAnalyticsResponseSchema>;

export const SecurityReportSummarySchema = z.object({
  id: z.string(),
  reference_id: z.string(),
  reporter_profile_id: z.string(),
  reporter_username: z.string().nullable().optional(),
  title: z.string(),
  vulnerability_category: SecurityCategoryEnum,
  affected_component: z.string(),
  severity: SecuritySeverityEnum,
  status: SecurityReportStatusEnum,
  assigned_reviewer_id: z.string().nullable().optional(),
  assigned_reviewer_username: z.string().nullable().optional(),
  remediation_notes: z.string().nullable().optional(),
  created_at: z.string(),
  updated_at: z.string(),
  resolved_at: z.string().nullable().optional(),
  message_count: z.number().optional(),
  attachment_count: z.number().optional(),
});
export type SecurityReportSummary = z.infer<typeof SecurityReportSummarySchema>;

export const SecurityReportMessageSchema = z.object({
  id: z.string(),
  report_id: z.string(),
  author_profile_id: z.string().nullable().optional(),
  author_username: z.string().nullable().optional(),
  message: z.string(),
  visibility: z.enum(['reporter_and_reviewers', 'reviewer_internal']),
  created_at: z.string(),
});
export type SecurityReportMessage = z.infer<typeof SecurityReportMessageSchema>;

export const SecurityReportDetailResponseSchema = z.object({
  success: z.boolean(),
  report: SecurityReportSummarySchema,
  details: z.object({
    description: z.string(),
    reproductionSteps: z.string(),
    potentialImpact: z.string(),
    pocDescription: z.string().nullable().optional(),
  }),
  messages: z.array(SecurityReportMessageSchema),
  attachments: z.array(FeedbackAttachmentSchema),
  auditEvents: z
    .array(
      z.object({
        id: z.string(),
        actor_profile_id: z.string().nullable().optional(),
        actor_username: z.string().nullable().optional(),
        action: z.string(),
        safe_metadata: z.record(z.string(), z.unknown()).default({}),
        created_at: z.string(),
      })
    )
    .optional(),
});
export type SecurityReportDetailResponse = z.infer<typeof SecurityReportDetailResponseSchema>;

export const NotificationRecordSchema = z.object({
  id: z.string(),
  recipient_profile_id: z.string(),
  kind: z.string(),
  title: z.string(),
  body: z.string(),
  link_route: z.string().nullable().optional(),
  is_read: z.boolean(),
  read_at: z.string().nullable().optional(),
  created_at: z.string(),
});
export type NotificationRecord = z.infer<typeof NotificationRecordSchema>;

export const NotificationsListResponseSchema = z.object({
  success: z.boolean(),
  notifications: z.array(NotificationRecordSchema),
  unreadCount: z.number(),
});
export type NotificationsListResponse = z.infer<typeof NotificationsListResponseSchema>;
