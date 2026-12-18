import { supabase } from './supabase';
import { getHotLeadSettings, saveHotLeadSettings } from './hotLeadSettings';
import { getReducedAnimations, saveReducedAnimations } from './motionSettings';
import { getGeneralSettings, saveGeneralSettings } from './generalSettings';
import {
  getAppNotificationSettings,
  getBrowserNotificationSettings,
  saveAppNotificationSettings,
  saveBrowserNotificationSettings
} from './browserNotifications';

const UPDATED_AT_PREFIX = 'crm_preferences_updated_at_';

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

export function collectLocalPreferences() {
  return {
    version: 1,
    updatedAt: Date.now(),
    hotLead: getHotLeadSettings(),
    reducedAnimations: getReducedAnimations(),
    browserNotifications: getBrowserNotificationSettings(),
    appNotifications: getAppNotificationSettings(),
    general: getGeneralSettings()
  };
}

export function applyPreferencesSnapshot(snapshot) {
  if (!snapshot || typeof snapshot !== 'object') return;
  if (snapshot.hotLead && typeof snapshot.hotLead === 'object') {
    saveHotLeadSettings(snapshot.hotLead);
  }
  if (typeof snapshot.reducedAnimations === 'boolean') {
    saveReducedAnimations(snapshot.reducedAnimations);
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
}

export function pushUserPreferences(userId) {
  if (!userId || typeof window === 'undefined') return Promise.resolve(false);
  const snapshot = collectLocalPreferences();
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
  if (!userId) return false;
  try {
    const { data, error } = await supabase
      .from('crm_users')
      .select('preferences')
      .eq('id', userId)
      .single();
    if (error) {
      warnSyncFailure(error.message || 'fetch failed');
      return false;
    }

    const remote =
      data?.preferences && typeof data.preferences === 'object' && !Array.isArray(data.preferences)
        ? data.preferences
        : null;
    const hasRemoteSettings = Boolean(
      remote &&
        (remote.updatedAt ||
          remote.general ||
          remote.hotLead ||
          remote.browserNotifications ||
          remote.appNotifications ||
          typeof remote.reducedAnimations === 'boolean')
    );
    const remoteUpdatedAt = Number(remote?.updatedAt) || 0;
    const localUpdatedAt = readLocalUpdatedAt(userId);

    if (hasRemoteSettings && remoteUpdatedAt > localUpdatedAt) {
      applyPreferencesSnapshot(remote);
      writeLocalUpdatedAt(userId, remoteUpdatedAt);
      if (typeof window !== 'undefined') {
        window.dispatchEvent(new CustomEvent('crm-preferences-hydrated', { detail: remote }));
      }
      return true;
    }

    if (!hasRemoteSettings || remoteUpdatedAt < localUpdatedAt) {
      await pushUserPreferences(userId);
    }
    return false;
  } catch (err) {
    warnSyncFailure(err?.message || String(err));
    return false;
  }
}
