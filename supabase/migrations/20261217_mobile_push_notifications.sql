-- Mobile Push Notifications, In-App Notification Sync, & Automated Alerts
-- Covers:
-- 1. user_push_tokens (FCM Android/iOS device tokens per user)
-- 2. user_notifications (Persistent + Realtime notification inbox & push log)
-- 3. Automatic DB triggers for:
--    - Lead assigned / reassigned (notifies assigned rep)
--    - Deal closed / Won stage (company-wide announcement to everyone)
--    - Immediate Edge Function dispatch to FCM when a push token exists
-- 4. pg_cron sweep every 15 mins for Today's & Missed follow-up reminders

create extension if not exists pg_cron;
create extension if not exists pg_net;

-- 1. Device Push Tokens Table
create table if not exists public.user_push_tokens (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null,
  user_id uuid not null,
  token text not null,
  platform text not null default 'android' check (platform in ('android', 'ios', 'web')),
  device_label text,
  enabled boolean not null default true,
  last_seen_at timestamptz not null default now(),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create unique index if not exists idx_user_push_tokens_unique
  on public.user_push_tokens (company_id, user_id, token);

create index if not exists idx_user_push_tokens_lookup
  on public.user_push_tokens (company_id, user_id, enabled);

alter table public.user_push_tokens enable row level security;

drop policy if exists "Users can manage own push tokens" on public.user_push_tokens;
create policy "Users can manage own push tokens"
  on public.user_push_tokens
  for all
  to authenticated
  using (
    company_id = public.current_company_id()
    and user_id = auth.uid()
  )
  with check (
    company_id = public.current_company_id()
    and user_id = auth.uid()
  );

-- 2. User Notifications Table (Synced across Notification Drawer & Mobile Push)
create table if not exists public.user_notifications (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null,
  user_id uuid not null,
  event_type text not null default 'info',
  type text not null default 'info' check (type in ('info', 'warning', 'success', 'error')),
  title text not null,
  message text not null,
  lead_id uuid,
  pipeline_id uuid,
  metadata jsonb not null default '{}'::jsonb,
  dedup_key text,
  read boolean not null default false,
  push_status text not null default 'pending' check (push_status in ('pending', 'sent', 'skipped', 'failed')),
  push_sent_at timestamptz,
  push_error text,
  created_at timestamptz not null default now()
);

create index if not exists idx_user_notifications_inbox
  on public.user_notifications (company_id, user_id, created_at desc);

create unique index if not exists idx_user_notifications_dedup
  on public.user_notifications (company_id, user_id, dedup_key)
  where dedup_key is not null;

alter table public.user_notifications enable row level security;

drop policy if exists "Users can view own notifications" on public.user_notifications;
create policy "Users can view own notifications"
  on public.user_notifications
  for select
  to authenticated
  using (
    company_id = public.current_company_id()
    and user_id = auth.uid()
  );

drop policy if exists "Users can update own notifications" on public.user_notifications;
create policy "Users can update own notifications"
  on public.user_notifications
  for update
  to authenticated
  using (
    company_id = public.current_company_id()
    and user_id = auth.uid()
  )
  with check (
    company_id = public.current_company_id()
    and user_id = auth.uid()
  );

drop policy if exists "Users can delete own notifications" on public.user_notifications;
create policy "Users can delete own notifications"
  on public.user_notifications
  for delete
  to authenticated
  using (
    company_id = public.current_company_id()
    and user_id = auth.uid()
  );

-- Enable Supabase Realtime for user_notifications
do $$
begin
  alter publication supabase_realtime add table public.user_notifications;
exception
  when duplicate_object then null;
  when undefined_object then null;
end $$;

-- 3. Helper: Resolve crm_users row from a lead's assigned_to string
create or replace function public.resolve_crm_user_by_assignee(
  p_company_id uuid,
  p_assignee text
)
returns table (
  user_id uuid,
  user_name text,
  user_email text
)
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_clean text;
begin
  v_clean := lower(trim(coalesce(p_assignee, '')));
  if v_clean = '' or v_clean in ('unassigned', 'none', 'unassigned pool') then
    return;
  end if;

  return query
  select u.id, u.name, u.email
  from public.crm_users u
  where u.company_id = p_company_id
    and (
      u.id::text = trim(p_assignee)
      or lower(trim(coalesce(u.email, ''))) = v_clean
      or lower(trim(coalesce(u.name, ''))) = v_clean
      or lower(split_part(trim(coalesce(u.name, '')), ' ', 1)) = v_clean
    )
  order by
    case
      when u.id::text = trim(p_assignee) then 1
      when lower(trim(coalesce(u.email, ''))) = v_clean then 2
      when lower(trim(coalesce(u.name, ''))) = v_clean then 3
      else 4
    end,
    u.created_at asc
  limit 1;
end;
$$;

-- 4. Helper: Determine whether a pipeline stage represents a Won / Deal Closed stage
create or replace function public.is_pipeline_stage_won(
  p_stages jsonb,
  p_stage text
)
returns boolean
language plpgsql
immutable
as $$
declare
  v_stage text;
  v_el jsonb;
  v_el_id text;
  v_el_label text;
begin
  v_stage := lower(trim(coalesce(p_stage, '')));
  if v_stage = '' then
    return false;
  end if;

  if jsonb_typeof(p_stages) = 'array' then
    for v_el in select * from jsonb_array_elements(p_stages)
    loop
      v_el_id := lower(trim(coalesce(v_el->>'id', '')));
      v_el_label := lower(trim(coalesce(v_el->>'label', v_el->>'name', '')));
      if v_el_id = v_stage or v_el_label = v_stage then
        if coalesce((v_el->>'is_won')::boolean, false) = true then
          return true;
        end if;
        if v_el_label ~* '(^|\s)(won|closed[\s_-]*won|onboarded|converted|partner onboarded)(\s|$)' then
          return true;
        end if;
        return false;
      end if;
    end loop;
  end if;

  return v_stage ~* '(^|\s|_|-)(won|closed[\s_-]*won|onboarded|converted|partner[\s_-]*onboarded)(\s|$|_|-)';
end;
$$;

-- 5. Trigger: Notify assigned rep on new lead assignment or reassignment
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

  if tg_op = 'INSERT' then
    if coalesce(new.is_cold, false) = true then
      return new;
    end if;
  elsif tg_op = 'UPDATE' then
    v_old_clean := lower(trim(coalesce(old.assigned_to, '')));
    if v_new_clean = v_old_clean then
      return new;
    end if;
  end if;

  select r.user_id, r.user_name, r.user_email
  into v_target_user_id, v_target_name, v_target_email
  from public.resolve_crm_user_by_assignee(new.company_id, new.assigned_to) r
  limit 1;

  if v_target_user_id is null then
    return new;
  end if;

  if new.pipeline_id is not null then
    select p.name into v_pipeline_name
    from public.pipelines p
    where p.id = new.pipeline_id and p.company_id = new.company_id
    limit 1;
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

drop trigger if exists trg_notify_lead_assigned on public.leads;
create trigger trg_notify_lead_assigned
  after insert or update of assigned_to on public.leads
  for each row
  execute function public.handle_lead_assigned_notification();

-- 6. Trigger: Company-wide Deal Closed (Won stage) announcement
create or replace function public.handle_deal_won_notification()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_stages jsonb;
  v_pipeline_name text;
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

  if coalesce(new.is_cold, false) = true then
    return new;
  end if;

  if tg_op = 'UPDATE' and coalesce(new.stage, '') = coalesce(old.stage, '') then
    return new;
  end if;

  if new.pipeline_id is not null then
    select p.stages, p.name
    into v_stages, v_pipeline_name
    from public.pipelines p
    where p.id = new.pipeline_id and p.company_id = new.company_id
    limit 1;
  end if;

  if v_pipeline_name is null then
    select p.stages, p.name
    into v_stages, v_pipeline_name
    from public.pipelines p
    where p.company_id = new.company_id
      and coalesce(p.is_default, false) = true
    limit 1;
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

drop trigger if exists trg_notify_deal_won on public.leads;
create trigger trg_notify_deal_won
  after insert or update of stage on public.leads
  for each row
  execute function public.handle_deal_won_notification();

-- 7. Trigger: Queue immediate FCM push dispatch via Edge Function when token exists
create or replace function public.dispatch_user_notification_push()
returns trigger
language plpgsql
security definer
set search_path = public, vault, net
as $$
declare
  project_url text := 'https://xrnawvpypkggpjervppb.supabase.co';
  cron_secret text;
  has_token boolean;
begin
  select exists(
    select 1
    from public.user_push_tokens t
    where t.company_id = new.company_id
      and t.user_id = new.user_id
      and t.enabled = true
  ) into has_token;

  if not has_token then
    return new;
  end if;

  select ds.decrypted_secret
  into cron_secret
  from vault.decrypted_secrets ds
  where ds.name = 'discovery_autopilot_cron_secret'
  limit 1;

  if cron_secret is null or length(trim(cron_secret)) = 0 then
    return new;
  end if;

  perform net.http_post(
    url := project_url || '/functions/v1/send-push-notification',
    headers := jsonb_build_object(
      'Content-Type', 'application/json',
      'X-Cron-Secret', cron_secret
    ),
    body := jsonb_build_object(
      'action', 'dispatch_one',
      'notification_id', new.id
    )
  );

  return new;
exception
  when others then
    return new;
end;
$$;

drop trigger if exists trg_dispatch_user_notification_push on public.user_notifications;
create trigger trg_dispatch_user_notification_push
  after insert on public.user_notifications
  for each row
  execute function public.dispatch_user_notification_push();

-- 8. Cron trigger for Today & Missed Follow-up Reminder Sweep (every 15 minutes)
create or replace function public.trigger_followup_push_sweep()
returns jsonb
language plpgsql
security definer
set search_path = public, vault, net
as $$
declare
  project_url text := 'https://xrnawvpypkggpjervppb.supabase.co';
  cron_secret text;
  request_id bigint;
begin
  select ds.decrypted_secret
  into cron_secret
  from vault.decrypted_secrets ds
  where ds.name = 'discovery_autopilot_cron_secret'
  limit 1;

  if cron_secret is null or length(trim(cron_secret)) = 0 then
    return jsonb_build_object('status', 'error', 'reason', 'missing_vault_cron_secret');
  end if;

  select net.http_post(
    url := project_url || '/functions/v1/send-push-notification',
    headers := jsonb_build_object(
      'Content-Type', 'application/json',
      'X-Cron-Secret', cron_secret
    ),
    body := jsonb_build_object(
      'action', 'sweep_followups',
      'triggered_by', 'pg_cron'
    )
  ) into request_id;

  return jsonb_build_object('status', 'queued', 'request_id', request_id);
end;
$$;

revoke all on function public.trigger_followup_push_sweep() from public, anon, authenticated;
grant execute on function public.trigger_followup_push_sweep() to postgres, service_role;

do $$
begin
  if exists (select 1 from cron.job where jobname = 'followup-push-reminder-sweep') then
    perform cron.unschedule('followup-push-reminder-sweep');
  end if;
end $$;

select cron.schedule(
  'followup-push-reminder-sweep',
  '*/15 * * * *',
  $$select public.trigger_followup_push_sweep();$$
);
