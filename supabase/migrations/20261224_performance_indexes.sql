-- Targeted composite indexes for pipeline board loading, assignee filtering,
-- duplicate phone lookups, and lead activity timeline queries.

CREATE INDEX IF NOT EXISTS idx_leads_company_pipeline_created
  ON public.leads (company_id, pipeline_id, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_leads_company_assigned_created
  ON public.leads (company_id, assigned_to, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_leads_company_phone
  ON public.leads (company_id, phone)
  WHERE phone IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_lead_activities_company_lead_created
  ON public.lead_activities (company_id, lead_id, created_at DESC);

ANALYZE public.leads;
ANALYZE public.lead_activities;
