-- Migration: Store the Meta User Access Token in meta_config so Ad Account budget,
-- ad accounts, and datasets stay synced across all devices, origins, and team members.
alter table public.meta_config
  add column if not exists user_access_token text default '';
