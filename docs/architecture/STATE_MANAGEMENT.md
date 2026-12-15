# Hopper — Frontend State Management Architecture

> **Status:** Canonical. Reflects the implementation on `main` after the December 2026 remediation pass.
> **Scope:** `frontend/` (Next.js App Router, React 19, TanStack Query v5, Zustand).

---

## 1. Ownership Rules

| State kind | Owner | Examples | Must not |
|---|---|---|---|
| Server state | TanStack Query | workspaces, profile, repositories, failures, diagnoses, signatures, telemetry, members, billing, notifications, feedback | Be copied into Zustand or component-global singletons |
| Client UI state | Zustand (`useUiStore`) | theme, sidebar collapsed, command palette open, feedback modal, selected workspace id | Hold API response objects or become a second server cache |
| Session state | Zustand (`useSessionStore`) + HttpOnly cookie | authenticated user, profile, current workspace, session status | Persist a bearer token in `localStorage`/`sessionStorage` |
| Form state | Local component state | settings forms, feedback form, investigation log input, member role draft | Be lifted into a global store unless multiple routes genuinely share it |
| URL state | Route/search params | currently route path and detail ids; filters/search are local state | Be treated as server truth |

The application deliberately keeps one authoritative server cache. `useUiStore` is persisted under `hopper.ui` for theme/sidebar/selected workspace only.

---

## 2. Query Key Conventions

Defined in `frontend/src/api/hooks.ts` (`queryKeys`):

- Workspace-scoped keys include the workspace id: `repositories(workspaceId)`, `repoFailures(repoId)`, `diagnoses(workspaceId)`, `members(workspaceId)`, `organizations(workspaceId)`, `telemetryOverview(workspaceId)`, `auditLogs(workspaceId, limit, offset)`, `onboarding(workspaceId)`.
- User-scoped keys include the profile/user id: `workspaces(userId)`, `profile(userId)`.
- Detail keys include the resource id: `failure(failureId)`, `signature(signatureId)`.
- Global keys are limited to `health`, `notifications`, and feedback/admin lists; these are cleared on sign-out.

Rules for new queries:

1. Include the tenant/user id in the key whenever the endpoint is tenant-scoped.
2. Use a stable array key; never use a freshly-created object as the only key segment.
3. Invalidate the narrowest key after a mutation; do not invalidate the entire cache for a routine edit.
4. Do not fetch the same resource in two components with different keys.

---

## 3. Authentication Lifecycle

- Browser authentication is **cookie-only**: the backend sets `hopper_session` as `HttpOnly`, `SameSite=Lax`, `Secure` in production.
- The OAuth callback JSON no longer contains a session token for browser flows. `AuthScreen` and `LoginPage` redirect/re-hydrate from `/api/auth/session`.
- Programmatic token endpoints (`/api/auth/dev-login`, `/api/auth/github/token`) return a token for CLI/tests; the browser keeps it in memory only (`features/auth/tokenStore.ts`).
- Supabase, when configured, stores its own session in `sessionStorage` (tab-scoped), not `localStorage`.
- Bootstrap ignores and purges the retired `hopper_auth_token` localStorage key. If `/api/auth/session` fails, the client does **not** trust a cached JWT; it falls back to a configured Supabase session or becomes anonymous.
- `signOut()` clears the in-memory token, purges the legacy key, clears the TanStack Query cache, resets `selectedWorkspaceId`, and clears the session store even if the logout request fails.

---

## 4. Cache Lifecycle and Tenant Isolation

| Event | Cache action |
|---|---|
| Sign-out | `queryClient.clear()`, selected workspace reset, memory token cleared, legacy localStorage key removed |
| User identity changes during bootstrap | `queryClient.clear()` before seeding the new user's session |
| Workspace switch | Workspace id changes; workspace-scoped query keys change and refetch. `selectedWorkspaceId` is validated against the server workspace list |
| Mutation success | Invalidate the affected key (e.g. members after role change, profile after save) |
| Background refetch | Existing data remains visible; loading indicators are non-blocking |
| API error | React Query exposes `isError`; pages render `ErrorState` with retry. Stale success is not presented as fresh |

The backend independently authorizes every tenant-scoped request. Database RLS is defense-in-depth for Supabase/PostgREST roles; it is not the API's primary authorization boundary because pooled backend queries do not set a JWT claim. See `docs/security/SECURITY_OVERVIEW.md` §3.

---

## 5. Mutation Lifecycle

Every mutation follows:

1. User intent (button/submit).
2. Immediate pending feedback (`Button loading`, `aria-busy`, disabled state).
3. Request execution through `api/client.ts` with timeout and `ApiError` normalization.
4. Server-side validation and authorization.
5. Cache reconciliation (invalidate or set the authoritative response).
6. Success or failure feedback (inline message/toast; no fabricated success).
7. Recovery path (retry, reset, or edit).

Optimistic updates are used only where rollback is safe. Security-sensitive or irreversible actions (member removal, billing checkout, sign-out) wait for server confirmation.

---

## 6. URL State — Current Status and Gap

Route paths and detail ids are URL-driven. Search, filters, sorting, pagination, and time ranges on Activity, Diagnoses, Repositories, and Trends are currently local component state. They are not shareable across reloads or browser back/forward.

This is a known P2 gap, not a hidden feature. The router compatibility layer exposes `useSearchParams`; adopting it for these lists is the next state-management task. Until then, the UI does not claim that filters are URL-persisted.

---

## 7. Error and Loading Contract

- `ApiError` carries status/code/details; pages render a human message and a retry action.
- `DataTable` exposes `aria-busy` while loading and an explicit empty state.
- Empty collections render an honest empty state; missing scalar values render `—`, not zero.
- Integration status is `verified`, `unverified`, or `unavailable`; the UI never assumes a connection.
- Charts derive from API data and state their measurement window; no fabricated series are animated.

---

## 8. Known Gaps

1. URL-persisted filters/search/pagination (P2).
2. `notifications` and feedback list keys are global rather than user-scoped; they are cleared on sign-out, but a same-tab identity switch without sign-out relies on the bootstrap identity-change cache clear.
3. `dashboard(orgSlug)` is keyed by org slug rather than workspace id; the dashboard route is org-scoped by contract, but future multi-workspace orgs should include the workspace id.
4. Native `<dialog>` has an enter transition and scroll lock; it closes immediately (no exit animation) because the browser removes it from the top layer synchronously. The application `Dialog` primitive retains enter/exit presence.
