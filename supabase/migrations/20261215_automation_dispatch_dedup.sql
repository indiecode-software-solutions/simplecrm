-- ============================================================================
-- Migration: Atomic Automation Dispatch Deduplication Lock
-- Purpose: Physically prevents duplicate automated Email & WhatsApp messages
--          across concurrent browser tabs, webhooks, and background sync jobs.
-- ============================================================================

CREATE TABLE IF NOT EXISTS public.automation_dispatch_locks (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id uuid NOT NULL REFERENCES public.companies(id) ON DELETE CASCADE,
  dedup_key text NOT NULL,
  lead_id uuid,
  stage_id text,
  channel text NOT NULL,
  template_key text,
  recipient text,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT uq_automation_dispatch_company_key UNIQUE (company_id, dedup_key)
);

CREATE INDEX IF NOT EXISTS idx_automation_dispatch_locks_company_lead
  ON public.automation_dispatch_locks (company_id, lead_id, created_at DESC);

ALTER TABLE public.automation_dispatch_locks ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON public.automation_dispatch_locks FROM PUBLIC, anon;
GRANT SELECT, INSERT, DELETE ON public.automation_dispatch_locks TO authenticated;
GRANT ALL ON public.automation_dispatch_locks TO service_role;

DROP POLICY IF EXISTS "tenant_isolation_automation_dispatch_locks" ON public.automation_dispatch_locks;
CREATE POLICY "tenant_isolation_automation_dispatch_locks"
  ON public.automation_dispatch_locks
  FOR ALL
  TO authenticated
  USING (company_id = public.current_company_id())
  WITH CHECK (company_id = public.current_company_id());
