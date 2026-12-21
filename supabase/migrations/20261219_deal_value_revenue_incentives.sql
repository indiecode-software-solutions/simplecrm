-- ============================================================================
-- Deal Value, Closed Revenue, Audit Trail & Rep Incentives
-- Safe, additive migration (idempotent; no drops or destructive backfills).
-- ============================================================================

-- 1. Company-level currency (default INR)
alter table public.companies
  add column if not exists currency text not null default 'INR';

-- 2. Pipeline revenue configuration
-- track_revenue separates real sales pipelines from discovery/cold pipelines
-- (whose Qualified stage may also be flagged is_won = true).
alter table public.pipelines
  add column if not exists track_revenue boolean not null default false,
  add column if not exists default_deal_value numeric(14, 2) not null default 0,
  add column if not exists require_deal_value boolean not null default false;

-- 3. Lead forecast value, financial closed truth, and incentive snapshot
alter table public.leads
  add column if not exists deal_value numeric(14, 2) not null default 0,
  add column if not exists closed_value numeric(14, 2),
  add column if not exists closed_at timestamptz,
  add column if not exists won_by_user_id uuid,
  add column if not exists incentive_rate_snapshot numeric(6, 2);

-- Index for period-based revenue & incentive reporting
create index if not exists idx_leads_company_closed_at
  on public.leads (company_id, closed_at desc)
  where closed_at is not null;

-- 4. Per-rep incentive rates (constant fallback + optional per-pipeline overrides)
-- Example incentive_rates JSON: { "<pipeline_id>": 5, "default": 2 }
alter table public.crm_users
  add column if not exists incentive_percent numeric(6, 2) not null default 0,
  add column if not exists incentive_rates jsonb not null default '{}'::jsonb;

alter table public.crm_users
  drop constraint if exists crm_users_incentive_rates_object,
  add constraint crm_users_incentive_rates_object check (
    incentive_rates is null or jsonb_typeof(incentive_rates) = 'object'
  );

-- 5. Immutable audit log for every deal_value / closed_value / won-snapshot change
create table if not exists public.lead_value_history (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null,
  lead_id uuid not null references public.leads(id) on delete cascade,
  field text not null check (
    field in (
      'deal_value',
      'closed_value',
      'closed_at',
      'won_by_user_id',
      'incentive_rate_snapshot',
      'reopened'
    )
  ),
  old_value text,
  new_value text,
  changed_by_user_id uuid,
  changed_by_name text,
  reason text,
  created_at timestamptz not null default now()
);

create index if not exists idx_lead_value_history_lead
  on public.lead_value_history (company_id, lead_id, created_at desc);

alter table public.lead_value_history enable row level security;

drop policy if exists "tenant_lead_value_history_select" on public.lead_value_history;
create policy "tenant_lead_value_history_select"
  on public.lead_value_history
  for select
  to authenticated
  using (company_id = public.current_company_id());

-- Inserts are written by the SECURITY DEFINER trigger (or service_role)
drop policy if exists "tenant_lead_value_history_insert" on public.lead_value_history;
create policy "tenant_lead_value_history_insert"
  on public.lead_value_history
  for insert
  to authenticated
  with check (company_id = public.current_company_id());

-- 6. Helper: check if caller can edit closed financial fields on a won lead
create or replace function public.can_edit_closed_value()
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select
    public.is_company_admin()
    or exists (
      select 1
      from public.crm_users u
      where u.id = auth.uid()
        and u.company_id = public.current_company_id()
        and lower(coalesce(u.permissions -> 'leads' ->> 'edit_closed_value', '')) = 'true'
    );
$$;

-- 7. DB-level guard + audit trigger on public.leads
create or replace function public.guard_and_audit_lead_values()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_actor_id uuid := auth.uid();
  v_actor_name text := 'System';
  v_reason text := nullif(trim(coalesce(current_setting('app.value_change_reason', true), '')), '');
  v_is_authenticated boolean := (auth.role() = 'authenticated' and auth.uid() is not null);
  v_was_won boolean := false;
  v_can_edit_closed boolean := true;
begin
  if v_actor_id is not null then
    select coalesce(nullif(trim(u.name), ''), u.email, 'User')
    into v_actor_name
    from public.crm_users u
    where u.id = v_actor_id
    limit 1;
  end if;

  if tg_op = 'UPDATE' then
    -- A lead is considered financially "closed/won" once it already has closed_at set
    v_was_won := (old.closed_at is not null);

    if v_is_authenticated and v_was_won then
      v_can_edit_closed := public.can_edit_closed_value();

      -- Allow reopening (clearing closed_at) when moving out of a won stage,
      -- OR allow editing closed_value / closed_at / won_by_user_id / rate only with permission.
      if not v_can_edit_closed then
        if (
          new.closed_value is distinct from old.closed_value
          or new.closed_at is distinct from old.closed_at
          or new.won_by_user_id is distinct from old.won_by_user_id
          or new.incentive_rate_snapshot is distinct from old.incentive_rate_snapshot
        ) and not (new.closed_at is null and new.stage is distinct from old.stage) then
          raise exception 'You do not have permission to edit a closed deal value.';
        end if;
      end if;
    end if;

    if new.deal_value is distinct from old.deal_value then
      insert into public.lead_value_history (
        company_id, lead_id, field, old_value, new_value,
        changed_by_user_id, changed_by_name, reason
      ) values (
        new.company_id, new.id, 'deal_value',
        coalesce(old.deal_value::text, '0'), coalesce(new.deal_value::text, '0'),
        v_actor_id, v_actor_name, v_reason
      );
    end if;

    if new.closed_value is distinct from old.closed_value then
      insert into public.lead_value_history (
        company_id, lead_id, field, old_value, new_value,
        changed_by_user_id, changed_by_name, reason
      ) values (
        new.company_id, new.id, 'closed_value',
        old.closed_value::text, new.closed_value::text,
        v_actor_id, v_actor_name, v_reason
      );
    end if;

    if new.closed_at is distinct from old.closed_at then
      insert into public.lead_value_history (
        company_id, lead_id, field, old_value, new_value,
        changed_by_user_id, changed_by_name, reason
      ) values (
        new.company_id, new.id,
        case when old.closed_at is not null and new.closed_at is null then 'reopened' else 'closed_at' end,
        old.closed_at::text, new.closed_at::text,
        v_actor_id, v_actor_name, v_reason
      );
    end if;

    if new.won_by_user_id is distinct from old.won_by_user_id then
      insert into public.lead_value_history (
        company_id, lead_id, field, old_value, new_value,
        changed_by_user_id, changed_by_name, reason
      ) values (
        new.company_id, new.id, 'won_by_user_id',
        old.won_by_user_id::text, new.won_by_user_id::text,
        v_actor_id, v_actor_name, v_reason
      );
    end if;

    if new.incentive_rate_snapshot is distinct from old.incentive_rate_snapshot then
      insert into public.lead_value_history (
        company_id, lead_id, field, old_value, new_value,
        changed_by_user_id, changed_by_name, reason
      ) values (
        new.company_id, new.id, 'incentive_rate_snapshot',
        old.incentive_rate_snapshot::text, new.incentive_rate_snapshot::text,
        v_actor_id, v_actor_name, v_reason
      );
    end if;
  end if;

  return new;
end;
$$;

drop trigger if exists trg_guard_and_audit_lead_values on public.leads;
create trigger trg_guard_and_audit_lead_values
  before update of deal_value, closed_value, closed_at, won_by_user_id, incentive_rate_snapshot
  on public.leads
  for each row
  execute function public.guard_and_audit_lead_values();

-- Optional RPC to update a won lead's financial fields with an audit reason note
create or replace function public.update_lead_closed_value(
  p_lead_id uuid,
  p_closed_value numeric,
  p_reason text default null
)
returns public.leads
language plpgsql
security definer
set search_path = public
as $$
declare
  v_updated public.leads;
begin
  if auth.role() <> 'authenticated' or auth.uid() is null then
    raise exception 'Authentication required.';
  end if;

  if not public.can_edit_closed_value() then
    raise exception 'You do not have permission to edit a closed deal value.';
  end if;

  perform set_config('app.value_change_reason', coalesce(p_reason, ''), true);

  update public.leads
  set closed_value = greatest(0, coalesce(p_closed_value, 0))
  where id = p_lead_id
    and company_id = public.current_company_id()
  returning * into v_updated;

  if v_updated.id is null then
    raise exception 'Lead not found in your workspace.';
  end if;

  return v_updated;
end;
$$;

grant execute on function public.update_lead_closed_value(uuid, numeric, text) to authenticated;
