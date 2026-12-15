import React, { useEffect, useMemo, useRef } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { useMutation, useQueries, useQueryClient } from '@tanstack/react-query';
import { ArrowUpRight, Minus, Search, TrendingDown, TrendingUp } from 'lucide-react';
import { useWorkspace } from '../workspace/WorkspaceProvider';
import { useDiagnosisHistoryQuery, useGitHubSyncStatusQuery, useRepositoriesQuery } from '../../api/hooks';
import { api, ApiError } from '../../api/client';
import { queryKeys } from '../../api/hooks';
import {
  Badge,
  Button,
  Card,
  CardHeader,
  EmptyState,
  ErrorState,
  InlineNotice,
  PageHeader,
  Skeleton,
  StatusDot,
} from '../../components/ui/primitives';
import { AreaChart, StackedBand } from '../../components/ui/Chart';
import { DataTable } from '../../components/ui/DataTable';
import { bucketByDay } from '../../lib/filters';
import { flakinessLabel, formatRelativeTime, shortSha } from '../../lib/format';
import { parseEnumParam, patchSearchParams } from '../../lib/url-state';
import { ROUTES } from '../../lib/routes';
import type { Tone } from '../../components/ui/primitives';
import { computeHealthSummary, splitByWindow } from './health';
import type { WorkflowFailure } from '../../api/schema';
import { GettingStartedChecklist } from '../onboarding/GettingStartedChecklist';
import { ContextualHelp } from '../onboarding/ContextualHelp';
import { CONTEXTUAL_HELP_COPY } from '../onboarding/tourDefinitions';

const MAX_REPOS_FOR_AGGREGATE = 8;

const WINDOWS = [
  { days: 7, label: '7 days' },
  { days: 14, label: '14 days' },
  { days: 30, label: '30 days' },
] as const;

const OVERVIEW_URL_DEFAULTS = { window: '14' } as const;

/** Rank-based hues for the category mix band: shape first, categories second. */
const CATEGORY_TONES: Tone[] = ['accent', 'info', 'warning', 'danger', 'neutral'];

/** One derived operational concern, always traceable to loaded API data. */
interface AttentionItem {
  id: string;
  title: string;
  detail: string;
  to: string;
  tone: Tone;
}

const OverviewPage: React.FC = () => {
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();
  const { workspaceId, workspace, errorMessage, refetch } = useWorkspace();
  const windowParam = parseEnumParam(searchParams.get('window'), ['7', '14', '30'] as const, '14');
  const windowDays = Number(windowParam);

  const repositoriesQuery = useRepositoriesQuery(workspaceId);
  const repositories = repositoriesQuery.data?.repositories ?? [];
  const diagnosesQuery = useDiagnosisHistoryQuery(workspaceId);
  const diagnoses = diagnosesQuery.data?.diagnoses ?? [];
  const queryClient = useQueryClient();
  const syncStatusQuery = useGitHubSyncStatusQuery(workspaceId);
  const syncState = syncStatusQuery.data?.sync;
  const prevSyncStatusRef = useRef<string | undefined>(undefined);

  useEffect(() => {
    if (
      (prevSyncStatusRef.current === 'queued' || prevSyncStatusRef.current === 'syncing') &&
      syncState?.status === 'completed'
    ) {
      void queryClient.invalidateQueries({ queryKey: queryKeys.repositories(workspaceId) });
    }
    prevSyncStatusRef.current = syncState?.status;
  }, [syncState?.status, queryClient, workspaceId]);

  const retrySyncMutation = useMutation({
    mutationFn: () => api.syncGitHub({ workspaceId: workspaceId ?? undefined }),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: queryKeys.repositories(workspaceId) });
      void queryClient.invalidateQueries({ queryKey: queryKeys.githubSyncStatus(workspaceId) });
    },
    onError: () => {
      void queryClient.invalidateQueries({ queryKey: queryKeys.githubSyncStatus(workspaceId) });
    },
  });

  const sampledRepos = repositories.slice(0, MAX_REPOS_FOR_AGGREGATE);
  const failureQueries = useQueries({
    queries: sampledRepos.map((repository) => ({
      queryKey: queryKeys.repoFailures(repository.id),
      queryFn: () => api.getRepositoryFailures(repository.id),
      staleTime: 30_000,
      retry: 1,
    })),
  });

  const failures = useMemo(() => {
    const rows: Array<WorkflowFailure & { repoFullName: string }> = [];
    failureQueries.forEach((query, index) => {
      const repository = sampledRepos[index];
      for (const failure of query.data?.failures ?? []) {
        rows.push({ ...failure, repoFullName: repository.full_name });
      }
    });
    return rows.sort((a, b) => new Date(b.failedAt).getTime() - new Date(a.failedAt).getTime());
  }, [failureQueries, sampledRepos]);

  const loadingFeed = repositoriesQuery.isLoading || failureQueries.some((query) => query.isLoading);

  const summary = useMemo(
    () => computeHealthSummary({ failures, diagnoses, windowDays }),
    [failures, diagnoses, windowDays]
  );

  const windowBuckets = useMemo(() => {
    const now = new Date();
    const { recent, previous } = splitByWindow(failures, now, windowDays);
    return bucketByDay([...recent, ...previous]).map((bucket) => ({
      label: bucket.date.slice(5),
      value: bucket.count,
    }));
  }, [failures, windowDays]);

  const signatures = useMemo(() => {
    const map = new Map<string, { hash: string; count: number; score: number; category: string }>();
    for (const diagnosis of diagnoses) {
      const hash = diagnosis.signatureHash ?? diagnosis.id;
      const existing = map.get(hash);
      if (existing) {
        existing.count += 1;
        existing.score = Math.max(existing.score, diagnosis.flakinessScore);
      } else {
        map.set(hash, {
          hash,
          count: 1,
          score: diagnosis.flakinessScore,
          category: diagnosis.errorCategory,
        });
      }
    }
    return [...map.values()].sort((a, b) => b.count - a.count).slice(0, 5);
  }, [diagnoses]);

  /**
   * Operational priority order: what is repeating, what is new, then what kind
   * of failure dominates. Every item comes from a loaded response — nothing
   * here is estimated or invented.
   */
  const attention = useMemo<AttentionItem[]>(() => {
    const items: AttentionItem[] = [];

    const topSignature = signatures[0];
    if (topSignature) {
      const tone = flakinessLabel(topSignature.score);
      items.push({
        id: `signature-${topSignature.hash}`,
        title: `Repeat signature ${topSignature.hash.slice(0, 12)}`,
        detail: `${topSignature.count}× seen, ${topSignature.category}`,
        to: ROUTES.investigation(topSignature.hash),
        tone: tone.tone,
      });
    }

    const dayAgo = Date.now() - 24 * 60 * 60 * 1000;
    const recentFailures = failures.filter(
      (failure) => new Date(failure.failedAt).getTime() >= dayAgo
    );
    if (recentFailures.length > 0) {
      const affectedRepos = new Set(recentFailures.map((failure) => failure.repoFullName));
      items.push({
        id: 'recent-failures',
        title: `${recentFailures.length} failure${recentFailures.length === 1 ? '' : 's'} in the last 24 hours`,
        detail: `Across ${affectedRepos.size} ${affectedRepos.size === 1 ? 'repository' : 'repositories'}`,
        to: ROUTES.activity,
        tone: recentFailures.length >= 5 ? 'danger' : 'warning',
      });
    }

    const dominantCategory = summary.topCategories[0];
    if (dominantCategory && diagnoses.length > 0) {
      const share = Math.round((dominantCategory.count / diagnoses.length) * 100);
      items.push({
        id: `category-${dominantCategory.category}`,
        title: `${dominantCategory.category} dominates stored diagnoses`,
        detail: `${share}% of ${diagnoses.length} diagnosed ${diagnoses.length === 1 ? 'failure' : 'failures'}`,
        to: ROUTES.trends,
        tone: 'info',
      });
    }

    return items;
  }, [signatures, failures, summary.topCategories, diagnoses.length]);

  const categorySegments = useMemo(() => {
    const total = diagnoses.length;
    const top = summary.topCategories;
    const covered = top.reduce((sum, item) => sum + item.count, 0);
    const segments = top.map((item, index) => ({
      label: item.category,
      value: item.count,
      tone: CATEGORY_TONES[index % CATEGORY_TONES.length],
    }));
    if (total > covered) {
      segments.push({ label: 'everything else', value: total - covered, tone: 'neutral' });
    }
    return segments;
  }, [diagnoses.length, summary.topCategories]);

  const TrendIcon =
    summary.trend === 'improving' ? TrendingDown : summary.trend === 'worsening' ? TrendingUp : Minus;

  const freshestUpdate = Math.max(
    repositoriesQuery.dataUpdatedAt,
    diagnosesQuery.dataUpdatedAt,
    ...failureQueries.map((query) => query.dataUpdatedAt)
  );
  const refreshedLabel =
    freshestUpdate > 0 ? formatRelativeTime(new Date(freshestUpdate).toISOString()) : null;
  const samplingNote =
    repositories.length > sampledRepos.length
      ? `Sampled from ${sampledRepos.length} of ${repositories.length} repositories.`
      : `All ${repositories.length} ${repositories.length === 1 ? 'repository' : 'repositories'} included.`;

  if (repositoriesQuery.isError) {
    const error = repositoriesQuery.error;
    const unauthorized = error instanceof ApiError && error.isUnauthorized;
    return (
      <>
        <PageHeader
          eyebrow="Workspace intelligence"
          title="Overview"
          description="Your workspace at a glance."
        />
        <ErrorState
          title={unauthorized ? 'You do not have access to this workspace' : 'Could not load your workspace'}
          message={errorMessage ?? (error as Error)?.message ?? 'The repositories request failed.'}
          onRetry={refetch}
        />
      </>
    );
  }

  return (
    <>
      <PageHeader
        eyebrow="Workspace intelligence"
        title="Overview"
        description={
          workspace
            ? `How CI is behaving across ${workspace.name}: the verdict first, evidence underneath.`
            : 'How CI is behaving across your repositories: the verdict first, evidence underneath.'
        }
        actions={
          <>
            <Button
              size="sm"
              variant="ghost"
              onClick={() => void repositoriesQuery.refetch()}
              loading={repositoriesQuery.isFetching}
            >
              Refresh
            </Button>
            <Button size="sm" variant="primary" onClick={() => navigate(ROUTES.investigations)}>
              <Search className="h-3.5 w-3.5" aria-hidden />
              Diagnose a log
            </Button>
          </>
        }
      />

      {syncState?.status === 'queued' || syncState?.status === 'syncing' ? (
        <div className="mb-4" data-testid="background-sync-banner">
          <InlineNotice tone="info" title="Syncing GitHub repositories in background">
            Your session is active and the dashboard is ready. Repositories will appear automatically when discovery finishes.
          </InlineNotice>
        </div>
      ) : syncState?.status === 'reauth_required' ? (
        <div className="mb-4" data-testid="background-sync-banner">
          <InlineNotice tone="danger" title="GitHub reauthorization required">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span>
                {syncState.lastError || 'Your GitHub authorization expired or was revoked. Sign in again to resume sync.'}
              </span>
              <Link
                to={ROUTES.login}
                className="inline-flex h-7 items-center rounded-md border border-hairline bg-raised px-2.5 text-xs font-medium text-ink hover:bg-overlay"
              >
                Reauthorize GitHub
              </Link>
            </div>
          </InlineNotice>
        </div>
      ) : syncState?.status === 'failed' ? (
        <div className="mb-4" data-testid="background-sync-banner">
          <InlineNotice tone="danger" title="Background repository sync failed">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span>
                {syncState.lastError || 'GitHub synchronization did not complete. Retry to import repositories.'}
              </span>
              {syncState.retryable !== false ? (
                <Button
                  size="sm"
                  variant="secondary"
                  loading={retrySyncMutation.isPending}
                  onClick={() => retrySyncMutation.mutate()}
                >
                  Retry sync
                </Button>
              ) : null}
            </div>
          </InlineNotice>
        </div>
      ) : null}

      {/* Layer 3: the verdict surface the whole page hangs from. */}
      <div className="grid gap-4 lg:grid-cols-12" data-tour="overview-health">
        <Card variant="focus" className="flex flex-col overflow-hidden lg:col-span-7">
          {/* The verdict centres in whatever height the row takes. */}
          <div className="flex flex-1 items-center px-5 pb-5 pt-5">
            {loadingFeed ? (
              <div className="flex items-center gap-5">
                <Skeleton className="h-14 w-20 shrink-0 rounded-md" />
                <div className="flex-1 space-y-2">
                  <Skeleton className="h-5 w-44" />
                  <Skeleton className="h-3.5 w-full max-w-md" />
                </div>
              </div>
            ) : summary.score === null ? (
              <div className="flex items-center gap-5">
                <span className="flex h-14 min-w-[4.5rem] shrink-0 items-center justify-center rounded-md border border-hairline bg-inset px-3 font-mono text-2xl text-ink-muted tabular-nums">
                  --
                </span>
                <div className="min-w-0">
                  <h2 className="inline-flex items-center gap-1.5 text-sm font-semibold text-ink">
                    Workspace health
                    <ContextualHelp
                      title={CONTEXTUAL_HELP_COPY.workspaceHealth.title}
                      body={CONTEXTUAL_HELP_COPY.workspaceHealth.body}
                    />
                  </h2>
                  <p className="mt-1 text-xs leading-relaxed text-ink-secondary">
                    No signal yet. Connect a repository and record a workflow run to compute health.
                  </p>
                </div>
              </div>
            ) : (
              <div className="flex flex-col gap-5 sm:flex-row sm:items-center">
                <div className="flex shrink-0 flex-col rounded-md border border-hairline bg-inset px-4 py-3">
                  <span className="text-[11px] font-medium text-ink-muted">Health score</span>
                  <div className="mt-1 flex items-baseline gap-1">
                    <span
                      className={
                        'font-mono text-[40px] font-semibold leading-none tracking-display tabular-nums ' +
                        (summary.verdict.tone === 'danger'
                          ? 'text-danger'
                          : summary.verdict.tone === 'warning'
                            ? 'text-warning'
                            : 'text-ink')
                      }
                    >
                      {Math.round(summary.score)}
                    </span>
                    <span className="font-mono text-xs text-ink-muted tabular-nums">/ 100</span>
                  </div>
                </div>
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <h2 className="inline-flex items-center gap-1.5 text-base font-semibold tracking-[-0.01em] text-ink">
                      {summary.verdict.label}
                      <TrendIcon
                        className={
                          'h-4 w-4 ' +
                          (summary.trend === 'worsening'
                            ? 'text-danger'
                            : summary.trend === 'improving'
                              ? 'text-success'
                              : 'text-ink-muted')
                        }
                        aria-hidden
                      />
                    </h2>
                    <ContextualHelp
                      title={CONTEXTUAL_HELP_COPY.workspaceHealth.title}
                      body={CONTEXTUAL_HELP_COPY.workspaceHealth.body}
                    />
                    {summary.repeatShare !== null && summary.repeatShare > 0 ? (
                      <Badge tone="warning">
                        {Math.round(summary.repeatShare * 100)}% repeat signatures
                      </Badge>
                    ) : null}
                  </div>
                  <p className="mt-1.5 text-xs leading-relaxed text-ink-secondary">
                    {summary.verdict.sentence}{' '}
                    <span className="text-ink-muted">{summary.trendSentence}</span>
                  </p>
                </div>
              </div>
            )}
          </div>

          <div className="flex flex-wrap items-center justify-between gap-3 border-t border-hairline px-5 py-3">
            <dl className="flex flex-wrap items-center gap-x-6 gap-y-2 text-xs">
              <div className="flex items-center gap-2">
                <dt className="text-ink-muted">Failures in window</dt>
                <dd className="font-mono tabular-nums text-ink">
                  {loadingFeed ? '--' : failures.length}
                </dd>
              </div>
              <div className="flex items-center gap-2">
                <dt className="text-ink-muted">Stored diagnoses</dt>
                <dd className="font-mono tabular-nums text-ink">
                  {diagnosesQuery.isLoading ? '--' : diagnoses.length}
                </dd>
              </div>
              <div className="flex items-center gap-2">
                <dt className="text-ink-muted">Repeat share</dt>
                <dd className="font-mono tabular-nums text-ink">
                  {summary.repeatShare === null ? '--' : `${Math.round(summary.repeatShare * 100)}%`}
                </dd>
              </div>
            </dl>

            <div className="flex shrink-0 items-center gap-3">
              {refreshedLabel ? (
                <span className="hidden text-[11px] text-ink-faint sm:inline">
                  Updated {refreshedLabel}
                </span>
              ) : null}
              <div
                role="group"
                aria-label="Time window"
                className="flex overflow-hidden rounded-md border border-hairline bg-inset/60"
              >
                {WINDOWS.map((option) => (
                  <button
                    key={option.days}
                    type="button"
                    aria-pressed={windowDays === option.days}
                    onClick={() =>
                      setSearchParams(
                        patchSearchParams(searchParams, { window: String(option.days) }, OVERVIEW_URL_DEFAULTS)
                      )
                    }
                    className={
                      'px-2.5 py-1 text-xs font-medium transition-[color,background-color] duration-fast ease-standard ' +
                      (windowDays === option.days
                        ? 'bg-overlay text-ink'
                        : 'text-ink-muted hover:bg-overlay/50 hover:text-ink-secondary')
                    }
                  >
                    {option.label}
                  </button>
                ))}
              </div>
            </div>
          </div>
        </Card>

        {/* Why it is happening: derived concerns, each with a way in. */}
        <Card className="lg:col-span-5">
          <CardHeader
            title="What needs attention"
            description="Derived from the loaded failures and stored diagnoses."
          />
          {loadingFeed || diagnosesQuery.isLoading ? (
            <div className="space-y-2 px-5 pb-5">
              {Array.from({ length: 2 }).map((_, index) => (
                <Skeleton key={index} className="h-11 w-full" />
              ))}
            </div>
          ) : attention.length === 0 ? (
            <EmptyState
              title="Nothing needs attention"
              description="No repeating signature, recent failure or dominant category is recorded for this workspace yet."
            />
          ) : (
            <ul className="divide-y divide-hairline/70">
              {attention.map((item) => (
                <li key={item.id}>
                  <Link
                    to={item.to}
                    className="group flex items-start gap-3 px-5 py-3 transition-colors duration-fast ease-standard hover:bg-accent/[0.045]"
                  >
                    <span className="mt-1.5">
                      <StatusDot tone={item.tone} />
                    </span>
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-xs font-medium text-ink">{item.title}</span>
                      <span className="mt-0.5 block truncate text-xs text-ink-muted">
                        {item.detail}
                      </span>
                    </span>
                    <ArrowUpRight
                      className="mt-0.5 h-3.5 w-3.5 shrink-0 text-ink-faint transition-transform duration-fast ease-standard motion-safe:group-hover:-translate-y-0.5"
                      aria-hidden
                    />
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </Card>
      </div>

      {/* What changed over time. */}
      <div className="mt-4 grid gap-4 lg:grid-cols-12" data-tour="overview-trends">
        <Card variant="elevated" className="lg:col-span-7">
          <CardHeader
            title={`Failure activity (${windowDays} days)`}
            description={`Recorded workflow failures over the selected window. ${samplingNote}`}
          />
          {loadingFeed ? (
            <Skeleton className="mx-5 mb-5 h-40" />
          ) : (
            <AreaChart
              key={windowDays}
              data={windowBuckets}
              title={`Failures over the last ${windowDays} days`}
              valueLabel="Failures"
              tone={summary.verdict.tone === 'danger' ? 'danger' : 'accent'}
              height={145}
              className="page-enter"
              emptyMessage="No failures were recorded in this window: the flat line you want."
            />
          )}
        </Card>

        <Card className="lg:col-span-5">
          <CardHeader title="What is failing" description="Mix of error categories across stored diagnoses." />
          {diagnosesQuery.isLoading ? (
            <Skeleton className="mx-5 mb-5 h-24" />
          ) : (
            <StackedBand
              segments={categorySegments}
              emptyMessage="No diagnoses stored yet, so no mix can be derived."
            />
          )}
        </Card>
      </div>

      <div className="mt-4 grid gap-4 xl:grid-cols-12">
        <Card className="xl:col-span-8">
          <CardHeader
            title="Recent failures"
            description="Newest first, from the repositories in this workspace."
            actions={
              <Link
                to={ROUTES.activity}
                className="inline-flex items-center gap-1 text-xs font-medium text-accent hover:underline"
              >
                View activity
                <ArrowUpRight className="h-3.5 w-3.5" aria-hidden />
              </Link>
            }
          />
          <DataTable
            caption="Recent CI failures"
            columns={[
              {
                id: 'repo',
                header: 'Repository',
                cell: (row) => (
                  <div className="min-w-0">
                    <p className="truncate font-medium text-ink">{row.repoFullName}</p>
                    <p className="truncate text-[11px] text-ink-muted">
                      {row.workflowName ?? 'Workflow'} / {row.jobName ?? 'job'}
                    </p>
                  </div>
                ),
              },
              {
                id: 'commit',
                header: 'Commit',
                hideOnMobile: true,
                cell: (row) => (
                  <span className="font-mono text-ink-secondary">
                    {shortSha(row.commitSha)}
                    {row.prNumber ? <span className="ml-1.5 text-ink-muted">#{row.prNumber}</span> : null}
                  </span>
                ),
              },
              {
                id: 'step',
                header: 'Failed step',
                hideOnMobile: true,
                cell: (row) =>
                  row.failedStepName ? (
                    <Badge tone="danger">{row.failedStepName}</Badge>
                  ) : (
                    <span className="text-ink-muted">—</span>
                  ),
              },
              {
                id: 'when',
                header: 'When',
                className: 'text-right',
                cell: (row) => (
                  <span className="whitespace-nowrap text-ink-muted">{formatRelativeTime(row.failedAt)}</span>
                ),
              },
            ]}
            rows={failures.slice(0, 8)}
            rowKey={(row) => row.id}
            loading={loadingFeed}
            empty={
              <EmptyState
                title="No failures recorded yet"
                description="Hopper has not stored a workflow failure for these repositories. Failures appear here once the GitHub App delivers a completed failing run."
              />
            }
          />
        </Card>

        <Card className="xl:col-span-4">
          <CardHeader
            title={
              <span className="inline-flex items-center gap-1.5">
                Repeat offenders
                <ContextualHelp
                  title={CONTEXTUAL_HELP_COPY.failureSignature.title}
                  body={CONTEXTUAL_HELP_COPY.failureSignature.body}
                />
              </span>
            }
            description="Signatures seen more than once deserve the attention first."
            actions={
              <Link
                to={ROUTES.trends}
                className="inline-flex items-center gap-1 text-xs font-medium text-accent hover:underline"
              >
                View reliability
                <ArrowUpRight className="h-3.5 w-3.5" aria-hidden />
              </Link>
            }
          />
          {diagnosesQuery.isLoading ? (
            <div className="space-y-2 px-5 pb-5">
              {Array.from({ length: 3 }).map((_, index) => (
                <Skeleton key={index} className="h-9 w-full" />
              ))}
            </div>
          ) : signatures.length === 0 ? (
            <EmptyState
              title="No signatures yet"
              description="Signatures are created when a failure is fingerprinted. Run an ad-hoc diagnosis to see one."
            />
          ) : (
            <ul className="divide-y divide-hairline/70">
              {signatures.map((signature) => {
                const tone = flakinessLabel(signature.score);
                return (
                  <li key={signature.hash}>
                    <Link
                      to={ROUTES.investigation(signature.hash)}
                      className="block px-5 py-3 transition-colors duration-fast ease-standard hover:bg-accent/[0.045]"
                    >
                      <div className="flex items-center justify-between gap-3">
                        <p className="min-w-0 truncate font-mono text-xs text-ink-secondary">
                          {signature.hash}
                        </p>
                        <Badge tone={tone.tone}>{tone.label}</Badge>
                      </div>
                      <div className="mt-2 flex items-center gap-3">
                        <div className="h-1.5 flex-1 overflow-hidden rounded-full bg-overlay" aria-hidden>
                          <div
                            className={
                              'h-full rounded-full ' +
                              (tone.tone === 'danger'
                                ? 'bg-danger/70'
                                : tone.tone === 'warning'
                                  ? 'bg-warning/70'
                                  : 'bg-ink-muted/50')
                            }
                            style={{ width: `${Math.min(100, Math.max(3, signature.score))}%` }}
                          />
                        </div>
                        <span className="shrink-0 text-[11px] tabular-nums text-ink-muted">
                          {signature.category}, seen {signature.count}×
                        </span>
                      </div>
                    </Link>
                  </li>
                );
              })}
            </ul>
          )}
        </Card>
      </div>

      <GettingStartedChecklist
        className="mt-4"
        repositoryCount={repositories.length}
        failureCount={failures.length}
        diagnosisCount={diagnoses.length}
      />

      {repositories.length === 0 && !repositoriesQuery.isLoading ? (
        <div className="mt-4">
          <InlineNotice tone="accent" title="Connect a repository to begin">
            Install the GitHub App on a repository and send one completed workflow event. Repositories
            linked to this workspace appear here automatically.{' '}
            <Link to={ROUTES.repositories} className="underline">
              Manage repositories
            </Link>
            .
          </InlineNotice>
        </div>
      ) : null}
    </>
  );
};

export default OverviewPage;
