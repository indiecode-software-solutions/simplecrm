const DEFAULT_TIMEZONE = 'Asia/Kolkata';

let rpcUnavailable = false;

export function getDefaultTimezone() {
  try {
    const tz = Intl.DateTimeFormat().resolvedOptions().timeZone || DEFAULT_TIMEZONE;
    return tz === 'Asia/Calcutta' ? 'Asia/Kolkata' : tz;
  } catch {
    return DEFAULT_TIMEZONE;
  }
}

export function detectMeetingProvider(url) {
  const raw = String(url || '').toLowerCase();
  if (!raw) return 'Online Meeting';
  if (raw.includes('meet.google.com')) return 'Google Meet';
  if (raw.includes('zoom.us') || raw.includes('zoom.com')) return 'Zoom';
  if (raw.includes('teams.microsoft.com') || raw.includes('teams.live.com')) return 'Microsoft Teams';
  return 'Online Meeting';
}

function formatGCalStamp(iso) {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  return d.toISOString().replace(/[-:]/g, '').replace(/\.\d{3}Z$/, 'Z');
}

export function buildGoogleCalendarUrl(booking) {
  const start = formatGCalStamp(booking?.start_time);
  const end = formatGCalStamp(booking?.end_time);
  const summary = booking?.host_name
    ? `${booking.link_title || 'Meeting'} with ${booking.host_name}`
    : booking?.link_title || 'Online Meeting';
  const details = [
    booking?.meeting_url ? `Join online: ${booking.meeting_url}` : '',
    booking?.guest_notes ? `Notes: ${booking.guest_notes}` : ''
  ].filter(Boolean).join('\n\n');

  const params = new URLSearchParams({
    action: 'TEMPLATE',
    text: summary
  });
  if (start && end) params.set('dates', `${start}/${end}`);
  if (details) params.set('details', details);
  if (booking?.meeting_url) params.set('location', booking.meeting_url);
  return `https://calendar.google.com/calendar/render?${params.toString()}`;
}

function getSupabaseBaseUrl() {
  return String(import.meta.env.VITE_SUPABASE_URL || '').replace(/\/+$/, '');
}

function getSupabaseAnonKey() {
  return String(
    import.meta.env.VITE_SUPABASE_ANON_KEY ||
      import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY ||
      ''
  );
}

function getPublicBookingEndpoint() {
  return `${getSupabaseBaseUrl()}/functions/v1/public-booking`;
}

function isRpcUnavailable() {
  return rpcUnavailable || (typeof window !== 'undefined' && window.__PBK_RPC_UNAVAILABLE === true);
}

function markRpcUnavailable() {
  rpcUnavailable = true;
  if (typeof window !== 'undefined') {
    window.__PBK_RPC_UNAVAILABLE = true;
  }
}

async function callBookingRpc(fnName, body) {
  const base = getSupabaseBaseUrl();
  const anonKey = getSupabaseAnonKey();
  if (isRpcUnavailable() || !base || !anonKey) {
    return { fallback: true };
  }

  try {
    const resp = await fetch(`${base}/rest/v1/rpc/${fnName}`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Accept: 'application/json',
        apikey: anonKey,
        Authorization: `Bearer ${anonKey}`
      },
      body: JSON.stringify(body)
    });
    const json = await resp.json().catch(() => null);
    if (resp.status === 404 || json?.code === 'PGRST202') {
      markRpcUnavailable();
      return { fallback: true };
    }
    if (!resp.ok) {
      return { fallback: true };
    }
    return { fallback: false, data: json };
  } catch {
    return { fallback: true };
  }
}

export async function fetchPublicBookingProfile(handle, slug = '') {
  const cleanHandle = String(handle || '').toLowerCase().trim();
  const cleanSlug = String(slug || '').toLowerCase().trim();

  if (typeof window !== 'undefined' && window.__PBK_PREFETCH) {
    const prefetch = window.__PBK_PREFETCH;
    if (prefetch.key === `${cleanHandle}|${cleanSlug}`) {
      const pending = prefetch.promise;
      delete window.__PBK_PREFETCH;
      try {
        const res = await pending;
        if (res?.ok && res.data?.profile) {
          return res.data;
        }
        if (res && res.ok === false && res.error) {
          throw new Error(res.error);
        }
      } catch (err) {
        if (err instanceof Error && err.message && err.name !== 'TypeError') {
          throw err;
        }
        // Network/unexpected error in prefetch: fall through to live fetch
      }
    }
  }

  const rpcRes = await callBookingRpc('get_public_booking_profile', {
    p_handle: cleanHandle,
    p_slug: cleanSlug || null
  });
  if (!rpcRes.fallback) {
    if (rpcRes.data?.ok === true && rpcRes.data?.profile) {
      return rpcRes.data;
    }
    if (rpcRes.data?.ok === false) {
      throw new Error(rpcRes.data.error || 'Booking link not found.');
    }
  }

  const params = new URLSearchParams({ handle: cleanHandle });
  if (cleanSlug) params.set('slug', cleanSlug);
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
  const cleanHandle = String(handle || '').toLowerCase().trim();
  const cleanSlug = String(slug || '').toLowerCase().trim();

  const rpcRes = await callBookingRpc('get_public_booking_slots', {
    p_handle: cleanHandle,
    p_slug: cleanSlug,
    p_date: dateKey
  });
  if (!rpcRes.fallback) {
    if (rpcRes.data?.ok === true) {
      return Array.isArray(rpcRes.data.slots) ? rpcRes.data.slots : [];
    }
    if (rpcRes.data?.ok === false) {
      throw new Error(rpcRes.data.error || 'Could not load available times.');
    }
  }

  const params = new URLSearchParams({
    handle: cleanHandle,
    slug: cleanSlug,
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
