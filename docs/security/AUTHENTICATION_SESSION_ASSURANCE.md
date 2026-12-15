# Authentication & Session Assurance (`AUTHENTICATION_SESSION_ASSURANCE.md`)

**Checkpoint:** `M4-02`  
**Status:** Code & Unit/E2E Controls **VERIFIED**; Live Staging OAuth Round-Trip **BLOCKED (Vercel Deployment Protection + interactive GitHub OAuth)**

---

## 1. Token & Session Storage Inventory

| Credential / State | Storage Location | Lifetime / Scope | Source |
|---|---|---|---|
| **Hopper Browser Session (`hopper_session`)** | **HttpOnly Cookie** (`Secure` in prod, `SameSite=Lax`, `Path=/`) | Session JWT (`HS256`, revocable via `revoked_jwt_tokens`) | `backend/src/server/routes/auth.ts` |
| **Programmatic Bearer Token** (PAT / dev-login) | **JS Memory Only** (`memoryToken`) | Current tab JS context only; cleared on logout/refresh | `frontend/src/features/auth/tokenStore.ts` |
| **Legacy `hopper_auth_token`** | **Purged** (`localStorage.removeItem`) | Removed on startup & sign-out; never written | `tokenStore.ts`, `.github/workflows/ci.yml` |
| **Optional Supabase Client Session (`hopper.auth`)** | `window.sessionStorage` (PKCE flow) | Tab-scoped; active only when `isSupabaseConfigured` | `frontend/src/lib/supabase.ts` |
| **CSRF / OAuth State** | Stateless HMAC-SHA256 signed state | 10-minute expiry; verified server-side | `backend/src/lib/github/user-auth.ts` |

---

## 2. Authoritative Single-Session Model

1. **Primary Browser Login (Native GitHub OAuth):** `/api/auth/github` generates an HMAC-signed `state` without accepting client `redirect_uri` overrides (`ISSUE-016`). `/api/auth/github/callback` exchanges the code server-side and sets the `HttpOnly`, `SameSite=Lax` `hopper_session` cookie, redirecting cleanly to `/app/overview` with zero tokens in URL query parameters.
2. **Backend Verification & Revocation:** `requireAuth` / `optionalAuth` (`backend/src/server/middleware/auth.ts`) verify JWT signature, expiry, and algorithm allowlist (`HS256`, `RS256`, `ES256`), and check `revoked_jwt_tokens` so `POST /api/auth/logout` invalidates the token server-side immediately.
3. **Client State & Cache Isolation:** `clearSessionScopedState()` (`frontend/src/features/auth/useSession.ts`) clears `memoryToken`, purges legacy `localStorage`, clears the entire TanStack Query cache (`queryClient.clear()`), and resets `selectedWorkspaceId` to `null`.
4. **Open-Redirect & CSRF Protections:** `sanitizeRedirectPath()` rejects protocol-relative (`//`), backslash (`/\`), scheme (`:`), and newline injections; `csrfOriginProtectionMiddleware` enforces origin allowlisting on state-changing requests.
5. **Supabase Dual-Session Analysis:** `frontend/src/lib/supabase.ts` uses `sessionStorage` (`hopper.auth`) only if Supabase client env vars are configured. In Hopper's native GitHub OAuth flow (`AuthScreen.tsx`), `hopper_session` HttpOnly cookie is the sole session authority and Supabase `sessionStorage` remains unused.

---

## 3. Verification Evidence

- `frontend/src/features/auth/auth.test.ts` (8 tests): cookie-only flow, memory-only token, legacy purge, redirect sanitization, cache clear on sign-out.
- `backend/tests/github-auth-sync.test.ts` (8 tests) & `backend/tests/auth-verification.test.ts` (14 tests): HMAC state, revocation, algorithm allowlist.
- `frontend/e2e/auth.spec.ts` (6 tests per project): login flow, OAuth error retry, URL-token rejection.
- **Limitation:** Live end-to-end GitHub OAuth round-trip on staging (`hopper-rho.vercel.app`) is currently blocked by Vercel Deployment Protection SSO and interactive GitHub OAuth browser consent.
