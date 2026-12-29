import { supabase } from './supabase';
import { getHotLeadSettings, saveHotLeadSettings } from './hotLeadSettings';
import { getReducedAnimations, saveReducedAnimations } from './motionSettings';
import { getThemeMode, saveThemeMode } from './themeSettings';
import { getGeneralSettings, saveGeneralSettings } from './generalSettings';
import { getTourState, mergeRemoteTourState } from './tourSettings';
import {
  getAppNotificationSettings,
  getBrowserNotificationSettings,
  saveAppNotificationSettings,
  saveBrowserNotificationSettings
} from './browserNotifications';
import { readTenantCache, writeTenantCache } from './tenant';

const UPDATED_AT_PREFIX = 'crm_preferences_updated_at_';
const WA_READ_MAP_KEY = 'simplecrm_wa_read_map';

function mergeWaReadMaps(localMap = {}, remoteMap = {}) {
  const safeLocal = localMap && typeof localMap === 'object' && !Array.isArray(localMap) ? localMap : {};
  const safeRemote = remoteMap && typeof remoteMap === 'object' && !Array.isArray(remoteMap) ? remoteMap : {};
  const merged = { ...safeLocal };
  let changed = false;

  Object.entries(safeRemote).forEach(([key, remoteIso]) => {
    const rMs = new Date(remoteIso || 0).getTime();
    if (!Number.isFinite(rMs) || rMs <= 0) return;
    const lMs = merged[key] ? new Date(merged[key]).getTime() : 0;
    if (!Number.isFinite(lMs) || rMs > lMs) {
      merged[key] = new Date(rMs).toISOString();
      changed = true;
    }
  });

  // Cap to 200 most recent entries so preferences jsonb stays compact
  const entries = Object.entries(merged);
  if (entries.length > 200) {
    entries.sort((a, b) => new Date(b[1] || 0).getTime() - new Date(a[1] || 0).getTime());
    const trimmed = Object.fromEntries(entries.slice(0, 200));
    return { merged: trimmed, changed: true };
  }
  return { merged, changed };
}

export function getLocalWaReadMap() {
  const stored = readTenantCache(WA_READ_MAP_KEY, {});
  return stored && typeof stored === 'object' && !Array.isArray(stored) ? stored : {};
}

export function applyRemoteWaReadMap(remoteMap) {
  if (!remoteMap || typeof remoteMap !== 'object' || Array.isArray(remoteMap)) return false;
  const { merged, changed } = mergeWaReadMaps(getLocalWaReadMap(), remoteMap);
  if (changed) {
    writeTenantCache(WA_READ_MAP_KEY, merged);
    if (typeof window !== 'undefined') {
      window.dispatchEvent(new CustomEvent('crm-wa-read-map-updated', { detail: merged }));
    }
  }
  return changed;
}

let syncQueue = Promise.resolve();
let syncFailureWarned = false;

const updatedAtKey = (userId) => `${UPDATED_AT_PREFIX}${userId}`;

const readLocalUpdatedAt = (userId) => {
  try {
    const value = Number(localStorage.getItem(updatedAtKey(userId)));
    return Number.isFinite(value) && value > 0 ? value : 0;
  } catch {
    return 0;
  }
};

const writeLocalUpdatedAt = (userId, value) => {
  try {
    localStorage.setItem(updatedAtKey(userId), String(value));
  } catch {
    // Ignore storage errors
  }
};

const warnSyncFailure = (message) => {
  if (syncFailureWarned) return;
  syncFailureWarned = true;
  console.warn('[Preferences] Cloud sync unavailable, keeping settings local:', message);
};

export function collectLocalPreferences(userId) {
  const onboardingTour = userId ? getTourState(userId) : null;
  return {
    version: 1,
    updatedAt: Date.now(),
    hotLead: getHotLeadSettings(),
    reducedAnimations: getReducedAnimations(),
    themeMode: getThemeMode(),
    browserNotifications: getBrowserNotificationSettings(),
    appNotifications: getAppNotificationSettings(),
    general: getGeneralSettings(),
    waReadMap: getLocalWaReadMap(),
    ...(onboardingTour && onboardingTour.status !== 'pending' ? { onboardingTour } : {})
  };
}

export function applyPreferencesSnapshot(snapshot, userId) {
  if (!snapshot || typeof snapshot !== 'object') return;
  if (snapshot.hotLead && typeof snapshot.hotLead === 'object') {
    saveHotLeadSettings(snapshot.hotLead);
  }
  if (typeof snapshot.reducedAnimations === 'boolean') {
    saveReducedAnimations(snapshot.reducedAnimations);
  }
  if (snapshot.themeMode === 'light' || snapshot.themeMode === 'dark' || snapshot.themeMode === 'system') {
    saveThemeMode(snapshot.themeMode);
  }
  if (snapshot.browserNotifications && typeof snapshot.browserNotifications === 'object') {
    saveBrowserNotificationSettings(snapshot.browserNotifications);
  }
  if (snapshot.appNotifications && typeof snapshot.appNotifications === 'object') {
    saveAppNotificationSettings(snapshot.appNotifications);
  }
  if (snapshot.general && typeof snapshot.general === 'object') {
    saveGeneralSettings(snapshot.general);
  }
  if (snapshot.waReadMap && typeof snapshot.waReadMap === 'object') {
    applyRemoteWaReadMap(snapshot.waReadMap);
  }
  if (userId && snapshot.onboardingTour) {
    mergeRemoteTourState(userId, snapshot.onboardingTour);
  }
}

export function pushUserPreferences(userId) {
  if (!userId || typeof window === 'undefined') return Promise.resolve(false);
  const snapshot = collectLocalPreferences(userId);
  writeLocalUpdatedAt(userId, snapshot.updatedAt);

  syncQueue = syncQueue
    .catch(() => {})
    .then(async () => {
      try {
        const { error } = await supabase
          .from('crm_users')
          .update({ preferences: snapshot })
          .eq('id', userId);
        if (error) {
          warnSyncFailure(error.message || 'update failed');
          return false;
        }
        return true;
      } catch (err) {
        warnSyncFailure(err?.message || String(err));
        return false;
      }
    });

  return syncQueue;
}

/**
 * Pulls the signed-in user's saved preferences and applies them locally when
 * they are newer than this device's last saved copy. Otherwise pushes the
 * local copy up so existing per-device settings seed the profile.
 */
export async function hydrateUserPreferences(userId) {
  if (!userId) return { ok: false, applied: false };
  try {
    const { data, error } = await supabase
      .from('crm_users')
      .select('preferences')
      .eq('id', userId)
      .single();
    if (error) {
      warnSyncFailure(error.message || 'fetch failed');
      return { ok: false, applied: false };
    }

    const remote =
      data?.preferences && typeof data.preferences === 'object' && !Array.isArray(data.preferences)
        ? data.preferences
        : null;

    // Always merge remote tour completion/dismissal monotonically before comparing timestamps or pushing
    if (remote?.onboardingTour) {
      mergeRemoteTourState(userId, remote.onboardingTour);
    }

    const hasRemoteSettings = Boolean(
      remote &&
        (remote.updatedAt ||
          remote.general ||
          remote.hotLead ||
          remote.browserNotifications ||
          remote.appNotifications ||
          remote.themeMode ||
          typeof remote.reducedAnimations === 'boolean' ||
          Boolean(remote.onboardingTour?.status))
    );
    const remoteUpdatedAt = Number(remote?.updatedAt) || 0;
    const localUpdatedAt = readLocalUpdatedAt(userId);

    if (hasRemoteSettings && remoteUpdatedAt > localUpdatedAt) {
      applyPreferencesSnapshot(remote, userId);
      writeLocalUpdatedAt(userId, remoteUpdatedAt);
      if (typeof window !== 'undefined') {
        window.dispatchEvent(new CustomEvent('crm-preferences-hydrated', { detail: remote }));
      }
      return { ok: true, applied: true };
    }

    // Always merge remote waReadMap monotonically even if local prefs are newer
    if (remote?.waReadMap) {
      applyRemoteWaReadMap(remote.waReadMap);
    }

    if (!hasRemoteSettings || remoteUpdatedAt < localUpdatedAt) {
      await pushUserPreferences(userId);
    }
    return { ok: true, applied: false };
  } catch (err) {
    warnSyncFailure(err?.message || String(err));
    return { ok: false, applied: false };
  }
}
