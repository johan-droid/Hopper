import { describe, expect, it } from 'vitest';
import { ApiError } from '../api/client';
import { describeRouteError } from './api-errors';
import {
  isVerifiedWorkspaceId,
  recoverWorkspaceAfterSwitchFailure,
} from '../features/workspace/workspace-switch';
import {
  getQuickStartProgress,
  isQuickStartDismissed,
  shouldFetchWorkspaceOnboarding,
} from '../features/onboarding/quickStart';
import { ALL_NAV_GROUPS, NAV_GROUPS, UTILITY_NAV_GROUPS } from './routes';

describe('Route 400 vs 404 recovery copy', () => {
  it('marks a 400 invalid ID differently from a 404 missing record', () => {
    const invalid = describeRouteError(new ApiError('bad id', 400), 'failure', 'pipeline activity');
    const missing = describeRouteError(new ApiError('missing', 404), 'failure', 'pipeline activity');

    expect(invalid.kind).toBe('invalid');
    expect(invalid.title).toBe('Invalid failure ID');
    expect(invalid.message).toMatch(/not valid/i);
    expect(missing.kind).toBe('not_found');
    expect(missing.title).toBe('failure not found');
    expect(missing.message).toMatch(/does not exist/i);
  });

  it('maps 403 and 503 distinctly', () => {
    expect(describeRouteError(new ApiError('forbidden', 403), 'signature', 'investigations').kind).toBe(
      'forbidden'
    );
    expect(describeRouteError(new ApiError('unavailable', 503), 'signature', 'investigations').kind).toBe(
      'unavailable'
    );
  });
});

describe('Workspace switch recovery and onboarding membership gate', () => {
  const workspaces = [{ id: 'ws-a' }, { id: 'ws-b' }];

  it('recovers to the canonical workspace after a rejected switch', () => {
    expect(
      recoverWorkspaceAfterSwitchFailure({
        workspaces,
        profileWorkspaceId: 'ws-a',
        previousWorkspaceId: 'ws-a',
        attemptedWorkspaceId: 'ws-public-nonmember',
      })
    ).toBe('ws-a');

    expect(
      recoverWorkspaceAfterSwitchFailure({
        workspaces,
        profileWorkspaceId: null,
        previousWorkspaceId: 'ws-b',
        attemptedWorkspaceId: 'ws-a',
      })
    ).toBe('ws-b');
  });

  it('rejects switching to a workspace not returned by the server', () => {
    expect(isVerifiedWorkspaceId('ws-a', workspaces)).toBe(true);
    expect(isVerifiedWorkspaceId('ws-public-nonmember', workspaces)).toBe(false);
  });

  it('fetches onboarding only for an authenticated member of a joined workspace', () => {
    expect(
      shouldFetchWorkspaceOnboarding({
        isAuthenticated: true,
        workspaceId: 'ws-a',
        joinedWorkspaceIds: ['ws-a'],
      })
    ).toBe(true);
    expect(
      shouldFetchWorkspaceOnboarding({
        isAuthenticated: true,
        workspaceId: 'ws-public',
        joinedWorkspaceIds: ['ws-a'],
      })
    ).toBe(false);
    expect(
      shouldFetchWorkspaceOnboarding({
        isAuthenticated: false,
        workspaceId: 'ws-a',
        joinedWorkspaceIds: ['ws-a'],
      })
    ).toBe(false);
  });
});

describe('Simplified navigation and dismissible Quick Start state', () => {
  it('keeps the primary nav focused on the daily developer loop', () => {
    const primaryLabels = NAV_GROUPS.flatMap((group) => group.items.map((item) => item.label));
    expect(primaryLabels.slice(0, 4)).toEqual([
      'Overview',
      'Investigations',
      'Repositories',
      'Reliability',
    ]);
    expect(UTILITY_NAV_GROUPS.flatMap((group) => group.items.map((item) => item.label))).toEqual([
      'Integrations',
      'Members',
      'Feedback & Support',
      'Settings',
      'Security',
    ]);
    expect(ALL_NAV_GROUPS.flatMap((group) => group.items).some((item) => item.to === '/app/feedback')).toBe(
      false
    );
  });

  it('hides Quick Start when dismissed or when both paths are complete', () => {
    expect(getQuickStartProgress({ repositoryCount: 0, diagnosisCount: 0 }).shouldHide).toBe(false);
    expect(
      getQuickStartProgress({ repositoryCount: 2, diagnosisCount: 1 }).shouldHide
    ).toBe(true);
    expect(
      getQuickStartProgress({
        repositoryCount: 0,
        diagnosisCount: 0,
        dismissed: true,
      }).shouldHide
    ).toBe(true);
  });

  it('shows reconnect and sync health states from real sync status', () => {
    const reauth = getQuickStartProgress({
      repositoryCount: 0,
      diagnosisCount: 0,
      syncStatus: 'reauth_required',
    });
    expect(reauth.githubState).toBe('reauth_required');
    expect(reauth.githubLabel).toBe('Reconnect GitHub');

    const syncing = getQuickStartProgress({
      repositoryCount: 0,
      diagnosisCount: 0,
      syncStatus: 'syncing',
    });
    expect(syncing.githubState).toBe('syncing');
    expect(syncing.githubLabel).toBe('Syncing GitHub…');
  });

  it('treats dismissed checklist guidance as dismissed', () => {
    expect(
      isQuickStartDismissed(
        [{ guidance_id: 'checklist.dismissed.v1', lifecycle_status: 'dismissed' }],
        'checklist.dismissed.v1'
      )
    ).toBe(true);
    expect(
      isQuickStartDismissed(
        [{ guidance_id: 'checklist.dismissed.v1', lifecycle_status: 'shown' }],
        'checklist.dismissed.v1'
      )
    ).toBe(false);
  });
});
