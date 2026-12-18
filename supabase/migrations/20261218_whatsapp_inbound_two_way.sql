-- WhatsApp Cloud API inbound (two-way) messaging support
-- Adds delivery tracking metadata, sender attribution, and lead lookup helper.

alter table public.whatsapp_messages
  add column if not exists wamid text,
  add column if not exists sent_by text,
  add column if not exists sent_by_user_id uuid,
  add column if not exists error_message text;

-- Meta message IDs are unique per company. Inbound webhook retries and status
-- callbacks can arrive more than once, so dedupe by wamid.
create unique index if not exists idx_whatsapp_messages_company_wamid
  on public.whatsapp_messages (company_id, wamid)
  where wamid is not null;

-- Thread lookups by contact number (used by Messages view + inbound matching).
create index if not exists idx_whatsapp_messages_company_phone_created
  on public.whatsapp_messages (company_id, phone, created_at desc);

-- Match a WhatsApp sender number to the most recent lead in the company.
-- Compares the last 10 digits so formatted numbers (+91 98765 43210,
-- 919876543210, 9876543210) resolve to the same lead.
create or replace function public.find_lead_by_phone_digits(
  p_company_id uuid,
  p_phone text
)
returns table (
  id uuid,
  name text,
  phone text,
  assigned_to text,
  pipeline_id uuid,
  stage text
)
language sql
stable
security definer
set search_path = public
as $$
  with target as (
    select right(regexp_replace(coalesce(p_phone, ''), '\D', '', 'g'), 10) as last10
  )
  select
    l.id,
    l.name,
    l.phone,
    l.assigned_to,
    l.pipeline_id,
    l.stage
  from public.leads l
  cross join target t
  where l.company_id = p_company_id
    and length(t.last10) >= 7
    and length(regexp_replace(coalesce(l.phone, ''), '\D', '', 'g')) >= 7
    and right(regexp_replace(l.phone, '\D', '', 'g'), 10) = t.last10
  order by l.created_at desc
  limit 1;
$$;

revoke all on function public.find_lead_by_phone_digits(uuid, text) from public, anon, authenticated;
grant execute on function public.find_lead_by_phone_digits(uuid, text) to service_role;
