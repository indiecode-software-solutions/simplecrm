const STORAGE_KEY = 'crm_general_settings';

export const GENERAL_SETTINGS_DEFAULTS = {
  compactCards: false,
  showCardTimestamps: true,
  hapticsEnabled: true,
  tapSoundsEnabled: true
};

const normalize = (raw) => ({
  compactCards: raw?.compactCards === true,
  showCardTimestamps: raw?.showCardTimestamps !== false,
  hapticsEnabled: raw?.hapticsEnabled !== false,
  tapSoundsEnabled: raw?.tapSoundsEnabled !== false
});

export function getGeneralSettings() {
  if (typeof localStorage === 'undefined') return { ...GENERAL_SETTINGS_DEFAULTS };
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return { ...GENERAL_SETTINGS_DEFAULTS };
    return normalize(JSON.parse(raw));
  } catch {
    return { ...GENERAL_SETTINGS_DEFAULTS };
  }
}

export function saveGeneralSettings(nextSettings) {
  const normalized = normalize(nextSettings);
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(normalized));
  } catch {
    // Ignore storage quota errors
  }
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent('generalSettingsChanged', { detail: normalized }));
  }
  return normalized;
}
