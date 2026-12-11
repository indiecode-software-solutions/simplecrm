-- Migration: Store the human-readable WhatsApp phone number alongside its Phone Number ID
-- so the integrations UI can show the actual number instead of Meta's internal ID.
alter table public.meta_config
  add column if not exists whatsapp_display_phone_number text default '';
