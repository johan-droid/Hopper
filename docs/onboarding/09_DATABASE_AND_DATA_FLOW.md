# 09 — Database & Data Flow

Hopper runs on **PostgreSQL 16 (local/CI) / 17.11 (live Supabase)** with `uuid-ossp` and `pgvector` extensions. There is no ORM—all SQL queries live cleanly inside typed repository classes under [`backend/src/db/repositories/`](../../backend/src/db/repositories/) using parameterized `$1, $2` bindings.

---

## 1. Core Schema & Entity Relationships (Diagram 9)

```mermaid
erDiagram
  user_profiles ||--o{ workspaces : "owns (owner_id)"
  user_profiles ||--o{ workspace_members : "joins (user_id)"
  workspaces ||--o{ workspace_members : "contains (workspace_id)"
  workspaces ||--o{ organizations : "links (workspace_id)"
  workspaces ||--o| workspace_sync_states : "tracks sync (workspace_id)"
  organizations ||--o{ repositories : "owns (org_id)"
  workspaces ||--o{ repositories : "scopes (workspace_id)"
  repositories ||--o{ failure_signatures : "groups (repo_id)"
  repositories ||--o{ workflow_failures : "records (repo_id)"
  failure_signatures ||--o{ workflow_failures : "matches (signature_id)"
  workflow_failures ||--o| diagnostic_reports : "explains (failure_id)"

  workspaces {
    uuid id PK
    text name
    text type
    uuid owner_id FK
    boolean is_public
  }
  organizations {
    uuid id PK
    bigint github_installation_id
    text github_account_login
    uuid workspace_id FK
    text installation_status
  }
  repositories {
    uuid id PK
    uuid org_id FK
    uuid workspace_id FK
    bigint github_repo_id
    text full_name
    text default_branch
  }
  failure_signatures {
    uuid id PK
    uuid repo_id FK
    char signature_hash
    text error_category
    vector embedding
    int total_occurrences
    numeric flakiness_score
  }
  workflow_failures {
    uuid id PK
    uuid repo_id FK
    uuid signature_id FK
    bigint github_job_id
    char commit_sha
    text branch
    text sanitized_log_snippet
  }
  diagnostic_reports {
    uuid id PK
    uuid failure_id FK
    text root_cause_clues
    text suggested_next_check
    text llm_model_used
  }
```

### Operational, Queue, AI & Feedback Tables (`0009`–`0034`)
Beyond the core tenant & CI entities above, PostgreSQL stores:
- **Durable Queue & Coordination (`0010`, `0027`, `0029`, `0034`):** `hopper_job_queue`, `hopper_job_dead_letters`, `hopper_webhook_deliveries`, `hopper_rate_limits`, `hopper_diagnosis_locks`, `hopper_processed_events`.
- **AI Governance & Telemetry (`0009`, `0012`, `0014`, `0030`):** `ai_budget_ledgers`, `ai_cost_reservations`, `ai_gateway_requests`, `ai_circuit_breakers`.
- **Security, Sync & Audit (`0013`, `0015`, `0017`, `0018`, `0024`, `0025`, `0031`):** `user_onboarding_states`, `github_api_rate_limits`, `github_integration_audit_events`, `github_publication_attempts`, `hopper_revoked_tokens`, `workspace_audit_logs`, `system_telemetry_events`, `workspace_sync_states`, `hopper_notifications`, `hopper_alert_state`.
- **Feedback & Disclosures (`0019`):** `feedback_submissions`, `feedback_messages`, `feedback_attachments`, `security_reports`, `security_report_messages`, `security_report_attachments`.

---

## 2. Workspace Ownership Trigger & Multi-Tenant Isolation

1. When an organization links to a workspace (`organizations.workspace_id`), PostgreSQL trigger `trg_repo_inherit_workspace` (`0007_link_workspace_organizations.sql`) automatically populates `repositories.workspace_id` on insert or org update.
2. Application routes check `canAccessWorkspace` / `requireWorkspaceRole` before querying.
3. Database migrations `0005`, `0008`, `0011`, `0016`, `0032`, `0033` enforce Row-Level Security (`FORCE ROW LEVEL SECURITY`) on Supabase roles (`anon`, `authenticated`) and restrict runtime privilege to the `hopper_app` role (`DATABASE_URL`), while blocking the retired default password in `0008`. *(Note `BE-018`: Express enforces tenant scoping in app middleware/repositories rather than setting per-request Postgres session variables yet.)*

---

## 3. Forward-Only Migrations (`backend/src/db/migrator.ts`)

- Migrations are numbered `0001_initial_schema.sql` through `0034_queue_processed_events_lease_and_recovery.sql` (34 files).
- `runMigrations()` acquires a session advisory lock (`pg_advisory_lock(hashtext('hopper_schema_migrations'))`), ensuring concurrent deploys never race.
- Every SQL file executes inside `BEGIN`/`COMMIT` unless it contains `CREATE INDEX CONCURRENTLY`.
- **Golden Rule:** Never modify an already-applied migration. Always create `0035_<descriptive_name>.sql` with `IF NOT EXISTS` / idempotent SQL and explicit `ENABLE ROW LEVEL SECURITY` on any new table.
