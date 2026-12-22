import { supabase } from './supabase';
import { getLeadScope, getWorkReportsScope, isUserAssignedToPipeline } from './permissions';

const DEFAULT_TIMEZONE = 'Asia/Kolkata';

// Work reports only count real actions performed on leads — stage moves,
// assignments, follow-ups, notes, calls, and meetings. Automated/system
// events (email/WhatsApp/Meta sends or failures, lead creation, form
// resubmissions, imports, deletions) are excluded.
const REPORTABLE_ACTIVITY_TYPES = new Set([
  'stage_change',
  'assignment',
  'bulk_assignment',
  'followup_scheduled',
  'followup_completed',
  'followup_reopened',
  'followup_rescheduled',
  'followup_deleted',
  'meeting_scheduled',
  'note_added',
  'call_logged'
]);

export const WORK_REPORT_TYPES = [
  { value: 'daily_basic', label: 'Daily · Basic', title: 'DAILY WORK REPORT', granularity: 'daily', mode: 'basic' },
  { value: 'daily_detailed', label: 'Daily · Detailed', title: 'DAILY DETAILED WORK REPORT', granularity: 'daily', mode: 'detailed' },
  { value: 'weekly_basic', label: 'Weekly · Basic', title: 'WEEKLY WORK REPORT', granularity: 'weekly', mode: 'basic' },
  { value: 'weekly_detailed', label: 'Weekly · Detailed', title: 'WEEKLY DETAILED WORK REPORT', granularity: 'weekly', mode: 'detailed' },
  { value: 'monthly_basic', label: 'Monthly · Basic', title: 'MONTHLY WORK REPORT', granularity: 'monthly', mode: 'basic' },
  { value: 'monthly_detailed', label: 'Monthly · Detailed', title: 'MONTHLY DETAILED WORK REPORT', granularity: 'monthly', mode: 'detailed' },
  { value: 'weekly_performance', label: 'Weekly · Employee Performance', title: 'WEEKLY EMPLOYEE PERFORMANCE REPORT', granularity: 'weekly', mode: 'performance' },
  { value: 'monthly_performance', label: 'Monthly · Employee Performance', title: 'MONTHLY EMPLOYEE PERFORMANCE REPORT', granularity: 'monthly', mode: 'performance' }
];

export function getReportTypeMeta(reportType) {
  return WORK_REPORT_TYPES.find((item) => item.value === reportType) || WORK_REPORT_TYPES[0];
}

function safeTimeZone(tz) {
  const value = String(tz || '').trim();
  if (!value) return DEFAULT_TIMEZONE;
  try {
    new Intl.DateTimeFormat('en-US', { timeZone: value }).format(new Date());
    return value;
  } catch {
    return DEFAULT_TIMEZONE;
  }
}

export function getDateStrInTimeZone(date, timeZone) {
  const tz = safeTimeZone(timeZone);
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: tz,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit'
  }).format(date);
}

function getTimeZoneOffsetMs(date, timeZone) {
  const tz = safeTimeZone(timeZone);
  const dtf = new Intl.DateTimeFormat('en-US', {
    timeZone: tz,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hour12: false
  });
  const parts = {};
  for (const part of dtf.formatToParts(date)) {
    if (part.type !== 'literal') parts[part.type] = part.value;
  }
  const hour = parts.hour === '24' ? 0 : Number(parts.hour);
  const asUtc = Date.UTC(
    Number(parts.year),
    Number(parts.month) - 1,
    Number(parts.day),
    hour,
    Number(parts.minute),
    Number(parts.second)
  );
  const truncated = Math.floor(date.getTime() / 1000) * 1000;
  return asUtc - truncated;
}

export function getZonedDayRangeUtc(dateStr, timeZone) {
  const [y, m, d] = String(dateStr).split('-').map(Number);
  const wallStartUtc = Date.UTC(y, m - 1, d, 0, 0, 0);
  let startMs = wallStartUtc - getTimeZoneOffsetMs(new Date(wallStartUtc), timeZone);
  startMs = wallStartUtc - getTimeZoneOffsetMs(new Date(startMs), timeZone);

  const wallNextUtc = Date.UTC(y, m - 1, d + 1, 0, 0, 0);
  let nextStartMs = wallNextUtc - getTimeZoneOffsetMs(new Date(wallNextUtc), timeZone);
  nextStartMs = wallNextUtc - getTimeZoneOffsetMs(new Date(nextStartMs), timeZone);

  return {
    startIso: new Date(startMs).toISOString(),
    endIso: new Date(nextStartMs - 1).toISOString(),
    nextStartIso: new Date(nextStartMs).toISOString()
  };
}

function parseYmd(dateStr) {
  const [y, m, d] = String(dateStr).split('-').map(Number);
  return { y, m, d };
}

function formatUtcYmd(date) {
  const y = date.getUTCFullYear();
  const m = String(date.getUTCMonth() + 1).padStart(2, '0');
  const d = String(date.getUTCDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function addDaysYmd(dateStr, delta) {
  const { y, m, d } = parseYmd(dateStr);
  return formatUtcYmd(new Date(Date.UTC(y, m - 1, d + delta)));
}

export function addMonthsYmd(dateStr, delta) {
  const { y, m, d } = parseYmd(dateStr);
  const target = new Date(Date.UTC(y, m - 1 + delta, 1));
  const maxDay = new Date(Date.UTC(target.getUTCFullYear(), target.getUTCMonth() + 1, 0)).getUTCDate();
  target.setUTCDate(Math.min(d, maxDay));
  return formatUtcYmd(target);
}

function getWeekRange(dateStr) {
  const { y, m, d } = parseYmd(dateStr);
  const dt = new Date(Date.UTC(y, m - 1, d));
  const dow = dt.getUTCDay(); // Sunday = 0
  const offsetFromMonday = (dow + 6) % 7;
  const startDate = addDaysYmd(dateStr, -offsetFromMonday);
  const endDate = addDaysYmd(startDate, 6);
  return { startDate, endDate };
}

function getMonthRange(dateStr) {
  const { y, m } = parseYmd(dateStr);
  const startDate = `${y}-${String(m).padStart(2, '0')}-01`;
  const lastDay = new Date(Date.UTC(y, m, 0)).getUTCDate();
  const endDate = `${y}-${String(m).padStart(2, '0')}-${String(lastDay).padStart(2, '0')}`;
  return { startDate, endDate };
}

function formatShortYmd(dateStr) {
  const { y, m, d } = parseYmd(dateStr);
  return new Date(Date.UTC(y, m - 1, d)).toLocaleDateString('en-US', {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
    timeZone: 'UTC'
  });
}

function getPeriodInfo(granularity, dateStr) {
  if (granularity === 'weekly') {
    const range = getWeekRange(dateStr);
    return {
      ...range,
      label: `${formatShortYmd(range.startDate)} – ${formatShortYmd(range.endDate)}`
    };
  }
  if (granularity === 'monthly') {
    const range = getMonthRange(dateStr);
    const { y, m } = parseYmd(dateStr);
    const label = new Date(Date.UTC(y, m - 1, 1)).toLocaleDateString('en-US', {
      month: 'long',
      year: 'numeric',
      timeZone: 'UTC'
    });
    return { ...range, label };
  }
  return { startDate: dateStr, endDate: dateStr, label: formatShortYmd(dateStr) };
}

function identityMatches(value, user) {
  if (!value || !user) return false;
  const assigned = String(value).toLowerCase().trim();
  if (!assigned || assigned === 'unassigned' || assigned === 'none') return false;

  const userName = String(user.name || '').toLowerCase().trim();
  const userFirst = userName.split(/\s+/)[0] || '';
  const userEmail = String(user.email || '').toLowerCase().trim();
  const userId = String(user.id || '').toLowerCase().trim();

  return (
    assigned === userName ||
    (userFirst && assigned === userFirst) ||
    (userEmail && assigned === userEmail) ||
    (userId && assigned === userId)
  );
}

function activityMatchesUser(activity, user) {
  if (!activity || !user) return false;
  const actor = String(activity.user_name || '').trim();
  if (actor) return identityMatches(actor, user);
  return identityMatches(activity.assigned_to, user);
}

function followUpMatchesUser(followUp, user, leadsById) {
  if (!followUp || !user) return false;
  if (identityMatches(followUp.created_by, user)) return true;
  if (followUp.lead_id) {
    const lead = leadsById.get(followUp.lead_id);
    if (lead && identityMatches(lead.assigned_to, user)) return true;
  }
  return false;
}

function isColdPipeline(p) {
  return (
    Boolean(p?.is_cold) ||
    p?.pipeline_type === 'cold' ||
    p?.type === 'cold' ||
    /cold|discovery/i.test(String(p?.name || ''))
  );
}

function getStageOutcome(stageRaw, stageLabel, wonStageSet, lostStageSet) {
  const raw = String(stageRaw || '').toLowerCase().trim();
  const label = String(stageLabel || '').toLowerCase().trim();
  if (wonStageSet.has(raw) || wonStageSet.has(label)) return 'won';
  if (lostStageSet.has(raw) || lostStageSet.has(label)) return 'lost';
  if (/(won|onboarded|converted|partner onboarded)/i.test(label)) return 'won';
  if (/(lost|not interested|disqualified|rejected)/i.test(label)) return 'lost';
  return 'active';
}

function countBy(list, keyFn) {
  const counts = {};
  for (const item of list) {
    const key = keyFn(item) || 'other';
    counts[key] = (counts[key] || 0) + 1;
  }
  return counts;
}

async function fetchAllPages(buildPageQuery, pageSize = 1000, maxRows = 50000) {
  const rows = [];
  for (let from = 0; from < maxRows; from += pageSize) {
    const { data, error } = await buildPageQuery().range(from, from + pageSize - 1);
    if (error) return { data: null, error };
    if (!Array.isArray(data) || data.length === 0) break;
    rows.push(...data);
    if (data.length < pageSize) break;
  }
  return { data: rows, error: null };
}

export async function fetchWorkReportData(currentUser, { reportType = 'daily_basic', dateStr, targetUserId = 'all' } = {}) {
  const userId = currentUser?.id;
  const companyId = currentUser?.company_id || currentUser?.companyId;
  if (!userId || !companyId) return null;
  if (!dateStr) return null;

  const meta = getReportTypeMeta(reportType);
  const isAdmin = currentUser?.role === 'admin';
  const canViewAllReports = isAdmin || getWorkReportsScope(currentUser) === 'all';
  const period = getPeriodInfo(meta.granularity, dateStr);
  const now = new Date();
  const nowIso = now.toISOString();
  const twentyFourHoursAgoIso = new Date(now.getTime() - 24 * 60 * 60 * 1000).toISOString();

  // Load the user directory first so the period range uses the reporting user's
  // current profile timezone (crm_users is the source of truth).
  const [leadsRes, followUpsRes, pipelinesRes, usersRes] = await Promise.all([
    fetchAllPages(() =>
      supabase
        .from('leads')
        .select('id, name, phone, email, city, stage, pipeline_id, assigned_to, form_name, created_at')
        .eq('company_id', companyId)
        .order('created_at', { ascending: false })
        .order('id', { ascending: true })
    ),
    fetchAllPages(() =>
      supabase
        .from('follow_ups')
        .select('*')
        .eq('company_id', companyId)
        .order('due_date', { ascending: true })
        .order('id', { ascending: true })
    ),
    supabase.from('pipelines').select('*').eq('company_id', companyId),
    canViewAllReports
      ? supabase
          .from('crm_users')
          .select('id, name, email, role, permissions, timezone')
          .eq('company_id', companyId)
          .order('name', { ascending: true })
      : supabase
          .from('crm_users')
          .select('id, name, email, role, permissions, timezone')
          .eq('company_id', companyId)
          .eq('id', userId)
          .maybeSingle()
  ]);

  const firstError = leadsRes.error || followUpsRes.error || pipelinesRes.error || usersRes.error;
  if (firstError) {
    throw new Error(firstError.message || 'Failed to load report data.');
  }

  const allLeads = leadsRes.data || [];
  const allFollowUps = followUpsRes.data || [];
  const allPipelines = pipelinesRes.data || [];
  const fetchedUsers = Array.isArray(usersRes.data)
    ? usersRes.data
    : usersRes.data
      ? [usersRes.data]
      : [];
  const teamMembers = canViewAllReports ? fetchedUsers : [fetchedUsers[0] || currentUser];
  const selfUser = fetchedUsers.find((u) => String(u.id) === String(userId)) || currentUser;
  const timeZone = safeTimeZone(selfUser?.timezone || currentUser?.timezone);

  const scopeAll = canViewAllReports && (!targetUserId || targetUserId === 'all');
  let targetUser = null;
  if (!scopeAll) {
    targetUser = canViewAllReports
      ? teamMembers.find((u) => String(u.id) === String(targetUserId))
      : selfUser;
    if (!targetUser) {
      throw new Error('Selected team member was not found.');
    }
  }

  const effectiveUser = targetUser || selfUser;
  const startOfRangeIso = getZonedDayRangeUtc(period.startDate, timeZone).startIso;
  const endOfRangeIso = getZonedDayRangeUtc(period.endDate, timeZone).endIso;

  const activitiesRes = await fetchAllPages(() =>
    supabase
      .from('lead_activities')
      .select('id, created_at, lead_id, lead_name, type, from_stage, to_stage, assigned_to, user_name, details')
      .eq('company_id', companyId)
      .gte('created_at', startOfRangeIso)
      .lte('created_at', endOfRangeIso)
      .order('created_at', { ascending: false })
      .order('id', { ascending: true })
  );

  if (activitiesRes.error) {
    throw new Error(activitiesRes.error.message || 'Failed to load report activities.');
  }
  const periodActivities = activitiesRes.data || [];

  const seesAllPipelines = effectiveUser?.role === 'admin' || getLeadScope(effectiveUser) === 'all';
  const activePipelines = allPipelines.filter((p) => {
    if (isColdPipeline(p)) return false;
    if (seesAllPipelines) return true;
    return isUserAssignedToPipeline(p, effectiveUser, allLeads, []);
  });
  const activePipelineIds = new Set(activePipelines.map((p) => String(p.id)));
  const coldPipelineIds = new Set(allPipelines.filter(isColdPipeline).map((p) => String(p.id)));

  const filteredLeads = allLeads.filter((l) => {
    if (l.is_cold) return false;
    const pid = l.pipeline_id ? String(l.pipeline_id) : null;
    if (pid && coldPipelineIds.has(pid)) return false;
    if (pid && activePipelineIds.size > 0 && !activePipelineIds.has(pid)) return false;
    return true;
  });

  const leadsById = new Map(filteredLeads.map((l) => [l.id, l]));
  const activeLeadIds = new Set(filteredLeads.map((l) => String(l.id)));

  const stageNameMap = {};
  for (const p of activePipelines) {
    const stagesArr = Array.isArray(p.stages) ? p.stages : [];
    for (const s of stagesArr) {
      const stageLabel = s?.name || s?.title || s?.label;
      if (s?.id && stageLabel) stageNameMap[String(s.id)] = String(stageLabel);
    }
  }
  const pipelineNameMap = {};
  for (const p of activePipelines) {
    pipelineNameMap[String(p.id)] = p.name || 'Pipeline';
  }

  const filteredActivities = periodActivities.filter(
    (a) => !a.lead_id || activeLeadIds.has(String(a.lead_id))
  );
  const filteredFollowUps = allFollowUps.filter(
    (f) => !f.lead_id || activeLeadIds.has(String(f.lead_id))
  );

  const scopedLeads = scopeAll
    ? filteredLeads
    : filteredLeads.filter((l) => identityMatches(l.assigned_to, targetUser));
  const reportableActivities = filteredActivities.filter((a) => {
    const type = String(a.type || '').toLowerCase();
    const userName = String(a.user_name || '').trim().toLowerCase();
    if (userName === 'automation' || userName === 'website form interceptor') return false;
    return REPORTABLE_ACTIVITY_TYPES.has(type);
  });
  const scopedActivities = scopeAll
    ? reportableActivities
    : reportableActivities.filter((a) => activityMatchesUser(a, targetUser));
  const scopedFollowUps = scopeAll
    ? filteredFollowUps
    : filteredFollowUps.filter((f) => followUpMatchesUser(f, targetUser, leadsById));

  const resolveStage = (stage) => stageNameMap[String(stage)] || stage || '—';

  const isUntouchedLead = (l) => {
    if (!l?.created_at || l.created_at > twentyFourHoursAgoIso) return false;
    const label = stageNameMap[String(l.stage)] || l.stage || '';
    return /new|entry|lead/i.test(String(label));
  };

  // Stage outcomes for won/lost counts
  const wonStageSet = new Set();
  const lostStageSet = new Set();
  for (const p of activePipelines) {
    for (const s of Array.isArray(p.stages) ? p.stages : []) {
      const id = String(s?.id || '').toLowerCase().trim();
      const label = String(s?.name || s?.title || s?.label || '').toLowerCase().trim();
      if (s?.is_won || /(won|onboarded|converted|partner onboarded)/i.test(label)) {
        if (id) wonStageSet.add(id);
        if (label) wonStageSet.add(label);
      }
      if (s?.is_lost || /(lost|not interested|disqualified|rejected)/i.test(label)) {
        if (id) lostStageSet.add(id);
        if (label) lostStageSet.add(label);
      }
    }
  }

  const newLeadsInRange = scopedLeads
    .filter((l) => l.created_at && l.created_at >= startOfRangeIso && l.created_at <= endOfRangeIso)
    .sort((a, b) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime());

  const untouchedCount = scopedLeads.filter(isUntouchedLead).length;

  const pipelineBreakdowns = activePipelines.map((p) => {
    const pLeads = scopedLeads.filter((l) => String(l.pipeline_id) === String(p.id));
    const counts = {};
    for (const l of pLeads) {
      const label = resolveStage(l.stage || 'Unstaged');
      counts[label] = (counts[label] || 0) + 1;
    }
    return {
      id: p.id,
      name: p.name || 'Pipeline',
      total: pLeads.length,
      stages: Object.entries(counts).sort((a, b) => b[1] - a[1])
    };
  }).sort((a, b) => b.total - a.total || a.name.localeCompare(b.name));

  const completedFollowUps = scopedFollowUps
    .filter((f) => f.status === 'completed' && f.completed_at && f.completed_at >= startOfRangeIso && f.completed_at <= endOfRangeIso)
    .sort((a, b) => new Date(b.completed_at).getTime() - new Date(a.completed_at).getTime());

  const pendingFollowUps = scopedFollowUps.filter((f) => f.status !== 'completed');
  const overdueFollowUps = pendingFollowUps
    .filter((f) => f.due_date && f.due_date < nowIso && f.due_date <= endOfRangeIso)
    .sort((a, b) => new Date(a.due_date).getTime() - new Date(b.due_date).getTime());
  const dueInRangeFollowUps = scopedFollowUps
    .filter((f) => f.due_date && f.due_date >= startOfRangeIso && f.due_date <= endOfRangeIso)
    .sort((a, b) => new Date(a.due_date).getTime() - new Date(b.due_date).getTime());
  const pendingDueInRange = dueInRangeFollowUps.filter((f) => f.status !== 'completed');

  const priorityMap = new Map();
  [...overdueFollowUps, ...pendingDueInRange].forEach((f) => priorityMap.set(f.id, f));
  const priorityFollowUps = Array.from(priorityMap.values()).sort(
    (a, b) => new Date(a.due_date || 0).getTime() - new Date(b.due_date || 0).getTime()
  );

  const activityTypeCounts = countBy(scopedActivities, (a) => a.type || 'activity');
  const activityBreakdown = Object.entries(activityTypeCounts)
    .map(([type, count]) => ({ type, count }))
    .sort((a, b) => b.count - a.count);

  const newLeadsList = newLeadsInRange.map((l) => ({
    id: l.id,
    name: l.name || 'Unnamed Lead',
    phone: l.phone || '',
    email: l.email || '',
    city: l.city || '',
    stage: l.stage || '',
    stageLabel: resolveStage(l.stage),
    pipelineId: l.pipeline_id,
    pipelineName: pipelineNameMap[String(l.pipeline_id)] || '—',
    assignedTo: l.assigned_to || 'Unassigned',
    source: l.form_name || '',
    createdAt: l.created_at
  }));

  const activitiesList = scopedActivities.map((a) => ({
    id: a.id,
    createdAt: a.created_at,
    userName: a.user_name || a.assigned_to || 'System',
    type: a.type || 'activity',
    leadId: a.lead_id,
    leadName: a.lead_name || '—',
    fromStageLabel: a.from_stage ? resolveStage(a.from_stage) : '',
    toStageLabel: a.to_stage ? resolveStage(a.to_stage) : '',
    details: a.details || '',
    assignedTo: a.assigned_to || ''
  }));

  const followUpDetailList = scopedFollowUps.map((f) => ({
    id: f.id,
    leadId: f.lead_id,
    leadName: f.lead_name || leadsById.get(f.lead_id)?.name || '—',
    title: f.title || 'Follow-up',
    description: f.description || '',
    dueDate: f.due_date,
    status: f.status || 'pending',
    completedAt: f.completed_at,
    createdBy: f.created_by || '—',
    leadPhone: f.lead_phone || '',
    leadEmail: f.lead_email || ''
  }));

  const detailedCompletedFollowUps = completedFollowUps.map((f) => ({
    id: f.id,
    leadName: f.lead_name || leadsById.get(f.lead_id)?.name || '—',
    title: f.title || 'Follow-up',
    dueDate: f.due_date,
    completedAt: f.completed_at,
    createdBy: f.created_by || '—'
  }));

  const detailedPendingFollowUps = Array.from(
    new Map(
      [...overdueFollowUps, ...pendingDueInRange].map((f) => [
        f.id,
        {
          id: f.id,
          leadName: f.lead_name || leadsById.get(f.lead_id)?.name || '—',
          title: f.title || 'Follow-up',
          dueDate: f.due_date,
          status: f.due_date && f.due_date < nowIso ? 'overdue' : 'pending',
          createdBy: f.created_by || '—'
        }
      ])
    ).values()
  ).sort((a, b) => new Date(a.dueDate || 0).getTime() - new Date(b.dueDate || 0).getTime());

  const completedCount = completedFollowUps.length;
  const overdueCount = overdueFollowUps.length;
  const dueInRangeCount = pendingDueInRange.length;
  const stageChangesCount = scopedActivities.filter((a) => a.type === 'stage_change').length;

  let wonLeadsCount = 0;
  let lostLeadsCount = 0;
  for (const l of scopedLeads) {
    const label = stageNameMap[String(l.stage)] || l.stage;
    const outcome = getStageOutcome(l.stage, label, wonStageSet, lostStageSet);
    if (outcome === 'won') wonLeadsCount += 1;
    else if (outcome === 'lost') lostLeadsCount += 1;
  }

  // Daily breakdown for weekly/monthly reports
  let dailyBreakdown = [];
  if (meta.granularity !== 'daily') {
    const newLeadsByDay = countBy(newLeadsInRange, (l) => getDateStrInTimeZone(new Date(l.created_at), timeZone));
    const activitiesByDay = countBy(scopedActivities, (a) => getDateStrInTimeZone(new Date(a.created_at), timeZone));
    const completedByDay = countBy(completedFollowUps, (f) => getDateStrInTimeZone(new Date(f.completed_at), timeZone));
    let cur = period.startDate;
    let guard = 0;
    while (cur <= period.endDate && guard < 70) {
      dailyBreakdown.push({
        date: cur,
        newLeads: newLeadsByDay[cur] || 0,
        activities: activitiesByDay[cur] || 0,
        completedFollowUps: completedByDay[cur] || 0
      });
      cur = addDaysYmd(cur, 1);
      guard += 1;
    }
  }

  // Employee performance rows
  const performanceMembers = teamMembers;
  const teamPerformance = performanceMembers
    .map((u) => {
      const uLeads = filteredLeads.filter((l) => identityMatches(l.assigned_to, u));
      const uNewLeads = uLeads.filter(
        (l) => l.created_at && l.created_at >= startOfRangeIso && l.created_at <= endOfRangeIso
      );
      const uActivities = filteredActivities.filter((a) => activityMatchesUser(a, u));
      const uFollowUps = filteredFollowUps.filter((f) => followUpMatchesUser(f, u, leadsById));
      const uCompleted = uFollowUps.filter(
        (f) => f.status === 'completed' && f.completed_at && f.completed_at >= startOfRangeIso && f.completed_at <= endOfRangeIso
      );
      const uPending = uFollowUps.filter((f) => f.status !== 'completed');
      const uOverdue = uPending.filter((f) => f.due_date && f.due_date < nowIso && f.due_date <= endOfRangeIso);
      const uDueRange = uFollowUps.filter(
        (f) => f.due_date && f.due_date >= startOfRangeIso && f.due_date <= endOfRangeIso && f.status !== 'completed'
      );
      const uUntouched = uLeads.filter(isUntouchedLead);

      let uWon = 0;
      let uLost = 0;
      for (const l of uLeads) {
        const label = stageNameMap[String(l.stage)] || l.stage;
        const outcome = getStageOutcome(l.stage, label, wonStageSet, lostStageSet);
        if (outcome === 'won') uWon += 1;
        else if (outcome === 'lost') uLost += 1;
      }

      const completionDenominator = uCompleted.length + uOverdue.length;
      const completionRate = completionDenominator > 0
        ? Math.round((uCompleted.length / completionDenominator) * 100)
        : 0;
      const uActivityTypes = countBy(uActivities, (a) => a.type || 'activity');

      return {
        id: u.id,
        name: u.name || 'Member',
        email: u.email || '',
        role: u.role || 'member',
        activeLeads: uLeads.length,
        newLeads: uNewLeads.length,
        activities: uActivities.length,
        stageChanges: uActivities.filter((a) => a.type === 'stage_change').length,
        completedFollowUps: uCompleted.length,
        dueFollowUps: uDueRange.length,
        overdueFollowUps: uOverdue.length,
        untouchedLeads: uUntouched.length,
        wonLeads: uWon,
        lostLeads: uLost,
        completionRate,
        activityByType: Object.entries(uActivityTypes)
          .map(([type, count]) => ({ type, count }))
          .sort((a, b) => b.count - a.count),
        lastActivityAt: uActivities[0]?.created_at || null
      };
    })
    .sort((a, b) => b.activities - a.activities || b.completedFollowUps - a.completedFollowUps || a.name.localeCompare(b.name));

  const isTargetSelf = !scopeAll && String(targetUser?.id) === String(userId);
  const scopeLabel = scopeAll
    ? 'Workspace-wide (All Team)'
    : canViewAllReports
      ? `Employee Report — ${targetUser?.name || 'Member'}`
      : 'Personal (Rep)';
  const preparedFor = scopeAll ? (currentUser?.name || 'Member') : (targetUser?.name || currentUser?.name || 'Member');

  const todayInZone = getDateStrInTimeZone(now, timeZone);
  const isPastPeriod = period.endDate < todayInZone;

  let snapshotMode = 'live'; // 'live' | 'snapshot' | 'current_fallback'
  let snapshotDate = null;
  let effectiveTotalLeads = scopedLeads.length;
  let effectiveUntouchedCount = untouchedCount;
  let effectiveOverdueCount = overdueCount;
  let effectivePipelineBreakdowns = pipelineBreakdowns;

  if (isPastPeriod && activePipelineIds.size > 0) {
    try {
      let snapQuery = supabase
        .from('daily_pipeline_snapshots')
        .select('pipeline_id, user_id, owner_key, total_leads, untouched_24h, overdue_follow_ups, stage_counts')
        .eq('company_id', companyId)
        .eq('snapshot_date', period.endDate)
        .in('pipeline_id', Array.from(activePipelineIds));

      if (!scopeAll && targetUser?.id) {
        snapQuery = snapQuery.eq('user_id', targetUser.id);
      }

      const { data: snapRows, error: snapErr } = await snapQuery;
      if (!snapErr && Array.isArray(snapRows) && snapRows.length > 0) {
        snapshotMode = 'snapshot';
        snapshotDate = period.endDate;

        const byPipeline = new Map();
        let sumTotal = 0;
        let sumUntouched = 0;
        let sumOverdue = 0;

        for (const r of snapRows) {
          const pid = String(r.pipeline_id);
          sumTotal += Number(r.total_leads) || 0;
          sumUntouched += Number(r.untouched_24h) || 0;
          sumOverdue += Number(r.overdue_follow_ups) || 0;

          if (!byPipeline.has(pid)) {
            byPipeline.set(pid, { total: 0, counts: {} });
          }
          const bucket = byPipeline.get(pid);
          bucket.total += Number(r.total_leads) || 0;
          const sc = r.stage_counts && typeof r.stage_counts === 'object' ? r.stage_counts : {};
          for (const [label, cnt] of Object.entries(sc)) {
            bucket.counts[label] = (bucket.counts[label] || 0) + (Number(cnt) || 0);
          }
        }

        effectiveTotalLeads = sumTotal;
        effectiveUntouchedCount = sumUntouched;
        effectiveOverdueCount = sumOverdue;
        effectivePipelineBreakdowns = activePipelines
          .map((p) => {
            const bucket = byPipeline.get(String(p.id)) || { total: 0, counts: {} };
            return {
              id: p.id,
              name: p.name || 'Pipeline',
              total: bucket.total,
              stages: Object.entries(bucket.counts).sort((a, b) => b[1] - a[1])
            };
          })
          .sort((a, b) => b.total - a.total || a.name.localeCompare(b.name));
      } else {
        snapshotMode = 'current_fallback';
      }
    } catch {
      snapshotMode = 'current_fallback';
    }
  }

  return {
    reportType,
    meta,
    dateStr,
    periodLabel: period.label,
    startDate: period.startDate,
    endDate: period.endDate,
    startIso: startOfRangeIso,
    endIso: endOfRangeIso,
    timeZone,
    snapshotMode,
    snapshotDate,
    isAdmin,
    scopeAll,
    targetUser: targetUser
      ? { id: targetUser.id, name: targetUser.name || 'Member', email: targetUser.email || '', role: targetUser.role || 'member' }
      : null,
    preparedFor,
    scopeLabel,
    teamMembers: teamMembers.map((u) => ({
      id: u.id,
      name: u.name || 'Member',
      email: u.email || '',
      role: u.role || 'member'
    })),
    stageNameMap,
    totalLeads: effectiveTotalLeads,
    newLeadsToday: newLeadsInRange.length,
    newLeadsCount: newLeadsInRange.length,
    activitiesCount: scopedActivities.length,
    completedToday: completedCount,
    completedCount,
    overdueCount: effectiveOverdueCount,
    dueTodayCount: dueInRangeCount,
    dueInRangeCount,
    untouchedCount: effectiveUntouchedCount,
    stageChangesCount,
    wonLeadsCount,
    lostLeadsCount,
    pipelineBreakdowns: effectivePipelineBreakdowns,
    activityBreakdown,
    newLeadsList,
    activitiesList,
    completedFollowUps: detailedCompletedFollowUps,
    pendingFollowUps: detailedPendingFollowUps,
    priorityFollowUps: priorityFollowUps.map((f) => ({
      id: f.id,
      leadName: f.lead_name || leadsById.get(f.lead_id)?.name || '—',
      title: f.title || 'Follow-up',
      dueDate: f.due_date,
      status: f.due_date && f.due_date < nowIso ? 'overdue' : 'due'
    })),
    followUps: followUpDetailList,
    dailyBreakdown,
    teamPerformance
  };
}

export async function fetchWorkReportSchedules(userId) {
  if (!userId) return { enabled: false, types: [], scope: 'all' };
  const { data, error } = await supabase
    .from('crm_users')
    .select('report_scheduled_types, report_daily_enabled, report_weekly_enabled, report_monthly_enabled, report_schedule_scope')
    .eq('id', userId)
    .single();

  if (error) throw error;
  const types = Array.isArray(data?.report_scheduled_types) ? data.report_scheduled_types : [];
  const enabled = Boolean(
    data?.report_daily_enabled || data?.report_weekly_enabled || data?.report_monthly_enabled
  );
  const scope = data?.report_schedule_scope === 'personal' ? 'personal' : 'all';
  return { enabled, types, scope };
}

export async function updateWorkReportSchedules(userId, { enabled, types, scope } = {}) {
  if (!userId) throw new Error('User ID is required');
  const list = Array.isArray(types) ? types : [];
  const isEnabled = Boolean(enabled) && list.length > 0;
  const normalizedScope = scope === 'personal' ? 'personal' : 'all';
  const { data, error } = await supabase
    .from('crm_users')
    .update({
      report_scheduled_types: list,
      report_daily_enabled: isEnabled && list.some((t) => t.startsWith('daily_')),
      report_weekly_enabled: isEnabled && list.some((t) => t.startsWith('weekly_')),
      report_monthly_enabled: isEnabled && list.some((t) => t.startsWith('monthly_')),
      report_schedule_scope: normalizedScope
    })
    .eq('id', userId)
    .select('report_scheduled_types, report_daily_enabled, report_weekly_enabled, report_monthly_enabled, report_schedule_scope')
    .single();

  if (error) throw error;
  return {
    enabled: Boolean(
      data?.report_daily_enabled || data?.report_weekly_enabled || data?.report_monthly_enabled
    ),
    types: Array.isArray(data?.report_scheduled_types) ? data.report_scheduled_types : [],
    scope: data?.report_schedule_scope === 'personal' ? 'personal' : 'all'
  };
}

export async function sendActiveWorkReportEmail({ userId, pdfBase64, filename, subject }) {
  if (!userId) throw new Error('User ID is required');
  const { data: sessionData } = await supabase.auth.getSession();
  const token = sessionData?.session?.access_token;

  const { data, error } = await supabase.functions.invoke('daily-work-report', {
    headers: token ? { Authorization: `Bearer ${token}` } : undefined,
    body: {
      action: 'send_now',
      userId,
      pdfBase64,
      filename,
      subject
    }
  });

  if (error) throw error;
  if (data && data.success === false) {
    throw new Error(data.error || 'Failed to send report email.');
  }
  return data;
}
