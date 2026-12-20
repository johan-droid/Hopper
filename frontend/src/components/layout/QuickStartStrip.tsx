import React, { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import {
  CheckCircle2,
  Github,
  Loader2,
  Terminal,
  X,
} from 'lucide-react';
import { api } from '../../api/client';
import {
  queryKeys,
  useDiagnosisHistoryQuery,
  useGitHubSyncStatusQuery,
  useRepositoriesQuery,
} from '../../api/hooks';
import { ROUTES } from '../../lib/routes';
import { useWorkspace } from '../../features/workspace/WorkspaceProvider';
import { useOnboarding } from '../../features/onboarding/OnboardingProvider';
import { getQuickStartProgress } from '../../features/onboarding/quickStart';
import { Button, IconButton } from '../ui/primitives';

/**
 * Compact, dismissible onboarding strip synced to real workspace progress.
 * The two paths are side by side: connect GitHub, or diagnose a pasted log now.
 */
export const QuickStartStrip: React.FC = () => {
  const { workspace, workspaceId } = useWorkspace();
  const { checklistDismissed, dismissChecklist, loading: onboardingLoading } = useOnboarding();
  const repositoriesQuery = useRepositoriesQuery(workspaceId);
  const syncStatusQuery = useGitHubSyncStatusQuery(workspaceId);
  const diagnosesQuery = useDiagnosisHistoryQuery(workspaceId);
  const queryClient = useQueryClient();
  const [syncError, setSyncError] = useState<string | null>(null);
  const [syncReauth, setSyncReauth] = useState(false);
  const [collapsing, setCollapsing] = useState(false);
  const dismissTimerRef = useRef<number | null>(null);

  useEffect(() => {
    return () => {
      if (dismissTimerRef.current !== null) {
        window.clearTimeout(dismissTimerRef.current);
      }
    };
  }, []);

  const repositoryCount = repositoriesQuery.data?.repositories.length ?? 0;
  const diagnosisCount = diagnosesQuery.data?.diagnoses.length ?? 0;
  const syncState = syncStatusQuery.data?.sync;
  const progress = getQuickStartProgress({
    repositoryCount,
    diagnosisCount,
    syncStatus: syncState?.status,
    syncLoading: syncStatusQuery.isLoading || repositoriesQuery.isLoading,
    dismissed: checklistDismissed,
  });

  const syncMutation = useMutation({
    mutationFn: () => api.syncGitHub({ workspaceId: workspaceId ?? undefined }),
    onSuccess: () => {
      setSyncError(null);
      setSyncReauth(false);
      void queryClient.invalidateQueries({ queryKey: queryKeys.githubSyncStatus(workspaceId) });
      void queryClient.invalidateQueries({ queryKey: queryKeys.repositories(workspaceId) });
    },
    onError: (error: Error & { code?: string }) => {
      const needsReauth = error.code === 'SYNC_REAUTH_REQUIRED';
      setSyncReauth(needsReauth);
      setSyncError(
        needsReauth
          ? 'GitHub authorization expired. Reconnect GitHub to resume sync.'
          : error.message || 'Could not start GitHub synchronization.'
      );
      void queryClient.invalidateQueries({ queryKey: queryKeys.githubSyncStatus(workspaceId) });
    },
  });

  if (onboardingLoading || !workspace || !workspaceId || progress.shouldHide) return null;

  const syncing =
    syncMutation.isPending ||
    progress.githubState === 'syncing' ||
    progress.githubState === 'loading';

  const handleDismiss = () => {
    const reduced =
      typeof window !== 'undefined' &&
      typeof window.matchMedia === 'function' &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    if (reduced) {
      dismissChecklist();
      return;
    }
    setCollapsing(true);
    if (dismissTimerRef.current !== null) {
      window.clearTimeout(dismissTimerRef.current);
    }
    dismissTimerRef.current = window.setTimeout(() => {
      dismissTimerRef.current = null;
      dismissChecklist();
    }, 220);
  };

  return (
    <div className="hp-collapse" data-collapsed={collapsing ? 'true' : 'false'}>
      <div>
        <section
          aria-label="Quick Start"
          data-testid="quick-start-strip"
          className="hp-enter mb-5 rounded-lg border border-hairline bg-raised/80 px-4 py-3"
        >
      <div className="mb-2.5 flex items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2">
          <h2 className="text-xs font-semibold tracking-[-0.01em] text-ink">Quick Start</h2>
          <span className="text-[11px] text-ink-muted">
            First diagnosis in under a minute. No GitHub setup required for pasted logs.
          </span>
        </div>
        <IconButton
          label="Dismiss Quick Start"
          size="sm"
          onClick={handleDismiss}
        >
          <X className="h-3.5 w-3.5" aria-hidden />
        </IconButton>
      </div>

      <div className="grid gap-2.5 md:grid-cols-2">
        <div className="flex items-start justify-between gap-3 rounded-md border border-hairline bg-inset/70 px-3 py-2.5">
          <div className="flex min-w-0 gap-2.5">
            <span className="mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-md border border-hairline bg-raised text-accent">
              {progress.githubComplete ? (
                <CheckCircle2 className="h-3.5 w-3.5 text-success" aria-hidden />
              ) : syncing ? (
                <Loader2 className="h-3.5 w-3.5 motion-safe:animate-spin" aria-hidden />
              ) : (
                <Github className="h-3.5 w-3.5" aria-hidden />
              )}
            </span>
            <div className="min-w-0">
              <p className="text-xs font-medium text-ink">Connect GitHub repo</p>
              <p className="mt-0.5 text-[11px] leading-snug text-ink-secondary">
                {progress.githubState === 'reauth_required' || syncReauth
                  ? 'GitHub authorization expired or was revoked. Reconnect once to resume repository sync.'
                  : progress.githubState === 'failed'
                    ? 'The last sync did not complete. Retry to import repositories.'
                    : progress.githubState === 'connected'
                      ? progress.githubLabel
                      : progress.githubState === 'syncing'
                        ? 'Repository discovery is running in the background.'
                        : 'Sync repositories accessible to your GitHub account into this workspace.'}
              </p>
              {syncError ? (
                <p role="status" className="mt-1 text-[11px] text-danger">
                  {syncError}
                </p>
              ) : null}
            </div>
          </div>
          <div className="flex shrink-0 flex-col items-end gap-1.5">
            {progress.githubState === 'reauth_required' || syncReauth ? (
              <Link
                to={ROUTES.login}
                className="hp-press inline-flex h-7 items-center rounded-md border border-hairline-strong bg-raised px-2.5 text-[11px] font-medium text-ink hover:bg-overlay"
              >
                Reconnect GitHub
              </Link>
            ) : progress.githubComplete ? (
              <Link
                to={ROUTES.repositories}
                className="hp-press inline-flex h-7 items-center rounded-md border border-hairline bg-raised px-2.5 text-[11px] font-medium text-ink-secondary hover:bg-overlay hover:text-ink"
              >
                View repositories
              </Link>
            ) : (
              <Button
                type="button"
                size="sm"
                variant="secondary"
                loading={syncMutation.isPending || progress.githubState === 'syncing'}
                disabled={syncing}
                onClick={() => syncMutation.mutate()}
              >
                {progress.githubState === 'failed' ? 'Retry GitHub sync' : 'Sync GitHub'}
              </Button>
            )}
            {!progress.githubComplete && progress.githubState !== 'reauth_required' && !syncReauth ? (
              <Link
                to={ROUTES.integrations}
                className="hp-press rounded px-1 py-0.5 text-[10px] text-ink-muted hover:text-ink hover:underline"
              >
                Manage install
              </Link>
            ) : null}
          </div>
        </div>

        <div className="flex items-start justify-between gap-3 rounded-md border border-hairline bg-inset/70 px-3 py-2.5">
          <div className="flex min-w-0 gap-2.5">
            <span className="mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-md border border-hairline bg-raised text-accent">
              {progress.diagnosisComplete ? (
                <CheckCircle2 className="h-3.5 w-3.5 text-success" aria-hidden />
              ) : (
                <Terminal className="h-3.5 w-3.5" aria-hidden />
              )}
            </span>
            <div className="min-w-0">
              <p className="text-xs font-medium text-ink">Try instant log diagnosis now</p>
              <p className="mt-0.5 text-[11px] leading-snug text-ink-secondary">
                {progress.diagnosisComplete
                  ? `${diagnosisCount} ${diagnosisCount === 1 ? 'diagnosis' : 'diagnoses'} stored in this workspace.`
                  : 'Paste your own CI failure or load a real sample log. Credentials are scrubbed automatically.'}
              </p>
            </div>
          </div>
          <div className="flex shrink-0 flex-col items-end gap-1.5">
            <Link
              to={ROUTES.investigations}
              className="hp-press inline-flex h-7 items-center rounded-md bg-accent px-2.5 text-[11px] font-medium text-accent-contrast hover:bg-accent-bright"
            >
              {progress.diagnosisComplete ? 'Diagnose again' : 'Diagnose a log'}
            </Link>
            {progress.diagnosisComplete ? (
              <Link
                to={ROUTES.diagnoses}
                className="hp-press rounded px-1 py-0.5 text-[10px] text-ink-muted hover:text-ink hover:underline"
              >
                Diagnosis history
              </Link>
            ) : null}
          </div>
        </div>
      </div>
    </section>
      </div>
    </div>
  );
};
