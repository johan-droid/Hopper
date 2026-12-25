import { describe, expect, it } from 'vitest';
import { describeSyncHealth } from './sync-health';
import { getSyncPollIntervalMs } from '../api/hooks';

describe('describeSyncHealth', () => {
  it('distinguishes queued from actively syncing', () => {
    const queued = describeSyncHealth('queued', true);
    const syncing = describeSyncHealth('syncing', true);

    expect(queued.label).toBe('Sync queued');
    expect(queued.tone).toBe('warning');
    expect(queued.detail).toMatch(/waiting/i);

    expect(syncing.label).toBe('Syncing...');
    expect(syncing.tone).toBe('warning');
    expect(syncing.detail).toMatch(/running/i);
  });
});

describe('getSyncPollIntervalMs', () => {
  const now = Date.parse('2026-12-26T01:45:00.000Z');

  it('stops polling for non-active states', () => {
    expect(getSyncPollIntervalMs(undefined, now)).toBe(false);
    expect(getSyncPollIntervalMs({ status: 'completed', updatedAt: new Date(now).toISOString() }, now)).toBe(false);
    expect(getSyncPollIntervalMs({ status: 'failed', updatedAt: new Date(now).toISOString() }, now)).toBe(false);
    expect(getSyncPollIntervalMs({ status: 'idle', updatedAt: new Date(now).toISOString() }, now)).toBe(false);
  });

  it('backs off polling interval as a queued or syncing job ages', () => {
    expect(getSyncPollIntervalMs({ status: 'queued', updatedAt: new Date(now - 5_000).toISOString() }, now)).toBe(3_000);
    expect(getSyncPollIntervalMs({ status: 'queued', updatedAt: new Date(now - 45_000).toISOString() }, now)).toBe(8_000);
    expect(getSyncPollIntervalMs({ status: 'syncing', updatedAt: new Date(now - 150_000).toISOString() }, now)).toBe(20_000);
    expect(getSyncPollIntervalMs({ status: 'queued', updatedAt: new Date(now - 600_000).toISOString() }, now)).toBe(30_000);
  });
});
