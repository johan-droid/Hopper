import React, { useEffect, useState } from 'react';
import { useSearchParams, Link } from 'react-router-dom';
import { useQueryClient } from '@tanstack/react-query';
import {
  BarChart3,
  Download,
  EyeOff,
  Lock,
  Search,
  Send,
  ShieldAlert,
  ShieldCheck,
} from 'lucide-react';
import { Button, Card, EmptyState, Input, PageHeader, Spinner } from '../../components/ui/primitives';
import { useToast } from '../../components/ui/feedback';
import { api } from '../../api/client';
import {
  queryKeys,
  useAdminFeedbackAnalyticsQuery,
  useAdminFeedbackDetailQuery,
  useAdminFeedbackInboxQuery,
  useAdminSecurityDetailQuery,
  useAdminSecurityInboxQuery,
  useFeedbackCapabilitiesQuery,
} from '../../api/hooks';
import type {
  FeedbackCategory,
  FeedbackPriority,
  FeedbackStatus,
  SecurityReportStatus,
  SecuritySeverity,
} from '../../api/schema';
import { ROUTES } from '../../lib/routes';
import { cn } from '../../lib/cn';
import { useDebouncedValue } from '../../hooks/useDebouncedValue';
import { PriorityBadge, StatusBadge, formatBytes, formatLabel } from './FeedbackStatusBadge';

export const FeedbackAdminPage: React.FC = () => {
  const [searchParams, setSearchParams] = useSearchParams();
  const capabilitiesQuery = useFeedbackCapabilitiesQuery(true);
  const isFeedbackAdmin = capabilitiesQuery.data?.capabilities?.isFeedbackAdmin ?? false;
  const isSecurityReviewer = capabilitiesQuery.data?.capabilities?.isSecurityReviewer ?? false;

  const requestedTab = searchParams.get('tab');
  const [activeTab, setActiveTab] = useState<'inbox' | 'analytics' | 'security'>(
    requestedTab === 'security'
      ? 'security'
      : requestedTab === 'analytics'
        ? 'analytics'
        : 'inbox'
  );

  // Admin Feedback Inbox filters
  const [search, setSearch] = useState('');
  const [category, setCategory] = useState<string>('all');
  const [status, setStatus] = useState<string>('all');
  const [priority, setPriority] = useState<string>('all');
  const [sort, setSort] = useState<'newest' | 'priority' | 'updated' | 'oldest'>('newest');
  const [selectedFeedbackId, setSelectedFeedbackId] = useState<string | null>(
    requestedTab !== 'security' ? searchParams.get('id') : null
  );

  // Feedback triage controls
  const [nextStatus, setNextStatus] = useState<FeedbackStatus>('submitted');
  const [nextPriority, setNextPriority] = useState<FeedbackPriority>('medium');
  const [duplicateOfId, setDuplicateOfId] = useState('');
  const [messageMode, setMessageMode] = useState<'public' | 'internal_note'>('public');
  const [replyMessage, setReplyMessage] = useState('');
  const [triageBusy, setTriageBusy] = useState(false);

  // Security Disclosures filters & controls
  const [secSearch, setSecSearch] = useState('');
  const [secStatus, setSecStatus] = useState<string>('all');
  const [secSeverity, setSecSeverity] = useState<string>('all');
  const [selectedSecurityId, setSelectedSecurityId] = useState<string | null>(
    requestedTab === 'security' ? searchParams.get('id') : null
  );
  const [nextSecStatus, setNextSecStatus] = useState<SecurityReportStatus>('submitted');
  const [nextSecSeverity, setNextSecSeverity] = useState<SecuritySeverity>('high');
  const [remediationNotes, setRemediationNotes] = useState('');
  const [secMessageMode, setSecMessageMode] = useState<'reporter_and_reviewers' | 'reviewer_internal'>(
    'reviewer_internal'
  );
  const [secReply, setSecReply] = useState('');

  const qc = useQueryClient();
  const { push: toast } = useToast();

  // Default tab alignment based on actual privileges
  useEffect(() => {
    if (!capabilitiesQuery.data) return;
    if (!isFeedbackAdmin && isSecurityReviewer) {
      setActiveTab('security');
    } else if (activeTab === 'security' && !isSecurityReviewer && isFeedbackAdmin) {
      setActiveTab('inbox');
    }
  }, [capabilitiesQuery.data, isFeedbackAdmin, isSecurityReviewer]);

  const debouncedSearch = useDebouncedValue(search);
  const debouncedSecSearch = useDebouncedValue(secSearch);

  const inboxQuery = useAdminFeedbackInboxQuery(
    {
      search: debouncedSearch.trim() || undefined,
      category: category !== 'all' ? (category as FeedbackCategory) : undefined,
      status: status !== 'all' ? (status as FeedbackStatus) : undefined,
      priority: priority !== 'all' ? (priority as FeedbackPriority) : undefined,
      sort,
      limit: 30,
    },
    isFeedbackAdmin && activeTab === 'inbox'
  );

  const analyticsQuery = useAdminFeedbackAnalyticsQuery(
    isFeedbackAdmin && activeTab === 'analytics'
  );
  const fbDetailQuery = useAdminFeedbackDetailQuery(
    selectedFeedbackId,
    isFeedbackAdmin && activeTab === 'inbox'
  );

  const secInboxQuery = useAdminSecurityInboxQuery(
    {
      search: debouncedSecSearch.trim() || undefined,
      status: secStatus !== 'all' ? (secStatus as SecurityReportStatus) : undefined,
      severity: secSeverity !== 'all' ? (secSeverity as SecuritySeverity) : undefined,
      limit: 30,
    },
    isSecurityReviewer && activeTab === 'security'
  );
  const secDetailQuery = useAdminSecurityDetailQuery(
    selectedSecurityId,
    isSecurityReviewer && activeTab === 'security'
  );

  useEffect(() => {
    if (fbDetailQuery.data?.submission) {
      setNextStatus(fbDetailQuery.data.submission.status);
      setNextPriority(fbDetailQuery.data.submission.priority);
      setDuplicateOfId(fbDetailQuery.data.submission.duplicate_of_id || '');
    }
  }, [fbDetailQuery.data?.submission?.id]);

  useEffect(() => {
    if (secDetailQuery.data?.report) {
      setNextSecStatus(secDetailQuery.data.report.status);
      setNextSecSeverity(secDetailQuery.data.report.severity);
      setRemediationNotes(secDetailQuery.data.report.remediation_notes || '');
    }
  }, [secDetailQuery.data?.report?.id]);

  const handleSaveFeedbackTriage = async () => {
    if (!selectedFeedbackId) return;
    setTriageBusy(true);
    try {
      await api.updateAdminFeedback(selectedFeedbackId, {
        status: nextStatus,
        priority: nextPriority,
        duplicateOfId: duplicateOfId.trim() ? duplicateOfId.trim() : null,
      });
      await qc.invalidateQueries({ queryKey: queryKeys.adminFeedbackDetail(selectedFeedbackId) });
      await qc.invalidateQueries({ queryKey: ['admin-feedback', 'list'] });
      await qc.invalidateQueries({ queryKey: queryKeys.adminFeedbackAnalytics });
      toast({ title: 'Triage state saved', tone: 'success' });
    } catch (err) {
      toast({
        title: 'Failed to update submission',
        description: err instanceof Error ? err.message : undefined,
        tone: 'danger',
      });
    } finally {
      setTriageBusy(false);
    }
  };

  const handleSendAdminFeedbackMessage = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!selectedFeedbackId || !replyMessage.trim()) return;
    setTriageBusy(true);
    try {
      await api.addAdminFeedbackMessage(selectedFeedbackId, {
        message: replyMessage.trim(),
        visibility: messageMode,
      });
      setReplyMessage('');
      await qc.invalidateQueries({ queryKey: queryKeys.adminFeedbackDetail(selectedFeedbackId) });
      await qc.invalidateQueries({ queryKey: ['admin-feedback', 'list'] });
      toast({
        title: messageMode === 'internal_note' ? 'Private internal note saved' : 'Public response sent',
        tone: 'success',
      });
    } catch (err) {
      toast({
        title: 'Failed to send message',
        description: err instanceof Error ? err.message : undefined,
        tone: 'danger',
      });
    } finally {
      setTriageBusy(false);
    }
  };

  const handleSaveSecurityTriage = async () => {
    if (!selectedSecurityId) return;
    setTriageBusy(true);
    try {
      await api.updateAdminSecurityReport(selectedSecurityId, {
        status: nextSecStatus,
        severity: nextSecSeverity,
        remediationNotes: remediationNotes.trim() || null,
      });
      await qc.invalidateQueries({ queryKey: queryKeys.adminSecurityDetail(selectedSecurityId) });
      await qc.invalidateQueries({ queryKey: ['admin-security', 'list'] });
      toast({ title: 'Security triage updated', tone: 'success' });
    } catch (err) {
      toast({
        title: 'Failed to update security disclosure',
        description: err instanceof Error ? err.message : undefined,
        tone: 'danger',
      });
    } finally {
      setTriageBusy(false);
    }
  };

  const handleSendSecurityMessage = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!selectedSecurityId || !secReply.trim()) return;
    setTriageBusy(true);
    try {
      await api.addAdminSecurityMessage(selectedSecurityId, {
        message: secReply.trim(),
        visibility: secMessageMode,
      });
      setSecReply('');
      await qc.invalidateQueries({ queryKey: queryKeys.adminSecurityDetail(selectedSecurityId) });
      toast({
        title:
          secMessageMode === 'reviewer_internal'
            ? 'Encrypted internal note recorded'
            : 'Encrypted reply sent to reporter',
        tone: 'success',
      });
    } catch (err) {
      toast({
        title: 'Failed to post encrypted message',
        description: err instanceof Error ? err.message : undefined,
        tone: 'danger',
      });
    } finally {
      setTriageBusy(false);
    }
  };

  if (capabilitiesQuery.isLoading) {
    return (
      <div className="flex items-center justify-center py-16">
        <Spinner />
      </div>
    );
  }

  if (!isFeedbackAdmin && !isSecurityReviewer) {
    return (
      <Card className="mx-auto max-w-lg p-6 text-center">
        <ShieldAlert className="mx-auto h-8 w-8 text-danger" aria-hidden />
        <h1 className="mt-3 text-base font-semibold text-ink">Restricted Administration Area</h1>
        <p className="mt-1 text-xs text-ink-secondary">
          Platform Feedback Administrator or Security Reviewer authorization is required. Ordinary workspace
          membership does not grant access to user feedback queues or security disclosures.
        </p>
        <div className="mt-4">
          <Link
            to={ROUTES.feedback}
            className="inline-flex h-8 items-center rounded-md bg-accent px-3 text-xs font-medium text-accent-contrast"
          >
            Go to User Feedback Center
          </Link>
        </div>
      </Card>
    );
  }

  return (
    <div className="space-y-6">
      <PageHeader
        eyebrow="Administration"
        title="Feedback & Triage Console"
        description="Strictly segregated administration workspace with separate Feedback Triage and Security Reviewer boundaries."
        actions={
          <Link
            to={ROUTES.feedback}
            className="inline-flex h-8 items-center rounded-md border border-hairline bg-overlay px-3 text-xs font-medium text-ink hover:bg-raised"
          >
            User View
          </Link>
        }
      />

      {/* Tabs */}
      <div
        role="tablist"
        aria-label="Administration sections"
        className="flex gap-1 overflow-x-auto whitespace-nowrap border-b border-hairline"
      >
        {isFeedbackAdmin ? (
          <>
            <button
              id="admin-tab-inbox"
              type="button"
              role="tab"
              aria-selected={activeTab === 'inbox'}
              aria-controls="admin-panel-inbox"
              onClick={() => {
                setActiveTab('inbox');
                setSearchParams({});
              }}
              className={cn(
                'shrink-0 border-b-2 px-3 py-2 text-xs font-medium transition-colors',
                activeTab === 'inbox' ? 'border-accent text-ink' : 'border-transparent text-ink-muted hover:text-ink'
              )}
            >
              Feedback Inbox
            </button>

            <button
              id="admin-tab-analytics"
              type="button"
              role="tab"
              aria-selected={activeTab === 'analytics'}
              aria-controls="admin-panel-analytics"
              onClick={() => {
                setActiveTab('analytics');
                setSearchParams({ tab: 'analytics' });
              }}
              className={cn(
                'inline-flex shrink-0 items-center gap-1.5 border-b-2 px-3 py-2 text-xs font-medium transition-colors',
                activeTab === 'analytics'
                  ? 'border-accent text-ink'
                  : 'border-transparent text-ink-muted hover:text-ink'
              )}
            >
              <BarChart3 className="h-3.5 w-3.5" aria-hidden />
              <span>Analytics</span>
            </button>
          </>
        ) : null}

        {isSecurityReviewer ? (
          <button
            id="admin-tab-security"
            type="button"
            role="tab"
            aria-selected={activeTab === 'security'}
            aria-controls="admin-panel-security"
            onClick={() => {
              setActiveTab('security');
              setSearchParams({ tab: 'security' });
            }}
            className={cn(
              'inline-flex shrink-0 items-center gap-1.5 border-b-2 px-3 py-2 text-xs font-medium transition-colors',
              activeTab === 'security' ? 'border-warning text-ink' : 'border-transparent text-ink-muted hover:text-ink'
            )}
          >
            <Lock className="h-3.5 w-3.5 text-warning" aria-hidden />
            <span>Confidential Security Disclosures</span>
          </button>
        ) : null}
      </div>

      {/* Feedback Inbox Panel */}
      {isFeedbackAdmin ? (
        <section
          id="admin-panel-inbox"
          role="tabpanel"
          aria-labelledby="admin-tab-inbox"
          hidden={activeTab !== 'inbox'}
          className="space-y-4"
        >
          {/* Filters */}
          <div className="flex flex-wrap items-center gap-2">
            <div className="relative min-w-[200px] flex-1">
              <Search className="pointer-events-none absolute left-2.5 top-2.5 h-3.5 w-3.5 text-ink-muted" aria-hidden />
              <Input
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search title, reference ID, description..."
                className="h-8 pl-8 text-xs"
                aria-label="Search feedback inbox"
              />
            </div>

            <select
              value={category}
              onChange={(e) => setCategory(e.target.value)}
              aria-label="Filter category"
              className="h-8 rounded-md border border-hairline bg-inset px-2 text-xs text-ink"
            >
              <option value="all">All categories</option>
              <option value="bug_report">Bug Report</option>
              <option value="feature_request">Feature Request</option>
              <option value="general_feedback">General Feedback</option>
              <option value="improvement">Improvement</option>
              <option value="performance">Performance</option>
            </select>

            <select
              value={status}
              onChange={(e) => setStatus(e.target.value)}
              aria-label="Filter status"
              className="h-8 rounded-md border border-hairline bg-inset px-2 text-xs text-ink"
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

            <select
              value={priority}
              onChange={(e) => setPriority(e.target.value)}
              aria-label="Filter priority"
              className="h-8 rounded-md border border-hairline bg-inset px-2 text-xs text-ink"
            >
              <option value="all">All priorities</option>
              <option value="critical">Critical</option>
              <option value="high">High</option>
              <option value="medium">Medium</option>
              <option value="low">Low</option>
            </select>

            <select
              value={sort}
              onChange={(e) => setSort(e.target.value as 'newest' | 'priority' | 'updated' | 'oldest')}
              aria-label="Sort order"
              className="h-8 rounded-md border border-hairline bg-inset px-2 text-xs text-ink"
            >
              <option value="newest">Newest</option>
              <option value="priority">Highest Priority</option>
              <option value="updated">Recently Updated</option>
              <option value="oldest">Oldest</option>
            </select>
          </div>

          <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
            {/* List */}
            <div className="space-y-2 lg:col-span-5">
              {inboxQuery.isLoading ? (
                <div className="flex justify-center py-10">
                  <Spinner />
                </div>
              ) : !inboxQuery.data || inboxQuery.data.submissions.length === 0 ? (
                <EmptyState
                  title="No matching submissions"
                  description="Adjust your search or filter criteria."
                />
              ) : (
                inboxQuery.data.submissions.map((item) => (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => setSelectedFeedbackId(item.id)}
                    className={cn(
                      'w-full rounded-lg border p-3 text-left transition-colors',
                      item.id === selectedFeedbackId
                        ? 'border-accent/60 bg-accent/10'
                        : 'border-hairline bg-surface hover:bg-overlay/50'
                    )}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-mono text-[11px] text-ink-muted">{item.reference_id}</span>
                      <div className="flex items-center gap-1.5">
                        <PriorityBadge value={item.priority} />
                        <StatusBadge status={item.status} />
                      </div>
                    </div>
                    <p className="mt-1 truncate text-sm font-medium text-ink">{item.title}</p>
                    <p className="mt-1 text-[11px] text-ink-muted">
                      {formatLabel(item.category)} · {item.submitter_username || 'User'} ·{' '}
                      {new Date(item.created_at).toLocaleDateString()}
                    </p>
                  </button>
                ))
              )}
            </div>

            {/* Triage Detail */}
            <Card className="p-4 lg:col-span-7">
              {!selectedFeedbackId ? (
                <p className="text-xs text-ink-muted">Select a submission from the inbox to triage and respond.</p>
              ) : fbDetailQuery.isLoading ? (
                <div className="flex justify-center py-12">
                  <Spinner />
                </div>
              ) : !fbDetailQuery.data ? (
                <p className="text-xs text-danger">Submission could not be loaded.</p>
              ) : (
                <div className="space-y-4">
                  <div className="flex flex-wrap items-start justify-between gap-2 border-b border-hairline pb-3">
                    <div>
                      <span className="font-mono text-xs text-ink-muted">
                        {fbDetailQuery.data.submission.reference_id}
                      </span>
                      <h2 className="mt-0.5 text-base font-semibold text-ink">
                        {fbDetailQuery.data.submission.title}
                      </h2>
                      <p className="text-[11px] text-ink-muted">
                        From {fbDetailQuery.data.submission.submitter_username || 'User'} (
                        {fbDetailQuery.data.submission.submitter_email || 'no email'}) ·{' '}
                        {formatLabel(fbDetailQuery.data.submission.category)}
                      </p>
                    </div>
                    <Button
                      variant="ghost"
                      size="sm"
                      onClick={() => navigator.clipboard?.writeText(fbDetailQuery.data!.submission.id)}
                    >
                      Copy ID
                    </Button>
                  </div>

                  {/* Triage Controls */}
                  <div className="grid grid-cols-1 gap-2 rounded-md border border-hairline bg-base/50 p-3 sm:grid-cols-3">
                    <div>
                      <label htmlFor="triage-status" className="mb-1 block text-[11px] font-medium text-ink">
                        Status
                      </label>
                      <select
                        id="triage-status"
                        value={nextStatus}
                        onChange={(e) => setNextStatus(e.target.value as FeedbackStatus)}
                        className="h-8 w-full rounded border border-hairline bg-inset px-2 text-xs text-ink"
                      >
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
                    <div>
                      <label htmlFor="triage-priority" className="mb-1 block text-[11px] font-medium text-ink">
                        Internal Priority
                      </label>
                      <select
                        id="triage-priority"
                        value={nextPriority}
                        onChange={(e) => setNextPriority(e.target.value as FeedbackPriority)}
                        className="h-8 w-full rounded border border-hairline bg-inset px-2 text-xs text-ink"
                      >
                        <option value="low">Low</option>
                        <option value="medium">Medium</option>
                        <option value="high">High</option>
                        <option value="critical">Critical</option>
                      </select>
                    </div>
                    <div>
                      <label htmlFor="triage-dup" className="mb-1 block text-[11px] font-medium text-ink">
                        Duplicate Of (UUID)
                      </label>
                      <Input
                        id="triage-dup"
                        value={duplicateOfId}
                        onChange={(e) => setDuplicateOfId(e.target.value)}
                        placeholder="Optional submission UUID"
                        className="h-8 text-xs font-mono"
                      />
                    </div>
                    <div className="sm:col-span-3 flex justify-end pt-1">
                      <Button variant="primary" size="sm" loading={triageBusy} onClick={handleSaveFeedbackTriage}>
                        Save Triage Changes
                      </Button>
                    </div>
                  </div>

                  {/* Description & Approved Diagnostics */}
                  <div className="space-y-2 text-xs">
                    <p className="whitespace-pre-wrap text-ink">{fbDetailQuery.data.submission.description}</p>
                    {Object.keys(fbDetailQuery.data.submission.diagnostic_context || {}).length > 0 ? (
                      <div className="rounded border border-hairline bg-inset p-2.5">
                        <p className="mb-1 text-[11px] font-medium text-ink">Diagnostic Context</p>
                        <pre className="overflow-x-auto font-mono text-[11px] text-ink-secondary">
                          {JSON.stringify(fbDetailQuery.data.submission.diagnostic_context, null, 2)}
                        </pre>
                      </div>
                    ) : null}
                  </div>

                  {/* Attachments */}
                  {fbDetailQuery.data.attachments.length > 0 ? (
                    <div className="space-y-1.5 border-t border-hairline pt-2">
                      <p className="text-xs font-medium text-ink">Attachments</p>
                      {fbDetailQuery.data.attachments.map((att) => (
                        <div
                          key={att.id}
                          className="flex items-center justify-between rounded border border-hairline bg-base/50 px-2.5 py-1.5 text-xs"
                        >
                          <span className="font-mono text-[11px] text-ink">
                            {att.original_filename} ({formatBytes(att.file_size)})
                          </span>
                          <Button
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
                  ) : null}

                  {/* Messages & Private Notes */}
                  <div className="space-y-2 border-t border-hairline pt-3">
                    <p className="text-xs font-medium text-ink">Thread &amp; Internal Notes</p>
                    {fbDetailQuery.data.messages.map((m) => (
                      <div
                        key={m.id}
                        className={cn(
                          'rounded-md border p-2.5 text-xs',
                          m.visibility === 'internal_note'
                            ? 'border-warning/40 bg-warning/10'
                            : 'border-hairline bg-base/50'
                        )}
                      >
                        <div className="mb-1 flex items-center justify-between text-[11px]">
                          <span className="font-medium text-ink">
                            {m.author_username || 'User'}
                            {m.visibility === 'internal_note' ? (
                              <span className="ml-2 inline-flex items-center gap-1 rounded bg-warning/20 px-1.5 py-0.5 text-[10px] font-semibold text-warning">
                                <EyeOff className="h-2.5 w-2.5" aria-hidden />
                                INTERNAL NOTE
                              </span>
                            ) : (
                              <span className="ml-2 rounded bg-accent/15 px-1.5 py-0.5 text-[10px] text-accent">
                                Public
                              </span>
                            )}
                          </span>
                          <span className="text-ink-muted">{new Date(m.created_at).toLocaleString()}</span>
                        </div>
                        <p className="whitespace-pre-wrap text-ink">{m.message}</p>
                      </div>
                    ))}

                    <form onSubmit={handleSendAdminFeedbackMessage} className="space-y-2 pt-2">
                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          onClick={() => setMessageMode('public')}
                          className={cn(
                            'rounded px-2.5 py-1 text-xs font-medium',
                            messageMode === 'public'
                              ? 'bg-accent text-accent-contrast'
                              : 'bg-overlay text-ink-secondary'
                          )}
                        >
                          Public Reply (Notifies User)
                        </button>
                        <button
                          type="button"
                          onClick={() => setMessageMode('internal_note')}
                          className={cn(
                            'rounded px-2.5 py-1 text-xs font-medium',
                            messageMode === 'internal_note'
                              ? 'bg-warning text-black'
                              : 'bg-overlay text-ink-secondary'
                          )}
                        >
                          Private Internal Note
                        </button>
                      </div>
                      {messageMode === 'internal_note' ? (
                        <p className="text-[11px] text-warning">
                          Internal notes stay strictly inside the admin team and never appear in the user Feedback Center.
                        </p>
                      ) : null}
                      <div className="flex gap-2">
                        <Input
                          value={replyMessage}
                          onChange={(e) => setReplyMessage(e.target.value)}
                          placeholder={
                            messageMode === 'internal_note'
                              ? 'Write a private triage note for admins...'
                              : 'Write a public reply to the submitter...'
                          }
                          aria-label="Admin response message"
                        />
                        <Button type="submit" variant="primary" size="sm" loading={triageBusy}>
                          <Send className="h-3.5 w-3.5" aria-hidden />
                          <span>Post</span>
                        </Button>
                      </div>
                    </form>
                  </div>
                </div>
              )}
            </Card>
          </div>
        </section>
      ) : null}

      {/* Analytics Panel (strictly excludes security_reports) */}
      {isFeedbackAdmin ? (
        <section
          id="admin-panel-analytics"
          role="tabpanel"
          aria-labelledby="admin-tab-analytics"
          hidden={activeTab !== 'analytics'}
          className="space-y-4"
        >
          {analyticsQuery.isLoading ? (
            <div className="flex justify-center py-12">
              <Spinner />
            </div>
          ) : analyticsQuery.data?.analytics ? (
            <>
              <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-6">
                {[
                  { label: 'Total Feedback', value: analyticsQuery.data.analytics.totalSubmissions },
                  { label: 'New', value: analyticsQuery.data.analytics.newSubmissions },
                  { label: 'Under Review', value: analyticsQuery.data.analytics.underReviewSubmissions },
                  { label: 'Open Bugs', value: analyticsQuery.data.analytics.openBugReports },
                  { label: 'Feature Requests', value: analyticsQuery.data.analytics.featureRequests },
                  {
                    label: 'Avg Resolution',
                    value:
                      analyticsQuery.data.analytics.avgResolutionHours !== null
                        ? `${analyticsQuery.data.analytics.avgResolutionHours}h`
                        : '—',
                  },
                ].map((kpi) => (
                  <Card key={kpi.label} className="p-3">
                    <p className="text-[11px] text-ink-muted">{kpi.label}</p>
                    <p className="mt-1 text-xl font-semibold text-ink">{kpi.value}</p>
                  </Card>
                ))}
              </div>

              <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
                <Card className="p-4 space-y-3">
                  <h2 className="text-xs font-semibold uppercase tracking-wide text-ink-muted">
                    By Category
                  </h2>
                  {analyticsQuery.data.analytics.byCategory.map((c) => (
                    <div key={c.category} className="flex items-center justify-between text-xs">
                      <span className="text-ink">{formatLabel(c.category)}</span>
                      <span className="font-mono text-ink-secondary">{c.count}</span>
                    </div>
                  ))}
                </Card>

                <Card className="p-4 space-y-3">
                  <h2 className="text-xs font-semibold uppercase tracking-wide text-ink-muted">
                    By Status (Security Reports Excluded)
                  </h2>
                  {analyticsQuery.data.analytics.byStatus.map((s) => (
                    <div key={s.status} className="flex items-center justify-between text-xs">
                      <StatusBadge status={s.status} />
                      <span className="font-mono text-ink-secondary">{s.count}</span>
                    </div>
                  ))}
                </Card>
              </div>
            </>
          ) : null}
        </section>
      ) : null}

      {/* Confidential Security Disclosures Panel (Security Reviewers ONLY) */}
      {isSecurityReviewer ? (
        <section
          id="admin-panel-security"
          role="tabpanel"
          aria-labelledby="admin-tab-security"
          hidden={activeTab !== 'security'}
          className="space-y-4"
        >
          <div className="flex items-center gap-2 rounded-md border border-warning/40 bg-warning/10 px-3 py-2 text-xs text-ink-secondary">
            <ShieldCheck className="h-4 w-4 shrink-0 text-warning" aria-hidden />
            <span>
              <strong className="font-medium text-ink">Restricted Security Reviewer Inbox:</strong> Every detail view
              records a mandatory audit entry. General feedback admins and workspace admins cannot view these records.
            </span>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <Input
              value={secSearch}
              onChange={(e) => setSecSearch(e.target.value)}
              placeholder="Search reference ID, component, title..."
              className="h-8 max-w-xs text-xs"
            />
            <select
              value={secSeverity}
              onChange={(e) => setSecSeverity(e.target.value)}
              aria-label="Filter severity"
              className="h-8 rounded-md border border-hairline bg-inset px-2 text-xs text-ink"
            >
              <option value="all">All severities</option>
              <option value="critical">Critical</option>
              <option value="high">High</option>
              <option value="medium">Medium</option>
              <option value="low">Low</option>
            </select>
            <select
              value={secStatus}
              onChange={(e) => setSecStatus(e.target.value)}
              aria-label="Filter security status"
              className="h-8 rounded-md border border-hairline bg-inset px-2 text-xs text-ink"
            >
              <option value="all">All statuses</option>
              <option value="submitted">Submitted</option>
              <option value="triaging">Triaging</option>
              <option value="confirmed">Confirmed</option>
              <option value="remediating">Remediating</option>
              <option value="resolved">Resolved</option>
              <option value="closed">Closed</option>
              <option value="invalid">Invalid</option>
            </select>
          </div>

          <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
            <div className="space-y-2 lg:col-span-5">
              {secInboxQuery.isLoading ? (
                <div className="flex justify-center py-10">
                  <Spinner />
                </div>
              ) : !secInboxQuery.data || secInboxQuery.data.reports.length === 0 ? (
                <EmptyState
                  title="No security disclosures"
                  description="No reports match your filters."
                />
              ) : (
                secInboxQuery.data.reports.map((rep) => (
                  <button
                    key={rep.id}
                    type="button"
                    onClick={() => setSelectedSecurityId(rep.id)}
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
                    <p className="mt-1 text-[11px] text-ink-muted">
                      {rep.affected_component} · Reporter: {rep.reporter_username || 'User'}
                    </p>
                  </button>
                ))
              )}
            </div>

            <Card className="p-4 lg:col-span-7">
              {!selectedSecurityId ? (
                <p className="text-xs text-ink-muted">Select a disclosure to decrypt and triage.</p>
              ) : secDetailQuery.isLoading ? (
                <div className="flex justify-center py-12">
                  <Spinner />
                </div>
              ) : secDetailQuery.error ? (
                <p className="text-xs text-danger">
                  {secDetailQuery.error instanceof Error ? secDetailQuery.error.message : 'Unable to decrypt report.'}
                </p>
              ) : !secDetailQuery.data ? null : (
                <div className="space-y-4">
                  <div className="border-b border-hairline pb-3">
                    <span className="font-mono text-xs text-ink-muted">
                      {secDetailQuery.data.report.reference_id}
                    </span>
                    <h2 className="mt-1 text-base font-semibold text-ink">
                      {secDetailQuery.data.report.title}
                    </h2>
                    <p className="text-[11px] text-ink-muted">
                      Category: {formatLabel(secDetailQuery.data.report.vulnerability_category)} · Component:{' '}
                      <span className="font-mono">{secDetailQuery.data.report.affected_component}</span>
                    </p>
                  </div>

                  {/* Triage Controls */}
                  <div className="grid grid-cols-1 gap-2 rounded-md border border-hairline bg-base/50 p-3 sm:grid-cols-2">
                    <div>
                      <label htmlFor="sec-triage-status" className="mb-1 block text-[11px] font-medium text-ink">
                        Investigation Status
                      </label>
                      <select
                        id="sec-triage-status"
                        value={nextSecStatus}
                        onChange={(e) => setNextSecStatus(e.target.value as SecurityReportStatus)}
                        className="h-8 w-full rounded border border-hairline bg-inset px-2 text-xs text-ink"
                      >
                        <option value="submitted">Submitted</option>
                        <option value="triaging">Triaging</option>
                        <option value="confirmed">Confirmed</option>
                        <option value="remediating">Remediating</option>
                        <option value="resolved">Resolved</option>
                        <option value="closed">Closed</option>
                        <option value="invalid">Invalid</option>
                      </select>
                    </div>
                    <div>
                      <label htmlFor="sec-triage-sev" className="mb-1 block text-[11px] font-medium text-ink">
                        Confirmed Severity
                      </label>
                      <select
                        id="sec-triage-sev"
                        value={nextSecSeverity}
                        onChange={(e) => setNextSecSeverity(e.target.value as SecuritySeverity)}
                        className="h-8 w-full rounded border border-hairline bg-inset px-2 text-xs text-ink"
                      >
                        <option value="critical">Critical</option>
                        <option value="high">High</option>
                        <option value="medium">Medium</option>
                        <option value="low">Low</option>
                      </select>
                    </div>
                    <div className="sm:col-span-2">
                      <label htmlFor="sec-remediation" className="mb-1 block text-[11px] font-medium text-ink">
                        Remediation Notes
                      </label>
                      <Input
                        id="sec-remediation"
                        value={remediationNotes}
                        onChange={(e) => setRemediationNotes(e.target.value)}
                        placeholder="Commit SHA, advisory tracking, fix summary..."
                        className="h-8 text-xs"
                      />
                    </div>
                    <div className="sm:col-span-2 flex justify-end pt-1">
                      <Button variant="primary" size="sm" loading={triageBusy} onClick={handleSaveSecurityTriage}>
                        Save Security Triage
                      </Button>
                    </div>
                  </div>

                  {/* Decrypted details */}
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
                    {secDetailQuery.data.details.pocDescription ? (
                      <div className="rounded border border-hairline bg-inset p-2.5">
                        <p className="mb-1 text-[11px] font-medium text-ink">PoC Payload</p>
                        <pre className="overflow-x-auto font-mono text-[11px] text-ink-secondary">
                          {secDetailQuery.data.details.pocDescription}
                        </pre>
                      </div>
                    ) : null}
                  </div>

                  {/* Encrypted Evidence */}
                  {secDetailQuery.data.attachments.length > 0 ? (
                    <div className="space-y-1.5 border-t border-hairline pt-2">
                      <p className="text-xs font-medium text-ink">Encrypted Evidence</p>
                      {secDetailQuery.data.attachments.map((att) => (
                        <div
                          key={att.id}
                          className="flex items-center justify-between rounded border border-hairline bg-base/50 px-2.5 py-1.5 text-xs"
                        >
                          <span className="font-mono text-[11px] text-ink">
                            {att.original_filename} ({formatBytes(att.file_size)})
                          </span>
                          <Button
                            variant="ghost"
                            size="sm"
                            onClick={() =>
                              api.downloadProtectedAttachment(
                                `/api/admin/security-reports/${secDetailQuery.data!.report.id}/attachments/${att.id}`,
                                att.original_filename
                              )
                            }
                          >
                            <Download className="h-3.5 w-3.5" aria-hidden />
                            <span>Decrypt &amp; Download</span>
                          </Button>
                        </div>
                      ))}
                    </div>
                  ) : null}

                  {/* Confidential Discussion */}
                  <div className="space-y-2 border-t border-hairline pt-3">
                    <p className="text-xs font-medium text-ink">Encrypted Discussion</p>
                    {secDetailQuery.data.messages.map((m) => (
                      <div
                        key={m.id}
                        className={cn(
                          'rounded-md border p-2.5 text-xs',
                          m.visibility === 'reviewer_internal'
                            ? 'border-warning/40 bg-warning/10'
                            : 'border-hairline bg-base/50'
                        )}
                      >
                        <div className="mb-1 flex items-center justify-between text-[11px]">
                          <span className="font-medium text-ink">
                            {m.author_username || 'User'}
                            {m.visibility === 'reviewer_internal' ? (
                              <span className="ml-2 rounded bg-warning/20 px-1.5 py-0.5 text-[10px] font-semibold text-warning">
                                REVIEWER INTERNAL
                              </span>
                            ) : null}
                          </span>
                          <span className="text-ink-muted">{new Date(m.created_at).toLocaleString()}</span>
                        </div>
                        <p className="whitespace-pre-wrap text-ink">{m.message}</p>
                      </div>
                    ))}

                    <form onSubmit={handleSendSecurityMessage} className="space-y-2 pt-2">
                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          onClick={() => setSecMessageMode('reporter_and_reviewers')}
                          className={cn(
                            'rounded px-2.5 py-1 text-xs font-medium',
                            secMessageMode === 'reporter_and_reviewers'
                              ? 'bg-accent text-accent-contrast'
                              : 'bg-overlay text-ink-secondary'
                          )}
                        >
                          Reply to Reporter
                        </button>
                        <button
                          type="button"
                          onClick={() => setSecMessageMode('reviewer_internal')}
                          className={cn(
                            'rounded px-2.5 py-1 text-xs font-medium',
                            secMessageMode === 'reviewer_internal'
                              ? 'bg-warning text-black'
                              : 'bg-overlay text-ink-secondary'
                          )}
                        >
                          Internal Reviewer Note
                        </button>
                      </div>
                      <div className="flex gap-2">
                        <Input
                          value={secReply}
                          onChange={(e) => setSecReply(e.target.value)}
                          placeholder={
                            secMessageMode === 'reviewer_internal'
                              ? 'Encrypted reviewer-only note...'
                              : 'Encrypted reply visible to reporter...'
                          }
                          aria-label="Encrypted security response"
                        />
                        <Button type="submit" variant="primary" size="sm" loading={triageBusy}>
                          <Send className="h-3.5 w-3.5" aria-hidden />
                          <span>Post</span>
                        </Button>
                      </div>
                    </form>
                  </div>

                  {/* Audit Trail */}
                  {secDetailQuery.data.auditEvents && secDetailQuery.data.auditEvents.length > 0 ? (
                    <div className="space-y-1 border-t border-hairline pt-3">
                      <p className="text-xs font-medium text-ink">Restricted Access Audit Log</p>
                      <ul className="space-y-1 text-[11px] text-ink-muted">
                        {secDetailQuery.data.auditEvents.slice(0, 8).map((ev) => (
                          <li key={ev.id} className="flex items-center justify-between gap-2">
                            <span className="font-mono">
                              {ev.action} ({ev.actor_username || 'system'})
                            </span>
                            <span>{new Date(ev.created_at).toLocaleString()}</span>
                          </li>
                        ))}
                      </ul>
                    </div>
                  ) : null}
                </div>
              )}
            </Card>
          </div>
        </section>
      ) : null}
    </div>
  );
};
