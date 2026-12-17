import { Capacitor, registerPlugin } from '@capacitor/core';
import { LocalNotifications } from '@capacitor/local-notifications';
import { PushNotifications } from '@capacitor/push-notifications';
import { supabase } from './supabase';
import { upsertRemoteNotification } from './notifications';
import { isLeadAssignedToUser } from './permissions';
import { getFollowUpUrgency } from './followups';
import { getActiveCompanyId } from './tenant';

const NativePushBridge = registerPlugin('NativePushBridge');

const FCM_TOKEN_CACHE_KEY = 'crm_push_fcm_token';
const SHOWN_SYSTEM_IDS_KEY = 'crm_shown_system_notif_ids';
const MISSED_DIGEST_DATE_KEY = 'crm_missed_followup_digest_date';

let listenersInitialized = false;
let fcmRegisteredForUser = null;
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
  // Keep within positive 31-bit signed int range avoiding reserved ranges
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
  window.dispatchEvent(
    new CustomEvent('crm-notification-navigate', {
      detail: { actionTab, leadId }
    })
  );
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
  extra = {}
}) {
  if (!isNative()) return;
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

  try {
    await ensureLocalNotificationChannels();

    const localPerm = await LocalNotifications.checkPermissions();
    if (localPerm.display !== 'granted') {
      await LocalNotifications.requestPermissions();
    }

    if (!listenersInitialized) {
      listenersInitialized = true;

      LocalNotifications.addListener('localNotificationActionPerformed', (event) => {
        const extra = event?.notification?.extra || {};
        dispatchNavigationFromData(extra);
      });
    }

    // Check safely on native Android whether google-services.json has been configured.
    // Prevents Capacitor PushNotifications.register() from crashing before Firebase is added.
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
      console.info(
        '[MobileNotifications] google-services.json not configured yet; using Local Notifications & Realtime alerts.'
      );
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
    }
  } catch (err) {
    console.warn('[MobileNotifications] Initialization skipped:', err);
  }
}

/**
 * Schedules on-device reminders for the user's upcoming today follow-ups
 * and emits a daily missed-followup reminder on mobile.
 */
export async function syncFollowUpLocalNotifications(followUps = [], leads = [], user = null) {
  if (!isNative() || !user?.id || !Array.isArray(followUps)) return;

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

    const userNameLower = String(user?.name || '').trim().toLowerCase();
    const now = Date.now();
    const sevenDaysAhead = now + 7 * 24 * 60 * 60 * 1000;
    const toSchedule = [];
    const missedItems = [];
    const todayItems = [];

    for (const item of followUps) {
      if (!item || item.status === 'completed' || !item.due_date) continue;

      const matchedLead = leads.find(
        (l) =>
          (item.lead_id && l.id === item.lead_id) ||
          (item.lead_name && l.name?.toLowerCase() === item.lead_name?.toLowerCase())
      );

      const isOwner =
        (matchedLead && isLeadAssignedToUser(matchedLead, user)) ||
        (item.created_by && userNameLower && item.created_by.trim().toLowerCase() === userNameLower);

      if (!isOwner && user.role !== 'admin') continue;
      if (!isOwner && user.role === 'admin') {
        // Admins still shouldn't get spammed with other reps' individual follow-ups unless unassigned/self
        const assignedStr = String(matchedLead?.assigned_to || '').trim().toLowerCase();
        if (assignedStr && assignedStr !== 'unassigned' && !isLeadAssignedToUser(matchedLead, user)) {
          continue;
        }
      }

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

    // Daily reminder summary for Missed or Today's follow-ups (once per day)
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
        title: missedItems.length > 0 ? 'Follow-ups Need Attention' : "Today's Follow-ups",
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
