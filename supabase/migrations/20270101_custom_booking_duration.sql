-- Allow meeting link durations from 5 to 120 minutes (up to 2 hours).
-- Safe to run multiple times (idempotent).

alter table public.booking_links
  drop constraint if exists booking_links_duration_check;

alter table public.booking_links
  add constraint booking_links_duration_check
  check (duration_minutes >= 5 and duration_minutes <= 120);
