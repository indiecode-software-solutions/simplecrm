const ACTIVITY_TYPE_LABELS = {
  stage_change: 'Stage change',
  assignment: 'Lead reassigned',
  bulk_assignment: 'Bulk reassignment',
  followup_scheduled: 'Follow-up scheduled',
  followup_completed: 'Follow-up completed',
  followup_reopened: 'Follow-up reopened',
  followup_rescheduled: 'Follow-up rescheduled',
  followup_deleted: 'Follow-up removed',
  whatsapp_sent: 'WhatsApp sent',
  email_sent: 'Email sent',
  meeting_scheduled: 'Meeting scheduled',
  lead_created: 'Lead created',
  lead_received: 'Lead received',
  lead_arrival: 'Lead arrived',
  meta_capi_sent: 'Meta CAPI synced',
  note_added: 'Note added',
  call_logged: 'Call logged'
};

export function countLabel(count, singular, plural) {
  const n = Number(count) || 0;
  return `${n} ${n === 1 ? singular : (plural || `${singular}s`)}`;
}

export function formatActivityType(type) {
  const key = String(type || '').toLowerCase();
  if (ACTIVITY_TYPE_LABELS[key]) return ACTIVITY_TYPE_LABELS[key];
  return key
    .replace(/_/g, ' ')
    .replace(/\b\w/g, (ch) => ch.toUpperCase()) || 'Activity';
}

export function formatDateTime(iso, timeZone, includeYear = true) {
  if (!iso) return '—';
  const dt = new Date(iso);
  if (isNaN(dt.getTime())) return '—';
  try {
    return dt.toLocaleString('en-GB', {
      timeZone: timeZone || 'Asia/Kolkata',
      day: '2-digit',
      month: 'short',
      ...(includeYear ? { year: 'numeric' } : {}),
      hour: '2-digit',
      minute: '2-digit',
      hour12: true
    });
  } catch {
    return dt.toLocaleString();
  }
}

export function formatTime(iso, timeZone) {
  if (!iso) return '—';
  const dt = new Date(iso);
  if (isNaN(dt.getTime())) return '—';
  try {
    return dt.toLocaleTimeString('en-GB', {
      timeZone: timeZone || 'Asia/Kolkata',
      hour: '2-digit',
      minute: '2-digit',
      hour12: true
    });
  } catch {
    return dt.toLocaleTimeString();
  }
}

function shortenText(text, max = 60) {
  const clean = String(text || '').replace(/\s+/g, ' ').trim();
  if (!clean) return '';
  if (clean.length <= max) return clean;
  return `${clean.slice(0, max - 1).trimEnd()}…`;
}

export function describeActivity(activity) {
  const type = String(activity.type || '').toLowerCase();
  const details = String(activity.details || '').replace(/\s+/g, ' ').trim();

  if (activity.fromStageLabel || activity.toStageLabel) {
    return `${activity.fromStageLabel || '—'} → ${activity.toStageLabel || '—'}`;
  }

  if (type === 'assignment' || type === 'bulk_assignment') {
    const match = details.match(/assigned(?:\s+\d+\s+leads)?\s+to\s+(.+?)(?:\s+via\s+.+)?$/i);
    const target = activity.assignedTo || match?.[1];
    if (target) return shortenText(`Assigned to ${target}`);
  }

  if (type.startsWith('followup_')) {
    const quoted = details.match(/"([^"]+)"/);
    if (quoted) return shortenText(quoted[1]);
    if (details) return shortenText(details.replace(/^[^:]+:\s*/, ''));
    return '—';
  }

  if (type === 'whatsapp_sent' || type === 'email_sent' || type === 'meta_capi_sent' || type === 'meeting_scheduled') {
    const quoted = details.match(/"([^"]+)"/);
    if (quoted) return shortenText(quoted[1]);
  }

  if (type === 'note_added') {
    const note = details.replace(/^Added note:\s*/i, '').replace(/^"|"$/g, '');
    if (note) return shortenText(note);
  }

  if (details) return shortenText(details.replace(/\s+via AI Co-Pilot$/i, ''));
  if (activity.assignedTo) return shortenText(`Assigned to ${activity.assignedTo}`);
  return '—';
}
