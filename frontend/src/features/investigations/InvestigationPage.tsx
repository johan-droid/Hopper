import React, { useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { useOnboarding } from '../onboarding/OnboardingProvider';
import { ContextualHelp } from '../onboarding/ContextualHelp';
import { ContextualGuideBanner } from '../onboarding/ContextualGuideBanner';
import { CONTEXTUAL_HELP_COPY, GUIDANCE_IDS } from '../onboarding/tourDefinitions';
import {
  useAdhocDiagnoseMutation,
  useSignatureQuery,
} from '../../api/hooks';
import { AdhocDiagnoseRequestSchema } from '../../api/schema';
import {
  Badge,
  Button,
  Card,
  CardHeader,
  CopyButton,
  EmptyState,
  ErrorState,
  Field,
  InlineNotice,
  Input,
  PageHeader,
  Skeleton,
  Textarea,
} from '../../components/ui/primitives';
import { LogViewer } from '../../components/ui/LogViewer';
import { formatDate, formatRelativeTime, flakinessLabel } from '../../lib/format';
import { ROUTES } from '../../lib/routes';
import { describeApiFailure, describeRouteError } from '../../lib/api-errors';
import { AlertTriangle, ArrowUpRight, FlaskConical, GitCommit, GitPullRequest, Sparkles } from 'lucide-react';

/**
 * Sample logs are clearly labelled demo input. They are never written to the
 * workspace and are never presented as workspace data.
 */
const SAMPLE_LOGS: Array<{ id: string; label: string; job: string; step: string; log: string }> = [
  {
    id: 'assertion',
    label: 'Jest assertion',
    job: 'test / unit',
    step: 'Run unit tests',
    log: `FAIL src/auth/jwt-verifier.spec.ts
  ● JWT verifier › rejects an expired token
    AssertionError: expected 'active' to deeply equal 'expired'
      at src/auth/jwt-verifier.spec.ts:42:15
Process completed with exit code 1.`,
  },
  {
    id: 'timeout',
    label: 'Playwright timeout',
    job: 'e2e / chromium',
    step: 'Run end-to-end tests',
    log: `Error: Timeout of 30000ms exceeded waiting for selector "[data-testid='challenge-frame']"
  at tests/checkout.spec.ts:52:19
Process completed with exit code 1.`,
  },
  {
    id: 'oom',
    label: 'Node heap exhaustion',
    job: 'build / bundle',
    step: 'Build application',
    log: `<--- Last few GCs --->
[1844:0x5e8c000] 42150 ms: Mark-sweep 2042.4 (2080.1) -> 2038.1 MB, allocation failure
FATAL ERROR: Reached heap limit Allocation failed - JavaScript heap out of memory
Process completed with exit code 137.`,
  },
];

const InvestigationPage: React.FC = () => {
  const { signatureId } = useParams<{ signatureId: string }>();
  const signatureQuery = useSignatureQuery(signatureId ?? null);
  const diagnoseMutation = useAdhocDiagnoseMutation();

  const [rawLog, setRawLog] = useState(SAMPLE_LOGS[0].log);
  const [jobName, setJobName] = useState(SAMPLE_LOGS[0].job);
  const [stepName, setStepName] = useState(SAMPLE_LOGS[0].step);
  const [formError, setFormError] = useState<string | null>(null);
  const [usedSample, setUsedSample] = useState(true);
  const { recordMilestone } = useOnboarding();

  useEffect(() => {
    if (diagnoseMutation.isSuccess && diagnoseMutation.data) {
      recordMilestone(GUIDANCE_IDS.completedDiagnosis);
    }
  }, [diagnoseMutation.isSuccess, diagnoseMutation.data, recordMilestone]);

  const applySample = (id: string) => {
    const sample = SAMPLE_LOGS.find((item) => item.id === id);
    if (!sample) return;
    setRawLog(sample.log);
    setJobName(sample.job);
    setStepName(sample.step);
    setUsedSample(true);
    setFormError(null);
  };

  const submit = async (event: React.FormEvent) => {
    event.preventDefault();
    setFormError(null);
    const parsed = AdhocDiagnoseRequestSchema.safeParse({
      rawLog,
      jobName,
      stepName,
      modifiedFiles: [],
    });
    if (!parsed.success) {
      setFormError(parsed.error.issues[0]?.message ?? 'Check the form values.');
      return;
    }

    diagnoseMutation.mutate(parsed.data);
  };

  const activeResult = diagnoseMutation.data;
  const isDeterministicResult = Boolean(
    activeResult && (activeResult.isFallback || activeResult.provider === 'deterministic')
  );
  const activeError = diagnoseMutation.error
    ? describeApiFailure(diagnoseMutation.error, 'Could not diagnose this log. Your input is preserved.')
    : null;
  const activeErrorTitle =
    (diagnoseMutation.error as { status?: number } | null)?.status === 413
      ? 'Log exceeds the 300 KB limit'
      : (diagnoseMutation.error as { status?: number } | null)?.status === 429
        ? 'Rate limit reached'
        : 'Diagnosis failed';
  const isDiagnosing = diagnoseMutation.isPending;
  const rootCauseText = activeResult
    ? activeResult.rootCause ?? activeResult.diagnosis.root_cause_clues
    : '';
  const evidenceLines = activeResult
    ? activeResult.evidence ?? activeResult.diagnosis.relevant_log_lines
    : [];

  const signature = signatureQuery.data;
  const signatureErrorCopy = describeRouteError(
    signatureQuery.error,
    'signature',
    'investigations'
  );
  const signatureErrorMessage =
    signatureQuery.error instanceof Error &&
    (signatureQuery.error as { requestId?: string }).requestId &&
    signatureErrorCopy.kind === 'unavailable'
      ? `${signatureErrorCopy.message} Request ID: ${(signatureQuery.error as { requestId?: string }).requestId}`
      : signatureErrorCopy.message;

  return (
    <>
      <PageHeader
        eyebrow={signatureId ? 'Signature investigation' : 'Diagnosis workspace'}
        title={signatureId ? 'Failure investigation' : 'Investigations'}
        description={
          signatureId
            ? 'A stored failure signature with its cross-run evidence.'
            : 'Paste a CI log for an ad-hoc diagnosis, or open a signature from the overview.'
        }
        breadcrumbs={
          signatureId ? (
            <Link to={ROUTES.investigations} className="hover:text-ink">
              Investigations
            </Link>
          ) : undefined
        }
      />

      <ContextualGuideBanner
        guidanceId={GUIDANCE_IDS.guideInvestigations}
        title="Starting an investigation"
        body="Load a sample or paste up to 300 KB of CI output, then click Run diagnosis. Credentials are scrubbed automatically, and AI hypotheses stay clearly separate from verified log lines."
      />

      {signatureId ? (
        signatureQuery.isLoading ? (
          <div className="space-y-3">
            <Skeleton className="h-28 w-full" />
            <Skeleton className="h-56 w-full" />
          </div>
        ) : signatureQuery.isError || !signature ? (
          <>
            <ErrorState
              title={signatureErrorCopy.title}
              message={signatureErrorMessage}
              onRetry={
                signatureErrorCopy.kind === 'invalid'
                  ? undefined
                  : () => void signatureQuery.refetch()
              }
            />
            <div className="mt-4">
              <Link to={ROUTES.investigations} className="text-xs text-accent hover:underline">
                Back to investigations
              </Link>
            </div>
          </>
        ) : (
          <div className="space-y-4">
            {/* 1. Failure identity */}
            <Card className="overflow-hidden">
              <div className="flex flex-wrap items-start justify-between gap-4 p-5">
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <Badge tone={flakinessLabel(signature.flakinessScore).tone === 'danger' ? 'danger' : flakinessLabel(signature.flakinessScore).tone === 'warning' ? 'warning' : 'neutral'}>
                      {signature.flakinessScore}% ({flakinessLabel(signature.flakinessScore).label})
                    </Badge>
                    <Badge tone="neutral" mono>
                      {signature.errorCategory}
                    </Badge>
                    <Badge tone="neutral">{signature.sameShaRetryPasses} same-SHA passes</Badge>
                  </div>
                  <h2 className="mt-2.5 break-words text-lg font-semibold tracking-display text-ink">
                    {signature.testIdentifier || signature.normalizedTemplate}
                  </h2>
                  <div className="mt-2 flex flex-wrap items-center gap-1.5 text-xs text-ink-muted">
                    <span className="break-all font-mono">{signature.signatureHash.slice(0, 40)}…</span>
                    <CopyButton value={signature.signatureHash} label="Copy hash" />
                  </div>
                </div>
                <dl className="grid grid-cols-3 gap-2.5 text-center">
                  {[
                    ['Seen', signature.totalOccurrences],
                    ['On default branch', signature.mainBranchOccurrences],
                    ['PRs affected', signature.uniquePrsAffected],
                  ].map(([label, value]) => (
                    <div key={String(label)} className="surface-inset rounded-md px-3 py-2">
                      <dt className="text-[10px] font-medium leading-tight text-ink-muted">{label}</dt>
                      <dd className="mt-1 font-mono text-base font-semibold tabular-nums text-ink">{value}</dd>
                    </div>
                  ))}
                </dl>
              </div>
            </Card>

            {/* 2–3. Root-cause verdict, provenance and confidence. Kept separate from observed evidence. */}
            <Card variant="elevated" className="overflow-hidden border-l-4 border-l-action">
              <CardHeader
                title="Root-cause verdict"
                description="An inference from the stored diagnosis, not an observed fact. Verified run evidence follows below."
                actions={
                  signature.cachedRootCause ? (
                    <Badge tone="accent">AI hypothesis</Badge>
                  ) : (
                    <Badge tone="neutral">No diagnosis yet</Badge>
                  )
                }
              />
              <div className="grid gap-5 px-5 pb-5 pt-4 lg:grid-cols-[1.6fr_1fr]">
                <div className="min-w-0">
                  <p className="text-xs font-medium text-ink-secondary">Root cause clues</p>
                  <p className="mt-1.5 text-base leading-relaxed text-ink">
                    {signature.cachedRootCause ?? 'No diagnosis has been stored for this signature yet.'}
                  </p>
                  {!signature.cachedRootCause ? (
                    <div className="mt-3">
                      <InlineNotice tone="neutral">
                        A diagnosis is generated the next time this signature is processed.
                      </InlineNotice>
                    </div>
                  ) : null}
                </div>
                <dl className="grid content-start gap-2 rounded-md border border-hairline bg-inset/40 px-3.5 py-3 text-xs">
                  <div className="flex items-center justify-between gap-3">
                    <dt className="text-ink-muted">Provenance</dt>
                    <dd className="text-ink-secondary">Stored signature diagnosis</dd>
                  </div>
                  <div className="flex items-center justify-between gap-3">
                    <dt className="text-ink-muted">Flakiness score</dt>
                    <dd className="font-mono tabular-nums text-ink">{signature.flakinessScore}%</dd>
                  </div>
                  <div className="flex items-center justify-between gap-3">
                    <dt className="text-ink-muted">Occurrences</dt>
                    <dd className="font-mono tabular-nums text-ink">{signature.totalOccurrences}</dd>
                  </div>
                  <div className="flex items-center justify-between gap-3">
                    <dt className="text-ink-muted">Same-SHA retry passes</dt>
                    <dd className="font-mono tabular-nums text-ink">{signature.sameShaRetryPasses}</dd>
                  </div>
                  <p className="border-t border-hairline pt-2 text-[11px] leading-relaxed text-ink-muted">
                    AI output is treated as a hypothesis. Log excerpts below are the verified record.
                  </p>
                </dl>
              </div>
            </Card>

            {/* 4. Observed facts: cross-run occurrences with their log excerpts. */}
            <Card>
              <CardHeader
                title="Cross-run evidence"
                description={`Observed run occurrences. First seen ${formatDate(signature.firstSeenAt)}, last seen ${formatRelativeTime(signature.lastSeenAt)}`}
              />
              <ul className="divide-y divide-hairline">
                {signature.crossRunTimeline.length === 0 ? (
                  <li>
                    <EmptyState title="No occurrences stored" description="This signature has no run history." />
                  </li>
                ) : (
                  signature.crossRunTimeline.slice(0, 6).map((item, index) => (
                    <li key={`${item.githubRunId}-${index}`} className="px-5 py-3">
                      <div className="flex flex-wrap items-center gap-2 text-xs">
                        <GitCommit className="h-3 w-3 text-ink-muted" aria-hidden />
                        <span className="font-mono text-ink">{item.commitSha.slice(0, 8)}</span>
                        <span className="text-ink-muted">{item.branch}</span>
                        {item.prNumber ? (
                          <span className="flex items-center gap-0.5 text-ink-muted">
                            <GitPullRequest className="h-3 w-3" aria-hidden />#{item.prNumber}
                          </span>
                        ) : null}
                        {item.id ? (
                          <Link
                            to={ROUTES.failure(item.id)}
                            className="text-accent hover:underline"
                          >
                            Inspect failure
                          </Link>
                        ) : null}
                        <span className="ml-auto text-ink-muted">{formatRelativeTime(item.failedAt)}</span>
                      </div>
                      <pre className="surface-inset mt-2 max-h-24 overflow-auto whitespace-pre-wrap break-words rounded p-2.5 font-mono text-[11px] leading-relaxed text-ink-secondary">
                        {item.sanitizedLogSnippet}
                      </pre>
                    </li>
                  ))
                )}
              </ul>
            </Card>

            {/* 5. Recommended next check, after evidence. */}
            <Card>
              <CardHeader
                title="Recommended next check"
                description="Suggested by the stored diagnosis. Confirm against the log evidence before acting."
              />
              <div className="px-5 pb-5">
                <p className="text-sm leading-relaxed text-ink-secondary">
                  {signature.cachedNextCheck ?? 'Run the failing job locally and compare the log excerpt above.'}
                </p>
              </div>
            </Card>
          </div>
        )
      ) : null}

      <div className={signatureId ? 'mt-8' : ''}>
        <Card>
          <CardHeader
            title="Ad-hoc diagnosis"
            description="Runs the real parser, scrubber, fingerprinter and diagnosis pipeline. Nothing is attached to a repository."
            actions={
              <Badge tone="neutral">
                <FlaskConical className="h-3 w-3" aria-hidden />
                Sandbox
              </Badge>
            }
          />
          <form onSubmit={submit} className="space-y-4 px-5 pb-5">
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-[11px] text-ink-muted">Load an example log:</span>
              {SAMPLE_LOGS.map((sample) => (
                <Button
                  key={sample.id}
                  type="button"
                  size="sm"
                  variant="secondary"
                  onClick={() => applySample(sample.id)}
                >
                  {sample.label}
                </Button>
              ))}
            </div>

            <div className="flex flex-wrap items-center gap-3 pt-1 border-t border-hairline/60">
              <span className="text-[11px] text-ink-muted">
                Engine: backend diagnostic pipeline (gateway-routed AI with deterministic fallback)
              </span>
            </div>

            <div className="grid gap-3 sm:grid-cols-2">
              <Field label="Job name" htmlFor="job-name">
                <Input
                  id="job-name"
                  value={jobName}
                  onChange={(event) => {
                    setJobName(event.target.value);
                    setUsedSample(false);
                  }}
                  maxLength={200}
                  required
                />
              </Field>
              <Field label="Failed step" htmlFor="step-name">
                <Input
                  id="step-name"
                  value={stepName}
                  onChange={(event) => {
                    setStepName(event.target.value);
                    setUsedSample(false);
                  }}
                  maxLength={200}
                  required
                />
              </Field>
            </div>

            <Field
              label="CI log"
              htmlFor="raw-log"
              hint="ANSI escapes and secrets are stripped before storage. Maximum 300 KB."
              error={formError ?? undefined}
            >
              <Textarea
                id="raw-log"
                data-tour="diagnose-log"
                rows={9}
                value={rawLog}
                onChange={(event) => {
                  setRawLog(event.target.value);
                  setUsedSample(false);
                }}
                className="font-mono text-xs"
                spellCheck={false}
              />
            </Field>

            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="inline-flex items-center gap-1.5 text-xs text-ink-muted">
                <ContextualHelp
                  title={CONTEXTUAL_HELP_COPY.secretScrubbing.title}
                  body={CONTEXTUAL_HELP_COPY.secretScrubbing.body}
                />
                {usedSample
                  ? 'Example content is loaded. Edit or replace it before relying on the result.'
                  : `${rawLog.length.toLocaleString()} characters`}
              </span>
              <Button type="submit" variant="primary" loading={isDiagnosing} data-tour="diagnose-submit">
                <Sparkles className="h-3.5 w-3.5" aria-hidden />
                {isDiagnosing ? 'Diagnosing…' : 'Run diagnosis'}
              </Button>
            </div>
          </form>
        </Card>
      </div>

      {activeError ? (
        <div className="mt-4">
          <ErrorState
            title={activeErrorTitle}
            message={activeError}
            onRetry={() => {
              diagnoseMutation.reset();
            }}
          />
        </div>
      ) : null}

      {activeResult ? (
        <Card variant="focus" className="mt-4 overflow-hidden border-l-4 border-l-action" data-tour="diagnose-result">
          <CardHeader
            title="Diagnosis result"
            description={`Fingerprint ${activeResult.signatureHash.slice(0, 32)}…`}
            actions={
              <>
                <Badge tone={isDeterministicResult ? 'warning' : 'success'}>
                  {activeResult.provider ?? (isDeterministicResult ? 'deterministic' : 'model')}
                </Badge>
                <CopyButton value={activeResult.signatureHash} label="Copy fingerprint" />
              </>
            }
          />
          <div className="space-y-5 px-5 pb-5">
            {isDeterministicResult ? (
              <InlineNotice tone="warning" title="Deterministic result">
                {activeResult.fallbackReason ??
                  'No AI provider answered this request, so the diagnosis came from the deterministic rule engine. Treat it as a structural reading of the log, not a model analysis.'}
              </InlineNotice>
            ) : (
              <div className="flex flex-wrap items-center gap-2 rounded-md border border-hairline bg-inset/60 px-3 py-2 text-xs text-ink-secondary">
                <Badge tone="accent">AI hypothesis</Badge>
                <span>
                  Generated from this log only. The root cause below is an inference; the cited log lines are the verified record.
                </span>
              </div>
            )}

            <div>
              <p className="text-xs font-medium text-ink-secondary">
                Root cause clues
              </p>
              <p className="mt-1 text-sm leading-relaxed text-ink">
                {rootCauseText}
              </p>
              {activeResult.suggestedFix ? (
                <div className="mt-3 rounded-md border border-hairline bg-inset/60 px-3 py-2">
                  <p className="text-xs font-medium text-ink-secondary">Suggested fix</p>
                  <p className="mt-0.5 text-xs leading-relaxed text-ink">
                    {activeResult.suggestedFix}
                  </p>
                </div>
              ) : null}
            </div>

            <div className="flex flex-wrap gap-2 text-xs">
              {activeResult.confidence ? (
                <Badge tone="neutral">
                  confidence {
                    Math.round(
                      activeResult.confidence.score <= 1
                        ? activeResult.confidence.score * 100
                        : activeResult.confidence.score
                    )
                  }
                  %
                </Badge>
              ) : null}
              {activeResult.source ? (
                <Badge tone="neutral" mono>{activeResult.source}</Badge>
              ) : null}
              {activeResult.detectedFramework ? (
                <Badge tone="neutral" mono>{activeResult.detectedFramework}</Badge>
              ) : null}
              {activeResult.detectedExitCode !== null &&
              activeResult.detectedExitCode !== undefined ? (
                <Badge tone="neutral" mono>exit {activeResult.detectedExitCode}</Badge>
              ) : null}
              <Badge tone="accent">flakiness {activeResult.flakinessScore}%</Badge>
            </div>

            {/* Evidence and next checks sit side by side: verified, then action. */}
            <div className="grid gap-4 lg:grid-cols-2">
              <div>
                <p className="mb-1.5 text-xs font-medium text-ink-secondary">
                  Line-grounded evidence
                </p>
                <LogViewer
                  content={evidenceLines
                    .map((line) => `L${line.line_number}: ${line.content}`)
                    .join('\n')}
                  maxHeight="16rem"
                />
              </div>

              {activeResult.diagnosis.recommended_next_checks.length > 0 ? (
                <div>
                  <p className="text-xs font-medium text-ink-secondary">
                    Recommended next checks
                  </p>
                  <ul className="mt-1.5 space-y-1.5">
                    {activeResult.diagnosis.recommended_next_checks.map((check) => (
                      <li key={check} className="flex gap-2 text-xs text-ink-secondary">
                        <ArrowUpRight className="mt-0.5 h-3.5 w-3.5 shrink-0 text-accent" aria-hidden />
                        <span>{check}</span>
                      </li>
                    ))}
                  </ul>
                </div>
              ) : null}
            </div>

            {activeResult.diagnosis.local_repro_command ? (
              <div>
                <div className="flex items-center justify-between">
                  <p className="text-xs font-medium text-ink-secondary">Reproduction command</p>
                  <CopyButton value={activeResult.diagnosis.local_repro_command} />
                </div>
                <pre className="surface-inset mt-1 overflow-auto rounded p-2.5 font-mono text-xs text-success">
                  {activeResult.diagnosis.local_repro_command}
                </pre>
              </div>
            ) : (
              <InlineNotice tone="neutral" title="No reproduction command">
                The pipeline could not derive a command from this log. Add the failing command to the log
                excerpt to improve the result.
              </InlineNotice>
            )}
          </div>
        </Card>
      ) : null}

      {!signatureId ? (
        <p className="mt-4 flex items-center gap-1.5 text-[11px] text-ink-muted">
          <AlertTriangle className="h-3 w-3" aria-hidden />
          Ad-hoc diagnoses are not attached to a repository and do not consume workspace quota.
        </p>
      ) : null}
    </>
  );
};

export default InvestigationPage;
