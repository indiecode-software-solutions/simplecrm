-- Fast zero-cold-start public booking RPCs (idempotent).
-- Run this once in Supabase SQL Editor.

create or replace function public.get_public_booking_slots(
  p_handle text,
  p_slug text,
  p_date text
)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_handle text := lower(btrim(coalesce(p_handle, '')));
  v_slug text := lower(btrim(coalesce(p_slug, '')));
  v_date_str text := btrim(coalesce(p_date, ''));
  v_date date;
  v_profile record;
  v_host_name text := '';
  v_link record;
  v_tz text;
  v_avail_days integer[];
  v_start_str text;
  v_end_str text;
  v_day_start timestamptz;
  v_day_end timestamptz;
  v_duration_mins integer;
  v_buffer_mins integer;
  v_cutoff timestamptz;
  v_range_start timestamptz;
  v_range_end timestamptz;
  v_host_name_lc text;
  v_user_id_lc text;
  v_slots jsonb := '[]'::jsonb;
begin
  if v_handle = '' then
    return jsonb_build_object('ok', false, 'status', 400, 'error', 'Missing booking handle.');
  end if;

  if v_date_str !~ '^\d{4}-\d{2}-\d{2}$' then
    return jsonb_build_object('ok', false, 'status', 400, 'error', 'Invalid date format. Use YYYY-MM-DD.');
  end if;

  begin
    v_date := to_date(v_date_str, 'YYYY-MM-DD');
  exception when others then
    return jsonb_build_object('ok', false, 'status', 400, 'error', 'Invalid date format. Use YYYY-MM-DD.');
  end;

  select
    bp.id,
    bp.company_id,
    bp.user_id,
    bp.timezone,
    bp.available_days,
    bp.start_time,
    bp.end_time,
    bp.buffer_minutes,
    u.name as host_name
  into v_profile
  from public.booking_profiles bp
  left join public.crm_users u on u.id = bp.user_id
  where bp.handle = v_handle
    and bp.is_active = true
  limit 1;

  if not found then
    return jsonb_build_object('ok', false, 'status', 404, 'error', 'Booking profile not found.');
  end if;

  v_host_name := coalesce(v_profile.host_name, '');

  if v_slug <> '' then
    select bl.id, bl.duration_minutes
    into v_link
    from public.booking_links bl
    where bl.profile_id = v_profile.id
      and bl.slug = v_slug
      and bl.is_active = true
    limit 1;
  else
    select bl.id, bl.duration_minutes
    into v_link
    from public.booking_links bl
    where bl.profile_id = v_profile.id
      and bl.is_active = true
    order by bl.created_at asc
    limit 1;
  end if;

  if not found then
    return jsonb_build_object('ok', false, 'status', 404, 'error', 'Meeting link not found.');
  end if;

  v_tz := coalesce(nullif(btrim(v_profile.timezone), ''), 'Asia/Kolkata');
  begin
    perform now() at time zone v_tz;
  exception when invalid_parameter_value then
    v_tz := 'Asia/Kolkata';
  end;

  v_avail_days := case
    when v_profile.available_days is not null and cardinality(v_profile.available_days) > 0
      then v_profile.available_days
    else array[1, 2, 3, 4, 5]
  end;

  if not (extract(dow from v_date)::integer = any(v_avail_days)) then
    return jsonb_build_object('ok', true, 'timezone', v_tz, 'slots', '[]'::jsonb);
  end if;

  v_start_str := case
    when coalesce(v_profile.start_time, '') ~ '^([01][0-9]|2[0-3]):[0-5][0-9]$' then v_profile.start_time
    else '10:00'
  end;
  v_end_str := case
    when coalesce(v_profile.end_time, '') ~ '^([01][0-9]|2[0-3]):[0-5][0-9]$' then v_profile.end_time
    else '18:00'
  end;

  v_day_start := ((v_date_str || ' ' || v_start_str)::timestamp at time zone v_tz);
  v_day_end := ((v_date_str || ' ' || v_end_str)::timestamp at time zone v_tz);
  v_duration_mins := greatest(5, coalesce(v_link.duration_minutes, 30));
  v_buffer_mins := greatest(0, coalesce(v_profile.buffer_minutes, 0));
  v_cutoff := now() + interval '15 minutes';

  if v_day_end <= v_day_start or (v_day_start + make_interval(mins => v_duration_mins)) > v_day_end then
    return jsonb_build_object('ok', true, 'timezone', v_tz, 'slots', '[]'::jsonb);
  end if;

  v_range_start := v_day_start - interval '2 hours';
  v_range_end := v_day_end + interval '2 hours';
  v_host_name_lc := lower(btrim(v_host_name));
  v_user_id_lc := lower(v_profile.user_id::text);

  with busy as (
    select
      mb.start_time - make_interval(mins => v_buffer_mins) as b_start,
      mb.end_time + make_interval(mins => v_buffer_mins) as b_end
    from public.meeting_bookings mb
    where mb.user_id = v_profile.user_id
      and mb.status = 'confirmed'
      and mb.start_time < v_range_end
      and mb.end_time > v_range_start

    union all

    select
      fu.due_date as b_start,
      fu.due_date + interval '30 minutes' as b_end
    from public.follow_ups fu
    where fu.company_id = v_profile.company_id
      and fu.status is distinct from 'completed'
      and fu.due_date is not null
      and fu.due_date >= v_range_start
      and fu.due_date <= v_range_end
      and lower(btrim(coalesce(fu.created_by, ''))) <> ''
      and (
        lower(btrim(coalesce(fu.created_by, ''))) = v_host_name_lc
        or lower(btrim(coalesce(fu.created_by, ''))) = v_user_id_lc
      )
  ),
  candidates as (
    select
      gs as s_start,
      gs + make_interval(mins => v_duration_mins) as s_end
    from generate_series(
      v_day_start,
      v_day_end - make_interval(mins => v_duration_mins),
      make_interval(mins => v_duration_mins)
    ) as gs
    where gs >= v_cutoff
  )
  select coalesce(
    jsonb_agg(
      jsonb_build_object(
        'start', to_char(c.s_start at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'),
        'end', to_char(c.s_end at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')
      )
      order by c.s_start
    ),
    '[]'::jsonb
  )
  into v_slots
  from candidates c
  where not exists (
    select 1
    from busy b
    where c.s_start < b.b_end
      and c.s_end > b.b_start
  );

  return jsonb_build_object(
    'ok', true,
    'timezone', v_tz,
    'slots', v_slots
  );
end;
$$;

create or replace function public.get_public_booking_profile(
  p_handle text,
  p_slug text default null
)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_handle text := lower(btrim(coalesce(p_handle, '')));
  v_slug text := lower(btrim(coalesce(p_slug, '')));
  v_profile record;
  v_tz text;
  v_avail_days integer[];
  v_links jsonb := '[]'::jsonb;
  v_has_slug boolean := false;
  v_today_local date;
  v_candidate date;
  v_first_date text := null;
  v_slots_res jsonb;
  v_result jsonb;
  i integer;
begin
  if v_handle = '' then
    return jsonb_build_object('ok', false, 'status', 400, 'error', 'Missing booking handle.');
  end if;

  select
    bp.id,
    bp.handle,
    bp.display_name,
    bp.headline,
    bp.timezone,
    bp.available_days,
    bp.start_time,
    bp.end_time,
    bp.buffer_minutes,
    u.name as host_name,
    u.avatar_url as host_avatar_url,
    u.job_title as host_job_title
  into v_profile
  from public.booking_profiles bp
  left join public.crm_users u on u.id = bp.user_id
  where bp.handle = v_handle
    and bp.is_active = true
  limit 1;

  if not found then
    return jsonb_build_object('ok', false, 'status', 404, 'error', 'Booking profile not found.');
  end if;

  v_tz := coalesce(nullif(btrim(v_profile.timezone), ''), 'Asia/Kolkata');
  begin
    perform now() at time zone v_tz;
  exception when invalid_parameter_value then
    v_tz := 'Asia/Kolkata';
  end;

  v_avail_days := case
    when v_profile.available_days is not null and cardinality(v_profile.available_days) > 0
      then v_profile.available_days
    else array[1, 2, 3, 4, 5]
  end;

  select coalesce(
    jsonb_agg(
      jsonb_build_object(
        'id', bl.id,
        'title', bl.title,
        'slug', bl.slug,
        'description', coalesce(bl.description, ''),
        'duration_minutes', coalesce(bl.duration_minutes, 30),
        'meeting_url', coalesce(bl.meeting_url, '')
      )
      order by bl.created_at asc
    ),
    '[]'::jsonb
  )
  into v_links
  from public.booking_links bl
  where bl.profile_id = v_profile.id
    and bl.is_active = true;

  if v_slug <> '' then
    select exists (
      select 1
      from public.booking_links bl
      where bl.profile_id = v_profile.id
        and bl.slug = v_slug
        and bl.is_active = true
    ) into v_has_slug;

    if not v_has_slug then
      return jsonb_build_object('ok', false, 'status', 404, 'error', 'Meeting link not found.');
    end if;
  end if;

  v_result := jsonb_build_object(
    'ok', true,
    'profile', jsonb_build_object(
      'handle', v_profile.handle,
      'display_name', coalesce(nullif(btrim(v_profile.display_name), ''), nullif(btrim(v_profile.host_name), ''), 'Host'),
      'headline', coalesce(nullif(btrim(v_profile.headline), ''), coalesce(v_profile.host_job_title, '')),
      'timezone', v_tz,
      'available_days', to_jsonb(v_avail_days),
      'start_time', coalesce(nullif(btrim(v_profile.start_time), ''), '10:00'),
      'end_time', coalesce(nullif(btrim(v_profile.end_time), ''), '18:00'),
      'buffer_minutes', coalesce(v_profile.buffer_minutes, 0),
      'avatar_url', v_profile.host_avatar_url
    ),
    'links', v_links
  );

  if v_slug <> '' and v_has_slug then
    v_today_local := (now() at time zone v_tz)::date;
    for i in 0..13 loop
      v_candidate := v_today_local + i;
      if extract(dow from v_candidate)::integer = any(v_avail_days) then
        v_first_date := to_char(v_candidate, 'YYYY-MM-DD');
        exit;
      end if;
    end loop;

    if v_first_date is not null then
      v_slots_res := public.get_public_booking_slots(v_handle, v_slug, v_first_date);
      v_result := v_result || jsonb_build_object(
        'initial_slots',
        jsonb_build_object(
          'date', v_first_date,
          'slots', coalesce(v_slots_res -> 'slots', '[]'::jsonb)
        )
      );
    end if;
  end if;

  return v_result;
end;
$$;

revoke all on function public.get_public_booking_slots(text, text, text) from public;
grant execute on function public.get_public_booking_slots(text, text, text) to anon, authenticated;

revoke all on function public.get_public_booking_profile(text, text) from public;
grant execute on function public.get_public_booking_profile(text, text) to anon, authenticated;

notify pgrst, 'reload schema';
