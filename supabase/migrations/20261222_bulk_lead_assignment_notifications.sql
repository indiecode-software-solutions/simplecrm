-- Fail-proof bulk lead assignment notification protection.
--
-- Layer 1 (Explicit intent guard):
--   Suppresses per-lead `lead_assigned` rows/pushes during known bulk operations:
--     - UPDATE where `custom_fields.reassigned_meta.reason` is 'user_deleted' or 'bulk_reassign'
--       AND `reassigned_at` changed (so future manual single-lead edits still notify normally).
--     - INSERT where `custom_fields.import_batch_id` is set OR
--       `custom_fields.suppress_assign_notification` is 'true'.
--
-- Layer 2 (Atomic anti-storm circuit breaker):
--   Even for unknown callers, future features, or direct SQL bulk updates/imports,
--   limits individual `lead_assigned` notifications to 5 per 60s per (company, user)
--   using a per-(company, user) advisory transaction lock. Beyond 5, collapses into
--   ONE `lead_assigned_batch` summary notification (updated in place with 0 extra pushes).
--
-- Layer 3 (Single summary notification RPC):
--   `public.notify_bulk_lead_assignment(...)` lets bulk flows send exactly one
--   human-readable summary notification per recipient (strictly scoped to current_company_id()).

CREATE OR REPLACE FUNCTION public.handle_lead_assigned_notification()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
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
  v_recent_count integer := 0;
  v_batch_id uuid;
  v_batch_count integer := 0;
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

    -- Layer 1 (UPDATE): Suppress per-lead alerts for explicit bulk reassignment flows
    if coalesce(new.custom_fields -> 'reassigned_meta' ->> 'reason', '') in ('user_deleted', 'bulk_reassign')
       and (new.custom_fields -> 'reassigned_meta' ->> 'reassigned_at')
           is distinct from (old.custom_fields -> 'reassigned_meta' ->> 'reassigned_at') then
      return new;
    end if;
  end if;

  if tg_op = 'INSERT' then
    -- Layer 1 (INSERT): Suppress per-lead alerts for explicit bulk import flows
    if length(trim(coalesce(new.custom_fields ->> 'import_batch_id', ''))) > 0
       or lower(coalesce(new.custom_fields ->> 'suppress_assign_notification', '')) = 'true' then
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

  -- Layer 2: Atomic anti-storm rate limiter (race-safe under parallel chunks)
  perform pg_advisory_xact_lock(
    hashtext('lead_assign_notif:' || new.company_id::text || ':' || v_target_user_id::text)
  );

  select count(*)
  into v_recent_count
  from public.user_notifications un
  where un.company_id = new.company_id
    and un.user_id = v_target_user_id
    and un.event_type = 'lead_assigned'
    and un.created_at >= now() - interval '60 seconds';

  if v_recent_count >= 5 then
    select un.id, coalesce((un.metadata ->> 'batch_count')::integer, 1)
    into v_batch_id, v_batch_count
    from public.user_notifications un
    where un.company_id = new.company_id
      and un.user_id = v_target_user_id
      and un.event_type = 'lead_assigned_batch'
      and un.created_at >= now() - interval '2 minutes'
    order by un.created_at desc
    limit 1;

    if v_batch_id is not null then
      v_batch_count := v_batch_count + 1;
      update public.user_notifications
      set
        message = format('%s additional leads have been assigned to you.', v_batch_count),
        read = false,
        metadata = coalesce(metadata, '{}'::jsonb) || jsonb_build_object(
          'batch_count', v_batch_count,
          'last_lead_id', new.id,
          'last_lead_name', v_lead_name
        )
      where id = v_batch_id;
    else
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
        'lead_assigned_batch',
        'info',
        'Multiple Leads Assigned',
        'Multiple new leads have been assigned to you. Open Leads to view them.',
        new.id,
        new.pipeline_id,
        jsonb_build_object(
          'action_tab', 'leads',
          'batch_count', 1,
          'last_lead_id', new.id,
          'last_lead_name', v_lead_name
        )
      );
    end if;

    return new;
  end if;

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
$function$;

-- Layer 3: Single summary notification RPC for bulk reassignment / import flows
CREATE OR REPLACE FUNCTION public.notify_bulk_lead_assignment(
  p_assignee_name text,
  p_lead_count integer,
  p_source text DEFAULT 'bulk_reassign',
  p_from_name text DEFAULT NULL,
  p_batch_id text DEFAULT NULL
)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
declare
  v_company_id uuid;
  v_clean_assignee text;
  v_target_user_id uuid;
  v_target_name text;
  v_target_email text;
  v_lead_word text;
  v_title text;
  v_message text;
  v_dedup_key text;
  v_from text;
begin
  v_company_id := public.current_company_id();
  if v_company_id is null then
    return;
  end if;

  if coalesce(p_lead_count, 0) <= 0 then
    return;
  end if;

  v_clean_assignee := lower(trim(coalesce(p_assignee_name, '')));
  if v_clean_assignee = '' or v_clean_assignee in ('unassigned', 'none', 'unassigned pool') then
    return;
  end if;

  select r.user_id, r.user_name, r.user_email
  into v_target_user_id, v_target_name, v_target_email
  from public.resolve_crm_user_by_assignee(v_company_id, p_assignee_name) r
  limit 1;

  if v_target_user_id is null then
    return;
  end if;

  v_lead_word := case when p_lead_count = 1 then 'lead' else 'leads' end;
  v_from := nullif(trim(coalesce(p_from_name, '')), '');

  if p_source = 'user_deleted' then
    v_title := case when p_lead_count = 1 then 'Lead Reassigned' else 'Leads Reassigned' end;
    v_message := case
      when v_from is not null then format('%s %s from %s have been reassigned to you.', p_lead_count, v_lead_word, v_from)
      else format('%s %s have been reassigned to you.', p_lead_count, v_lead_word)
    end;
    if p_lead_count = 1 then
      v_message := replace(v_message, 'have been', 'has been');
    end if;
  elsif p_source = 'csv_import' then
    v_title := case when p_lead_count = 1 then 'New Lead Assigned' else 'Leads Imported' end;
    v_message := format('%s %s from CSV Bulk Import %s assigned to you.', p_lead_count, v_lead_word, case when p_lead_count = 1 then 'was' else 'were' end);
  elsif p_source = 'meta_import' then
    v_title := case when p_lead_count = 1 then 'New Lead Assigned' else 'Meta Leads Imported' end;
    v_message := format('%s %s from Meta Form Import %s assigned to you.', p_lead_count, v_lead_word, case when p_lead_count = 1 then 'was' else 'were' end);
  else
    v_title := case when p_lead_count = 1 then 'Lead Reassigned' else 'Leads Reassigned' end;
    v_message := format('%s %s %s been reassigned to you.', p_lead_count, v_lead_word, case when p_lead_count = 1 then 'has' else 'have' end);
  end if;

  if length(trim(coalesce(p_batch_id, ''))) > 0 then
    v_dedup_key := format('bulk_assign:%s:%s', trim(p_batch_id), v_target_user_id::text);
  else
    v_dedup_key := null;
  end if;

  insert into public.user_notifications (
    company_id,
    user_id,
    event_type,
    type,
    title,
    message,
    dedup_key,
    metadata
  )
  values (
    v_company_id,
    v_target_user_id,
    'leads_bulk_assigned',
    'info',
    v_title,
    v_message,
    v_dedup_key,
    jsonb_build_object(
      'action_tab', 'leads',
      'lead_count', p_lead_count,
      'source', coalesce(p_source, 'bulk_reassign'),
      'from_name', v_from,
      'assigned_to', coalesce(v_target_name, p_assignee_name, '')
    )
  )
  on conflict do nothing;
exception
  when unique_violation then
    return;
  when others then
    return;
end;
$function$;

REVOKE ALL ON FUNCTION public.notify_bulk_lead_assignment(text, integer, text, text, text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.notify_bulk_lead_assignment(text, integer, text, text, text) TO authenticated;
