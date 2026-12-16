-- Add personal profile fields to crm_users
alter table public.crm_users
  add column if not exists avatar_url text,
  add column if not exists phone text,
  add column if not exists personal_phone text,
  add column if not exists personal_email text,
  add column if not exists job_title text,
  add column if not exists bio text,
  add column if not exists timezone text,
  add column if not exists date_of_birth text,
  add column if not exists blood_group text,
  add column if not exists city text,
  add column if not exists state text,
  add column if not exists pincode text;

alter table public.crm_users
  drop constraint if exists crm_users_bio_max_len,
  add constraint crm_users_bio_max_len check (bio is null or char_length(bio) <= 200);

drop policy if exists "tenant_crm_users_self_update" on public.crm_users;
create policy "tenant_crm_users_self_update"
  on public.crm_users
  for update
  to authenticated
  using (id = auth.uid() and company_id = public.current_company_id())
  with check (id = auth.uid() and company_id = public.current_company_id());
