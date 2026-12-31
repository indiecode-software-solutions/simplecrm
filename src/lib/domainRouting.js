/**
 * Domain Routing & Multi-Deployment Gateway
 *
 * Determines the active commercial channel and whether the current host acts as:
 * 1. A Primary Marketing & Commercial Site (e.g. indiecode domains, simplecrm.capoasis.com) with landing & pricing.
 * 2. A Direct Portal / Custom Domain (e.g. other custom domains) that skips landing and starts at /login or /dashboard.
 */

export function getCommercialChannel() {
  if (typeof window === 'undefined') {
    return { key: 'indiecode', brandBy: 'IndieCode', supportEmail: 'support@indiecode.in', isMarketing: true };
  }

  // Query param override for local previewing (?channel=capoasis or ?channel=indiecode)
  let queryChannel = '';
  try {
    const searchParams = new URLSearchParams(window.location.search);
    const raw = (searchParams.get('channel') || '').trim().toLowerCase();
    if (raw === 'capoasis' || raw === 'indiecode') queryChannel = raw;
  } catch {}

  const hostname = (window.location.hostname || '').toLowerCase();

  if (queryChannel === 'capoasis') {
    return { key: 'capoasis', brandBy: 'CapOasis', supportEmail: 'support@capoasis.com', isMarketing: true };
  }
  if (queryChannel === 'indiecode') {
    return { key: 'indiecode', brandBy: 'IndieCode', supportEmail: 'support@indiecode.in', isMarketing: true };
  }

  if (hostname === 'simplecrm.capoasis.com') {
    return { key: 'capoasis', brandBy: 'CapOasis', supportEmail: 'support@capoasis.com', isMarketing: true };
  }
  if (hostname.includes('indiecode')) {
    return { key: 'indiecode', brandBy: 'IndieCode', supportEmail: 'support@indiecode.in', isMarketing: true };
  }
  if (hostname === 'localhost' || hostname === '127.0.0.1' || hostname.endsWith('.local')) {
    return { key: 'indiecode', brandBy: 'IndieCode', supportEmail: 'support@indiecode.in', isMarketing: true };
  }
  if (hostname.endsWith('.capoasis.com') || hostname === 'capoasis.com') {
    return { key: 'capoasis', brandBy: 'CapOasis', supportEmail: 'support@capoasis.com', isMarketing: false };
  }

  return { key: 'indiecode', brandBy: 'IndieCode', supportEmail: 'support@indiecode.in', isMarketing: false };
}

export function isDirectPortalDomain() {
  if (typeof window === 'undefined') return false;

  // 1. Explicit Environment Variable Overrides (set in Vercel project settings)
  if (import.meta.env.VITE_DIRECT_PORTAL_ONLY === 'true') {
    return true;
  }
  if (import.meta.env.VITE_MARKETING_SITE === 'true') {
    return false;
  }

  // 2. Query parameter overrides (helpful for local previewing & manual testing)
  try {
    const searchParams = new URLSearchParams(window.location.search);
    if (searchParams.get('portal') === '1' || searchParams.get('direct') === '1') {
      return true;
    }
    if (searchParams.get('landing') === '1' || searchParams.get('marketing') === '1') {
      return false;
    }
  } catch {}

  const hostname = (window.location.hostname || '').toLowerCase();

  // 3. Local development defaults to marketing mode so developers can test both views
  if (hostname === 'localhost' || hostname === '127.0.0.1' || hostname.endsWith('.local')) {
    return false;
  }

  // 4. Custom configured primary marketing domains (comma-separated list if provided)
  const configuredMarketingHosts = (import.meta.env.VITE_PRIMARY_MARKETING_DOMAINS || '')
    .toLowerCase()
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);

  if (configuredMarketingHosts.length > 0) {
    const matchesMarketing = configuredMarketingHosts.some(
      (host) => hostname === host || hostname.endsWith(`.${host}`)
    );
    return !matchesMarketing;
  }

  // 5. Default host-aware commercial channel routing
  return !getCommercialChannel().isMarketing;
}
