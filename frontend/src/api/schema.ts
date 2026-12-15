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
  monthlyRunsLimit: z.number(),
  runsUsedThisPeriod: z.number(),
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
  rawLog: z.string().trim().min(1, 'Paste a CI log to diagnose').max(300_000, 'Logs are capped at 300 KB'),
  jobName: z.string().trim().min(1).max(200).default('build'),
  stepName: z.string().trim().min(1).max(200).default('test'),
  modifiedFiles: z.array(z.string()).default([]),
});
export type AdhocDiagnoseRequest = z.infer<typeof AdhocDiagnoseRequestSchema>;

export const AdhocDiagnoseResponseSchema = z.object({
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
});
export type AdhocDiagnoseResponse = z.infer<typeof AdhocDiagnoseResponseSchema>;

// ---------------------------------------------------------------------------
// 5. Billing
// ---------------------------------------------------------------------------

export const BillingCheckoutRequestSchema = z.object({
  orgId: z.string(),
  orgLogin: z.string(),
  plan: z.enum(['pro_dev', 'team']),
  successUrl: z.string().optional(),
  cancelUrl: z.string().optional(),
});
export type BillingCheckoutRequest = z.infer<typeof BillingCheckoutRequestSchema>;

export const BillingCheckoutResponseSchema = z.object({
  id: z.string().optional(),
  url: z.string().optional(),
  checkoutUrl: z.string().optional(),
  status: z.string().optional(),
  code: z.string().optional(),
  message: z.string().optional(),
  mock: z.boolean().optional(),
});
export type BillingCheckoutResponse = z.infer<typeof BillingCheckoutResponseSchema>;

// ---------------------------------------------------------------------------
// 6. Workspaces and profile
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
  monthly_run_limit: z.number(),
  runs_used_this_period: z.number(),
  billing_period_reset_at: z.string().nullable().optional(),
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
