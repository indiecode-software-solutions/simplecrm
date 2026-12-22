import type { SupabaseClient } from "https://esm.sh/@supabase/supabase-js@2";

export const DEFAULT_TIMEZONE = "Asia/Kolkata";

export const WORK_REPORT_TYPES = [
  { value: "daily_basic", label: "Daily · Basic", title: "DAILY WORK REPORT", granularity: "daily", mode: "basic" },
  { value: "daily_detailed", label: "Daily · Detailed", title: "DAILY DETAILED WORK REPORT", granularity: "daily", mode: "detailed" },
  { value: "weekly_basic", label: "Weekly · Basic", title: "WEEKLY WORK REPORT", granularity: "weekly", mode: "basic" },
  { value: "weekly_detailed", label: "Weekly · Detailed", title: "WEEKLY DETAILED WORK REPORT", granularity: "weekly", mode: "detailed" },
  { value: "monthly_basic", label: "Monthly · Basic", title: "MONTHLY WORK REPORT", granularity: "monthly", mode: "basic" },
  { value: "monthly_detailed", label: "Monthly · Detailed", title: "MONTHLY DETAILED WORK REPORT", granularity: "monthly", mode: "detailed" },
  { value: "weekly_performance", label: "Weekly · Employee Performance", title: "WEEKLY EMPLOYEE PERFORMANCE REPORT", granularity: "weekly", mode: "performance" },
  { value: "monthly_performance", label: "Monthly · Employee Performance", title: "MONTHLY EMPLOYEE PERFORMANCE REPORT", granularity: "monthly", mode: "performance" }
] as const;

export type ReportTypeMeta = (typeof WORK_REPORT_TYPES)[number];

const REPORTABLE_ACTIVITY_TYPES = new Set([
  "stage_change",
  "assignment",
  "bulk_assignment",
  "followup_scheduled",
  "followup_completed",
  "followup_reopened",
  "followup_rescheduled",
  "followup_deleted",
  "meeting_scheduled",
  "note_added",
  "call_logged"
]);

const ACTIVITY_TYPE_LABELS: Record<string, string> = {
  stage_change: "Stage change",
  assignment: "Lead reassigned",
  bulk_assignment: "Bulk reassignment",
  followup_scheduled: "Follow-up scheduled",
  followup_completed: "Follow-up completed",
  followup_reopened: "Follow-up reopened",
  followup_rescheduled: "Follow-up rescheduled",
  followup_deleted: "Follow-up removed",
  whatsapp_sent: "WhatsApp sent",
  email_sent: "Email sent",
  meeting_scheduled: "Meeting scheduled",
  lead_created: "Lead created",
  lead_received: "Lead received",
  lead_arrival: "Lead arrived",
  meta_capi_sent: "Meta CAPI synced",
  note_added: "Note added",
  call_logged: "Call logged"
};

export function getReportTypeMeta(reportType: string): ReportTypeMeta {
  return WORK_REPORT_TYPES.find((item) => item.value === reportType) || WORK_REPORT_TYPES[0];
}

export function safeTimeZone(tz?: string | null): string {
  const value = String(tz || "").trim();
  if (!value) return DEFAULT_TIMEZONE;
  try {
    new Intl.DateTimeFormat("en-US", { timeZone: value }).format(new Date());
    return value;
  } catch {
    return DEFAULT_TIMEZONE;
  }
}

export function getLocalNowParts(tz?: string | null, now = new Date()) {
  const timeZone = safeTimeZone(tz);
  const dateStr = new Intl.DateTimeFormat("en-CA", {
    timeZone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit"
  }).format(now);
  const hourRaw = new Intl.DateTimeFormat("en-GB", {
    timeZone,
    hour: "2-digit",
    hour12: false
  }).format(now);
  const hourNum = Number(hourRaw) === 24 ? 0 : Number(hourRaw);
  const [y, m, d] = dateStr.split("-").map(Number);
  const utcDt = new Date(Date.UTC(y, m - 1, d));
  const dow = utcDt.getUTCDay(); // 0 = Sun, 6 = Sat
  const nextDayStr = addDaysYmd(dateStr, 1);
  return {
    timeZone,
    dateStr,
    hourNum,
    isSixPmWindow: hourNum === 18,
    isSaturday: dow === 6,
    isLastDayOfMonth: nextDayStr.slice(0, 7) !== dateStr.slice(0, 7),
    weekKey: dateStr,
    monthKey: dateStr.slice(0, 7)
  };
}

function getTimeZoneOffsetMs(date: Date, timeZone: string): number {
  const dtf = new Intl.DateTimeFormat("en-US", {
    timeZone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    hour12: false
  });
  const parts: Record<string, string> = {};
  for (const part of dtf.formatToParts(date)) {
    if (part.type !== "literal") parts[part.type] = part.value;
  }
  const hour = parts.hour === "24" ? 0 : Number(parts.hour);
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

export function getZonedDayRangeUtc(dateStr: string, timeZone: string) {
  const [y, m, d] = String(dateStr).split("-").map(Number);
  const wallStartUtc = Date.UTC(y, m - 1, d, 0, 0, 0);
  let startMs = wallStartUtc - getTimeZoneOffsetMs(new Date(wallStartUtc), timeZone);
  startMs = wallStartUtc - getTimeZoneOffsetMs(new Date(startMs), timeZone);

  const wallNextUtc = Date.UTC(y, m - 1, d + 1, 0, 0, 0);
  let nextStartMs = wallNextUtc - getTimeZoneOffsetMs(new Date(wallNextUtc), timeZone);
  nextStartMs = wallNextUtc - getTimeZoneOffsetMs(new Date(nextStartMs), timeZone);

  return {
    startIso: new Date(startMs).toISOString(),
    endIso: new Date(nextStartMs - 1).toISOString()
  };
}

export function addDaysYmd(dateStr: string, delta: number): string {
  const [y, m, d] = String(dateStr).split("-").map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d + delta));
  return `${dt.getUTCFullYear()}-${String(dt.getUTCMonth() + 1).padStart(2, "0")}-${String(dt.getUTCDate()).padStart(2, "0")}`;
}

function getWeekRange(dateStr: string) {
  const [y, m, d] = String(dateStr).split("-").map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  const dow = dt.getUTCDay();
  const offsetFromMonday = (dow + 6) % 7;
  const startDate = addDaysYmd(dateStr, -offsetFromMonday);
  const endDate = addDaysYmd(startDate, 6);
  return { startDate, endDate };
}

function getMonthRange(dateStr: string) {
  const [y, m] = String(dateStr).split("-").map(Number);
  const startDate = `${y}-${String(m).padStart(2, "0")}-01`;
  const lastDay = new Date(Date.UTC(y, m, 0)).getUTCDate();
  const endDate = `${y}-${String(m).padStart(2, "0")}-${String(lastDay).padStart(2, "0")}`;
  return { startDate, endDate };
}

function formatShortYmd(dateStr: string): string {
  const [y, m, d] = String(dateStr).split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d)).toLocaleDateString("en-US", {
    month: "short",
    day: "numeric",
    year: "numeric",
    timeZone: "UTC"
  });
}

function getPeriodInfo(granularity: string, dateStr: string) {
  if (granularity === "weekly") {
    const range = getWeekRange(dateStr);
    return {
      ...range,
      label: `${formatShortYmd(range.startDate)} – ${formatShortYmd(range.endDate)}`
    };
  }
  if (granularity === "monthly") {
    const range = getMonthRange(dateStr);
    const [y, m] = String(dateStr).split("-").map(Number);
    const label = new Date(Date.UTC(y, m - 1, 1)).toLocaleDateString("en-US", {
      month: "long",
      year: "numeric",
      timeZone: "UTC"
    });
    return { ...range, label };
  }
  return { startDate: dateStr, endDate: dateStr, label: formatShortYmd(dateStr) };
}

function getDateStrInTimeZone(date: Date, timeZone: string): string {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: safeTimeZone(timeZone),
    year: "numeric",
    month: "2-digit",
    day: "2-digit"
  }).format(date);
}

export function formatActivityType(type: string): string {
  const key = String(type || "").toLowerCase();
  if (ACTIVITY_TYPE_LABELS[key]) return ACTIVITY_TYPE_LABELS[key];
  return key.replace(/_/g, " ").replace(/\b\w/g, (ch) => ch.toUpperCase()) || "Activity";
}

export function formatDateTime(iso: string | null | undefined, timeZone: string): string {
  if (!iso) return "—";
  const dt = new Date(iso);
  if (isNaN(dt.getTime())) return "—";
  try {
    return dt.toLocaleString("en-GB", {
      timeZone: safeTimeZone(timeZone),
      day: "2-digit",
      month: "short",
      year: "numeric",
      hour: "2-digit",
      minute: "2-digit",
      hour12: true
    });
  } catch {
    return dt.toISOString();
  }
}

export function formatTime(iso: string | null | undefined, timeZone: string): string {
  if (!iso) return "—";
  const dt = new Date(iso);
  if (isNaN(dt.getTime())) return "—";
  try {
    return dt.toLocaleTimeString("en-GB", {
      timeZone: safeTimeZone(timeZone),
      hour: "2-digit",
      minute: "2-digit",
      hour12: true
    });
  } catch {
    return dt.toISOString().slice(11, 16);
  }
}

function shortenText(text: string, max = 60): string {
  const clean = String(text || "").replace(/\s+/g, " ").trim();
  if (!clean) return "";
  if (clean.length <= max) return clean;
  return `${clean.slice(0, max - 1).trimEnd()}...`;
}

export function describeActivity(activity: any): string {
  const type = String(activity.type || "").toLowerCase();
  const details = String(activity.details || "").replace(/\s+/g, " ").trim();
  if (activity.fromStageLabel || activity.toStageLabel) {
    return `${activity.fromStageLabel || "—"} -> ${activity.toStageLabel || "—"}`;
  }
  if (type === "assignment" || type === "bulk_assignment") {
    const match = details.match(/assigned(?:\s+\d+\s+leads)?\s+to\s+(.+?)(?:\s+via\s+.+)?$/i);
    const target = activity.assignedTo || match?.[1];
    if (target) return shortenText(`Assigned to ${target}`);
  }
  if (type.startsWith("followup_")) {
    const quoted = details.match(/"([^"]+)"/);
    if (quoted) return shortenText(quoted[1]);
    if (details) return shortenText(details.replace(/^[^:]+:\s*/, ""));
    return "—";
  }
  if (type === "note_added") {
    const note = details.replace(/^Added note:\s*/i, "").replace(/^"|"$/g, "");
    if (note) return shortenText(note);
  }
  if (details) return shortenText(details.replace(/\s+via AI Co-Pilot$/i, ""));
  if (activity.assignedTo) return shortenText(`Assigned to ${activity.assignedTo}`);
  return "—";
}

export function countLabel(count: number, singular: string, plural?: string): string {
  const n = Number(count) || 0;
  return `${n} ${n === 1 ? singular : (plural || `${singular}s`)}`;
}

function identityMatches(value: any, user: any): boolean {
  if (!value || !user) return false;
  const assigned = String(value).toLowerCase().trim();
  if (!assigned || assigned === "unassigned" || assigned === "none") return false;
  const userName = String(user.name || "").toLowerCase().trim();
  const userFirst = userName.split(/\s+/)[0] || "";
  const userEmail = String(user.email || "").toLowerCase().trim();
  const userId = String(user.id || "").toLowerCase().trim();
  return (
    assigned === userName ||
    (Boolean(userFirst) && assigned === userFirst) ||
    (Boolean(userEmail) && assigned === userEmail) ||
    (Boolean(userId) && assigned === userId)
  );
}

function isColdPipeline(p: any): boolean {
  return (
    Boolean(p?.is_cold) ||
    p?.pipeline_type === "cold" ||
    p?.type === "cold" ||
    /cold|discovery/i.test(String(p?.name || ""))
  );
}

function getLeadScope(user: any): string {
  if (!user) return "assigned";
  if (user.role === "admin") return "all";
  return user?.permissions?.leads?.scope || "assigned";
}

function isUserAssignedToPipeline(pipe: any, user: any, leads: any[]): boolean {
  if (!pipe || !user) return false;
  if (user.role === "admin") return true;
  if (getLeadScope(user) === "all") return true;

  const dist = pipe.lead_distribution;
  if (dist && typeof dist === "object") {
    const mode = dist.mode || "round_robin";
    if (mode === "single") {
      if (identityMatches(dist.default_assignee, user)) return true;
    } else if (Array.isArray(dist.user_rules)) {
      const rule = dist.user_rules.find(
        (r: any) =>
          (r.id && identityMatches(r.id, user)) ||
          (r.email && identityMatches(r.email, user)) ||
          (r.name && identityMatches(r.name, user))
      );
      if (rule && rule.enabled !== false && rule.active !== false) return true;
    }
  }

  return leads.some((lead) => {
    if (!identityMatches(lead.assigned_to, user)) return false;
    if (lead.pipeline_id) return String(lead.pipeline_id) === String(pipe.id);
    return Boolean(pipe.is_default && pipe.pipeline_type !== "cold");
  });
}

function activityMatchesUser(activity: any, user: any): boolean {
  if (!activity || !user) return false;
  const actor = String(activity.user_name || "").trim();
  if (actor) return identityMatches(actor, user);
  return identityMatches(activity.assigned_to, user);
}

function followUpMatchesUser(followUp: any, user: any, leadsById: Map<any, any>): boolean {
  if (!followUp || !user) return false;
  if (identityMatches(followUp.created_by, user)) return true;
  if (followUp.lead_id) {
    const lead = leadsById.get(followUp.lead_id);
    if (lead && identityMatches(lead.assigned_to, user)) return true;
  }
  return false;
}

function getStageOutcome(stageRaw: any, stageLabel: any, wonSet: Set<string>, lostSet: Set<string>) {
  const raw = String(stageRaw || "").toLowerCase().trim();
  const label = String(stageLabel || "").toLowerCase().trim();
  if (wonSet.has(raw) || wonSet.has(label)) return "won";
  if (lostSet.has(raw) || lostSet.has(label)) return "lost";
  if (/(won|onboarded|converted|partner onboarded)/i.test(label)) return "won";
  if (/(lost|not interested|disqualified|rejected)/i.test(label)) return "lost";
  return "active";
}

function countBy<T>(list: T[], keyFn: (item: T) => string): Record<string, number> {
  const counts: Record<string, number> = {};
  for (const item of list) {
    const key = keyFn(item) || "other";
    counts[key] = (counts[key] || 0) + 1;
  }
  return counts;
}

export async function buildWorkReportPayload(
  supabase: SupabaseClient,
  params: { user: any; reportType: string; dateStr: string; scopeAll: boolean }
) {
  const { user, reportType, dateStr, scopeAll } = params;
  const meta = getReportTypeMeta(reportType);
  const timeZone = safeTimeZone(user?.timezone);
  const period = getPeriodInfo(meta.granularity, dateStr);
  const now = new Date();
  const nowIso = now.toISOString();
  const twentyFourHoursAgoIso = new Date(now.getTime() - 24 * 60 * 60 * 1000).toISOString();

  const startOfRangeIso = getZonedDayRangeUtc(period.startDate, timeZone).startIso;
  const endOfRangeIso = getZonedDayRangeUtc(period.endDate, timeZone).endIso;

  const fetchAllPages = async (buildPageQuery: () => any, pageSize = 1000, maxRows = 50000) => {
    const rows: any[] = [];
    for (let from = 0; from < maxRows; from += pageSize) {
      const { data, error } = await buildPageQuery().range(from, from + pageSize - 1);
      if (error) return { data: null, error };
      if (!Array.isArray(data) || data.length === 0) break;
      rows.push(...data);
      if (data.length < pageSize) break;
    }
    return { data: rows, error: null };
  };

  const isAdmin = user?.role === "admin";
  const [leadsRes, followUpsRes, pipelinesRes, usersRes, activitiesRes] = await Promise.all([
    fetchAllPages(() =>
      supabase
        .from("leads")
        .select("id, name, phone, email, city, stage, pipeline_id, assigned_to, created_at")
        .eq("company_id", user.company_id)
        .order("created_at", { ascending: false })
        .order("id", { ascending: true })
    ),
    fetchAllPages(() =>
      supabase
        .from("follow_ups")
        .select("id, lead_id, lead_name, title, status, due_date, completed_at, created_by")
        .eq("company_id", user.company_id)
        .order("due_date", { ascending: true })
        .order("id", { ascending: true })
    ),
    supabase.from("pipelines").select("id, name, stages, pipeline_type, type, is_default, lead_distribution").eq("company_id", user.company_id),
    isAdmin
      ? supabase.from("crm_users").select("id, name, email, role, permissions, timezone").eq("company_id", user.company_id).order("name", { ascending: true })
      : Promise.resolve({ data: [user], error: null }),
    fetchAllPages(() =>
      supabase
        .from("lead_activities")
        .select("id, created_at, lead_id, lead_name, type, from_stage, to_stage, assigned_to, user_name, details")
        .eq("company_id", user.company_id)
        .gte("created_at", startOfRangeIso)
        .lte("created_at", endOfRangeIso)
        .order("created_at", { ascending: false })
        .order("id", { ascending: true })
    )
  ]);

  const firstError = leadsRes.error || followUpsRes.error || pipelinesRes.error || usersRes.error || activitiesRes.error;
  if (firstError) throw new Error(firstError.message || "Failed to load report data.");

  const allLeads = leadsRes.data || [];
  const allFollowUps = followUpsRes.data || [];
  const allPipelines = pipelinesRes.data || [];
  const teamMembers = isAdmin ? (usersRes.data || []) : [user];
  const periodActivities = activitiesRes.data || [];

  const seesAllPipelines = scopeAll || isAdmin || getLeadScope(user) === "all";
  const activePipelines = allPipelines.filter((p: any) => {
    if (isColdPipeline(p)) return false;
    if (seesAllPipelines) return true;
    return isUserAssignedToPipeline(p, user, allLeads);
  });
  const activePipelineIds = new Set(activePipelines.map((p: any) => String(p.id)));
  const coldPipelineIds = new Set(allPipelines.filter(isColdPipeline).map((p: any) => String(p.id)));

  const filteredLeads = allLeads.filter((l: any) => {
    if (l.is_cold) return false;
    const pid = l.pipeline_id ? String(l.pipeline_id) : null;
    if (pid && coldPipelineIds.has(pid)) return false;
    if (pid && activePipelineIds.size > 0 && !activePipelineIds.has(pid)) return false;
    return true;
  });

  const leadsById = new Map(filteredLeads.map((l: any) => [l.id, l]));
  const activeLeadIds = new Set(filteredLeads.map((l: any) => String(l.id)));

  const stageNameMap: Record<string, string> = {};
  const wonStageSet = new Set<string>();
  const lostStageSet = new Set<string>();
  for (const p of activePipelines) {
    const stagesArr = Array.isArray(p.stages) ? p.stages : [];
    for (const s of stagesArr) {
      const stageLabel = s?.name || s?.title || s?.label;
      if (s?.id && stageLabel) stageNameMap[String(s.id)] = String(stageLabel);
      const id = String(s?.id || "").toLowerCase().trim();
      const label = String(stageLabel || "").toLowerCase().trim();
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
  const pipelineNameMap: Record<string, string> = {};
  for (const p of activePipelines) pipelineNameMap[String(p.id)] = p.name || "Pipeline";

  const filteredActivities = periodActivities.filter(
    (a: any) => !a.lead_id || activeLeadIds.has(String(a.lead_id))
  );
  const filteredFollowUps = allFollowUps.filter(
    (f: any) => !f.lead_id || activeLeadIds.has(String(f.lead_id))
  );

  const scopedLeads = scopeAll ? filteredLeads : filteredLeads.filter((l: any) => identityMatches(l.assigned_to, user));
  const reportableActivities = filteredActivities.filter((a: any) => {
    const type = String(a.type || "").toLowerCase();
    const userName = String(a.user_name || "").trim().toLowerCase();
    if (userName === "automation" || userName === "website form interceptor") return false;
    return REPORTABLE_ACTIVITY_TYPES.has(type);
  });
  const scopedActivities = scopeAll
    ? reportableActivities
    : reportableActivities.filter((a: any) => activityMatchesUser(a, user));
  const scopedFollowUps = scopeAll
    ? filteredFollowUps
    : filteredFollowUps.filter((f: any) => followUpMatchesUser(f, user, leadsById));

  const resolveStage = (stage: any) => stageNameMap[String(stage)] || stage || "—";

  const isUntouchedLead = (l: any) => {
    if (!l?.created_at || l.created_at > twentyFourHoursAgoIso) return false;
    const label = stageNameMap[String(l.stage)] || l.stage || "";
    return /new|entry|lead/i.test(String(label));
  };

  const newLeadsInRange = scopedLeads
    .filter((l: any) => l.created_at && l.created_at >= startOfRangeIso && l.created_at <= endOfRangeIso)
    .sort((a: any, b: any) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime());

  const untouchedCount = scopedLeads.filter(isUntouchedLead).length;

  const pipelineBreakdowns = activePipelines
    .map((p: any) => {
      const pLeads = scopedLeads.filter((l: any) => String(l.pipeline_id) === String(p.id));
      const counts: Record<string, number> = {};
      for (const l of pLeads) {
        const label = resolveStage(l.stage || "Unstaged");
        counts[label] = (counts[label] || 0) + 1;
      }
      return {
        id: p.id,
        name: p.name || "Pipeline",
        total: pLeads.length,
        stages: Object.entries(counts).sort((a, b) => b[1] - a[1])
      };
    })
    .sort((a: any, b: any) => b.total - a.total || a.name.localeCompare(b.name));

  const completedFollowUps = scopedFollowUps
    .filter((f: any) => f.status === "completed" && f.completed_at && f.completed_at >= startOfRangeIso && f.completed_at <= endOfRangeIso)
    .sort((a: any, b: any) => new Date(b.completed_at).getTime() - new Date(a.completed_at).getTime());

  const pendingFollowUps = scopedFollowUps.filter((f: any) => f.status !== "completed");
  const overdueFollowUps = pendingFollowUps
    .filter((f: any) => f.due_date && f.due_date < nowIso && f.due_date <= endOfRangeIso)
    .sort((a: any, b: any) => new Date(a.due_date).getTime() - new Date(b.due_date).getTime());
  const dueInRangeFollowUps = scopedFollowUps
    .filter((f: any) => f.due_date && f.due_date >= startOfRangeIso && f.due_date <= endOfRangeIso)
    .sort((a: any, b: any) => new Date(a.due_date).getTime() - new Date(b.due_date).getTime());
  const pendingDueInRange = dueInRangeFollowUps.filter((f: any) => f.status !== "completed");

  const priorityMap = new Map();
  [...overdueFollowUps, ...pendingDueInRange].forEach((f: any) => priorityMap.set(f.id, f));
  const priorityFollowUps = Array.from(priorityMap.values()).sort(
    (a: any, b: any) => new Date(a.due_date || 0).getTime() - new Date(b.due_date || 0).getTime()
  );

  const activityTypeCounts = countBy(scopedActivities, (a: any) => a.type || "activity");
  const activityBreakdown = Object.entries(activityTypeCounts)
    .map(([type, count]) => ({ type, count }))
    .sort((a, b) => b.count - a.count);

  let dailyBreakdown: any[] = [];
  if (meta.granularity !== "daily") {
    const newLeadsByDay = countBy(newLeadsInRange, (l: any) => getDateStrInTimeZone(new Date(l.created_at), timeZone));
    const activitiesByDay = countBy(scopedActivities, (a: any) => getDateStrInTimeZone(new Date(a.created_at), timeZone));
    const completedByDay = countBy(completedFollowUps, (f: any) => getDateStrInTimeZone(new Date(f.completed_at), timeZone));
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

  const teamPerformance = teamMembers
    .map((u: any) => {
      const uLeads = filteredLeads.filter((l: any) => identityMatches(l.assigned_to, u));
      const uNewLeads = uLeads.filter((l: any) => l.created_at && l.created_at >= startOfRangeIso && l.created_at <= endOfRangeIso);
      const uActivities = reportableActivities.filter((a: any) => activityMatchesUser(a, u));
      const uFollowUps = filteredFollowUps.filter((f: any) => followUpMatchesUser(f, u, leadsById));
      const uCompleted = uFollowUps.filter(
        (f: any) => f.status === "completed" && f.completed_at && f.completed_at >= startOfRangeIso && f.completed_at <= endOfRangeIso
      );
      const uPending = uFollowUps.filter((f: any) => f.status !== "completed");
      const uOverdue = uPending.filter((f: any) => f.due_date && f.due_date < nowIso && f.due_date <= endOfRangeIso);
      const uDueRange = uFollowUps.filter(
        (f: any) => f.due_date && f.due_date >= startOfRangeIso && f.due_date <= endOfRangeIso && f.status !== "completed"
      );
      const uUntouched = uLeads.filter(isUntouchedLead);
      let uWon = 0;
      let uLost = 0;
      for (const l of uLeads) {
        const label = stageNameMap[String(l.stage)] || l.stage;
        const outcome = getStageOutcome(l.stage, label, wonStageSet, lostStageSet);
        if (outcome === "won") uWon += 1;
        else if (outcome === "lost") uLost += 1;
      }
      const denom = uCompleted.length + uOverdue.length;
      return {
        id: u.id,
        name: u.name || "Member",
        role: u.role || "member",
        activeLeads: uLeads.length,
        newLeads: uNewLeads.length,
        activities: uActivities.length,
        stageChanges: uActivities.filter((a: any) => a.type === "stage_change").length,
        completedFollowUps: uCompleted.length,
        dueFollowUps: uDueRange.length,
        overdueFollowUps: uOverdue.length,
        untouchedLeads: uUntouched.length,
        wonLeads: uWon,
        lostLeads: uLost,
        completionRate: denom > 0 ? Math.round((uCompleted.length / denom) * 100) : 0
      };
    })
    .sort((a: any, b: any) => b.activities - a.activities || b.completedFollowUps - a.completedFollowUps || a.name.localeCompare(b.name));

  const todayInZone = getDateStrInTimeZone(now, timeZone);
  const isPastPeriod = period.endDate < todayInZone;

  let snapshotMode: "live" | "snapshot" | "current_fallback" = "live";
  let snapshotDate: string | null = null;
  let effectiveTotalLeads = scopedLeads.length;
  let effectiveUntouchedCount = untouchedCount;
  let effectiveOverdueCount = overdueFollowUps.length;
  let effectivePipelineBreakdowns = pipelineBreakdowns;

  if (isPastPeriod && activePipelineIds.size > 0) {
    try {
      let snapQuery = supabase
        .from("daily_pipeline_snapshots")
        .select("pipeline_id, user_id, owner_key, total_leads, untouched_24h, overdue_follow_ups, stage_counts")
        .eq("company_id", user.company_id)
        .eq("snapshot_date", period.endDate)
        .in("pipeline_id", Array.from(activePipelineIds));

      if (!scopeAll && user?.id) {
        snapQuery = snapQuery.eq("user_id", user.id);
      }

      const { data: snapRows, error: snapErr } = await snapQuery;
      if (!snapErr && Array.isArray(snapRows) && snapRows.length > 0) {
        snapshotMode = "snapshot";
        snapshotDate = period.endDate;

        const byPipeline = new Map<string, { total: number; counts: Record<string, number> }>();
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
          const bucket = byPipeline.get(pid)!;
          bucket.total += Number(r.total_leads) || 0;
          const sc = r.stage_counts && typeof r.stage_counts === "object" ? r.stage_counts : {};
          for (const [label, cnt] of Object.entries(sc)) {
            bucket.counts[label] = (bucket.counts[label] || 0) + (Number(cnt) || 0);
          }
        }

        effectiveTotalLeads = sumTotal;
        effectiveUntouchedCount = sumUntouched;
        effectiveOverdueCount = sumOverdue;
        effectivePipelineBreakdowns = activePipelines
          .map((p: any) => {
            const bucket = byPipeline.get(String(p.id)) || { total: 0, counts: {} };
            return {
              id: p.id,
              name: p.name || "Pipeline",
              total: bucket.total,
              stages: Object.entries(bucket.counts).sort((a, b) => b[1] - a[1])
            };
          })
          .filter((p: any) => p.total > 0)
          .sort((a: any, b: any) => b.total - a.total || a.name.localeCompare(b.name));
      } else {
        snapshotMode = "current_fallback";
      }
    } catch {
      snapshotMode = "current_fallback";
    }
  }

  return {
    reportType,
    meta,
    dateStr,
    periodLabel: period.label,
    startDate: period.startDate,
    endDate: period.endDate,
    timeZone,
    snapshotMode,
    snapshotDate,
    scopeAll,
    reportForText: scopeAll ? "Workspace — All team members" : `${user.name || "Member"} — Personal`,
    totalLeads: effectiveTotalLeads,
    newLeadsCount: newLeadsInRange.length,
    activitiesCount: scopedActivities.length,
    completedCount: completedFollowUps.length,
    overdueCount: effectiveOverdueCount,
    dueInRangeCount: pendingDueInRange.length,
    untouchedCount: effectiveUntouchedCount,
    stageChangesCount: scopedActivities.filter((a: any) => a.type === "stage_change").length,
    pipelineBreakdowns: effectivePipelineBreakdowns,
    activityBreakdown,
    priorityFollowUps: priorityFollowUps.map((f: any) => ({
      leadName: f.lead_name || leadsById.get(f.lead_id)?.name || "—",
      title: f.title || "Follow-up",
      dueDate: f.due_date,
      status: f.due_date && f.due_date < nowIso ? "overdue" : "due"
    })),
    newLeadsList: newLeadsInRange.map((l: any) => ({
      name: l.name || "Unnamed Lead",
      contact: [l.phone, l.email].filter(Boolean).join(" / ") || "—",
      stageLabel: resolveStage(l.stage),
      pipelineName: pipelineNameMap[String(l.pipeline_id)] || "Pipeline",
      assignedTo: l.assigned_to || "Unassigned",
      createdAt: l.created_at
    })),
    activitiesList: scopedActivities.map((a: any) => ({
      createdAt: a.created_at,
      userName: a.user_name || a.assigned_to || "System",
      type: a.type || "activity",
      leadName: a.lead_name || "—",
      details: describeActivity({
        ...a,
        fromStageLabel: a.from_stage ? resolveStage(a.from_stage) : "",
        toStageLabel: a.to_stage ? resolveStage(a.to_stage) : "",
        assignedTo: a.assigned_to || ""
      })
    })),
    completedFollowUps: completedFollowUps.map((f: any) => ({
      leadName: f.lead_name || leadsById.get(f.lead_id)?.name || "—",
      title: f.title || "Follow-up",
      completedAt: f.completed_at,
      createdBy: f.created_by || "—"
    })),
    pendingFollowUps: priorityFollowUps.map((f: any) => ({
      leadName: f.lead_name || leadsById.get(f.lead_id)?.name || "—",
      title: f.title || "Follow-up",
      dueDate: f.due_date,
      status: f.due_date && f.due_date < nowIso ? "overdue" : "pending"
    })),
    dailyBreakdown,
    teamPerformance: scopeAll
      ? teamPerformance
      : teamPerformance.filter((r: any) => String(r.id) === String(user.id))
  };
}
