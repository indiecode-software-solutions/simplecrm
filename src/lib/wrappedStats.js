import { isLeadAssignedToUser } from './permissions.js';

const MONTH_NAMES = [
  'January', 'February', 'March', 'April', 'May', 'June',
  'July', 'August', 'September', 'October', 'November', 'December'
];

const SHORT_MONTHS = [
  'Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun',
  'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'
];

const DAY_NAMES = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];

function parseDateSafe(val) {
  if (!val) return null;
  if (typeof val === 'string' && /^\d{2}\/\d{2}\/\d{4}$/.test(val.trim())) {
    const [d, m, y] = val.trim().split('/').map(Number);
    const dt = new Date(y, m - 1, d);
    return isNaN(dt.getTime()) ? null : dt;
  }
  const dt = new Date(val);
  return isNaN(dt.getTime()) ? null : dt;
}

export function getDefaultRewindYear(now = new Date()) {
  if (now.getMonth() === 0 && now.getDate() <= 2) {
    return now.getFullYear() - 1;
  }
  return now.getFullYear();
}

export function getPeriodBounds(period = 'year', year = getDefaultRewindYear()) {
  if (period === 'Q1') {
    return { start: new Date(year, 0, 1), end: new Date(year, 2, 31, 23, 59, 59, 999), label: `Q1 ${year}` };
  }
  if (period === 'Q2') {
    return { start: new Date(year, 3, 1), end: new Date(year, 5, 30, 23, 59, 59, 999), label: `Q2 ${year}` };
  }
  if (period === 'Q3') {
    return { start: new Date(year, 6, 1), end: new Date(year, 8, 30, 23, 59, 59, 999), label: `Q3 ${year}` };
  }
  if (period === 'Q4') {
    return { start: new Date(year, 9, 1), end: new Date(year, 11, 31, 23, 59, 59, 999), label: `Q4 ${year}` };
  }
  return { start: new Date(year, 0, 1), end: new Date(year, 11, 31, 23, 59, 59, 999), label: `${year}` };
}

function isInBounds(dateObj, start, end) {
  if (!dateObj) return false;
  return dateObj >= start && dateObj <= end;
}

function resolveLeadSource(lead) {
  const raw =
    lead?.form_name ||
    lead?.custom_fields?.source ||
    lead?.source ||
    '';
  const clean = String(raw).trim();
  if (!clean) return 'Direct / Manual';
  if (clean.toLowerCase() === 'meta' || clean.toLowerCase() === 'facebook') return 'Meta Ads';
  if (clean.toLowerCase() === 'website') return 'Website Forms';
  return clean;
}

const SYSTEM_ACTORS = /^(unassigned|automation|system|bot|webhook|api|ai|workflow|admin\s*bot|none|meta\s*capi|capi|meta\s*webhook|integration|zapier|cron)$/i;

function isHumanSalesActivity(a) {
  if (!a) return false;
  if (['lead_created', 'assignment', 'meta_capi_sent', 'lead_deleted', 'lead_imported'].includes(a.type)) {
    return false;
  }
  if (typeof a.details === 'string' && a.details.includes('Cold Leads Engine')) return false;
  const actor = String(a.user_name || '').trim();
  if (!actor || SYSTEM_ACTORS.test(actor)) return false;
  return true;
}

export function formatCompactCurrency(amount) {
  const n = Number(amount) || 0;
  if (n >= 10000000) return `₹${(n / 10000000).toFixed(1)}Cr`;
  if (n >= 100000) return `₹${(n / 100000).toFixed(1)}L`;
  if (n >= 1000) return `₹${(n / 1000).toFixed(1)}K`;
  return `₹${Math.round(n).toLocaleString('en-IN')}`;
}

export function formatDurationShort(mins) {
  const m = Number(mins) || 0;
  if (m < 1) return '< 1m';
  if (m < 60) return `${Math.round(m)}m`;
  if (m < 1440) return `${(m / 60).toFixed(1).replace(/\.0$/, '')}h`;
  return `${(m / 1440).toFixed(1).replace(/\.0$/, '')}d`;
}

/**
 * Feature flag for Simply Rewind. Keep false until polished and ready to ship.
 */
export const SIMPLY_REWIND_ENABLED = false;

/**
 * Simply Rewind visibility window (disabled while SIMPLY_REWIND_ENABLED is false).
 */
export function isRewindLiveWindow(now = new Date()) {
  if (!SIMPLY_REWIND_ENABLED) return false;
  if (typeof window !== 'undefined') {
    const params = new URLSearchParams(window.location.search);
    if (params.get('rewind') === '1') return true;
    const host = window.location.hostname;
    if (host === 'localhost' || host === '127.0.0.1') return true;
  }
  return (now.getMonth() === 11 && now.getDate() >= 25) || (now.getMonth() === 0 && now.getDate() <= 2);
}

/**
 * Auto-pop modal only during the Dec 25 - Jan 2 live window or explicit ?rewind=1 preview
 * (disabled while SIMPLY_REWIND_ENABLED is false).
 */
export function shouldAutoOpenRewind(now = new Date()) {
  if (!SIMPLY_REWIND_ENABLED) return false;
  if (typeof window !== 'undefined') {
    const params = new URLSearchParams(window.location.search);
    if (params.get('rewind') === '1') return true;
  }
  return (now.getMonth() === 11 && now.getDate() >= 25) || (now.getMonth() === 0 && now.getDate() <= 2);
}

export function getRewindSeenStorageKey(user, companyId, year = getDefaultRewindYear()) {
  const uid = user?.id || user?.email || user?.name || 'anon';
  const cid = companyId || 'default';
  return `crm_rewind_seen_${year}_${cid}_${uid}`;
}

/**
 * Computes real-data Annual Business & Team Rewind statistics.
 */
export function computeWrappedStats({
  leads = [],
  deals = [],
  activities = [],
  followUps = [],
  users = [],
  pipelines = [],
  coldPipelineIds = new Set(),
  adBudget = null,
  companyName = 'Your Workspace',
  period = 'year',
  year = getDefaultRewindYear(),
  targetUser = null
}) {
  const { start, end, label: periodLabel } = getPeriodBounds(period, year);

  // Classify custom pipeline stages from pipelines config
  const entryStageSet = new Set();
  const wonStageSet = new Set();
  const lostStageSet = new Set();

  (pipelines || [])
    .filter((p) => p && p.pipeline_type !== 'cold')
    .forEach((p) => {
      (p.stages || []).forEach((st, idx) => {
        if (!st) return;
        const sId = String(st.id || '').trim().toLowerCase();
        const sLabel = String(st.label || st.name || '').trim().toLowerCase();
        if (idx === 0 || st.is_entry) {
          if (sId) entryStageSet.add(sId);
          if (sLabel) entryStageSet.add(sLabel);
        }
        if (st.is_won || /\b(won|closed[\s_]*won|converted|onboarded|enrolled|deal[\s_]*won|paid|partner onboarded)\b/i.test(sLabel)) {
          if (sId) wonStageSet.add(sId);
          if (sLabel) wonStageSet.add(sLabel);
        }
        if (st.is_lost || /\b(lost|closed[\s_]*lost|not interested|disqualified|rejected|junk|spam|dropped)\b/i.test(sLabel)) {
          if (sId) lostStageSet.add(sId);
          if (sLabel) lostStageSet.add(sLabel);
        }
      });
    });

  const resolvedColdIds = new Set(coldPipelineIds || []);
  (pipelines || []).forEach((p) => {
    if (p?.pipeline_type === 'cold' && p?.id) resolvedColdIds.add(p.id);
  });

  const isColdLead = (lead) => {
    if (!lead) return false;
    if (lead.pipeline_type === 'cold') return true;
    if (lead.pipeline_id && resolvedColdIds.has(lead.pipeline_id)) return true;
    const src = String(lead.form_name || lead.custom_fields?.source || lead.source || '').toLowerCase();
    return src.includes('discovery') || src.includes('google maps');
  };

  const coldLeadIds = new Set(
    (leads || []).filter((l) => isColdLead(l) && l.id).map((l) => String(l.id))
  );

  // Track which leads have genuine human sales interactions
  const leadsWithHumanActivity = new Set();
  const earliestTouchByLeadId = new Map();
  const earliestTouchByLeadName = new Map();

  (activities || []).forEach((a) => {
    if (!isHumanSalesActivity(a)) return;
    if (a.lead_id && coldLeadIds.has(String(a.lead_id))) return;
    if (a.lead_id) leadsWithHumanActivity.add(String(a.lead_id));
    const ts = parseDateSafe(a.created_at)?.getTime();
    if (!ts) return;
    if (a.lead_id) {
      const k = String(a.lead_id);
      const prev = earliestTouchByLeadId.get(k);
      if (!prev || ts < prev) earliestTouchByLeadId.set(k, ts);
    }
    if (a.lead_name) {
      const nk = String(a.lead_name).toLowerCase().trim();
      const prev = earliestTouchByLeadName.get(nk);
      if (!prev || ts < prev) earliestTouchByLeadName.set(nk, ts);
    }
  });

  const isWonLead = (leadOrStage) => {
    if (!leadOrStage) return false;
    const isObj = typeof leadOrStage === 'object';
    if (isObj && String(leadOrStage.status || '').toLowerCase().trim() === 'won') return true;
    const stageRaw = isObj ? String(leadOrStage.stage || '') : String(leadOrStage || '');
    const stageLower = stageRaw.toLowerCase().trim();
    if (!stageLower) return false;
    if (wonStageSet.has(stageLower)) return true;
    if (!/^stage[\s_-]*\d+/i.test(stageRaw) && /\b(won|closed[\s_]*won|converted|enrolled|deal[\s_]*won|paid|onboarded)\b/i.test(stageLower)) {
      return true;
    }
    return false;
  };

  const isContactedOrProgressed = (lead) => {
    if (!lead) return false;
    const stageRaw = String(lead.stage || '').trim();
    const stageLower = stageRaw.toLowerCase();
    const hasTouch = lead.id && leadsWithHumanActivity.has(String(lead.id));

    if (/\b(junk|spam|duplicate)\b/i.test(stageLower)) return false;
    if (hasTouch) return true;
    if (!stageLower) return false;
    if (entryStageSet.has(stageLower)) return false;
    if (/^(new|new leads?|unassigned|cold|imported|duplicate|prospect|discovered|scraped|raw)$/i.test(stageLower)) {
      return false;
    }
    if (lostStageSet.has(stageLower)) return false;
    if (/^stage[\s_-]*\d+/i.test(stageRaw) && entryStageSet.size === 0) {
      return false;
    }
    return true;
  };

  const leadById = new Map((leads || []).filter((l) => l && l.id).map((l) => [String(l.id), l]));

  const resolveFollowUpRepName = (f) => {
    const direct = String(f?.assigned_to || f?.assignedTo || '').trim();
    if (direct && !SYSTEM_ACTORS.test(direct)) return direct;
    const linked = f?.lead_id ? leadById.get(String(f.lead_id)) : null;
    const linkedRep = String(linked?.assigned_to || linked?.assignedTo || '').trim();
    if (linkedRep && !SYSTEM_ACTORS.test(linkedRep)) return linkedRep;
    const creator = String(f?.created_by || '').trim();
    if (creator && !SYSTEM_ACTORS.test(creator)) return creator;
    return '';
  };

  const scopedLeads = (leads || []).filter((l) => {
    if (isColdLead(l)) return false;
    if (targetUser && !isLeadAssignedToUser(l, targetUser)) return false;
    const dt = parseDateSafe(l.created_at || l.date);
    return isInBounds(dt, start, end);
  });

  // Fallback gracefully if workspace only has leads outside exact year bounds
  const effectiveLeads =
    scopedLeads.length > 0
      ? scopedLeads
      : (leads || []).filter((l) => !isColdLead(l) && (!targetUser || isLeadAssignedToUser(l, targetUser)));

  const effectiveActivities = (activities || []).filter((a) => {
    if (!isHumanSalesActivity(a)) return false;
    if (a.lead_id && coldLeadIds.has(String(a.lead_id))) return false;
    const dt = parseDateSafe(a.created_at);
    const inPeriod = scopedLeads.length > 0 ? isInBounds(dt, start, end) : true;
    if (!inPeriod) return false;
    if (!targetUser) return true;
    const uName = (targetUser.name || '').toLowerCase().trim();
    const actUser = (a.user_name || '').toLowerCase().trim();
    return Boolean(uName && actUser && (actUser === uName || actUser.includes(uName.split(' ')[0])));
  });

  const effectiveFollowUps = (followUps || []).filter((f) => {
    if (f.lead_id && coldLeadIds.has(String(f.lead_id))) return false;
    const dt = parseDateSafe(f.created_at || f.due_date);
    const inPeriod = scopedLeads.length > 0 ? isInBounds(dt, start, end) : true;
    if (!inPeriod) return false;
    if (!targetUser) return true;
    const uName = (targetUser.name || '').toLowerCase().trim();
    const repName = resolveFollowUpRepName(f).toLowerCase();
    const creatorName = String(f.created_by || '').toLowerCase().trim();
    const first = uName.split(' ')[0];
    return Boolean(
      uName &&
        ((repName && (repName === uName || (first && repName.includes(first)))) ||
          (creatorName && (creatorName === uName || (first && creatorName.includes(first)))))
    );
  });

  const effectiveDeals = (deals || []).filter((d) => {
    const dt = parseDateSafe(d.created_at || d.date);
    const inPeriod = scopedLeads.length > 0 ? isInBounds(dt, start, end) : true;
    if (!inPeriod) return false;
    if (!targetUser) return true;
    const uName = (targetUser.name || '').toLowerCase().trim();
    const dOwner = (d.assigned_to || d.assignedTo || d.owner || '').toLowerCase().trim();
    return Boolean(uName && dOwner && (dOwner === uName || dOwner.includes(uName.split(' ')[0])));
  });

  // 1. Lead volume, progression & deals
  const totalLeads = effectiveLeads.length;
  const progressedLeads = effectiveLeads.filter((l) => isContactedOrProgressed(l)).length;
  const wonLeads = effectiveLeads.filter((l) => isWonLead(l));
  const wonDeals = effectiveDeals.filter((d) => String(d.status || d.stage || '').toLowerCase() === 'won');
  const wonDealLeadIds = new Set(wonDeals.map((d) => d.lead_id).filter(Boolean).map(String));

  const totalDealsWon = Math.max(wonDeals.length, wonLeads.length);
  const dealsRevenue = wonDeals.reduce((sum, d) => sum + (Number(d.value || d.amount) || 0), 0);
  const wonLeadsRevenue = wonLeads
    .filter((l) => !l.id || !wonDealLeadIds.has(String(l.id)))
    .reduce((sum, l) => sum + (Number(l.value || l.deal_value) || 0), 0);
  const totalRevenue = dealsRevenue + wonLeadsRevenue;

  const biggestDeal = wonDeals.reduce(
    (best, d) => ((Number(d.value || d.amount) || 0) > (Number(best?.value || best?.amount) || 0) ? d : best),
    null
  );
  const conversionRate = totalLeads > 0 ? Math.round((totalDealsWon / totalLeads) * 100) : 0;
  const contactRate = totalLeads > 0 ? Math.round((progressedLeads / totalLeads) * 100) : 0;

  // 2. Speed-to-Lead Metrics (time from lead.created_at to earliest human activity)
  const responseSamples = [];
  const maxResponseDeltaMs = 30 * 24 * 60 * 60 * 1000;
  effectiveLeads.forEach((l) => {
    const createdTs = parseDateSafe(l.created_at || l.date)?.getTime();
    if (!createdTs) return;
    const byId = l.id ? earliestTouchByLeadId.get(String(l.id)) : null;
    const byName = l.name ? earliestTouchByLeadName.get(String(l.name).toLowerCase().trim()) : null;
    const firstTouchTs = byId || byName || null;
    if (!firstTouchTs) return;
    const delta = firstTouchTs - createdTs;
    if (delta >= 10000 && delta <= maxResponseDeltaMs) {
      responseSamples.push({
        minutes: delta / 60000,
        leadName: l.name || 'Lead'
      });
    }
  });

  responseSamples.sort((a, b) => a.minutes - b.minutes);
  const hasSpeedData = responseSamples.length > 0;
  const fastestSample = responseSamples[0] || null;
  const medianSample = hasSpeedData
    ? responseSamples[Math.floor(responseSamples.length / 2)]
    : null;
  const withinHourCount = responseSamples.filter((s) => s.minutes <= 60).length;
  const withinHourPct = hasSpeedData ? Math.round((withinHourCount / responseSamples.length) * 100) : 0;

  let speedTierBadge = 'Steady Cadence';
  if (hasSpeedData) {
    if (medianSample.minutes <= 30) speedTierBadge = 'Lightning Response';
    else if (medianSample.minutes <= 360) speedTierBadge = 'Same-Day Velocity';
  }

  const speedStats = {
    hasSpeedData,
    sampleCount: responseSamples.length,
    fastestMinutes: fastestSample?.minutes ?? null,
    fastestFormatted: fastestSample ? formatDurationShort(fastestSample.minutes) : '—',
    fastestLeadName: fastestSample?.leadName || null,
    medianMinutes: medianSample?.minutes ?? null,
    medianFormatted: medianSample ? formatDurationShort(medianSample.minutes) : '—',
    withinHourCount,
    withinHourPct,
    tierBadge: speedTierBadge
  };

  // 3. Monthly distribution & peak month
  const monthlyCounts = Array(12).fill(0);
  const dayCounts = Array(7).fill(0);
  effectiveLeads.forEach((l) => {
    const dt = parseDateSafe(l.created_at || l.date);
    if (!dt) return;
    monthlyCounts[dt.getMonth()] += 1;
    dayCounts[dt.getDay()] += 1;
  });
  effectiveActivities.forEach((a) => {
    const dt = parseDateSafe(a.created_at);
    if (dt) dayCounts[dt.getDay()] += 1;
  });

  let peakMonthIdx = 0;
  monthlyCounts.forEach((c, idx) => {
    if (c > monthlyCounts[peakMonthIdx]) peakMonthIdx = idx;
  });
  const peakMonthName = MONTH_NAMES[peakMonthIdx];
  const peakMonthCount = monthlyCounts[peakMonthIdx];
  const prevMonthIdx = (peakMonthIdx + 11) % 12;
  const prevMonthCount = monthlyCounts[prevMonthIdx];
  const peakMultiplier =
    prevMonthCount > 0 && peakMonthCount > prevMonthCount
      ? (peakMonthCount / prevMonthCount).toFixed(1)
      : null;

  let peakDayIdx = 0;
  dayCounts.forEach((c, idx) => {
    if (c > dayCounts[peakDayIdx]) peakDayIdx = idx;
  });
  const peakDayName = DAY_NAMES[peakDayIdx];

  // 4. Channel Volume, Conversion Quality & Meta CPL
  const sourceStatsMap = {};
  effectiveLeads.forEach((l) => {
    const src = resolveLeadSource(l);
    if (!sourceStatsMap[src]) {
      sourceStatsMap[src] = { name: src, count: 0, progressed: 0, won: 0 };
    }
    sourceStatsMap[src].count += 1;
    if (isContactedOrProgressed(l)) sourceStatsMap[src].progressed += 1;
    if (isWonLead(l)) sourceStatsMap[src].won += 1;
  });

  const sortedSources = Object.values(sourceStatsMap)
    .map((s) => ({
      ...s,
      share: totalLeads > 0 ? Math.round((s.count / totalLeads) * 100) : 0,
      engagementRate: s.count > 0 ? Math.round((s.progressed / s.count) * 100) : 0,
      winRate: s.count > 0 ? Math.round((s.won / s.count) * 100) : 0
    }))
    .sort((a, b) => b.count - a.count);

  const topSource = sortedSources[0] || { name: 'Direct', count: 0, share: 0, engagementRate: 0, winRate: 0 };

  const qualityPool = sortedSources.filter((s) => s.count >= 2);
  const bestConvertingSource = (qualityPool.length > 0 ? [...qualityPool] : [...sortedSources])
    .sort((a, b) => {
      const aMetric = totalDealsWon > 0 ? a.winRate : a.engagementRate;
      const bMetric = totalDealsWon > 0 ? b.winRate : b.engagementRate;
      if (bMetric !== aMetric) return bMetric - aMetric;
      return b.count - a.count;
    })[0] || null;

  let metaStats = null;
  if (!targetUser && adBudget) {
    const metaLeads = effectiveLeads.filter((l) => {
      const src = String(l.form_name || l.source || l.custom_fields?.source || '').toLowerCase();
      return Boolean(l.form_id || l.leadgen_id || src.includes('meta') || src.includes('facebook') || src.includes('form'));
    });
    const amountSpent = Number(adBudget.amountSpent) || 0;
    const cpl = metaLeads.length > 0 && amountSpent > 0 ? Math.round(amountSpent / metaLeads.length) : null;
    if (amountSpent > 0 || metaLeads.length > 0) {
      metaStats = {
        metaLeadsCount: metaLeads.length,
        amountSpent,
        cpl
      };
    }
  }

  // 5. Follow-ups & activity discipline
  const completedFollowUps = effectiveFollowUps.filter((f) => f.status === 'completed').length;
  const totalFollowUps = effectiveFollowUps.length;
  const followUpRate =
    totalFollowUps > 0 ? Math.round((completedFollowUps / totalFollowUps) * 100) : 0;
  const totalActions = effectiveActivities.length;

  // 6. Team contributions (for Business Rewind)
  const repMap = {};
  const aliasToKey = {};
  const firstNameCounts = {};

  (users || []).forEach((u) => {
    const clean = String(u?.name || '').trim();
    if (!clean || SYSTEM_ACTORS.test(clean)) return;
    const first = clean.toLowerCase().split(/\s+/)[0];
    if (first) firstNameCounts[first] = (firstNameCounts[first] || 0) + 1;
  });

  (users || []).forEach((u) => {
    const clean = String(u?.name || '').trim();
    if (!clean || SYSTEM_ACTORS.test(clean)) return;
    const key = clean.toLowerCase();
    repMap[key] = {
      name: clean,
      role: String(u.role || 'user').toLowerCase(),
      leads: 0,
      progressed: 0,
      actions: 0,
      followUpsDone: 0
    };
    aliasToKey[key] = key;
    if (u.email) aliasToKey[String(u.email).toLowerCase().trim()] = key;
    if (u.id) aliasToKey[String(u.id).toLowerCase().trim()] = key;
    const first = key.split(/\s+/)[0];
    if (first && firstNameCounts[first] === 1) {
      aliasToKey[first] = key;
    }
  });

  const ensureRep = (name) => {
    const clean = String(name || '').trim();
    if (!clean || SYSTEM_ACTORS.test(clean)) return null;
    const rawKey = clean.toLowerCase();
    const key = aliasToKey[rawKey] || rawKey;
    if (!repMap[key]) {
      repMap[key] = { name: clean, role: 'user', leads: 0, progressed: 0, actions: 0, followUpsDone: 0 };
    }
    return repMap[key];
  };

  (scopedLeads.length > 0
    ? leads.filter((l) => !isColdLead(l) && isInBounds(parseDateSafe(l.created_at || l.date), start, end))
    : leads.filter((l) => !isColdLead(l))
  ).forEach((l) => {
    const rep = ensureRep(l.assigned_to || l.assignedTo);
    if (!rep) return;
    rep.leads += 1;
    if (isContactedOrProgressed(l)) rep.progressed += 1;
  });

  (activities || []).forEach((a) => {
    if (!isHumanSalesActivity(a)) return;
    if (a.lead_id && coldLeadIds.has(String(a.lead_id))) return;
    const dt = parseDateSafe(a.created_at);
    if (scopedLeads.length > 0 && !isInBounds(dt, start, end)) return;
    const rep = ensureRep(a.user_name);
    if (rep) rep.actions += 1;
  });

  (followUps || []).forEach((f) => {
    if (f.status !== 'completed') return;
    if (f.lead_id && coldLeadIds.has(String(f.lead_id))) return;
    const dt = parseDateSafe(f.created_at || f.due_date);
    if (scopedLeads.length > 0 && !isInBounds(dt, start, end)) return;
    const repName = resolveFollowUpRepName(f);
    const rep = ensureRep(repName);
    if (rep) rep.followUpsDone += 1;
  });

  const allReps = Object.values(repMap).filter(
    (r) => r.progressed > 0 || r.actions > 0 || r.followUpsDone > 0
  );
  const hasNonAdminReps = allReps.some((r) => r.role !== 'admin');

  const topReps = allReps
    .filter((r) => {
      if (r.role === 'admin' && hasNonAdminReps && r.followUpsDone === 0 && r.actions < 15 && r.leads > totalLeads * 0.25) {
        return false;
      }
      return true;
    })
    .map((r) => {
      let highlight = 'Consistent Contributor';
      if (r.followUpsDone >= 5 && r.followUpsDone >= r.progressed) {
        highlight = 'Follow-Up Champion';
      } else if (r.progressed >= 10) {
        highlight = 'Conversation Builder';
      } else if (r.actions >= 10) {
        highlight = 'Momentum Driver';
      }
      return {
        ...r,
        highlight,
        score: r.actions * 3 + r.followUpsDone * 3 + r.progressed * 1.5 + r.leads * 0.2
      };
    })
    .sort((a, b) => b.score - a.score)
    .slice(0, 12);

  const isBusiness = !targetUser;

  // 7. Sales Persona classification
  let persona = {
    title: 'The Pipeline Architect',
    badge: 'Consistent Builder',
    blurb: isBusiness
      ? 'The team kept leads moving steadily across stages with balanced pipeline coverage.'
      : 'You kept leads moving steadily across stages with balanced pipeline coverage.'
  };
  if (followUpRate >= 75 && completedFollowUps >= 5) {
    persona = {
      title: 'The Follow-Up Machine',
      badge: `${followUpRate}% Follow-Up Rate`,
      blurb: isBusiness
        ? 'No prospect slipped through the cracks. Consistent follow-up discipline carried the pipeline.'
        : 'No prospect slipped through the cracks. Your follow-up discipline carried the pipeline.'
    };
  } else if (conversionRate >= 15 && totalDealsWon >= 3) {
    persona = {
      title: 'The Closer',
      badge: `${conversionRate}% Win Rate`,
      blurb: 'High-conviction conversations turned pipeline volume into real closed outcomes.'
    };
  } else if (hasSpeedData && medianSample.minutes <= 30) {
    persona = {
      title: 'The First Responder',
      badge: `${speedStats.medianFormatted} Median Touch`,
      blurb: isBusiness
        ? 'Rapid first outreach gave prospects answers while intent was highest.'
        : 'Rapid first outreach gave your prospects answers while intent was highest.'
    };
  } else if (contactRate >= 65 && totalLeads >= 10) {
    persona = {
      title: 'The Speed Connector',
      badge: `${contactRate}% Engaged`,
      blurb: isBusiness
        ? 'Fast outreach kept New Leads moving straight into active conversations.'
        : 'Fast outreach kept your New Leads column moving straight into active conversations.'
    };
  } else if (totalLeads >= 100) {
    persona = {
      title: 'The Growth Engine',
      badge: `${totalLeads.toLocaleString()} Leads`,
      blurb: isBusiness
        ? 'High-volume acquisition powered the funnel across multiple channels.'
        : 'High-volume acquisition powered your funnel across multiple channels.'
    };
  }

  const peakNarrative =
    peakMonthCount > 0
      ? `${peakMonthName} was ${isBusiness ? `${companyName}'s` : 'your'} biggest month with ${peakMonthCount.toLocaleString()} leads${
          peakMultiplier ? ` (${peakMultiplier}x more than ${MONTH_NAMES[prevMonthIdx]})` : ''
        }.`
      : `${isBusiness ? 'The' : 'Your'} pipeline stayed active across ${periodLabel}.`;

  const sourceNarrative =
    topSource.count > 0
      ? `${topSource.name} was ${isBusiness ? `${companyName}'s` : 'your'} #1 volume channel (${topSource.share}% of leads).`
      : 'The team captured leads across multiple channels.';

  // 8. Tenure & H2 vs H1 growth
  const now = new Date();
  let tenureDays = null;
  if (targetUser) {
    const joinedDate =
      parseDateSafe(targetUser.created_at || targetUser.joined_at || targetUser.createdAt) ||
      effectiveLeads.map((l) => parseDateSafe(l.created_at || l.date)).filter(Boolean).sort((a, b) => a - b)[0] ||
      effectiveActivities.map((a) => parseDateSafe(a.created_at)).filter(Boolean).sort((a, b) => a - b)[0] ||
      null;
    if (joinedDate) {
      tenureDays = Math.max(1, Math.round((now - joinedDate) / (1000 * 60 * 60 * 24)));
    }
  }

  let growthPct = null;
  const h1Score = monthlyCounts.slice(0, 6).reduce((s, c) => s + c, 0);
  const h2Score = monthlyCounts.slice(6, 12).reduce((s, c) => s + c, 0);
  if (h1Score >= 3 && h2Score > h1Score) {
    growthPct = Math.round(((h2Score - h1Score) / h1Score) * 100);
  }

  // 9. Adaptive Story Hero
  const totalTouchpoints = completedFollowUps + totalActions;
  let situation = 'top_performer';
  let story = null;

  if (targetUser && tenureDays !== null && tenureDays <= 90 && totalDealsWon === 0) {
    situation = 'new_joinee';
    story = {
      situation,
      kicker: 'YOUR JOURNEY JUST BEGAN',
      headline: `${progressedLeads > 0 ? progressedLeads : totalLeads} leads engaged in ${tenureDays} days.`,
      heroValue: `${tenureDays}`,
      heroUnit: tenureDays === 1 ? 'day in the team' : 'days in the team',
      narrative: "You've already started building relationships and learning the rhythm of the business."
    };
  } else if (growthPct !== null && growthPct >= 10) {
    situation = 'improved';
    story = {
      situation,
      kicker: isBusiness ? 'MOMENTUM SURGE' : 'PERSONAL GROWTH',
      headline: isBusiness ? 'Look how far the team has come.' : "Look how far you've come.",
      heroValue: `+${growthPct}%`,
      heroUnit: 'H2 growth over H1',
      narrative: isBusiness
        ? 'Pipeline activity accelerated across the second half of the year.'
        : 'Your pipeline activity accelerated across the second half of the year.'
    };
  } else if (totalDealsWon === 0 && (completedFollowUps > 0 || progressedLeads > 0 || totalActions > 0)) {
    situation = 'no_deals_yet';
    const useFollowUps = completedFollowUps >= progressedLeads && completedFollowUps > 0;
    const useConversations = !useFollowUps && progressedLeads > 0;
    const heroNum = useFollowUps ? completedFollowUps : useConversations ? progressedLeads : totalActions;
    const heroUnit = useFollowUps
      ? 'follow-ups completed'
      : useConversations
        ? 'leads engaged'
        : 'pipeline actions';
    story = {
      situation,
      kicker: 'CONTRIBUTION & MOMENTUM',
      headline: isBusiness ? `${companyName} showed up for every lead.` : 'You showed up for every lead.',
      heroValue: heroNum.toLocaleString(),
      heroUnit,
      narrative: `${progressedLeads.toLocaleString()} conversations actively progressed through your pipeline.`
    };
  } else if ((totalTouchpoints >= 15 || contactRate >= 50) && conversionRate < 10) {
    situation = 'high_activity_low_conv';
    story = {
      situation,
      kicker: 'CONSISTENCY IN ACTION',
      headline: 'Consistency builds momentum.',
      heroValue: totalTouchpoints.toLocaleString(),
      heroUnit: 'pipeline touchpoints',
      narrative: `${isBusiness ? 'The team' : 'You'} stayed persistent across ${progressedLeads.toLocaleString()} active conversations.`
    };
  } else {
    situation = 'top_performer';
    story = {
      situation,
      kicker: 'ACHIEVEMENT & IMPACT',
      headline: isBusiness ? `${companyName} turned momentum into milestones.` : 'You turned momentum into milestones.',
      heroValue: totalRevenue > 0 ? formatCompactCurrency(totalRevenue) : totalDealsWon.toLocaleString(),
      heroUnit:
        totalRevenue > 0
          ? `closed across ${totalDealsWon} ${totalDealsWon === 1 ? 'deal' : 'deals'}`
          : totalDealsWon === 1
            ? 'deal won'
            : 'deals won',
      narrative: isBusiness
        ? 'From first outreach to final close, consistency delivered real results.'
        : 'From first outreach to final close, your consistency delivered real results.'
    };
  }

  const isPassiveAdminOnly =
    Boolean(targetUser) &&
    String(targetUser.role || '').toLowerCase() === 'admin' &&
    totalActions < 3 &&
    completedFollowUps === 0 &&
    totalDealsWon === 0 &&
    progressedLeads < 3;

  const hasEnoughData =
    !isPassiveAdminOnly &&
    (totalLeads >= 3 || totalActions >= 3 || completedFollowUps > 0 || totalDealsWon > 0);

  return {
    companyName,
    periodLabel,
    targetUserName: targetUser?.name || null,
    isPrivateByDefault: Boolean(targetUser),
    hasEnoughData,
    tenureDays,
    growthPct,
    story,
    totalLeads,
    progressedLeads,
    contactRate,
    totalDealsWon,
    totalRevenue,
    biggestDeal,
    conversionRate,
    speedStats,
    monthlySeries: SHORT_MONTHS.map((m, i) => ({ label: m, count: monthlyCounts[i] })),
    peakMonthName,
    peakMonthCount,
    peakDayName,
    peakNarrative,
    topSource,
    topSourcesList: sortedSources.slice(0, 4),
    bestConvertingSource,
    metaStats,
    sourceNarrative,
    completedFollowUps,
    totalFollowUps,
    followUpRate,
    totalActions,
    topReps,
    persona
  };
}
