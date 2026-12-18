-- Store per-user General settings so preferences sync across devices
alter table public.crm_users
  add column if not exists preferences jsonb not null default '{}'::jsonb;

-- Only allow a sync payload to be a JSON object (guards against accidental arrays/scalars)
alter table public.crm_users
  drop constraint if exists crm_users_preferences_object,
  add constraint crm_users_preferences_object check (
    preferences is null or jsonb_typeof(preferences) = 'object'
  );
