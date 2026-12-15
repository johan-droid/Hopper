/**
 * In-memory holder for the Hopper session bearer token.
 *
 * Browser authentication is cookie-only (HttpOnly `hopper_session`). Tokens
 * returned by programmatic endpoints (dev-login / GitHub token exchange) are
 * kept only for the lifetime of the current tab's JS context and are never
 * persisted to localStorage or sessionStorage.
 */
export const LEGACY_SESSION_TOKEN_KEY = 'hopper_auth_token';

let memoryToken: string | null = null;

export function setMemoryAuthToken(token: string | null): void {
  memoryToken = token;
}

export function getMemoryAuthToken(): string | null {
  return memoryToken;
}

export function clearMemoryAuthToken(): void {
  memoryToken = null;
}

/** Removes the retired localStorage token key from existing browsers. */
export function purgeLegacyStoredAuthToken(): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.removeItem(LEGACY_SESSION_TOKEN_KEY);
  } catch {
    // localStorage can be unavailable in privacy-restricted contexts.
  }
}
