-- ============================================================================
-- Migration: Prevent duplicate Meta Leadgen ingestion & clean existing duplicates
-- Purpose:
--   1. Ensure automation_dispatch_locks exists for atomic ingest & dispatch locks.
--   2. Merge child records and remove duplicate (company_id, leadgen_id) leads.
--   3. Enforce a partial UNIQUE index on (company_id, leadgen_id) in public.leads.
-- ============================================================================

BEGIN;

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

DO $$
BEGIN
  CREATE TEMP TABLE _dup_lead_map ON COMMIT DROP AS
  WITH ranked AS (
    SELECT
      l.id,
      l.company_id,
      l.leadgen_id,
      first_value(l.id) OVER (
        PARTITION BY l.company_id, l.leadgen_id
        ORDER BY
          CASE WHEN coalesce(lower(trim(l.stage)), 'new') NOT IN ('', 'new') THEN 0 ELSE 1 END,
          CASE WHEN coalesce(trim(l.notes), '') <> '' THEN 0 ELSE 1 END,
          l.created_at ASC NULLS LAST,
          l.id ASC
      ) AS keep_id,
      row_number() OVER (
        PARTITION BY l.company_id, l.leadgen_id
        ORDER BY
          CASE WHEN coalesce(lower(trim(l.stage)), 'new') NOT IN ('', 'new') THEN 0 ELSE 1 END,
          CASE WHEN coalesce(trim(l.notes), '') <> '' THEN 0 ELSE 1 END,
          l.created_at ASC NULLS LAST,
          l.id ASC
      ) AS rn
    FROM public.leads l
    WHERE l.leadgen_id IS NOT NULL
      AND length(trim(l.leadgen_id)) > 0
  )
  SELECT id AS dup_id, keep_id
  FROM ranked
  WHERE rn > 1;

  IF EXISTS (SELECT 1 FROM _dup_lead_map) THEN
    UPDATE public.lead_activities a
    SET lead_id = m.keep_id
    FROM _dup_lead_map m
    WHERE a.lead_id = m.dup_id;

    UPDATE public.follow_ups f
    SET lead_id = m.keep_id
    FROM _dup_lead_map m
    WHERE f.lead_id = m.dup_id;

    UPDATE public.email_logs e
    SET lead_id = m.keep_id
    FROM _dup_lead_map m
    WHERE e.lead_id = m.dup_id;

    UPDATE public.whatsapp_messages w
    SET lead_id = m.keep_id
    FROM _dup_lead_map m
    WHERE w.lead_id = m.dup_id;

    UPDATE public.meta_capi_logs c
    SET lead_id = m.keep_id
    FROM _dup_lead_map m
    WHERE c.lead_id = m.dup_id;

    DELETE FROM public.leads l
    USING _dup_lead_map m
    WHERE l.id = m.dup_id;
  END IF;
END $$;

DROP INDEX IF EXISTS public.idx_leads_company_leadgen_top;
CREATE UNIQUE INDEX IF NOT EXISTS uq_leads_company_leadgen_id
  ON public.leads (company_id, leadgen_id)
  WHERE leadgen_id IS NOT NULL AND length(trim(leadgen_id)) > 0;

COMMIT;
