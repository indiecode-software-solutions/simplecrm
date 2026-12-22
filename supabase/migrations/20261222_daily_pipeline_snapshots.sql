-- Nightly immutable pipeline & rep snapshots for historically accurate Work Reports.
-- Stores end-of-day counts per (company, date, owner_key, pipeline) so past reports
-- never drift when leads are reassigned, moved between stages, or follow-ups completed.

create table if not exists public.daily_pipeline_snapshots (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references public.companies(id) on delete cascade,
  snapshot_date date not null,
  owner_key text not null, -- crm_users.id::text, or 'unassigned'
  user_id uuid null references public.crm_users(id) on delete set null,
  pipeline_id uuid not null references public.pipelines(id) on delete cascade,
  total_leads integer not null default 0,
  untouched_24h integer not null default 0,
  overdue_follow_ups integer not null default 0,
  stage_counts jsonb not null default '{}'::jsonb,
  captured_at timestamptz not null default now(),
  constraint daily_pipeline_snapshots_uniq unique (company_id, snapshot_date, owner_key, pipeline_id)
);

create index if not exists idx_daily_pipeline_snapshots_lookup
  on public.daily_pipeline_snapshots (company_id, snapshot_date, user_id);

alter table public.daily_pipeline_snapshots enable row level security;

drop policy if exists tenant_isolation_daily_pipeline_snapshots on public.daily_pipeline_snapshots;
create policy tenant_isolation_daily_pipeline_snapshots
  on public.daily_pipeline_snapshots
  for select
  using (company_id = current_company_id());

create or replace function public.capture_daily_pipeline_snapshots(
  p_snapshot_date date default null,
  p_company_id uuid default null
)
returns integer
language plpgsql
security definer
set search_path = public
as $$
declare
  v_date date := coalesce(p_snapshot_date, (now() at time zone 'Asia/Kolkata')::date);
  v_cutoff timestamptz := now() - interval '24 hours';
  v_count integer := 0;
begin
  with active_pipelines as (
    select
      p.id,
      p.company_id,
      p.stages
    from public.pipelines p
    where lower(coalesce(p.pipeline_type, 'sales')) <> 'cold'
      and (p_company_id is null or p.company_id = p_company_id)
  ),
  resolved_leads as (
    select
      l.id as lead_id,
      l.company_id,
      l.pipeline_id,
      l.created_at,
      coalesce(ru.user_id::text, 'unassigned') as owner_key,
      ru.user_id,
      coalesce(
        (
          select coalesce(nullif(trim(s->>'name'), ''), nullif(trim(s->>'title'), ''), nullif(trim(s->>'label'), ''), l.stage)
          from jsonb_array_elements(
            case when jsonb_typeof(ap.stages) = 'array' then ap.stages else '[]'::jsonb end
          ) s
          where lower(trim(coalesce(s->>'id', ''))) = lower(trim(coalesce(l.stage, '')))
          limit 1
        ),
        nullif(trim(coalesce(l.stage, '')), ''),
        'Unstaged'
      ) as stage_label
    from public.leads l
    join active_pipelines ap on ap.id = l.pipeline_id and ap.company_id = l.company_id
    left join lateral (
      select r.user_id
      from public.resolve_crm_user_by_assignee(l.company_id, l.assigned_to) r
      limit 1
    ) ru on true
  ),
  stage_agg as (
    select
      company_id,
      pipeline_id,
      owner_key,
      max(user_id::text)::uuid as user_id,
      stage_label,
      count(*)::integer as stage_count,
      count(*) filter (
        where created_at is not null
          and created_at <= v_cutoff
          and stage_label ~* '(new|entry|lead)'
      )::integer as untouched_count
    from resolved_leads
    group by company_id, pipeline_id, owner_key, stage_label
  ),
  overdue_agg as (
    select
      rl.company_id,
      rl.pipeline_id,
      rl.owner_key,
      count(*)::integer as overdue_count
    from public.follow_ups f
    join resolved_leads rl on rl.lead_id = f.lead_id and rl.company_id = f.company_id
    where f.status <> 'completed'
      and f.due_date is not null
      and f.due_date < now()
    group by rl.company_id, rl.pipeline_id, rl.owner_key
  ),
  pipeline_owner_totals as (
    select
      sa.company_id,
      sa.pipeline_id,
      sa.owner_key,
      max(sa.user_id::text)::uuid as user_id,
      sum(sa.stage_count)::integer as total_leads,
      sum(sa.untouched_count)::integer as untouched_24h,
      coalesce(oa.overdue_count, 0)::integer as overdue_follow_ups,
      jsonb_object_agg(sa.stage_label, sa.stage_count order by sa.stage_count desc, sa.stage_label asc) as stage_counts
    from stage_agg sa
    left join overdue_agg oa
      on oa.company_id = sa.company_id
     and oa.pipeline_id = sa.pipeline_id
     and oa.owner_key = sa.owner_key
    group by sa.company_id, sa.pipeline_id, sa.owner_key, oa.overdue_count
  ),
  upserted as (
    insert into public.daily_pipeline_snapshots (
      company_id,
      snapshot_date,
      owner_key,
      user_id,
      pipeline_id,
      total_leads,
      untouched_24h,
      overdue_follow_ups,
      stage_counts,
      captured_at
    )
    select
      pot.company_id,
      v_date,
      pot.owner_key,
      pot.user_id,
      pot.pipeline_id,
      pot.total_leads,
      pot.untouched_24h,
      pot.overdue_follow_ups,
      pot.stage_counts,
      now()
    from pipeline_owner_totals pot
    on conflict (company_id, snapshot_date, owner_key, pipeline_id)
    do update set
      user_id = excluded.user_id,
      total_leads = excluded.total_leads,
      untouched_24h = excluded.untouched_24h,
      overdue_follow_ups = excluded.overdue_follow_ups,
      stage_counts = excluded.stage_counts,
      captured_at = now()
    returning 1
  )
  select count(*)::integer into v_count from upserted;

  return v_count;
end;
$$;

-- Restrict execution of the SECURITY DEFINER capture function to postgres / service_role
revoke all on function public.capture_daily_pipeline_snapshots(date, uuid) from public, anon, authenticated;

-- Schedule nightly capture at 23:55 IST (18:25 UTC)
do $$
begin
  if exists (select 1 from cron.job where jobname = 'daily-pipeline-snapshot-sweep') then
    perform cron.unschedule('daily-pipeline-snapshot-sweep');
  end if;
  perform cron.schedule(
    'daily-pipeline-snapshot-sweep',
    '25 18 * * *',
    $job$select public.capture_daily_pipeline_snapshots();$job$
  );
end;
$$;

-- Capture today's baseline snapshot right away
select public.capture_daily_pipeline_snapshots();
