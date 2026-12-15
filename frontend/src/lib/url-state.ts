/**
 * Helpers for validating and updating URL-backed list state without storing
 * duplicate filter state in Zustand or encoding sensitive values in URLs.
 */

export function parsePositivePage(raw: string | null): number {
  if (!raw) return 1;
  const parsed = Number.parseInt(raw, 10);
  return Number.isFinite(parsed) && parsed >= 1 && parsed <= 10_000 ? parsed : 1;
}

export function parseEnumParam<T extends string>(
  raw: string | null,
  allowed: readonly T[],
  fallback: T
): T {
  if (!raw) return fallback;
  return (allowed as readonly string[]).includes(raw) ? (raw as T) : fallback;
}

export function patchSearchParams(
  current: URLSearchParams,
  updates: Record<string, string | number | null | undefined>,
  defaults: Record<string, string | number> = {}
): URLSearchParams {
  const next = new URLSearchParams(current.toString());
  for (const [key, rawValue] of Object.entries(updates)) {
    const value = rawValue === null || rawValue === undefined ? '' : String(rawValue);
    const defaultValue = defaults[key] !== undefined ? String(defaults[key]) : '';
    if (!value || value === defaultValue) {
      next.delete(key);
    } else {
      next.set(key, value);
    }
  }
  return next;
}
