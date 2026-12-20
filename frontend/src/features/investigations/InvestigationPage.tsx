import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { useOnboarding } from '../onboarding/OnboardingProvider';
import { ContextualHelp } from '../onboarding/ContextualHelp';
import { ContextualGuideBanner } from '../onboarding/ContextualGuideBanner';
import { CONTEXTUAL_HELP_COPY, GUIDANCE_IDS } from '../onboarding/tourDefinitions';
import { useAdhocDiagnoseMutation, useSignatureQuery } from '../../api/hooks';
import { AdhocDiagnoseRequestSchema } from '../../api/schema';
import { ApiError } from '../../api/client';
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
import { SplitInspector } from '../../components/ui/SplitInspector';
import { formatDate, formatRelativeTime, flakinessLabel } from '../../lib/format';
import { ROUTES } from '../../lib/routes';
import { describeApiFailure, describeRouteError } from '../../lib/api-errors';
import {
  buildDiagnosisMarkdownSummary,
  buildFixPrompt,
  describeConfidence,
  maskSecretsForDisplay,
  resolveDiagnosisProvenance,
} from '../../lib/diagnosis-format';
import { AlertTriangle, ArrowUpRight, FlaskConical, GitCommit, GitPullRequest, Sparkles } from 'lucide-react';

const MAX_LOG_CHARS = 500_000;

/**
 * Sample logs are clearly labelled demo input. They are sent through the real
 * `/api/diagnose/adhoc` endpoint when the developer runs a diagnosis.
 */
const SAMPLE_LOGS: Array<{ id: string; label: string; job: string; step: string; log: string }> = [
  {
    id: 'vitest-timeout',
    label: 'Vitest timeout',
    job: 'test / unit',
    step: 'Run Vitest',
    log: `FAIL src/api/client.test.ts > retries transient failures
  ● retries transient failures › waits for retry window
    Error: Test timed out in 5000ms.
      at src/api/client.test.ts:42:5
Process completed with exit code 1.`,
  },
  {
    id: 'typescript-build',
    label: 'TypeScript build error',
    job: 'build / typecheck',
    step: 'Run TypeScript build',
    log: `src/server/routes/auth.ts:42:7 - error TS2345: Argument of type 'string | undefined' is not assignable to parameter of type 'string'.
42       createSessionToken(req.user.login, workspaceId)
         ~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~
src/server/routes/auth.ts:42:7 - error TS2345: Type 'undefined' is not assignable to type 'string'.
Found 2 errors in the same file.
Process completed with exit code 2.`,
  },
  {
    id: 'npm-exit-code',
    label: 'Docker / npm exit code 1',
    job: 'docker / image',
    step: 'Build container image',
    log: `#12 0.842 npm ERR! code ELIFECYCLE
#12 0.842 npm ERR! errno 1
#12 0.843 npm ERR! build@1.0.0 build: \`tsc && vite build\`
#12 0.850 ERROR: process "/bin/sh -c npm run build" did not complete successfully: exit code: 1
Process completed with exit code 1.`,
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
  const [dragActive, setDragActive] = useState(false);
  const [fileLabel, setFileLabel] = useState<string | null>(null);
  const [submittedLog, setSubmittedLog] = useState<string | null>(null);
  const [submittedMeta, setSubmittedMeta] = useState<{ jobName: string; stepName: string } | null>(null);
  const [focusedLine, setFocusedLine] = useState<number | null>(null);
  const [flashTick, setFlashTick] = useState(0);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const { recordMilestone } = useOnboarding();

  const logBytes = useMemo(() => new TextEncoder().encode(rawLog).length, [rawLog]);
  const overLimit = rawLog.length > MAX_LOG_CHARS;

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
    setFileLabel(null);
    setFormError(null);
    diagnoseMutation.reset();
  };

  const loadFile = async (file: File) => {
    const lower = file.name.toLowerCase();
    if (!lower.endsWith('.log') && !lower.endsWith('.txt')) {
      setFormError('Only .log and .txt files are accepted.');
      return;
    }
    try {
      const text = await file.text();
      if (text.length > MAX_LOG_CHARS) {
        setFormError(
          `That file has ${text.length.toLocaleString()} characters. The limit is ${MAX_LOG_CHARS.toLocaleString()}.`
        );
        return;
      }
      setRawLog(text);
      setUsedSample(false);
      setFileLabel(file.name);
      setFormError(null);
      diagnoseMutation.reset();
    } catch {
      setFormError('Could not read that file. Paste the log text instead.');
    }
  };

  const handleFileInput = (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    if (file) void loadFile(file);
    event.target.value = '';
  };

  const submit = async (event: React.FormEvent) => {
    event.preventDefault();
    setFormError(null);
    if (overLimit) {
      setFormError(
        `Logs are capped at ${MAX_LOG_CHARS.toLocaleString()} characters. Current input is ${rawLog.length.toLocaleString()}.`
      );
      return;
    }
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

    setSubmittedLog(rawLog);
    setSubmittedMeta({ jobName, stepName });
    diagnoseMutation.mutate(parsed.data);
  };

  const activeResult = diagnoseMutation.data;
  const provenance = activeResult
    ? resolveDiagnosisProvenance({
        source: activeResult.source,
        isFallback: activeResult.isFallback,
        provider: activeResult.provider,
      })
    : null;
  const providerLabel = activeResult?.provider ?? provenance?.detail ?? null;
  const confidence = describeConfidence(activeResult?.confidence);
  const activeError = diagnoseMutation.error
    ? describeApiFailure(diagnoseMutation.error, 'Could not diagnose this log. Your input is preserved.')
    : null;
  const errorStatus = diagnoseMutation.error instanceof ApiError ? diagnoseMutation.error.status : 0;
  const requestId = diagnoseMutation.error instanceof ApiError ? diagnoseMutation.error.requestId : undefined;
  const activeErrorTitle =
    errorStatus === 413
      ? 'Log exceeds the 500,000 character limit'
      : errorStatus === 429
        ? 'Rate limit reached'
        : errorStatus >= 500
          ? 'Diagnosis service unavailable'
          : 'Diagnosis failed';
  const isDiagnosing = diagnoseMutation.isPending;
  const rootCauseText = activeResult
    ? activeResult.rootCause ?? activeResult.diagnosis.root_cause_clues
    : '';
  const evidenceLines = activeResult
    ? activeResult.evidence ?? activeResult.diagnosis.relevant_log_lines
    : [];
  const evidenceLineNumbers = evidenceLines.map((line) => line.line_number);
  const suggestedFix = activeResult
    ? activeResult.suggestedFix ?? activeResult.diagnosis.suggested_next_check
    : '';
  const reproCommand = activeResult?.diagnosis.local_repro_command ?? null;
  const nextChecks = activeResult?.diagnosis.recommended_next_checks ?? [];
  const resultLog = submittedLog ?? rawLog;
  const resultMeta = submittedMeta ?? { jobName, stepName };
  const fixPrompt = activeResult
    ? buildFixPrompt({
        title: `${resultMeta.jobName} / ${resultMeta.stepName}`,
        rootCause: rootCauseText,
        evidence: evidenceLines,
        suggestedFix,
        reproCommand,
        signatureHash: activeResult.signatureHash,
        provenanceLabel: provenance ? `${provenance.badgeLabel}${providerLabel ? ` (${providerLabel})` : ''}` : null,
        fallbackReason: activeResult.fallbackReason,
      })
    : '';
  const markdownSummary = activeResult
    ? buildDiagnosisMarkdownSummary({
        title: `${resultMeta.jobName} / ${resultMeta.stepName}`,
        rootCause: rootCauseText,
        evidence: evidenceLines,
        suggestedFix,
        reproCommand,
        signatureHash: activeResult.signatureHash,
        provenanceLabel: provenance ? `${provenance.badgeLabel}${providerLabel ? ` (${providerLabel})` : ''}` : null,
        confidence: confidence.display,
        fallbackReason: activeResult.fallbackReason,
      })
    : '';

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
            : 'Diagnose a pasted CI log side by side with cited evidence, or open a stored signature.'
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
        body="Load a sample, choose a .log/.txt file, or paste up to 500,000 characters of CI output. Credentials are scrubbed automatically, and AI hypotheses stay clearly separate from verified log lines."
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
                    <Badge tone="neutral">Stored diagnosis</Badge>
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
                    <dd className="text-ink-secondary">Not retained with this signature</dd>
                  </div>
                  <div className="flex items-center justify-between gap-3">
                    <dt className="text-ink-muted">Confidence</dt>
                    <dd className="text-ink-secondary">Not recorded</dd>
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
                    Provider provenance and confidence were not retained for this signature. Treat the stored root cause as a hypothesis; log excerpts below are the verified record.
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
              <span className="text-[11px] text-ink-muted">Load a sample CI failure:</span>
              {SAMPLE_LOGS.map((sample) => (
                <Button
                  key={sample.id}
                  type="button"
                  size="sm"
                  variant="secondary"
                  aria-pressed={usedSample && jobName === sample.job}
                  onClick={() => applySample(sample.id)}
                >
                  {sample.label}
                </Button>
              ))}
            </div>

            <div className="flex flex-wrap items-center gap-2 border-t border-hairline/60 pt-3">
              <input
                ref={fileInputRef}
                type="file"
                accept=".log,.txt,text/plain"
                aria-label="Choose a log file"
                className="sr-only"
                onChange={handleFileInput}
                data-testid="adhoc-file-input"
              />
              <Button
                type="button"
                size="sm"
                variant="ghost"
                onClick={() => fileInputRef.current?.click()}
              >
                Choose .log or .txt file
              </Button>
              <span className="text-[11px] text-ink-muted">
                or drop a log file into the box below. Engine: backend diagnostic pipeline (gateway-routed AI with deterministic fallback).
              </span>
              {fileLabel ? (
                <Badge tone="neutral" mono>
                  {fileLabel}
                </Badge>
              ) : null}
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
              hint="ANSI escapes and secrets are stripped before analysis. Maximum 500,000 characters."
              error={formError ?? undefined}
            >
              <div
                onDragOver={(event) => {
                  event.preventDefault();
                  setDragActive(true);
                }}
                onDragLeave={() => setDragActive(false)}
                onDrop={(event) => {
                  event.preventDefault();
                  setDragActive(false);
                  const file = event.dataTransfer.files?.[0];
                  if (file) void loadFile(file);
                }}
                className={
                  'rounded-md transition-colors duration-fast ease-standard ' +
                  (dragActive ? 'ring-2 ring-accent ring-offset-2 ring-offset-canvas' : '')
                }
              >
                <Textarea
                  id="raw-log"
                  data-tour="diagnose-log"
                  rows={9}
                  value={rawLog}
                  onChange={(event) => {
                    setRawLog(event.target.value);
                    setUsedSample(false);
                    setFileLabel(null);
                  }}
                  className="font-mono text-xs"
                  spellCheck={false}
                  aria-describedby="raw-log-status"
                />
              </div>
            </Field>

            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="inline-flex flex-wrap items-center gap-1.5 text-xs text-ink-muted">
                <ContextualHelp
                  title={CONTEXTUAL_HELP_COPY.secretScrubbing.title}
                  body={CONTEXTUAL_HELP_COPY.secretScrubbing.body}
                />
                <span id="raw-log-status" aria-live="polite">
                  {usedSample
                    ? 'Example content is loaded. Edit or replace it before relying on the result.'
                    : fileLabel
                      ? `Loaded ${fileLabel}.`
                      : 'Pasted input is kept locally until you run a diagnosis.'}
                </span>
                <span className={overLimit ? 'font-medium text-danger' : 'text-ink-muted'}>
                  {rawLog.length.toLocaleString()} / {MAX_LOG_CHARS.toLocaleString()} characters ·{' '}
                  {logBytes.toLocaleString()} bytes
                </span>
              </span>
              <Button
                type="submit"
                variant="primary"
                loading={isDiagnosing}
                disabled={overLimit}
                data-tour="diagnose-submit"
              >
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
              setSubmittedLog(rawLog);
              setSubmittedMeta({ jobName, stepName });
              diagnoseMutation.mutate(parsed.data);
            }}
          />
          {requestId ? (
            <div className="mt-2 flex flex-wrap items-center gap-2 text-[11px] text-ink-muted">
              <span>
                Request ID: <code className="font-mono text-ink-secondary">{requestId}</code>
              </span>
              <CopyButton value={requestId} label="Copy request ID" />
            </div>
          ) : null}
        </div>
      ) : null}

      {activeResult && provenance ? (
        <div className="mt-4" data-tour="diagnose-result">
          <SplitInspector
            leftLabel={`Log evidence (${evidenceLines.length})`}
            rightLabel="Diagnosis"
            left={
              <Card className="overflow-hidden">
                <CardHeader
                  title="Scrubbed log evidence"
                  description="Pasted log shown with display masking. Cited lines from the diagnosis are highlighted."
                  actions={
                    <Badge tone="neutral" mono>
                      {evidenceLines.length} cited
                    </Badge>
                  }
                />
                <div className="space-y-3 px-5 pb-5">
                  <LogViewer
                    content={maskSecretsForDisplay(resultLog)}
                    highlightLines={evidenceLineNumbers}
                    focusedLine={focusedLine}
                    flashTick={flashTick}
                    maxHeight="26rem"
                    className="hp-enter"
                  />
                  {evidenceLines.length > 0 ? (
                    <ul className="space-y-2">
                      {evidenceLines.map((line, index) => (
                        <li key={`${line.line_number}-${index}`}>
                          <button
                            type="button"
                            onClick={() => {
                              setFocusedLine(line.line_number);
                              setFlashTick((tick) => tick + 1);
                            }}
                            className="hp-row-press surface-inset block w-full rounded-md px-3 py-2 text-left text-xs hover:border-[var(--hp-accent-border)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--hp-accent)]"
                          >
                            <div className="flex items-start gap-2">
                              <span className="shrink-0 font-mono text-[11px] text-accent">
                                L{line.line_number}
                              </span>
                              <span className="min-w-0 break-words font-mono text-[11px] text-ink-secondary">
                                {maskSecretsForDisplay(line.content)}
                              </span>
                            </div>
                            {line.explanation ? (
                              <p className="mt-1 text-[11px] leading-relaxed text-ink-muted">
                                {line.explanation}
                              </p>
                            ) : null}
                          </button>
                        </li>
                      ))}
                    </ul>
                  ) : (
                    <InlineNotice tone="neutral">
                      No exact log lines were cited. Inspect the log above before acting on the diagnosis.
                    </InlineNotice>
                  )}
                </div>
              </Card>
            }
            right={
              <Card variant="focus" className="overflow-hidden">
                <CardHeader
                  title="Diagnosis result"
                  description={`Fingerprint ${activeResult.signatureHash.slice(0, 32)}…`}
                  actions={
                    <>
                      <span data-testid="provenance-badge" data-provenance={provenance.key}>
                        <Badge tone={provenance.tone}>{provenance.badgeLabel}</Badge>
                      </span>
                      {providerLabel ? (
                        <Badge tone={provenance.key === 'fallback' ? 'warning' : 'accent'} mono>
                          {providerLabel}
                        </Badge>
                      ) : null}
                      <CopyButton value={activeResult.signatureHash} label="Copy fingerprint" />
                    </>
                  }
                />
                <div className="space-y-4 px-5 pb-5">
                  <div className="flex flex-wrap items-center gap-2 rounded-md border border-hairline bg-inset/60 px-3 py-2 text-xs">
                    <span className="font-medium text-ink-secondary">Provenance</span>
                    <Badge tone={provenance.tone}>{provenance.label}</Badge>
                    <span className="ml-auto inline-flex flex-wrap items-center gap-1.5">
                      <span className="text-ink-muted">Confidence</span>
                      <Badge tone={confidence.percent === null ? 'neutral' : 'info'}>
                        {confidence.display}
                      </Badge>
                    </span>
                  </div>
                  {confidence.reasoning ? (
                    <p className="-mt-2 text-[11px] leading-relaxed text-ink-muted">
                      Confidence reasoning: {confidence.reasoning}
                    </p>
                  ) : null}

                  {provenance.key === 'fallback' ? (
                    <InlineNotice tone="warning" title="Heuristic fallback used">
                      {activeResult.fallbackReason ??
                        'This diagnosis came from the deterministic rule engine. The specific fallback reason was not returned with this response. Treat it as a structural reading of the log, not a model analysis.'}
                    </InlineNotice>
                  ) : provenance.key === 'cache' ? (
                    <InlineNotice tone="info" title="Cached diagnosis reused">
                      A stored diagnosis matched this failure signature. Confirm it still fits the cited log lines.
                    </InlineNotice>
                  ) : (
                    <div className="flex flex-wrap items-center gap-2 rounded-md border border-hairline bg-inset/60 px-3 py-2 text-xs text-ink-secondary">
                      <Badge tone="accent">Inference</Badge>
                      <span>
                        Generated from this log only. The root cause below is an inference; the cited log lines are the verified record.
                      </span>
                    </div>
                  )}

                  <div>
                    <p className="text-xs font-medium text-ink-secondary">Root cause</p>
                    <p className="mt-1 text-sm leading-relaxed text-ink">{rootCauseText}</p>
                  </div>

                  {suggestedFix ? (
                    <div>
                      <div className="mb-1 flex items-center justify-between gap-2">
                        <p className="text-xs font-medium text-ink-secondary">Suggested fix</p>
                        <CopyButton value={suggestedFix} label="Copy fix" />
                      </div>
                      <pre className="surface-inset max-h-40 overflow-auto whitespace-pre-wrap break-words rounded p-3 font-mono text-xs leading-relaxed text-ink">
                        {suggestedFix}
                      </pre>
                    </div>
                  ) : null}

                  <div className="flex flex-wrap gap-2 text-xs">
                    {activeResult.confidence ? (
                      <Badge tone="neutral">
                        confidence{' '}
                        {Math.round(
                          activeResult.confidence.score <= 1
                            ? activeResult.confidence.score * 100
                            : activeResult.confidence.score
                        )}
                        %
                      </Badge>
                    ) : null}
                    {activeResult.source ? (
                      <Badge tone="neutral" mono>
                        {activeResult.source}
                      </Badge>
                    ) : null}
                    {activeResult.detectedFramework ? (
                      <Badge tone="neutral" mono>
                        {activeResult.detectedFramework}
                      </Badge>
                    ) : null}
                    {activeResult.detectedExitCode !== null &&
                    activeResult.detectedExitCode !== undefined ? (
                      <Badge tone="neutral" mono>
                        exit {activeResult.detectedExitCode}
                      </Badge>
                    ) : null}
                    <Badge tone="accent">flakiness {activeResult.flakinessScore}%</Badge>
                  </div>

                  {nextChecks.length > 0 ? (
                    <div>
                      <p className="text-xs font-medium text-ink-secondary">Recommended next checks</p>
                      <ul className="mt-1.5 space-y-1.5">
                        {nextChecks.map((check) => (
                          <li key={check} className="flex gap-2 text-xs text-ink-secondary">
                            <ArrowUpRight className="mt-0.5 h-3.5 w-3.5 shrink-0 text-accent" aria-hidden />
                            <span>{check}</span>
                          </li>
                        ))}
                      </ul>
                    </div>
                  ) : null}

                  {reproCommand ? (
                    <div>
                      <div className="flex items-center justify-between">
                        <p className="text-xs font-medium text-ink-secondary">Reproduction command</p>
                        <CopyButton value={reproCommand} label="Copy command" />
                      </div>
                      <pre className="surface-inset mt-1 overflow-auto rounded p-2.5 font-mono text-xs text-success">
                        {reproCommand}
                      </pre>
                    </div>
                  ) : (
                    <InlineNotice tone="neutral" title="No reproduction command">
                      The pipeline could not derive a command from this log. Add the failing command to the log
                      excerpt to improve the result.
                    </InlineNotice>
                  )}

                  <div className="flex flex-wrap items-center gap-2 border-t border-hairline pt-4">
                    <CopyButton value={fixPrompt} label="Copy Fix Prompt" />
                    <CopyButton value={markdownSummary} label="Copy Markdown Summary" />
                    {activeResult.signatureHash ? (
                      <Link
                        to={ROUTES.investigation(activeResult.signatureHash)}
                        className="inline-flex h-7 items-center gap-1 rounded-md px-2 text-xs font-medium text-accent hover:bg-overlay"
                      >
                        Open signature history
                        <ArrowUpRight className="h-3.5 w-3.5" aria-hidden />
                      </Link>
                    ) : null}
                  </div>
                </div>
              </Card>
            }
          />
        </div>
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
