import React, { useMemo, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { useQueries, useQueryClient } from '@tanstack/react-query';
import { ArrowUpRight, RefreshCw, Search, Terminal } from 'lucide-react';
import { useWorkspace } from '../workspace/WorkspaceProvider';
import {
  queryKeys,
  useDiagnosisHistoryQuery,
  useGitHubSyncStatusQuery,
  useOnSyncComplete,
  useRepositoriesQuery,
  useSyncGitHubMutation,
} from '../../api/hooks';
import { api, ApiError } from '../../api/client';
import {
  Badge,
  Button,
  Card,
  CardHeader,
  EmptyState,
  ErrorState,
  InlineNotice,
  PageHeader,
  SearchInput,
  Select,
  Skeleton,
} from '../../components/ui/primitives';
import { AreaChart, StackedBand } from '../../components/ui/Chart';
import { DataTable } from '../../components/ui/DataTable';
import { MotionStaggerGroup, MotionStaggerItem } from '../../components/ui/motion';
import { SlidingPillGroup } from '../../components/ui/MotionPrimitives';
import { bucketByDay } from '../../lib/filters';
import { flakinessLabel, formatDuration, formatNumber, formatRelativeTime, shortSha } from '../../lib/format';
import { parseEnumParam, patchSearchParams } from '../../lib/url-state';
import { useDebouncedValue } from '../../hooks/useDebouncedValue';
import { ROUTES } from '../../lib/routes';
import { describeApiFailure } from '../../lib/api-errors';
import {
  countFlakySignatures,
  describeConfidence,
  resolveDiagnosisProvenance,
} from '../../lib/diagnosis-format';
import { describeSyncHealth } from '../../lib/sync-health';
import type { Tone } from '../../components/ui/primitives';
import { computeHealthSummary, splitByWindow } from './health';
import {
  computeDelta,
  computeDiagnosedRate,
  dailySeries,
  deriveDataState,
  meanFailureDuration,
  repoPulse,
  selectReposForAggregate,
  topSignatures,
} from './dashboard-data';
import { HealthHero, KpiTile, RepoPulseCard, TopSignaturesCard } from './DashboardWidgets';
import type { DiagnosisHistoryItem, WorkflowFailure } from '../../api/schema';
import { GettingStartedChecklist } from '../onboarding/GettingStartedChecklist';
import { ContextualHelp } from '../onboarding/ContextualHelp';
import { CONTEXTUAL_HELP_COPY } from '../onboarding/tourDefinitions';
import { HopperMark } from '../marketing/brand';

/** Grasshopper signature used in selected empty states, themed for the active surface. */
const HopperEmptyMark: React.FC = () => (
  <span className="inline-flex items-center justify-center " aria-hidden>
    <HopperMark variant="light" className="h-8 w-11 dark:hidden" />
    <HopperMark variant="dark" className="hidden h-8 w-11 dark:block" />
  </span>
);

const MAX_REPOS_FOR_AGGREGATE = 8;

const WINDOWS = [
  { days: 7, label: '7 days' },
  { days: 14, label: '14 days' },
  { days: 30, label: '30 days' },
] as const;

const OVERVIEW_URL_DEFAULTS = { window: '14' } as const;

/** Rank-based hues for the category mix band: shape first, categories second. */
const CATEGORY_TONES: Tone[] = ['accent', 'info', 'warning', 'danger', 'neutral'];

type TriageRow = WorkflowFailure & {
  repoFullName: string;
  diagnosis: DiagnosisHistoryItem | null;
  rootCause: string;
  isFlaky: boolean;
};

const OverviewPage: React.FC = () => {
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();
  const { workspaceId, workspace, errorMessage, refetch } = useWorkspace();
  const windowParam = parseEnumParam(searchParams.get('window'), ['7', '14', '30'] as const, '14');
  const windowDays = Number(windowParam);

  const [repoFilter, setRepoFilter] = useState('all');
  const [statusFilter, setStatusFilter] = useState<'all' | 'failed' | 'passed'>('all');
  const [flakyOnly, setFlakyOnly] = useState(false);
  const [search, setSearch] = useState('');
  const debouncedSearch = useDebouncedValue(search);

  const repositoriesQuery = useRepositoriesQuery(workspaceId);
  const repositories = repositoriesQuery.data?.repositories ?? [];
  const diagnosesQuery = useDiagnosisHistoryQuery(workspaceId);
  const diagnoses = diagnosesQuery.data?.diagnoses ?? [];
  const queryClient = useQueryClient();
  const syncStatusQuery = useGitHubSyncStatusQuery(workspaceId);
  const syncState = syncStatusQuery.data?.sync;

  useOnSyncComplete(syncState?.status, () => {
    void queryClient.invalidateQueries({ queryKey: queryKeys.repositories(workspaceId) });
  });

  const retrySyncMutation = useSyncGitHubMutation(workspaceId);

  const sampledRepos = useMemo(
    () => selectReposForAggregate(repositories, diagnoses, MAX_REPOS_FOR_AGGREGATE),
    [repositories, diagnoses]
  );
  const failureQueries = useQueries({
    queries: sampledRepos.map((repository) => ({
      queryKey: queryKeys.repoFailures(repository.id),
      queryFn: () => api.getRepositoryFailures(repository.id),
      staleTime: 30_000,
      retry: 1,
    })),
  });

  const repositoryStatus = repositoriesQuery.isLoading
    ? 'loading'
    : repositoriesQuery.isError
      ? 'error'
      : 'success';
  const diagnosesStatus = diagnosesQuery.isLoading
    ? 'loading'
    : diagnosesQuery.isError
      ? 'error'
      : 'success';
  const failureStatuses = failureQueries.map((query) =>
    query.isLoading ? 'loading' : query.isError ? 'error' : 'success'
  );
  const dataState = deriveDataState({
    repositoryStatus,
    repositoryCount: repositories.length,
    sampledCount: sampledRepos.length,
    failureStatuses,
    diagnosesStatus,
    diagnosisCount: diagnoses.length,
  });

  /** Per-repository responses that failed without any cached data. */
  const unavailableRepoIds = useMemo(() => {
    const ids = new Set<string>();
    failureQueries.forEach((query, index) => {
      const repository = sampledRepos[index];
      if (repository && !query.data && !query.isLoading) ids.add(repository.id);
    });
    return ids;
  }, [failureQueries, sampledRepos]);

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

  const failureFeedLoading = failureQueries.some((query) => query.isLoading);
  const loadingFeed = repositoriesQuery.isLoading || failureFeedLoading;
  const respondedRepoCount = sampledRepos.length - unavailableRepoIds.size;
  const failureFeedUnavailable = sampledRepos.length > 0 && respondedRepoCount === 0;
  const failureFeedPartial = unavailableRepoIds.size > 0;
  const diagnosesUnavailable = diagnosesQuery.isError;
  const hasPartialData = dataState === 'partial' || dataState === 'unavailable';

  const failuresByRepo = useMemo(() => {
    const map = new Map<string, WorkflowFailure[]>();
    failureQueries.forEach((query, index) => {
      const repository = sampledRepos[index];
      if (repository && query.data) map.set(repository.id, query.data.failures);
    });
    return map;
  }, [failureQueries, sampledRepos]);

  const diagnosisByFailure = useMemo(() => {
    const map = new Map<string, DiagnosisHistoryItem>();
    for (const diagnosis of diagnoses) {
      if (diagnosis.failureId && !map.has(diagnosis.failureId)) {
        map.set(diagnosis.failureId, diagnosis);
      }
    }
    return map;
  }, [diagnoses]);

  const summary = useMemo(
    () => computeHealthSummary({ failures, diagnoses, windowDays }),
    [failures, diagnoses, windowDays]
  );

  const windowSplit = useMemo(
    () => splitByWindow(failures, new Date(), windowDays),
    [failures, windowDays]
  );
  const recentFailures = windowSplit.recent;
  const diagnosed = useMemo(
    () => computeDiagnosedRate(recentFailures, diagnoses),
    [recentFailures, diagnoses]
  );
  const diagnosedRate = diagnosed.rate;
  const matchedDiagnoses = diagnosed.matched;

  const retryIncompleteQueries = () => {
    failureQueries.forEach((query, index) => {
      if (query.isError && sampledRepos[index]) void query.refetch();
    });
    if (diagnosesQuery.isError) void diagnosesQuery.refetch();
  };
  const retryingIncomplete =
    failureQueries.some((query) => query.isError && query.isFetching) ||
    (diagnosesQuery.isError && diagnosesQuery.isFetching);

  const windowBuckets = useMemo(() => {
    const { recent, previous } = windowSplit;
    return bucketByDay([...recent, ...previous]).map((bucket) => ({
      label: bucket.date.slice(5),
      value: bucket.count,
    }));
  }, [windowSplit]);

  const dayStrip = useMemo(() => dailySeries(failures, windowDays), [failures, windowDays]);
  const failureDelta = useMemo(
    () => computeDelta(summary.recentCount, summary.previousCount),
    [summary.recentCount, summary.previousCount]
  );
  const signatureRows = useMemo(() => topSignatures(diagnoses, 5), [diagnoses]);
  const repoRows = useMemo(
    () => repoPulse(sampledRepos, failuresByRepo, windowDays, new Date(), unavailableRepoIds),
    [sampledRepos, failuresByRepo, windowDays, unavailableRepoIds]
  );
  const meanDuration = useMemo(() => meanFailureDuration(recentFailures), [recentFailures]);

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

  const triageRows = useMemo<TriageRow[]>(
    () =>
      failures.map((failure) => {
        const diagnosis = diagnosisByFailure.get(failure.id) ?? null;
        const fallbackLine =
          failure.sanitizedLogSnippet
            .split('\n')
            .map((line) => line.trim())
            .find(Boolean) ?? 'No log excerpt captured.';
        return {
          ...failure,
          diagnosis,
          rootCause: diagnosis?.rootCauseClues?.trim() || fallbackLine,
          isFlaky: (Number(diagnosis?.flakinessScore) || 0) >= 60,
        };
      }),
    [failures, diagnosisByFailure]
  );

  const repoFilterOptions = useMemo(() => {
    const names = new Set<string>(repositories.map((repository) => repository.full_name));
    for (const failure of failures) names.add(failure.repoFullName);
    return [...names].sort();
  }, [repositories, failures]);

  const filteredRows = useMemo(() => {
    const needle = debouncedSearch.trim().toLowerCase();
    return triageRows.filter((row) => {
      if (repoFilter !== 'all' && row.repoFullName !== repoFilter) return false;
      const passed = row.exitCode === 0;
      if (statusFilter === 'failed' && passed) return false;
      if (statusFilter === 'passed' && !passed) return false;
      if (flakyOnly && !row.isFlaky) return false;
      if (!needle) return true;
      const provenance = resolveDiagnosisProvenance({
        source: row.diagnosis?.source,
        model: row.diagnosis?.llmModelUsed,
      });
      return [
        row.repoFullName,
        row.workflowName,
        row.jobName,
        row.failedStepName,
        row.rootCause,
        row.diagnosis?.signatureHash,
        row.diagnosis?.errorCategory,
        provenance.label,
      ]
        .filter(Boolean)
        .some((value) => String(value).toLowerCase().includes(needle));
    });
  }, [triageRows, repoFilter, statusFilter, flakyOnly, debouncedSearch]);

  const hasActiveFilters = repoFilter !== 'all' || statusFilter !== 'all' || flakyOnly || search.trim() !== '';
  const clearFilters = () => {
    setRepoFilter('all');
    setStatusFilter('all');
    setFlakyOnly(false);
    setSearch('');
  };

  const samplingNote =
    repositories.length === 0
      ? 'No repositories connected yet.'
      : repositories.length > sampledRepos.length
        ? `Sampled from ${sampledRepos.length} of ${repositories.length} repositories.`
        : `All ${repositories.length} ${repositories.length === 1 ? 'repository' : 'repositories'} included.`;

  const activeRepositories = repositories.filter((repository) => repository.is_active).length;
  const flakySignatureCount = countFlakySignatures(diagnoses);
  const syncView = describeSyncHealth(syncState?.status, repositories.length > 0);
  const syncLastLabel = syncState?.completedAt
    ? `Last synced ${formatRelativeTime(syncState.completedAt)}`
    : syncState?.lastError
      ? syncState.lastError
      : 'Reported by the sync status API.';

  if (repositoriesQuery.isError) {
    const error = repositoriesQuery.error;
    const unauthorized = error instanceof ApiError && error.isUnauthorized;
    return (
      <>
        <PageHeader
          eyebrow="Workspace / Overview"
          title="Overview"
          description="Your workspace at a glance."
        />
        <ErrorState
          title={unauthorized ? 'You do not have access to this workspace' : 'Could not load your workspace'}
          message={errorMessage ?? describeApiFailure(error, 'The repositories request failed.')}
          onRetry={refetch}
        />
      </>
    );
  }

  return (
    <>
      <PageHeader
        eyebrow="Workspace / Overview"
        title="Overview"
        description={
          workspace
            ? `Triage recent failures across ${workspace.name} with root cause, signature, provenance, and confidence.`
            : 'Triage recent failures across your repositories with root cause, signature, provenance, and confidence.'
        }
        actions={
          <>
            <Button
              size="sm"
              variant="ghost"
              onClick={() => void repositoriesQuery.refetch()}
              loading={repositoriesQuery.isFetching}
            >
              <RefreshCw className="h-3.5 w-3.5" aria-hidden />
              Refresh
            </Button>
            <Button size="sm" variant="primary" onClick={() => navigate(ROUTES.investigations)}>
              <Search className="h-3.5 w-3.5" aria-hidden />
              Paste CI log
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

      {hasPartialData ? (
        <div className="mb-4" data-testid="partial-data-notice">
          <InlineNotice tone="warning" title="Workspace data is incomplete">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span>
                Some repository data could not be retrieved. Workspace metrics may be incomplete.
              </span>
              <Button
                size="sm"
                variant="secondary"
                loading={retryingIncomplete}
                onClick={retryIncompleteQueries}
              >
                Retry
              </Button>
            </div>
          </InlineNotice>
        </div>
      ) : null}

      <div className="mb-2 flex items-center gap-1.5 text-[11px] font-medium text-ink-muted">
        <span>Workspace health</span>
        <ContextualHelp
          title={CONTEXTUAL_HELP_COPY.workspaceHealth.title}
          body={CONTEXTUAL_HELP_COPY.workspaceHealth.body}
        />
      </div>

      <HealthHero
        summary={summary}
        windowDays={windowDays}
        strip={dayStrip}
        loading={dataState === 'loading' || loadingFeed}
        delta={failureDelta}
        dataState={dataState}
        sampledRepoCount={sampledRepos.length}
        totalRepoCount={repositories.length}
        respondedRepoCount={respondedRepoCount}
      />

      <MotionStaggerGroup className="mt-4 grid gap-3 sm:grid-cols-2 xl:grid-cols-4" aria-label="Workspace metrics">
        <MotionStaggerItem>
          <KpiTile
            testId="kpi-recent-failures"
            stagger={0}
            to={ROUTES.activity}
            label={`Recent failures (${windowDays}d)`}
            value={loadingFeed ? '…' : failureFeedUnavailable ? 'Unavailable' : recentFailures.length}
            tone={
              failureFeedUnavailable
                ? 'neutral'
                : recentFailures.length > 0
                  ? 'warning'
                  : 'success'
            }
            delta={
              loadingFeed || failureFeedUnavailable || failureFeedPartial
                ? undefined
                : failureDelta
            }
            spark={
              failureFeedUnavailable || failureFeedPartial
                ? undefined
                : dayStrip.map((point) => point.value)
            }
            hint={
              loadingFeed
                ? 'Loading failure feed'
                : failureFeedUnavailable
                  ? 'Repository failures could not be retrieved.'
                  : failureFeedPartial
                    ? `${respondedRepoCount} of ${sampledRepos.length} repository feeds responded · figures may be incomplete`
                    : `${activeRepositories} active of ${repositories.length} ${
                        repositories.length === 1 ? 'repository' : 'repositories'
                      }${sampledRepos.length < repositories.length ? ' · sampled' : ''}`
            }
          />
        </MotionStaggerItem>
        <MotionStaggerItem>
          <KpiTile
            testId="kpi-diagnosed-rate"
            stagger={1}
            to={ROUTES.diagnoses}
            label="Diagnosed rate"
            value={
              loadingFeed || diagnosesQuery.isLoading
                ? '…'
                : failureFeedUnavailable || failureFeedPartial || diagnosesUnavailable
                  ? 'Unavailable'
                  : diagnosedRate === null
                    ? 'n/a'
                    : diagnosedRate
            }
            suffix={
              !loadingFeed &&
              !diagnosesQuery.isLoading &&
              !failureFeedUnavailable &&
              !failureFeedPartial &&
              !diagnosesUnavailable &&
              typeof diagnosedRate === 'number'
                ? '%'
                : undefined
            }
            tone={
              diagnosedRate !== null && diagnosedRate < 100 && !failureFeedUnavailable && !failureFeedPartial
                ? 'warning'
                : 'neutral'
            }
            hint={
              loadingFeed || diagnosesQuery.isLoading
                ? 'Loading failure feed and diagnoses'
                : diagnosesUnavailable
                  ? 'Diagnosis history could not be retrieved.'
                  : failureFeedUnavailable || failureFeedPartial
                    ? 'Repository failure feed is incomplete, so no rate is reported.'
                    : diagnosedRate === null
                      ? 'No failures in this window.'
                      : `${matchedDiagnoses} of ${recentFailures.length} ${
                          recentFailures.length === 1 ? 'failure has' : 'failures have'
                        } a stored diagnosis`
            }
          />
        </MotionStaggerItem>
        <MotionStaggerItem>
          <KpiTile
            testId="kpi-flaky-signatures"
            stagger={2}
            to={ROUTES.trends}
            label="Flaky signatures detected"
            value={
              diagnosesQuery.isLoading
                ? '…'
                : diagnosesUnavailable
                  ? 'Unavailable'
                  : flakySignatureCount
            }
            tone={!diagnosesUnavailable && flakySignatureCount > 0 ? 'warning' : 'neutral'}
            hint={
              diagnosesQuery.isLoading
                ? 'Loading diagnoses'
                : diagnosesUnavailable
                  ? 'Diagnosis history could not be retrieved.'
                  : `${formatNumber(diagnoses.length)} stored ${
                      diagnoses.length === 1 ? 'diagnosis' : 'diagnoses'
                    } · score at or above 60`
            }
          />
        </MotionStaggerItem>
        <MotionStaggerItem>
          <KpiTile
            testId="kpi-sync-health"
            stagger={3}
            to={ROUTES.repositories}
            label="Repository sync health"
            value={
              syncStatusQuery.isLoading
                ? '…'
                : syncStatusQuery.isError
                  ? 'Unavailable'
                  : syncView.label
            }
            tone={syncStatusQuery.isError ? 'neutral' : syncView.tone}
            hint={
              syncStatusQuery.isLoading
                ? 'Loading sync state'
                : syncStatusQuery.isError
                  ? 'GitHub sync status could not be retrieved.'
                  : !failureFeedUnavailable && !failureFeedPartial && meanDuration !== null
                    ? `${syncLastLabel} · mean failed run ${formatDuration(meanDuration)}`
                    : syncLastLabel
            }
          />
        </MotionStaggerItem>
      </MotionStaggerGroup>

      <Card className="mt-4 overflow-hidden" data-tour="overview-triage">
        <CardHeader
          title="Failure triage"
          description={`Newest failures first with a root-cause one-liner, signature, provenance, and confidence. ${samplingNote}${
            failureFeedPartial ? ' Some repository feeds could not be retrieved.' : ''
          }`}
        />
        <div className="flex flex-wrap items-center gap-2 border-b border-hairline px-4 py-3">
          <SlidingPillGroup
            activeKey={flakyOnly ? 'flaky' : statusFilter}
            orientation="horizontal"
            className="inline-flex rounded-lg border border-hairline bg-inset/70 p-0.5"
          >
            <div role="group" aria-label="Quick failure filter" className="relative z-10 flex gap-0.5">
              {(
                [
                  { id: 'all', label: 'All' },
                  { id: 'failed', label: 'Failed' },
                  { id: 'passed', label: 'Passed' },
                  { id: 'flaky', label: 'Flaky' },
                ] as const
              ).map((pill) => {
                const active = pill.id === 'flaky' ? flakyOnly : !flakyOnly && statusFilter === pill.id;
                return (
                  <button
                    key={pill.id}
                    type="button"
                    aria-pressed={active}
                    onClick={() => {
                      if (pill.id === 'flaky') {
                        setFlakyOnly(true);
                        setStatusFilter('all');
                      } else {
                        setFlakyOnly(false);
                        setStatusFilter(pill.id);
                      }
                    }}
                    className={
                      'hp-press relative z-10 min-h-7 rounded-md px-2.5 text-xs font-medium ' +
                      (active ? 'text-[var(--hp-accent-fg)]' : 'text-ink-secondary hover:text-ink')
                    }
                  >
                    {pill.label}
                  </button>
                );
              })}
            </div>
          </SlidingPillGroup>
          <SearchInput
            value={search}
            onChange={(event) => setSearch(event.target.value)}
            placeholder="Filter repo, workflow, root cause or signature"
            aria-label="Search failures"
            className="min-w-[220px] flex-1"
          />
          <label className="sr-only" htmlFor="overview-repo-filter">
            Filter failures by repository
          </label>
          <Select
            id="overview-repo-filter"
            value={repoFilter}
            onChange={(event) => setRepoFilter(event.target.value)}
            className="h-8 w-full text-xs sm:w-48"
          >
            <option value="all">All repositories</option>
            {repoFilterOptions.map((name) => (
              <option key={name} value={name}>
                {name}
              </option>
            ))}
          </Select>
          <label className="sr-only" htmlFor="overview-status-filter">
            Filter failures by status
          </label>
          <Select
            id="overview-status-filter"
            value={statusFilter}
            onChange={(event) => setStatusFilter(event.target.value as 'all' | 'failed' | 'passed')}
            className="h-8 w-full text-xs sm:w-36"
          >
            <option value="all">All statuses</option>
            <option value="failed">Failed</option>
            <option value="passed">Passed</option>
          </Select>
          <button
            type="button"
            aria-pressed={flakyOnly}
            onClick={() => setFlakyOnly((current) => !current)}
            className={
              'inline-flex min-h-8 items-center rounded-md border px-3 text-xs font-medium transition-colors duration-fast ease-standard ' +
              (flakyOnly
                ? 'border-action bg-action text-action-contrast'
                : 'border-hairline bg-raised text-ink-secondary hover:bg-overlay hover:text-ink')
            }
          >
            Flaky only
          </button>
          {hasActiveFilters ? (
            <Button size="sm" variant="ghost" onClick={clearFilters}>
              Clear filters
            </Button>
          ) : null}
        </div>

        <DataTable<TriageRow>
          caption="Failure triage"
          columns={[
            {
              id: 'failure',
              header: 'Failure',
              cell: (row) => (
                <div className="min-w-0 max-w-[18rem]">
                  <p className="truncate font-medium text-ink">{row.repoFullName}</p>
                  <p className="truncate text-[11px] text-ink-muted">
                    {row.workflowName ?? 'Workflow'} / {row.jobName ?? 'job'}
                  </p>
                  <div className="mt-1 flex flex-wrap items-center gap-1.5 text-[11px] text-ink-muted">
                    <span>{formatRelativeTime(row.failedAt)}</span>
                    {row.prNumber ? <span className="font-mono">#{row.prNumber}</span> : null}
                    <span className="font-mono">{shortSha(row.commitSha)}</span>
                  </div>
                </div>
              ),
            },
            {
              id: 'root-cause',
              header: 'Root cause & signals',
              cell: (row) => {
                const provenance = resolveDiagnosisProvenance({
                  source: row.diagnosis?.source,
                  model: row.diagnosis?.llmModelUsed,
                });
                const confidence = describeConfidence(row.diagnosis?.confidence);
                const flaky = flakinessLabel(row.diagnosis?.flakinessScore ?? 0);
                return (
                  <div className="min-w-0 max-w-3xl">
                    <p className="line-clamp-2 text-xs leading-relaxed text-ink-secondary">
                      {row.diagnosis ? (
                        row.rootCause
                      ) : (
                        <>
                          <span className="mr-1 font-mono text-[10px] uppercase tracking-[0.08em] text-ink-muted">
                            Log excerpt
                          </span>
                          {row.rootCause}
                        </>
                      )}
                    </p>
                    <div className="mt-1.5 flex flex-wrap items-center gap-1.5">
                      {row.diagnosis?.signatureHash ? (
                        <Badge tone="neutral" mono>
                          {shortSha(row.diagnosis.signatureHash, 14)}
                        </Badge>
                      ) : null}
                      {row.diagnosis ? (
                        <Badge tone={flaky.tone === 'danger' ? 'danger' : flaky.tone === 'warning' ? 'warning' : 'neutral'}>
                          {flaky.label} · flaky {row.diagnosis.flakinessScore}%
                        </Badge>
                      ) : (
                        <Badge tone="neutral">No diagnosis yet</Badge>
                      )}
                      {row.diagnosis ? (
                        <Badge tone={provenance.tone}>{provenance.label}</Badge>
                      ) : null}
                      {confidence.percent !== null ? (
                        <Badge tone="info">{confidence.display}</Badge>
                      ) : null}
                      {row.exitCode !== 0 ? <Badge tone="danger">Failed</Badge> : <Badge tone="success">Passed</Badge>}
                    </div>
                  </div>
                );
              },
            },
            {
              id: 'open',
              header: '',
              className: 'text-right',
              cell: () => (
                <span className="inline-flex items-center gap-1 whitespace-nowrap text-xs font-medium text-accent">
                  Inspect
                  <ArrowUpRight
                    className="h-3.5 w-3.5 transition-transform duration-150 group-hover:translate-x-0.5 group-hover:-translate-y-0.5"
                    aria-hidden
                  />
                </span>
              ),
            },
          ]}
          rows={filteredRows}
          rowKey={(row) => row.id}
          loading={loadingFeed}
          onRowClick={(row) => navigate(ROUTES.failure(row.id))}
          rowAriaLabel={(row) => `Inspect failure ${row.id}`}
          empty={
            failureFeedUnavailable ? (
              <EmptyState
                title="Repository failures unavailable"
                description="Failure feeds for your repositories could not be retrieved. Missing data is not shown as zero failures."
                action={
                  <Button size="sm" variant="secondary" onClick={retryIncompleteQueries}>
                    Retry
                  </Button>
                }
              />
            ) : failureFeedPartial && triageRows.length === 0 ? (
              <EmptyState
                title="No failures retrieved from responding repositories"
                description={`${unavailableRepoIds.size} of ${sampledRepos.length} repository feeds could not be retrieved. Missing repositories are not counted as zero failures.`}
                action={
                  <Button size="sm" variant="secondary" onClick={retryIncompleteQueries}>
                    Retry
                  </Button>
                }
              />
            ) : triageRows.length === 0 ? (
              <EmptyState
                icon={<HopperEmptyMark />}
                title="No failures recorded yet"
                description="Connect and sync a GitHub repository, or paste a CI log to try diagnosis now without GitHub setup."
                action={
                  <div className="flex flex-wrap items-center justify-center gap-2">
                    <Button
                      size="sm"
                      variant="primary"
                      loading={retrySyncMutation.isPending}
                      onClick={() => retrySyncMutation.mutate()}
                    >
                      <RefreshCw className="h-3.5 w-3.5" aria-hidden />
                      Sync Repositories
                    </Button>
                    <Button
                      size="sm"
                      variant="secondary"
                      onClick={() => navigate(ROUTES.investigations)}
                    >
                      <Terminal className="h-3.5 w-3.5" aria-hidden />
                      Paste a CI Log to Test Now
                    </Button>
                  </div>
                }
              />
            ) : (
              <EmptyState
                title="No failures match these filters"
                description="Widen the repository/status filter or clear the search."
                action={
                  <Button size="sm" variant="secondary" onClick={clearFilters}>
                    Clear filters
                  </Button>
                }
              />
            )
          }
        />
      </Card>

      <div className="mt-4 grid gap-4 lg:grid-cols-12" data-tour="overview-trends">
        <Card variant="elevated" className="lg:col-span-7">
          <CardHeader
            title={`Failure activity (${windowDays} days)`}
            description={`Recorded workflow failures over the selected window. ${samplingNote}${
              failureFeedPartial ? ' Some repository feeds are missing from this chart.' : ''
            }`}
            actions={
              <SlidingPillGroup
                activeKey={String(windowDays)}
                orientation="horizontal"
                className="overflow-hidden rounded-md border border-hairline bg-inset/70 p-0.5"
              >
                <div role="group" aria-label="Time window" className="relative z-10 flex gap-0.5">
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
                        'hp-press relative z-10 min-h-7 rounded-[3px] px-3 text-xs font-medium ' +
                        (windowDays === option.days
                          ? 'text-[var(--hp-accent-fg)]'
                          : 'text-ink-secondary hover:text-ink')
                      }
                    >
                      {option.label}
                    </button>
                  ))}
                </div>
              </SlidingPillGroup>
            }
          />
          {loadingFeed ? (
            <Skeleton className="mx-5 mb-5 h-40" />
          ) : failureFeedUnavailable ? (
            <EmptyState
              title="Failure activity unavailable"
              description="Repository failure feeds could not be retrieved, so no activity chart can be shown."
              action={
                <Button size="sm" variant="secondary" onClick={retryIncompleteQueries}>
                  Retry
                </Button>
              }
            />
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
              segments={diagnosesUnavailable ? [] : categorySegments}
              emptyMessage={
                diagnosesUnavailable
                  ? 'Diagnosis history could not be retrieved, so no category mix is shown.'
                  : 'No diagnoses stored yet, so no mix can be derived.'
              }
            />
          )}
        </Card>
      </div>

      <div className="mt-4 grid gap-4 lg:grid-cols-12">
        <TopSignaturesCard
          rows={signatureRows}
          loading={diagnosesQuery.isLoading}
          unavailable={diagnosesUnavailable}
          className="lg:col-span-7"
        />
        <RepoPulseCard
          rows={repoRows}
          windowDays={windowDays}
          note={samplingNote}
          loading={loadingFeed}
          className="lg:col-span-5"
        />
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
