import { supabase } from './supabase';

const DEFAULT_TIMEZONE = 'Asia/Kolkata';

export const BOOKING_DURATIONS = [15, 30, 45, 60];
export const BOOKING_BUFFERS = [0, 10, 15, 30];

export const COMMON_TIMEZONES = [
  'Asia/Kolkata',
  'Asia/Dubai',
  'Asia/Singapore',
  'Asia/Tokyo',
  'Europe/London',
  'Europe/Berlin',
  'Europe/Paris',
  'America/New_York',
  'America/Chicago',
  'America/Denver',
  'America/Los_Angeles',
  'Australia/Sydney',
  'UTC'
];

export function getDefaultTimezone() {
  try {
    const tz = Intl.DateTimeFormat().resolvedOptions().timeZone || DEFAULT_TIMEZONE;
    return tz === 'Asia/Calcutta' ? 'Asia/Kolkata' : tz;
  } catch {
    return DEFAULT_TIMEZONE;
  }
}

export function slugifyHandle(input) {
  return String(input || '')
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 40);
}

export function slugifyLink(input) {
  return String(input || '')
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 60);
}

export function getBookingPublicUrl(handle, slug = '') {
  const origin =
    typeof window !== 'undefined' && window.location?.origin
      ? window.location.origin
      : 'https://simplecrm.indiecode.in';
  const cleanHandle = encodeURIComponent(String(handle || '').trim());
  if (!cleanHandle) return `${origin}/book/`;
  const cleanSlug = String(slug || '').trim();
  return cleanSlug
    ? `${origin}/book/${cleanHandle}/${encodeURIComponent(cleanSlug)}`
    : `${origin}/book/${cleanHandle}`;
}

export function detectMeetingProvider(url) {
  const raw = String(url || '').toLowerCase();
  if (!raw) return 'Online Meeting';
  if (raw.includes('meet.google.com')) return 'Google Meet';
  if (raw.includes('zoom.us') || raw.includes('zoom.com')) return 'Zoom';
  if (raw.includes('teams.microsoft.com') || raw.includes('teams.live.com')) return 'Microsoft Teams';
  return 'Online Meeting';
}

export function formatBookingTimeRange(startIso, endIso, timeZone) {
  if (!startIso) return '';
  const start = new Date(startIso);
  if (Number.isNaN(start.getTime())) return '';
  const opts = {
    hour: 'numeric',
    minute: '2-digit',
    ...(timeZone ? { timeZone } : {})
  };
  const startLabel = start.toLocaleTimeString('en-US', opts);
  if (!endIso) return startLabel;
  const end = new Date(endIso);
  if (Number.isNaN(end.getTime())) return startLabel;
  const endLabel = end.toLocaleTimeString('en-US', opts);
  return `${startLabel} – ${endLabel}`;
}

function formatIcsStamp(iso) {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  return d.toISOString().replace(/[-:]/g, '').replace(/\.\d{3}Z$/, 'Z');
}

function escapeIcsText(value) {
  return String(value || '')
    .replace(/\\/g, '\\\\')
    .replace(/;/g, '\\;')
    .replace(/,/g, '\\,')
    .replace(/\r?\n/g, '\\n');
}

export function buildBookingIcs(booking) {
  const start = formatIcsStamp(booking.start_time);
  const end = formatIcsStamp(booking.end_time);
  const now = formatIcsStamp(new Date().toISOString());
  const uid = `${booking.id || Date.now()}@simplecrm`;
  const summary = booking.host_name
    ? `${booking.link_title || 'Meeting'} with ${booking.host_name}`
    : booking.link_title || 'Online Meeting';
  const descParts = [
    booking.meeting_url ? `Join online: ${booking.meeting_url}` : '',
    booking.guest_notes ? `Notes: ${booking.guest_notes}` : ''
  ].filter(Boolean);

  const lines = [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//simplecrm//Booking Links//EN',
    'CALSCALE:GREGORIAN',
    'METHOD:PUBLISH',
    'BEGIN:VEVENT',
    `UID:${uid}`,
    `DTSTAMP:${now}`,
    `DTSTART:${start}`,
    `DTEND:${end}`,
    `SUMMARY:${escapeIcsText(summary)}`,
    booking.meeting_url ? `LOCATION:${escapeIcsText(booking.meeting_url)}` : '',
    descParts.length ? `DESCRIPTION:${escapeIcsText(descParts.join('\n'))}` : '',
    'END:VEVENT',
    'END:VCALENDAR'
  ].filter(Boolean);

  return lines.join('\r\n');
}

export function downloadBookingIcs(booking) {
  const content = buildBookingIcs(booking);
  const blob = new Blob([content], { type: 'text/calendar;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  const safeName = slugifyLink(booking.link_title || 'meeting') || 'meeting';
  link.download = `${safeName}.ics`;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function isMissingTableError(error) {
  if (!error) return false;
  const code = String(error.code || '');
  const msg = String(error.message || '').toLowerCase();
  return (
    code === '42P01' ||
    code === 'PGRST205' ||
    msg.includes('does not exist') ||
    msg.includes('could not find the table')
  );
}

function normalizeUrlInput(raw) {
  const trimmed = String(raw || '').trim();
  if (!trimmed) return '';
  if (/^https?:\/\//i.test(trimmed)) return trimmed;
  return `https://${trimmed}`;
}

export async function fetchMyBookingSetup(userId, companyId) {
  if (!userId || !companyId) {
    return { profile: null, links: [], missingTable: false };
  }
  const [profileRes, linksRes] = await Promise.all([
    supabase
      .from('booking_profiles')
      .select('*')
      .eq('company_id', companyId)
      .eq('user_id', userId)
      .maybeSingle(),
    supabase
      .from('booking_links')
      .select('*')
      .eq('company_id', companyId)
      .eq('user_id', userId)
      .order('created_at', { ascending: true })
  ]);

  if (isMissingTableError(profileRes.error) || isMissingTableError(linksRes.error)) {
    return { profile: null, links: [], missingTable: true };
  }
  if (profileRes.error) throw profileRes.error;
  if (linksRes.error) throw linksRes.error;

  return {
    profile: profileRes.data || null,
    links: Array.isArray(linksRes.data) ? linksRes.data : [],
    missingTable: false
  };
}

export async function upsertBookingProfile(userId, companyId, payload) {
  const cleanHandle = slugifyHandle(payload.handle);
  if (!cleanHandle || cleanHandle.length < 2) {
    throw new Error('Handle must be at least 2 letters or numbers.');
  }
  const row = {
    company_id: companyId,
    user_id: userId,
    handle: cleanHandle,
    display_name: String(payload.display_name || '').trim(),
    headline: String(payload.headline || '').trim(),
    timezone: String(payload.timezone || getDefaultTimezone()),
    available_days:
      Array.isArray(payload.available_days) && payload.available_days.length > 0
        ? Array.from(new Set(payload.available_days.map(Number).filter((d) => d >= 0 && d <= 6))).sort()
        : [1, 2, 3, 4, 5],
    start_time: String(payload.start_time || '10:00'),
    end_time: String(payload.end_time || '18:00'),
    buffer_minutes: Math.max(0, Math.min(120, Number(payload.buffer_minutes) || 0)),
    is_active: payload.is_active !== false,
    updated_at: new Date().toISOString()
  };

  if (row.start_time >= row.end_time) {
    throw new Error('End time must be after start time.');
  }

  const { data, error } = await supabase
    .from('booking_profiles')
    .upsert(row, { onConflict: 'user_id' })
    .select('*')
    .single();

  if (error) {
    if (error.code === '23505') {
      throw new Error('That booking handle is already taken. Try another one.');
    }
    throw error;
  }
  return data;
}

export async function fetchBookingPipelines(companyId) {
  if (!companyId) return [];
  const { data, error } = await supabase
    .from('pipelines')
    .select('id, name, is_default, pipeline_type')
    .eq('company_id', companyId)
    .order('is_default', { ascending: false })
    .order('created_at', { ascending: true });
  if (error || !Array.isArray(data)) return [];
  return data.filter((p) => !p.pipeline_type || p.pipeline_type === 'sales');
}

export async function createBookingLink(userId, companyId, profileId, payload) {
  const cleanSlug = slugifyLink(payload.slug || payload.title);
  if (!cleanSlug) {
    throw new Error('Please enter a valid title or URL slug.');
  }
  const row = {
    company_id: companyId,
    user_id: userId,
    profile_id: profileId,
    title: String(payload.title || '').trim(),
    slug: cleanSlug,
    description: String(payload.description || '').trim(),
    duration_minutes: BOOKING_DURATIONS.includes(Number(payload.duration_minutes))
      ? Number(payload.duration_minutes)
      : 30,
    meeting_url: normalizeUrlInput(payload.meeting_url),
    pipeline_id: payload.create_lead_and_followup === false ? null : (payload.pipeline_id || null),
    create_lead_and_followup: payload.create_lead_and_followup !== false,
    is_active: payload.is_active !== false,
    updated_at: new Date().toISOString()
  };

  const { data, error } = await supabase
    .from('booking_links')
    .insert([row])
    .select('*')
    .single();

  if (error) {
    if (error.code === '23505') {
      throw new Error('You already have a meeting link with that URL slug.');
    }
    throw error;
  }
  return data;
}

export async function updateBookingLink(id, userId, payload) {
  const updates = {
    updated_at: new Date().toISOString()
  };
  if (payload.title !== undefined) updates.title = String(payload.title || '').trim();
  if (payload.slug !== undefined) {
    const cleanSlug = slugifyLink(payload.slug);
    if (!cleanSlug) throw new Error('Please enter a valid URL slug.');
    updates.slug = cleanSlug;
  }
  if (payload.description !== undefined) updates.description = String(payload.description || '').trim();
  if (payload.duration_minutes !== undefined) {
    updates.duration_minutes = BOOKING_DURATIONS.includes(Number(payload.duration_minutes))
      ? Number(payload.duration_minutes)
      : 30;
  }
  if (payload.meeting_url !== undefined) updates.meeting_url = normalizeUrlInput(payload.meeting_url);
  if (payload.pipeline_id !== undefined) {
    updates.pipeline_id = payload.create_lead_and_followup === false ? null : (payload.pipeline_id || null);
  }
  if (payload.create_lead_and_followup !== undefined) {
    updates.create_lead_and_followup = Boolean(payload.create_lead_and_followup);
  }
  if (payload.is_active !== undefined) updates.is_active = Boolean(payload.is_active);

  const { data, error } = await supabase
    .from('booking_links')
    .update(updates)
    .eq('id', id)
    .eq('user_id', userId)
    .select('*')
    .single();

  if (error) {
    if (error.code === '23505') {
      throw new Error('You already have a meeting link with that URL slug.');
    }
    throw error;
  }
  return data;
}

export async function deleteBookingLink(id, userId) {
  const { error } = await supabase
    .from('booking_links')
    .delete()
    .eq('id', id)
    .eq('user_id', userId);
  if (error) throw error;
  return true;
}

export async function fetchCalendarBookings(userId, companyId) {
  if (!userId || !companyId) return { bookings: [], missingTable: false };
  const { data, error } = await supabase
    .from('meeting_bookings')
    .select('*')
    .eq('company_id', companyId)
    .eq('user_id', userId)
    .eq('status', 'confirmed')
    .order('start_time', { ascending: true });

  if (isMissingTableError(error)) {
    return { bookings: [], missingTable: true };
  }
  if (error) throw error;
  return { bookings: Array.isArray(data) ? data : [], missingTable: false };
}

export async function cancelCalendarBooking(booking, userId) {
  if (!booking?.id || !userId) return false;
  const { error } = await supabase
    .from('meeting_bookings')
    .update({ status: 'cancelled', updated_at: new Date().toISOString() })
    .eq('id', booking.id)
    .eq('user_id', userId);
  if (error) throw error;

  if (booking.follow_up_id) {
    try {
      await supabase
        .from('follow_ups')
        .update({ status: 'completed', completed_at: new Date().toISOString() })
        .eq('id', booking.follow_up_id);
    } catch {
      // Ignore if follow-up was already removed or inaccessible
    }
  }
  return true;
}

function getPublicBookingEndpoint() {
  const base = String(import.meta.env.VITE_SUPABASE_URL || '').replace(/\/+$/, '');
  return `${base}/functions/v1/public-booking`;
}

export async function fetchPublicBookingProfile(handle, slug = '') {
  const params = new URLSearchParams({ handle: String(handle || '').toLowerCase().trim() });
  if (slug) params.set('slug', String(slug).toLowerCase().trim());
  const resp = await fetch(`${getPublicBookingEndpoint()}?${params.toString()}`, {
    method: 'GET',
    headers: { Accept: 'application/json' }
  });
  const json = await resp.json().catch(() => ({}));
  if (!resp.ok) {
    throw new Error(json?.error || 'Booking link not found.');
  }
  return json;
}

export async function fetchPublicBookingSlots(handle, slug, dateKey) {
  const params = new URLSearchParams({
    handle: String(handle || '').toLowerCase().trim(),
    slug: String(slug || '').toLowerCase().trim(),
    date: dateKey
  });
  const resp = await fetch(`${getPublicBookingEndpoint()}?${params.toString()}`, {
    method: 'GET',
    headers: { Accept: 'application/json' }
  });
  const json = await resp.json().catch(() => ({}));
  if (!resp.ok) {
    throw new Error(json?.error || 'Could not load available times.');
  }
  return Array.isArray(json?.slots) ? json.slots : [];
}

export async function submitPublicBooking(payload) {
  const resp = await fetch(getPublicBookingEndpoint(), {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
    body: JSON.stringify(payload)
  });
  const json = await resp.json().catch(() => ({}));
  if (!resp.ok) {
    const err = new Error(json?.error || 'Could not confirm booking.');
    err.status = resp.status;
    throw err;
  }
  return json?.booking;
}
