import React, { useMemo } from 'react';
import { Link } from 'react-router-dom';
import { useQueries } from '@tanstack/react-query';
import { useWorkspace } from '../workspace/WorkspaceProvider';
import {
  queryKeys,
  useDiagnosisHistoryQuery,
  useRepositoriesQuery,
} from '../../api/hooks';
import { api } from '../../api/client';
import {
  Badge,
  Card,
  CardHeader,
  EmptyState,
  ErrorState,
  InlineNotice,
  MetricCard,
  PageHeader,
  Skeleton,
} from '../../components/ui/primitives';
import { ROUTES } from '../../lib/routes';
import { DistributionBar, MultiSeriesLineChart } from '../../components/ui/Chart';
import { countByCategory } from '../../lib/filters';
import { dailyOutcomeSeries, selectReposForAggregate } from '../overview/dashboard-data';
import { formatNumber, formatPercent } from '../../lib/format';
import { MotionStaggerGroup, MotionStaggerItem } from '../../components/ui/motion';
import type { WorkflowFailure } from '../../api/schema';

const MAX_REPOS = 8;

const TrendsPage: React.FC = () => {
  const { workspaceId } = useWorkspace();
  const repositoriesQuery = useRepositoriesQuery(workspaceId);
  const diagnosesQuery = useDiagnosisHistoryQuery(workspaceId);

  const diagnoses = diagnosesQuery.data?.diagnoses ?? [];
  const repositories = repositoriesQuery.data?.repositories ?? [];
  const sampled = useMemo(
    () => selectReposForAggregate(repositories, diagnoses, MAX_REPOS),
    [repositories, diagnoses]
  );

  const failureQueries = useQueries({
    queries: sampled.map((repository) => ({
      queryKey: queryKeys.repoFailures(repository.id),
      queryFn: () => api.getRepositoryFailures(repository.id),
      staleTime: 60_000,
      retry: 1,
    })),
  });

  const failures = useMemo<Array<WorkflowFailure & { repoId: string; repoName: string }>>(
    () =>
      failureQueries.flatMap((query, index) => {
        const repository = sampled[index];
        return (query.data?.failures ?? []).map((failure) => ({
          ...failure,
          repoId: repository.id,
          repoName: repository.full_name,
        }));
      }),
    [failureQueries, sampled]
  );

  const loading = repositoriesQuery.isLoading || failureQueries.some((query) => query.isLoading);

  const outcomeDaily = useMemo(
    () => dailyOutcomeSeries(failures, 21),
    [failures]
  );
  const categories = useMemo(() => countByCategory(diagnoses), [diagnoses]);

  const passCount = failures.filter((failure) => failure.exitCode === 0).length;
  const failCount = failures.length - passCount;
  const passRate = failures.length > 0 ? (passCount / failures.length) * 100 : null;

  const repoRows = useMemo(
    () =>
      sampled
        .map((repository, index) => ({
          name: repository.full_name,
          failures: failureQueries[index]?.data?.failures.length ?? 0,
        }))
        .sort((a, b) => b.failures - a.failures),
    [sampled, failureQueries]
  );

  const maxRepoFailures = Math.max(...repoRows.map((row) => row.failures), 1);

  const topSignatures = useMemo(() => {
    const map = new Map<
      string,
      { hash: string; rootCause: string; count: number; flakiness: number; repo: string | null; failureId: string | null }
    >();
    for (const diagnosis of diagnoses) {
      if (!diagnosis.signatureHash) continue;
      const existing = map.get(diagnosis.signatureHash);
      if (existing) {
        existing.count += 1;
        existing.flakiness = Math.max(existing.flakiness, diagnosis.flakinessScore);
        if (!existing.failureId && diagnosis.failureId) existing.failureId = diagnosis.failureId;
        if (!existing.rootCause && diagnosis.rootCauseClues) existing.rootCause = diagnosis.rootCauseClues;
      } else {
        map.set(diagnosis.signatureHash, {
          hash: diagnosis.signatureHash,
          rootCause: diagnosis.rootCauseClues,
          count: 1,
          flakiness: diagnosis.flakinessScore,
          repo: diagnosis.repoFullName ?? null,
          failureId: diagnosis.failureId ?? null,
        });
      }
    }
    return [...map.values()]
      .sort((a, b) => b.count - a.count || b.flakiness - a.flakiness)
      .slice(0, 5);
  }, [diagnoses]);

  const topWorkflows = useMemo(() => {
    const repoByName = new Map(sampled.map((repository) => [repository.full_name, repository]));
    const map = new Map<
      string,
      { repoName: string; repoId: string | null; workflow: string; failures: number; flakiness: number; failureId: string | null }
    >();
    for (const failure of failures) {
      const key = `${failure.repoName}::${failure.workflowName ?? 'Workflow'}`;
      const existing = map.get(key);
      if (existing) {
        existing.failures += 1;
        if (!existing.failureId) existing.failureId = failure.id;
      } else {
        map.set(key, {
          repoName: failure.repoName,
          repoId: failure.repoId,
          workflow: failure.workflowName ?? 'Workflow',
          failures: 1,
          flakiness: 0,
          failureId: failure.id,
        });
      }
    }
    for (const diagnosis of diagnoses) {
      if (!diagnosis.repoFullName || !diagnosis.workflowName) continue;
      const key = `${diagnosis.repoFullName}::${diagnosis.workflowName}`;
      const existing = map.get(key);
      if (existing) {
        existing.flakiness = Math.max(existing.flakiness, diagnosis.flakinessScore);
        if (!existing.failureId && diagnosis.failureId) existing.failureId = diagnosis.failureId;
      } else {
        const repository = repoByName.get(diagnosis.repoFullName);
        map.set(key, {
          repoName: diagnosis.repoFullName,
          repoId: repository?.id ?? null,
          workflow: diagnosis.workflowName,
          failures: 0,
          flakiness: diagnosis.flakinessScore,
          failureId: diagnosis.failureId ?? null,
        });
      }
    }
    return [...map.values()]
      .sort((a, b) => b.flakiness - a.flakiness || b.failures - a.failures)
      .slice(0, 5);
  }, [failures, diagnoses, sampled]);

  return (
    <>
      <PageHeader
        eyebrow="Failure trends"
        title="Reliability"
        description="Derived from stored events in this workspace. Charts only include buckets that have data, so an empty chart means no failures were recorded, not zero activity."
      />

      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4" data-tour="trends-overview">
        <MetricCard
          stagger={0}
          label="Sampled events"
          value={loading ? '…' : formatNumber(failures.length)}
          hint={`${sampled.length} repo${sampled.length === 1 ? '' : 's'} included in the sample`}
          tone="accent"
        />
        <MetricCard
          stagger={1}
          label="Failed events"
          value={loading ? '…' : formatNumber(failCount)}
          hint="Workflow failures recorded in the sample"
          tone={failCount > 0 ? 'danger' : 'neutral'}
        />
        <MetricCard
          stagger={2}
          label="Pass rate (sampled)"
          value={loading ? '…' : formatPercent(passRate, 0)}
          hint="Exit code 0 among sampled events"
          tone={passRate !== null && passRate > 0 ? 'success' : 'neutral'}
        />
        <MetricCard
          stagger={3}
          label="Distinct categories"
          value={diagnosesQuery.isLoading ? '…' : formatNumber(categories.length)}
          hint="Error categories across stored diagnoses"
          tone="neutral"
        />
      </div>

      {repositoriesQuery.isError ? (
        <div className="mt-4">
          <ErrorState
            title="Could not load repositories"
            message={(repositoriesQuery.error as Error).message}
            onRetry={() => void repositoriesQuery.refetch()}
          />
        </div>
      ) : null}

      <div className="mt-4" data-tour="trends-actionable">
      <MotionStaggerGroup className="grid gap-4 lg:grid-cols-2">
        <MotionStaggerItem className="min-w-0">
        <Card className="h-full">
          <CardHeader
            title="Top recurring failure signatures"
            description="Stored diagnoses grouped by SHA-256 signature, ordered by recurrence and flakiness."
          />
          {diagnosesQuery.isLoading ? (
            <Skeleton className="mx-5 mb-5 h-32" />
          ) : topSignatures.length === 0 ? (
            <EmptyState
              title="No recurring signatures yet"
              description="Stored diagnoses will surface here once failure signatures repeat."
            />
          ) : (
            <ul className="divide-y divide-hairline">
              {topSignatures.map((row) => (
                <li key={row.hash} className="px-5 py-3">
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <Link
                      to={ROUTES.investigation(row.hash)}
                      className="min-w-0 flex-1 text-xs font-medium text-ink hover:text-accent"
                    >
                      <span className="line-clamp-2">{row.rootCause}</span>
                    </Link>
                    <div className="flex shrink-0 flex-wrap items-center gap-1.5">
                      <Badge tone="neutral">
                        {row.count} {row.count === 1 ? 'diagnosis' : 'diagnoses'}
                      </Badge>
                      <Badge tone={row.flakiness >= 60 ? 'warning' : 'neutral'}>
                        Flaky {row.flakiness}%
                      </Badge>
                    </div>
                  </div>
                  <div className="mt-1.5 flex flex-wrap items-center gap-2 text-[11px] text-ink-muted">
                    {row.repo ? <span className="font-mono">{row.repo}</span> : null}
                    <span className="font-mono">{row.hash.slice(0, 22)}…</span>
                    <Link to={ROUTES.investigation(row.hash)} className="text-accent hover:underline">
                      Open signature
                    </Link>
                    {row.failureId ? (
                      <Link to={ROUTES.failure(row.failureId)} className="text-accent hover:underline">
                        Inspect latest failure
                      </Link>
                    ) : null}
                  </div>
                </li>
              ))}
            </ul>
          )}
        </Card>
        </MotionStaggerItem>

        <MotionStaggerItem className="min-w-0">
        <Card className="h-full">
          <CardHeader
            title="Flakiest workflows"
            description="Workflow/repository combinations ordered by highest flakiness score and failure volume."
          />
          {loading ? (
            <Skeleton className="mx-5 mb-5 h-32" />
          ) : topWorkflows.length === 0 ? (
            <EmptyState
              title="No workflow history yet"
              description="Recorded failures and diagnoses will rank workflows here."
            />
          ) : (
            <ul className="divide-y divide-hairline">
              {topWorkflows.map((row) => (
                <li key={`${row.repoName}::${row.workflow}`} className="px-5 py-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="min-w-0">
                      <p className="truncate text-xs font-medium text-ink">{row.workflow}</p>
                      <p className="truncate font-mono text-[11px] text-ink-muted">{row.repoName}</p>
                    </div>
                    <div className="flex shrink-0 flex-wrap items-center gap-1.5">
                      <Badge tone={row.flakiness >= 60 ? 'warning' : 'neutral'}>
                        Flaky {row.flakiness}%
                      </Badge>
                      <Badge tone="neutral">{row.failures} failures</Badge>
                    </div>
                  </div>
                  <div className="mt-1.5 flex flex-wrap items-center gap-2 text-[11px] text-accent">
                    {row.repoId ? (
                      <Link to={ROUTES.repository(row.repoId)} className="hover:underline">
                        Open repository
                      </Link>
                    ) : null}
                    {row.failureId ? (
                      <Link to={ROUTES.failure(row.failureId)} className="hover:underline">
                        Inspect failure
                      </Link>
                    ) : null}
                  </div>
                </li>
              ))}
            </ul>
          )}
        </Card>
        </MotionStaggerItem>
      </MotionStaggerGroup>
      </div>

      <div className="mt-4 grid gap-4 lg:grid-cols-2">
        <Card>
          <CardHeader
            title="Daily failure & outcome trend"
            description="21-day UTC series from sampled repositories. Spikes mark days ≥2× prior mean (min 3)."
          />
          {loading ? <Skeleton className="mx-5 mb-5 h-44" /> : (
            <MultiSeriesLineChart
              data={outcomeDaily}
              title="Daily failure and outcome trend (21 days)"
              height={176}
              emptyMessage="No failures recorded in the sampled repositories."
            />
          )}
        </Card>

        <Card>
          <CardHeader title="Error categories" description="Distribution across stored diagnoses." />
          {diagnosesQuery.isLoading ? (
            <Skeleton className="mx-5 mb-5 h-36" />
          ) : (
            <DistributionBar
              items={categories.map((item) => ({ label: item.category, value: item.count }))}
              total={categories.reduce((sum, item) => sum + item.count, 0)}
              emptyMessage="No diagnoses stored yet, so no categories can be derived."
            />
          )}
        </Card>

        <Card className="lg:col-span-2">
          <CardHeader
            title="Failures by repository"
            description="Counted from each repository's stored failure feed."
          />
          {loading ? (
            <Skeleton className="mx-5 mb-5 h-28" />
          ) : repoRows.length === 0 ? (
            <EmptyState title="No repositories" description="Connect a repository to see per-repository reliability." />
          ) : (
            <ul className="space-y-2.5 px-5 pb-5">
              {repoRows.map((row) => (
                <li key={row.name}>
                  <div className="mb-1 flex items-center justify-between gap-3 text-xs">
                    <span className="truncate font-mono text-ink-secondary">{row.name}</span>
                    <span className="shrink-0 font-mono text-ink-muted">{row.failures}</span>
                  </div>
                  <div className="h-1.5 overflow-hidden rounded-full bg-overlay" aria-hidden>
                    <div
                      className="h-full rounded-full bg-danger/70"
                      style={{ width: `${(row.failures / maxRepoFailures) * 100}%` }}
                    />
                  </div>
                </li>
              ))}
            </ul>
          )}
        </Card>
      </div>

      <div className="mt-4">
        <InlineNotice tone="neutral" title="What is not shown">
          Mean time to recovery and total workflow volume need run-level timestamps and a
          workspace-wide event count, which the current API does not expose. They are omitted rather
          than estimated.
        </InlineNotice>
      </div>
    </>
  );
};

export default TrendsPage;
