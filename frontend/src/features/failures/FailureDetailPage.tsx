import React from 'react';
import { Link, useParams } from 'react-router-dom';
import { useFailureQuery } from '../../api/hooks';
import {
  Badge,
  Button,
  Card,
  CardHeader,
  CopyButton,
  EmptyState,
  ErrorState,
  InlineNotice,
  PageHeader,
  Skeleton,
} from '../../components/ui/primitives';
import { Breadcrumbs } from '../../components/ui/feedback';
import { LogViewer } from '../../components/ui/LogViewer';
import { ROUTES } from '../../lib/routes';
import { describeRouteError } from '../../lib/api-errors';
import { formatDuration, formatRelativeTime, shortSha } from '../../lib/format';
import {
  Activity,
  ExternalLink,
  GitBranch,
  GitCommit,
  GitPullRequest,
  Search,
  Sparkles,
} from 'lucide-react';

/** Route parameter guard: ids are opaque UUIDs or safe identifiers (1-64 chars). */
const FAILURE_ID = /^[A-Za-z0-9._-]{1,64}$/;

const FailureDetailPage: React.FC = () => {
  const { failureId } = useParams<{ failureId: string }>();
  const valid = Boolean(failureId && FAILURE_ID.test(failureId));
  const failureQuery = useFailureQuery(valid ? failureId! : null);

  if (!valid) {
    return (
      <>
        <Breadcrumbs items={[{ label: 'Pipeline Activity', to: ROUTES.activity }, { label: 'Invalid failure id' }]} />
        <PageHeader
          eyebrow="Pipeline activity"
          title="Invalid failure id"
          description="The id in this URL cannot be a failure identifier: it must be 1–64 characters of letters, digits, dot, dash or underscore."
        />
        <Card>
          <div className="px-5 py-6">
            <InlineNotice tone="warning" title="The route parameter was rejected">
              Route parameters are validated before use. Nothing was requested for this value.
            </InlineNotice>
            <Link
              to={ROUTES.activity}
              className="mt-4 inline-flex text-xs text-accent hover:underline"
            >
              Back to pipeline activity
            </Link>
          </div>
        </Card>
      </>
    );
  }

  if (failureQuery.isLoading) {
    return (
      <>
        <Breadcrumbs items={[{ label: 'Pipeline Activity', to: ROUTES.activity }, { label: `Failure ${failureId!.slice(0, 8)}` }]} />
        <PageHeader eyebrow="Pipeline activity" title="Loading failure…" />
        <div className="space-y-4">
          <Skeleton className="h-28 w-full" />
          <Skeleton className="h-64 w-full" />
        </div>
      </>
    );
  }

  if (failureQuery.isError || !failureQuery.data) {
    const copy = describeRouteError(failureQuery.error, 'failure', 'pipeline activity');
    const error = failureQuery.error as { requestId?: string; status?: number } | null;
    const message =
      copy.kind === 'not_found'
        ? 'No failure matches this ID in your accessible workspaces. It may have been removed, or the link may be wrong.'
        : copy.kind === 'invalid'
          ? 'The failure ID in this URL is not valid. Return to pipeline activity to pick a recorded failure.'
          : error?.status && error.status >= 500 && error.requestId
            ? `${copy.message} Request ID: ${error.requestId}`
            : copy.message;
    return (
      <>
        <Breadcrumbs items={[{ label: 'Pipeline Activity', to: ROUTES.activity }, { label: `Failure ${failureId!.slice(0, 8)}` }]} />
        <PageHeader eyebrow="Pipeline activity" title={copy.title} />
        <ErrorState
          title={copy.title}
          message={message}
          onRetry={copy.kind === 'invalid' ? undefined : () => void failureQuery.refetch()}
        />
        <div className="mt-4">
          <Link to={ROUTES.activity} className="inline-flex text-xs text-accent hover:underline">
            Return to pipeline activity
          </Link>
        </div>
      </>
    );
  }

  const { failure, report } = failureQuery.data;
  const highlightLines = report?.relevantLogLines.map((l) => l.line_number) ?? [];

  return (
    <>
      <Breadcrumbs
        items={[
          { label: 'Pipeline Activity', to: ROUTES.activity },
          { label: `${failure.workflowName ?? 'Workflow'} #${failure.githubRunId}` },
        ]}
      />
      <PageHeader
        eyebrow={failure.repoFullName ?? 'Pipeline activity'}
        title={`${failure.workflowName ?? 'CI Workflow'} · ${failure.jobName ?? 'job'}`}
        description={
          failure.failedStepName
            ? `Failed at step "${failure.failedStepName}" ${formatRelativeTime(failure.failedAt)}`
            : `Recorded ${formatRelativeTime(failure.failedAt)}`
        }
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <CopyButton value={failure.commitSha} label="Copy SHA" />
            {failure.signatureHash || failure.signatureId ? (
              <Link
                to={ROUTES.investigation(failure.signatureHash ?? failure.signatureId!)}
                className="inline-flex h-8 items-center gap-1.5 rounded-md border border-hairline-strong bg-raised px-3 text-xs font-medium text-ink transition-colors hover:bg-overlay"
              >
                <Search className="h-3.5 w-3.5 text-accent" aria-hidden />
                Open signature investigation
              </Link>
            ) : null}
            {failure.repoFullName ? (
              <a
                href={`https://github.com/${failure.repoFullName}/actions/runs/${failure.githubRunId}`}
                target="_blank"
                rel="noreferrer noopener"
                className="inline-flex h-8 items-center gap-1 rounded-md px-2.5 text-xs text-accent hover:bg-overlay"
              >
                <ExternalLink className="h-3.5 w-3.5" aria-hidden />
                View on GitHub
              </a>
            ) : null}
          </div>
        }
      />

      <Card className="mb-4 p-5">
        <div className="flex flex-wrap items-center gap-2">
          <Badge
            tone={
              failure.exitCode === 0 ? 'success' : failure.exitCode != null ? 'danger' : 'neutral'
            }
          >
            Exit {failure.exitCode ?? '—'}
          </Badge>
          {failure.errorCategory ? <Badge tone="neutral" mono>{failure.errorCategory}</Badge> : null}
          {failure.flakinessScore !== null && failure.flakinessScore !== undefined ? (
            <Badge tone={failure.flakinessScore >= 60 ? 'warning' : 'neutral'}>
              Flakiness {failure.flakinessScore}%
            </Badge>
          ) : null}
          <span className="inline-flex items-center gap-1 text-xs text-ink-muted">
            <GitBranch className="h-3.5 w-3.5" aria-hidden />
            {failure.branch}
          </span>
          <span className="inline-flex items-center gap-1 font-mono text-xs text-ink-muted">
            <GitCommit className="h-3.5 w-3.5" aria-hidden />
            {shortSha(failure.commitSha)}
          </span>
          {failure.prNumber ? (
            <span className="inline-flex items-center gap-1 text-xs text-ink-muted">
              <GitPullRequest className="h-3.5 w-3.5" aria-hidden />#{failure.prNumber}
            </span>
          ) : null}
          <span className="ml-auto font-mono text-xs text-ink-muted">
            Duration: {formatDuration(failure.durationMs)}
          </span>
        </div>
      </Card>

      <div className="grid gap-4 lg:grid-cols-[1.35fr_1fr]">
        <Card>
          <CardHeader
            title="Verified log evidence"
            description="Scrubbed tail captured at failure time; credentials and secrets redacted server-side."
            actions={
              <Link
                to={ROUTES.activity}
                className="inline-flex h-7 items-center gap-1 rounded-md px-2 text-xs text-ink-secondary hover:bg-overlay hover:text-ink"
              >
                <Activity className="h-3.5 w-3.5" aria-hidden />
                All runs
              </Link>
            }
          />
          <div className="px-5 pb-5">
            {failure.sanitizedLogSnippet ? (
              <LogViewer
                content={failure.sanitizedLogSnippet}
                highlightLines={highlightLines}
                maxHeight="28rem"
              />
            ) : (
              <EmptyState title="Empty snippet" description="No log lines were captured for this run." />
            )}
          </div>
        </Card>

        <div className="space-y-4">
          <Card>
            <CardHeader
              title={
                <span className="inline-flex items-center gap-1.5">
                  <Sparkles className="h-3.5 w-3.5 text-accent" aria-hidden />
                  AI diagnosis
                </span>
              }
              description={report?.llmModelUsed ? `Model: ${report.llmModelUsed}` : 'Diagnostic interpretation'}
            />
            {report ? (
              <div className="space-y-4 px-5 pb-5">
                <div>
                  <p className="text-xs font-medium text-ink-secondary">Root cause clues</p>
                  <p className="mt-1 text-sm leading-relaxed text-ink">{report.rootCauseClues}</p>
                </div>
                {report.suggestedNextCheck ? (
                  <div>
                    <p className="text-xs font-medium text-ink-secondary">Recommended next check</p>
                    <p className="mt-1 text-xs leading-relaxed text-ink-secondary">{report.suggestedNextCheck}</p>
                  </div>
                ) : null}
                {report.relevantLogLines.length > 0 ? (
                  <div>
                    <p className="mb-1.5 text-xs font-medium text-ink-secondary">Referenced log lines</p>
                    <ul className="space-y-1.5">
                      {report.relevantLogLines.map((line, i) => (
                        <li key={i} className="surface-inset rounded-md p-2.5 text-xs">
                          <div className="font-mono text-[11px] text-ink">
                            L{line.line_number}: {line.content}
                          </div>
                          {line.explanation ? (
                            <p className="mt-1 text-[11px] text-ink-muted">{line.explanation}</p>
                          ) : null}
                        </li>
                      ))}
                    </ul>
                  </div>
                ) : null}
                {(report.promptTokens || report.completionTokens) ? (
                  <p className="border-t border-hairline pt-2.5 font-mono text-[11px] text-ink-muted">
                    Tokens: {report.promptTokens ?? 0} prompt · {report.completionTokens ?? 0} completion
                  </p>
                ) : null}
              </div>
            ) : (
              <div className="px-5 pb-5">
                <InlineNotice tone="neutral" title="No stored report attached">
                  This workflow failure did not persist an individual diagnostic report row. Inspect the linked signature for historical guidance.
                </InlineNotice>
              </div>
            )}
          </Card>

          <Button variant="ghost" size="sm" onClick={() => window.history.back()}>
            Go back
          </Button>
        </div>
      </div>
    </>
  );
};

export default FailureDetailPage;
