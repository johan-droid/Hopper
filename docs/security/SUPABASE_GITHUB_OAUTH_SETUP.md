# Supabase Auth Native GitHub OAuth Setup Guide

> **Production Readiness Notice:** The application code (PKCE browser + `@supabase/ssr` callback route, redirect allowlists, safe profile linking, and tests) is implemented and verified locally, **but live Supabase GitHub OAuth is NOT production-ready until you configure real GitHub OAuth App credentials in Supabase Dashboard and verify a live sign-in roundtrip.**

---

## 1. Identity vs. Repository Access Separation

Hopper enforces a strict separation between **user identity authentication** and **repository access authorization**:

- **Identity Authentication (`Continue with GitHub`):** Uses Supabase Auth's GitHub OAuth provider (PKCE) requesting only `read:user user:email`. It does **not** request `repo`, `admin:org`, or `workflow` scopes.
- **Repository Access:** Configured separately via Hopper's **GitHub App Installation** (`/app/integrations`) with fine-grained repository selection.

---

## 2. Create a GitHub OAuth App (for Identity Only)

1. Open **GitHub → Settings → Developer settings → OAuth Apps → New OAuth App**.
2. Set:
   - **Application name:** `Hopper Auth (Production)` (create a separate app for Local/Staging if desired)
   - **Homepage URL:** `https://hopper-rho.vercel.app`
   - **Authorization callback URL:**
     ```text
     https://<YOUR_SUPABASE_PROJECT_REF>.supabase.co/auth/v1/callback
     ```
3. Generate and copy the **Client ID** and **Client Secret**.
4. **Never** commit the GitHub Client Secret or expose it in `NEXT_PUBLIC_*` variables.

---

## 3. Configure Supabase Auth Provider & Redirect Allowlists

In **Supabase Dashboard → Authentication → Providers → GitHub**:
1. Enable **GitHub**.
2. Paste your GitHub OAuth **Client ID** and **Client Secret**.
3. Save.

In **Supabase Dashboard → Authentication → URL Configuration**:
1. Set **Site URL**:
   ```text
   https://hopper-rho.vercel.app
   ```
2. Add **Redirect URLs** for Production, Vercel Previews, and Local Development:
   ```text
   https://hopper-rho.vercel.app/auth/callback
   https://hopper-*-johan-droids-projects.vercel.app/auth/callback
   http://localhost:3000/auth/callback
   http://127.0.0.1:3000/auth/callback
   ```

---

## 4. Environment Variables (Vercel & Local)

### Frontend (Public Only — safe for `NEXT_PUBLIC_*`)
- `NEXT_PUBLIC_SUPABASE_URL` — `https://<YOUR_SUPABASE_PROJECT_REF>.supabase.co`
- `NEXT_PUBLIC_SUPABASE_ANON_KEY` (or `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY`)

### Backend (Server-Side Only — NEVER expose to browser)
- `SUPABASE_JWT_SECRET` or `SUPABASE_JWT_PUBLIC_KEY` — used to verify Supabase JWTs on `/api/auth/supabase/sync`, `/api/auth/session`, and all protected routes.
- `DATABASE_URL` — Supabase Transaction Pooler URL (port `6543`).
- `DIRECT_URL` — Direct port `5432` URL for migrations only (note [client.ts](file:///home/ashutoshsahoo/Downloads/Hopper-fresh/backend/src/db/client.ts) checks `DIRECT_URL || DATABASE_URL`).

---

## 5. Safe Account Linking & Profile Association Rules

Implemented in `POST /api/auth/supabase/sync` and [user-profile.repository.ts](file:///home/ashutoshsahoo/Downloads/Hopper-fresh/backend/src/db/repositories/user-profile.repository.ts) (migration `0020_auth_identity_linking.sql`):

1. **Authoritative IDs First:** Resolves existing profiles by `user_profiles.user_id` (`auth.users.id`) or `user_auth_identities(provider, provider_user_id)` — never by mutable `username`.
2. **Unverified Email Protection:** If an existing email/password profile matches the incoming email, Hopper **never merges accounts** unless **both** the existing account (`user_profiles.email_verified = true`) and the incoming OAuth claim (`email_verified === true`) are verified. Otherwise it blocks automatic linking with `HTTP 409 ACCOUNT_LINK_UNVERIFIED_EMAIL`.
