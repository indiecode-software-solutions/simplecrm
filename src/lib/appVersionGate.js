import { Capacitor } from '@capacitor/core';
import { App as CapApp } from '@capacitor/app';
import { supabase } from './supabase';
import { openNativePlayStore } from './capacitor';

const SOFT_DISMISS_STORAGE_KEY = 'crm_soft_update_dismissed';
const SOFT_DISMISS_TTL_MS = 12 * 60 * 60 * 1000; // 12 hours
const FETCH_TIMEOUT_MS = 6000;

export function isSoftNudgeDismissed(versionCode) {
  const code = Number(versionCode || 0);
  if (!code || typeof localStorage === 'undefined') return false;
  try {
    const raw = localStorage.getItem(SOFT_DISMISS_STORAGE_KEY);
    if (!raw) return false;
    const parsed = JSON.parse(raw);
    if (Number(parsed?.versionCode) !== code) return false;
    const dismissedAt = Number(parsed?.dismissedAt || 0);
    return dismissedAt > 0 && Date.now() - dismissedAt < SOFT_DISMISS_TTL_MS;
  } catch {
    return false;
  }
}

export function dismissSoftNudge(versionCode) {
  const code = Number(versionCode || 0);
  if (!code || typeof localStorage === 'undefined') return;
  try {
    localStorage.setItem(
      SOFT_DISMISS_STORAGE_KEY,
      JSON.stringify({ versionCode: code, dismissedAt: Date.now() })
    );
  } catch {
    // Ignore storage quota errors
  }
}

export async function openStoreForUpdate(storeUrl) {
  const safeUrl =
    String(storeUrl || '').trim() ||
    'https://play.google.com/store/apps/details?id=com.capoasis.crm';

  if (typeof Capacitor !== 'undefined' && Capacitor.isNativePlatform() && Capacitor.getPlatform() === 'android') {
    const opened = await openNativePlayStore(safeUrl);
    if (opened) return true;
  }

  try {
    window.open(safeUrl, '_blank', 'noopener,noreferrer');
    return true;
  } catch {
    return false;
  }
}

export async function checkAppReleaseStatus() {
  if (typeof Capacitor === 'undefined' || !Capacitor.isNativePlatform()) {
    return { mode: 'ok' };
  }

  let installedCode = 0;
  let installedVersion = '';
  try {
    const info = await CapApp.getInfo();
    installedCode = Number(info?.build || 0);
    installedVersion = String(info?.version || '').trim();
  } catch {
    return { mode: 'ok' };
  }

  if (!Number.isFinite(installedCode) || installedCode <= 0) {
    return { mode: 'ok' };
  }

  const platform = Capacitor.getPlatform() === 'ios' ? 'ios' : 'android';

  try {
    let timeoutId;
    const timeoutPromise = new Promise((resolve) => {
      timeoutId = setTimeout(() => resolve({ data: null, error: new Error('timeout') }), FETCH_TIMEOUT_MS);
    });

    const queryPromise = supabase
      .from('app_release_config')
      .select('*')
      .eq('platform', platform)
      .maybeSingle();

    const result = await Promise.race([queryPromise, timeoutPromise]);
    clearTimeout(timeoutId);

    const config = result?.data;
    if (result?.error || !config) {
      // Fail open on network/offline errors so reps are never falsely locked out
      return { mode: 'ok', installedCode, installedVersion };
    }

    const minCode = Number(config.min_version_code || 1);
    const latestCode = Math.max(minCode, Number(config.latest_version_code || 1));

    if (installedCode < minCode) {
      return { mode: 'hard', installedCode, installedVersion, config };
    }
    if (installedCode < latestCode) {
      return { mode: 'soft', installedCode, installedVersion, config };
    }
    return { mode: 'ok', installedCode, installedVersion, config };
  } catch {
    return { mode: 'ok', installedCode, installedVersion };
  }
}
