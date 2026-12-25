import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { parseEnumParam, parsePositivePage, patchSearchParams } from '../../lib/url-state';
import { useDebouncedValue } from '../../hooks/useDebouncedValue';
import { useMutation, useQueries, useQueryClient } from '@tanstack/react-query';
import { useWorkspace } from '../workspace/WorkspaceProvider';
import { useOnboarding } from '../onboarding/OnboardingProvider';
import { GUIDANCE_IDS } from '../onboarding/tourDefinitions';
import { ContextualGuideBanner } from '../onboarding/ContextualGuideBanner';
import { useGitHubSyncStatusQuery, useRepositoriesQuery, queryKeys } from '../../api/hooks';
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
  StatusDot,
} from '../../components/ui/primitives';
import { DataTable, Pagination, SortHeader } from '../../components/ui/DataTable';
import { useToast } from '../../components/ui/feedback';
import { pageCount, paginate } from '../../lib/filters';
import { ROUTES } from '../../lib/routes';
import { describeApiFailure } from '../../lib/api-errors';
import { formatDate, formatRelativeTime } from '../../lib/format';
import { describeSyncHealth } from '../../lib/sync-health';
import type { Repository } from '../../api/schema';
import { GitBranch, GitFork, Link2, RefreshCw } from 'lucide-react';

const PAGE_SIZE = 12;

const SORT_KEYS = ['name', 'branch', 'state', 'added'] as const;
type SortKey = (typeof SORT_KEYS)[number];
const SORT_DIRS = ['asc', 'desc'] as const;
type SortState = { key: SortKey; dir: 'asc' | 'desc' };

const REPO_URL_DEFAULTS = { q: '', sort: 'name', dir: 'asc', page: 1 } as const;

const RepositoriesPage: React.FC = () => {
  const queryClient = useQueryClient();
  const toast = useToast();
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();
  const { workspaceId, workspace, workspaces, setWorkspaceId, errorMessage, refetch } = useWorkspace();
  const repositoriesQuery = useRepositoriesQuery(workspaceId);
  const syncStatusQuery = useGitHubSyncStatusQuery(workspaceId);
  const syncState = syncStatusQuery.data?.sync;
  const repositories = repositoriesQuery.data?.repositories ?? [];

  const query = searchParams.get('q') ?? '';
  const [searchDraft, setSearchDraft] = useState(query);
  const debouncedSearch = useDebouncedValue(searchDraft);

  useEffect(() => {
    setSearchDraft(query);
  }, [query]);

  useEffect(() => {
    if (debouncedSearch === query) return;
    setSearchParams(
      patchSearchParams(searchParams, { q: debouncedSearch, page: 1 }, REPO_URL_DEFAULTS),
      { replace: true }
    );
  }, [debouncedSearch, query, searchParams, setSearchParams]);

  const sort: SortState = {
    key: parseEnumParam(searchParams.get('sort'), SORT_KEYS, 'name'),
    dir: parseEnumParam(searchParams.get('dir'), SORT_DIRS, 'asc'),
  };
  const page = parsePositivePage(searchParams.get('page'));
  const [linkTarget, setLinkTarget] = useState<Record<string, string>>({});
  const { recordMilestone } = useOnboarding();

  const prevWorkspaceRef = useRef(workspaceId);
  useEffect(() => {
    if (prevWorkspaceRef.current && workspaceId && prevWorkspaceRef.current !== workspaceId) {
      setSearchParams(
        patchSearchParams(searchParams, { q: '', sort: 'name', dir: 'asc', page: 1 }, REPO_URL_DEFAULTS),
        { replace: true }
      );
      setLinkTarget({});
    }
    prevWorkspaceRef.current = workspaceId;
  }, [workspaceId, searchParams, setSearchParams]);

  useEffect(() => {
    if (repositories.length > 0) {
      recordMilestone(GUIDANCE_IDS.visitedRepos);
    }
  }, [repositories.length, recordMilestone]);

  const linkMutation = useMutation({
    mutationFn: ({ repoId, targetWorkspaceId }: { repoId: string; targetWorkspaceId: string }) =>
      api.linkRepositoryToWorkspace(repoId, targetWorkspaceId),
    onSuccess: (_result, variables) => {
      void queryClient.invalidateQueries({ queryKey: queryKeys.repositories(workspaceId) });
      const target = workspaces.find((item) => item.id === variables.targetWorkspaceId);
      toast.push({
        tone: 'success',
        title: 'Repository linked',
        description: target ? `Now scoped to ${target.name}.` : 'Repository scope updated.',
      });
    },
    onError: (error: Error) => {
      toast.push({
        tone: 'danger',
        title: 'Could not link the repository',
        description: error.message,
      });
    },
  });

  const prevSyncStatusRef = useRef<string | undefined>(undefined);
  useEffect(() => {
    if (
      (prevSyncStatusRef.current === 'queued' || prevSyncStatusRef.current === 'syncing') &&
      syncState?.status === 'completed'
    ) {
      void queryClient.invalidateQueries({ queryKey: queryKeys.repositories(workspaceId) });
      void queryClient.invalidateQueries({ queryKey: queryKeys.workspaces(null) });
      toast.push({
        tone: 'success',
        title: 'GitHub Sync Complete',
        description: `Synced ${syncState.organizationsSynced} organizations and ${syncState.repositoriesSynced} repositories.`,
      });
    }
    prevSyncStatusRef.current = syncState?.status;
  }, [
    syncState?.status,
    syncState?.organizationsSynced,
    syncState?.repositoriesSynced,
    queryClient,
    workspaceId,
    toast,
  ]);

  const syncMutation = useMutation({
    mutationFn: () => api.syncGitHub({ workspaceId: workspaceId ?? undefined }),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: queryKeys.githubSyncStatus(workspaceId) });
      void queryClient.invalidateQueries({ queryKey: queryKeys.repositories(workspaceId) });
      toast.push({
        tone: 'neutral',
        title: 'GitHub sync queued',
        description: 'Repository discovery is running in the background. The list updates automatically.',
      });
    },
    onError: (error: Error) => {
      void queryClient.invalidateQueries({ queryKey: queryKeys.githubSyncStatus(workspaceId) });
      const code = error instanceof ApiError ? error.code : undefined;
      if (code === 'SYNC_ALREADY_ACTIVE') {
        toast.push({
          tone: 'neutral',
          title: 'Sync already running',
          description: 'Repository discovery is active. Wait for the current sync to finish.',
        });
        return;
      }
      if (code === 'SYNC_REAUTH_REQUIRED') {
        toast.push({
          tone: 'warning',
          title: 'Reconnect GitHub required',
          description: 'Your GitHub authorization expired. Use Reconnect GitHub to resume sync.',
        });
        return;
      }
      toast.push({
        tone: 'danger',
        title: 'GitHub sync could not start',
        description: error.message,
      });
    },
  });

  const syncActive = syncMutation.isPending || syncState?.status === 'queued' || syncState?.status === 'syncing';
  const syncView = describeSyncHealth(syncState?.status, repositories.length > 0);
  const syncTimeLabel = syncState?.completedAt
    ? `Last synced ${formatRelativeTime(syncState.completedAt)}`
    : syncState?.updatedAt
      ? `Updated ${formatRelativeTime(syncState.updatedAt)}`
      : 'No sync timestamp reported';

  const filtered = useMemo(
    () =>
      repositories.filter((repository) =>
        repository.full_name.toLowerCase().includes(query.trim().toLowerCase())
      ),
    [repositories, query]
  );

  const sorted = useMemo(() => {
    const direction = sort.dir === 'asc' ? 1 : -1;
    return [...filtered].sort((a, b) => {
      switch (sort.key) {
        case 'branch':
          return a.default_branch.localeCompare(b.default_branch) * direction;
        case 'state':
          return (Number(a.is_active) - Number(b.is_active)) * direction;
        case 'added':
          return (
            (new Date(a.created_at ?? 0).getTime() - new Date(b.created_at ?? 0).getTime()) * direction
          );
        case 'name':
        default:
          return a.full_name.localeCompare(b.full_name) * direction;
      }
    });
  }, [filtered, sort]);

  const totalPages = pageCount(sorted.length, PAGE_SIZE);
  const visible = paginate(sorted, Math.min(page, totalPages), PAGE_SIZE);

  const reposNeedingFailureFetch = visible.filter((repository) => typeof repository.failure_count !== 'number');
  const failureQueries = useQueries({
    queries: reposNeedingFailureFetch.map((repository) => ({
      queryKey: queryKeys.repoFailures(repository.id),
      queryFn: () => api.getRepositoryFailures(repository.id),
      staleTime: 30_000,
      retry: 1,
    })),
  });
  const fetchedFailureCountById = new Map(
    reposNeedingFailureFetch.map((repository, index) => [
      repository.id,
      failureQueries[index]?.data?.failures.length ?? null,
    ])
  );
  const failureCountById = new Map(
    visible.map((repository) => [
      repository.id,
      typeof repository.failure_count === 'number'
        ? repository.failure_count
        : fetchedFailureCountById.get(repository.id) ?? null,
    ])
  );

  const toggleSort = (key: SortKey) => {
    const nextSort: SortState =
      sort.key === key
        ? { key, dir: sort.dir === 'asc' ? 'desc' : 'asc' }
        : { key, dir: key === 'added' ? 'desc' : 'asc' };
    setSearchParams(
      patchSearchParams(searchParams, { sort: nextSort.key, dir: nextSort.dir, page: 1 }, REPO_URL_DEFAULTS)
    );
  };

  const sortDirection = (key: SortKey) =>
    sort.key === key ? (sort.dir === 'asc' ? 'ascending' : 'descending') : undefined;

  const inCurrentWorkspace = (repository: Repository) => repository.workspace_id === workspaceId;

  if (repositoriesQuery.isError) {
    const unauthorized = repositoriesQuery.error instanceof ApiError && repositoriesQuery.error.isUnauthorized;
    return (
      <>
        <PageHeader eyebrow="GitHub sync" title="Repositories" />
        <ErrorState
          title={unauthorized ? 'Access denied' : 'Could not load repositories'}
          message={errorMessage ?? describeApiFailure(repositoriesQuery.error, 'Could not load repositories.')}
          onRetry={refetch}
        />
      </>
    );
  }

  return (
    <>
      <PageHeader
        eyebrow="GitHub sync"
        title="Repositories"
        description="Repositories visible in the active workspace, with connection state and branch defaults."
        actions={
          <div className="flex flex-wrap items-center gap-2">
            {syncState?.status === 'reauth_required' ? (
              <Link
                to={ROUTES.login}
                data-tour="repo-sync-button"
                className="hp-press inline-flex h-8 items-center gap-1.5 rounded-md border border-danger/40 bg-danger/10 px-3 text-xs font-medium text-ink hover:bg-danger/15"
              >
                <RefreshCw className="h-3 w-3" aria-hidden />
                Reconnect GitHub
              </Link>
            ) : (
              <Button
                size="sm"
                variant="secondary"
                data-tour="repo-sync-button"
                onClick={() => syncMutation.mutate()}
                loading={syncActive}
                disabled={syncActive}
                className="inline-flex items-center gap-1.5"
              >
                {!syncActive ? <RefreshCw className="h-3 w-3" aria-hidden /> : null}
                {syncActive ? 'Syncing…' : 'Sync with GitHub'}
              </Button>
            )}
            <Button size="sm" variant="ghost" onClick={() => void repositoriesQuery.refetch()} loading={repositoriesQuery.isFetching}>
              Refresh
            </Button>
          </div>
        }
      />

      <ContextualGuideBanner
        guidanceId={GUIDANCE_IDS.guideRepositories}
        title="Synchronizing GitHub repositories"
        body="Click Sync with GitHub to refresh organizations and repositories accessible to your account, then link repositories to the active workspace."
      />

      {syncState?.status === 'queued' || syncState?.status === 'syncing' ? (
        <div className="mb-4" data-testid="background-sync-banner">
          <InlineNotice tone="info" title="Synchronizing GitHub repositories">
            Background repository discovery is running via the durable queue. The list updates automatically when sync completes.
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
                  loading={syncMutation.isPending}
                  onClick={() => syncMutation.mutate()}
                >
                  Retry sync
                </Button>
              ) : null}
            </div>
          </InlineNotice>
        </div>
      ) : null}

      <Card data-tour="repository-list" className="relative overflow-hidden">
        {syncMutation.isPending ? (
          <div
            role="status"
            aria-label="Synchronizing repositories with GitHub"
            className="h-0.5 w-full overflow-hidden bg-inset"
          >
            <div className="animate-indeterminate h-full w-1/2 bg-accent" />
          </div>
        ) : null}
        <CardHeader
          title={
            filtered.length !== repositories.length
              ? `${filtered.length} of ${repositories.length} repositories`
              : `${repositories.length} ${repositories.length === 1 ? 'repository' : 'repositories'}`
          }
          description={
            workspace
              ? `Synced into ${workspace.name}. Search, sort and open any repository; access is enforced by the API.`
              : 'Search, sort and open any repository. Access is enforced by the API.'
          }
          actions={
            <SearchInput
              value={searchDraft}
              onChange={(event) => setSearchDraft(event.target.value)}
              placeholder="Search owner or repository"
              aria-label="Filter repositories"
              className="w-full sm:w-64"
            />
          }
        />

        <div className="flex flex-wrap items-center gap-2 border-b border-hairline bg-inset/35 px-4 py-2.5 text-[11px] text-ink-muted">
          <span data-testid="repo-sync-health" className="inline-flex items-center gap-1.5">
            <StatusDot tone={syncView.tone} pulse={syncActive} />
            <Badge key={syncView.label} tone={syncView.tone} className="hp-icon-pop">
              {syncView.label}
            </Badge>
          </span>
          <span>{syncTimeLabel}</span>
          <span className="text-ink-faint">·</span>
          <span>
            {syncState?.status === 'syncing'
              ? 'Repository discovery is running; this table refreshes on completion.'
              : syncState?.status === 'queued'
                ? 'Waiting for the background worker; this table refreshes on completion.'
                : syncActive
                  ? 'Repository discovery is starting; this table refreshes on completion.'
                  : syncView.detail}
          </span>
        </div>

        <DataTable<Repository>
          caption="Repositories in this workspace"
          columns={[
            {
              id: 'name',
              header: (
                <SortHeader
                  label="Repository"
                  direction={sortDirection('name')}
                  onToggle={() => toggleSort('name')}
                />
              ),
              sortDirection: sortDirection('name'),
              cell: (repository) => {
                const [owner, name] = repository.full_name.split('/');
                return (
                  <div className="flex items-center gap-2">
                    <GitBranch className="h-3.5 w-3.5 shrink-0 text-ink-muted" aria-hidden />
                    <div className="min-w-0">
                      <p className="truncate font-medium text-ink">{name ?? repository.full_name}</p>
                      <p className="truncate text-[11px] text-ink-muted">{owner ?? '—'}</p>
                    </div>
                  </div>
                );
              },
            },
            {
              id: 'branch',
              header: (
                <SortHeader
                  label="Default branch"
                  direction={sortDirection('branch')}
                  onToggle={() => toggleSort('branch')}
                />
              ),
              sortDirection: sortDirection('branch'),
              hideOnMobile: true,
              cell: (repository) => (
                <span className="font-mono text-ink-secondary">{repository.default_branch}</span>
              ),
            },
            {
              id: 'failures',
              header: 'Failures',
              hideOnMobile: true,
              cell: (repository) => {
                const count = failureCountById.get(repository.id);
                return (
                  <span className="font-mono tabular-nums text-ink-secondary">
                    {count === null || count === undefined ? '—' : count}
                  </span>
                );
              },
            },
            {
              id: 'sync',
              header: 'Sync health',
              hideOnMobile: true,
              cell: () => (
                <div className="flex flex-col gap-0.5">
                  <Badge tone={syncView.tone}>{syncView.label}</Badge>
                  <span className="text-[10px] text-ink-muted">{syncTimeLabel}</span>
                </div>
              ),
            },
            {
              id: 'workspace',
              header: 'Workspace',
              hideOnMobile: true,
              cell: (repository) =>
                inCurrentWorkspace(repository) ? (
                  <span className="text-xs text-ink-secondary">{workspace?.name ?? 'This workspace'}</span>
                ) : repository.workspace_id ? (
                  <Badge tone="neutral">Linked elsewhere</Badge>
                ) : (
                  <Badge tone="warning">Unlinked</Badge>
                ),
            },
            {
              id: 'state',
              header: (
                <SortHeader
                  label="State"
                  direction={sortDirection('state')}
                  onToggle={() => toggleSort('state')}
                />
              ),
              sortDirection: sortDirection('state'),
              cell: (repository) => (
                <span className="inline-flex items-center gap-1.5 text-xs text-ink-secondary">
                  <StatusDot tone="neutral" className={repository.is_active ? 'bg-lh-moss' : undefined} />
                  {repository.is_active ? 'Active' : 'Inactive'}
                </span>
              ),
            },
            {
              id: 'created',
              header: (
                <SortHeader
                  label="Added"
                  direction={sortDirection('added')}
                  onToggle={() => toggleSort('added')}
                />
              ),
              sortDirection: sortDirection('added'),
              hideOnMobile: true,
              cell: (repository) => (
                <span className="text-ink-muted">{formatDate(repository.created_at)}</span>
              ),
            },
            {
              id: 'actions',
              header: '',
              className: 'text-right',
              cell: (repository) =>
                inCurrentWorkspace(repository) ? (
                  <div
                    className="flex items-center justify-end gap-1.5"
                    onClick={(event) => event.stopPropagation()}
                  >
                    {syncState?.status === 'reauth_required' ? (
                      <Link
                        to={ROUTES.login}
                        className="inline-flex h-7 items-center rounded-md border border-danger/40 bg-danger/10 px-2 text-[11px] font-medium text-ink hover:bg-danger/15"
                      >
                        Reconnect
                      </Link>
                    ) : (
                      <Button
                        size="sm"
                        variant="ghost"
                        loading={syncActive}
                        disabled={syncActive}
                        onClick={() => syncMutation.mutate()}
                        aria-label={`Sync now for ${repository.full_name}`}
                      >
                        <RefreshCw className="h-3 w-3" aria-hidden />
                        Sync now
                      </Button>
                    )}
                    <Link
                      to={ROUTES.repository(repository.id)}
                      className="text-xs text-accent hover:underline"
                    >
                      Open
                    </Link>
                  </div>
                ) : (
                  <div
                    className="flex items-center justify-end gap-1.5"
                    onClick={(event) => event.stopPropagation()}
                  >
                    <label className="sr-only" htmlFor={`link-${repository.id}`}>
                      Workspace to link {repository.full_name} to
                    </label>
                    <Select
                      id={`link-${repository.id}`}
                      value={linkTarget[repository.id] ?? workspaceId ?? ''}
                      onChange={(event) =>
                        setLinkTarget((current) => ({ ...current, [repository.id]: event.target.value }))
                      }
                      className="h-7 w-36 text-[11px]"
                    >
                      {workspaces.map((item) => (
                        <option key={item.id} value={item.id}>
                          {item.name}
                        </option>
                      ))}
                    </Select>
                    <Button
                      size="sm"
                      variant="secondary"
                      loading={linkMutation.isPending}
                      onClick={() =>
                        linkMutation.mutate({
                          repoId: repository.id,
                          targetWorkspaceId: linkTarget[repository.id] ?? workspaceId ?? '',
                        })
                      }
                    >
                      <Link2 className="h-3 w-3" aria-hidden />
                      Link
                    </Button>
                  </div>
                ),
            },
          ]}
          rows={visible}
          rowKey={(repository) => repository.id}
          loading={repositoriesQuery.isLoading}
          onRowClick={(repository) => navigate(ROUTES.repository(repository.id))}
          isRowInteractive={inCurrentWorkspace}
          rowAriaLabel={(repository) => `Open ${repository.full_name}`}
          empty={
            <EmptyState
              icon={<GitFork className="h-5 w-5" />}
              title={query ? 'No repositories match that search' : 'No repositories connected'}
              description={
                query
                  ? 'Try a different owner or repository name.'
                  : 'Sync your repositories from GitHub or connect a GitHub App installation to get started.'
              }
              action={
                query ? (
                  <Button
                    size="sm"
                    onClick={() =>
                      setSearchParams(patchSearchParams(searchParams, { q: '', page: 1 }, REPO_URL_DEFAULTS))
                    }
                  >
                    Clear search
                  </Button>
                ) : (
                  <Button
                    size="sm"
                    variant="primary"
                    onClick={() => syncMutation.mutate()}
                    loading={syncMutation.isPending}
                    className="inline-flex items-center gap-1.5"
                  >
                    <RefreshCw className={`h-3 w-3 ${syncMutation.isPending ? 'animate-spin' : ''}`} />
                    Sync with GitHub
                  </Button>
                )
              }
            />
          }
        />
        <Pagination
          page={Math.min(page, totalPages)}
          totalPages={totalPages}
          totalItems={sorted.length}
          pageSize={PAGE_SIZE}
          onPageChange={(nextPage) =>
            setSearchParams(patchSearchParams(searchParams, { page: nextPage }, REPO_URL_DEFAULTS))
          }
        />
        {linkMutation.isError ? (
          <div className="px-5 pb-4">
            <InlineNotice tone="danger" title="Could not link the repository">
              {(linkMutation.error as Error).message}
            </InlineNotice>
          </div>
        ) : null}

      </Card>

      {workspaces.length > 1 ? (
        <p className="mt-3 text-[11px] text-ink-muted">
          Repository lists are scoped server-side. Switching workspace:{' '}
          <button
            type="button"
            className="text-accent hover:underline"
            onClick={() => setWorkspaceId(workspaces[0].id)}
          >
            {workspaces[0].name}
          </button>
        </p>
      ) : null}
    </>
  );
};

export default RepositoriesPage;
