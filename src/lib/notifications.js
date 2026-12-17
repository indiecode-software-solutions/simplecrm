/**
 * notifications.js - In-app notification center & event bus
 */

import { readTenantCache, writeTenantCache, getActiveCompanyId } from './tenant';
import { supabase } from './supabase';

const STORAGE_KEY = 'simplecrm_notifications';

function mapRemoteRowToNotification(row) {
  if (!row) return null;
  const meta = row.metadata && typeof row.metadata === 'object' ? row.metadata : {};
  return {
    id: row.id,
    eventType: row.event_type || 'info',
    type: row.type || 'info',
    title: row.title || 'Notification',
    message: row.message || '',
    leadId: row.lead_id || meta.lead_id || null,
    pipelineId: row.pipeline_id || meta.pipeline_id || null,
    actionTab: meta.action_tab || (String(row.event_type || '').startsWith('followup') ? 'followups' : 'leads'),
    metadata: meta,
    timestamp: row.created_at || new Date().toISOString(),
    read: Boolean(row.read),
    remote: true
  };
}

export function getStoredNotifications() {
  return readTenantCache(STORAGE_KEY, []);
}

export function saveNotifications(notifications) {
  writeTenantCache(STORAGE_KEY, notifications.slice(0, 50));
}

export function mergeRemoteNotifications(remoteRows = []) {
  const mappedRemote = remoteRows.map(mapRemoteRowToNotification).filter(Boolean);
  const current = getStoredNotifications();
  const remoteMap = new Map(mappedRemote.map((n) => [String(n.id), n]));
  const localOnly = current.filter((n) => !n.remote && !remoteMap.has(String(n.id)));
  const merged = [...mappedRemote, ...localOnly]
    .sort((a, b) => new Date(b.timestamp || 0).getTime() - new Date(a.timestamp || 0).getTime())
    .slice(0, 50);
  saveNotifications(merged);
  window.dispatchEvent(new CustomEvent('crm-notifications-updated', { detail: merged }));
  return merged;
}

export function upsertRemoteNotification(row) {
  const mapped = mapRemoteRowToNotification(row);
  if (!mapped) return null;
  const current = getStoredNotifications();
  const deduped = current.filter((n) => String(n.id) !== String(mapped.id));
  const updated = [mapped, ...deduped].slice(0, 50);
  saveNotifications(updated);
  window.dispatchEvent(
    new CustomEvent('crm-notification-added', {
      detail: { notification: mapped, openDrawer: false }
    })
  );
  return mapped;
}

/**
 * Dispatches a notification to the system and saves it in storage.
 * @param {object} item - { id, type: 'warning'|'info'|'success', title, message, lead, leadId, action }
 */
export function addNotification(item) {
  const current = getStoredNotifications();
  const newNotification = {
    id: item.id || `notif_${Date.now()}_${Math.random().toString(36).substring(2, 7)}`,
    type: item.type || 'info', // 'warning', 'info', 'success', 'error'
    title: item.title || 'Notification',
    message: item.message || '',
    lead: item.lead || null,
    leadId: item.leadId || (item.lead ? item.lead.id : null),
    timestamp: item.timestamp || new Date().toISOString(),
    read: false,
    ...item
  };

  const updated = [newNotification, ...current].slice(0, 50);
  saveNotifications(updated);

  // Dispatch custom browser event for real-time drawer list update (never auto-pop drawer overlay)
  window.dispatchEvent(
    new CustomEvent('crm-notification-added', {
      detail: { notification: newNotification, openDrawer: Boolean(item.openDrawer) }
    })
  );

  return newNotification;
}

export function markAllNotificationsRead(userId = null) {
  const current = getStoredNotifications();
  const updated = current.map((n) => ({ ...n, read: true }));
  saveNotifications(updated);
  window.dispatchEvent(new CustomEvent('crm-notifications-updated', { detail: updated }));

  const companyId = getActiveCompanyId();
  if (companyId && userId) {
    supabase
      .from('user_notifications')
      .update({ read: true })
      .eq('company_id', companyId)
      .eq('user_id', userId)
      .eq('read', false)
      .then(() => {})
      .catch(() => {});
  }
  return updated;
}

export function clearAllNotifications(userId = null) {
  saveNotifications([]);
  window.dispatchEvent(new CustomEvent('crm-notifications-updated', { detail: [] }));

  const companyId = getActiveCompanyId();
  if (companyId && userId) {
    supabase
      .from('user_notifications')
      .delete()
      .eq('company_id', companyId)
      .eq('user_id', userId)
      .then(() => {})
      .catch(() => {});
  }
  return [];
}
