-- Add campaign-based routing rules to connected_forms so multiple campaigns sharing one form can route to separate pipelines
alter table public.connected_forms
  add column if not exists campaign_rules jsonb default '[]'::jsonb;
