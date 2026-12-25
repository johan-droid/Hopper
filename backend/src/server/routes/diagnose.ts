/**
 * Diagnostic Router (Ad-hoc CLI, manual developer failure triage, and diagnosis history).
 */

import { Router, Request, Response, NextFunction } from 'express';
import { normalizeFailureLog } from '../../lib/parser/ci-log-pipeline.js';
import { calculateFlakinessScore } from '../../lib/moat/flakiness-engine.js';
import { synthesizeDiagnosis } from '../../lib/ai/diagnose.js';
import { DiagnosticReportRepository } from '../../db/repositories/diagnostic-report.repository.js';
import { WorkspaceRepository } from '../../db/repositories/workspace.repository.js';
import { UserProfileRepository } from '../../db/repositories/user-profile.repository.js';
import { OrganizationRepository } from '../../db/repositories/organization.repository.js';
import { requireAuth } from '../middleware/auth.js';
import { ApiError } from '../middleware/error-handler.js';
import { buildPaginationMeta, parsePaginationQuery } from '../middleware/pagination.js';
import { UUID_REGEX } from '../middleware/tenant-access.js';
import { scrubSecrets } from '../../lib/parser/secret-scrubber.js';
import { checkTenantRateLimit } from '../../queue/coordination.js';
import { ensureActiveWorkspace } from '../../lib/workspaces/active-workspace.js';
import { recordTelemetryEvent } from '../../lib/telemetry/event-recorder.js';

export function createDiagnoseRouter(
  diagnosticReportRepo: DiagnosticReportRepository = new DiagnosticReportRepository(),
  workspaceRepo: WorkspaceRepository = new WorkspaceRepository(),
  userProfileRepo: UserProfileRepository = new UserProfileRepository(),
  organizationRepo: OrganizationRepository = new OrganizationRepository()
): Router {
  const router = Router();
  const auth = requireAuth(userProfileRepo);

  // Live diagnosis history for the active workspace
  router.get('/history', auth, async (req: Request, res: Response, next: NextFunction) => {
    try {
      const workspaceId =
        typeof req.query.workspaceId === 'string' ? req.query.workspaceId.trim() : undefined;
      if (!workspaceId) {
        return res.json({ success: true, count: 0, diagnoses: [] });
      }
      if (!UUID_REGEX.test(workspaceId)) {
        throw ApiError.badRequest('Invalid workspaceId UUID');
      }

      const ws = await workspaceRepo.findById(workspaceId);
      if (!ws) {
        throw ApiError.notFound(`Workspace with ID ${workspaceId} not found`);
      }

      if (!ws.is_public) {
        const role = req.userProfileId ? await workspaceRepo.getUserRoleInWorkspace(workspaceId, req.userProfileId) : null;
        if (!role && ws.owner_id !== req.userProfileId) {
          throw ApiError.forbidden('You do not have access to this private workspace');
        }
      }

      const pagination = parsePaginationQuery(req.query as Record<string, unknown>, 50, 200);
      const [rawDiagnoses, total] = await Promise.all([
        diagnosticReportRepo.listRecentForWorkspace(workspaceId, pagination.limit, pagination.offset),
        pagination.requested ? diagnosticReportRepo.countForWorkspace(workspaceId) : Promise.resolve(0),
      ]);

      return res.json({
        success: true,
        count: rawDiagnoses.length,
        diagnoses: rawDiagnoses.map((d) => ({
          id: d.id,
          failureId: d.failure_id,
          repoFullName: d.repo_full_name,
          workflowName: d.workflow_name,
          jobName: d.job_name,
          failedStepName: d.failed_step_name,
          commitSha: d.commit_sha,
          branch: d.branch,
          prNumber: d.pr_number,
          signatureHash: d.signature_hash,
          errorCategory: d.error_category || 'test_assertion',
          flakinessScore: d.flakiness_score ? Number(d.flakiness_score) : 0,
          rootCauseClues: d.root_cause_clues ? scrubSecrets(d.root_cause_clues) : d.root_cause_clues,
          likelyFlakyTest: d.likely_flaky_test,
          suggestedNextCheck: d.suggested_next_check ? scrubSecrets(d.suggested_next_check) : d.suggested_next_check,
          localReproCommand: d.local_repro_command ? scrubSecrets(d.local_repro_command) : d.local_repro_command,
          llmModelUsed: d.llm_model_used,
          promptTokens: d.prompt_tokens,
          completionTokens: d.completion_tokens,
          createdAt: d.created_at,
        })),
        ...(pagination.requested ? { pagination: buildPaginationMeta(pagination, total) } : {}),
      });
    } catch (err) {
      next(err);
    }
  });

  // Ad-hoc diagnosis for the CLI and manual triage. Authenticated: the
  // endpoint spends AI budget, so anonymous internet traffic must not reach it.
  // Rate limited per user through the shared coordination store.
  router.post('/adhoc', auth, async (req: Request, res: Response, next: NextFunction) => {
    try {
      const { allowed, remaining } = await checkTenantRateLimit(
        `adhoc:${req.userProfileId}`,
        15,
        60
      );
      if (!allowed) {
        res.setHeader('Retry-After', '60');
        throw new ApiError(
          429,
          'RATE_LIMITED',
          `Rate limit exceeded: maximum 15 ad-hoc diagnostic requests per minute (${remaining} remaining).`
        );
      }

      const body = req.body && typeof req.body === 'object' && !Array.isArray(req.body) ? req.body : {};
      const { rawLog, jobName = 'build', stepName = 'test', modifiedFiles = [] } = body;

      if (!rawLog || typeof rawLog !== 'string') {
        throw ApiError.badRequest('rawLog string is required');
      }

      // Bound log size to prevent denial of service (max 500 KB)
      if (rawLog.length > 500_000) {
        throw new ApiError(413, 'PAYLOAD_TOO_LARGE', 'rawLog exceeds the 500KB limit');
      }

      const cleanJob = typeof jobName === 'string' ? jobName.slice(0, 100) : 'build';
      const cleanStep = typeof stepName === 'string' ? stepName.slice(0, 100) : 'test';
      const cleanFiles = Array.isArray(modifiedFiles)
        ? modifiedFiles.filter((f): f is string => typeof f === 'string').slice(0, 50)
        : [];

      const { sliced, fingerprint: signature } = normalizeFailureLog(rawLog, cleanJob, cleanStep);
      const flakinessScore = calculateFlakinessScore({
        sameShaRetryPasses: 0,
        uniquePrsAffected: 1,
        totalOccurrences: 1,
        mainBranchOccurrences: 0,
        cleanedSnippet: sliced.cleanedSnippet,
      });

      // Resolve the caller's active tenant so AI budget reservations are scoped
      // to the organization, not the shared global ledger.
      let telemetryWorkspaceId: string | null = null;
      let organizationId: string | undefined;
      if (req.userProfileId) {
        try {
          const profile = await userProfileRepo.findById(req.userProfileId);
          if (profile) {
            telemetryWorkspaceId = (
              await ensureActiveWorkspace(workspaceRepo, userProfileRepo, profile)
            ).currentWorkspace.id;
            const orgs = await organizationRepo.findByWorkspaceId(telemetryWorkspaceId);
            organizationId = orgs[0]?.id;
          }
        } catch {
          // Tenant lookup is best-effort; rate limiting still bounds this request.
        }
      }

      const startedAt = Date.now();
      const diagnosis = await synthesizeDiagnosis({
        organizationId,
        workflowName: 'Adhoc Diagnostic',
        jobName: cleanJob,
        stepName: cleanStep,
        exitCode: sliced.detectedExitCode,
        commitSha: '0000000000000000000000000000000000000000',
        modifiedFiles: cleanFiles,
        historicalStats: {
          totalOccurrences: 1,
          uniquePrsAffected: 1,
          sameShaRetryPasses: 0,
          computedFlakinessScore: flakinessScore,
        },
        slicedLogSnippet: sliced.cleanedSnippet,
      });

      await recordTelemetryEvent({
        workspaceId: telemetryWorkspaceId,
        eventName: 'diagnosis.adhoc_executed',
        category: 'ai',
        status: diagnosis.telemetry?.isFallback ? 'fallback' : 'ok',
        durationMs: Date.now() - startedAt,
        requestId: req.headers['x-request-id'] as string | undefined,
        attributes: {
          framework: sliced.detectedFramework,
          provider: diagnosis.telemetry?.provider || 'unknown',
          isFallback: Boolean(diagnosis.telemetry?.isFallback),
        },
      });

      const isFallback =
        diagnosis.telemetry?.isFallback === true ||
        diagnosis.telemetry?.provider === 'deterministic';
      const requestId =
        (res.getHeader('x-request-id') as string | undefined) ??
        (req.headers['x-request-id'] as string | undefined) ??
        null;
      return res.json({
        requestId,
        source: isFallback ? 'fallback' : 'ai',
        rootCause: diagnosis.root_cause_clues,
        confidence: diagnosis.confidence,
        evidence: diagnosis.relevant_log_lines,
        suggestedFix: diagnosis.suggested_next_check,
        signatureHash: signature.signatureHash,
        detectedFramework: sliced.detectedFramework,
        detectedExitCode: sliced.detectedExitCode,
        flakinessScore,
        provider: diagnosis.telemetry?.provider,
        isFallback,
        fallbackReason: diagnosis.telemetry?.fallbackReason,
        diagnosis: {
          ...diagnosis,
          root_cause_clues: diagnosis.root_cause_clues,
          likely_flaky_test: {
            ...diagnosis.likely_flaky_test,
            is_flaky: diagnosis.likely_flaky_test.is_likely_flaky,
            confidence: flakinessScore,
            test_name: diagnosis.likely_flaky_test.test_name || stepName,
          },
          relevant_log_lines: diagnosis.relevant_log_lines,
          recommended_next_checks: [
            diagnosis.suggested_next_check,
            diagnosis.local_repro_command ? `Local repro: ${diagnosis.local_repro_command}` : 'Inspect failure patterns across recent runs.',
          ].filter(Boolean),
        },
      });
    } catch (err) {
      next(err);
    }
  });

  return router;
}

