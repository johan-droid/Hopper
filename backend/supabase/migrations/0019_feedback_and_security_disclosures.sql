-- 0019_feedback_and_security_disclosures.sql
-- Complete Feedback, Bug Reporting, In-App Notifications, and Strictly Isolated
-- Confidential Security Disclosure Schema. Forward-only & idempotent.

-- ==============================================================================
-- 1. Explicit Platform Capability Flags on user_profiles (separated from workspace roles)
-- ==============================================================================
ALTER TABLE user_profiles
  ADD COLUMN IF NOT EXISTS is_feedback_admin BOOLEAN NOT NULL DEFAULT FALSE;

ALTER TABLE user_profiles
  ADD COLUMN IF NOT EXISTS is_security_reviewer BOOLEAN NOT NULL DEFAULT FALSE;

-- ==============================================================================
-- 2. General Feedback & Bug Reports (strictly excludes security_reports)
-- ==============================================================================
CREATE TABLE IF NOT EXISTS feedback_submissions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  reference_id TEXT NOT NULL UNIQUE,
  idempotency_key TEXT UNIQUE,
  user_profile_id UUID NOT NULL REFERENCES user_profiles(id) ON DELETE CASCADE,
  workspace_id UUID REFERENCES workspaces(id) ON DELETE SET NULL,
  category TEXT NOT NULL CHECK (
    category IN ('bug_report', 'feature_request', 'general_feedback', 'improvement', 'performance')
  ),
  title TEXT NOT NULL,
  description TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'submitted' CHECK (
    status IN ('submitted', 'under_review', 'planned', 'in_progress', 'awaiting_user', 'resolved', 'closed', 'declined')
  ),
  priority TEXT NOT NULL DEFAULT 'medium' CHECK (
    priority IN ('low', 'medium', 'high', 'critical')
  ),
  affected_route TEXT,
  steps_to_reproduce TEXT,
  expected_behavior TEXT,
  actual_behavior TEXT,
  problem_statement TEXT,
  diagnostic_context JSONB NOT NULL DEFAULT '{}'::jsonb,
  assigned_admin_id UUID REFERENCES user_profiles(id) ON DELETE SET NULL,
  duplicate_of_id UUID REFERENCES feedback_submissions(id) ON DELETE SET NULL,
  related_submission_ids JSONB NOT NULL DEFAULT '[]'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  resolved_at TIMESTAMPTZ
);

CREATE INDEX IF NOT EXISTS idx_feedback_sub_user_created
  ON feedback_submissions(user_profile_id, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_feedback_sub_status_created
  ON feedback_submissions(status, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_feedback_sub_category_created
  ON feedback_submissions(category, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_feedback_sub_priority_status
  ON feedback_submissions(priority, status);

CREATE INDEX IF NOT EXISTS idx_feedback_sub_assigned
  ON feedback_submissions(assigned_admin_id)
  WHERE assigned_admin_id IS NOT NULL;

-- ==============================================================================
-- 3. Feedback Messages (public replies vs strictly private internal admin notes)
-- ==============================================================================
CREATE TABLE IF NOT EXISTS feedback_messages (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  submission_id UUID NOT NULL REFERENCES feedback_submissions(id) ON DELETE CASCADE,
  author_profile_id UUID REFERENCES user_profiles(id) ON DELETE SET NULL,
  message TEXT NOT NULL,
  visibility TEXT NOT NULL DEFAULT 'public' CHECK (visibility IN ('public', 'internal_note')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_feedback_msg_sub_created
  ON feedback_messages(submission_id, created_at ASC);

CREATE INDEX IF NOT EXISTS idx_feedback_msg_sub_vis
  ON feedback_messages(submission_id, visibility);

-- ==============================================================================
-- 4. Private Binary Attachments (raster PNG/JPEG/WEBP validated by magic bytes, max 2 MB)
-- ==============================================================================
CREATE TABLE IF NOT EXISTS feedback_attachments (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  submission_id UUID NOT NULL REFERENCES feedback_submissions(id) ON DELETE CASCADE,
  uploader_profile_id UUID REFERENCES user_profiles(id) ON DELETE SET NULL,
  storage_key TEXT NOT NULL UNIQUE,
  original_filename TEXT NOT NULL,
  detected_content_type TEXT NOT NULL CHECK (
    detected_content_type IN ('image/png', 'image/jpeg', 'image/webp')
  ),
  file_size INT NOT NULL CHECK (file_size > 0 AND file_size <= 2097152),
  content BYTEA NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_feedback_att_sub
  ON feedback_attachments(submission_id, created_at ASC);

-- ==============================================================================
-- 5. Feedback Assignments & Status History
-- ==============================================================================
CREATE TABLE IF NOT EXISTS feedback_assignments (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  submission_id UUID NOT NULL REFERENCES feedback_submissions(id) ON DELETE CASCADE,
  assigned_to_profile_id UUID REFERENCES user_profiles(id) ON DELETE SET NULL,
  assigned_by_profile_id UUID REFERENCES user_profiles(id) ON DELETE SET NULL,
  assigned_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_feedback_assign_sub
  ON feedback_assignments(submission_id, assigned_at DESC);

CREATE TABLE IF NOT EXISTS feedback_status_history (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  submission_id UUID NOT NULL REFERENCES feedback_submissions(id) ON DELETE CASCADE,
  previous_status TEXT,
  new_status TEXT NOT NULL,
  changed_by_profile_id UUID REFERENCES user_profiles(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_feedback_hist_sub
  ON feedback_status_history(submission_id, created_at ASC);

-- ==============================================================================
-- 6. Restricted Confidential Security Vulnerability Disclosures (AES-256-GCM encrypted)
-- ==============================================================================
CREATE TABLE IF NOT EXISTS security_reports (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  reference_id TEXT NOT NULL UNIQUE,
  idempotency_key TEXT UNIQUE,
  reporter_profile_id UUID NOT NULL REFERENCES user_profiles(id) ON DELETE CASCADE,
  title TEXT NOT NULL,
  vulnerability_category TEXT NOT NULL CHECK (
    vulnerability_category IN (
      'broken_access_control',
      'authentication',
      'authorization_idor',
      'sql_injection',
      'xss',
      'ssrf',
      'information_disclosure',
      'cryptographic_weakness',
      'business_logic',
      'other'
    )
  ),
  affected_component TEXT NOT NULL,
  severity TEXT NOT NULL CHECK (severity IN ('low', 'medium', 'high', 'critical')),
  encrypted_details TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'submitted' CHECK (
    status IN ('submitted', 'triaging', 'confirmed', 'remediating', 'resolved', 'closed', 'invalid')
  ),
  assigned_reviewer_id UUID REFERENCES user_profiles(id) ON DELETE SET NULL,
  remediation_notes TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  resolved_at TIMESTAMPTZ
);

CREATE INDEX IF NOT EXISTS idx_sec_reports_reporter
  ON security_reports(reporter_profile_id, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_sec_reports_status_sev
  ON security_reports(status, severity, created_at DESC);

CREATE TABLE IF NOT EXISTS security_report_messages (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  report_id UUID NOT NULL REFERENCES security_reports(id) ON DELETE CASCADE,
  author_profile_id UUID REFERENCES user_profiles(id) ON DELETE SET NULL,
  encrypted_message TEXT NOT NULL,
  visibility TEXT NOT NULL DEFAULT 'reporter_and_reviewers' CHECK (
    visibility IN ('reporter_and_reviewers', 'reviewer_internal')
  ),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_sec_msg_report_created
  ON security_report_messages(report_id, created_at ASC);

CREATE TABLE IF NOT EXISTS security_report_attachments (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  report_id UUID NOT NULL REFERENCES security_reports(id) ON DELETE CASCADE,
  uploader_profile_id UUID REFERENCES user_profiles(id) ON DELETE SET NULL,
  storage_key TEXT NOT NULL UNIQUE,
  original_filename TEXT NOT NULL,
  detected_content_type TEXT NOT NULL CHECK (
    detected_content_type IN ('image/png', 'image/jpeg', 'image/webp')
  ),
  file_size INT NOT NULL CHECK (file_size > 0 AND file_size <= 2097152),
  encrypted_content TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_sec_att_report
  ON security_report_attachments(report_id, created_at ASC);

-- ==============================================================================
-- 7. Audit Trail & In-App Notifications
-- ==============================================================================
CREATE TABLE IF NOT EXISTS feedback_audit_events (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  actor_profile_id UUID REFERENCES user_profiles(id) ON DELETE SET NULL,
  resource_type TEXT NOT NULL CHECK (resource_type IN ('feedback_submission', 'security_report')),
  resource_id UUID NOT NULL,
  action TEXT NOT NULL,
  safe_metadata JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_feedback_audit_res
  ON feedback_audit_events(resource_type, resource_id, created_at DESC);

CREATE TABLE IF NOT EXISTS hopper_notifications (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  recipient_profile_id UUID NOT NULL REFERENCES user_profiles(id) ON DELETE CASCADE,
  kind TEXT NOT NULL,
  title TEXT NOT NULL,
  body TEXT NOT NULL,
  link_route TEXT,
  dedupe_key TEXT,
  is_read BOOLEAN NOT NULL DEFAULT FALSE,
  read_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE UNIQUE INDEX IF NOT EXISTS idx_notifications_dedupe
  ON hopper_notifications(recipient_profile_id, dedupe_key)
  WHERE dedupe_key IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_notifications_recipient_created
  ON hopper_notifications(recipient_profile_id, is_read, created_at DESC);

-- ==============================================================================
-- 8. Row-Level Security & PostgREST Role Isolation (0016 pattern)
-- ==============================================================================
ALTER TABLE feedback_submissions ENABLE ROW LEVEL SECURITY;
ALTER TABLE feedback_submissions FORCE ROW LEVEL SECURITY;
ALTER TABLE feedback_messages ENABLE ROW LEVEL SECURITY;
ALTER TABLE feedback_messages FORCE ROW LEVEL SECURITY;
ALTER TABLE feedback_attachments ENABLE ROW LEVEL SECURITY;
ALTER TABLE feedback_attachments FORCE ROW LEVEL SECURITY;
ALTER TABLE feedback_assignments ENABLE ROW LEVEL SECURITY;
ALTER TABLE feedback_assignments FORCE ROW LEVEL SECURITY;
ALTER TABLE feedback_status_history ENABLE ROW LEVEL SECURITY;
ALTER TABLE feedback_status_history FORCE ROW LEVEL SECURITY;
ALTER TABLE security_reports ENABLE ROW LEVEL SECURITY;
ALTER TABLE security_reports FORCE ROW LEVEL SECURITY;
ALTER TABLE security_report_messages ENABLE ROW LEVEL SECURITY;
ALTER TABLE security_report_messages FORCE ROW LEVEL SECURITY;
ALTER TABLE security_report_attachments ENABLE ROW LEVEL SECURITY;
ALTER TABLE security_report_attachments FORCE ROW LEVEL SECURITY;
ALTER TABLE feedback_audit_events ENABLE ROW LEVEL SECURITY;
ALTER TABLE feedback_audit_events FORCE ROW LEVEL SECURITY;
ALTER TABLE hopper_notifications ENABLE ROW LEVEL SECURITY;
ALTER TABLE hopper_notifications FORCE ROW LEVEL SECURITY;

DO $$
DECLARE
  target_role TEXT;
  tbl TEXT;
  tables TEXT[] := ARRAY[
    'feedback_submissions',
    'feedback_messages',
    'feedback_attachments',
    'feedback_assignments',
    'feedback_status_history',
    'security_reports',
    'security_report_messages',
    'security_report_attachments',
    'feedback_audit_events',
    'hopper_notifications'
  ];
BEGIN
  FOREACH tbl IN ARRAY tables LOOP
    FOREACH target_role IN ARRAY ARRAY['anon', 'authenticated'] LOOP
      IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = target_role) THEN
        EXECUTE format('REVOKE ALL ON TABLE %I FROM %I', tbl, target_role);
      END IF;
    END LOOP;

    IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'hopper_app') THEN
      EXECUTE format('DROP POLICY IF EXISTS %I ON %I', tbl || '_runtime', tbl);
      EXECUTE format('CREATE POLICY %I ON %I FOR ALL TO hopper_app USING (true) WITH CHECK (true)', tbl || '_runtime', tbl);
    END IF;
  END LOOP;
END $$;
