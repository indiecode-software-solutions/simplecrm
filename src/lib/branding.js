import { Capacitor } from '@capacitor/core';
import { supabase } from './supabase';

export const DEFAULT_BRANDING = {
  brand_name: 'simplecrm',
  logo_url: '/logo_cropped.png',
  login_hero_url: '/hero-sculpture.jpg',
  favicon_url: ''
};

const BRANDING_FIELDS = ['brand_name', 'logo_url', 'login_hero_url', 'favicon_url'];

export function isNativeBrandingContext() {
  try {
    return typeof Capacitor !== 'undefined' && Capacitor.isNativePlatform();
  } catch {
    return false;
  }
}

export function normalizeBranding(raw) {
  if (!raw || typeof raw !== 'object') return {};
  const result = {};
  BRANDING_FIELDS.forEach((field) => {
    const value = String(raw[field] || '').trim();
    if (value) result[field] = value;
  });
  if (raw.custom_domain) {
    result.custom_domain = String(raw.custom_domain).trim();
  }
  return result;
}

export function hasCustomBranding(branding) {
  if (!branding || typeof branding !== 'object') return false;
  return BRANDING_FIELDS.some((field) => String(branding[field] || '').trim().length > 0);
}

const getBrandingCacheKey = () => {
  const host =
    typeof window !== 'undefined' && window.location?.hostname
      ? window.location.hostname.toLowerCase()
      : 'default';
  return `simplecrm_domain_branding:${host}`;
};

const getCompanyBrandingCacheKey = (companyId) => `simplecrm_company_branding:${companyId}`;

export function getCachedDomainBranding() {
  // Native apps have no customer custom domain; never inherit domain branding there.
  if (isNativeBrandingContext()) return null;
  try {
    const raw = localStorage.getItem(getBrandingCacheKey());
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === 'object' ? parsed : null;
  } catch {
    return null;
  }
}

export function getCachedCompanyBranding(companyId) {
  if (!companyId) return null;
  try {
    const raw = localStorage.getItem(getCompanyBrandingCacheKey(companyId));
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
  document
    .querySelectorAll('link[rel="icon"], link[rel="apple-touch-icon"]')
    .forEach((el) => {
      if (!el.dataset.defaultBrandingHref) {
        el.dataset.defaultBrandingHref = el.getAttribute('href') || '';
      }
      const nextHref = iconUrl || el.dataset.defaultBrandingHref;
      if (nextHref && el.getAttribute('href') !== nextHref) {
        el.setAttribute('href', nextHref);
      }
    });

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

export function saveCompanyBrandingCache(companyId, branding, options = {}) {
  if (!companyId) return;
  const normalized = normalizeBranding(branding);
  const custom = hasCustomBranding(normalized);
  try {
    const key = getCompanyBrandingCacheKey(companyId);
    if (custom) {
      localStorage.setItem(key, JSON.stringify(normalized));
    } else {
      localStorage.removeItem(key);
    }
  } catch {
    // ignore storage errors
  }

  // On native, company branding is authoritative (falling back to simplecrm).
  // On web, only apply company branding when the workspace actually configured one.
  const shouldApply = options.apply !== false && (isNativeBrandingContext() || custom);
  if (shouldApply) {
    const applied = custom ? normalized : null;
    applyDocumentBranding(applied);
    if (typeof window !== 'undefined') {
      window.dispatchEvent(new CustomEvent('crm-branding-updated', { detail: applied }));
    }
  }
}

export function clearActiveBranding() {
  applyDocumentBranding(null);
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent('crm-branding-updated', { detail: null }));
  }
}

export async function fetchCompanyBranding(companyId) {
  if (!companyId) return null;
  try {
    const { data, error } = await supabase
      .from('companies')
      .select('id, branding, custom_domain')
      .eq('id', companyId)
      .maybeSingle();
    if (error || !data) return null;
    return {
      branding: data.branding && typeof data.branding === 'object' ? data.branding : {},
      custom_domain: data.custom_domain || ''
    };
  } catch {
    return null;
  }
}

export async function fetchAndCacheDomainBranding() {
  if (typeof window === 'undefined') return null;
  if (isNativeBrandingContext()) return getCachedDomainBranding();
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
