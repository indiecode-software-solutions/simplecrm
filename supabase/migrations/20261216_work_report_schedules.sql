-- Work report email schedules (fixed 6:00 PM local time)
alter table public.crm_users
  add column if not exists report_daily_enabled boolean not null default false,
  add column if not exists report_weekly_enabled boolean not null default false,
  add column if not exists report_monthly_enabled boolean not null default false,
  add column if not exists report_scheduled_types jsonb not null default '[]'::jsonb,
  add column if not exists report_last_sent_daily text,
  add column if not exists report_last_sent_weekly text,
  add column if not exists report_last_sent_monthly text;
