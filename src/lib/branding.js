import { supabase } from './supabase';

export const DEFAULT_BRANDING = {
  brand_name: 'simplecrm',
  logo_url: '/logo_cropped.png',
  login_hero_url: '/hero-sculpture.jpg',
  favicon_url: ''
};

const getBrandingCacheKey = () => {
  const host =
    typeof window !== 'undefined' && window.location?.hostname
      ? window.location.hostname.toLowerCase()
      : 'default';
  return `simplecrm_domain_branding:${host}`;
};

export function getCachedDomainBranding() {
  try {
    const raw = localStorage.getItem(getBrandingCacheKey());
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === 'object' ? parsed : null;
  } catch {
    return null;
  }
}

export function applyDocumentBranding(branding) {
  if (typeof document === 'undefined') return;
  const brandName = (branding?.brand_name || '').trim() || DEFAULT_BRANDING.brand_name;
  if (document.title !== brandName) {
    document.title = brandName;
  }

  const iconUrl = (branding?.favicon_url || branding?.logo_url || '').trim();
  if (iconUrl) {
    document
      .querySelectorAll('link[rel="icon"], link[rel="apple-touch-icon"]')
      .forEach((el) => {
        el.setAttribute('href', iconUrl);
      });
  }

  [branding?.login_hero_url, branding?.logo_url].forEach((url) => {
    const clean = (url || '').trim();
    if (clean) {
      const img = new Image();
      img.src = clean;
    }
  });
}

export function saveDomainBrandingCache(branding) {
  try {
    const key = getBrandingCacheKey();
    if (branding && (branding.brand_name || branding.logo_url || branding.login_hero_url || branding.favicon_url)) {
      localStorage.setItem(key, JSON.stringify(branding));
    } else {
      localStorage.removeItem(key);
    }
  } catch {
    // ignore storage errors
  }
  applyDocumentBranding(branding);
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent('crm-branding-updated', { detail: branding || null }));
  }
}

export async function fetchAndCacheDomainBranding() {
  if (typeof window === 'undefined') return null;
  const host = (window.location?.hostname || '').toLowerCase();
  if (!host || host === 'localhost' || host === '127.0.0.1') {
    return getCachedDomainBranding();
  }

  try {
    const { data, error } = await supabase.functions.invoke('platform-admin', {
      body: { action: 'get_domain_branding', domain: host }
    });
    if (!error && data?.success) {
      saveDomainBrandingCache(data.branding || null);
      return data.branding || null;
    }
  } catch {
    // keep cached branding on network error
  }
  return getCachedDomainBranding();
}
