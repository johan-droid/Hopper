# Feedback & Security Disclosure Database Schema (`0019`)

Migration: `backend/supabase/migrations/0019_feedback_and_security_disclosures.sql`

## Schema Entities

- **`user_profiles` additions**: `is_feedback_admin BOOLEAN`, `is_security_reviewer BOOLEAN` (separate from per-workspace `workspace_members.role`).
- **`feedback_submissions`**: User bug reports, feature requests, improvements, and general feedback with `reference_id`, scoped `idempotency_key`, `status`, `priority`, optional `workspace_id`, diagnostic JSON, and duplicate linking.
- **`feedback_messages`**: Public responses and confidential `internal_note`s scoped per submission.
- **`feedback_attachments`**: Private raster attachments (`BYTEA`, `CHECK (file_size > 0 AND file_size <= 2097152)`, MIME restricted to `image/png`, `image/jpeg`, `image/webp`).
- **`feedback_assignments` & `feedback_status_history`**: Immutable assignment and status transition audit records.
- **`security_reports`**, **`security_report_messages`**, **`security_report_attachments`**: Isolated tables holding AES-256-GCM ciphertexts (`encrypted_details`, `encrypted_message`, `encrypted_content`).
- **`feedback_audit_events`**: Append-only restricted-access and triage audit log with scrubbed `safe_metadata`.
- **`hopper_notifications`**: Persistent, deduplicated (`(recipient_profile_id, dedupe_key)`) user notifications.

## Row-Level Security (RLS)

All 10 tables enforce `ENABLE ROW LEVEL SECURITY` and `FORCE ROW LEVEL SECURITY`, revoke all privileges from `anon` and `authenticated` PostgREST roles, and allow runtime access exclusively through `hopper_app`.
