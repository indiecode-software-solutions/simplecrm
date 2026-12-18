const STORAGE_KEY = 'crm_hot_lead_settings';

const DEFAULT_SETTINGS = {
  enabled: true,
  hours: 24
};

export function getHotLeadSettings() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return { ...DEFAULT_SETTINGS };
    const parsed = JSON.parse(raw);
    const hours = Number(parsed?.hours);
    return {
      enabled: parsed?.enabled !== false,
      hours: Number.isFinite(hours) && hours > 0 ? hours : DEFAULT_SETTINGS.hours
    };
  } catch {
    return { ...DEFAULT_SETTINGS };
  }
}

export function saveHotLeadSettings(nextSettings) {
  const hours = Number(nextSettings?.hours);
  const normalized = {
    enabled: nextSettings?.enabled !== false,
    hours: Number.isFinite(hours) && hours > 0 ? hours : DEFAULT_SETTINGS.hours
  };
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(normalized));
  } catch {
    // Ignore storage quota errors
  }
  window.dispatchEvent(new CustomEvent('hotLeadSettingsChanged', { detail: normalized }));
  return normalized;
}
