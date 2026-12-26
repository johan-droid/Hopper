import { describe, expect, it } from 'vitest';
import { ApiError } from './client';
import { applyOptimisticMarkAllRead, applyOptimisticMarkRead, classifySyncError } from './hooks';
import { RepositorySchema, type NotificationsListResponse } from './schema';
import { DEFAULT_SEARCH_DEBOUNCE_MS } from '../hooks/useDebouncedValue';

describe('Optimistic Notification Updates, Debounce Defaults & Repository Stats Schema', () => {
  const sampleState: NotificationsListResponse = {
    success: true,
    unreadCount: 2,
    notifications: [
      {
        id: 'n1',
        recipient_profile_id: 'u1',
        kind: 'feedback_reply',
        title: 'Update on ticket',
        body: 'Reply body',
        link_route: '/app/feedback',
        is_read: false,
        read_at: null,
        created_at: '2026-12-26T00:00:00.000Z',
      },
      {
        id: 'n2',
        recipient_profile_id: 'u1',
        kind: 'system',
        title: 'Already read',
        body: 'Older note',
        link_route: null,
        is_read: true,
        read_at: '2026-12-25T00:00:00.000Z',
        created_at: '2026-12-25T00:00:00.000Z',
      },
      {
        id: 'n3',
        recipient_profile_id: 'u1',
        kind: 'security',
        title: 'Second unread',
        body: 'Security update',
        link_route: '/app/security',
        is_read: false,
        read_at: null,
        created_at: '2026-12-26T01:00:00.000Z',
      },
    ],
  };

  it('optimistically marks a single unread notification read and decrements unreadCount once', () => {
    const fixedNow = '2026-12-26T02:00:00.000Z';
    const next = applyOptimisticMarkRead(sampleState, 'n1', fixedNow);
    expect(next?.unreadCount).toBe(1);
    expect(next?.notifications.find((n) => n.id === 'n1')).toMatchObject({
      is_read: true,
      read_at: fixedNow,
    });

    // Marking an already-read item does not double-decrement unreadCount
    const repeated = applyOptimisticMarkRead(next, 'n1', fixedNow);
    expect(repeated?.unreadCount).toBe(1);
  });

  it('optimistically marks all notifications read and clears unreadCount', () => {
    const fixedNow = '2026-12-26T02:00:00.000Z';
    const next = applyOptimisticMarkAllRead(sampleState, fixedNow);
    expect(next?.unreadCount).toBe(0);
    expect(next?.notifications.every((n) => n.is_read)).toBe(true);
    expect(next?.notifications.find((n) => n.id === 'n2')?.read_at).toBe('2026-12-25T00:00:00.000Z');
    expect(next?.notifications.find((n) => n.id === 'n3')?.read_at).toBe(fixedNow);
  });

  it('parses RepositorySchema with or without server-computed failure_count', () => {
    const base = {
      id: 'repo-1',
      org_id: 'org-1',
      workspace_id: 'ws-1',
      github_repo_id: 42,
      full_name: 'johan-droid/Hopper',
      default_branch: 'main',
      is_active: true,
    };

    expect(RepositorySchema.parse(base).failure_count).toBeUndefined();
    expect(RepositorySchema.parse({ ...base, failure_count: 7 }).failure_count).toBe(7);
  });

  it('keeps search debounce delay in an ergonomic 100–300ms band', () => {
    expect(DEFAULT_SEARCH_DEBOUNCE_MS).toBeGreaterThanOrEqual(100);
    expect(DEFAULT_SEARCH_DEBOUNCE_MS).toBeLessThanOrEqual(300);
  });

  it('classifies GitHub sync errors consistently across reauth, active conflict, and fallback failures', () => {
    expect(
      classifySyncError(
        new ApiError('Session expired', 401, 'SYNC_REAUTH_REQUIRED'),
      ),
    ).toEqual({
      kind: 'reauth_required',
      message: 'Session expired',
    });

    expect(
      classifySyncError(
        new ApiError('Unauthorized', 401),
      ),
    ).toEqual({
      kind: 'reauth_required',
      message: 'Unauthorized',
    });

    expect(
      classifySyncError(
        new ApiError('Already running', 409, 'SYNC_ALREADY_ACTIVE'),
      ),
    ).toEqual({
      kind: 'already_active',
      message: 'Repository discovery is active. Wait for the current sync to finish.',
    });

    expect(classifySyncError(new Error('Network timeout'))).toEqual({
      kind: 'failed',
      message: 'Network timeout',
    });

    expect(classifySyncError('unknown error')).toEqual({
      kind: 'failed',
      message: 'Could not start GitHub synchronization.',
    });
  });
});
