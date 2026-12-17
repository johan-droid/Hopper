import { describe, it, expect, afterEach, vi } from 'vitest';
import {
  processSlackAlert,
  handleSlackAlertJob,
  getHighFlakinessThreshold,
} from '../src/workers/processors/slack-alert.processor.js';
import { WorkflowJobEventData } from '../src/queue/types.js';
import { OrganizationRepository } from '../src/db/repositories/organization.repository.js';
import { RepositoryRepository } from '../src/db/repositories/repository.repository.js';
import { FailureSignatureRepository } from '../src/db/repositories/failure-signature.repository.js';
import { WorkflowFailureRepository } from '../src/db/repositories/workflow-failure.repository.js';

/**
 * Slack alert processor: conclusion gating, signature upsert vs update,
 * error containment, and the high-flakiness alert dispatch (both the
 * existing-signature and new-signature branches). The threshold is read
 * from SLACK_ALERT_THRESHOLD at module load, so the alert branch is
 * exercised through a fresh module instance with a lowered threshold —
 * the single-occurrence heuristic can never reach the default of 80.
 */

const runSuffix = Math.floor(Math.random() * 899999 + 100000).toString();

const buildEvent = (overrides: Partial<WorkflowJobEventData> = {}): WorkflowJobEventData => ({
  installationId: 818181,
  orgLogin: `slack-org-${runSuffix}`,
  accountType: 'Organization',
  repoFullName: `slack-org-${runSuffix}/service`,
  githubRepoId: 818181,
  workflowName: 'CI',
  jobName: 'unit-tests',
  stepName: 'vitest run',
  githubRunId: 810001,
  githubJobId: 820001,
  githubRunAttempt: 1,
  commitSha: 'b'.repeat(40),
  branch: 'main',
  conclusion: 'failure',
  rawLog: 'TimeoutError: test exceeded 5000ms waiting for response',
  ...overrides,
});

const makeDeps = (
  options: { existing?: boolean; webhook?: string | null; discordWebhook?: string | null; failOrg?: boolean; fetcher?: typeof fetch } = {}
) => {
  const org = {
    id: `00000000-0000-4000-8000-${runSuffix}000030`,
    github_account_login: `slack-org-${runSuffix}`,
    slack_webhook_url: options.webhook ?? null,
    discord_webhook_url: options.discordWebhook ?? null,
  };
  const repo = {
    id: `00000000-0000-4000-8000-${runSuffix}000031`,
    full_name: `slack-org-${runSuffix}/service`,
    default_branch: 'main',
  };
  const existingSignature = options.existing
    ? {
        id: `sig-${runSuffix}`,
        signature_hash: `hash-${runSuffix}`,
        test_identifier: 'Authentication Service > should verify JWT',
        normalized_template: 'expected %s to equal %s',
        cached_root_cause: 'flaky assertion',
        cached_next_check: 'retry',
      }
    : null;

  const orgRepo = {
    upsert: vi.fn(async () => {
      if (options.failOrg) throw new Error('organization upsert failed');
      return org;
    }),
  } as unknown as OrganizationRepository;
  const repoRepo = {
    upsert: vi.fn(async () => repo),
  } as unknown as RepositoryRepository;
  const failureSigRepo = {
    findByHash: vi.fn(async () => existingSignature),
    upsert: vi.fn(async (input: Record<string, unknown>) => ({ id: `new-sig-${runSuffix}`, ...input })),
    updateFlakinessAndCache: vi.fn(async () => undefined),
  } as unknown as FailureSignatureRepository;
  const workflowFailureRepo = {
    findFailuresBySignatureId: vi.fn(async () => []),
  } as unknown as WorkflowFailureRepository;

  return {
    deps: { orgRepo, repoRepo, failureSigRepo, workflowFailureRepo, fetcher: options.fetcher },
    orgRepo,
    repoRepo,
    failureSigRepo,
    workflowFailureRepo,
    org,
  };
};

describe('processSlackAlert', () => {
  afterEach(() => {
    vi.restoreAllMocks();
    vi.resetModules();
    delete process.env.SLACK_ALERT_THRESHOLD;
  });

  it('ignores conclusions other than failure without touching repositories', async () => {
    const { deps, orgRepo, failureSigRepo } = makeDeps();

    await processSlackAlert(buildEvent({ conclusion: 'success' }), deps);

    expect(orgRepo.upsert).not.toHaveBeenCalled();
    expect(failureSigRepo.upsert).not.toHaveBeenCalled();
    expect(failureSigRepo.findByHash).not.toHaveBeenCalled();
  });

  it('records a new failure signature when the failure is seen for the first time', async () => {
    const { deps, failureSigRepo, orgRepo, repoRepo } = makeDeps({ existing: false });

    await processSlackAlert(buildEvent(), deps);

    expect(orgRepo.upsert).toHaveBeenCalledTimes(1);
    expect(repoRepo.upsert).toHaveBeenCalledTimes(1);
    expect(failureSigRepo.findByHash).toHaveBeenCalledTimes(1);
    expect(failureSigRepo.upsert).toHaveBeenCalledWith(
      expect.objectContaining({ totalOccurrences: 1, flakinessScore: expect.any(Number) })
    );
    expect(failureSigRepo.updateFlakinessAndCache).not.toHaveBeenCalled();
  });

  it('updates flakiness on an existing signature instead of duplicating it', async () => {
    const { deps, failureSigRepo } = makeDeps({ existing: true });

    await processSlackAlert(buildEvent(), deps);

    expect(failureSigRepo.updateFlakinessAndCache).toHaveBeenCalledWith(
      expect.objectContaining({ signatureId: expect.any(String), flakinessScore: expect.any(Number) })
    );
    expect(failureSigRepo.upsert).not.toHaveBeenCalled();
  });

  it('swallows repository errors so one bad event cannot crash the queue', async () => {
    const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const { deps } = makeDeps({ failOrg: true });

    await expect(processSlackAlert(buildEvent(), deps)).resolves.toEqual({
      status: 'failed',
      warning: expect.stringContaining('remains saved'),
    });
    expect(warnSpy).toHaveBeenCalledWith(
      expect.stringContaining('[Slack Alert Processor] Alert delivery failed')
    );
  });

  it('dispatches an alert through the lowered threshold for a new signature', async () => {
    process.env.SLACK_ALERT_THRESHOLD = '0';
    vi.resetModules();
    const fresh = await import('../src/workers/processors/slack-alert.processor.js');

    const logSpy = vi.spyOn(console, 'log').mockImplementation(() => undefined);
    const { deps, failureSigRepo, org } = makeDeps({
      existing: false,
      webhook: 'https://hooks.slack.com/services/T00/B00/secret',
    });

    await fresh.processSlackAlert(buildEvent(), deps);

    expect(failureSigRepo.upsert).toHaveBeenCalledTimes(1);
    expect(logSpy).toHaveBeenCalledWith(expect.stringContaining('[Slack Alert] Message:'));
    expect(logSpy).toHaveBeenCalledWith(
      expect.stringContaining('Would send to webhook https://hooks.slack')
    );
    void org;
  });

  it('dispatches an alert through the lowered threshold for an existing signature', async () => {
    process.env.SLACK_ALERT_THRESHOLD = '0';
    vi.resetModules();
    const fresh = await import('../src/workers/processors/slack-alert.processor.js');

    const logSpy = vi.spyOn(console, 'log').mockImplementation(() => undefined);
    const { deps, failureSigRepo, workflowFailureRepo } = makeDeps({
      existing: true,
      webhook: 'https://hooks.slack.com/services/T00/B00/secret',
    });

    await fresh.processSlackAlert(buildEvent(), deps);

    expect(failureSigRepo.updateFlakinessAndCache).toHaveBeenCalledTimes(1);
    expect(workflowFailureRepo.findFailuresBySignatureId).toHaveBeenCalledTimes(1);
    expect(logSpy).toHaveBeenCalledWith(expect.stringContaining('[Slack Alert] Message:'));
  });

  it('skips sending when the organization has no Slack webhook configured', async () => {
    process.env.SLACK_ALERT_THRESHOLD = '0';
    vi.resetModules();
    const fresh = await import('../src/workers/processors/slack-alert.processor.js');

    const logSpy = vi.spyOn(console, 'log').mockImplementation(() => undefined);
    const { deps } = makeDeps({ existing: false, webhook: null });

    await fresh.processSlackAlert(buildEvent(), deps);

    expect(logSpy).toHaveBeenCalledWith(
      expect.stringContaining('No Slack webhook configured for organization')
    );
    expect(logSpy).not.toHaveBeenCalledWith(expect.stringContaining('[Slack Alert] Message:'));
  });

  it('POSTs real Slack and Discord payloads via injected fetcher when webhooks are configured', async () => {
    process.env.SLACK_ALERT_THRESHOLD = '0';
    vi.resetModules();
    const fresh = await import('../src/workers/processors/slack-alert.processor.js');

    const fetcher = vi.fn(async () => new Response('ok', { status: 200 })) as unknown as typeof fetch;
    const { deps } = makeDeps({
      existing: true,
      webhook: 'https://hooks.slack.com/services/T00/B00/secret',
      discordWebhook: 'https://discord.com/api/webhooks/12345/token',
      fetcher,
    });

    await fresh.processSlackAlert(buildEvent(), deps);

    expect(fetcher).toHaveBeenCalledTimes(2);
    expect((fetcher as any).mock.calls[0][0]).toBe('https://hooks.slack.com/services/T00/B00/secret');
    expect((fetcher as any).mock.calls[1][0]).toBe('https://discord.com/api/webhooks/12345/token');
  });
});

describe('slack-alert entry points', () => {
  it('getHighFlakinessThreshold reports the configured default of 80', () => {
    expect(getHighFlakinessThreshold()).toBe(80);
  });

  it('handleSlackAlertJob delegates with the job payload and gates non-failures', async () => {
    await expect(
      handleSlackAlertJob({ data: buildEvent({ conclusion: 'success' }) })
    ).resolves.toBeUndefined();
  });
});
