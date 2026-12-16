-- Work report admin delivery scope ('all' | 'personal') and pg_cron 6:00 PM trigger
alter table public.crm_users
  add column if not exists report_schedule_scope text not null default 'all';

create extension if not exists pg_cron;
create extension if not exists pg_net;

create or replace function public.trigger_daily_work_reports()
returns jsonb
language plpgsql
security definer
set search_path = public, vault, net
as $$
declare
  project_url text := 'https://xrnawvpypkggpjervppb.supabase.co';
  cron_secret text;
  request_id bigint;
  enabled_count int;
begin
  select count(*)
  into enabled_count
  from public.crm_users u
  where (
    coalesce(u.report_daily_enabled, false) = true
    or coalesce(u.report_weekly_enabled, false) = true
    or coalesce(u.report_monthly_enabled, false) = true
  )
    and u.email is not null
    and length(trim(u.email)) > 0;

  if enabled_count = 0 then
    return jsonb_build_object('status', 'skipped', 'reason', 'no_scheduled_recipients');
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
    url := project_url || '/functions/v1/daily-work-report',
    headers := jsonb_build_object(
      'Content-Type', 'application/json',
      'X-Cron-Secret', cron_secret
    ),
    body := jsonb_build_object(
      'action', 'run_scheduled',
      'triggered_by', 'pg_cron'
    )
  ) into request_id;

  return jsonb_build_object(
    'request_id', request_id,
    'status', 'queued',
    'enabled_users', enabled_count
  );
end;
$$;

revoke all on function public.trigger_daily_work_reports() from public, anon, authenticated;
grant execute on function public.trigger_daily_work_reports() to postgres, service_role;

do $$
begin
  if exists (select 1 from cron.job where jobname = 'work-report-schedule-sweep') then
    perform cron.unschedule('work-report-schedule-sweep');
  end if;
end $$;

-- Run every 30 minutes so both :00 and :30 timezones (e.g. Asia/Kolkata UTC+05:30)
-- trigger right after 6:00 PM local time.
select cron.schedule(
  'work-report-schedule-sweep',
  '*/30 * * * *',
  $$select public.trigger_daily_work_reports();$$
);
