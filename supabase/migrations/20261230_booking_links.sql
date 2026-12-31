-- SimpleCRM Online Booking Links & Scheduled Meetings
-- Run this once in Supabase SQL Editor.

-- 1. Per-user booking profile (public handle & availability)
create table if not exists public.booking_profiles (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references public.companies(id) on delete cascade,
  user_id uuid not null references public.crm_users(id) on delete cascade,
  handle text not null,
  display_name text not null default '',
  headline text not null default '',
  timezone text not null default 'Asia/Kolkata',
  available_days integer[] not null default array[1,2,3,4,5],
  start_time text not null default '10:00',
  end_time text not null default '18:00',
  buffer_minutes integer not null default 15,
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint booking_profiles_handle_format check (handle ~ '^[a-z0-9][a-z0-9-]{1,40}$'),
  constraint booking_profiles_handle_unique unique (handle),
  constraint booking_profiles_user_unique unique (user_id),
  constraint booking_profiles_buffer_check check (buffer_minutes >= 0 and buffer_minutes <= 120)
);

create index if not exists idx_booking_profiles_company_user
  on public.booking_profiles (company_id, user_id);

-- 2. Per-user online meeting link types
create table if not exists public.booking_links (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references public.companies(id) on delete cascade,
  user_id uuid not null references public.crm_users(id) on delete cascade,
  profile_id uuid not null references public.booking_profiles(id) on delete cascade,
  title text not null,
  slug text not null,
  description text not null default '',
  duration_minutes integer not null default 30,
  meeting_url text not null default '',
  pipeline_id uuid references public.pipelines(id) on delete set null,
  create_lead_and_followup boolean not null default true,
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint booking_links_slug_format check (slug ~ '^[a-z0-9][a-z0-9-]{0,60}$'),
  constraint booking_links_user_slug_unique unique (user_id, slug),
  constraint booking_links_duration_check check (duration_minutes in (15, 30, 45, 60))
);

alter table public.booking_links
  add column if not exists pipeline_id uuid references public.pipelines(id) on delete set null;

create index if not exists idx_booking_links_profile_active
  on public.booking_links (profile_id, is_active);

create index if not exists idx_booking_links_company_user
  on public.booking_links (company_id, user_id);

-- 3. Confirmed & cancelled online meeting bookings
create table if not exists public.meeting_bookings (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references public.companies(id) on delete cascade,
  user_id uuid not null references public.crm_users(id) on delete cascade,
  booking_link_id uuid references public.booking_links(id) on delete set null,
  link_title text not null default 'Meeting',
  meeting_url text not null default '',
  guest_name text not null,
  guest_email text not null,
  guest_phone text not null default '',
  guest_notes text not null default '',
  guest_timezone text not null default 'Asia/Kolkata',
  start_time timestamptz not null,
  end_time timestamptz not null,
  status text not null default 'confirmed',
  lead_id uuid references public.leads(id) on delete set null,
  follow_up_id uuid references public.follow_ups(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint meeting_bookings_status_check check (status in ('confirmed', 'cancelled')),
  constraint meeting_bookings_time_check check (end_time > start_time)
);

create index if not exists idx_meeting_bookings_company_user_start
  on public.meeting_bookings (company_id, user_id, start_time);

create index if not exists idx_meeting_bookings_user_status_start
  on public.meeting_bookings (user_id, status, start_time);

-- Enable Row Level Security (public access goes strictly through public-booking Edge Function)
alter table public.booking_profiles enable row level security;
alter table public.booking_links enable row level security;
alter table public.meeting_bookings enable row level security;

-- Policies: booking_profiles
drop policy if exists "booking_profiles_owner_manage" on public.booking_profiles;
create policy "booking_profiles_owner_manage"
  on public.booking_profiles
  for all
  to authenticated
  using (company_id = public.current_company_id() and user_id = auth.uid())
  with check (company_id = public.current_company_id() and user_id = auth.uid());

-- Policies: booking_links
drop policy if exists "booking_links_owner_manage" on public.booking_links;
create policy "booking_links_owner_manage"
  on public.booking_links
  for all
  to authenticated
  using (company_id = public.current_company_id() and user_id = auth.uid())
  with check (company_id = public.current_company_id() and user_id = auth.uid());

-- Policies: meeting_bookings
drop policy if exists "meeting_bookings_select_owner_or_admin" on public.meeting_bookings;
create policy "meeting_bookings_select_owner_or_admin"
  on public.meeting_bookings
  for select
  to authenticated
  using (
    company_id = public.current_company_id()
    and (
      user_id = auth.uid()
      or exists (
        select 1
        from public.crm_users u
        where u.id = auth.uid()
          and u.company_id = public.current_company_id()
          and u.role = 'admin'
      )
    )
  );

drop policy if exists "meeting_bookings_owner_update" on public.meeting_bookings;
create policy "meeting_bookings_owner_update"
  on public.meeting_bookings
  for update
  to authenticated
  using (company_id = public.current_company_id() and user_id = auth.uid())
  with check (company_id = public.current_company_id() and user_id = auth.uid());

drop policy if exists "meeting_bookings_owner_delete" on public.meeting_bookings;
create policy "meeting_bookings_owner_delete"
  on public.meeting_bookings
  for delete
  to authenticated
  using (company_id = public.current_company_id() and user_id = auth.uid());

-- Enable Realtime updates on meeting_bookings so Calendar updates live
do $$
begin
  alter publication supabase_realtime add table public.meeting_bookings;
exception
  when duplicate_object then null;
  when undefined_object then null;
end $$;
