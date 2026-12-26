import React, { useEffect, useMemo, useState } from 'react';
import { Link, useParams, useSearchParams } from 'react-router-dom';
import { useWorkspace } from '../workspace/WorkspaceProvider';
import {
  classifySyncError,
  useGitHubSyncStatusQuery,
  useRepoFailuresQuery,
  useRepositoriesQuery,
  useSyncGitHubMutation,
} from '../../api/hooks';
import { useToast } from '../../components/ui/feedback';
import {
  Badge,
  Button,
  Card,
  CardHeader,
  CopyButton,
  EmptyState,
  ErrorState,
  PageHeader,
  SearchInput,
  Select,
  Skeleton,
  StatusDot,
} from '../../components/ui/primitives';
import { DataTable, Pagination } from '../../components/ui/DataTable';
import { LogViewer } from '../../components/ui/LogViewer';
import { ExecutionTimeline } from '../../components/ui/ExecutionTimeline';
import { filterFailures, pageCount, paginate, type TimeRange } from '../../lib/filters';
import { formatDuration, formatRelativeTime, shortSha } from '../../lib/format';
import { parseEnumParam, parsePositivePage, patchSearchParams } from '../../lib/url-state';
import { useDebouncedValue } from '../../hooks/useDebouncedValue';
import { ROUTES } from '../../lib/routes';
import { describeRouteError } from '../../lib/api-errors';
import { describeSyncHealth } from '../../lib/sync-health';
import type { WorkflowFailure } from '../../api/schema';
import { ArrowLeft, ExternalLink, GitCommit, GitPullRequest, RefreshCw } from 'lucide-react';

const PAGE_SIZE = 10;
const REPO_DETAIL_URL_DEFAULTS = { range: '30d', branch: 'all', q: '', page: 1 } as const;

const RepositoryDetailPage: React.FC = () => {
  const { repositoryId } = useParams<{ repositoryId: string }>();
  const [searchParams, setSearchParams] = useSearchParams();
  const { workspaceId } = useWorkspace();
  const repositoriesQuery = useRepositoriesQuery(workspaceId);
  const failuresQuery = useRepoFailuresQuery(repositoryId ?? null);
  const syncStatusQuery = useGitHubSyncStatusQuery(workspaceId);
  const syncState = syncStatusQuery.data?.sync;
  const syncView = describeSyncHealth(syncState?.status, true);
  const syncActive = syncState?.status === 'queued' || syncState?.status === 'syncing';
  const toast = useToast();
  const baseSyncMutation = useSyncGitHubMutation(workspaceId);
  const syncMutation = {
    isPending: baseSyncMutation.isPending,
    mutate: () =>
      baseSyncMutation.mutate(undefined, {
        onSuccess: () => {
          toast.push({
            tone: 'neutral',
            title: 'GitHub sync queued',
            description: 'Repository discovery is running in the background.',
          });
        },
        onError: (error) => {
          const classified = classifySyncError(error);
          if (classified.kind === 'already_active') {
            toast.push({ tone: 'neutral', title: 'Sync already running', description: 'Wait for the active sync to finish.' });
          } else if (classified.kind === 'reauth_required') {
            toast.push({ tone: 'warning', title: 'Reconnect GitHub required', description: 'Reconnect GitHub to resume repository sync.' });
          } else {
            toast.push({ tone: 'danger', title: 'GitHub sync could not start', description: classified.message });
          }
        },
      }),
  };

  const range = parseEnumParam(
    searchParams.get('range'),
    ['24h', '7d', '30d', 'all'] as const,
    '30d'
  ) as TimeRange;
  const branch = parseEnumParam(
    searchParams.get('branch'),
    ['all', 'default', 'pull_request'] as const,
    'all'
  );
  const query = searchParams.get('q') ?? '';
  const [searchDraft, setSearchDraft] = useState(query);
  const debouncedSearch = useDebouncedValue(searchDraft);

  useEffect(() => {
    setSearchDraft(query);
  }, [query]);

  useEffect(() => {
    if (debouncedSearch === query) return;
    setSearchParams(
      patchSearchParams(searchParams, { q: debouncedSearch, page: 1 }, REPO_DETAIL_URL_DEFAULTS),
      { replace: true }
    );
  }, [debouncedSearch, query, searchParams, setSearchParams]);

  const page = parsePositivePage(searchParams.get('page'));
  const [selected, setSelected] = useState<WorkflowFailure | null>(null);

  const repository = repositoriesQuery.data?.repositories.find((item) => item.id === repositoryId);

  const failures = failuresQuery.data?.failures ?? [];
  const filtered = useMemo(
    () => filterFailures(failures, { query, branch, range }),
    [failures, query, branch, range]
  );
  const totalPages = pageCount(filtered.length, PAGE_SIZE);
  const visible = paginate(filtered, Math.min(page, totalPages), PAGE_SIZE);

  const runUrl = (failure: WorkflowFailure) =>
    repository
      ? `https://github.com/${repository.full_name}/actions/runs/${failure.githubRunId}`
      : null;

  if (failuresQuery.isError) {
    const copy = describeRouteError(failuresQuery.error, 'repository', 'repositories');
    return (
      <>
        <PageHeader
          eyebrow="Repository"
          title={copy.title}
          breadcrumbs={
            <Link to={ROUTES.repositories} className="hover:text-ink">
              Repositories
            </Link>
          }
        />
        <ErrorState
          title={copy.title}
          message={copy.message}
          onRetry={copy.kind === 'invalid' ? undefined : () => void failuresQuery.refetch()}
        />
        <div className="mt-4">
          <Link to={ROUTES.repositories} className="text-xs text-accent hover:underline">
            Back to repositories
          </Link>
        </div>
      </>
    );
  }

  return (
    <>
      <PageHeader
        eyebrow="Repository"
        title={repository?.full_name ?? 'Repository'}
        description={
          repository
            ? `Default branch ${repository.default_branch} · ${repository.is_active ? 'active' : 'inactive'}`
            : 'Repository details'
        }
        breadcrumbs={
          <Link to={ROUTES.repositories} className="inline-flex items-center gap-1 hover:text-ink">
            <ArrowLeft className="h-3 w-3" aria-hidden />
            All repositories
          </Link>
        }
        actions={
          repository ? (
            <>
              <Badge tone="neutral">
                <span
                  aria-hidden
                  className={
                    'inline-block h-1.5 w-1.5 ' +
                    (repository.is_active ? 'bg-lh-moss' : 'bg-ink-muted')
                  }
                />
                {repository.is_active ? 'Active' : 'Inactive'}
              </Badge>
              <span data-testid="repo-sync-health" className="inline-flex items-center gap-1.5">
                <StatusDot tone={syncView.tone} pulse={syncActive} />
                <Badge key={syncView.label} tone={syncView.tone} className="hp-icon-pop">
                  {syncView.label}
                </Badge>
              </span>
              {syncState?.status === 'reauth_required' ? (
                <Link
                  to={ROUTES.login}
                  className="hp-press inline-flex h-8 items-center gap-1.5 rounded-md border border-danger/40 bg-danger/10 px-3 text-xs font-medium text-ink hover:bg-danger/15"
                >
                  <RefreshCw className="h-3 w-3" aria-hidden />
                  Reconnect GitHub
                </Link>
              ) : (
                <Button
                  size="sm"
                  variant="secondary"
                  loading={syncMutation.isPending || syncActive}
                  disabled={syncActive}
                  onClick={() => syncMutation.mutate()}
                >
                  <RefreshCw className="h-3 w-3" aria-hidden />
                  {syncActive ? 'Syncing…' : 'Sync now'}
                </Button>
              )}
              <Button size="sm" variant="ghost" onClick={() => void failuresQuery.refetch()} loading={failuresQuery.isFetching}>
                Refresh
              </Button>
            </>
          ) : null
        }
      />

      {!repository && repositoriesQuery.isLoading ? (
        <Skeleton className="h-40 w-full" />
      ) : !repository ? (
        <Card>
          <EmptyState
            title="Repository not found in this workspace"
            description="It may belong to another workspace, or access may have been revoked. Open the repository list to see what you can reach."
            action={
              <Link to={ROUTES.repositories} className="text-xs text-accent hover:underline">
                Back to repositories
              </Link>
            }
          />
        </Card>
      ) : (
        <div className="grid gap-4 xl:grid-cols-[1.5fr_1fr]">
          <Card>
            <CardHeader
              title="Failure history"
              description={`${filtered.length} matching of ${failures.length} recorded failures`}
              actions={
                <>
                  <label className="sr-only" htmlFor="range">
                    Time range
                  </label>
                  <Select
                    id="range"
                    value={range}
                    onChange={(event) => {
                      setSearchParams(
                        patchSearchParams(
                          searchParams,
                          { range: event.target.value, page: 1 },
                          REPO_DETAIL_URL_DEFAULTS
                        )
                      );
                    }}
                    className="h-8 w-28 text-[11px]"
                  >
                    <option value="24h">Last 24h</option>
                    <option value="7d">Last 7 days</option>
                    <option value="30d">Last 30 days</option>
                    <option value="all">All time</option>
                  </Select>
                  <label className="sr-only" htmlFor="branch">
                    Branch filter
                  </label>
                  <Select
                    id="branch"
                    value={branch}
                    onChange={(event) => {
                      setSearchParams(
                        patchSearchParams(
                          searchParams,
                          { branch: event.target.value, page: 1 },
                          REPO_DETAIL_URL_DEFAULTS
                        )
                      );
                    }}
                    className="h-8 w-32 text-[11px]"
                  >
                    <option value="all">All branches</option>
                    <option value="default">Default branch</option>
                    <option value="pull_request">Pull requests</option>
                  </Select>
                </>
              }
            />

            <div className="px-4 pb-3">
              <label className="sr-only" htmlFor="failure-search">
                Search failures
              </label>
              <SearchInput
                id="failure-search"
                value={searchDraft}
                onChange={(event) => setSearchDraft(event.target.value)}
                placeholder="Search commit, branch, workflow, job or PR number"
                className="w-full"
              />
            </div>

            <DataTable<WorkflowFailure>
              caption="Repository failure history"
              columns={[
                {
                  id: 'job',
                  header: 'Workflow / job',
                  cell: (failure) => (
                    <div className="min-w-0">
                      <p className="truncate text-ink-secondary">{failure.workflowName ?? 'Workflow'}</p>
                      <p className="truncate text-[11px] text-ink-muted">
                        {failure.jobName ?? 'job'}
                        {failure.failedStepName ? ` · ${failure.failedStepName}` : ''}
                      </p>
                    </div>
                  ),
                },
                {
                  id: 'commit',
                  header: 'Commit',
                  hideOnMobile: true,
                  cell: (failure) => (
                    <div className="flex items-center gap-1.5 font-mono">
                      <GitCommit className="h-3 w-3 text-ink-muted" aria-hidden />
                      <span className="text-ink">{shortSha(failure.commitSha)}</span>
                      {failure.prNumber ? (
                        <span className="flex items-center gap-0.5 text-[11px] text-ink-muted">
                          <GitPullRequest className="h-3 w-3" aria-hidden />#{failure.prNumber}
                        </span>
                      ) : null}
                    </div>
                  ),
                },
                {
                  id: 'branch',
                  header: 'Branch',
                  hideOnMobile: true,
                  cell: (failure) => <span className="font-mono text-[11px] text-ink-muted">{failure.branch}</span>,
                },
                {
                  id: 'duration',
                  header: 'Duration',
                  hideOnMobile: true,
                  cell: (failure) => (
                    <span className="font-mono text-ink-secondary">{formatDuration(failure.durationMs)}</span>
                  ),
                },
                {
                  id: 'when',
                  header: 'When',
                  className: 'text-right',
                  cell: (failure) => (
                    <span className="whitespace-nowrap text-ink-muted">{formatRelativeTime(failure.failedAt)}</span>
                  ),
                },
              ]}
              rows={visible}
              rowKey={(failure) => failure.id}
              loading={failuresQuery.isLoading}
              onRowClick={(failure) => setSelected(failure)}
              rowAriaLabel={(failure) => `Inspect failure ${failure.id}`}
              empty={
                <EmptyState
                  title={failures.length === 0 ? 'No failures recorded' : 'No failures match these filters'}
                  description={
                    failures.length === 0
                      ? 'This repository has no stored failures. A completed failing workflow is required.'
                      : 'Widen the time range or clear the search.'
                  }
                />
              }
            />
            <Pagination
              page={Math.min(page, totalPages)}
              totalPages={totalPages}
              totalItems={filtered.length}
              pageSize={PAGE_SIZE}
              onPageChange={(nextPage) =>
                setSearchParams(
                  patchSearchParams(searchParams, { page: nextPage }, REPO_DETAIL_URL_DEFAULTS)
                )
              }
            />
          </Card>

          <Card className="h-fit">
            <CardHeader
              title={selected ? 'Failure detail' : 'Select a failure'}
              description={
                selected
                  ? `${selected.workflowName ?? 'Workflow'} · ${selected.jobName ?? 'job'}`
                  : 'Choose a row to inspect the scrubbed log excerpt.'
              }
            />
            {selected ? (
              <div className="space-y-3 px-5 pb-5">
                <dl className="grid grid-cols-2 gap-2 text-[11px]">
                  {[
                    ['Branch', selected.branch],
                    ['Commit', shortSha(selected.commitSha, 12)],
                    ['Exit code', selected.exitCode ?? '—'],
                    ['Duration', formatDuration(selected.durationMs)],
                    ['Actor', selected.actorLogin ?? '—'],
                    ['Run id', String(selected.githubRunId)],
                  ].map(([label, value]) => (
                    <div key={label}>
                      <dt className="text-ink-muted">{label}</dt>
                      <dd className="truncate font-mono text-ink-secondary">{String(value)}</dd>
                    </div>
                  ))}
                </dl>

                <div className="flex flex-wrap gap-2">
                  <CopyButton value={selected.commitSha} label="Copy SHA" />
                  <Link
                    to={ROUTES.failure(selected.id)}
                    className="inline-flex h-7 items-center gap-1 rounded-md border border-hairline px-2 text-xs text-ink transition-colors hover:bg-overlay"
                  >
                    Open full failure
                  </Link>
                  {runUrl(selected) ? (
                    <a
                      href={runUrl(selected)!}
                      target="_blank"
                      rel="noreferrer noopener"
                      className="inline-flex h-7 items-center gap-1 rounded-md px-2 text-xs text-accent hover:bg-overlay"
                    >
                      <ExternalLink className="h-3 w-3" aria-hidden />
                      Open run on GitHub
                    </a>
                  ) : null}
                </div>

                <ExecutionTimeline
                  failedAt={selected.failedAt}
                  commitSha={selected.commitSha}
                  exitCode={selected.exitCode}
                  durationMs={selected.durationMs}
                  snippet={selected.sanitizedLogSnippet}
                  hasDiagnosis={false}
                  prNumber={selected.prNumber}
                />

                <LogViewer
                  content={selected.sanitizedLogSnippet}
                  terminalTitle={`${selected.workflowName ?? 'workflow'} · ${selected.jobName ?? 'job'}`}
                  maxHeight="18rem"
                />
                <p className="text-[11px] text-ink-muted">
                  This excerpt is the scrubbed copy stored by Hopper, not the full raw log.
                </p>
              </div>
            ) : (
              <EmptyState
                title="Nothing selected"
                description="The scrubber stores a truncated, secret-free excerpt of each failed job."
              />
            )}
          </Card>
        </div>
      )}
    </>
  );
};

export default RepositoryDetailPage;
