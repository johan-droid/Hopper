import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { parseEnumParam, parsePositivePage, patchSearchParams } from '../../lib/url-state';
import { useDebouncedValue } from '../../hooks/useDebouncedValue';
import { useWorkspace } from '../workspace/WorkspaceProvider';
import { useOnboarding } from '../onboarding/OnboardingProvider';
import { GUIDANCE_IDS } from '../onboarding/tourDefinitions';
import { useDiagnosisHistoryQuery, useRepositoriesQuery, useRepoFailuresQuery } from '../../api/hooks';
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
} from '../../components/ui/primitives';
import { DataTable, Pagination } from '../../components/ui/DataTable';
import { LogViewer } from '../../components/ui/LogViewer';
import { ExecutionTimeline } from '../../components/ui/ExecutionTimeline';
import { SlidingPillGroup } from '../../components/ui/MotionPrimitives';
import { filterFailures, pageCount, paginate, type TimeRange } from '../../lib/filters';
import { formatDuration, formatRelativeTime, shortSha } from '../../lib/format';
import { ROUTES } from '../../lib/routes';
import type { DiagnosisHistoryItem, WorkflowFailure } from '../../api/schema';
import { describeConfidence, resolveDiagnosisProvenance } from '../../lib/diagnosis-format';
import { Activity, ExternalLink, GitCommit } from 'lucide-react';

const PAGE_SIZE = 15;

const TIME_RANGES = ['24h', '7d', '30d', 'all'] as const;
const STATUS_FILTERS = ['all', 'failed', 'success'] as const;
const ACTIVITY_URL_DEFAULTS = { repo: '', q: '', range: '30d', status: 'all', page: 1 } as const;

const ActivityPage: React.FC = () => {
  const [searchParams, setSearchParams] = useSearchParams();
  const { workspaceId } = useWorkspace();
  const repositoriesQuery = useRepositoriesQuery(workspaceId);
  const repositories = repositoriesQuery.data?.repositories ?? [];

  const diagnosesQuery = useDiagnosisHistoryQuery(workspaceId);
  const rawRepoId = searchParams.get('repo');
  const firstDiagnosedRepoId = useMemo(() => {
    const names = new Set((diagnosesQuery.data?.diagnoses ?? []).map((d) => d.repoFullName?.toLowerCase()).filter(Boolean));
    return repositories.find((r) => names.has(r.full_name.toLowerCase()))?.id ?? null;
  }, [diagnosesQuery.data, repositories]);
  const activeRepoId =
    (rawRepoId && repositories.some((r) => r.id === rawRepoId) ? rawRepoId : null) ??
    firstDiagnosedRepoId ??
    repositories[0]?.id ??
    null;
  const activeRepo = repositories.find((repository) => repository.id === activeRepoId) ?? null;

  const failuresQuery = useRepoFailuresQuery(activeRepoId);
  const failures = failuresQuery.data?.failures ?? [];
  const diagnosisByFailure = useMemo(() => {
    const map = new Map<string, DiagnosisHistoryItem>();
    for (const diagnosis of diagnosesQuery.data?.diagnoses ?? []) {
      if (diagnosis.failureId && !map.has(diagnosis.failureId)) map.set(diagnosis.failureId, diagnosis);
    }
    return map;
  }, [diagnosesQuery.data]);

  const query = searchParams.get('q') ?? '';
  const [searchDraft, setSearchDraft] = useState(query);
  const debouncedSearch = useDebouncedValue(searchDraft);
  const range = parseEnumParam(searchParams.get('range'), TIME_RANGES, '30d') as TimeRange;
  const status = parseEnumParam(searchParams.get('status'), STATUS_FILTERS, 'all');
  const page = parsePositivePage(searchParams.get('page'));
  const [selected, setSelected] = useState<WorkflowFailure | null>(null);
  const { recordMilestone } = useOnboarding();

  useEffect(() => {
    setSearchDraft(query);
  }, [query]);

  useEffect(() => {
    if (debouncedSearch === query) return;
    setSearchParams(
      patchSearchParams(searchParams, { q: debouncedSearch, page: 1 }, ACTIVITY_URL_DEFAULTS),
      { replace: true }
    );
  }, [debouncedSearch, query, searchParams, setSearchParams]);

  const prevWorkspaceRef = useRef(workspaceId);
  useEffect(() => {
    if (prevWorkspaceRef.current && workspaceId && prevWorkspaceRef.current !== workspaceId) {
      setSearchParams(
        patchSearchParams(
          searchParams,
          { repo: '', q: '', range: '30d', status: 'all', page: 1 },
          ACTIVITY_URL_DEFAULTS
        ),
        { replace: true }
      );
      setSelected(null);
    }
    prevWorkspaceRef.current = workspaceId;
  }, [workspaceId, searchParams, setSearchParams]);

  useEffect(() => {
    if (selected) {
      recordMilestone(GUIDANCE_IDS.openedFailure);
    }
  }, [selected, recordMilestone]);

  const filtered = useMemo(
    () => filterFailures(failures, { query, range, status }),
    [failures, query, range, status]
  );
  const totalPages = pageCount(filtered.length, PAGE_SIZE);
  const visible = paginate(filtered, Math.min(page, totalPages), PAGE_SIZE);

  if (repositoriesQuery.isError) {
    return (
      <>
        <PageHeader title="Pipeline Activity" />
        <ErrorState
          title="Could not load repositories"
          message={(repositoriesQuery.error as Error).message}
          onRetry={() => void repositoriesQuery.refetch()}
        />
      </>
    );
  }

  return (
    <>
      <PageHeader
        eyebrow="Signal feed"
        title="Pipeline Activity"
        description="Every workflow failure Hopper has recorded. Feed entries are stored events, refreshed on demand, not a live stream."
        actions={
          <Button
            size="sm"
            variant="ghost"
            onClick={() => void failuresQuery.refetch()}
            loading={failuresQuery.isFetching}
            disabled={!activeRepoId}
          >
            Refresh
          </Button>
        }
      />

      <Card data-tour="activity-feed">
        <CardHeader
          title={activeRepo ? activeRepo.full_name : 'Select a repository'}
          description={
            activeRepo
              ? `Default branch ${activeRepo.default_branch}`
              : 'Activity is fetched per repository because the API scopes the failure feed by repository.'
          }
          actions={
            <div className="flex flex-wrap items-center gap-2" data-tour="activity-filters">
              <label className="sr-only" htmlFor="activity-repo">
                Repository
              </label>
              <Select
                id="activity-repo"
                value={activeRepoId ?? ''}
                onChange={(event) => {
                  setSearchParams(
                    patchSearchParams(searchParams, { repo: event.target.value, page: 1 }, ACTIVITY_URL_DEFAULTS)
                  );
                  setSelected(null);
                }}
                className="h-8 w-48 text-[11px]"
              >
                {repositories.length === 0 ? <option value="">No repositories</option> : null}
                {repositories.map((repository) => (
                  <option key={repository.id} value={repository.id}>
                    {repository.full_name}
                  </option>
                ))}
              </Select>
              <label className="sr-only" htmlFor="activity-range">
                Time range
              </label>
              <Select
                id="activity-range"
                value={range}
                onChange={(event) => {
                  setSearchParams(
                    patchSearchParams(searchParams, { range: event.target.value, page: 1 }, ACTIVITY_URL_DEFAULTS)
                  );
                }}
                className="h-8 w-36 text-[11px]"
              >
                <option value="24h">Last 24h</option>
                <option value="7d">Last 7 days</option>
                <option value="30d">Last 30 days</option>
                <option value="all">All time</option>
              </Select>
              <label className="sr-only" htmlFor="activity-status">
                Result
              </label>
              <Select
                id="activity-status"
                value={status}
                onChange={(event) => {
                  setSearchParams(
                    patchSearchParams(searchParams, { status: event.target.value, page: 1 }, ACTIVITY_URL_DEFAULTS)
                  );
                }}
                className="h-8 w-32 text-[11px]"
              >
                <option value="all">All results</option>
                <option value="failed">Failed</option>
                <option value="success">Passed</option>
              </Select>
            </div>
          }
        />

        <div className="flex flex-wrap items-center gap-2 px-4 pb-3">
          <SlidingPillGroup
            activeKey={status}
            orientation="horizontal"
            className="inline-flex shrink-0 rounded-lg border border-hairline bg-inset/70 p-0.5"
          >
            <div role="group" aria-label="Quick result filter" className="relative z-10 flex gap-0.5">
              {(
                [
                  { id: 'all', label: 'All' },
                  { id: 'failed', label: 'Failed' },
                  { id: 'success', label: 'Passed' },
                ] as const
              ).map((pill) => {
                const active = status === pill.id;
                return (
                  <button
                    key={pill.id}
                    type="button"
                    aria-pressed={active}
                    onClick={() =>
                      setSearchParams(
                        patchSearchParams(searchParams, { status: pill.id, page: 1 }, ACTIVITY_URL_DEFAULTS)
                      )
                    }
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
            id="activity-search"
            value={searchDraft}
            onChange={(event) => setSearchDraft(event.target.value)}
            placeholder="Search by commit, branch, workflow, job, actor or PR number"
            aria-label="Search activity"
            className="min-w-[200px] flex-1"
          />
        </div>

        {repositories.length === 0 && !repositoriesQuery.isLoading ? (
          <EmptyState
            icon={<Activity className="h-5 w-5" />}
            title="No repositories in this workspace"
            description="Pipeline activity appears once a repository is connected and a workflow event has been received."
            action={
              <Link to={ROUTES.repositories} className="text-xs text-accent hover:underline">
                Manage repositories
              </Link>
            }
          />
        ) : (
          <>
            <DataTable<WorkflowFailure>
              caption="Recorded workflow activity"
              columns={[
                {
                  id: 'status',
                  header: 'Result',
                  cell: (failure) => (
                    <Badge tone={failure.exitCode === 0 ? 'success' : 'danger'}>
                      {failure.exitCode === 0 ? 'Passed' : 'Failed'}
                    </Badge>
                  ),
                },
                {
                  id: 'workflow',
                  header: 'Workflow / job',
                  cell: (failure) => (
                    <div className="min-w-0">
                      <p className="truncate font-medium text-ink">{failure.workflowName ?? 'Workflow'}</p>
                      <p className="truncate text-[11px] text-ink-muted">
                        {failure.jobName ?? 'job'}
                        {failure.failedStepName ? ` · ${failure.failedStepName}` : ''}
                      </p>
                    </div>
                  ),
                },
                {
                  id: 'signal',
                  header: 'Root cause & signal',
                  hideOnMobile: true,
                  cell: (failure) => {
                    const diagnosis = diagnosisByFailure.get(failure.id);
                    if (!diagnosis) {
                      return <span className="text-[11px] text-ink-muted">No diagnosis yet</span>;
                    }
                    const provenance = resolveDiagnosisProvenance({
                      source: diagnosis.source,
                      model: diagnosis.llmModelUsed,
                    });
                    const confidence = describeConfidence(diagnosis.confidence);
                    return (
                      <div className="max-w-[24rem] min-w-0">
                        <p className="line-clamp-2 text-[11px] leading-snug text-ink-secondary">
                          {diagnosis.rootCauseClues}
                        </p>
                        <div className="mt-1 flex flex-wrap items-center gap-1">
                          <Badge tone={provenance.tone}>{provenance.label}</Badge>
                          {confidence.percent !== null ? (
                            <Badge tone="neutral">{confidence.display}</Badge>
                          ) : null}
                        </div>
                      </div>
                    );
                  },
                },
                {
                  id: 'commit',
                  header: 'Commit',
                  hideOnMobile: true,
                  cell: (failure) => (
                    <div className="flex items-center gap-1.5 font-mono text-[11px]">
                      <GitCommit className="h-3 w-3 text-ink-muted" aria-hidden />
                      <span className="text-ink-secondary">{shortSha(failure.commitSha)}</span>
                      <span className="text-ink-muted">({failure.branch})</span>
                    </div>
                  ),
                },
                {
                  id: 'pr',
                  header: 'PR',
                  hideOnMobile: true,
                  cell: (failure) =>
                    failure.prNumber ? (
                      <span className="font-mono text-ink-secondary">#{failure.prNumber}</span>
                    ) : (
                      <span className="text-ink-muted">None</span>
                    ),
                },
                {
                  id: 'duration',
                  header: 'Duration',
                  hideOnMobile: true,
                  cell: (failure) => (
                    <span className="font-mono text-[11px] text-ink-secondary">
                      {formatDuration(failure.durationMs)}
                    </span>
                  ),
                },
                {
                  id: 'when',
                  header: 'When',
                  className: 'text-right',
                  cell: (failure) => (
                    <span className="text-ink-muted">{formatRelativeTime(failure.failedAt)}</span>
                  ),
                },
              ]}
              rows={visible}
              rowKey={(failure) => failure.id}
              loading={failuresQuery.isLoading && Boolean(activeRepoId)}
              onRowClick={(failure) => setSelected(failure)}
              rowAriaLabel={(failure) => `Inspect failure ${failure.id}`}
              empty={
                <EmptyState
                  icon={<Activity className="h-5 w-5" />}
                  title={failures.length === 0 ? 'No activity recorded' : 'No activity matches these filters'}
                  description={
                    failures.length === 0
                      ? 'The feed is empty for this repository. A completed failing workflow event is required.'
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
                setSearchParams(patchSearchParams(searchParams, { page: nextPage }, ACTIVITY_URL_DEFAULTS))
              }
            />
          </>
        )}
      </Card>

      {selected ? (
        <Card className="mt-4">
          <CardHeader
            title="Failure detail"
            description={`${selected.workflowName ?? 'Workflow'} · ${selected.jobName ?? 'job'} · run ${selected.githubRunId}`}
            actions={
              <>
                <CopyButton value={selected.commitSha} label="Copy SHA" />
                <Link
                  to={ROUTES.failure(selected.id)}
                  className="inline-flex h-7 items-center gap-1 rounded-md border border-hairline px-2 text-xs text-ink transition-colors hover:bg-overlay"
                >
                  Open full failure
                </Link>
                {activeRepo ? (
                  <a
                    href={`https://github.com/${activeRepo.full_name}/actions/runs/${selected.githubRunId}`}
                    target="_blank"
                    rel="noreferrer noopener"
                    className="inline-flex h-7 items-center gap-1 rounded-md px-2 text-xs text-accent hover:bg-overlay"
                  >
                    <ExternalLink className="h-3 w-3" aria-hidden />
                    Open on GitHub
                  </a>
                ) : null}
                <Button size="sm" variant="ghost" onClick={() => setSelected(null)}>
                  Close
                </Button>
              </>
            }
          />
          <div className="space-y-4 px-5 pb-5">
            {(() => {
              const diagnosis = diagnosisByFailure.get(selected.id);
              const provenance = diagnosis
                ? resolveDiagnosisProvenance({ source: diagnosis.source, model: diagnosis.llmModelUsed })
                : null;
              return (
                <ExecutionTimeline
                  failedAt={selected.failedAt}
                  commitSha={selected.commitSha}
                  exitCode={selected.exitCode}
                  durationMs={selected.durationMs}
                  snippet={selected.sanitizedLogSnippet}
                  signatureHash={diagnosis?.signatureHash ?? null}
                  errorCategory={diagnosis?.errorCategory ?? null}
                  flakinessScore={diagnosis?.flakinessScore ?? null}
                  hasDiagnosis={Boolean(diagnosis)}
                  provenanceLabel={provenance?.badgeLabel ?? null}
                  modelName={diagnosis?.llmModelUsed ?? null}
                  prNumber={selected.prNumber}
                />
              );
            })()}
            <div className="grid gap-4 lg:grid-cols-[1.3fr_1fr]">
            <LogViewer
              content={selected.sanitizedLogSnippet}
              terminalTitle={`${selected.workflowName ?? 'workflow'} · ${selected.jobName ?? 'job'}`}
              maxHeight="22rem"
            />
            {(() => {
              const diagnosis = diagnosisByFailure.get(selected.id);
              if (!diagnosis) {
                return (
                  <div className="surface-inset rounded-md p-3 text-xs text-ink-muted">
                    No diagnosis is stored for this failure yet. Open the full failure inspector for context.
                  </div>
                );
              }
              const provenance = resolveDiagnosisProvenance({
                source: diagnosis.source,
                model: diagnosis.llmModelUsed,
              });
              const confidence = describeConfidence(diagnosis.confidence);
              return (
                <div className="min-w-0 space-y-2 rounded-md border border-hairline bg-inset/50 p-3">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <Badge tone={provenance.tone}>{provenance.label}</Badge>
                    <Badge tone="neutral">{confidence.display}</Badge>
                    <Badge tone={diagnosis.flakinessScore >= 60 ? 'warning' : 'neutral'}>
                      Flaky {diagnosis.flakinessScore}%
                    </Badge>
                  </div>
                  <div>
                    <p className="text-[11px] font-medium text-ink-secondary">Root cause</p>
                    <p className="mt-0.5 text-xs leading-relaxed text-ink">{diagnosis.rootCauseClues}</p>
                  </div>
                  {diagnosis.suggestedNextCheck ? (
                    <p className="text-[11px] leading-relaxed text-ink-secondary">
                      <span className="font-medium text-ink">Next check:</span> {diagnosis.suggestedNextCheck}
                    </p>
                  ) : null}
                </div>
              );
            })()}
            </div>
          </div>
        </Card>
      ) : failuresQuery.isLoading && activeRepoId ? (
        <Skeleton className="mt-4 h-32 w-full" />
      ) : null}
    </>
  );
};

export default ActivityPage;
