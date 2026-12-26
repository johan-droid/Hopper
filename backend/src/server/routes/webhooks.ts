/**
 * Webhooks Router (GitHub ingress).
 *
 * Security model:
 *   - GitHub: HMAC-SHA256 over the raw body, then replay deduplication.
 *   - The route does not accept a user JWT.
 *
 * Delivery model (GitHub):
 *   1. Validate signature, then claim the delivery through the state machine
 *      (`hopper_webhook_deliveries`): received -> processing with a lease.
 *      Completed or dead-lettered deliveries reject replays; an in-flight
 *      duplicate is acknowledged without doing the work twice.
 *   2. Process installation and repository lifecycle events.
 *   3. Validate complete identity chain without fabricated identifiers in production.
 *   4. Durably enqueue the job in PostgreSQL (idempotent on job + attempt).
 *   5. On success mark the delivery `completed`; on transient failure (rate
 *      limit, enqueue failure, handler error) release the lease as
 *      `retryable_failed` so GitHub's retry with the same delivery id is
 *      processed instead of being swallowed as a duplicate.
 */

import { Router, Request, Response } from 'express';
import { verifyGitHubWebhookSignature } from '../../lib/github/app-auth.js';
import {
  checkTenantRateLimit,
  beginWebhookDelivery,
  completeWebhookDelivery,
  failWebhookDelivery,
} from '../../queue/coordination.js';
import { enqueueWorkflowJob } from '../../queue/ci-queue.js';
import { scheduleImmediateDrain } from '../../queue/consumer.js';
import { WorkflowJobEventData } from '../../queue/types.js';
import { processWorkflowJob } from '../../workers/processors/workflow-job.processor.js';
import { GitHubSyncService } from '../../lib/github/sync-service.js';
import { OrganizationRepository } from '../../db/repositories/organization.repository.js';
import { RepositoryRepository } from '../../db/repositories/repository.repository.js';
import { scrubSecrets } from '../../lib/parser/secret-scrubber.js';

export interface WebhookRouterDependencies {
  syncService?: GitHubSyncService;
  orgRepo?: OrganizationRepository;
  repoRepo?: RepositoryRepository;
}

const positiveInt = (value: unknown): number | undefined =>
  typeof value === 'number' && Number.isInteger(value) && value > 0 ? value : undefined;

const nonEmptyTrimmed = (value: unknown): string | undefined =>
  typeof value === 'string' && value.trim() ? value.trim() : undefined;

async function handleInstallationLifecycleEvent(params: {
  eventName: 'installation' | 'installation_repositories';
  payload: any;
  ip?: string;
  syncService: GitHubSyncService;
  completeDelivery: () => Promise<void>;
  failDelivery: (reason: string, consumeAttempt?: boolean) => Promise<void>;
  res: Response;
}): Promise<Response> {
  const { eventName, payload, ip, syncService, completeDelivery, failDelivery, res } = params;
  const action = payload.action;
  try {
    if (eventName === 'installation') {
      const handlers: Record<string, ((p: any, ip?: string) => Promise<unknown>) | undefined> = {
        created: (p, clientIp) => syncService.handleInstallationCreated(p, clientIp),
        deleted: (p, clientIp) => syncService.handleInstallationDeleted(p, clientIp),
        suspend: (p, clientIp) => syncService.handleInstallationSuspended(p, clientIp),
        unsuspend: (p, clientIp) => syncService.handleInstallationUnsuspended(p, clientIp),
      };
      const handler = handlers[action];
      if (!handler) {
        await completeDelivery();
        return res.status(200).json({ status: 'ignored', reason: `Unhandled installation action: ${action}` });
      }
      await handler(payload, ip);
      await completeDelivery();
      return res.status(200).json({ status: 'processed', event: 'installation', action });
    }

    const repoHandlers: Record<string, ((p: any, ip?: string) => Promise<unknown>) | undefined> = {
      added: (p, clientIp) => syncService.handleRepositoriesAdded(p, clientIp),
      removed: (p, clientIp) => syncService.handleRepositoriesRemoved(p, clientIp),
    };
    const handler = repoHandlers[action];
    if (!handler) {
      await completeDelivery();
      return res.status(200).json({ status: 'ignored', reason: `Unhandled installation_repositories action: ${action}` });
    }
    await handler(payload, ip);
    await completeDelivery();
    return res.status(200).json({ status: 'processed', event: 'installation_repositories', action });
  } catch (err: any) {
    const safeErr = scrubSecrets(String(err?.message || 'unknown')).slice(0, 200);
    console.error(`[GitHub] Error processing ${eventName}.${action}: ${safeErr}`);
    await failDelivery(safeErr);
    return res.status(500).json({
      error:
        eventName === 'installation'
          ? 'Failed to process installation lifecycle event'
          : 'Failed to process installation_repositories event',
    });
  }
}

export function createWebhooksRouter(deps: WebhookRouterDependencies = {}): Router {
  const router = Router();
  const syncService = deps.syncService || new GitHubSyncService();
  const orgRepo = deps.orgRepo || new OrganizationRepository();
  const repoRepo = deps.repoRepo || new RepositoryRepository();

  // ---------------------------------------------------------------------------
  // 1. GitHub Webhook Ingress
  // ---------------------------------------------------------------------------
  router.post('/github', async (req: Request, res: Response) => {
    const signature = req.headers['x-hub-signature-256'] as string | undefined;
    const eventName = req.headers['x-github-event'] as string | undefined;
    const webhookSecret = process.env.GITHUB_APP_WEBHOOK_SECRET;

    if (!webhookSecret) {
      console.error('[GitHub] Webhook rejected: GITHUB_APP_WEBHOOK_SECRET is not configured');
      return res.status(503).json({ error: 'GitHub webhook is not configured' });
    }

    const rawBody = (req as any).rawBody;
    if (!Buffer.isBuffer(rawBody)) {
      return res
        .status(400)
        .json({ error: 'Raw request body is required for signature verification' });
    }

    if (!verifyGitHubWebhookSignature(rawBody, signature, webhookSecret)) {
      return res.status(401).json({ error: 'Invalid HMAC-SHA256 signature' });
    }

    const payload = req.body;
    if (!payload || typeof payload !== 'object' || Array.isArray(payload)) {
      return res.status(400).json({ error: 'Webhook payload must be a JSON object' });
    }
    if (!eventName) {
      return res.status(400).json({ error: 'X-GitHub-Event header is required' });
    }
    // Delivery state machine: claim with a processing lease before any work,
    // including ignored events, so replays of the same delivery are deduped.
    const deliveryId = req.headers['x-github-delivery'] as string | undefined;
    if (!deliveryId || deliveryId.length > 255 || deliveryId.trim() !== deliveryId) {
      return res.status(400).json({ error: 'A valid X-GitHub-Delivery header is required' });
    }
    let leaseToken: string | null = null;

    try {
      const claim = await beginWebhookDelivery(deliveryId, { source: 'github' });
      if (!claim.accepted) {
        if (claim.reason === 'in_flight') {
          return res.status(202).json({
            status: 'duplicate_in_progress',
            state: claim.state,
          });
        }
        return res.status(200).json({
          status: 'duplicate_ignored',
          state: claim.state,
        });
      }
      leaseToken = claim.leaseToken;
    } catch (err: any) {
      // Fail closed: without a dedup guarantee we ask GitHub to retry.
      console.error(`[GitHub] Delivery dedup unavailable: ${err.message}`);
      return res.status(503).json({
        error: 'Delivery deduplication unavailable',
        retryable: true,
      });
    }

    const completeDelivery = async () => {
      if (!leaseToken) return;
      try {
        const completed = await completeWebhookDelivery(deliveryId, leaseToken);
        if (!completed) {
          console.warn(`[GitHub] Delivery ${deliveryId} lease lost before completion`);
        }
      } catch (err: any) {
        console.error(`[GitHub] Failed to mark delivery ${deliveryId} completed: ${err.message}`);
      }
    };

    const failDelivery = async (reason: string, consumeAttempt = true) => {
      if (!leaseToken) return;
      try {
        await failWebhookDelivery(deliveryId, leaseToken, reason, { consumeAttempt });
      } catch (err: any) {
        console.error(`[GitHub] Failed to release delivery ${deliveryId}: ${err.message}`);
      }
    };

    const supportedEvents = new Set(['installation', 'installation_repositories', 'workflow_job', 'workflow_run']);
    if (!supportedEvents.has(eventName)) {
      await completeDelivery();
      return res.status(200).json({ status: 'ignored', reason: 'Unsupported GitHub event' });
    }
    const validActions: Record<string, string[]> = {
      installation: ['created', 'deleted', 'suspend', 'unsuspend'],
      installation_repositories: ['added', 'removed'],
      workflow_job: ['completed'],
      workflow_run: ['completed'],
    };
    if (typeof payload.action !== 'string' || !validActions[eventName].includes(payload.action)) {
      await completeDelivery();
      return res.status(200).json({ status: 'ignored', reason: 'Unsupported GitHub event action' });
    }

    // A. Lifecycle Webhook Events: Installation & Repositories
    if (eventName === 'installation' || eventName === 'installation_repositories') {
      return handleInstallationLifecycleEvent({
        eventName,
        payload,
        ip: req.ip,
        syncService,
        completeDelivery,
        failDelivery,
        res,
      });
    }

    // B. CI Workflow Execution Events (workflow_job, workflow_run)
    const isJobCompleted = eventName === 'workflow_job' && payload?.action === 'completed';
    const isRunCompleted = eventName === 'workflow_run' && payload?.action === 'completed';

    if (!isJobCompleted && !isRunCompleted) {
      await completeDelivery();
      return res.status(200).json({
        status: 'ignored',
        reason: 'Not a completed CI workflow_job or workflow_run event',
      });
    }

    const conclusion = (payload.workflow_job?.conclusion || payload.workflow_run?.conclusion) as 'failure' | 'success';
    if (conclusion !== 'failure' && conclusion !== 'success') {
      await completeDelivery();
      return res.status(200).json({ status: 'ignored', reason: `Ignored conclusion: ${conclusion}` });
    }

    const isProduction = process.env.NODE_ENV === 'production' || req.headers['x-strict-identity'] === 'true';
    const installationId = positiveInt(payload.installation?.id);
    const orgLogin =
      nonEmptyTrimmed(payload.organization?.login || payload.repository?.owner?.login) ||
      (isProduction ? '' : 'default-org');
    const repoFullName = nonEmptyTrimmed(payload.repository?.full_name);
    const githubRepoId = positiveInt(payload.repository?.id);
    const commitSha = nonEmptyTrimmed(payload.workflow_job?.head_sha) || nonEmptyTrimmed(payload.workflow_run?.head_sha);
    const githubRunId = positiveInt(payload.workflow_run?.id || payload.workflow_job?.run_id);
    const githubJobId = positiveInt(payload.workflow_job?.id || payload.workflow_run?.id);

    if (
      isProduction &&
      (!installationId || !orgLogin || !repoFullName || !githubRepoId || !githubRunId || !githubJobId || !commitSha)
    ) {
      await completeDelivery();
      return res.status(422).json({
        error: 'Unprocessable Entity',
        message: 'Missing required GitHub identity fields (installation.id, organization.login, repository.id, repository.full_name, workflow_run.id, workflow_job.id, commit_sha)',
      });
    }

    // Verify active tenant installation & repository link before rate-limiting/enqueueing
    let cachedOrg: Awaited<ReturnType<typeof orgRepo.findByGithubInstallationId>> | undefined;
    if (isProduction && installationId && githubRepoId && repoFullName) {
      try {
        const installedOrg = await orgRepo.findByGithubInstallationId(installationId);
        cachedOrg = installedOrg;
        if (!installedOrg || installedOrg.installation_status !== 'active') {
          await completeDelivery();
          return res.status(200).json({ status: 'ignored', reason: 'Unknown or inactive GitHub installation' });
        }
        const linkedRepo = await repoRepo.findByGithubRepoId(githubRepoId);
        if (
          !linkedRepo ||
          linkedRepo.org_id !== installedOrg.id ||
          linkedRepo.full_name.toLowerCase() !== String(repoFullName).toLowerCase() ||
          !linkedRepo.is_active
        ) {
          await completeDelivery();
          return res.status(200).json({ status: 'ignored', reason: 'Unknown or inactive repository installation' });
        }
      } catch (err: any) {
        await failDelivery(scrubSecrets(String(err?.message || 'unknown')).slice(0, 200));
        return res.status(503).json({ error: 'GitHub installation lookup unavailable', retryable: true });
      }
    }

    if (installationId && cachedOrg === undefined) {
      try {
        const org = await orgRepo.findByGithubInstallationId(installationId);
        if (org && org.installation_status === 'suspended') {
          await completeDelivery();
          return res.status(200).json({ status: 'ignored', reason: 'Organization installation is suspended' });
        }
        if (org && org.installation_status === 'deleted') {
          await completeDelivery();
          return res.status(200).json({
            status: 'ignored',
            reason: 'Organization installation has been uninstalled/deleted',
          });
        }
      } catch (err: any) {
        await failDelivery(scrubSecrets(String(err?.message || 'unknown')).slice(0, 200));
        return res.status(503).json({ error: 'GitHub installation status lookup unavailable', retryable: true });
      }
    }

    let rateCheck: { allowed: boolean; remaining: number };
    try {
      rateCheck = await checkTenantRateLimit(orgLogin, 120, 60);
    } catch {
      await failDelivery('rate_limit_unavailable', false);
      return res.status(503).json({ error: 'Webhook rate protection unavailable', retryable: true });
    }
    if (!rateCheck.allowed) {
      await failDelivery('rate_limited', false);
      return res.status(429).json({
        error: 'Too Many Requests',
        message: 'Tenant webhook rate limit exceeded (120 req/min). Please try again shortly.',
      });
    }

    const eventData: WorkflowJobEventData = {
      installationId: installationId || (isProduction ? 0 : 1010101),
      orgLogin,
      accountType: payload.organization ? 'Organization' : 'User',
      repoFullName: repoFullName || `${orgLogin}/repo`,
      githubRepoId: githubRepoId || (isProduction ? 0 : 1000),
      workflowName: payload.workflow_run?.name || payload.workflow_job?.workflow_name || 'CI',
      jobName: payload.workflow_job?.name || payload.workflow_run?.name || 'test / build',
      stepName:
        payload.workflow_job?.steps?.find((s: any) => s.conclusion === 'failure')?.name ||
        'Execute Test Suite',
      githubRunId: githubRunId || (isProduction ? 0 : 12345),
      githubJobId: githubJobId || (isProduction ? 0 : 67890),
      githubRunAttempt: payload.workflow_run?.run_attempt || payload.workflow_job?.run_attempt || 1,
      commitSha: commitSha || (isProduction ? '' : '0000000000000000000000000000000000000000'),
      branch: payload.workflow_run?.head_branch || payload.workflow_job?.head_branch || 'main',
      prNumber: payload.workflow_run?.pull_requests?.[0]?.number || null,
      actorLogin: payload.sender?.login || null,
      conclusion,
      rawLog: payload.mock_log,
      modifiedFiles: payload.modified_files || [],
      runUrl: payload.workflow_run?.html_url || payload.workflow_job?.html_url,
      sourceEvent: eventName as 'workflow_job' | 'workflow_run',
      observedAt:
        payload.workflow_job?.completed_at ||
        payload.workflow_run?.updated_at ||
        payload.workflow_run?.completed_at ||
        new Date().toISOString(),
    };

    // Explicit synchronous mode is a local debugging affordance only.
    if (req.query.sync === 'true' && process.env.NODE_ENV !== 'production') {
      try {
        const syncResult = await processWorkflowJob(eventData);
        await completeDelivery();
        return res.status(200).json(syncResult);
      } catch (err: any) {
        const safeErr = scrubSecrets(String(err?.message || 'unknown')).slice(0, 200);
        console.error(`[GitHub] Synchronous processing failed: ${safeErr}`);
        await failDelivery(safeErr);
        return res.status(500).json({
          error: 'Synchronous processing failed',
          retryable: true,
        });
      }
    }

    // 2. Durable enqueue. A throw here means the event is not safely persisted.
    let enqueued;
    try {
      enqueued = await enqueueWorkflowJob(eventData);
    } catch (err: any) {
      const safeErr = scrubSecrets(String(err?.message || 'unknown')).slice(0, 200);
      console.error(`[GitHub] Durable enqueue failed: ${safeErr}`);
      await failDelivery(safeErr);
      return res.status(503).json({
        error: 'Event could not be durably queued',
        retryable: true,
      });
    }

    await completeDelivery();
    scheduleImmediateDrain('github-webhook');

    return res.status(202).json({
      status: enqueued.duplicate ? 'already_queued' : 'queued',
      jobId: enqueued.jobId,
      githubJobId: eventData.githubJobId,
      conclusion: eventData.conclusion,
      delivery: 'postgres-outbox',
      receivedAt: new Date().toISOString(),
    });
  });

  return router;
}
