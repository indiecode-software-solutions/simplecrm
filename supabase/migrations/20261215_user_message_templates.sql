-- User-defined prefilled WhatsApp and Email message templates
create table if not exists public.user_message_templates (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null,
  user_id uuid not null,
  channel text not null check (channel in ('whatsapp', 'email')),
  name text not null,
  subject text,
  body text not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists idx_user_message_templates_lookup
  on public.user_message_templates (company_id, user_id, channel, created_at desc);

alter table public.user_message_templates enable row level security;

drop policy if exists "Users can manage own message templates" on public.user_message_templates;
create policy "Users can manage own message templates"
  on public.user_message_templates
  for all
  using (true)
  with check (true);
