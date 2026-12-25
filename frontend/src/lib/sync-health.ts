export type SyncHealthTone = 'success' | 'warning' | 'danger' | 'neutral';

export interface SyncHealthView {
  label: string;
  tone: SyncHealthTone;
  detail: string;
}

export function describeSyncHealth(status?: string | null, hasRepositories = false): SyncHealthView {
  switch (status) {
    case 'completed':
      return { label: 'Synced', tone: 'success', detail: 'Repository discovery is up to date.' };
    case 'queued':
      return {
        label: 'Sync queued',
        tone: 'warning',
        detail: 'Waiting for the background worker to start repository discovery.',
      };
    case 'syncing':
      return { label: 'Syncing...', tone: 'warning', detail: 'Repository discovery is running in the background.' };
    case 'reauth_required':
      return {
        label: 'Reconnect Required',
        tone: 'danger',
        detail: 'GitHub authorization expired or was revoked. Reconnect GitHub to resume sync.',
      };
    case 'failed':
      return {
        label: 'Sync Error',
        tone: 'danger',
        detail: 'The last GitHub synchronization did not complete.',
      };
    case 'idle':
      return { label: 'Not synced', tone: 'neutral', detail: 'No GitHub synchronization has run yet.' };
    default:
      return hasRepositories
        ? { label: 'Sync status unknown', tone: 'neutral', detail: 'The sync status API has not reported a state yet.' }
        : { label: 'Not synced', tone: 'neutral', detail: 'Sync repositories from GitHub to get started.' };
  }
}
