-- ============================================================================
-- Operations Engine Core: Locations, Checklists, Tasks, Runs, and Issues
-- Provides the multi-tenant data layer for standard operating procedures (SOPs),
-- checklist execution, inspections, and frontline issue triage.
-- ============================================================================

BEGIN;

-- ----------------------------------------------------------------------------
-- 1. public.ops_locations (Multi-Store / Branch Registry)
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.ops_locations (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id uuid NOT NULL REFERENCES public.companies(id) ON DELETE CASCADE,
  name text NOT NULL,
  code text,
  address text,
  city text,
  region text,
  manager_name text,
  manager_phone text,
  is_active boolean NOT NULL DEFAULT true,
  metadata jsonb DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT timezone('utc'::text, now()),
  updated_at timestamptz NOT NULL DEFAULT timezone('utc'::text, now())
);

CREATE INDEX IF NOT EXISTS idx_ops_locations_company
  ON public.ops_locations (company_id, is_active);

ALTER TABLE public.ops_locations ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.ops_locations FROM PUBLIC, anon;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.ops_locations TO authenticated;

-- ----------------------------------------------------------------------------
-- 2. public.ops_templates (Checklist, Audit & SOP Templates)
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.ops_templates (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id uuid NOT NULL REFERENCES public.companies(id) ON DELETE CASCADE,
  title text NOT NULL,
  description text,
  type text NOT NULL DEFAULT 'checklist', -- 'checklist', 'task', 'audit', 'sop'
  category text DEFAULT 'general',        -- 'opening', 'closing', 'hygiene', 'safety', 'maintenance', 'general'
  frequency text DEFAULT 'daily',         -- 'once', 'daily', 'shift', 'weekly', 'monthly'
  shift_target text DEFAULT 'all',        -- 'all', 'morning', 'afternoon', 'night'
  assigned_roles text[] DEFAULT ARRAY['staff', 'manager']::text[],
  assigned_locations uuid[] DEFAULT NULL,
  is_scored boolean NOT NULL DEFAULT false,
  pass_threshold_percent integer DEFAULT 80,
  estimated_minutes integer DEFAULT 10,
  is_active boolean NOT NULL DEFAULT true,
  items_count integer DEFAULT 0,
  created_by text,
  created_at timestamptz NOT NULL DEFAULT timezone('utc'::text, now()),
  updated_at timestamptz NOT NULL DEFAULT timezone('utc'::text, now())
);

CREATE INDEX IF NOT EXISTS idx_ops_templates_company
  ON public.ops_templates (company_id, type, is_active);

ALTER TABLE public.ops_templates ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.ops_templates FROM PUBLIC, anon;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.ops_templates TO authenticated;

-- ----------------------------------------------------------------------------
-- 3. public.ops_template_items (Template Checklist Questions / Checkpoints)
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.ops_template_items (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  template_id uuid NOT NULL REFERENCES public.ops_templates(id) ON DELETE CASCADE,
  company_id uuid NOT NULL REFERENCES public.companies(id) ON DELETE CASCADE,
  section_name text DEFAULT 'General',
  title text NOT NULL,
  description text,
  input_type text NOT NULL DEFAULT 'yes_no', -- 'yes_no', 'pass_fail', 'number', 'text', 'photo_only', 'select'
  options jsonb DEFAULT NULL,
  min_value numeric DEFAULT NULL,
  max_value numeric DEFAULT NULL,
  unit text DEFAULT NULL,
  requires_photo boolean NOT NULL DEFAULT false,
  requires_notes_on_failure boolean NOT NULL DEFAULT true,
  auto_create_issue_on_failure boolean NOT NULL DEFAULT true,
  issue_severity_on_failure text DEFAULT 'medium',
  weight numeric DEFAULT 1.0,
  sort_order integer NOT NULL DEFAULT 0,
  created_at timestamptz NOT NULL DEFAULT timezone('utc'::text, now())
);

CREATE INDEX IF NOT EXISTS idx_ops_template_items_lookup
  ON public.ops_template_items (template_id, sort_order ASC);

ALTER TABLE public.ops_template_items ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.ops_template_items FROM PUBLIC, anon;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.ops_template_items TO authenticated;

-- ----------------------------------------------------------------------------
-- 4. public.ops_tasks (Operational Tasks & Shift Assignments)
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.ops_tasks (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id uuid NOT NULL REFERENCES public.companies(id) ON DELETE CASCADE,
  location_id uuid REFERENCES public.ops_locations(id) ON DELETE SET NULL,
  title text NOT NULL,
  description text,
  priority text NOT NULL DEFAULT 'medium', -- 'low', 'medium', 'high', 'urgent'
  status text NOT NULL DEFAULT 'pending',   -- 'pending', 'in_progress', 'completed', 'overdue', 'cancelled'
  assigned_to_user_id text,
  assigned_to_name text,
  assigned_to_phone text,
  due_at timestamptz,
  completed_at timestamptz,
  completed_by_name text,
  completion_photo_url text,
  completion_notes text,
  source text DEFAULT 'manual',            -- 'manual', 'template', 'audit_failure', 'recurring'
  created_at timestamptz NOT NULL DEFAULT timezone('utc'::text, now()),
  updated_at timestamptz NOT NULL DEFAULT timezone('utc'::text, now())
);

CREATE INDEX IF NOT EXISTS idx_ops_tasks_company_status
  ON public.ops_tasks (company_id, status, due_at);

ALTER TABLE public.ops_tasks ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.ops_tasks FROM PUBLIC, anon;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.ops_tasks TO authenticated;

-- ----------------------------------------------------------------------------
-- 5. public.ops_runs (Checklist & Audit Submissions / Execution Instances)
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.ops_runs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id uuid NOT NULL REFERENCES public.companies(id) ON DELETE CASCADE,
  template_id uuid REFERENCES public.ops_templates(id) ON DELETE SET NULL,
  template_title text NOT NULL,
  location_id uuid REFERENCES public.ops_locations(id) ON DELETE SET NULL,
  location_name text,
  shift text DEFAULT 'morning',           -- 'morning', 'afternoon', 'night', 'ad_hoc'
  status text NOT NULL DEFAULT 'completed',-- 'in_progress', 'completed', 'failed', 'approved'
  total_items integer NOT NULL DEFAULT 0,
  passed_items integer NOT NULL DEFAULT 0,
  failed_items integer NOT NULL DEFAULT 0,
  score_percent numeric DEFAULT 100,
  submitted_by_name text,
  submitted_by_phone text,
  started_at timestamptz NOT NULL DEFAULT timezone('utc'::text, now()),
  completed_at timestamptz DEFAULT timezone('utc'::text, now()),
  manager_signoff_by text,
  manager_signoff_at timestamptz,
  summary_notes text,
  created_at timestamptz NOT NULL DEFAULT timezone('utc'::text, now())
);

CREATE INDEX IF NOT EXISTS idx_ops_runs_company_date
  ON public.ops_runs (company_id, created_at DESC);

ALTER TABLE public.ops_runs ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.ops_runs FROM PUBLIC, anon;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.ops_runs TO authenticated;

-- ----------------------------------------------------------------------------
-- 6. public.ops_run_items (Checkpoint Answers with Photo Evidence)
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.ops_run_items (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  run_id uuid NOT NULL REFERENCES public.ops_runs(id) ON DELETE CASCADE,
  item_id uuid REFERENCES public.ops_template_items(id) ON DELETE SET NULL,
  title text NOT NULL,
  input_type text NOT NULL DEFAULT 'yes_no',
  value text,
  is_passed boolean NOT NULL DEFAULT true,
  photo_url text,
  notes text,
  issue_id uuid,
  created_at timestamptz NOT NULL DEFAULT timezone('utc'::text, now())
);

CREATE INDEX IF NOT EXISTS idx_ops_run_items_run
  ON public.ops_run_items (run_id);

ALTER TABLE public.ops_run_items ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.ops_run_items FROM PUBLIC, anon;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.ops_run_items TO authenticated;

-- ----------------------------------------------------------------------------
-- 7. public.ops_issues (Operational Incidents & Corrective Action Tickets)
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.ops_issues (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id uuid NOT NULL REFERENCES public.companies(id) ON DELETE CASCADE,
  location_id uuid REFERENCES public.ops_locations(id) ON DELETE SET NULL,
  location_name text,
  title text NOT NULL,
  description text,
  category text NOT NULL DEFAULT 'maintenance', -- 'maintenance', 'stock', 'hygiene', 'safety', 'it', 'customer'
  severity text NOT NULL DEFAULT 'medium',      -- 'low', 'medium', 'high', 'critical'
  status text NOT NULL DEFAULT 'open',          -- 'open', 'in_progress', 'resolved', 'verified', 'closed'
  reported_by_name text,
  reported_photo_url text,
  assigned_to_name text,
  source_run_id uuid REFERENCES public.ops_runs(id) ON DELETE SET NULL,
  sla_due_at timestamptz,
  resolved_at timestamptz,
  resolved_by_name text,
  resolved_photo_url text,
  resolution_notes text,
  created_at timestamptz NOT NULL DEFAULT timezone('utc'::text, now()),
  updated_at timestamptz NOT NULL DEFAULT timezone('utc'::text, now())
);

CREATE INDEX IF NOT EXISTS idx_ops_issues_company_status
  ON public.ops_issues (company_id, status, severity, created_at DESC);

ALTER TABLE public.ops_issues ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.ops_issues FROM PUBLIC, anon;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.ops_issues TO authenticated;

COMMIT;
