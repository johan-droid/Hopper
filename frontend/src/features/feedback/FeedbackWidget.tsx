import React, { useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  AlertTriangle,
  Bug,
  CheckCircle2,
  Lightbulb,
  Lock,
  MessageSquare,
  Paperclip,
  ShieldAlert,
  Sparkles,
  Trash2,
  Zap,
} from 'lucide-react';
import { NativeModal } from '../../components/ui/NativeModal';
import { Button, Input } from '../../components/ui/primitives';
import { useToast } from '../../components/ui/feedback';
import { api } from '../../api/client';
import {
  useFeedbackCapabilitiesQuery,
  useSubmitFeedbackMutation,
  useSubmitSecurityReportMutation,
} from '../../api/hooks';
import type {
  FeedbackCategory,
  FeedbackPriority,
  SecurityCategory,
  SecuritySeverity,
} from '../../api/schema';
import { ROUTES } from '../../lib/routes';
import { cn } from '../../lib/cn';
import { FeedbackModalCategory, useUiStore } from '../../store/useAppStore';
import { useWorkspace } from '../workspace/WorkspaceProvider';
import { collectSafeDiagnosticContext, readImageAttachmentAsBase64 } from './diagnostics';
import { describeApiFailure } from '../../lib/api-errors';

const CATEGORY_OPTIONS: Array<{
  id: FeedbackModalCategory;
  label: string;
  hint: string;
  icon: React.FC<{ className?: string }>;
}> = [
  { id: 'bug_report', label: 'Bug Report', hint: 'Broken workflow or UI issue', icon: Bug },
  { id: 'feature_request', label: 'Feature Request', hint: 'New capability idea', icon: Lightbulb },
  { id: 'general_feedback', label: 'General', hint: 'Share thoughts with Hopper', icon: MessageSquare },
  { id: 'improvement', label: 'Improvement', hint: 'UX or speed refinement', icon: Sparkles },
  { id: 'performance', label: 'Performance', hint: 'Slow page or high latency', icon: Zap },
  { id: 'security_report', label: 'Security Report', hint: 'Private vulnerability disclosure', icon: ShieldAlert },
];

const SECURITY_CATEGORIES: Array<{ value: SecurityCategory; label: string }> = [
  { value: 'broken_access_control', label: 'Broken Access Control' },
  { value: 'authorization_idor', label: 'Authorization / IDOR' },
  { value: 'authentication', label: 'Authentication Vulnerability' },
  { value: 'sql_injection', label: 'SQL Injection' },
  { value: 'xss', label: 'Cross-Site Scripting (XSS)' },
  { value: 'ssrf', label: 'Server-Side Request Forgery (SSRF)' },
  { value: 'information_disclosure', label: 'Information Disclosure' },
  { value: 'cryptographic_weakness', label: 'Cryptographic Weakness' },
  { value: 'business_logic', label: 'Business Logic Vulnerability' },
  { value: 'other', label: 'Other Security Issue' },
];

export const FeedbackWidget: React.FC = () => {
  const open = useUiStore((s) => s.feedbackModalOpen);
  const initialCategory = useUiStore((s) => s.feedbackInitialCategory);
  const closeModal = useUiStore((s) => s.closeFeedbackModal);
  const { workspace } = useWorkspace();
  const { push: toast } = useToast();
  const navigate = useNavigate();

  const capabilitiesQuery = useFeedbackCapabilitiesQuery(open);
  const submitFeedback = useSubmitFeedbackMutation();
  const submitSecurity = useSubmitSecurityReportMutation();

  const [category, setCategory] = useState<FeedbackModalCategory>(initialCategory);
  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [priority, setPriority] = useState<FeedbackPriority>('medium');
  const [affectedRoute, setAffectedRoute] = useState('');
  const [stepsToReproduce, setStepsToReproduce] = useState('');
  const [expectedBehavior, setExpectedBehavior] = useState('');
  const [actualBehavior, setActualBehavior] = useState('');
  const [problemStatement, setProblemStatement] = useState('');
  const [includeDiagnostics, setIncludeDiagnostics] = useState(true);
  const [showDiagPreview, setShowDiagPreview] = useState(false);

  // Security disclosure fields
  const [secCategory, setSecCategory] = useState<SecurityCategory>('broken_access_control');
  const [affectedComponent, setAffectedComponent] = useState('');
  const [severity, setSeverity] = useState<SecuritySeverity>('high');
  const [reproductionSteps, setReproductionSteps] = useState('');
  const [potentialImpact, setPotentialImpact] = useState('');
  const [pocDescription, setPocDescription] = useState('');

  // Optional screenshot attachment
  const [attachment, setAttachment] = useState<{
    filename: string;
    contentBase64: string;
    fileSize: number;
  } | null>(null);
  const [attachmentError, setAttachmentError] = useState<string | null>(null);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [uploadingAttachment, setUploadingAttachment] = useState(false);
  const [receipt, setReceipt] = useState<{
    id: string;
    referenceId: string;
    isSecurity: boolean;
  } | null>(null);

  const idemKeyRef = useRef<string>(
    typeof crypto !== 'undefined' && crypto.randomUUID ? crypto.randomUUID() : `${Date.now()}-${Math.random()}`
  );

  useEffect(() => {
    if (open) {
      setCategory(initialCategory);
      setAffectedRoute(typeof window !== 'undefined' ? window.location.pathname : '/app/overview');
      setSubmitError(null);
      setAttachmentError(null);
      setReceipt(null);
      idemKeyRef.current =
        typeof crypto !== 'undefined' && crypto.randomUUID ? crypto.randomUUID() : `${Date.now()}-${Math.random()}`;
    }
  }, [open, initialCategory]);

  const diagnosticPreview = useMemo(
    () => collectSafeDiagnosticContext(workspace?.id ?? null),
    [workspace?.id, open]
  );

  const resetForm = () => {
    setTitle('');
    setDescription('');
    setPriority('medium');
    setStepsToReproduce('');
    setExpectedBehavior('');
    setActualBehavior('');
    setProblemStatement('');
    setAffectedComponent('');
    setReproductionSteps('');
    setPotentialImpact('');
    setPocDescription('');
    setAttachment(null);
    setAttachmentError(null);
    setSubmitError(null);
  };

  const handleFileChange = async (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    event.target.value = '';
    setAttachmentError(null);
    if (!file) return;
    try {
      const prepared = await readImageAttachmentAsBase64(file);
      setAttachment({
        filename: prepared.filename,
        contentBase64: prepared.contentBase64,
        fileSize: prepared.fileSize,
      });
    } catch (err) {
      setAttachmentError(describeApiFailure(err, 'Invalid file attachment.'));
      setAttachment(null);
    }
  };

  const handleSubmit = async (event: React.FormEvent) => {
    event.preventDefault();
    setSubmitError(null);

    const trimmedTitle = title.trim();
    const trimmedDesc = description.trim();
    if (trimmedTitle.length < (category === 'security_report' ? 6 : 4)) {
      setSubmitError(
        category === 'security_report'
          ? 'Vulnerability title must be at least 6 characters.'
          : 'Title must be at least 4 characters.'
      );
      return;
    }

    if (category === 'security_report') {
      if (trimmedDesc.length < 20) {
        setSubmitError('Please provide at least 20 characters describing the vulnerability.');
        return;
      }
      if (affectedComponent.trim().length < 2) {
        setSubmitError('Please specify the affected endpoint, UI route, or component.');
        return;
      }
      if (reproductionSteps.trim().length < 10) {
        setSubmitError('Reproduction steps must be at least 10 characters.');
        return;
      }
      if (potentialImpact.trim().length < 5) {
        setSubmitError('Please describe the potential security impact.');
        return;
      }

      try {
        const res = await submitSecurity.mutateAsync({
          title: trimmedTitle,
          vulnerabilityCategory: secCategory,
          affectedComponent: affectedComponent.trim(),
          severity,
          description: trimmedDesc,
          reproductionSteps: reproductionSteps.trim(),
          potentialImpact: potentialImpact.trim(),
          pocDescription: pocDescription.trim() || null,
          idempotencyKey: idemKeyRef.current,
        });

        if (attachment && res.report?.id) {
          setUploadingAttachment(true);
          try {
            await api.uploadSecurityAttachment(res.report.id, {
              filename: attachment.filename,
              contentBase64: attachment.contentBase64,
            });
          } finally {
            setUploadingAttachment(false);
          }
        }

        setReceipt({ id: res.report.id, referenceId: res.report.reference_id, isSecurity: true });
        resetForm();
        toast({
          title: 'Security disclosure submitted privately',
          description: `Reference ${res.report.reference_id}`,
          tone: 'success',
        });
      } catch (err) {
        setSubmitError(
          describeApiFailure(err, 'Unable to submit confidential security report.')
        );
      }
      return;
    }

    if (trimmedDesc.length < 10) {
      setSubmitError('Description must be at least 10 characters.');
      return;
    }

    try {
      const fbCategory = category as FeedbackCategory;
      const res = await submitFeedback.mutateAsync({
        category: fbCategory,
        title: trimmedTitle,
        description: trimmedDesc,
        priority,
        workspaceId: workspace?.id ?? null,
        affectedRoute: affectedRoute.trim() || null,
        stepsToReproduce: fbCategory === 'bug_report' ? stepsToReproduce.trim() || null : null,
        expectedBehavior: fbCategory === 'bug_report' ? expectedBehavior.trim() || null : null,
        actualBehavior: fbCategory === 'bug_report' ? actualBehavior.trim() || null : null,
        problemStatement: fbCategory === 'feature_request' ? problemStatement.trim() || null : null,
        diagnosticContext:
          fbCategory === 'bug_report' && includeDiagnostics
            ? (diagnosticPreview as unknown as Record<string, unknown>)
            : undefined,
        idempotencyKey: idemKeyRef.current,
      });

      let attachmentWarning: string | null = null;
      if (attachment && res.submission?.id) {
        setUploadingAttachment(true);
        try {
          await api.uploadFeedbackAttachment(res.submission.id, {
            filename: attachment.filename,
            contentBase64: attachment.contentBase64,
          });
        } catch (uploadError) {
          attachmentWarning =
            uploadError instanceof Error
              ? uploadError.message
              : 'The screenshot could not be uploaded.';
        } finally {
          setUploadingAttachment(false);
        }
      }

      setReceipt({
        id: res.submission.id,
        referenceId: res.submission.reference_id,
        isSecurity: false,
      });
      resetForm();
      toast({
        title: 'Feedback submitted',
        description: attachmentWarning
          ? `Reference ${res.submission.reference_id}. Screenshot not uploaded: ${attachmentWarning} Add it from the Feedback Center.`
          : `Reference ${res.submission.reference_id}`,
        tone: attachmentWarning ? 'warning' : 'success',
      });
    } catch (err) {
      setSubmitError(describeApiFailure(err, 'Unable to submit feedback.'));
    }
  };

  const isBusy = submitFeedback.isPending || submitSecurity.isPending || uploadingAttachment;
  const securityStorageReady = capabilitiesQuery.data?.capabilities?.securityStorageConfigured ?? true;

  return (
    <NativeModal
      open={open}
      onClose={closeModal}
      title={category === 'security_report' ? 'Private Security Disclosure' : 'Send Feedback to Hopper'}
      description={
        category === 'security_report'
          ? 'Reports are encrypted at rest and routed exclusively to Hopper Security Reviewers.'
          : 'Share bug reports, feature requests, or workflow feedback with the Hopper engineering team.'
      }
      className="max-w-2xl"
    >
      {receipt ? (
        <div className="space-y-4 py-2" role="status">
          <div className="flex items-start gap-3 rounded-lg border border-success/30 bg-success/10 p-4">
            <CheckCircle2 className="mt-0.5 h-5 w-5 shrink-0 text-success" aria-hidden />
            <div className="space-y-1 text-sm">
              <p className="font-medium text-ink">
                {receipt.isSecurity ? 'Confidential Security Report Received' : 'Submission Received'}
              </p>
              <p className="text-xs text-ink-secondary">
                Reference ID: <span className="font-mono font-semibold text-ink">{receipt.referenceId}</span>
              </p>
              <p className="text-xs text-ink-muted">
                {receipt.isSecurity
                  ? 'Your report is stored in Hopper’s isolated encrypted disclosure vault and hidden from public feedback queues.'
                  : 'You can follow progress, attach additional evidence, and reply to updates in your Feedback Center.'}
              </p>
            </div>
          </div>
          <div className="flex items-center justify-end gap-2">
            <Button
              type="button"
              variant="secondary"
              size="sm"
              onClick={() => {
                setReceipt(null);
              }}
            >
              Submit Another
            </Button>
            <Button
              type="button"
              variant="primary"
              size="sm"
              onClick={() => {
                closeModal();
                navigate(
                  receipt.isSecurity
                    ? `${ROUTES.feedback}?tab=security&id=${encodeURIComponent(receipt.id)}`
                    : `${ROUTES.feedback}?id=${encodeURIComponent(receipt.id)}`
                );
              }}
            >
              View in Feedback Center
            </Button>
          </div>
        </div>
      ) : (
        <form onSubmit={handleSubmit} noValidate className="space-y-4">
          {/* Category Picker */}
          <fieldset className="space-y-1.5">
            <legend className="text-xs font-medium text-ink">Category</legend>
            <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
              {CATEGORY_OPTIONS.map((opt) => {
                const Icon = opt.icon;
                const active = category === opt.id;
                const isSec = opt.id === 'security_report';
                return (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => {
                      setCategory(opt.id);
                      setSubmitError(null);
                    }}
                    className={cn(
                      'flex flex-col items-start gap-0.5 rounded-md border px-2.5 py-2 text-left transition-colors',
                      active
                        ? isSec
                          ? 'border-warning/60 bg-warning/10 text-ink'
                          : 'border-accent/60 bg-accent/10 text-ink'
                        : 'border-hairline bg-base/50 text-ink-secondary hover:bg-overlay/60 hover:text-ink'
                    )}
                    aria-pressed={active}
                  >
                    <span className="flex items-center gap-1.5 text-xs font-medium">
                      <Icon className={cn('h-3.5 w-3.5', isSec ? 'text-warning' : 'text-accent')} />
                      {opt.label}
                    </span>
                    <span className="text-[11px] text-ink-muted">{opt.hint}</span>
                  </button>
                );
              })}
            </div>
          </fieldset>

          {/* Security Disclosure Advisory Banner */}
          {category === 'security_report' ? (
            <div className="space-y-2 rounded-md border border-warning/40 bg-warning/10 p-3 text-xs text-ink-secondary">
              <div className="flex items-center gap-2 font-medium text-ink">
                <Lock className="h-3.5 w-3.5 text-warning" aria-hidden />
                <span>Coordinated Vulnerability Disclosure Policy</span>
              </div>
              <p>
                Submit vulnerabilities privately here rather than in public issues. Only explicitly authorized
                Security Reviewers can decrypt these records. Do not test vulnerabilities against other users,
                external organizations, or production tenant data.
              </p>
              {!securityStorageReady ? (
                <p className="flex items-center gap-1.5 font-medium text-danger">
                  <AlertTriangle className="h-3.5 w-3.5" aria-hidden />
                  Server encryption key (`HOPPER_ENCRYPTION_KEY`) is currently unconfigured; submission will return 503.
                </p>
              ) : null}
            </div>
          ) : null}

          {submitError ? (
            <div role="status" className="rounded-md border border-danger/40 bg-danger/10 px-3 py-2 text-xs text-danger">
              {submitError}
            </div>
          ) : null}

          {/* Shared Title */}
          <div>
            <label htmlFor="feedback-title" className="mb-1 block text-xs font-medium text-ink">
              {category === 'security_report' ? 'Vulnerability Title' : 'Title'}{' '}
              <span aria-hidden className="text-danger">*</span>
            </label>
            <Input
              id="feedback-title"
              name="title"
              required
              maxLength={160}
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder={
                category === 'security_report'
                  ? 'e.g., Workspace member token retains access after role downgrade'
                  : category === 'bug_report'
                    ? 'e.g., Log viewer overflows container on narrow screens'
                    : 'Brief summary of your feedback'
              }
            />
          </div>

          {category === 'security_report' ? (
            <>
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div>
                  <label htmlFor="sec-category" className="mb-1 block text-xs font-medium text-ink">
                    Vulnerability Category <span aria-hidden className="text-danger">*</span>
                  </label>
                  <select
                    id="sec-category"
                    value={secCategory}
                    onChange={(e) => setSecCategory(e.target.value as SecurityCategory)}
                    className="h-9 w-full rounded-md border border-hairline bg-inset px-2.5 text-xs text-ink focus:border-accent focus:outline-none"
                  >
                    {SECURITY_CATEGORIES.map((c) => (
                      <option key={c.value} value={c.value}>
                        {c.label}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label htmlFor="sec-severity" className="mb-1 block text-xs font-medium text-ink">
                    Severity Assessment <span aria-hidden className="text-danger">*</span>
                  </label>
                  <select
                    id="sec-severity"
                    value={severity}
                    onChange={(e) => setSeverity(e.target.value as SecuritySeverity)}
                    className="h-9 w-full rounded-md border border-hairline bg-inset px-2.5 text-xs text-ink focus:border-accent focus:outline-none"
                  >
                    <option value="critical">Critical</option>
                    <option value="high">High</option>
                    <option value="medium">Medium</option>
                    <option value="low">Low</option>
                  </select>
                </div>
              </div>

              <div>
                <label htmlFor="sec-component" className="mb-1 block text-xs font-medium text-ink">
                  Affected Component / Endpoint <span aria-hidden className="text-danger">*</span>
                </label>
                <Input
                  id="sec-component"
                  maxLength={200}
                  value={affectedComponent}
                  onChange={(e) => setAffectedComponent(e.target.value)}
                  placeholder="e.g., /api/workspaces/:id/members or webhook signature handler"
                />
              </div>

              <div>
                <label htmlFor="feedback-description" className="mb-1 block text-xs font-medium text-ink">
                  Detailed Technical Description <span aria-hidden className="text-danger">*</span>
                </label>
                <textarea
                  id="feedback-description"
                  rows={3}
                  maxLength={8000}
                  value={description}
                  onChange={(e) => setDescription(e.target.value)}
                  placeholder="Describe the flaw clearly (stored encrypted at rest)."
                  className="w-full rounded-md border border-hairline bg-inset p-2.5 text-xs text-ink placeholder:text-ink-faint focus:border-accent focus:outline-none"
                />
              </div>

              <div>
                <label htmlFor="sec-repro" className="mb-1 block text-xs font-medium text-ink">
                  Reproduction Steps <span aria-hidden className="text-danger">*</span>
                </label>
                <textarea
                  id="sec-repro"
                  rows={3}
                  maxLength={8000}
                  value={reproductionSteps}
                  onChange={(e) => setReproductionSteps(e.target.value)}
                  placeholder="Step-by-step reproduction against an authorized test account..."
                  className="w-full rounded-md border border-hairline bg-inset p-2.5 text-xs text-ink placeholder:text-ink-faint focus:border-accent focus:outline-none"
                />
              </div>

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div>
                  <label htmlFor="sec-impact" className="mb-1 block text-xs font-medium text-ink">
                    Potential Impact <span aria-hidden className="text-danger">*</span>
                  </label>
                  <textarea
                    id="sec-impact"
                    rows={2}
                    maxLength={4000}
                    value={potentialImpact}
                    onChange={(e) => setPotentialImpact(e.target.value)}
                    placeholder="What could an attacker achieve?"
                    className="w-full rounded-md border border-hairline bg-inset p-2.5 text-xs text-ink placeholder:text-ink-faint focus:border-accent focus:outline-none"
                  />
                </div>
                <div>
                  <label htmlFor="sec-poc" className="mb-1 block text-xs font-medium text-ink">
                    Proof-of-Concept Notes <span className="font-normal text-ink-muted">(optional)</span>
                  </label>
                  <textarea
                    id="sec-poc"
                    rows={2}
                    maxLength={8000}
                    value={pocDescription}
                    onChange={(e) => setPocDescription(e.target.value)}
                    placeholder="Sanitized curl payload or request snippet"
                    className="w-full rounded-md border border-hairline bg-inset p-2.5 font-mono text-xs text-ink placeholder:text-ink-faint focus:border-accent focus:outline-none"
                  />
                </div>
              </div>
            </>
          ) : (
            <>
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div>
                  <label htmlFor="fb-priority" className="mb-1 block text-xs font-medium text-ink">
                    Impact / Priority
                  </label>
                  <select
                    id="fb-priority"
                    value={priority}
                    onChange={(e) => setPriority(e.target.value as FeedbackPriority)}
                    className="h-9 w-full rounded-md border border-hairline bg-inset px-2.5 text-xs text-ink focus:border-accent focus:outline-none"
                  >
                    <option value="low">Low — Minor inconvenience</option>
                    <option value="medium">Medium — Noticeable friction</option>
                    <option value="high">High — Blocks important workflow</option>
                    <option value="critical">Critical — Outage / severe blocker</option>
                  </select>
                </div>

                {category !== 'general_feedback' ? (
                  <div>
                    <label htmlFor="fb-route" className="mb-1 block text-xs font-medium text-ink">
                      Affected Page or Feature
                    </label>
                    <Input
                      id="fb-route"
                      maxLength={240}
                      value={affectedRoute}
                      onChange={(e) => setAffectedRoute(e.target.value)}
                      placeholder="/app/investigations"
                    />
                  </div>
                ) : null}
              </div>

              {category === 'feature_request' ? (
                <div>
                  <label htmlFor="fb-problem" className="mb-1 block text-xs font-medium text-ink">
                    What problem should this solve?
                  </label>
                  <textarea
                    id="fb-problem"
                    rows={2}
                    maxLength={3000}
                    value={problemStatement}
                    onChange={(e) => setProblemStatement(e.target.value)}
                    placeholder="Describe your workflow bottleneck or goal..."
                    className="w-full rounded-md border border-hairline bg-inset p-2.5 text-xs text-ink placeholder:text-ink-faint focus:border-accent focus:outline-none"
                  />
                </div>
              ) : null}

              <div>
                <label htmlFor="feedback-description" className="mb-1 block text-xs font-medium text-ink">
                  Description <span aria-hidden className="text-danger">*</span>
                </label>
                <textarea
                  id="feedback-description"
                  rows={3}
                  maxLength={5000}
                  value={description}
                  onChange={(e) => setDescription(e.target.value)}
                  placeholder="Share clear context so the team can act on it..."
                  className="w-full rounded-md border border-hairline bg-inset p-2.5 text-xs text-ink placeholder:text-ink-faint focus:border-accent focus:outline-none"
                />
              </div>

              {category === 'bug_report' ? (
                <>
                  <div>
                    <label htmlFor="fb-steps" className="mb-1 block text-xs font-medium text-ink">
                      Steps to Reproduce <span className="font-normal text-ink-muted">(optional)</span>
                    </label>
                    <textarea
                      id="fb-steps"
                      rows={2}
                      maxLength={4000}
                      value={stepsToReproduce}
                      onChange={(e) => setStepsToReproduce(e.target.value)}
                      placeholder="1. Navigate to... 2. Click..."
                      className="w-full rounded-md border border-hairline bg-inset p-2.5 text-xs text-ink placeholder:text-ink-faint focus:border-accent focus:outline-none"
                    />
                  </div>

                  <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                    <div>
                      <label htmlFor="fb-expected" className="mb-1 block text-xs font-medium text-ink">
                        Expected Behavior <span className="font-normal text-ink-muted">(optional)</span>
                      </label>
                      <Input
                        id="fb-expected"
                        maxLength={2000}
                        value={expectedBehavior}
                        onChange={(e) => setExpectedBehavior(e.target.value)}
                        placeholder="What should happen"
                      />
                    </div>
                    <div>
                      <label htmlFor="fb-actual" className="mb-1 block text-xs font-medium text-ink">
                        Actual Behavior <span className="font-normal text-ink-muted">(optional)</span>
                      </label>
                      <Input
                        id="fb-actual"
                        maxLength={2000}
                        value={actualBehavior}
                        onChange={(e) => setActualBehavior(e.target.value)}
                        placeholder="What happened instead"
                      />
                    </div>
                  </div>

                  {/* Opt-in / Inspectable non-sensitive diagnostic context */}
                  <div className="rounded-md border border-hairline bg-base/60 p-2.5 text-xs">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <label className="inline-flex cursor-pointer items-center gap-2 font-medium text-ink">
                        <input
                          type="checkbox"
                          checked={includeDiagnostics}
                          onChange={(e) => setIncludeDiagnostics(e.target.checked)}
                          className="accent-[rgb(var(--accent))]"
                        />
                        <span>Attach non-sensitive diagnostic metadata</span>
                      </label>
                      <button
                        type="button"
                        onClick={() => setShowDiagPreview((v) => !v)}
                        className="text-[11px] font-medium text-accent hover:underline"
                      >
                        {showDiagPreview ? 'Hide inspected fields' : 'Review shared fields'}
                      </button>
                    </div>
                    <p className="mt-1 text-[11px] text-ink-muted">
                      Includes app version, browser, OS, route, timestamp &amp; workspace ID. Tokens, cookies, and
                      environment secrets are never collected.
                    </p>
                    {showDiagPreview ? (
                      <pre className="mt-2 overflow-x-auto rounded border border-hairline bg-inset p-2 font-mono text-[11px] text-ink-secondary">
                        {JSON.stringify(diagnosticPreview, null, 2)}
                      </pre>
                    ) : null}
                  </div>
                </>
              ) : null}
            </>
          )}

          {/* Optional PNG/JPEG/WEBP attachment for Bug Reports or Security Disclosures */}
          {category === 'bug_report' || category === 'security_report' ? (
            <div className="space-y-1.5 rounded-md border border-hairline bg-base/50 p-2.5 text-xs">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <label htmlFor="fb-attachment-input" className="font-medium text-ink">
                  Optional Screenshot Attachment{' '}
                  <span className="font-normal text-ink-muted">(PNG, JPEG, or WEBP up to 2 MB)</span>
                </label>
                <label
                  htmlFor="fb-attachment-input"
                  className="inline-flex cursor-pointer items-center gap-1.5 rounded-md border border-hairline bg-overlay px-2.5 py-1 text-[11px] font-medium text-ink hover:bg-raised"
                >
                  <Paperclip className="h-3.5 w-3.5" aria-hidden />
                  <span>{attachment ? 'Replace Image' : 'Attach Image'}</span>
                </label>
                <input
                  id="fb-attachment-input"
                  type="file"
                  accept=".png,.jpg,.jpeg,.webp,image/png,image/jpeg,image/webp"
                  onChange={handleFileChange}
                  className="sr-only"
                />
              </div>
              {attachment ? (
                <div className="flex items-center justify-between rounded border border-hairline bg-inset px-2.5 py-1.5 text-[11px]">
                  <span className="truncate font-mono text-ink">
                    {attachment.filename} ({Math.round(attachment.fileSize / 1024)} KB)
                  </span>
                  <button
                    type="button"
                    onClick={() => setAttachment(null)}
                    aria-label="Remove attachment"
                    className="text-ink-muted hover:text-danger"
                  >
                    <Trash2 className="h-3.5 w-3.5" aria-hidden />
                  </button>
                </div>
              ) : null}
              {attachmentError ? (
                <p role="status" className="text-[11px] text-danger">
                  {attachmentError}
                </p>
              ) : null}
            </div>
          ) : null}

          <div className="flex items-center justify-between gap-2 border-t border-hairline pt-3">
            <Button
              type="button"
              variant="ghost"
              size="sm"
              onClick={() => {
                closeModal();
                navigate(ROUTES.feedback);
              }}
            >
              My Feedback History
            </Button>
            <div className="flex items-center gap-2">
              <Button type="button" variant="ghost" size="sm" onClick={closeModal}>
                Cancel
              </Button>
              <Button type="submit" variant="primary" size="sm" loading={isBusy}>
                {category === 'security_report' ? 'Submit Privately' : 'Submit Feedback'}
              </Button>
            </div>
          </div>
        </form>
      )}
    </NativeModal>
  );
};
