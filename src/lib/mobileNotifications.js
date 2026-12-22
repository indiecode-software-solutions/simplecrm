import { Capacitor, registerPlugin } from '@capacitor/core';
import { App as CapacitorApp } from '@capacitor/app';
import { LocalNotifications } from '@capacitor/local-notifications';
import { PushNotifications } from '@capacitor/push-notifications';
import { supabase } from './supabase';
import { upsertRemoteNotification } from './notifications';
import {
  getAppNotificationSettings,
  mapEventTypeToCategory,
  showBrowserNotification
} from './browserNotifications';
import { isLeadAssignedToUser } from './permissions';
import { getFollowUpUrgency } from './followups';
import { getActiveCompanyId } from './tenant';

const NativePushBridge = registerPlugin('NativePushBridge');

const FCM_TOKEN_CACHE_KEY = 'crm_push_fcm_token';
const SHOWN_SYSTEM_IDS_KEY = 'crm_shown_system_notif_ids';
const MISSED_DIGEST_DATE_KEY = 'crm_missed_followup_digest_date';

let listenersInitialized = false;
let fcmRegisteredForUser = null;
let activeInitUser = null;
const inMemoryShownIds = new Set();

function isNative() {
  return Capacitor.isNativePlatform();
}

function hashStringToInt(str) {
  let hash = 0;
  const s = String(str || '');
  for (let i = 0; i < s.length; i += 1) {
    hash = (hash << 5) - hash + s.charCodeAt(i);
    hash |= 0;
  }
  return (Math.abs(hash) % 100000000) + 10000;
}

function getLocalDateKey(date = new Date()) {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

function wasSystemNotifShown(notifKey) {
  if (!notifKey) return false;
  if (inMemoryShownIds.has(notifKey)) return true;
  try {
    const raw = JSON.parse(localStorage.getItem(SHOWN_SYSTEM_IDS_KEY) || '[]');
    if (Array.isArray(raw) && raw.includes(notifKey)) {
      inMemoryShownIds.add(notifKey);
      return true;
    }
  } catch {
    // ignore storage errors
  }
  return false;
}

function markSystemNotifShown(notifKey) {
  if (!notifKey) return;
  inMemoryShownIds.add(notifKey);
  try {
    const raw = JSON.parse(localStorage.getItem(SHOWN_SYSTEM_IDS_KEY) || '[]');
    const next = [notifKey, ...(Array.isArray(raw) ? raw.filter((x) => x !== notifKey) : [])].slice(0, 120);
    localStorage.setItem(SHOWN_SYSTEM_IDS_KEY, JSON.stringify(next));
  } catch {
    // ignore storage errors
  }
}

export function getChannelIdForEvent(eventType) {
  if (eventType === 'followup_due' || eventType === 'followup_missed') return 'crm_followups';
  if (eventType === 'deal_won') return 'crm_announcements';
  return 'crm_alerts';
}

function dispatchNavigationFromData(data = {}) {
  const actionTab = data.actionTab || data.action_tab || (String(data.eventType || '').startsWith('followup') ? 'followups' : 'leads');
  const leadId = data.leadId || data.lead_id || null;
  const phone = data.phone || data.sender_phone || null;
  window.dispatchEvent(
    new CustomEvent('crm-notification-navigate', {
      detail: { actionTab, leadId, phone }
    })
  );
}

function emitPermissionStatus(status) {
  window.dispatchEvent(
    new CustomEvent('crm-notification-permission-changed', {
      detail: { status }
    })
  );
}

export async function getMobileNotificationPermissionState() {
  if (!isNative()) return 'unsupported';
  try {
    if (Capacitor.getPlatform() === 'android') {
      const [localPerm, osRes] = await Promise.all([
        LocalNotifications.checkPermissions().catch(() => ({ display: 'prompt' })),
        NativePushBridge.areNotificationsEnabled().catch(() => ({ enabled: true }))
      ]);
      if (osRes && osRes.enabled === false) return 'denied';
      if (localPerm?.display === 'granted') return 'granted';
      if (localPerm?.display === 'denied') return 'denied';
      return 'prompt';
    }
    const localPerm = await LocalNotifications.checkPermissions();
    return localPerm?.display || 'prompt';
  } catch {
    return 'prompt';
  }
}

export async function requestOrOpenNotificationSettings(user = activeInitUser) {
  if (!isNative()) return 'unsupported';

  try {
    const current = await getMobileNotificationPermissionState();
    if (current === 'granted') {
      emitPermissionStatus('granted');
      return 'granted';
    }

    if (current === 'prompt' || current === 'prompt-with-rationale') {
      const res = await LocalNotifications.requestPermissions();
      const nextState = await getMobileNotificationPermissionState();
      emitPermissionStatus(nextState);
      if (nextState === 'granted') {
        if (user) await initMobileNotifications(user);
        return 'granted';
      }
      if (res?.display === 'denied' && Capacitor.getPlatform() === 'android') {
        await NativePushBridge.openNotificationSettings();
      }
      return nextState;
    }

    // Permanently denied on Android 13+ or toggled off in system settings:
    // take user straight to this app's Android Notification Settings page.
    if (Capacitor.getPlatform() === 'android') {
      await NativePushBridge.openNotificationSettings();
    }
    return 'denied';
  } catch (err) {
    console.warn('[MobileNotifications] Could not request/open notification settings:', err);
    return 'denied';
  }
}

export async function ensureLocalNotificationChannels() {
  if (!isNative() || Capacitor.getPlatform() !== 'android') return;
  try {
    await LocalNotifications.createChannel({
      id: 'crm_alerts',
      name: 'Lead & Workspace Alerts',
      description: 'New lead assignments and workspace budget alerts',
      importance: 5,
      visibility: 1,
      vibration: true
    });
    await LocalNotifications.createChannel({
      id: 'crm_followups',
      name: 'Follow-up Reminders',
      description: 'Today and missed follow-up reminders',
      importance: 5,
      visibility: 1,
      vibration: true
    });
    await LocalNotifications.createChannel({
      id: 'crm_announcements',
      name: 'Team Wins & Announcements',
      description: 'Deal closed announcements across your team',
      importance: 5,
      visibility: 1,
      vibration: true
    });
  } catch {
    // Safe fallback — MainActivity also creates these channels natively
  }
}

export async function showInstantLocalNotification({
  idKey,
  title,
  body,
  eventType = 'info',
  extra = {},
  bypassSettings = false
}) {
  if (!isNative()) {
    showBrowserNotification({ idKey, title, body, eventType, extra, bypassSettings });
    return;
  }
  if (!bypassSettings) {
    const appSettings = getAppNotificationSettings();
    if (!appSettings.enabled) return;
    const category = mapEventTypeToCategory(eventType);
    if (category && appSettings.categories[category] === false) return;
  }
  if (idKey && wasSystemNotifShown(idKey)) return;

  try {
    const perm = await LocalNotifications.checkPermissions();
    if (perm.display !== 'granted') return;

    await ensureLocalNotificationChannels();
    if (idKey) markSystemNotifShown(idKey);

    await LocalNotifications.schedule({
      notifications: [
        {
          id: hashStringToInt(idKey || `${Date.now()}_${Math.random()}`),
          title: String(title || 'CRM Notification'),
          body: String(body || ''),
          channelId: getChannelIdForEvent(eventType),
          smallIcon: 'ic_launcher',
          isExactNotification: false,
          schedule: { at: new Date(Date.now() + 250) },
          extra: {
            ...extra,
            eventType
          }
        }
      ]
    });
  } catch (err) {
    console.warn('[MobileNotifications] Local notification display failed:', err);
  }
}

async function savePushTokenToBackend(token) {
  if (!token) return;
  try {
    localStorage.setItem(FCM_TOKEN_CACHE_KEY, token);
  } catch {
    // ignore
  }
  try {
    await supabase.functions.invoke('send-push-notification', {
      body: {
        action: 'register_token',
        token,
        platform: Capacitor.getPlatform(),
        device_label: typeof navigator !== 'undefined' ? navigator.userAgent?.slice(0, 120) : 'mobile'
      }
    });
  } catch (err) {
    console.warn('[MobileNotifications] Failed registering push token on backend:', err);
  }
}

export async function unregisterMobilePushToken() {
  try {
    const token = localStorage.getItem(FCM_TOKEN_CACHE_KEY);
    if (!token) return;
    await supabase.functions.invoke('send-push-notification', {
      body: { action: 'unregister_token', token }
    });
    localStorage.removeItem(FCM_TOKEN_CACHE_KEY);
    fcmRegisteredForUser = null;
  } catch {
    // Safe no-op on logout
  }
}

export async function initMobileNotifications(user) {
  if (!isNative() || !user?.id) return;
  activeInitUser = user;

  try {
    await ensureLocalNotificationChannels();

    const localPerm = await LocalNotifications.checkPermissions();
    if (localPerm.display === 'prompt' || localPerm.display === 'prompt-with-rationale') {
      await LocalNotifications.requestPermissions();
    }

    const latestPermState = await getMobileNotificationPermissionState();
    emitPermissionStatus(latestPermState);

    if (!listenersInitialized) {
      listenersInitialized = true;

      LocalNotifications.addListener('localNotificationActionPerformed', (event) => {
        const extra = event?.notification?.extra || {};
        dispatchNavigationFromData(extra);
      });

      // Re-check notification permissions whenever user returns from Android App Settings
      CapacitorApp.addListener('appStateChange', async ({ isActive }) => {
        if (!isActive || !activeInitUser?.id) return;
        const nextStatus = await getMobileNotificationPermissionState();
        emitPermissionStatus(nextStatus);
        if (nextStatus === 'granted' && fcmRegisteredForUser !== activeInitUser.id) {
          await initMobileNotifications(activeInitUser);
        }
      });
    }

    let firebaseConfigured = false;
    if (Capacitor.getPlatform() === 'android') {
      try {
        const res = await NativePushBridge.isFirebaseConfigured();
        firebaseConfigured = Boolean(res?.configured);
      } catch {
        firebaseConfigured = false;
      }
    } else {
      firebaseConfigured = true;
    }

    if (!firebaseConfigured) {
      return;
    }

    if (fcmRegisteredForUser === user.id) return;

    if (!window.__crmPushListenersAttached) {
      window.__crmPushListenersAttached = true;

      PushNotifications.addListener('registration', async (tokenObj) => {
        if (tokenObj?.value) {
          await savePushTokenToBackend(tokenObj.value);
        }
      });

      PushNotifications.addListener('registrationError', (err) => {
        console.warn('[MobileNotifications] FCM registration error:', err);
      });

      PushNotifications.addListener('pushNotificationReceived', async (notif) => {
        const data = notif?.data || {};
        const notifId = data.notificationId || notif?.id;
        upsertRemoteNotification({
          id: notifId,
          event_type: data.eventType || 'info',
          type: data.type || 'info',
          title: notif?.title || 'Notification',
          message: notif?.body || '',
          lead_id: data.leadId || null,
          pipeline_id: data.pipelineId || null,
          metadata: data,
          read: false,
          created_at: new Date().toISOString()
        });

        await showInstantLocalNotification({
          idKey: notifId ? `notif_${notifId}` : undefined,
          title: notif?.title || 'Notification',
          body: notif?.body || '',
          eventType: data.eventType || 'info',
          extra: data
        });
      });

      PushNotifications.addListener('pushNotificationActionPerformed', (action) => {
        const data = action?.notification?.data || {};
        dispatchNavigationFromData(data);
      });
    }

    let pushPerm = await PushNotifications.checkPermissions();
    if (pushPerm.receive === 'prompt') {
      pushPerm = await PushNotifications.requestPermissions();
    }
    if (pushPerm.receive === 'granted') {
      await PushNotifications.register();
      fcmRegisteredForUser = user.id;
      emitPermissionStatus('granted');
    } else {
      const stateAfter = await getMobileNotificationPermissionState();
      emitPermissionStatus(stateAfter);
    }
  } catch (err) {
    console.warn('[MobileNotifications] Initialization skipped:', err);
  }
}

/**
 * Schedules on-device reminders strictly for the logged-in user's own follow-ups
 * (either assigned to them on the linked lead, or created by them on an unassigned lead).
 */
export async function syncFollowUpLocalNotifications(followUps = [], leads = [], user = null) {
  if (!isNative() || !user?.id || !Array.isArray(followUps)) return;
  // Wait until leads have finished loading so we never misclassify an assigned rep's follow-up
  if (followUps.length > 0 && (!Array.isArray(leads) || leads.length === 0)) return;

  try {
    const perm = await LocalNotifications.checkPermissions();
    if (perm.display !== 'granted') return;

    await ensureLocalNotificationChannels();

    // Cancel previously scheduled follow-up local notifications
    const pending = await LocalNotifications.getPending();
    const existingFollowupIds = (pending?.notifications || [])
      .filter((n) => n?.extra?.kind === 'followup_local')
      .map((n) => ({ id: n.id }));

    if (existingFollowupIds.length > 0) {
      await LocalNotifications.cancel({ notifications: existingFollowupIds });
    }

    const appSettings = getAppNotificationSettings();
    if (!appSettings.enabled || appSettings.categories.followups === false) {
      return;
    }

    const userNameLower = String(user?.name || '').trim().toLowerCase();
    const now = Date.now();
    const sevenDaysAhead = now + 7 * 24 * 60 * 60 * 1000;
    const toSchedule = [];
    const missedItems = [];
    const todayItems = [];

    for (const item of followUps) {
      if (!item || item.status === 'completed' || !item.due_date) continue;

      const matchedLead = item.lead_id
        ? leads.find((l) => String(l.id) === String(item.lead_id))
        : item.lead_name
          ? leads.find((l) => l.name?.toLowerCase() === item.lead_name?.toLowerCase())
          : null;

      const leadAssignedRaw = String(matchedLead?.assigned_to || '').trim().toLowerCase();
      const leadHasExplicitAssignee =
        Boolean(leadAssignedRaw) &&
        leadAssignedRaw !== 'unassigned' &&
        leadAssignedRaw !== 'none' &&
        leadAssignedRaw !== 'unassigned pool';

      let isOwnedByCurrentUser = false;
      if (matchedLead && leadHasExplicitAssignee) {
        // Strictly notify only the rep assigned to this lead (even if an admin created it)
        isOwnedByCurrentUser = isLeadAssignedToUser(matchedLead, user);
      } else {
        // Unassigned or standalone follow-up: notify only if created by the current user
        isOwnedByCurrentUser =
          Boolean(item.created_by && userNameLower && item.created_by.trim().toLowerCase() === userNameLower);
      }

      if (!isOwnedByCurrentUser) continue;

      const urgency = getFollowUpUrgency(item.due_date);
      if (urgency === 'overdue') missedItems.push(item);
      if (urgency === 'today') todayItems.push(item);

      const dueMs = new Date(item.due_date).getTime();
      if (!Number.isNaN(dueMs) && dueMs > now + 5000 && dueMs <= sevenDaysAhead) {
        const leadLabel = item.lead_name || matchedLead?.name || 'Lead';
        toSchedule.push({
          id: hashStringToInt(`fu_local_${item.id}`),
          title: 'Follow-up Due Now',
          body: `${item.title || 'Follow-up'} with ${leadLabel}`,
          channelId: 'crm_followups',
          smallIcon: 'ic_launcher',
          isExactNotification: false,
          schedule: { at: new Date(dueMs) },
          extra: {
            kind: 'followup_local',
            actionTab: 'followups',
            leadId: item.lead_id || matchedLead?.id || '',
            followUpId: item.id,
            eventType: 'followup_due'
          }
        });
      }
    }

    if (toSchedule.length > 0) {
      await LocalNotifications.schedule({ notifications: toSchedule.slice(0, 40) });
    }

    // Daily reminder summary strictly for this user's own Missed or Today's follow-ups (once per day)
    const todayKey = getLocalDateKey();
    const digestKey = `${MISSED_DIGEST_DATE_KEY}_${user.id}`;
    const lastDigest = localStorage.getItem(digestKey);
    if (lastDigest !== todayKey && (missedItems.length > 0 || todayItems.length > 0)) {
      localStorage.setItem(digestKey, todayKey);
      const parts = [];
      if (todayItems.length > 0) parts.push(`${todayItems.length} due today`);
      if (missedItems.length > 0) parts.push(`${missedItems.length} missed`);
      await showInstantLocalNotification({
        idKey: `fu_digest_${user.id}_${todayKey}`,
        title: missedItems.length > 0 ? 'Your Follow-ups Need Attention' : "Your Today's Follow-ups",
        body: `You have ${parts.join(' and ')}. Tap to review.`,
        eventType: missedItems.length > 0 ? 'followup_missed' : 'followup_due',
        extra: { actionTab: 'followups' }
      });
    }
  } catch (err) {
    console.warn('[MobileNotifications] Follow-up local schedule failed:', err);
  }
}

export async function notifyAdminsBudgetAlert(budget) {
  if (!budget || (budget.statusBadge !== 'warning' && !budget.isExhausted)) return;
  const companyId = getActiveCompanyId();
  if (!companyId || !budget.accountId) return;

  const statusBadge = budget.isExhausted ? 'exhausted' : 'warning';
  const todayKey = getLocalDateKey();
  const cacheKey = `crm_budget_push_sent_${companyId}_${budget.accountId}_${statusBadge}_${todayKey}`;

  try {
    if (localStorage.getItem(cacheKey) === '1') return;
    localStorage.setItem(cacheKey, '1');
  } catch {
    // ignore storage failures
  }

  try {
    await supabase.functions.invoke('send-push-notification', {
      body: {
        action: 'notify_budget',
        account_id: budget.accountId,
        account_name: budget.name || budget.accountId,
        status_badge: statusBadge,
        remaining_display:
          budget.fundingSourceDisplay ||
          (typeof budget.prepaidBalance === 'number' ? `₹${budget.prepaidBalance}` : '')
      }
    });
  } catch (err) {
    console.warn('[MobileNotifications] Budget push dispatch failed:', err);
  }
}
