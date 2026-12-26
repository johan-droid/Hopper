import React, { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useSession, signOut } from '../auth/useSession';
import { useWorkspace } from '../workspace/WorkspaceProvider';
import { useWorkspaceAuditLogsQuery, useWorkspaceMembersQuery } from '../../api/hooks';
import { supabase, isSupabaseConfigured } from '../../lib/supabase';
import {
  Badge,
  Button,
  Card,
  CardHeader,
  EmptyState,
  InlineNotice,
  PageHeader,
  Skeleton,
} from '../../components/ui/primitives';
import { ROUTES } from '../../lib/routes';
import { formatRelativeTime, formatTimestamp } from '../../lib/format';
import { ShieldCheck } from 'lucide-react';
import { MotionStaggerGroup, MotionStaggerItem } from '../../components/ui/motion';

const SecurityPage: React.FC = () => {
  const { user, session } = useSession();
  const { workspace, workspaceId, profile } = useWorkspace();
  const membersQuery = useWorkspaceMembersQuery(workspaceId);
  const currentMember = membersQuery.data?.members.find((m) => m.user_id === profile?.id);
  const canViewAuditLogs =
    Boolean(workspace && profile && workspace.owner_id === profile.id) ||
    currentMember?.role === 'owner' ||
    currentMember?.role === 'admin';

  const auditLogsQuery = useWorkspaceAuditLogsQuery(workspaceId, canViewAuditLogs, 15, 0);
  const navigate = useNavigate();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const signOutEverywhere = async () => {
    setError(null);
    setBusy(true);
    try {
      if (isSupabaseConfigured) {
        const { error: signOutError } = await supabase.auth.signOut({ scope: 'global' });
        if (signOutError) throw signOutError;
      }
      await signOut();
      navigate(ROUTES.landing, { replace: true });
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : 'Could not revoke the session.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <>
      <PageHeader
        eyebrow="Account"
        title="Security"
        description="Session state and the guarantees that protect tenant data. Credentials are never displayed."
      />

      <MotionStaggerGroup className="grid gap-4 lg:grid-cols-2">
        <MotionStaggerItem className="min-w-0">
        <Card className="h-full">
          <CardHeader
            title="Current session"
            description="Authoritative identity verified via GitHub."
            actions={<Badge tone={session ? 'success' : 'neutral'}>{session ? 'Active' : 'None'}</Badge>}
          />
          <dl className="divide-y divide-hairline">
            {[
              ['GitHub account', user?.login ? `@${user.login}` : (user?.name ?? '—')],
              ['Email', user?.email ?? '—'],
              ['User ID', user?.id ?? '—'],
              ['Auth provider', 'GitHub OAuth'],
              ['Token type', session?.access_token === 'cookie-session' ? 'HttpOnly cookie' : (session?.token_type ?? '—')],
              [
                'Expires',
                session?.expires_at
                  ? formatTimestamp(new Date(session.expires_at * 1000).toISOString())
                  : session?.access_token === 'cookie-session'
                    ? 'Server-managed (7 days)'
                    : '—',
              ],
              ['Active workspace', workspace?.name ?? '—'],
            ].map(([label, value]) => (
              <div key={label} className="flex items-start justify-between gap-6 px-5 py-2.5">
                <dt className="text-xs text-ink-muted">{label}</dt>
                <dd className="max-w-[60%] break-words text-right font-mono text-[11px] text-ink-secondary">
                  {value}
                </dd>
              </div>
            ))}
          </dl>
          <div className="border-t border-hairline px-5 py-3">
            <Button variant="danger" size="sm" onClick={signOutEverywhere} loading={busy}>
              Sign out of session
            </Button>
            {error ? <p className="mt-2 text-xs text-danger">{error}</p> : null}
          </div>
        </Card>
        </MotionStaggerItem>

        <MotionStaggerItem className="min-w-0">
        <Card className="h-full">
          <CardHeader title="Guarantees" description="Implemented in the API and database, not in this UI." />
          <ul className="space-y-2.5 px-5 pb-5">
            {[
              'Authoritative GitHub identity is cryptographically verified on every request.',
              'Every tenant query is scoped by workspace and repository and checked against membership; database RLS is a defense-in-depth layer for Supabase/PostgREST roles.',
              'GitHub webhooks verify cryptographic signatures and never use a user session.',
              'Secrets are redacted from logs before storage and before any model call.',
              'The backend secret keys and GitHub App private key are never sent to the browser.',
              'Signing out clears the query cache and purges browser authentication tokens.',
            ].map((item) => (
              <li key={item} className="flex gap-2 text-xs leading-relaxed text-ink-secondary">
                <ShieldCheck className="mt-0.5 h-3.5 w-3.5 shrink-0 text-success" aria-hidden />
                <span>{item}</span>
              </li>
            ))}
          </ul>
        </Card>
        </MotionStaggerItem>
      </MotionStaggerGroup>

      <MotionStaggerGroup className="mt-4 grid gap-4">
        <MotionStaggerItem className="min-w-0">
      <Card>
        <CardHeader
          title="Workspace audit trail"
          description="Security-sensitive membership, settings, and repository link actions (owner/admin only)."
        />
        {!canViewAuditLogs ? (
          <div className="px-5 pb-5">
            <InlineNotice tone="neutral" title="Restricted to workspace owners and admins">
              Audit records are isolated to workspace administrators and are not exposed to developer or viewer roles.
            </InlineNotice>
          </div>
        ) : auditLogsQuery.isLoading ? (
          <div className="space-y-2 px-5 pb-5">
            <Skeleton className="h-8 w-full" />
            <Skeleton className="h-8 w-full" />
          </div>
        ) : auditLogsQuery.isError ? (
          <div className="px-5 pb-5">
            <InlineNotice tone="warning" title="Audit logs unavailable">
              {(auditLogsQuery.error as Error)?.message ?? 'Could not fetch audit events.'}
            </InlineNotice>
          </div>
        ) : (auditLogsQuery.data?.logs.length ?? 0) === 0 ? (
          <EmptyState
            icon={<ShieldCheck className="h-5 w-5" />}
            title="No audit events yet"
            description="Administrative workspace mutations will appear here automatically."
          />
        ) : (
          <ul className="divide-y divide-hairline">
            {auditLogsQuery.data!.logs.map((entry) => (
              <li key={entry.id} className="flex flex-wrap items-center justify-between gap-2 px-5 py-2.5 text-xs">
                <div className="min-w-0">
                  <span className="font-mono font-medium text-ink">{entry.action}</span>
                  <span className="ml-2 text-ink-muted">
                    {entry.actorUsername ? `@${entry.actorUsername}` : 'system'} · {entry.resourceType}
                  </span>
                </div>
                <span className="text-[11px] text-ink-muted">{formatRelativeTime(entry.createdAt)}</span>
              </li>
            ))}
          </ul>
        )}
      </Card>
        </MotionStaggerItem>

        <MotionStaggerItem className="min-w-0">
        <InlineNotice tone="neutral" title="Verified GitHub Authentication">
          Hopper uses GitHub OAuth for browser sign-in and validates user identity and workspace permissions against
          GitHub’s authoritative API. Browser sessions use an HttpOnly cookie, never a token in localStorage.
        </InlineNotice>
        </MotionStaggerItem>
      </MotionStaggerGroup>
    </>
  );
};

export default SecurityPage;
