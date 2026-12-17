/**
 * Slack Alert Processor
 * Routes real-time notifications to team Slack webhooks when CI jobs fail
 * with high flakiness scores.
 */
import { WorkflowJobEventData } from '../../queue/types.js';
import { DatabaseExecutor } from '../../db/client.js';
import { ErrorCategory } from '../../db/types.js';
import { OrganizationRepository } from '../../db/repositories/organization.repository.js';
import { RepositoryRepository } from '../../db/repositories/repository.repository.js';
import { FailureSignatureRepository } from '../../db/repositories/failure-signature.repository.js';
import { WorkflowFailureRepository } from '../../db/repositories/workflow-failure.repository.js';
import { assertSafeOutboundUrl } from '../../lib/security/ssrf-guard.js';

/** Minimal structural job shape (queue-library agnostic). */
interface Job<T> {
  id?: string;
  data: T;
}

export interface SlackAlertProcessorDependencies {
  executor?: DatabaseExecutor;
  orgRepo?: OrganizationRepository;
  repoRepo?: RepositoryRepository;
  failureSigRepo?: FailureSignatureRepository;
  workflowFailureRepo?: WorkflowFailureRepository;
  fetcher?: typeof fetch;
}

export interface SlackAlertOutcome {
  status: 'sent' | 'not_applicable' | 'failed';
  warning?: string;
}

/**
 * Error signature type for failure pattern tracking.
 */
export interface ErrorSignature {
  signatureHash: string;
  normalizedTemplate: string;
  testIdentifier: string | null;
  errorCategory: string;
  embedding: number[] | null;
  rootCauseClues?: string;
  suggestedNextCheck?: string;
}

/**
 * Threshold for considering a test "highly flaky" and triggering Slack alerts.
 * Tests with a flakiness score above this threshold will trigger notifications.
 * Tunable via SLACK_ALERT_THRESHOLD because the heuristic ceiling is well
 * below the historical default of 80 for single-occurrence failures.
 */
export const HIGH_FLAKINESS_THRESHOLD = Number(process.env.SLACK_ALERT_THRESHOLD || 80);

async function sendWebhookAlerts(
  flakinessScore: number,
  testIdentifier: string,
  repoFullName: string,
  runUrl: string,
  signatureHash: string,
  organization: any,
  fetcher?: typeof fetch
): Promise<'sent' | 'not_configured' | 'simulation'> {
  const slackWebhookUrl = organization.slack_webhook_url;
  const discordWebhookUrl = organization.discord_webhook_url;

  if (!slackWebhookUrl && !discordWebhookUrl) {
    console.log(`[Slack Alert] No Slack webhook configured for organization ${organization.github_account_login}`);
    return 'not_configured';
  }

  const severity = flakinessScore >= 90 ? 'critical' : 'warning';
  const activeFetcher = fetcher ?? (process.env.NODE_ENV !== 'test' ? globalThis.fetch : undefined);

  let didSend = false;
  if (slackWebhookUrl) {
    const validatedUrl = await assertSafeOutboundUrl(slackWebhookUrl, {
      allowedHosts: ['hooks.slack.com'],
      skipDnsLookup: process.env.NODE_ENV === 'test',
    });

    const message = {
      text: `*Hopper CI Alert: High Flakiness Detected*`,
      attachments: [
        {
          color: severity === 'critical' ? 'danger' : 'warning',
          title: `Flaky Test: ${testIdentifier}`,
          title_link: runUrl,
          fields: [
            {
              title: 'Flakiness Score',
              value: `${flakinessScore}%`,
              short: true,
            },
            {
              title: 'Repository',
              value: repoFullName,
              short: true,
            },
            {
              title: 'Signature',
              value: signatureHash.substring(0, 8) + '...',
              short: true,
            },
            {
              title: 'Occurrences (30d)',
              value: 'See dashboard for details',
              short: true,
            },
          ],
          footer: 'Hopper CI Failure Diagnosis',
          ts: Math.floor(Date.now() / 1000),
        },
      ],
    };

    if (activeFetcher) {
      const response = await activeFetcher(validatedUrl.toString(), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(message),
        signal: AbortSignal.timeout(5_000),
        redirect: 'error',
      });
      if (!response.ok) {
        throw new Error(`Slack webhook delivery failed with status ${response.status}`);
      }
      didSend = true;
      console.log(`[Slack Alert] Dispatched to webhook ${validatedUrl.origin}/[REDACTED]`);
    } else {
      console.log(`[Slack Alert] Would send to webhook ${validatedUrl.origin}/[REDACTED]`);
      console.log(`[Slack Alert] Message: ${JSON.stringify(message)}`);
    }
  }

  if (discordWebhookUrl) {
    const validatedDiscordUrl = await assertSafeOutboundUrl(discordWebhookUrl, {
      allowedHosts: ['discord.com', 'discordapp.com'],
      skipDnsLookup: process.env.NODE_ENV === 'test',
    });

    const discordPayload = {
      content: `**Hopper CI Alert: High Flakiness Detected**`,
      embeds: [
        {
          title: `Flaky Test: ${testIdentifier}`,
          url: runUrl,
          color: severity === 'critical' ? 0xef4444 : 0xf59e0b,
          fields: [
            { name: 'Flakiness Score', value: `${flakinessScore}%`, inline: true },
            { name: 'Repository', value: repoFullName, inline: true },
            { name: 'Signature', value: `${signatureHash.substring(0, 8)}...`, inline: true },
          ],
          footer: { text: 'Hopper CI Failure Diagnosis' },
          timestamp: new Date().toISOString(),
        },
      ],
    };

    if (activeFetcher) {
      const response = await activeFetcher(validatedDiscordUrl.toString(), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(discordPayload),
        signal: AbortSignal.timeout(5_000),
        redirect: 'error',
      });
      if (!response.ok) {
        throw new Error(`Discord webhook delivery failed with status ${response.status}`);
      }
      didSend = true;
      console.log(`[Discord Alert] Dispatched to webhook ${validatedDiscordUrl.origin}/[REDACTED]`);
    }
  }
  return didSend ? 'sent' : 'simulation';
}

export async function processSlackAlert(
  jobData: WorkflowJobEventData,
  deps: SlackAlertProcessorDependencies = {}
): Promise<SlackAlertOutcome> {
  const orgRepo: OrganizationRepository = deps.orgRepo || new OrganizationRepository();
  const failureSigRepo: FailureSignatureRepository = deps.failureSigRepo || new FailureSignatureRepository();
  const workflowFailureRepo: WorkflowFailureRepository = deps.workflowFailureRepo || new WorkflowFailureRepository();

  if (jobData.conclusion !== 'failure') {
    return { status: 'not_applicable' };
  }

  try {
    const org = await orgRepo.upsert({
      githubInstallationId: jobData.installationId,
      githubAccountLogin: jobData.orgLogin,
      githubAccountType: jobData.accountType,
    });

    const repoRepo = deps.repoRepo || new RepositoryRepository(deps.executor || undefined);
    const repo = await repoRepo.upsert({
      orgId: org.id,
      githubRepoId: jobData.githubRepoId,
      fullName: jobData.repoFullName,
      defaultBranch: jobData.branch,
    });

    const { sliceFailedStepLog } = await import('../../lib/parser/log-slicer.js');
    const { computeFailureSignature } = await import('../../lib/parser/fingerprinter.js');
    const { calculateFlakinessScore } = await import('../../lib/moat/flakiness-engine.js');

    let sanitizedLog = jobData.rawLog;
    if (sanitizedLog) {
      const sliced = sliceFailedStepLog(sanitizedLog);
      const signature: any = computeFailureSignature(
        jobData.jobName,
        jobData.stepName,
        sliced.detectedTestIdentifier,
        sliced.cleanedSnippet
      );

      const flakinessScore = calculateFlakinessScore({
        sameShaRetryPasses: 0,
        uniquePrsAffected: 1,
        totalOccurrences: 1,
        mainBranchOccurrences: 0,
        cleanedSnippet: sliced.cleanedSnippet,
      });

      const existingSignature = await failureSigRepo.findByHash(repo.id, signature.signatureHash);

      if (existingSignature) {
        await failureSigRepo.updateFlakinessAndCache({
          signatureId: existingSignature.id,
          flakinessScore,
          cachedRootCause: existingSignature.cached_root_cause,
          cachedNextCheck: existingSignature.cached_next_check,
        });

        if (flakinessScore >= getHighFlakinessThreshold()) {
          await workflowFailureRepo.findFailuresBySignatureId(
            existingSignature.id,
            1
          );

          const delivery = await sendWebhookAlerts(
            flakinessScore,
            existingSignature.test_identifier || existingSignature.normalized_template,
            repo.full_name,
            jobData.runUrl || `https://github.com/${repo.full_name}/actions/runs/${jobData.githubRunId}`,
            existingSignature.signature_hash,
            org,
            deps.fetcher
          );
          return { status: delivery === 'sent' ? 'sent' : 'not_applicable' };
        }
      } else {
        // ts-ignore: type compatibility issue with UpsertFailureSignatureInput
        await failureSigRepo.upsert({
          repoId: repo.id,
          signatureHash: signature.signatureHash,
          normalizedTemplate: signature.normalizedTemplate,
          testIdentifier: signature.testIdentifier,
          errorCategory: signature.errorCategory as ErrorCategory | string,
          embedding: signature.embedding,
          flakinessScore,
          cachedRootCause: signature.rootCauseClues,
          cachedNextCheck: signature.suggestedNextCheck,
          totalOccurrences: 1,
        } as any);

        if (flakinessScore >= getHighFlakinessThreshold()) {
          const delivery = await sendWebhookAlerts(
            flakinessScore,
            signature.testIdentifier || 'unknown test',
            repo.full_name,
            jobData.runUrl || `https://github.com/${repo.full_name}/actions/runs/${jobData.githubRunId}`,
            signature.signatureHash,
            org,
            deps.fetcher
          );
          return { status: delivery === 'sent' ? 'sent' : 'not_applicable' };
        }
      }
    }
    return { status: 'not_applicable' };
  } catch {
    console.warn(`[Slack Alert Processor] Alert delivery failed for run ${jobData.githubRunId}`);
    return {
      status: 'failed',
      warning: 'Slack or Discord alert delivery failed; the CI diagnosis remains saved.',
    };
  }
}

export async function handleSlackAlertJob(job: Job<WorkflowJobEventData>): Promise<void> {
  await processSlackAlert(job.data);
}

export function getHighFlakinessThreshold(): number {
  const raw = process.env.SLACK_ALERT_THRESHOLD;
  if (raw === undefined || raw === '') return 80;
  const parsed = Number(raw);
  return Number.isFinite(parsed) ? parsed : 80;
}
