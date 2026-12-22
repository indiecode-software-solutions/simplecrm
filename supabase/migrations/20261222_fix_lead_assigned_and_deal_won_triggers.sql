-- Fix silent trigger failures in handle_lead_assigned_notification() and
-- handle_deal_won_notification() caused by referencing non-existent leads.is_cold.
-- Uses public.pipelines.pipeline_type = 'cold' instead.

create or replace function public.handle_lead_assigned_notification()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_old_clean text;
  v_new_clean text;
  v_target_user_id uuid;
  v_target_name text;
  v_target_email text;
  v_pipeline_name text;
  v_pipeline_type text;
  v_lead_name text;
  v_message text;
begin
  if new.company_id is null then
    return new;
  end if;

  v_new_clean := lower(trim(coalesce(new.assigned_to, '')));
  if v_new_clean = '' or v_new_clean in ('unassigned', 'none', 'unassigned pool') then
    return new;
  end if;

  if tg_op = 'UPDATE' then
    v_old_clean := lower(trim(coalesce(old.assigned_to, '')));
    if v_new_clean = v_old_clean then
      return new;
    end if;
  end if;

  if new.pipeline_id is not null then
    select p.name, p.pipeline_type
    into v_pipeline_name, v_pipeline_type
    from public.pipelines p
    where p.id = new.pipeline_id and p.company_id = new.company_id
    limit 1;
  end if;

  if tg_op = 'INSERT' and lower(coalesce(v_pipeline_type, '')) = 'cold' then
    return new;
  end if;

  select r.user_id, r.user_name, r.user_email
  into v_target_user_id, v_target_name, v_target_email
  from public.resolve_crm_user_by_assignee(new.company_id, new.assigned_to) r
  limit 1;

  if v_target_user_id is null then
    return new;
  end if;

  v_lead_name := coalesce(nullif(trim(new.name), ''), nullif(trim(new.phone), ''), 'New Lead');
  if v_pipeline_name is not null and length(trim(v_pipeline_name)) > 0 then
    v_message := format('%s has been assigned to you on %s pipeline.', v_lead_name, v_pipeline_name);
  else
    v_message := format('%s has been assigned to you.', v_lead_name);
  end if;

  insert into public.user_notifications (
    company_id,
    user_id,
    event_type,
    type,
    title,
    message,
    lead_id,
    pipeline_id,
    metadata
  )
  values (
    new.company_id,
    v_target_user_id,
    'lead_assigned',
    'info',
    'New Lead Assigned',
    v_message,
    new.id,
    new.pipeline_id,
    jsonb_build_object(
      'action_tab', 'leads',
      'lead_id', new.id,
      'lead_name', v_lead_name,
      'lead_phone', coalesce(new.phone, ''),
      'lead_email', coalesce(new.email, ''),
      'pipeline_id', new.pipeline_id,
      'pipeline_name', coalesce(v_pipeline_name, ''),
      'stage', coalesce(new.stage, ''),
      'assigned_to', coalesce(v_target_name, new.assigned_to, '')
    )
  );

  return new;
exception
  when others then
    return new;
end;
$$;

create or replace function public.handle_deal_won_notification()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_stages jsonb;
  v_pipeline_name text;
  v_pipeline_type text;
  v_new_won boolean;
  v_old_won boolean;
  v_rep_name text;
  v_lead_name text;
  v_message text;
  v_dedup_key text;
begin
  if new.company_id is null then
    return new;
  end if;

  if tg_op = 'UPDATE' and coalesce(new.stage, '') = coalesce(old.stage, '') then
    return new;
  end if;

  if new.pipeline_id is not null then
    select p.stages, p.name, p.pipeline_type
    into v_stages, v_pipeline_name, v_pipeline_type
    from public.pipelines p
    where p.id = new.pipeline_id and p.company_id = new.company_id
    limit 1;
  end if;

  if v_pipeline_name is null then
    select p.stages, p.name, p.pipeline_type
    into v_stages, v_pipeline_name, v_pipeline_type
    from public.pipelines p
    where p.company_id = new.company_id
      and coalesce(p.is_default, false) = true
    limit 1;
  end if;

  if lower(coalesce(v_pipeline_type, '')) = 'cold' then
    return new;
  end if;

  v_new_won := public.is_pipeline_stage_won(v_stages, new.stage);
  if not v_new_won then
    return new;
  end if;

  if tg_op = 'UPDATE' then
    v_old_won := public.is_pipeline_stage_won(v_stages, old.stage);
    if v_old_won then
      return new;
    end if;
  end if;

  select r.user_name
  into v_rep_name
  from public.resolve_crm_user_by_assignee(new.company_id, new.assigned_to) r
  limit 1;

  v_rep_name := coalesce(
    nullif(trim(v_rep_name), ''),
    case
      when lower(trim(coalesce(new.assigned_to, ''))) in ('', 'unassigned', 'none', 'unassigned pool') then null
      else trim(new.assigned_to)
    end,
    'A team member'
  );
  v_lead_name := coalesce(nullif(trim(new.name), ''), nullif(trim(new.phone), ''), 'a client');
  v_pipeline_name := coalesce(nullif(trim(v_pipeline_name), ''), 'Sales');
  v_message := format('%s has closed the deal with %s on %s pipeline.', v_rep_name, v_lead_name, v_pipeline_name);
  v_dedup_key := format('deal_won:%s:%s', new.id::text, lower(trim(coalesce(new.stage, 'won'))));

  insert into public.user_notifications (
    company_id,
    user_id,
    event_type,
    type,
    title,
    message,
    lead_id,
    pipeline_id,
    dedup_key,
    metadata
  )
  select
    new.company_id,
    u.id,
    'deal_won',
    'success',
    'Deal Closed!',
    v_message,
    new.id,
    new.pipeline_id,
    v_dedup_key,
    jsonb_build_object(
      'action_tab', 'leads',
      'lead_id', new.id,
      'lead_name', v_lead_name,
      'lead_phone', coalesce(new.phone, ''),
      'lead_email', coalesce(new.email, ''),
      'pipeline_id', new.pipeline_id,
      'pipeline_name', v_pipeline_name,
      'rep_name', v_rep_name,
      'stage', coalesce(new.stage, '')
    )
  from public.crm_users u
  where u.company_id = new.company_id
  on conflict (company_id, user_id, dedup_key) where dedup_key is not null do nothing;

  return new;
exception
  when others then
    return new;
end;
$$;
