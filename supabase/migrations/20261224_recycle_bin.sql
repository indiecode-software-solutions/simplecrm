-- Dedicated archive table for soft-deleted Leads and Follow-ups (30-day retention).
-- Keeps live CRM tables (leads, follow_ups), Analytics, Work Reports, webhooks,
-- deduplication, and push reminders completely untouched and leak-free.

create table if not exists public.recycle_bin (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references public.companies(id) on delete cascade,
  entity_type text not null check (entity_type in ('lead', 'follow_up')),
  entity_id text not null,
  title text not null default '',
  subtitle text not null default '',
  pipeline_id uuid null,
  pipeline_name text null,
  stage_label text null,
  assigned_to text null,
  payload jsonb not null default '{}'::jsonb,
  related_payload jsonb not null default '[]'::jsonb,
  deleted_by_id uuid null,
  deleted_by_name text null,
  deleted_at timestamptz not null default now(),
  expires_at timestamptz not null default (now() + interval '30 days')
);

create index if not exists idx_recycle_bin_company_deleted_at
  on public.recycle_bin (company_id, deleted_at desc);

create index if not exists idx_recycle_bin_company_expires_at
  on public.recycle_bin (company_id, expires_at);

alter table public.recycle_bin enable row level security;

drop policy if exists "tenant_isolation_recycle_bin" on public.recycle_bin;
create policy "tenant_isolation_recycle_bin"
  on public.recycle_bin
  for all
  to authenticated
  using (company_id = public.current_company_id())
  with check (company_id = public.current_company_id());

grant all on public.recycle_bin to service_role;
grant select, insert, update, delete on public.recycle_bin to authenticated;
