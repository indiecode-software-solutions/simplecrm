-- Daily work report email preferences on crm_users
alter table public.crm_users
  add column if not exists daily_report_enabled boolean not null default false,
  add column if not exists daily_report_time text not null default '20:00',
  add column if not exists daily_report_last_sent_date text;
