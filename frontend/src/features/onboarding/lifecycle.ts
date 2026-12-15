import type { GuidanceLifecycleStatus, OnboardingStateRecord } from '../../api/schema';

export type GuidanceType = 'welcome' | 'tour' | 'contextual_note' | 'feature_intro' | 'checklist';

export const ONBOARDING_STORAGE_VERSION = 1;
export const ONBOARDING_STORAGE_PREFIX = `hopper.onboarding.v${ONBOARDING_STORAGE_VERSION}`;
export const SESSION_CAP_STORAGE_KEY = `${ONBOARDING_STORAGE_PREFIX}.session_cap`;

/**
 * Centrally configurable default expiry & suppression durations (in milliseconds).
 * All persisted expiration timestamps are stored in UTC ISO-8601 format.
 */
export const ONBOARDING_EXPIRY_DEFAULTS = {
  /** Skipped full tour: suppress automatic prompt for 14 days */
  skippedTourSuppressionMs: 14 * 24 * 60 * 60 * 1000,
  /** Dismissed contextual note: suppress for 30 days */
  dismissedNoteSuppressionMs: 30 * 24 * 60 * 60 * 1000,
  /** Dismissed feature introduction: suppress for 30 days or until newer version */
  dismissedFeatureSuppressionMs: 30 * 24 * 60 * 60 * 1000,
  /** Maximum automatic onboarding interruptions per browser session */
  maxAutoPromptsPerSession: 1,
} as const;

export interface GuidanceCatalogEntry {
  guidanceId: string;
  guidanceVersion: number;
  type: GuidanceType;
  scope: 'user' | 'workspace';
  prerequisites?: string[];
}

export interface EligibilityContext {
  records: OnboardingStateRecord[];
  entry: GuidanceCatalogEntry;
  now?: Date;
  isManual?: boolean;
  hasActiveOverlay?: boolean;
  autoPromptsShownInSession?: number;
  autoTipsDisabled?: boolean;
  inRelevantContext?: boolean;
}

export interface EligibilityResult {
  eligible: boolean;
  reason:
    | 'manual_override'
    | 'eligible'
    | 'already_completed'
    | 'suppressed'
    | 'overlay_active'
    | 'session_cap_reached'
    | 'auto_tips_disabled'
    | 'prerequisite_unmet'
    | 'irrelevant_context';
}

export function parseUtcTimestamp(value?: string | null): number | null {
  if (!value || typeof value !== 'string') return null;
  const parsed = Date.parse(value);
  return Number.isFinite(parsed) ? parsed : null;
}

export function resolveEffectiveStatus(
  record: OnboardingStateRecord | undefined,
  currentVersion: number,
  now: Date
): GuidanceLifecycleStatus {
  if (!record) return 'not_seen';
  if (record.guidance_version < currentVersion) {
    return 'superseded';
  }
  if (
    (record.lifecycle_status === 'dismissed' || record.lifecycle_status === 'skipped') &&
    record.expires_at
  ) {
    const expiresMs = parseUtcTimestamp(record.expires_at);
    // Invalid or missing timestamp fails safely: treat as still suppressed or expired?
    // If timestamp is unparseable, fail safely by treating it as expired only if explicitly malformed?
    // Wait: if expires_at is invalid, fail safely by not crashing and treating as suppressed if dismissed_at exists,
    // or expired if no valid suppression window exists.
    if (expiresMs === null) {
      return record.lifecycle_status;
    }
    if (now.getTime() >= expiresMs) {
      return 'expired';
    }
  }
  return record.lifecycle_status;
}

/**
 * Central eligibility decision before displaying any onboarding guidance.
 */
export function evaluateGuidanceEligibility(ctx: EligibilityContext): EligibilityResult {
  const {
    records,
    entry,
    now = new Date(),
    isManual = false,
    hasActiveOverlay = false,
    autoPromptsShownInSession = 0,
    autoTipsDisabled = false,
    inRelevantContext = true,
  } = ctx;

  // Manual restart / Help exploration is always available regardless of automatic suppression
  if (isManual) {
    return { eligible: true, reason: 'manual_override' };
  }

  if (hasActiveOverlay) {
    return { eligible: false, reason: 'overlay_active' };
  }

  if (!inRelevantContext) {
    return { eligible: false, reason: 'irrelevant_context' };
  }

  if (autoTipsDisabled && (entry.type === 'contextual_note' || entry.type === 'feature_intro')) {
    return { eligible: false, reason: 'auto_tips_disabled' };
  }

  if (autoPromptsShownInSession >= ONBOARDING_EXPIRY_DEFAULTS.maxAutoPromptsPerSession) {
    return { eligible: false, reason: 'session_cap_reached' };
  }

  if (entry.prerequisites && entry.prerequisites.length > 0) {
    const allMet = entry.prerequisites.every((prereqId) => {
      const prereqRecord = records.find((r) => r.guidance_id === prereqId);
      return prereqRecord?.lifecycle_status === 'completed';
    });
    if (!allMet) {
      return { eligible: false, reason: 'prerequisite_unmet' };
    }
  }

  const record = records.find((r) => r.guidance_id === entry.guidanceId);
  const effectiveStatus = resolveEffectiveStatus(record, entry.guidanceVersion, now);

  if (effectiveStatus === 'completed') {
    return { eligible: false, reason: 'already_completed' };
  }

  if (effectiveStatus === 'dismissed' || effectiveStatus === 'skipped') {
    // Welcome screen shows once per user: dismissed welcome never auto-repeats
    if (entry.type === 'welcome') {
      return { eligible: false, reason: 'suppressed' };
    }
    return { eligible: false, reason: 'suppressed' };
  }

  return { eligible: true, reason: 'eligible' };
}

export function computeExpiryIso(
  type: GuidanceType,
  status: 'dismissed' | 'skipped',
  now: Date = new Date()
): string | null {
  if (type === 'welcome') {
    return null; // Welcome never expires back into automatic prompt
  }
  const durationMs =
    status === 'skipped'
      ? ONBOARDING_EXPIRY_DEFAULTS.skippedTourSuppressionMs
      : type === 'feature_intro'
        ? ONBOARDING_EXPIRY_DEFAULTS.dismissedFeatureSuppressionMs
        : ONBOARDING_EXPIRY_DEFAULTS.dismissedNoteSuppressionMs;

  return new Date(now.getTime() + durationMs).toISOString();
}

export function buildTransitionRecord(params: {
  guidanceId: string;
  guidanceVersion: number;
  type: GuidanceType;
  workspaceId?: string | null;
  status: GuidanceLifecycleStatus;
  existing?: OnboardingStateRecord;
  now?: Date;
}): OnboardingStateRecord {
  const now = params.now ?? new Date();
  const nowIso = now.toISOString();

  let expiresAt: string | null = params.existing?.expires_at ?? null;
  let completedAt: string | null = params.existing?.completed_at ?? null;
  let dismissedAt: string | null = params.existing?.dismissed_at ?? null;

  if (params.status === 'completed') {
    completedAt = nowIso;
    expiresAt = null;
  } else if (params.status === 'dismissed' || params.status === 'skipped') {
    dismissedAt = nowIso;
    expiresAt = computeExpiryIso(params.type, params.status, now);
  } else if (params.status === 'shown' || params.status === 'not_seen') {
    expiresAt = null;
  }

  return {
    id: params.existing?.id,
    user_profile_id: params.existing?.user_profile_id,
    workspace_id: params.workspaceId ?? null,
    guidance_id: params.guidanceId,
    guidance_version: params.guidanceVersion,
    lifecycle_status: params.status,
    first_shown_at: params.existing?.first_shown_at ?? (params.status === 'shown' ? nowIso : null),
    last_shown_at: params.status === 'shown' ? nowIso : params.existing?.last_shown_at ?? null,
    completed_at: completedAt,
    dismissed_at: dismissedAt,
    expires_at: expiresAt,
    updated_at: nowIso,
  };
}

export function getLocalStorageKey(userId: string | null | undefined, workspaceId: string | null | undefined): string {
  const u = userId || 'anon';
  const w = workspaceId || 'global';
  return `${ONBOARDING_STORAGE_PREFIX}.${u}.${w}`;
}

export function loadLocalOnboardingRecords(
  userId: string | null | undefined,
  workspaceId: string | null | undefined
): OnboardingStateRecord[] {
  if (typeof window === 'undefined') return [];
  try {
    const globalRaw = window.localStorage.getItem(getLocalStorageKey(userId, null));
    const wsRaw = workspaceId ? window.localStorage.getItem(getLocalStorageKey(userId, workspaceId)) : null;
    const globalList: OnboardingStateRecord[] = globalRaw ? JSON.parse(globalRaw) : [];
    const wsList: OnboardingStateRecord[] = wsRaw ? JSON.parse(wsRaw) : [];
    const merged = new Map<string, OnboardingStateRecord>();
    for (const r of [...globalList, ...wsList]) {
      if (r && typeof r.guidance_id === 'string') {
        merged.set(r.guidance_id, r);
      }
    }
    return [...merged.values()];
  } catch {
    return [];
  }
}

export function saveLocalOnboardingRecord(
  userId: string | null | undefined,
  record: OnboardingStateRecord
): void {
  if (typeof window === 'undefined') return;
  try {
    const key = getLocalStorageKey(userId, record.workspace_id ?? null);
    const raw = window.localStorage.getItem(key);
    const list: OnboardingStateRecord[] = raw ? JSON.parse(raw) : [];
    const idx = list.findIndex((r) => r.guidance_id === record.guidance_id);
    if (idx >= 0) {
      list[idx] = record;
    } else {
      list.push(record);
    }
    window.localStorage.setItem(key, JSON.stringify(list));
  } catch {
    // Ignore storage quota errors
  }
}

export const TOUR_CHECKPOINT_STORAGE_KEY = `${ONBOARDING_STORAGE_PREFIX}.tour_checkpoint`;

export interface TourCheckpoint {
  tourId: string;
  stepIndex: number;
  updatedAt: string;
}

/** Per-user key so one signed-in account never resumes another account's tour. */
export function getTourCheckpointStorageKey(userId?: string | null): string {
  return `${TOUR_CHECKPOINT_STORAGE_KEY}.${userId || 'anon'}`;
}

/** Reads the in-progress tour checkpoint; malformed values fail closed. */
export function loadTourCheckpoint(userId?: string | null): TourCheckpoint | null {
  if (typeof window === 'undefined') return null;
  try {
    const raw = window.localStorage.getItem(getTourCheckpointStorageKey(userId));
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<TourCheckpoint>;
    if (
      typeof parsed.tourId !== 'string' ||
      typeof parsed.stepIndex !== 'number' ||
      !Number.isInteger(parsed.stepIndex) ||
      parsed.stepIndex < 0
    ) {
      return null;
    }
    return {
      tourId: parsed.tourId,
      stepIndex: parsed.stepIndex,
      updatedAt: typeof parsed.updatedAt === 'string' ? parsed.updatedAt : new Date().toISOString(),
    };
  } catch {
    return null;
  }
}

export function saveTourCheckpoint(
  checkpoint: Omit<TourCheckpoint, 'updatedAt'>,
  userId?: string | null
): TourCheckpoint {
  const next: TourCheckpoint = { ...checkpoint, updatedAt: new Date().toISOString() };
  if (typeof window !== 'undefined') {
    try {
      window.localStorage.setItem(getTourCheckpointStorageKey(userId), JSON.stringify(next));
    } catch {
      // Ignore storage quota errors
    }
  }
  return next;
}

export function clearTourCheckpoint(userId?: string | null): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.removeItem(getTourCheckpointStorageKey(userId));
  } catch {
    // Ignore storage errors
  }
}

export function clearLocalOnboardingRecords(
  userId: string | null | undefined,
  workspaceId: string | null | undefined
): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.removeItem(getLocalStorageKey(userId, null));
    if (workspaceId) {
      window.localStorage.removeItem(getLocalStorageKey(userId, workspaceId));
    }
  } catch {
    // Ignore storage errors
  }
}
