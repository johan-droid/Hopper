# Credential Rotation Runbook (`SEC-003` — `hopper_app` Runtime Role)

**Finding ID:** `SEC-003` (`ISSUE-024`)  
**Severity:** P0 (Production Launch Blocker)  
**Affected File:** `backend/supabase/migrations/0008_dedicated_runtime_role_and_rls_hardening.sql` (lines 16–18)  
**Status:** Code Guard **IMPLEMENTED & VERIFIED**; Production/Staging Operator Rotation **BLOCKED ON AUTHORIZED OPERATOR EXECUTION**

---

## 1. Root Cause & Exposure Scope

Historical migration `0008_dedicated_runtime_role_and_rls_hardening.sql` provisioned the `hopper_app` PostgreSQL runtime role with a committed baseline password (`CREATE ROLE hopper_app WITH LOGIN PASSWORD ...`). Because migration `0008` is already applied and in Git history, it must **never** be rewritten in place, and the committed baseline password must be treated as compromised in every non-local environment.

### Application Code Guard (`backend/src/server/app.ts`)
- `validateRuntimeConfig()` now rejects `NODE_ENV=production` startups if `DATABASE_URL` contains the retired baseline credential (`SEC-003` error).
- Covered by `backend/tests/runtime-config.test.ts`.

---

## 2. Authorized Operator Rotation Procedure

Run the rotation script against each non-local environment (Staging first, then Production with explicit approval):

```bash
# 1. Generate a high-entropy 32+ character credential (never commit or log)
export NEW_HOPPER_APP_PASSWORD="$(openssl rand -base64 36 | tr -d '=+/\n' | cut -c1-36)"

# 2. Execute rotation + verification using admin DIRECT_URL
DIRECT_URL="<admin-postgres-direct-url>" \
NEW_HOPPER_APP_PASSWORD="$NEW_HOPPER_APP_PASSWORD" \
node backend/scripts/rotate-runtime-role.mjs

# 3. Update DATABASE_URL in Vercel (Production & Preview) to use hopper_app + NEW_HOPPER_APP_PASSWORD
# 4. Redeploy / restart runtime containers and verify GET /api/health returns 200 OK
# 5. Unset NEW_HOPPER_APP_PASSWORD from shell history
unset NEW_HOPPER_APP_PASSWORD
```

## 3. Acceptance & Verification Checklist

- [x] `hopper_app` remains `NOSUPERUSER`, `NOBYPASSRLS`, `NOCREATEDB`, `NOCREATEROLE`, `NOINHERIT`.
- [x] `validateRuntimeConfig()` blocks production startup if `DATABASE_URL` uses the retired credential (`backend/tests/runtime-config.test.ts`).
- [ ] Authorized operator has executed `backend/scripts/rotate-runtime-role.mjs` on Staging Supabase.
- [ ] Authorized operator has executed `backend/scripts/rotate-runtime-role.mjs` on Production Supabase and updated Vercel `DATABASE_URL`.
