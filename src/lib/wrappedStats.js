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

export function getPeriodBounds(period = 'year', year = new Date().getFullYear()) {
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

function isWonStage(stage) {
  const s = String(stage || '').toLowerCase();
  return /\b(won|closed_won|converted|enrolled|booked|deal_won|paid)\b/.test(s);
}

function isContactedOrProgressed(stage) {
  const s = String(stage || '').toLowerCase();
  return s && !/\b(new|unassigned|junk|spam|cold|imported|duplicate|prospect|discovered|scraped|raw)\b/.test(s);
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

function isUntouchedDiscoveryLead(lead) {
  const src = String(lead?.form_name || lead?.custom_fields?.source || lead?.source || '').toLowerCase();
  if (!src.includes('discovery')) return false;
  return !isContactedOrProgressed(lead?.stage);
}

export function formatCompactCurrency(amount) {
  const n = Number(amount) || 0;
  if (n >= 10000000) return `₹${(n / 10000000).toFixed(1)}Cr`;
  if (n >= 100000) return `₹${(n / 100000).toFixed(1)}L`;
  if (n >= 1000) return `₹${(n / 1000).toFixed(1)}K`;
  return `₹${Math.round(n).toLocaleString('en-IN')}`;
}

/**
 * Simply Rewind goes live 1 week before year-end (Dec 25 - Dec 31).
 */
export function isRewindLiveWindow(now = new Date()) {
  if (typeof window !== 'undefined') {
    const params = new URLSearchParams(window.location.search);
    if (params.get('rewind') === '1') return true;
  }
  return now.getMonth() === 11 && now.getDate() >= 25;
}

export function getRewindSeenStorageKey(user, companyId, year = new Date().getFullYear()) {
  const uid = user?.id || user?.email || user?.name || 'anon';
  const cid = companyId || 'default';
  return `crm_rewind_seen_${year}_${cid}_${uid}`;
}

/**
 * Computes real-data Business & Team Wrapped statistics for a period & optional rep filter.
 */
export function computeWrappedStats({
  leads = [],
  deals = [],
  activities = [],
  followUps = [],
  users = [],
  coldPipelineIds = new Set(),
  companyName = 'Your Workspace',
  period = 'year',
  year = new Date().getFullYear(),
  targetUser = null
}) {
  const { start, end, label: periodLabel } = getPeriodBounds(period, year);

  const isColdLead = (lead) => {
    if (!lead) return false;
    if (lead.pipeline_id && coldPipelineIds?.has?.(lead.pipeline_id)) return true;
    const src = String(lead.form_name || lead.custom_fields?.source || lead.source || '').toLowerCase();
    return src.includes('discovery') || src.includes('google maps');
  };

  const coldLeadIds = new Set(
    (leads || []).filter((l) => isColdLead(l) && l.id).map((l) => l.id)
  );

  const scopedLeads = (leads || []).filter((l) => {
    if (isColdLead(l)) return false;
    if (targetUser && !isLeadAssignedToUser(l, targetUser)) return false;
    const dt = parseDateSafe(l.created_at || l.date);
    return isInBounds(dt, start, end);
  });

  // If no leads in the exact calendar year (e.g. demo/test data), gracefully include all matching leads
  const effectiveLeads =
    scopedLeads.length > 0
      ? scopedLeads
      : (leads || []).filter((l) => !isColdLead(l) && (!targetUser || isLeadAssignedToUser(l, targetUser)));

  const effectiveActivities = (activities || []).filter((a) => {
    if (!isHumanSalesActivity(a)) return false;
    if (a.lead_id && coldLeadIds.has(a.lead_id)) return false;
    const dt = parseDateSafe(a.created_at);
    const inPeriod = scopedLeads.length > 0 ? isInBounds(dt, start, end) : true;
    if (!inPeriod) return false;
    if (!targetUser) return true;
    const uName = (targetUser.name || '').toLowerCase().trim();
    const actUser = (a.user_name || '').toLowerCase().trim();
    return Boolean(uName && actUser && (actUser === uName || actUser.includes(uName.split(' ')[0])));
  });

  const effectiveFollowUps = (followUps || []).filter((f) => {
    if (f.lead_id && coldLeadIds.has(f.lead_id)) return false;
    const dt = parseDateSafe(f.created_at || f.due_date);
    const inPeriod = scopedLeads.length > 0 ? isInBounds(dt, start, end) : true;
    if (!inPeriod) return false;
    if (!targetUser) return true;
    const uName = (targetUser.name || '').toLowerCase().trim();
    const fuUser = (f.assigned_to || f.assignedTo || '').toLowerCase().trim();
    return Boolean(uName && fuUser && (fuUser === uName || fuUser.includes(uName.split(' ')[0])));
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
  const progressedLeads = effectiveLeads.filter((l) => isContactedOrProgressed(l.stage)).length;
  const wonLeadsCount = effectiveLeads.filter((l) => isWonStage(l.stage)).length;
  const wonDeals = effectiveDeals.filter((d) => String(d.status || d.stage || '').toLowerCase() === 'won');
  const totalDealsWon = Math.max(wonDeals.length, wonLeadsCount);
  const totalRevenue = wonDeals.reduce((sum, d) => sum + (Number(d.value || d.amount) || 0), 0);
  const biggestDeal = wonDeals.reduce(
    (best, d) => ((Number(d.value || d.amount) || 0) > (Number(best?.value || best?.amount) || 0) ? d : best),
    null
  );
  const conversionRate = totalLeads > 0 ? Math.round((totalDealsWon / totalLeads) * 100) : 0;
  const contactRate = totalLeads > 0 ? Math.round((progressedLeads / totalLeads) * 100) : 0;

  // 2. Monthly distribution & peak month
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

  // 3. Top lead source
  const sourceCounts = {};
  effectiveLeads.forEach((l) => {
    const src = resolveLeadSource(l);
    sourceCounts[src] = (sourceCounts[src] || 0) + 1;
  });
  const sortedSources = Object.entries(sourceCounts).sort((a, b) => b[1] - a[1]);
  const topSource = sortedSources[0]
    ? {
        name: sortedSources[0][0],
        count: sortedSources[0][1],
        share: totalLeads > 0 ? Math.round((sortedSources[0][1] / totalLeads) * 100) : 0
      }
    : { name: 'Direct', count: 0, share: 0 };

  // 4. Follow-ups & activity discipline
  const completedFollowUps = effectiveFollowUps.filter((f) => f.status === 'completed').length;
  const totalFollowUps = effectiveFollowUps.length;
  const followUpRate =
    totalFollowUps > 0 ? Math.round((completedFollowUps / totalFollowUps) * 100) : 0;
  const totalActions = effectiveActivities.length;

  // 5. Team contributions (for Workspace Wrapped)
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
    if (isContactedOrProgressed(l.stage)) rep.progressed += 1;
  });

  (activities || []).forEach((a) => {
    if (!isHumanSalesActivity(a)) return;
    if (a.lead_id && coldLeadIds.has(a.lead_id)) return;
    const dt = parseDateSafe(a.created_at);
    if (scopedLeads.length > 0 && !isInBounds(dt, start, end)) return;
    const rep = ensureRep(a.user_name);
    if (rep) rep.actions += 1;
  });

  (followUps || []).forEach((f) => {
    if (f.status !== 'completed') return;
    const dt = parseDateSafe(f.created_at || f.due_date);
    if (scopedLeads.length > 0 && !isInBounds(dt, start, end)) return;
    const rep = ensureRep(f.assigned_to || f.assignedTo);
    if (rep) rep.followUpsDone += 1;
  });

  const allReps = Object.values(repMap).filter(
    (r) => r.progressed > 0 || r.actions > 0 || r.followUpsDone > 0
  );
  const hasNonAdminReps = allReps.some((r) => r.role !== 'admin');

  const topReps = allReps
    .filter((r) => {
      // Exclude bulk-assigned admin owners (>25% of all leads) who aren't doing sales follow-ups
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

  // 6. Sales Persona classification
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

  // 7. Narrative storytelling lines
  const peakNarrative =
    peakMonthCount > 0
      ? `${peakMonthName} was ${isBusiness ? `${companyName}'s` : 'your'} biggest month with ${peakMonthCount.toLocaleString()} leads${
          peakMultiplier ? ` (${peakMultiplier}x more than ${MONTH_NAMES[prevMonthIdx]})` : ''
        }.`
      : `${isBusiness ? 'The' : 'Your'} pipeline stayed active across ${periodLabel}.`;

  const sourceNarrative =
    topSource.count > 0
      ? `${topSource.name} was ${isBusiness ? `${companyName}'s` : 'your'} #1 acquisition channel, driving ${topSource.share}% of all leads.`
      : `The team captured leads across multiple channels.`;

  // 8. Tenure & self-vs-self growth (never compare a new joinee against a year-long rep)
  const now = new Date();
  let tenureDays = null;
  if (targetUser) {
    const joinedDate =
      parseDateSafe(targetUser.created_at || targetUser.joined_at || targetUser.createdAt) ||
      effectiveLeads
        .map((l) => parseDateSafe(l.created_at || l.date))
        .filter(Boolean)
        .sort((a, b) => a - b)[0] ||
      effectiveActivities
        .map((a) => parseDateSafe(a.created_at))
        .filter(Boolean)
        .sort((a, b) => a - b)[0] ||
      null;
    if (joinedDate) {
      tenureDays = Math.max(1, Math.round((now - joinedDate) / (1000 * 60 * 60 * 24)));
    }
  }

  let growthPct = null;
  if (period === 'Q2' || period === 'Q3' || period === 'Q4') {
    const prevPeriod = period === 'Q2' ? 'Q1' : period === 'Q3' ? 'Q2' : 'Q3';
    const prevBounds = getPeriodBounds(prevPeriod, year);
    const prevLeads = (leads || []).filter((l) => {
      if (targetUser && !isLeadAssignedToUser(l, targetUser)) return false;
      return isInBounds(parseDateSafe(l.created_at || l.date), prevBounds.start, prevBounds.end);
    });
    const prevEngaged = prevLeads.filter((l) => isContactedOrProgressed(l.stage)).length;
    const prevActs = (activities || []).filter((a) => {
      if (!isInBounds(parseDateSafe(a.created_at), prevBounds.start, prevBounds.end)) return false;
      if (!targetUser) return true;
      const uName = (targetUser.name || '').toLowerCase().trim();
      const actUser = (a.user_name || a.assigned_to || '').toLowerCase().trim();
      return Boolean(uName && actUser && (actUser === uName || actUser.includes(uName.split(' ')[0])));
    }).length;
    const prevScore = prevEngaged + prevActs;
    const currScore = progressedLeads + totalActions;
    if (prevScore >= 3 && currScore > prevScore) {
      growthPct = Math.round(((currScore - prevScore) / prevScore) * 100);
    }
  } else if (period === 'year') {
    const h1Score = monthlyCounts.slice(0, 6).reduce((s, c) => s + c, 0);
    const h2Score = monthlyCounts.slice(6, 12).reduce((s, c) => s + c, 0);
    if (h1Score >= 3 && h2Score > h1Score) {
      growthPct = Math.round(((h2Score - h1Score) / h1Score) * 100);
    }
  }

  // 9. Inclusive situational story & 3 pillars (Achievement, Growth, Potential)
  const totalTouchpoints = completedFollowUps + totalActions;
  let situation = 'top_performer';
  let story = null;

  if (targetUser && tenureDays !== null && tenureDays <= 90 && totalDealsWon === 0) {
    situation = 'new_joinee';
    story = {
      situation,
      kicker: 'YOUR JOURNEY JUST BEGAN',
      headline: 'Your journey just began!',
      heroValue: `${tenureDays}`,
      heroUnit: tenureDays === 1 ? 'day in the team' : 'days in the team',
      narrative:
        "You've already started building relationships and learning the rhythm of the business.",
      nextChapter: `${year + 1} is your next chapter.`,
      pillars: {
        achievement: {
          hero: `${progressedLeads > 0 ? progressedLeads : totalLeads}`,
          label:
            progressedLeads > 0
              ? `${progressedLeads === 1 ? 'conversation' : 'conversations'} started`
              : `${totalLeads === 1 ? 'lead' : 'leads'} in your pipeline`
        },
        growth: {
          hero: `${tenureDays}d`,
          label: 'building momentum with the team'
        },
        potential: {
          hero: `${year + 1}`,
          label: 'your first closed milestone ahead'
        }
      }
    };
  } else if (growthPct !== null && growthPct >= 10) {
    situation = 'improved';
    story = {
      situation,
      kicker: isBusiness ? 'TEAM GROWTH' : 'PERSONAL GROWTH',
      headline: isBusiness ? 'Look how far the team has come!' : "Look how far you've come!",
      heroValue: `+${growthPct}%`,
      heroUnit: 'engagement growth',
      narrative: isBusiness
        ? 'Customer engagement rose compared to the previous period—progress worth celebrating.'
        : 'Your customer engagement rose compared to your previous period—progress worth celebrating.',
      nextChapter: 'Keep compounding this momentum.',
      pillars: {
        achievement: {
          hero: progressedLeads.toLocaleString(),
          label:
            completedFollowUps > 0
              ? `conversations · ${completedFollowUps} follow-ups`
              : 'conversations moved forward'
        },
        growth: {
          hero: `+${growthPct}%`,
          label: isBusiness ? 'engagement growth over the previous period' : 'engagement growth over your previous period'
        },
        potential: {
          hero: totalDealsWon > 0 ? `${totalDealsWon + Math.max(2, Math.round(totalDealsWon * 0.25))}` : `${year + 1}`,
          label: totalDealsWon > 0 ? 'wins to target next' : 'turn rising engagement into the next win'
        }
      }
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
      narrative: `That's ${progressedLeads.toLocaleString()} real conversations started—no opportunity left behind.`,
      nextChapter: `${year + 1} is ready for the next breakthrough.`,
      pillars: {
        achievement:
          completedFollowUps > 0
            ? {
                hero: completedFollowUps.toLocaleString(),
                label: `follow-ups completed · ${totalActions.toLocaleString()} pipeline moves`
              }
            : {
                hero: totalLeads.toLocaleString(),
                label:
                  sortedSources.length > 1
                    ? `leads captured across ${sortedSources.length} channels`
                    : isBusiness
                      ? 'leads brought into the pipeline'
                      : 'leads brought into your pipeline'
              },
        growth: {
          hero: `${contactRate}%`,
          label: isBusiness ? 'of all leads engaged' : 'of assigned leads engaged'
        },
        potential: {
          hero: peakMonthName,
          label: `was the strongest month—carry it into ${year + 1}`
        }
      }
    };
  } else if ((totalTouchpoints >= 15 || contactRate >= 50) && conversionRate < 10) {
    situation = 'high_activity_low_conv';
    story = {
      situation,
      kicker: 'CONSISTENCY IN ACTION',
      headline: 'Consistency builds momentum.',
      heroValue: totalTouchpoints.toLocaleString(),
      heroUnit: 'pipeline touchpoints',
      narrative: `${isBusiness ? 'The team' : 'You'} stayed persistent across ${progressedLeads.toLocaleString()} active conversations. Every follow-up sharpens the pipeline.`,
      nextChapter: 'Focus on the warmest threads next.',
      pillars: {
        achievement: {
          hero: totalTouchpoints.toLocaleString(),
          label: 'follow-ups & pipeline moves logged'
        },
        growth: {
          hero: `${contactRate}%`,
          label: 'outreach engagement across the pipeline'
        },
        potential: {
          hero: `${year + 1}`,
          label: 'turn active conversations into closes'
        }
      }
    };
  } else if (totalLeads < 5 && totalTouchpoints < 5 && totalDealsWon === 0) {
    situation = 'fresh_start';
    story = {
      situation,
      kicker: 'A FRESH CHAPTER',
      headline: 'Every contribution has a story.',
      heroValue: periodLabel,
      heroUnit: 'a clean slate ahead',
      narrative:
        'The next conversation, follow-up, and milestone are waiting to be written.',
      nextChapter: `${year + 1} is a clean slate to make a mark.`,
      pillars: {
        achievement: {
          hero: totalLeads > 0 ? `${totalLeads}` : periodLabel,
          label:
            totalLeads > 0
              ? `${totalLeads === 1 ? 'lead' : 'leads'} in the workspace`
              : 'ready for the first outreach wave'
        },
        growth: {
          hero: 'Weekly',
          label: 'build a steady follow-up rhythm'
        },
        potential: {
          hero: `${year + 1}`,
          label: 'claim the first milestone'
        }
      }
    };
  } else {
    situation = 'top_performer';
    story = {
      situation,
      kicker: 'ACHIEVEMENT & IMPACT',
      headline: isBusiness ? `${companyName} turned momentum into milestones.` : 'You turned momentum into milestones.',
      heroValue:
        totalRevenue > 0
          ? formatCompactCurrency(totalRevenue)
          : totalDealsWon.toLocaleString(),
      heroUnit:
        totalRevenue > 0
          ? `closed across ${totalDealsWon} ${totalDealsWon === 1 ? 'deal' : 'deals'}`
          : totalDealsWon === 1
            ? 'deal won'
            : 'deals won',
      narrative: isBusiness
        ? 'From first outreach to final close, consistency and conviction delivered real results.'
        : 'From first outreach to final close, your consistency and conviction delivered real results.',
      nextChapter: `Aim even higher in ${year + 1}.`,
      pillars: {
        achievement: {
          hero: totalDealsWon > 0 ? totalDealsWon.toLocaleString() : progressedLeads.toLocaleString(),
          label: totalDealsWon > 0 ? `deals won (${conversionRate}% win rate)` : 'conversations progressed'
        },
        growth: {
          hero: `${contactRate}%`,
          label: `engagement across ${totalLeads.toLocaleString()} leads`
        },
        potential: {
          hero: topSource.name,
          label: 'scale the winning channel next period'
        }
      }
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
    monthlySeries: SHORT_MONTHS.map((m, i) => ({ label: m, count: monthlyCounts[i] })),
    peakMonthName,
    peakMonthCount,
    peakDayName,
    peakNarrative,
    topSource,
    topSourcesList: sortedSources.slice(0, 3).map(([name, count]) => ({
      name,
      count,
      share: totalLeads > 0 ? Math.round((count / totalLeads) * 100) : 0
    })),
    sourceNarrative,
    completedFollowUps,
    totalFollowUps,
    followUpRate,
    totalActions,
    topReps,
    persona
  };
}
