/**
 * Operational Telemetry & Audit Log Router.
 * Serves workspace-scoped operational metrics (queue health, AI gateway telemetry,
 * circuit breaker states, and failure volume) plus RBAC-gated workspace audit logs.
 */

import { Router, Request, Response, NextFunction } from 'express';
import { getDatabaseExecutor } from '../../db/client.js';
import { WorkspaceRepository } from '../../db/repositories/workspace.repository.js';
import { UserProfileRepository } from '../../db/repositories/user-profile.repository.js';
import { requireAuth } from '../middleware/auth.js';
import { ApiError } from '../middleware/error-handler.js';
import { canAccessWorkspace, UUID_REGEX } from '../middleware/tenant-access.js';

export function createTelemetryRouter(
  workspaceRepo: WorkspaceRepository = new WorkspaceRepository(),
  userProfileRepo: UserProfileRepository = new UserProfileRepository()
): Router {
  const router = Router();
  const auth = requireAuth(userProfileRepo);

  // GET /api/telemetry/overview?workspaceId=...
  router.get('/overview', auth, async (req: Request, res: Response, next: NextFunction) => {
    try {
      const workspaceId =
        typeof req.query.workspaceId === 'string' && req.query.workspaceId.trim()
          ? req.query.workspaceId.trim()
          : (req.headers['x-workspace-id'] as string | undefined)?.trim();

      if (!workspaceId || !UUID_REGEX.test(workspaceId)) {
        throw ApiError.badRequest('Valid workspaceId is required');
      }

      const ws = await workspaceRepo.findById(workspaceId);
      if (!ws) {
        throw ApiError.notFound(`Workspace with ID ${workspaceId} not found`);
      }

      const allowed = await canAccessWorkspace(workspaceRepo, workspaceId, req.userProfileId, {
        allowPublicRead: true,
      });
      if (!allowed) {
        throw ApiError.forbidden('You do not have access to this workspace');
      }

      const db = getDatabaseExecutor();

      const [
        queueMetricsRes,
        deadLettersRes,
        aiSummaryRes,
        breakersRes,
        pipelineSummaryRes,
        recentTelemetryRes,
      ] = await Promise.all([
        db.query<{ status: string; count: string }>(
          `SELECT q.status, COUNT(*)::text AS count
           FROM hopper_job_queue q
           INNER JOIN repositories r ON LOWER(r.full_name) = LOWER(q.repo_full_name)
           LEFT JOIN organizations o ON o.id = r.org_id
           WHERE COALESCE(r.workspace_id, o.workspace_id) = $1
             AND (o.github_account_login IS NULL OR q.org_login IS NULL OR LOWER(o.github_account_login) = LOWER(q.org_login))
           GROUP BY q.status`,
          [workspaceId]
        ),
        db.query<{ count: string }>(
          `SELECT COUNT(*)::text AS count
           FROM hopper_job_dead_letters d
           INNER JOIN repositories r ON LOWER(r.full_name) = LOWER(d.repo_full_name)
           LEFT JOIN organizations o ON o.id = r.org_id
           WHERE COALESCE(r.workspace_id, o.workspace_id) = $1
             AND (o.github_account_login IS NULL OR d.org_login IS NULL OR LOWER(o.github_account_login) = LOWER(d.org_login))`,
          [workspaceId]
        ),
        db.query<{
          total_requests: string;
          success_count: string;
          failed_count: string;
          avg_latency_ms: string | null;
          prompt_tokens: string | null;
          completion_tokens: string | null;
        }>(
          `SELECT
             COUNT(*)::text AS total_requests,
             COUNT(*) FILTER (WHERE r.status = 'success')::text AS success_count,
             COUNT(*) FILTER (WHERE r.status <> 'success')::text AS failed_count,
             ROUND(AVG(r.latency_ms))::text AS avg_latency_ms,
             COALESCE(SUM(r.prompt_tokens), 0)::text AS prompt_tokens,
             COALESCE(SUM(r.completion_tokens), 0)::text AS completion_tokens
           FROM ai_gateway_requests r
           INNER JOIN organizations o ON o.id = r.organization_id
           WHERE o.workspace_id = $1
             AND r.created_at >= NOW() - INTERVAL '7 days'`,
          [workspaceId]
        ),
        db.query<{
          provider_id: string;
          state: string;
          consecutive_failures: number;
          last_success_at: string | null;
          last_failure_at: string | null;
        }>(
          `SELECT provider_id, state, consecutive_failures, last_success_at, last_failure_at
           FROM ai_circuit_breakers
           ORDER BY provider_id ASC`
        ),
        db.query<{
          repo_count: string;
          active_repo_count: string;
          failures_7d: string;
          diagnoses_7d: string;
        }>(
          `SELECT
             COUNT(DISTINCT r.id)::text AS repo_count,
             COUNT(DISTINCT r.id) FILTER (WHERE r.is_active = true)::text AS active_repo_count,
             COUNT(DISTINCT wf.id) FILTER (WHERE wf.failed_at >= NOW() - INTERVAL '7 days')::text AS failures_7d,
             COUNT(DISTINCT dr.id) FILTER (WHERE dr.created_at >= NOW() - INTERVAL '7 days')::text AS diagnoses_7d
           FROM repositories r
           LEFT JOIN organizations o ON o.id = r.org_id
           LEFT JOIN workflow_failures wf ON wf.repo_id = r.id
           LEFT JOIN diagnostic_reports dr ON dr.failure_id = wf.id
           WHERE COALESCE(r.workspace_id, o.workspace_id) = $1`,
          [workspaceId]
        ),
        db.query<{
          id: string;
          event_name: string;
          category: string;
          status: string;
          duration_ms: number | null;
          created_at: string;
        }>(
          `SELECT id, event_name, category, status, duration_ms, created_at
           FROM system_telemetry_events
           WHERE workspace_id = $1
           ORDER BY created_at DESC
           LIMIT 20`,
          [workspaceId]
        ),
      ]);

      const queueMetrics = { pending: 0, processing: 0, completed: 0, failed: 0, dead: 0 };
      for (const row of queueMetricsRes.rows) {
        if (row.status in queueMetrics) {
          queueMetrics[row.status as keyof typeof queueMetrics] = parseInt(row.count, 10);
        }
      }
      const deadLetters = parseInt(deadLettersRes.rows[0]?.count || '0', 10);
      const aiRow = aiSummaryRes.rows[0];
      const pipeRow = pipelineSummaryRes.rows[0];

      return res.json({
        success: true,
        workspaceId,
        generatedAt: new Date().toISOString(),
        queue: {
          ...queueMetrics,
          deadLetters,
        },
        aiGateway: {
          windowDays: 7,
          totalRequests: Number(aiRow?.total_requests || 0),
          successCount: Number(aiRow?.success_count || 0),
          failedCount: Number(aiRow?.failed_count || 0),
          avgLatencyMs: aiRow?.avg_latency_ms ? Number(aiRow.avg_latency_ms) : 0,
          promptTokens: Number(aiRow?.prompt_tokens || 0),
          completionTokens: Number(aiRow?.completion_tokens || 0),
          circuitBreakers: breakersRes.rows.map((cb) => ({
            providerId: cb.provider_id,
            state: cb.state,
            consecutiveFailures: Number(cb.consecutive_failures || 0),
            lastSuccessAt: cb.last_success_at,
            lastFailureAt: cb.last_failure_at,
          })),
        },
        pipeline: {
          repositories: Number(pipeRow?.repo_count || 0),
          activeRepositories: Number(pipeRow?.active_repo_count || 0),
          failures7d: Number(pipeRow?.failures_7d || 0),
          diagnoses7d: Number(pipeRow?.diagnoses_7d || 0),
        },
        recentEvents: recentTelemetryRes.rows.map((evt) => ({
          id: evt.id,
          eventName: evt.event_name,
          category: evt.category,
          status: evt.status,
          durationMs: evt.duration_ms,
          createdAt: evt.created_at,
        })),
      });
    } catch (err) {
      next(err);
    }
  });

  // GET /api/telemetry/audit-logs?workspaceId=...&limit=25&offset=0 (owner/admin only)
  router.get('/audit-logs', auth, async (req: Request, res: Response, next: NextFunction) => {
    try {
      const workspaceId =
        typeof req.query.workspaceId === 'string' && req.query.workspaceId.trim()
          ? req.query.workspaceId.trim()
          : (req.headers['x-workspace-id'] as string | undefined)?.trim();

      if (!workspaceId || !UUID_REGEX.test(workspaceId)) {
        throw ApiError.badRequest('Valid workspaceId is required');
      }

      const ws = await workspaceRepo.findById(workspaceId);
      if (!ws) {
        throw ApiError.notFound(`Workspace with ID ${workspaceId} not found`);
      }

      const isAdmin = await canAccessWorkspace(workspaceRepo, workspaceId, req.userProfileId, {
        allowedRoles: ['owner', 'admin'],
      });
      if (!isAdmin) {
        throw ApiError.forbidden('Workspace owner or admin privileges are required to view audit logs');
      }

      const rawLimit = req.query.limit === undefined ? 25 : Number(req.query.limit);
      const rawOffset = req.query.offset === undefined ? 0 : Number(req.query.offset);
      if (
        !Number.isInteger(rawLimit) || rawLimit < 1 || rawLimit > 100 ||
        !Number.isInteger(rawOffset) || rawOffset < 0
      ) {
        throw ApiError.badRequest('Invalid pagination parameters');
      }
      const limit = rawLimit;
      const offset = rawOffset;

      const db = getDatabaseExecutor();
      const [rowsRes, countRes] = await Promise.all([
        db.query<{
          id: string;
          action: string;
          resource_type: string;
          resource_id: string | null;
          metadata: Record<string, unknown>;
          request_id: string | null;
          created_at: string;
          actor_username: string | null;
        }>(
          `SELECT
             l.id,
             l.action,
             l.resource_type,
             l.resource_id,
             l.metadata,
             l.request_id,
             l.created_at,
             up.username AS actor_username
           FROM workspace_audit_logs l
           LEFT JOIN user_profiles up ON up.id = l.actor_profile_id
           WHERE l.workspace_id = $1
           ORDER BY l.created_at DESC
           LIMIT $2 OFFSET $3`,
          [workspaceId, limit, offset]
        ),
        db.query<{ total: string }>(
          'SELECT COUNT(*)::text AS total FROM workspace_audit_logs WHERE workspace_id = $1',
          [workspaceId]
        ),
      ]);

      return res.json({
        success: true,
        workspaceId,
        logs: rowsRes.rows.map((r) => ({
          id: r.id,
          action: r.action,
          resourceType: r.resource_type,
          resourceId: r.resource_id,
          metadata: r.metadata || {},
          requestId: r.request_id,
          actorUsername: r.actor_username,
          createdAt: r.created_at,
        })),
        pagination: {
          total: Number(countRes.rows[0]?.total || 0),
          limit,
          offset,
        },
      });
    } catch (err) {
      next(err);
    }
  });

  return router;
}
