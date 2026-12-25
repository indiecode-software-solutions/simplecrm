import { supabase } from './supabase';
import { recordActivity } from './activities';
import { getActiveCompanyId, readTenantCache, writeTenantCache } from './tenant';
import { archiveFollowUpToRecycleBin } from './recycleBin';

const FOLLOWUPS_STORAGE_KEY = 'crm_lead_followups';

const normalizeDueDateIso = (dueDate) => {
  if (!dueDate) return dueDate;
  if (typeof dueDate === 'string' && /(Z|[+-]\d{2}:\d{2})$/i.test(dueDate.trim())) {
    return dueDate.trim();
  }
  const parsed = new Date(dueDate);
  return isNaN(parsed.getTime()) ? dueDate : parsed.toISOString();
};

export const toLocalDateTimeInput = (dueDateStr) => {
  if (!dueDateStr) return '';
  const d = new Date(dueDateStr);
  if (isNaN(d.getTime())) return '';
  const yyyy = d.getFullYear();
  const mm = String(d.getMonth() + 1).padStart(2, '0');
  const dd = String(d.getDate()).padStart(2, '0');
  const hh = String(d.getHours()).padStart(2, '0');
  const min = String(d.getMinutes()).padStart(2, '0');
  return `${yyyy}-${mm}-${dd}T${hh}:${min}`;
};

/**
 * Read cached follow-ups from localStorage
 */
export const getStoredFollowUps = () => {
  const parsed = readTenantCache(FOLLOWUPS_STORAGE_KEY, []);
  return Array.isArray(parsed) ? parsed : [];
};

/**
 * Fetch all follow-ups from Supabase with fallback to local storage
 */
export const fetchFollowUps = async ({ includeLead = false } = {}) => {
  const local = getStoredFollowUps();
  const companyId = getActiveCompanyId();
  if (!companyId) return local;
  try {
    let data = null;
    let error = null;

    if (includeLead) {
      const joined = await supabase
        .from('follow_ups')
        .select('*, lead:leads(*)')
        .eq('company_id', companyId)
        .order('due_date', { ascending: true });
      if (!joined.error && Array.isArray(joined.data)) {
        data = joined.data;
      } else {
        const plain = await supabase
          .from('follow_ups')
          .select('*')
          .eq('company_id', companyId)
          .order('due_date', { ascending: true });
        data = plain.data;
        error = plain.error;
      }
    } else {
      const plain = await supabase
        .from('follow_ups')
        .select('*')
        .eq('company_id', companyId)
        .order('due_date', { ascending: true });
      data = plain.data;
      error = plain.error;
    }

    if (!error && Array.isArray(data)) {
      const cacheRows = includeLead
        ? data.map(({ lead, ...rest }) => rest)
        : data;
      writeTenantCache(FOLLOWUPS_STORAGE_KEY, cacheRows);
      return data;
    }
  } catch (err) {
    console.warn('Error fetching follow-ups:', err);
  }
  return local;
};

/**
 * Save / Create a new Follow-up
 */
export const createFollowUp = async ({
  leadId,
  leadName,
  leadPhone,
  leadEmail,
  title,
  description,
  dueDate,
  userName
}) => {
  const isoDueDate = normalizeDueDateIso(dueDate);
  let newFollowUp = {
    id: `fu-${Date.now()}-${Math.random().toString(36).substr(2, 6)}`,
    lead_id: leadId || null,
    lead_name: leadName || 'Unnamed Lead',
    lead_phone: leadPhone || '',
    lead_email: leadEmail || '',
    title: title.trim(),
    description: (description || '').trim(),
    due_date: isoDueDate,
    status: 'pending', // 'pending' | 'completed'
    created_at: new Date().toISOString(),
    created_by: userName || 'Admin'
  };

  // 1. Optimistic update to localStorage
  try {
    const current = getStoredFollowUps();
    const updated = [newFollowUp, ...current.filter((f) => f.id !== newFollowUp.id)];
    writeTenantCache(FOLLOWUPS_STORAGE_KEY, updated);
  } catch (e) {
    console.warn('Error caching follow-up:', e);
  }

  // 2. Broadcast local event
  window.dispatchEvent(new CustomEvent('crm-followups-updated', { detail: newFollowUp }));

  // 3. Record in Activity Log
  try {
    recordActivity({
      type: 'followup_scheduled',
      leadId,
      leadName,
      userName,
      details: `Scheduled follow-up: "${newFollowUp.title}" for ${new Date(dueDate).toLocaleString()}`
    });
  } catch (e) { }

  // 4. Save to Supabase and update local cache with database row
  try {
    const companyId = getActiveCompanyId();
    if (!companyId) return newFollowUp;
    const payload = {
      company_id: companyId,
      title: newFollowUp.title,
      description: newFollowUp.description,
      due_date: newFollowUp.due_date,
      status: newFollowUp.status,
      created_by: newFollowUp.created_by,
      lead_name: newFollowUp.lead_name,
      lead_phone: newFollowUp.lead_phone,
      lead_email: newFollowUp.lead_email
    };
    if (leadId && /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(leadId)) {
      payload.lead_id = leadId;
    }
    const tempId = newFollowUp.id;
    const { data, error } = await supabase.from('follow_ups').insert([payload]).select().single();
    if (data && !error) {
      newFollowUp = data;
      const current = getStoredFollowUps();
      const filtered = current.filter((f) => f.id !== tempId && f.id !== data.id);
      const updated = [data, ...filtered];
      writeTenantCache(FOLLOWUPS_STORAGE_KEY, updated);
      window.dispatchEvent(new CustomEvent('crm-followups-updated', { detail: data }));
    } else if (error) {
      console.warn('Supabase follow-up insert error:', error.message);
    }
  } catch (err) {
    console.warn('Error saving follow-up to Supabase:', err);
  }

  return newFollowUp;
};

/**
 * Mark a follow-up as completed
 */
export const completeFollowUp = async (id, userName) => {
  const current = getStoredFollowUps();
  const target = current.find((f) => f.id === id);
  const updated = current.map((f) =>
    f.id === id ? { ...f, status: 'completed', completed_at: new Date().toISOString() } : f
  );
  writeTenantCache(FOLLOWUPS_STORAGE_KEY, updated);
  window.dispatchEvent(new CustomEvent('crm-followups-updated', { detail: { id, status: 'completed' } }));

  if (target) {
    recordActivity({
      type: 'followup_completed',
      leadId: target.lead_id,
      leadName: target.lead_name,
      userName,
      details: `Completed follow-up: "${target.title}"`
    });
  }

  try {
    const companyId = getActiveCompanyId();
    if (companyId && id && /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(id)) {
      await supabase.from('follow_ups').update({ status: 'completed', completed_at: new Date().toISOString() }).eq('id', id).eq('company_id', companyId);
    }
  } catch (e) { }

  return updated;
};

/**
 * Reopen / Mark a follow-up as pending
 */
export const reopenFollowUp = async (id, userName) => {
  const current = getStoredFollowUps();
  const target = current.find((f) => f.id === id);
  const updated = current.map((f) =>
    f.id === id ? { ...f, status: 'pending', completed_at: null } : f
  );
  writeTenantCache(FOLLOWUPS_STORAGE_KEY, updated);
  window.dispatchEvent(new CustomEvent('crm-followups-updated', { detail: { id, status: 'pending' } }));

  if (target) {
    recordActivity({
      type: 'followup_reopened',
      leadId: target.lead_id,
      leadName: target.lead_name,
      userName,
      details: `Reopened follow-up: "${target.title}"`
    });
  }

  try {
    const companyId = getActiveCompanyId();
    if (companyId && id && /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(id)) {
      await supabase.from('follow_ups').update({ status: 'pending', completed_at: null }).eq('id', id).eq('company_id', companyId);
    }
  } catch (e) { }

  return updated;
};

/**
 * Reschedule a follow-up to a new due date/time
 */
export const rescheduleFollowUp = async (id, newDueDate, userName) => {
  if (!id || !newDueDate) return getStoredFollowUps();
  const isoDue = normalizeDueDateIso(newDueDate);
  const current = getStoredFollowUps();
  const target = current.find((f) => f.id === id);
  const updated = current.map((f) =>
    f.id === id ? { ...f, due_date: isoDue } : f
  );
  writeTenantCache(FOLLOWUPS_STORAGE_KEY, updated);
  window.dispatchEvent(
    new CustomEvent('crm-followups-updated', { detail: { id, due_date: isoDue, rescheduled: true } })
  );

  if (target) {
    try {
      recordActivity({
        type: 'followup_rescheduled',
        leadId: target.lead_id,
        leadName: target.lead_name,
        userName,
        details: `Rescheduled follow-up "${target.title}" to ${new Date(isoDue).toLocaleString()}`
      });
    } catch (e) { }
  }

  try {
    const companyId = getActiveCompanyId();
    if (companyId && /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(id)) {
      await supabase
        .from('follow_ups')
        .update({ due_date: isoDue })
        .eq('id', id)
        .eq('company_id', companyId);
    }
  } catch (e) {
    console.warn('Error rescheduling follow-up in Supabase:', e);
  }

  return updated;
};

/**
 * Helper to check follow-up urgency ('overdue' | 'today' | 'upcoming')
 * Moves immediately to 'overdue' once due_date passes current time.
 */
export const getFollowUpUrgency = (dueDateStr) => {
  if (!dueDateStr) return 'upcoming';
  const due = new Date(dueDateStr);
  if (isNaN(due.getTime())) return 'upcoming';

  const now = new Date();
  if (due < now) {
    return 'overdue';
  }

  if (
    due.getDate() === now.getDate() &&
    due.getMonth() === now.getMonth() &&
    due.getFullYear() === now.getFullYear()
  ) {
    return 'today';
  }

  return 'upcoming';
};

/**
 * Compact elapsed lateness badge text (e.g. 'Just missed', '45m late', '2h late', '3d late')
 */
export const formatFollowUpLateLabel = (dueDateStr) => {
  if (!dueDateStr) return '';
  const due = new Date(dueDateStr);
  if (isNaN(due.getTime())) return '';
  const diffMs = Date.now() - due.getTime();
  if (diffMs <= 0) return '';
  const mins = Math.floor(diffMs / 60000);
  if (mins <= 1) return 'Just missed';
  if (mins < 60) return `${mins}m late`;
  const hours = Math.floor(mins / 60);
  if (hours < 24) return `${hours}h late`;
  const days = Math.floor(hours / 24);
  return `${days}d late`;
};

/**
 * Format follow-up date for display
 */
export const formatFollowUpTime = (dueDateStr, { omitToday = false } = {}) => {
  if (!dueDateStr) return '';
  const due = new Date(dueDateStr);
  if (isNaN(due.getTime())) return dueDateStr;

  const now = new Date();
  const timeStr = due.toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit', hour12: true });

  const isToday =
    due.getDate() === now.getDate() &&
    due.getMonth() === now.getMonth() &&
    due.getFullYear() === now.getFullYear();

  if (isToday) {
    return omitToday ? timeStr : `Today, ${timeStr}`;
  }

  const tomorrow = new Date(now);
  tomorrow.setDate(now.getDate() + 1);
  const isTomorrow =
    due.getDate() === tomorrow.getDate() &&
    due.getMonth() === tomorrow.getMonth() &&
    due.getFullYear() === tomorrow.getFullYear();

  if (isTomorrow) {
    return `Tomorrow, ${timeStr}`;
  }

  const yesterday = new Date(now);
  yesterday.setDate(now.getDate() - 1);
  const isYesterday =
    due.getDate() === yesterday.getDate() &&
    due.getMonth() === yesterday.getMonth() &&
    due.getFullYear() === yesterday.getFullYear();

  if (isYesterday) {
    return `Yesterday, ${timeStr}`;
  }

  const dateStr = due.toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
  return `${dateStr}, ${timeStr}`;
};

/**
 * Delete / Cancel a follow-up
 */
export const deleteFollowUp = async (id, userName, currentUser = null) => {
  if (!id) return [];

  const current = getStoredFollowUps();
  const target = current.find((f) => f.id === id);

  // 1. Archive to Recycle Bin and delete from Supabase FIRST
  try {
    const companyId = getActiveCompanyId();
    if (companyId) {
      await archiveFollowUpToRecycleBin({
        followUp: target || { id },
        companyId,
        currentUser: currentUser || { name: userName }
      });
      if (id && /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(id)) {
        await supabase.from('follow_ups').delete().eq('id', id).eq('company_id', companyId);
      } else if (target) {
        if (target.lead_id && /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(target.lead_id)) {
          await supabase.from('follow_ups').delete().eq('lead_id', target.lead_id).eq('title', target.title).eq('company_id', companyId);
        } else if (target.lead_name) {
          await supabase.from('follow_ups').delete().eq('lead_name', target.lead_name).eq('title', target.title).eq('company_id', companyId);
        }
      }
    }
  } catch (e) {
    console.warn('Error deleting follow-up from Supabase:', e);
  }

  // 2. Remove from local storage (by id and matching title/lead)
  const updated = current.filter((f) => {
    if (f.id === id) return false;
    if (target && target.title && f.title === target.title && (
      (target.lead_id && f.lead_id === target.lead_id) ||
      (target.lead_name && f.lead_name === target.lead_name)
    )) {
      return false;
    }
    return true;
  });
  writeTenantCache(FOLLOWUPS_STORAGE_KEY, updated);

  // 3. Record in Activity Log
  if (target) {
    try {
      recordActivity({
        type: 'followup_deleted',
        leadId: target.lead_id,
        leadName: target.lead_name,
        userName,
        details: `Removed follow-up: "${target.title}"`
      });
    } catch (e) { }
  }

  // 4. Broadcast event ONLY AFTER Supabase deletion completes
  window.dispatchEvent(new CustomEvent('crm-followups-updated', { detail: { id, deleted: true } }));

  return updated;
};

