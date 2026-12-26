import React, { useEffect, useState } from 'react';
import { motion } from 'motion/react';
import { useSearchParams } from 'react-router-dom';
import { useQueryClient } from '@tanstack/react-query';
import {
  Download,
  Lock,
  MessageSquarePlus,
  Paperclip,
  Send,
  ShieldAlert,
  ShieldCheck,
} from 'lucide-react';
import { Button, Card, EmptyState, PageHeader, Spinner } from '../../components/ui/primitives';
import { useToast } from '../../components/ui/feedback';
import { api } from '../../api/client';
import {
  queryKeys,
  useFeedbackCapabilitiesQuery,
  useFeedbackDetailQuery,
  useFeedbackListQuery,
  useSecurityReportDetailQuery,
  useSecurityReportsQuery,
} from '../../api/hooks';
import type { FeedbackCategory, FeedbackStatus } from '../../api/schema';
import { ROUTES } from '../../lib/routes';
import { cn } from '../../lib/cn';
import { useUiStore } from '../../store/useAppStore';
import { PriorityBadge, StatusBadge, formatBytes, formatLabel } from './FeedbackStatusBadge';
import { readImageAttachmentAsBase64 } from './diagnostics';
import { describeApiFailure } from '../../lib/api-errors';
import { Link } from 'react-router-dom';

export const FeedbackCenterPage: React.FC = () => {
  const [searchParams, setSearchParams] = useSearchParams();
  const initialTab = searchParams.get('tab') === 'security' ? 'security' : 'feedback';
  const initialId = searchParams.get('id');

  const [activeTab, setActiveTab] = useState<'feedback' | 'security'>(initialTab);
  const [statusFilter, setStatusFilter] = useState<string>('all');
  const [categoryFilter, setCategoryFilter] = useState<string>('all');
  const [selectedFeedbackId, setSelectedFeedbackId] = useState<string | null>(
    initialTab === 'feedback' ? initialId : null
  );
  const [selectedSecurityId, setSelectedSecurityId] = useState<string | null>(
    initialTab === 'security' ? initialId : null
  );
  const [replyText, setReplyText] = useState('');
  const [replyBusy, setReplyBusy] = useState(false);
  const [attachBusy, setAttachBusy] = useState(false);

  const openFeedbackModal = useUiStore((s) => s.openFeedbackModal);
  const { push: toast } = useToast();
  const qc = useQueryClient();

  const capabilitiesQuery = useFeedbackCapabilitiesQuery(true);
  const fbListQuery = useFeedbackListQuery(
    {
      status: statusFilter !== 'all' ? (statusFilter as FeedbackStatus) : undefined,
      category: categoryFilter !== 'all' ? (categoryFilter as FeedbackCategory) : undefined,
      limit: 30,
    },
    true
  );
  const secListQuery = useSecurityReportsQuery({ limit: 30 }, activeTab === 'security');

  useEffect(() => {
    const paramId = searchParams.get('id');
    const paramTab = searchParams.get('tab');
    if (paramTab === 'security') {
      setActiveTab('security');
      if (paramId) setSelectedSecurityId(paramId);
    } else if (paramId) {
      setActiveTab('feedback');
      setSelectedFeedbackId(paramId);
    }
  }, [searchParams]);

  // Auto-select first item cleanly when list loads and none is selected
  useEffect(() => {
    if (
      activeTab === 'feedback' &&
      !selectedFeedbackId &&
      fbListQuery.data?.submissions &&
      fbListQuery.data.submissions.length > 0
    ) {
      setSelectedFeedbackId(fbListQuery.data.submissions[0].id);
    }
  }, [activeTab, selectedFeedbackId, fbListQuery.data]);

  useEffect(() => {
    if (
      activeTab === 'security' &&
      !selectedSecurityId &&
      secListQuery.data?.reports &&
      secListQuery.data.reports.length > 0
    ) {
      setSelectedSecurityId(secListQuery.data.reports[0].id);
    }
  }, [activeTab, selectedSecurityId, secListQuery.data]);

  const fbDetailQuery = useFeedbackDetailQuery(selectedFeedbackId, activeTab === 'feedback');
  const secDetailQuery = useSecurityReportDetailQuery(selectedSecurityId, activeTab === 'security');

  const switchTab = (next: 'feedback' | 'security') => {
    setActiveTab(next);
    setReplyText('');
    setSearchParams(next === 'security' ? { tab: 'security' } : {});
  };

  const handleSendClarification = async (event: React.FormEvent) => {
    event.preventDefault();
    const trimmed = replyText.trim();
    if (!trimmed) return;
    setReplyBusy(true);
    try {
      if (activeTab === 'feedback' && selectedFeedbackId) {
        await api.addFeedbackMessage(selectedFeedbackId, trimmed);
        setReplyText('');
        await qc.invalidateQueries({ queryKey: queryKeys.feedbackDetail(selectedFeedbackId) });
        await qc.invalidateQueries({ queryKey: ['feedback', 'list'] });
        toast({ title: 'Reply posted', tone: 'success' });
      } else if (activeTab === 'security' && selectedSecurityId) {
        await api.addSecurityReportMessage(selectedSecurityId, trimmed);
        setReplyText('');
        await qc.invalidateQueries({ queryKey: queryKeys.securityReportDetail(selectedSecurityId) });
        toast({ title: 'Confidential clarification added', tone: 'success' });
      }
    } catch (err) {
      toast({
        title: 'Unable to send message',
        description: err instanceof Error ? err.message : undefined,
        tone: 'danger',
      });
    } finally {
      setReplyBusy(false);
    }
  };

  const handleUploadAttachment = async (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file) return;
    setAttachBusy(true);
    try {
      const prepared = await readImageAttachmentAsBase64(file);
      if (activeTab === 'feedback' && selectedFeedbackId) {
        await api.uploadFeedbackAttachment(selectedFeedbackId, {
          filename: prepared.filename,
          contentBase64: prepared.contentBase64,
        });
        await qc.invalidateQueries({ queryKey: queryKeys.feedbackDetail(selectedFeedbackId) });
      } else if (activeTab === 'security' && selectedSecurityId) {
        await api.uploadSecurityAttachment(selectedSecurityId, {
          filename: prepared.filename,
          contentBase64: prepared.contentBase64,
        });
        await qc.invalidateQueries({ queryKey: queryKeys.securityReportDetail(selectedSecurityId) });
      }
      toast({ title: 'Attachment uploaded securely', tone: 'success' });
    } catch (err) {
      toast({
        title: 'Attachment rejected',
        description: describeApiFailure(err, 'Could not upload the attachment.'),
        tone: 'danger',
      });
    } finally {
      setAttachBusy(false);
    }
  };

  const canOpenAdmin =
    capabilitiesQuery.data?.capabilities?.isFeedbackAdmin ||
    capabilitiesQuery.data?.capabilities?.isSecurityReviewer;

  return (
    <div className="space-y-6">
      <PageHeader
        eyebrow="Support"
        title="Feedback Center"
        description="Track your bug reports, feature requests, team responses, and private security disclosures."
        actions={
        <>

          {canOpenAdmin ? (
            <Link
              to={ROUTES.adminFeedback}
              className="inline-flex h-8 items-center gap-1.5 rounded-md border border-hairline bg-overlay px-3 text-xs font-medium text-ink transition-colors hover:bg-raised"
            >
              <ShieldCheck className="h-3.5 w-3.5 text-accent" aria-hidden />
              <span>Admin Triage Console</span>
            </Link>
          ) : null}
          <Button
            variant="secondary"
            size="sm"
            onClick={() => openFeedbackModal('security_report')}
          >
            <ShieldAlert className="h-3.5 w-3.5 text-warning" aria-hidden />
            <span>Disclose Vulnerability</span>
          </Button>
          <Button
            variant="primary"
            size="sm"
            onClick={() => openFeedbackModal('bug_report')}
          >
            <MessageSquarePlus className="h-3.5 w-3.5" aria-hidden />
            <span>Submit Feedback</span>
          </Button>
        </>
        }
      />

      {/* Accessible Tabs per modern-web-guidance: horizontal scroll, never wraps, ARIA selected & hidden panels */}
      <div
        role="tablist"
        aria-label="Feedback views"
        className="flex gap-1 overflow-x-auto whitespace-nowrap border-b border-hairline"
      >
        <button
          id="tab-feedback-btn"
          type="button"
          role="tab"
          aria-selected={activeTab === 'feedback'}
          aria-controls="panel-feedback"
          onClick={() => switchTab('feedback')}
          className={cn(
            'relative shrink-0 px-3 py-2 text-xs font-medium transition-colors',
            activeTab === 'feedback'
              ? 'text-ink'
              : 'text-ink-muted hover:text-ink'
          )}
        >
          My Feedback &amp; Bugs ({fbListQuery.data?.total ?? 0})
          {activeTab === 'feedback' ? (
            <motion.span
              layoutId="feedback-tab-underline"
              className="absolute inset-x-0 bottom-0 h-0.5 rounded-full bg-accent"
              aria-hidden
            />
          ) : null}
        </button>

        <button
          id="tab-security-btn"
          type="button"
          role="tab"
          aria-selected={activeTab === 'security'}
          aria-controls="panel-security"
          onClick={() => switchTab('security')}
          className={cn(
            'relative inline-flex shrink-0 items-center gap-1.5 px-3 py-2 text-xs font-medium transition-colors',
            activeTab === 'security'
              ? 'text-ink'
              : 'text-ink-muted hover:text-ink'
          )}
        >
          <Lock className="h-3.5 w-3.5 text-warning" aria-hidden />
          <span>My Security Disclosures</span>
          {activeTab === 'security' ? (
            <motion.span
              layoutId="feedback-tab-underline"
              className="absolute inset-x-0 bottom-0 h-0.5 rounded-full bg-warning"
              aria-hidden
            />
          ) : null}
        </button>
      </div>

      {/* Panel 1: Ordinary Feedback & Bugs */}
      <section
        id="panel-feedback"
        role="tabpanel"
        aria-labelledby="tab-feedback-btn"
        hidden={activeTab !== 'feedback'}
        className="space-y-4"
      >
        <div className="flex flex-wrap items-center gap-2">
          <label className="sr-only" htmlFor="fb-filter-category">
            Filter by category
          </label>
          <select
            id="fb-filter-category"
            value={categoryFilter}
            onChange={(e) => {
              setCategoryFilter(e.target.value);
              setSelectedFeedbackId(null);
            }}
            className="h-8 rounded-md border border-hairline bg-inset px-2.5 text-xs text-ink"
          >
            <option value="all">All categories</option>
            <option value="bug_report">Bug Report</option>
            <option value="feature_request">Feature Request</option>
            <option value="general_feedback">General Feedback</option>
            <option value="improvement">Improvement</option>
            <option value="performance">Performance</option>
          </select>

          <label className="sr-only" htmlFor="fb-filter-status">
            Filter by status
          </label>
          <select
            id="fb-filter-status"
            value={statusFilter}
            onChange={(e) => {
              setStatusFilter(e.target.value);
              setSelectedFeedbackId(null);
            }}
            className="h-8 rounded-md border border-hairline bg-inset px-2.5 text-xs text-ink"
          >
            <option value="all">All statuses</option>
            <option value="submitted">Submitted</option>
            <option value="under_review">Under Review</option>
            <option value="planned">Planned</option>
            <option value="in_progress">In Progress</option>
            <option value="awaiting_user">Awaiting User</option>
            <option value="resolved">Resolved</option>
            <option value="closed">Closed</option>
            <option value="declined">Declined</option>
          </select>
        </div>

        {fbListQuery.isLoading ? (
          <div className="flex items-center justify-center py-12">
            <Spinner />
          </div>
        ) : !fbListQuery.data || fbListQuery.data.submissions.length === 0 ? (
          <EmptyState
            title="No feedback submissions yet"
            description="Report bugs, suggest improvements, or request features and track every update here."
            action={
              <Button variant="primary" size="sm" onClick={() => openFeedbackModal('bug_report')}>
                Submit Feedback
              </Button>
            }
          />
        ) : (
          <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
            {/* Submissions List */}
            <div className="space-y-2 lg:col-span-5">
              {fbListQuery.data.submissions.map((item) => {
                const selected = item.id === selectedFeedbackId;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => {
                      setSelectedFeedbackId(item.id);
                      setSearchParams({ id: item.id });
                    }}
                    className={cn(
                      'w-full rounded-lg border p-3 text-left transition-colors',
                      selected
                        ? 'border-accent/60 bg-accent/10'
                        : 'border-hairline bg-surface hover:bg-overlay/50'
                    )}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-mono text-[11px] text-ink-muted">{item.reference_id}</span>
                      <StatusBadge status={item.status} />
                    </div>
                    <p className="mt-1 truncate text-sm font-medium text-ink">{item.title}</p>
                    <div className="mt-2 flex flex-wrap items-center gap-2 text-[11px] text-ink-muted">
                      <span>{formatLabel(item.category)}</span>
                      <span>·</span>
                      <span>Updated {new Date(item.updated_at).toLocaleDateString()}</span>
                      {item.has_admin_response ? (
                        <span className="rounded bg-success/15 px-1.5 py-0.5 font-medium text-success">
                          Team Replied
                        </span>
                      ) : null}
                      {(item.attachment_count ?? 0) > 0 ? (
                        <span className="inline-flex items-center gap-0.5">
                          <Paperclip className="h-3 w-3" aria-hidden />
                          {item.attachment_count}
                        </span>
                      ) : null}
                    </div>
                  </button>
                );
              })}
            </div>

            {/* Submission Detail & Public Thread */}
            <Card className="p-4 lg:col-span-7">
              {fbDetailQuery.isLoading ? (
                <div className="flex items-center justify-center py-12">
                  <Spinner />
                </div>
              ) : !fbDetailQuery.data ? (
                <p className="text-xs text-ink-muted">Select a submission to inspect updates and history.</p>
              ) : (
                <section aria-label="Feedback submission details" className="space-y-4">
                  <div className="flex flex-wrap items-start justify-between gap-2 border-b border-hairline pb-3">
                    <div>
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="font-mono text-xs text-ink-muted">
                          {fbDetailQuery.data.submission.reference_id}
                        </span>
                        <StatusBadge status={fbDetailQuery.data.submission.status} />
                        <PriorityBadge value={fbDetailQuery.data.submission.priority} />
                      </div>
                      <h2 className="mt-1 text-base font-semibold text-ink">
                        {fbDetailQuery.data.submission.title}
                      </h2>
                      <p className="text-[11px] text-ink-muted">
                        {formatLabel(fbDetailQuery.data.submission.category)} · Submitted{' '}
                        {new Date(fbDetailQuery.data.submission.created_at).toLocaleString()}
                      </p>
                    </div>
                  </div>

                  <div className="space-y-2 text-xs text-ink-secondary">
                    <p className="whitespace-pre-wrap text-ink">{fbDetailQuery.data.submission.description}</p>
                    {fbDetailQuery.data.submission.steps_to_reproduce ? (
                      <div className="rounded border border-hairline bg-base/60 p-2.5">
                        <p className="mb-1 text-[11px] font-medium text-ink">Steps to Reproduce</p>
                        <p className="whitespace-pre-wrap">{fbDetailQuery.data.submission.steps_to_reproduce}</p>
                      </div>
                    ) : null}
                    {fbDetailQuery.data.submission.problem_statement ? (
                      <div className="rounded border border-hairline bg-base/60 p-2.5">
                        <p className="mb-1 text-[11px] font-medium text-ink">Problem Statement</p>
                        <p className="whitespace-pre-wrap">{fbDetailQuery.data.submission.problem_statement}</p>
                      </div>
                    ) : null}
                  </div>

                  {/* Attachments */}
                  <div className="space-y-2 border-t border-hairline pt-3">
                    <div className="flex items-center justify-between">
                      <span className="text-xs font-medium text-ink">
                        Attachments ({fbDetailQuery.data.attachments.length}/5)
                      </span>
                      <label className="inline-flex cursor-pointer items-center gap-1.5 rounded border border-hairline bg-overlay px-2 py-1 text-[11px] font-medium text-ink hover:bg-raised">
                        <Paperclip className="h-3 w-3" aria-hidden />
                        <span>{attachBusy ? 'Uploading...' : 'Add Screenshot'}</span>
                        <input
                          type="file"
                          accept=".png,.jpg,.jpeg,.webp,image/png,image/jpeg,image/webp"
                          disabled={attachBusy}
                          onChange={handleUploadAttachment}
                          className="sr-only"
                        />
                      </label>
                    </div>
                    {fbDetailQuery.data.attachments.map((att) => (
                      <div
                        key={att.id}
                        className="flex items-center justify-between rounded border border-hairline bg-base/50 px-2.5 py-1.5 text-xs"
                      >
                        <span className="truncate font-mono text-[11px] text-ink">
                          {att.original_filename} · {formatBytes(att.file_size)}
                        </span>
                        <Button
                          type="button"
                          variant="ghost"
                          size="sm"
                          onClick={() =>
                            api.downloadProtectedAttachment(
                              `/api/feedback/${fbDetailQuery.data!.submission.id}/attachments/${att.id}`,
                              att.original_filename
                            )
                          }
                        >
                          <Download className="h-3.5 w-3.5" aria-hidden />
                          <span>Download</span>
                        </Button>
                      </div>
                    ))}
                  </div>

                  {/* Status History */}
                  {fbDetailQuery.data.statusHistory.length > 0 ? (
                    <div className="space-y-1.5 border-t border-hairline pt-3">
                      <p className="text-xs font-medium text-ink">Status History</p>
                      <ul className="space-y-1 text-[11px] text-ink-muted">
                        {fbDetailQuery.data.statusHistory.map((h) => (
                          <li key={h.id} className="flex items-center justify-between gap-2">
                            <span>
                              {h.previous_status ? `${formatLabel(h.previous_status)} → ` : ''}
                              <span className="font-medium text-ink">{formatLabel(h.new_status)}</span>
                            </span>
                            <span>{new Date(h.created_at).toLocaleString()}</span>
                          </li>
                        ))}
                      </ul>
                    </div>
                  ) : null}

                  {/* Conversation */}
                  <div className="space-y-3 border-t border-hairline pt-3">
                    <p className="text-xs font-medium text-ink">Conversation</p>
                    {fbDetailQuery.data.messages.length === 0 ? (
                      <p className="text-xs text-ink-muted">No updates yet. Add clarification details below if needed.</p>
                    ) : (
                      <div className="space-y-2">
                        {fbDetailQuery.data.messages.map((m) => {
                          const isOwn = m.author_profile_id === fbDetailQuery.data?.submission.user_profile_id;
                          return (
                            <div
                              key={m.id}
                              className={cn(
                                'rounded-md border p-2.5 text-xs',
                                isOwn ? 'border-hairline bg-base/50' : 'border-accent/40 bg-accent/10'
                              )}
                            >
                              <div className="mb-1 flex items-center justify-between text-[11px] text-ink-muted">
                                <span className="font-medium text-ink">
                                  {isOwn ? 'You' : m.author_username || 'Hopper Team'}
                                </span>
                                <span>{new Date(m.created_at).toLocaleString()}</span>
                              </div>
                              <p className="whitespace-pre-wrap text-ink">{m.message}</p>
                            </div>
                          );
                        })}
                      </div>
                    )}

                    <form onSubmit={handleSendClarification} className="flex gap-2">
                      <label htmlFor="fb-clarification-input" className="sr-only">
                        Add clarification message
                      </label>
                      <input
                        id="fb-clarification-input"
                        type="text"
                        value={replyText}
                        onChange={(e) => setReplyText(e.target.value)}
                        placeholder="Add clarification or answer a team question..."
                        className="h-9 flex-1 rounded-md border border-hairline bg-inset px-3 text-xs text-ink placeholder:text-ink-faint focus:border-accent focus:outline-none"
                      />
                      <Button type="submit" variant="primary" size="sm" loading={replyBusy}>
                        <Send className="h-3.5 w-3.5" aria-hidden />
                        <span>Send</span>
                      </Button>
                    </form>
                  </div>
                </section>
              )}
            </Card>
          </div>
        )}
      </section>

      {/* Panel 2: Confidential Security Reports */}
      <section
        id="panel-security"
        role="tabpanel"
        aria-labelledby="tab-security-btn"
        hidden={activeTab !== 'security'}
        className="space-y-4"
      >
        <div className="rounded-md border border-warning/30 bg-warning/10 px-3 py-2 text-xs text-ink-secondary">
          <strong className="font-medium text-ink">Private Disclosure Vault:</strong> Only you and authorized
          Hopper Security Reviewers can read your reports. Original disclosure evidence is immutable once submitted.
        </div>

        {secListQuery.isLoading ? (
          <div className="flex items-center justify-center py-12">
            <Spinner />
          </div>
        ) : !secListQuery.data || secListQuery.data.reports.length === 0 ? (
          <EmptyState
            title="No confidential security disclosures"
            description="Submit vulnerability reports privately with end-to-end encrypted storage."
            action={
              <Button variant="primary" size="sm" onClick={() => openFeedbackModal('security_report')}>
                Submit Security Disclosure
              </Button>
            }
          />
        ) : (
          <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
            <div className="space-y-2 lg:col-span-5">
              {secListQuery.data.reports.map((rep) => (
                <button
                  key={rep.id}
                  type="button"
                  onClick={() => {
                    setSelectedSecurityId(rep.id);
                    setSearchParams({ tab: 'security', id: rep.id });
                  }}
                  className={cn(
                    'w-full rounded-lg border p-3 text-left transition-colors',
                    rep.id === selectedSecurityId
                      ? 'border-warning/60 bg-warning/10'
                      : 'border-hairline bg-surface hover:bg-overlay/50'
                  )}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-mono text-[11px] text-ink-muted">{rep.reference_id}</span>
                    <div className="flex items-center gap-1.5">
                      <PriorityBadge value={rep.severity} />
                      <StatusBadge status={rep.status} />
                    </div>
                  </div>
                  <p className="mt-1 truncate text-sm font-medium text-ink">{rep.title}</p>
                  <p className="mt-1 text-[11px] text-ink-muted">{rep.affected_component}</p>
                </button>
              ))}
            </div>

            <Card className="p-4 lg:col-span-7">
              {secDetailQuery.isLoading ? (
                <div className="flex items-center justify-center py-12">
                  <Spinner />
                </div>
              ) : secDetailQuery.error ? (
                <p className="text-xs text-danger">
                  {describeApiFailure(secDetailQuery.error, 'Could not decrypt confidential report.')}
                </p>
              ) : !secDetailQuery.data ? (
                <p className="text-xs text-ink-muted">Select a security disclosure to view encrypted communication.</p>
              ) : (
                <section aria-label="Security disclosure details" className="space-y-4">
                  <div className="border-b border-hairline pb-3">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-mono text-xs text-ink-muted">
                        {secDetailQuery.data.report.reference_id}
                      </span>
                      <PriorityBadge value={secDetailQuery.data.report.severity} />
                      <StatusBadge status={secDetailQuery.data.report.status} />
                      <span className="rounded border border-hairline bg-base px-1.5 py-0.5 text-[10px] text-ink-muted">
                        Immutable Evidence Record
                      </span>
                    </div>
                    <h2 className="mt-1 text-base font-semibold text-ink">
                      {secDetailQuery.data.report.title}
                    </h2>
                    <p className="text-[11px] text-ink-muted">
                      Component: <span className="font-mono">{secDetailQuery.data.report.affected_component}</span>
                    </p>
                  </div>

                  <div className="space-y-2 text-xs">
                    <div>
                      <p className="font-medium text-ink">Description</p>
                      <p className="whitespace-pre-wrap text-ink-secondary">
                        {secDetailQuery.data.details.description}
                      </p>
                    </div>
                    <div>
                      <p className="font-medium text-ink">Reproduction Steps</p>
                      <p className="whitespace-pre-wrap text-ink-secondary">
                        {secDetailQuery.data.details.reproductionSteps}
                      </p>
                    </div>
                    <div>
                      <p className="font-medium text-ink">Potential Impact</p>
                      <p className="whitespace-pre-wrap text-ink-secondary">
                        {secDetailQuery.data.details.potentialImpact}
                      </p>
                    </div>
                  </div>

                  {/* Attachments */}
                  <div className="space-y-2 border-t border-hairline pt-3">
                    <div className="flex items-center justify-between">
                      <span className="text-xs font-medium text-ink">
                        Encrypted Evidence ({secDetailQuery.data.attachments.length}/5)
                      </span>
                      <label className="inline-flex cursor-pointer items-center gap-1.5 rounded border border-hairline bg-overlay px-2 py-1 text-[11px] font-medium text-ink hover:bg-raised">
                        <Paperclip className="h-3 w-3" aria-hidden />
                        <span>{attachBusy ? 'Encrypting...' : 'Add Evidence'}</span>
                        <input
                          type="file"
                          accept=".png,.jpg,.jpeg,.webp,image/png,image/jpeg,image/webp"
                          disabled={attachBusy}
                          onChange={handleUploadAttachment}
                          className="sr-only"
                        />
                      </label>
                    </div>
                    {secDetailQuery.data.attachments.map((att) => (
                      <div
                        key={att.id}
                        className="flex items-center justify-between rounded border border-hairline bg-base/50 px-2.5 py-1.5 text-xs"
                      >
                        <span className="truncate font-mono text-[11px] text-ink">
                          {att.original_filename} · {formatBytes(att.file_size)}
                        </span>
                        <Button
                          type="button"
                          variant="ghost"
                          size="sm"
                          onClick={() =>
                            api.downloadProtectedAttachment(
                              `/api/security-reports/${secDetailQuery.data!.report.id}/attachments/${att.id}`,
                              att.original_filename
                            )
                          }
                        >
                          <Download className="h-3.5 w-3.5" aria-hidden />
                          <span>Download</span>
                        </Button>
                      </div>
                    ))}
                  </div>

                  {/* Reporter <-> Security Reviewer encrypted conversation */}
                  <div className="space-y-3 border-t border-hairline pt-3">
                    <p className="text-xs font-medium text-ink">Confidential Thread</p>
                    {secDetailQuery.data.messages.map((m) => (
                      <div
                        key={m.id}
                        className="rounded-md border border-hairline bg-base/50 p-2.5 text-xs"
                      >
                        <div className="mb-1 flex items-center justify-between text-[11px] text-ink-muted">
                          <span className="font-medium text-ink">
                            {m.author_profile_id === secDetailQuery.data?.report.reporter_profile_id
                              ? 'You'
                              : m.author_username || 'Hopper Security Reviewer'}
                          </span>
                          <span>{new Date(m.created_at).toLocaleString()}</span>
                        </div>
                        <p className="whitespace-pre-wrap text-ink">{m.message}</p>
                      </div>
                    ))}

                    <form onSubmit={handleSendClarification} className="flex gap-2">
                      <label htmlFor="sec-clarification-input" className="sr-only">
                        Add confidential update
                      </label>
                      <input
                        id="sec-clarification-input"
                        type="text"
                        value={replyText}
                        onChange={(e) => setReplyText(e.target.value)}
                        placeholder="Add additional evidence notes for Security Reviewers..."
                        className="h-9 flex-1 rounded-md border border-hairline bg-inset px-3 text-xs text-ink placeholder:text-ink-faint focus:border-accent focus:outline-none"
                      />
                      <Button type="submit" variant="primary" size="sm" loading={replyBusy}>
                        <Send className="h-3.5 w-3.5" aria-hidden />
                        <span>Send</span>
                      </Button>
                    </form>
                  </div>
                </section>
              )}
            </Card>
          </div>
        )}
      </section>
    </div>
  );
};
