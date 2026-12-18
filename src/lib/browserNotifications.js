import { Capacitor } from '@capacitor/core';

const STORAGE_KEY = 'crm_browser_notification_settings';
const APP_STORAGE_KEY = 'crm_app_notification_settings';
const SHOWN_WEB_NOTIF_IDS_KEY = 'crm_shown_web_notif_ids';
const inMemoryShownWebIds = new Set();

export const BROWSER_NOTIFICATION_CATEGORIES = [
  {
    key: 'lead_assigned',
    label: 'New Lead Assigned',
    description: 'Alert when a lead is assigned to you'
  },
  {
    key: 'followups',
    label: 'Follow-up Reminders',
    description: 'Alerts for due and missed follow-ups'
  },
  {
    key: 'deal_won',
    label: 'Deal Closed',
    description: 'Team announcements when a deal is won'
  },
  {
    key: 'budget',
    label: 'Ad Budget Alerts',
    description: 'Warnings when ad balance is low or exhausted'
  }
];

const DEFAULT_SETTINGS = {
  enabled: false,
  categories: {
    lead_assigned: true,
    followups: true,
    deal_won: true,
    budget: true
  }
};

const DEFAULT_APP_SETTINGS = {
  enabled: true,
  categories: {
    lead_assigned: true,
    followups: true,
    deal_won: true,
    budget: true
  }
};

export function isBrowserNotificationSupported() {
  return (
    typeof window !== 'undefined' &&
    !Capacitor.isNativePlatform() &&
    'Notification' in window
  );
}

export function getBrowserNotificationPermission() {
  if (!isBrowserNotificationSupported()) return 'unsupported';
  return window.Notification.permission || 'default';
}

function normalizeNotificationSettings(raw, defaults) {
  const cats = raw?.categories || {};
  return {
    enabled: raw?.enabled !== undefined ? Boolean(raw.enabled) : defaults.enabled,
    categories: {
      lead_assigned: cats.lead_assigned !== false,
      followups: cats.followups !== false,
      deal_won: cats.deal_won !== false,
      budget: cats.budget !== false
    }
  };
}

export function getBrowserNotificationSettings() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return normalizeNotificationSettings(null, DEFAULT_SETTINGS);
    return normalizeNotificationSettings(JSON.parse(raw), DEFAULT_SETTINGS);
  } catch {
    return normalizeNotificationSettings(null, DEFAULT_SETTINGS);
  }
}

export function saveBrowserNotificationSettings(nextSettings) {
  const normalized = normalizeNotificationSettings(nextSettings, DEFAULT_SETTINGS);
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(normalized));
  } catch {
    // Ignore storage errors
  }
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent('browserNotificationSettingsChanged', { detail: normalized }));
  }
  return normalized;
}

export function getAppNotificationSettings() {
  try {
    const raw = localStorage.getItem(APP_STORAGE_KEY);
    if (!raw) return normalizeNotificationSettings(null, DEFAULT_APP_SETTINGS);
    return normalizeNotificationSettings(JSON.parse(raw), DEFAULT_APP_SETTINGS);
  } catch {
    return normalizeNotificationSettings(null, DEFAULT_APP_SETTINGS);
  }
}

export function saveAppNotificationSettings(nextSettings) {
  const normalized = normalizeNotificationSettings(nextSettings, DEFAULT_APP_SETTINGS);
  try {
    localStorage.setItem(APP_STORAGE_KEY, JSON.stringify(normalized));
  } catch {
    // Ignore storage errors
  }
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent('appNotificationSettingsChanged', { detail: normalized }));
  }
  return normalized;
}

export async function requestBrowserNotificationPermission() {
  if (!isBrowserNotificationSupported()) return 'unsupported';
  try {
    const result = await window.Notification.requestPermission();
    return result || getBrowserNotificationPermission();
  } catch {
    return getBrowserNotificationPermission();
  }
}

export function mapEventTypeToCategory(eventType = '') {
  const evt = String(eventType || '').toLowerCase();
  if (evt === 'lead_assigned') return 'lead_assigned';
  if (evt.startsWith('followup')) return 'followups';
  if (evt === 'deal_won') return 'deal_won';
  if (evt.startsWith('budget')) return 'budget';
  return null;
}

function wasWebNotifShown(idKey) {
  if (!idKey) return false;
  if (inMemoryShownWebIds.has(idKey)) return true;
  try {
    const raw = JSON.parse(localStorage.getItem(SHOWN_WEB_NOTIF_IDS_KEY) || '[]');
    if (Array.isArray(raw) && raw.includes(idKey)) {
      inMemoryShownWebIds.add(idKey);
      return true;
    }
  } catch {
    // Ignore storage errors
  }
  return false;
}

function markWebNotifShown(idKey) {
  if (!idKey) return;
  inMemoryShownWebIds.add(idKey);
  try {
    const raw = JSON.parse(localStorage.getItem(SHOWN_WEB_NOTIF_IDS_KEY) || '[]');
    const next = [idKey, ...(Array.isArray(raw) ? raw.filter((x) => x !== idKey) : [])].slice(0, 120);
    localStorage.setItem(SHOWN_WEB_NOTIF_IDS_KEY, JSON.stringify(next));
  } catch {
    // Ignore storage errors
  }
}

export function showBrowserNotification({
  idKey,
  title,
  body,
  eventType = 'info',
  extra = {},
  bypassSettings = false
}) {
  if (!isBrowserNotificationSupported()) return null;
  if (getBrowserNotificationPermission() !== 'granted') return null;

  if (!bypassSettings) {
    const settings = getBrowserNotificationSettings();
    if (!settings.enabled) return null;
    const category = mapEventTypeToCategory(eventType);
    if (category && settings.categories[category] === false) return null;
  }

  if (idKey && wasWebNotifShown(idKey)) return null;
  if (idKey) markWebNotifShown(idKey);

  try {
    const notif = new window.Notification(String(title || 'CRM Notification'), {
      body: String(body || ''),
      tag: idKey || undefined
    });

    notif.onclick = () => {
      try {
        window.focus();
        const actionTab =
          extra?.actionTab ||
          extra?.action_tab ||
          (String(eventType || '').startsWith('followup') ? 'followups' : 'leads');
        const leadId = extra?.leadId || extra?.lead_id || null;
        const phone = extra?.phone || extra?.sender_phone || null;
        window.dispatchEvent(
          new CustomEvent('crm-notification-navigate', {
            detail: { actionTab, leadId, phone }
          })
        );
        notif.close();
      } catch {
        // Ignore click handler errors
      }
    };

    return notif;
  } catch (err) {
    console.warn('[BrowserNotifications] Failed to show notification:', err);
    return null;
  }
}
