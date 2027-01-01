-- Google Sheets Lead Sync Integration (idempotent).
-- Connects public/link-shared Google Sheets (including Meta Lead Ads -> Google Sheets)
-- to SimpleCRM pipelines with automatic 2-minute background sync and row deduplication.

create table if not exists public.google_sheet_connections (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references public.companies(id) on delete cascade,
  name text not null,
  sheet_url text not null,
  spreadsheet_id text not null,
  sheet_gid text not null default '0',
  pipeline_id uuid references public.pipelines(id) on delete set null,
  entry_stage_id text not null default 'new',
  column_mapping jsonb not null default '{}'::jsonb,
  detected_headers jsonb not null default '[]'::jsonb,
  is_active boolean not null default true,
  total_imported integer not null default 0,
  last_row_count integer not null default 0,
  last_synced_at timestamptz,
  last_error text,
  created_by text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists idx_google_sheet_connections_company
  on public.google_sheet_connections (company_id, created_at desc);

create index if not exists idx_google_sheet_connections_active
  on public.google_sheet_connections (is_active)
  where is_active = true;

create table if not exists public.google_sheet_synced_rows (
  connection_id uuid not null references public.google_sheet_connections(id) on delete cascade,
  row_key text not null,
  lead_id uuid references public.leads(id) on delete set null,
  created_at timestamptz not null default now(),
  primary key (connection_id, row_key)
);

alter table public.google_sheet_connections enable row level security;
alter table public.google_sheet_synced_rows enable row level security;

drop policy if exists "google_sheet_connections_company_manage" on public.google_sheet_connections;
create policy "google_sheet_connections_company_manage"
  on public.google_sheet_connections
  for all
  to authenticated
  using (company_id = public.current_company_id())
  with check (company_id = public.current_company_id());

-- google_sheet_synced_rows is intentionally service-role only (no client policies).

-- Schedule automatic background Google Sheets sync every 2 minutes via pg_cron & pg_net
create extension if not exists pg_cron;
create extension if not exists pg_net;

create or replace function public.trigger_google_sheets_sync()
returns jsonb
language plpgsql
security definer
set search_path = public, vault, net
as $$
declare
  project_url text := 'https://xrnawvpypkggpjervppb.supabase.co';
  cron_secret text;
  request_id bigint;
  active_count int;
begin
  select count(*)
  into active_count
  from public.google_sheet_connections gc
  join public.companies c on c.id = gc.company_id
  where coalesce(gc.is_active, true) = true
    and (
      c.is_billing_exempt = true
      or (
        c.subscription_status = 'active'
        and (c.current_period_end is null or c.current_period_end + interval '3 days' > now())
      )
      or c.subscription_status = 'past_due'
      or (c.subscription_status in ('trialing', 'pilot_extended') and c.trial_ends_at > now())
    );

  if active_count = 0 then
    return jsonb_build_object('status', 'skipped', 'reason', 'no_active_google_sheets');
  end if;

  select ds.decrypted_secret
  into cron_secret
  from vault.decrypted_secrets ds
  where ds.name = 'discovery_autopilot_cron_secret'
  limit 1;

  if cron_secret is null or length(trim(cron_secret)) = 0 then
    return jsonb_build_object('status', 'error', 'reason', 'missing_vault_cron_secret');
  end if;

  select net.http_post(
    url := project_url || '/functions/v1/google-sheets-sync',
    headers := jsonb_build_object(
      'Content-Type', 'application/json',
      'X-Cron-Secret', cron_secret
    ),
    body := jsonb_build_object(
      'action', 'sync_all',
      'triggered_by', 'pg_cron'
    )
  ) into request_id;

  return jsonb_build_object(
    'request_id', request_id,
    'status', 'queued',
    'active_sheets', active_count
  );
end;
$$;

revoke all on function public.trigger_google_sheets_sync() from public, anon, authenticated;
grant execute on function public.trigger_google_sheets_sync() to postgres, service_role;

do $$
begin
  if exists (select 1 from cron.job where jobname = 'google-sheets-lead-sync-sweep') then
    perform cron.unschedule('google-sheets-lead-sync-sweep');
  end if;
end $$;

select cron.schedule(
  'google-sheets-lead-sync-sweep',
  '*/2 * * * *',
  $$select public.trigger_google_sheets_sync();$$
);
