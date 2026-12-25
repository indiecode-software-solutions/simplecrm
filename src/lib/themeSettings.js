import { Capacitor } from '@capacitor/core';
import { isDirectPortalDomain } from './domainRouting';
import { syncCapacitorStatusBar } from './capacitor';

const STORAGE_KEY = 'crm_theme_mode';
const VALID_MODES = new Set(['light', 'dark', 'system']);

const LIGHT_ONLY_PATHS = new Set([
  '/',
  '/home',
  '/landing',
  '/pricing',
  '/trial',
  '/free-trial',
  '/download',
]);

let systemListenerAttached = false;

export function normalizeThemeMode(mode) {
  return VALID_MODES.has(mode) ? mode : 'light';
}

export function getThemeMode() {
  if (typeof localStorage === 'undefined') return 'light';
  try {
    return normalizeThemeMode(localStorage.getItem(STORAGE_KEY));
  } catch {
    return 'light';
  }
}

export function isLightOnlyPath(pathname = typeof window !== 'undefined' ? window.location.pathname : '/') {
  const isNative = typeof Capacitor !== 'undefined' && Capacitor.isNativePlatform();
  if (isNative || isDirectPortalDomain()) return false;
  const raw = String(pathname || '/').replace(/\/+$/, '') || '/';
  return LIGHT_ONLY_PATHS.has(raw);
}

export function resolveEffectiveTheme(mode = getThemeMode()) {
  const normalized = normalizeThemeMode(mode);
  if (normalized === 'dark') return 'dark';
  if (normalized === 'light') return 'light';
  if (typeof window !== 'undefined' && window.matchMedia?.('(prefers-color-scheme: dark)')?.matches) {
    return 'dark';
  }
  return 'light';
}

function updateThemeColorMeta(effective) {
  if (typeof document === 'undefined') return;
  const color = effective === 'dark' ? '#0c0d10' : '#f3f4f4';
  let meta = document.querySelector('meta[name="theme-color"]');
  if (!meta) {
    meta = document.createElement('meta');
    meta.setAttribute('name', 'theme-color');
    document.head.appendChild(meta);
  }
  meta.setAttribute('content', color);
}

export function applyTheme(mode = getThemeMode(), { forceLight = false } = {}) {
  if (typeof document === 'undefined') return 'light';
  const normalized = normalizeThemeMode(mode);
  const effective = forceLight ? 'light' : resolveEffectiveTheme(normalized);
  const root = document.documentElement;
  root.setAttribute('data-theme', effective);
  root.dataset.themeMode = normalized;
  updateThemeColorMeta(effective);
  syncCapacitorStatusBar(effective);
  return effective;
}

export function saveThemeMode(mode) {
  const normalized = normalizeThemeMode(mode);
  try {
    localStorage.setItem(STORAGE_KEY, normalized);
  } catch {
    // Ignore storage quota errors
  }
  const hasSession = (() => {
    try {
      return Boolean(localStorage.getItem('simplecrm_user_session'));
    } catch {
      return false;
    }
  })();
  const forceLight = !hasSession && isLightOnlyPath();
  const effective = applyTheme(normalized, { forceLight });
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent('themeModeChanged', { detail: { mode: normalized, effective } }));
  }
  return normalized;
}

export function initThemeListener() {
  if (typeof window === 'undefined') return;
  const hasSession = (() => {
    try {
      return Boolean(localStorage.getItem('simplecrm_user_session'));
    } catch {
      return false;
    }
  })();
  applyTheme(getThemeMode(), { forceLight: !hasSession && isLightOnlyPath() });

  if (systemListenerAttached || !window.matchMedia) return;
  systemListenerAttached = true;

  const mq = window.matchMedia('(prefers-color-scheme: dark)');
  const onChange = () => {
    if (getThemeMode() !== 'system') return;
    const loggedIn = (() => {
      try {
        return Boolean(localStorage.getItem('simplecrm_user_session'));
      } catch {
        return false;
      }
    })();
    const effective = applyTheme('system', { forceLight: !loggedIn && isLightOnlyPath() });
    window.dispatchEvent(new CustomEvent('themeModeChanged', { detail: { mode: 'system', effective } }));
  };

  if (typeof mq.addEventListener === 'function') {
    mq.addEventListener('change', onChange);
  } else if (typeof mq.addListener === 'function') {
    mq.addListener(onChange);
  }
}
