import { supabase } from './supabase';
import { isUserAssignedToPipeline, normalizePermissions } from './permissions';
import {
  getDefaultTimezone,
  detectMeetingProvider,
  buildGoogleCalendarUrl,
  fetchPublicBookingProfile,
  fetchPublicBookingSlots,
  submitPublicBooking
} from './publicBookingApi';

export {
  getDefaultTimezone,
  detectMeetingProvider,
  buildGoogleCalendarUrl,
  fetchPublicBookingProfile,
  fetchPublicBookingSlots,
  submitPublicBooking
};

export const BOOKING_DURATIONS = [10, 15, 20, 30, 45, 60, 75, 90, 105, 120];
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

export async function fetchBookingPipelines(companyId, currentUser = null) {
  if (!companyId) return [];
  const { data, error } = await supabase
    .from('pipelines')
    .select('id, name, is_default, pipeline_type, lead_distribution')
    .eq('company_id', companyId)
    .order('is_default', { ascending: false })
    .order('created_at', { ascending: true });
  if (error || !Array.isArray(data)) return [];

  const salesPipelines = data.filter((p) => !p.pipeline_type || p.pipeline_type === 'sales');
  if (salesPipelines.length === 0) return [];

  const sanitize = (list) =>
    list.map(({ id, name, is_default, pipeline_type }) => ({
      id,
      name,
      is_default,
      pipeline_type
    }));

  if (!currentUser) return sanitize(salesPipelines);

  const isAdmin = currentUser.role === 'admin';
  const canViewAllLeads = normalizePermissions(currentUser).leads?.scope === 'all';
  if (isAdmin || canViewAllLeads) return sanitize(salesPipelines);

  // Restricted member: only return pipelines they are assigned to via distribution roster or assigned leads
  const [{ data: hintLeads }, { data: pipelineForms }] = await Promise.all([
    supabase
      .from('leads')
      .select('pipeline_id, form_id, assigned_to')
      .eq('company_id', companyId),
    supabase
      .from('connected_forms')
      .select('form_id, pipeline_id')
      .eq('company_id', companyId)
  ]);

  const assigned = salesPipelines.filter((pipe) =>
    isUserAssignedToPipeline(
      pipe,
      currentUser,
      Array.isArray(hintLeads) ? hintLeads : [],
      Array.isArray(pipelineForms) ? pipelineForms : []
    )
  );

  if (assigned.length > 0) return sanitize(assigned);

  const fallback = salesPipelines.find((p) => p.is_default) || salesPipelines[0];
  return fallback ? sanitize([fallback]) : [];
}

export function sanitizeBookingDuration(val) {
  const num = Math.round(Number(val));
  if (!Number.isFinite(num) || num <= 0) return 30;
  return Math.max(5, Math.min(120, num));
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
    duration_minutes: sanitizeBookingDuration(payload.duration_minutes),
    meeting_url: normalizeUrlInput(payload.meeting_url),
    pipeline_id: payload.pipeline_id || null,
    create_lead_and_followup: true,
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
    updated_at: new Date().toISOString(),
    create_lead_and_followup: true
  };
  if (payload.title !== undefined) updates.title = String(payload.title || '').trim();
  if (payload.slug !== undefined) {
    const cleanSlug = slugifyLink(payload.slug);
    if (!cleanSlug) throw new Error('Please enter a valid URL slug.');
    updates.slug = cleanSlug;
  }
  if (payload.description !== undefined) updates.description = String(payload.description || '').trim();
  if (payload.duration_minutes !== undefined) {
    updates.duration_minutes = sanitizeBookingDuration(payload.duration_minutes);
  }
  if (payload.meeting_url !== undefined) updates.meeting_url = normalizeUrlInput(payload.meeting_url);
  if (payload.pipeline_id !== undefined) {
    updates.pipeline_id = payload.pipeline_id || null;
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

export async function fetchMyBookingsHistory(userId, companyId) {
  if (!userId || !companyId) return { bookings: [], missingTable: false };
  const { data, error } = await supabase
    .from('meeting_bookings')
    .select('*')
    .eq('company_id', companyId)
    .eq('user_id', userId)
    .order('start_time', { ascending: false })
    .limit(200);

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
