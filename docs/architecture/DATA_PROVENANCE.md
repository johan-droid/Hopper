# Hopper — Frontend Data Provenance Matrix

> **Status:** Canonical. Every business-facing value in the authenticated UI must trace to one of the sources below.
> **Rule:** No hardcoded metrics, fabricated activity, fake repositories, invented failures, or placeholder success states.

---

## 1. Allowed Sources

1. Authenticated backend API responses (`/api/**`).
2. Authoritative PostgreSQL records behind those endpoints.
3. Verified integration responses (GitHub, Stripe, AI providers) surfaced by the backend.
4. Derived metrics calculated from persisted records (counts, rates, buckets).
5. Explicitly labelled system-generated information (e.g. deterministic AI fallback, sample log input).

Explicitly labelled demo/sample content is allowed only where the UI says it is sample content. It must never be written to workspace records or presented as workspace data.

---

## 2. Route and Component Provenance

| UI element / route | API endpoint | Backend service | Database / source | Transformation | Empty / unavailable behaviour |
|---|---|---|---|---|---|
| Overview health verdict | `GET /api/health` | `createApp` health handler | DB/coordination/queue probes | Status aggregation | `degraded`/`unavailable`; no invented health |
| Overview repository counts | `GET /api/repositories` | `repositories.ts` | `repositories` | Count/list | Empty state; no fake repos |
| Overview failure trend | `GET /api/repositories/:id/failures` per sampled repo | `repositories.ts` | `workflow_failures` | Client buckets by day, capped sample | Empty chart message; sample size labelled |
| Overview recent diagnoses | `GET /api/diagnose/history` | `diagnose.ts` | `diagnostic_reports` | Newest first | Empty state |
| Activity feed | `GET /api/repositories` + `GET /api/repositories/:id/failures` | `repositories.ts` | `repositories`, `workflow_failures` | Client filter/search/paginate | “No repositories” / “No activity recorded” |
| Activity failure detail panel | Same failure feed | `repositories.ts` | `workflow_failures.sanitized_log_snippet` | Scrubbed excerpt | “Nothing selected” |
| Diagnoses history | `GET /api/diagnose/history?workspaceId=` | `diagnose.ts` | `diagnostic_reports` joined to failures | Newest first, client filter | “No diagnoses stored” |
| Diagnosis row expansion | Same response | `diagnose.ts` | Report fields | Formatting only | Missing fields render `—` |
| Investigations ad-hoc result | `POST /api/diagnose/adhoc` | `diagnose.ts` + AI gateway | Parser/scrubber/fingerprinter + provider response | Provider/fallback label preserved | Error state; deterministic result labelled |
| Investigation sample log | Local constant | None | Explicitly labelled sample | None | “Example content is loaded” |
| Signature detail | `GET /api/signatures/:id` | `signatures.ts` | `failure_signatures` + timeline | Formatting | Error state if unavailable |
| Repositories list | `GET /api/repositories?workspaceId=` | `repositories.ts` | `repositories` | Client search/sort/paginate | “No repositories connected” |
| Repository detail | `GET /api/repositories/:id/failures` + repositories list | `repositories.ts` | `workflow_failures` | Client filter/paginate | “Repository not found in this workspace” |
| Failure detail | `GET /api/failures/:id` | `failures.ts` | `workflow_failures`, `diagnostic_reports`, `failure_signatures` | Formatting; missing exit code renders `—` | “No stored report attached” |
| Reliability metrics | Repositories + failure feeds + diagnosis history | `repositories.ts`, `diagnose.ts` | Persisted records | Client counts/buckets; sample size labelled | Empty chart messages |
| Integrations health | `GET /api/health` | Health handler | Probes | Status mapping | `unverified`/`unavailable`; pending count omitted if not reported |
| Integrations telemetry | `GET /api/telemetry/overview?workspaceId=` | `telemetry.ts` | queue, `ai_gateway_requests`, pipeline tables | Server aggregates | “not confirmed” copy |
| Integrations organizations | `GET /api/organizations?workspaceId=` | `organizations.ts` | `organizations` | Count/list | Loading/unavailable/no-linked copy |
| Members | `GET /api/workspaces/:id/members` | `workspaces.ts` | `workspace_members` + profiles | Role formatting | Empty state |
| Billing usage | `GET /api/organizations` | `organizations.ts` | `organizations` quota fields | Formatting | Inactive subscription notice |
| Settings profile | `GET/PUT /api/user/profile` | `users.ts` | `user_profiles` | Form state | Validation errors; no fake save |
| Settings workspace | `GET/PATCH /api/workspaces/:id` | `workspaces.ts` | `workspaces` | Form state | Permission-aware disabled state |
| Security session | `/api/auth/session` | `auth.ts` | Signed session cookie | Identity/profile/workspace | Anonymous state |
| Security audit trail | `GET /api/telemetry/audit-logs` | `telemetry.ts` | `workspace_audit_logs` | Owner/admin gate | Permission notice |
| Feedback center | `GET /api/feedback` | `feedback.ts` | `feedback_submissions` | Status/category formatting | Empty state |
| Admin feedback/security | `/api/admin/feedback`, `/api/admin/security-reports` | Admin routers | Feedback/security tables | Role-gated | Access denied |
| Notifications | `GET /api/notifications` | `notifications.ts` | `hopper_notifications` | Unread count | Empty menu |

---

## 3. Production Mock and Fallback Rules

- `AI_PROVIDER=mock` is rejected by `validateRuntimeConfig()` when `NODE_ENV=production`. Production must configure a live provider key.
- Deterministic diagnosis may still occur at runtime after a configured provider fails. The API returns `isFallback`/`provider`, and the UI labels it “Deterministic result” with an explicit warning.
- Billing validation-mode responses are limited to non-production/test paths; production without Stripe fails closed with `503`.
- Local sample logs in Investigations are labelled and never persisted.
- No production route silently falls back to an in-memory business store; queue/coordination fallbacks are test/development scoped.

---

## 4. Verification

- `frontend/e2e/route-coverage.spec.ts` exercises populated, empty, error, and sign-out states across Activity, Repositories, Diagnoses, Investigations, Trends, Integrations, and Security.
- `frontend/e2e/a11y.spec.ts` runs axe WCAG A/AA checks on login, overview, and settings.
- `backend/tests/runtime-config.test.ts` proves production mock-AI rejection.
- `backend/tests/metrics-api.test.ts` proves the observability endpoint fails closed without a token.
- `frontend/e2e/auth.spec.ts` proves legacy localStorage tokens are purged and ignored.
