/**
 * aiAssistant.js - CRM AI Co-Pilot Intelligence & Execution Engine
 *
 * Capabilities:
 * 1. Powered by Supabase Edge Function (`ai-assistant`) with intelligent local engine fallback.
 * 2. Strict Role-Based Access Control (RBAC): scopes leads, deals, metrics, and mutations.
 * 3. Separates Sales Leads vs. Discovery/Cold Prospects (excluded by default unless on Discovery or queried).
 * 4. Structured UI Blocks: live leads tables, monochrome bar metrics, editable outreach drafts, and multi-step confirmation tables.
 * 5. Multi-intent Voice-to-CRM parsing (stage move + internal note + scheduled follow-up + assignment) with always-preview confirmation.
 */

import { supabase } from './supabase';
import { getActiveCompanyId, readTenantString, writeTenantString, removeTenantCache } from './tenant';
import { createTask, dateKeyToIso, getTodayDateKey } from './todos';
import { createFollowUp, getStoredFollowUps } from './followups';
import { recordActivity, getStoredActivities } from './activities';
import { sendMetaCapiEvent } from './metaCapi';
import { appendReassignmentHistory, sendBulkAssignSummaryNotifications } from './leadReassignment';
import {
  hasPermission,
  getLeadScope,
  isLeadAssignedToUser,
  getDashboardScope
} from './permissions';
import {
  generatePipelineConfigFromPrompt,
  generateHeuristicPipelineConfig
} from './pipelineAiGenerator';

const OPENROUTER_STORAGE_KEY = 'crm_openrouter_api_key';

export const OPENROUTER_MODELS = [
  'google/gemini-3.5-flash-lite',
  'openai/gpt-4o-mini',
  'google/gemma-4-31b-it:free',
  'openrouter/free'
];

export function getOpenRouterApiKey() {
  try {
    return (
      readTenantString(OPENROUTER_STORAGE_KEY) ||
      (typeof import.meta !== 'undefined' ? import.meta.env?.VITE_OPENROUTER_API_KEY : '') ||
      (typeof process !== 'undefined' ? process.env?.OPENROUTER_API_KEY : '') ||
      ''
    );
  } catch {
    return '';
  }
}

export function setOpenRouterApiKey(key) {
  try {
    if (key) {
      writeTenantString(OPENROUTER_STORAGE_KEY, key.trim());
    } else {
      removeTenantCache(OPENROUTER_STORAGE_KEY);
    }
  } catch {}
}

export function getGeminiApiKey() {
  return getOpenRouterApiKey();
}

export function setGeminiApiKey(key) {
  setOpenRouterApiKey(key);
}

/**
 * Parse lead timestamp reliably from created_at or date
 */
export function getLeadTimestamp(lead) {
  if (!lead) return null;
  if (lead.created_at) {
    const t = new Date(lead.created_at).getTime();
    if (!isNaN(t)) return t;
  }
  if (lead.date) {
    const m = String(lead.date).match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})$/);
    if (m) {
      const day = m[1].padStart(2, '0');
      const month = m[2].padStart(2, '0');
      const t = new Date(`${m[3]}-${month}-${day}T00:00:00Z`).getTime();
      if (!isNaN(t)) return t;
    }
    const t = new Date(lead.date).getTime();
    if (!isNaN(t)) return t;
  }
  return null;
}

function formatAgeLabel(ts) {
  if (!ts) return '—';
  const diffMs = Math.max(0, Date.now() - ts);
  const mins = Math.floor(diffMs / 60000);
  if (mins < 60) return `${Math.max(1, mins)}m ago`;
  const hrs = Math.floor(diffMs / 3600000);
  if (hrs < 24) return `${hrs}h ago`;
  const days = Math.floor(hrs / 24);
  return `${days}d ago`;
}

function formatCurrencyInr(val) {
  const num = Number(val) || 0;
  if (num >= 10000000) return `₹${(num / 10000000).toFixed(2)} Cr`;
  if (num >= 100000) return `₹${(num / 100000).toFixed(1)} L`;
  return `₹${Math.round(num).toLocaleString('en-IN')}`;
}

function humanizeFieldVal(val) {
  if (val === null || val === undefined) return '';
  if (typeof val === 'object') return JSON.stringify(val);
  return String(val).replace(/_/g, ' ').replace(/\s+/g, ' ').trim();
}

/**
 * Resolve stage IDs (e.g. "stage_1792...") to friendly human-readable stage names
 */
export function resolveStageName(stageIdOrName, pipelinesList = []) {
  if (!stageIdOrName) return 'New';
  const raw = String(stageIdOrName).trim();
  if (!raw) return 'New';

  if (Array.isArray(pipelinesList)) {
    for (const pipe of pipelinesList) {
      if (Array.isArray(pipe?.stages)) {
        const found = pipe.stages.find((s) => {
          if (!s) return false;
          const sId = String(s.id || '').trim();
          const sLabel = String(s.label || s.name || '').trim();
          return (
            sId === raw ||
            sId === `stage_${raw}` ||
            sId === raw.replace(/^stage_/, '') ||
            sId.toLowerCase() === raw.toLowerCase() ||
            (sLabel && sLabel.toLowerCase() === raw.toLowerCase())
          );
        });
        if (found) {
          return found.label || found.name || raw;
        }
      }
    }
  }

  const lower = raw.toLowerCase().replace(/[-_]/g, ' ');
  if (lower === 'new' || lower === 'new leads' || lower === 'new lead') return 'New';
  if (lower === 'contacted' || lower === 'contact') return 'Contacted';
  if (
    lower.includes('call not rec') ||
    lower.includes('not connected') ||
    lower.includes('missed') ||
    lower.includes('rnr') ||
    lower.includes('no response')
  ) {
    return 'Call Not Rec.';
  }
  if (lower.includes('follow up') || lower.includes('followup') || lower.includes('in progress')) return 'Follow Up';
  if (lower.includes('interested') || lower.includes('hot lead')) return 'Interested';
  if (lower.includes('meeting') || lower.includes('demo') || lower.includes('pitch')) return 'Meeting Scheduled';
  if (lower.includes('converted') || lower.includes('won') || lower.includes('closed won') || lower.includes('deal closed')) return 'Converted';
  if (lower.includes('lost') || lower.includes('junk') || lower.includes('dropped') || lower.includes('not interested') || lower.includes('closed lost')) return 'Lost';

  if (/^stage[\s_-]*\d+/i.test(raw) || /^\d{10,}/.test(raw)) {
    return 'Custom Stage';
  }

  return raw.replace(/_/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase());
}

/**
 * Resolve a target stage input (name, label, or id) against a specific lead's pipeline
 */
export function resolveStageForLead(lead, targetStageInput, pipelinesList = []) {
  const pipes = Array.isArray(pipelinesList) ? pipelinesList : [];
  const leadPipe =
    pipes.find((p) => p.id === lead?.pipeline_id) ||
    pipes.find((p) => p.pipeline_type !== 'cold' && p.is_default) ||
    pipes.find((p) => p.pipeline_type !== 'cold') ||
    pipes[0] ||
    null;

  const stages = Array.isArray(leadPipe?.stages) ? leadPipe.stages : [];
  const q = String(targetStageInput || '').trim().toLowerCase();

  if (q && stages.length > 0) {
    const exact = stages.find((s) => {
      const sId = String(s.id || '').toLowerCase().trim();
      const sLabel = String(s.label || s.name || '').toLowerCase().trim();
      return sId === q || sLabel === q;
    });
    if (exact) {
      return {
        stageId: exact.id || exact.name || exact.label,
        stageLabel: exact.label || exact.name || exact.id,
        pipeline: leadPipe
      };
    }

    const partial = stages.find((s) => {
      const sLabel = String(s.label || s.name || '').toLowerCase().trim();
      return sLabel && (sLabel.includes(q) || q.includes(sLabel));
    });
    if (partial) {
      return {
        stageId: partial.id || partial.name || partial.label,
        stageLabel: partial.label || partial.name || partial.id,
        pipeline: leadPipe
      };
    }
  }

  // Try across all sales pipelines if not found on leadPipe
  if (q) {
    for (const p of pipes) {
      for (const s of p.stages || []) {
        const sId = String(s.id || '').toLowerCase().trim();
        const sLabel = String(s.label || s.name || '').toLowerCase().trim();
        if (sId === q || sLabel === q || (sLabel && (sLabel.includes(q) || q.includes(sLabel)))) {
          return {
            stageId: s.id || s.name || s.label,
            stageLabel: s.label || s.name || s.id,
            pipeline: p
          };
        }
      }
    }
  }

  const fallbackLabel = targetStageInput ? resolveStageName(targetStageInput, pipes) : 'Contacted';
  return {
    stageId: targetStageInput || fallbackLabel,
    stageLabel: fallbackLabel,
    pipeline: leadPipe
  };
}

function getPipelineStageOptions(lead, pipelinesList = []) {
  const pipes = Array.isArray(pipelinesList) ? pipelinesList : [];
  const leadPipe =
    pipes.find((p) => p.id === lead?.pipeline_id) ||
    pipes.find((p) => p.pipeline_type !== 'cold' && p.is_default) ||
    pipes.find((p) => p.pipeline_type !== 'cold') ||
    pipes[0];

  const stages = Array.isArray(leadPipe?.stages) ? leadPipe.stages : [];
  if (stages.length > 0) {
    return stages.map((s) => ({
      value: s.id || s.name || s.label,
      label: s.label || s.name || s.id
    }));
  }
  return [
    { value: 'new', label: 'New' },
    { value: 'contacted', label: 'Contacted' },
    { value: 'qualified', label: 'Qualified' },
    { value: 'won', label: 'Won' },
    { value: 'lost', label: 'Lost' }
  ];
}

/**
 * Partition Sales vs Discovery/Cold pipelines and leads.
 * Excludes Discovery/Cold prospects by default unless activeTab === 'Prospecting' or explicitly requested.
 */
export function partitionCrmData({ leads = [], pipelinesList = [], activeTab = '', queryText = '' }) {
  const coldPipelines = (pipelinesList || []).filter((p) => p.pipeline_type === 'cold');
  const salesPipelines = (pipelinesList || []).filter((p) => p.pipeline_type !== 'cold');
  const coldPipelineIds = new Set(coldPipelines.map((p) => p.id).filter(Boolean));

  const isColdLead = (l) => l?.pipeline_type === 'cold' || (l?.pipeline_id && coldPipelineIds.has(l.pipeline_id));

  const salesLeads = (leads || []).filter((l) => !isColdLead(l));
  const coldLeads = (leads || []).filter((l) => isColdLead(l));

  const wantsDiscovery =
    activeTab === 'Prospecting' ||
    /\b(discovery|cold\s*lead|cold\s*prospect|cold\s*pipeline|prospect|prospects|scraped|autopilot)\b/i.test(queryText || '');

  return {
    salesPipelines,
    coldPipelines,
    coldPipelineIds,
    salesLeads,
    coldLeads,
    wantsDiscovery,
    activePipelines: wantsDiscovery ? pipelinesList : salesPipelines,
    activeLeads: wantsDiscovery ? (activeTab === 'Prospecting' && !/\b(sales|inbound)\b/i.test(queryText || '') ? coldLeads : leads) : salesLeads
  };
}

/**
 * Parse natural date/time strings into "YYYY-MM-DDTHH:mm" for CustomDateTimePicker
 */
export function parseNaturalDateTime(inputText = '') {
  const text = String(inputText || '').toLowerCase();
  const base = new Date();
  let target = new Date(base.getFullYear(), base.getMonth(), base.getDate(), 11, 0, 0, 0);
  let foundDate = false;

  if (/\btomorrow\b|\btmrw\b/i.test(text)) {
    target.setDate(target.getDate() + 1);
    foundDate = true;
  } else if (/\bday after tomorrow\b/i.test(text)) {
    target.setDate(target.getDate() + 2);
    foundDate = true;
  } else if (/\btoday\b|\btonight\b|\bthis evening\b/i.test(text)) {
    foundDate = true;
  } else {
    const inDaysMatch = text.match(/\bin\s+(\d+)\s+days?\b/i);
    if (inDaysMatch) {
      target.setDate(target.getDate() + Math.max(1, parseInt(inDaysMatch[1], 10)));
      foundDate = true;
    } else if (/\bnext week\b/i.test(text)) {
      target.setDate(target.getDate() + 7);
      foundDate = true;
    } else {
      const weekdays = ['sunday', 'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday'];
      for (let idx = 0; idx < weekdays.length; idx++) {
        if (new RegExp(`\\b${weekdays[idx]}\\b`, 'i').test(text)) {
          const currentDay = base.getDay();
          let diff = (idx - currentDay + 7) % 7;
          if (diff === 0) diff = 7;
          target.setDate(target.getDate() + diff);
          foundDate = true;
          break;
        }
      }
    }
  }

  let foundTime = false;
  const timeMatch = text.match(/\b(?:at|@)?\s*(\d{1,2})(?::(\d{2}))?\s*(am|pm)\b/i);
  if (timeMatch) {
    let hr = parseInt(timeMatch[1], 10);
    const min = timeMatch[2] ? parseInt(timeMatch[2], 10) : 0;
    const period = timeMatch[3].toLowerCase();
    if (period === 'pm' && hr < 12) hr += 12;
    if (period === 'am' && hr === 12) hr = 0;
    target.setHours(hr, min >= 30 ? 30 : 0, 0, 0);
    foundTime = true;
  } else {
    const inHoursMatch = text.match(/\bin\s+(\d+)\s+hours?\b/i);
    if (inHoursMatch) {
      const future = new Date(Date.now() + parseInt(inHoursMatch[1], 10) * 3600000);
      target = future;
      target.setMinutes(future.getMinutes() >= 30 ? 30 : 0, 0, 0);
      foundDate = true;
      foundTime = true;
    } else if (/\bevening\b|\btonight\b/i.test(text)) {
      target.setHours(18, 0, 0, 0);
      foundTime = true;
    } else if (/\bafternoon\b/i.test(text)) {
      target.setHours(15, 0, 0, 0);
      foundTime = true;
    } else if (/\bmorning\b/i.test(text)) {
      target.setHours(10, 0, 0, 0);
      foundTime = true;
    }
  }

  if (!foundDate && !foundTime) {
    // Default next business slot: tomorrow 11:00 AM
    target.setDate(target.getDate() + 1);
    target.setHours(11, 0, 0, 0);
  }

  const pad = (n) => String(n).padStart(2, '0');
  return `${target.getFullYear()}-${pad(target.getMonth() + 1)}-${pad(target.getDate())}T${pad(target.getHours())}:${pad(target.getMinutes())}`;
}

/**
 * Fetch and merge recent activities from Supabase and local storage
 */
export async function fetchFullActivities(passedActivities = []) {
  const local = getStoredActivities();
  const companyId = getActiveCompanyId();
  let dbActivities = [];

  if (companyId) {
    try {
      const { data, error } = await supabase
        .from('lead_activities')
        .select('*')
        .eq('company_id', companyId)
        .order('created_at', { ascending: false })
        .limit(100);

      if (!error && Array.isArray(data)) {
        dbActivities = data;
      }
    } catch (err) {
      console.warn('Could not fetch lead_activities for AI context:', err);
    }
  }

  const map = new Map();
  [...passedActivities, ...local, ...dbActivities].forEach((item) => {
    if (item && item.id) {
      map.set(item.id, item);
    } else if (item) {
      map.set(`${item.type}-${item.lead_id || item.lead_name}-${item.created_at}`, item);
    }
  });

  return Array.from(map.values()).sort(
    (a, b) => new Date(b.created_at || 0).getTime() - new Date(a.created_at || 0).getTime()
  );
}

/**
 * Search and fuzzy-match leads by name, spelling variations, phone, or email
 */
export function findRelevantLeads(query, leadsList = []) {
  if (!query || !Array.isArray(leadsList) || leadsList.length === 0) return [];

  const q = query.toLowerCase().trim();

  const isBroadAnalytical = /\b(how many|distribution|breakdown|statistics|stats|pipeline summary|overview|summary|today|yesterday|this week|stale leads|untouched|deal value|total leads|revenue|ad spend|ad budget|cpl|cost per lead|burn rate)\b/i.test(q);
  if (isBroadAnalytical && !/\b(who is|details for|about|contact|call|phone|email|move|update|assign|draft|whatsapp|note|remind|follow[- ]?up)\b/i.test(q)) {
    return [];
  }

  // First check exact full-name substring match
  const exactFullMatches = leadsList.filter((l) => {
    const name = (l.name || '').toLowerCase().trim();
    return name.length >= 3 && q.includes(name);
  });
  if (exactFullMatches.length > 0) return exactFullMatches;

  const stopWords = new Set([
    'give', 'details', 'tell', 'about', 'lead', 'leads', 'show', 'info', 'what', 'who',
    'the', 'for', 'of', 'me', 'please', 'is', 'are', 'was', 'were', 'there', 'any', 'find',
    'search', 'status', 'view', 'check', 'can', 'you', 'how', 'many', 'much', 'came',
    'come', 'arrived', 'today', 'yesterday', 'tomorrow', 'week', 'month', 'year', 'distribution',
    'breakdown', 'split', 'ratio', 'count', 'total', 'stats', 'statistics', 'number', 'numbers',
    'percentage', 'incoming', 'received', 'added', 'created', 'got', 'and', 'with', 'from',
    'stage', 'stages', 'pipeline', 'pipelines', 'all', 'move', 'mark', 'change', 'set', 'update',
    'note', 'notes', 'add', 'append', 'remind', 'reminder', 'follow', 'followup', 'schedule',
    'assign', 'reassign', 'draft', 'whatsapp', 'email', 'message', 'msg', 'send', 'write',
    'just', 'spoke', 'called', 'talked', 'him', 'her', 'his', 'she', 'he', 'they', 'their',
    'wants', 'interested', 'at', 'pm', 'am', 'on', 'monday', 'tuesday', 'wednesday', 'thursday',
    'friday', 'saturday', 'sunday', 'call', 'booked', 'new', 'contacted', 'qualified', 'won', 'lost'
  ]);

  const words = q
    .replace(/[^a-zA-Z0-9\s]/g, ' ')
    .split(/\s+/)
    .filter((w) => w.length >= 2 && !stopWords.has(w));

  if (words.length === 0) return [];

  const matched = leadsList.filter((l) => {
    const name = (l.name || '').toLowerCase();
    const phone = (l.phone || '').toLowerCase().replace(/[^0-9]/g, '');
    const email = (l.email || '').toLowerCase();
    const city = (l.city || '').toLowerCase();

    for (const w of words) {
      if (w.length >= 3 && name.includes(w)) return true;
      if (w.length >= 3 && (email.includes(w) || city.includes(w))) return true;
      if (w.length >= 4 && phone.includes(w)) return true;

      const normW = w.replace(/au/g, 'ou').replace(/ii/g, 'i').replace(/sh/g, 's').replace(/ph/g, 'f');
      const normName = name.replace(/au/g, 'ou').replace(/ii/g, 'i').replace(/sh/g, 's').replace(/ph/g, 'f');
      if (normW.length >= 3 && (normName.includes(normW) || normName.split(/\s+/).some((tok) => tok === normW))) {
        return true;
      }
    }
    return false;
  });

  return matched.sort((a, b) => {
    const aName = (a.name || '').toLowerCase();
    const bName = (b.name || '').toLowerCase();
    const aExact = words.some((w) => aName.split(/\s+/).includes(w));
    const bExact = words.some((w) => bName.split(/\s+/).includes(w));
    if (aExact && !bExact) return -1;
    if (!aExact && bExact) return 1;
    return 0;
  });
}

/**
 * Filter leads according to currentUser permissions & visibility scope
 */
export function getScopedLeads(leads = [], currentUser = {}) {
  if (!currentUser || currentUser.role === 'admin') {
    return leads;
  }

  const canView = hasPermission(currentUser, 'leads', 'view');
  if (!canView) return [];

  const scope = getLeadScope(currentUser);
  if (scope === 'all') return leads;

  return leads.filter((l) => isLeadAssignedToUser(l, currentUser));
}

/**
 * Filter deals according to currentUser permissions & visibility scope
 */
export function getScopedDeals(deals = [], scopedLeads = [], currentUser = {}) {
  if (!currentUser || currentUser.role === 'admin') {
    return deals;
  }

  const canViewDeals = hasPermission(currentUser, 'dashboard', 'view_deals');
  if (!canViewDeals) return [];

  const dashScope = getDashboardScope(currentUser);
  if (dashScope === 'all') return deals;

  const leadIdSet = new Set(scopedLeads.map((l) => l.id));
  const userName = (currentUser.name || '').toLowerCase().trim();

  return deals.filter((d) => {
    if (d.lead_id && leadIdSet.has(d.lead_id)) return true;
    if (d.rep && d.rep.toLowerCase().trim() === userName) return true;
    return false;
  });
}

function isEntryStage(lead, pipelinesList = []) {
  const pipe = (pipelinesList || []).find((p) => p.id === lead?.pipeline_id);
  const stRaw = String(lead?.stage || '').toLowerCase().trim();
  if (pipe && Array.isArray(pipe.stages) && pipe.stages.length > 0) {
    const first = pipe.stages[0];
    const firstId = String(first?.id || '').toLowerCase().trim();
    const firstLabel = String(first?.label || first?.name || '').toLowerCase().trim();
    if (stRaw === firstId || stRaw === firstLabel) return true;
  }
  const label = resolveStageName(lead?.stage, pipelinesList).toLowerCase();
  return label === 'new' || label === 'new leads' || label === 'new lead';
}

/**
 * Convert raw CRM leads into clean table row DTOs
 */
function serializeLeadsForTable(targetLeads = [], pipelinesList = []) {
  const pipeMap = new Map();
  (pipelinesList || []).forEach((p) => {
    if (p?.id) pipeMap.set(p.id, p.name);
  });

  return targetLeads.map((l) => {
    const ts = getLeadTimestamp(l);
    return {
      id: l.id,
      name: l.name || 'Unnamed Lead',
      phone: l.phone || '',
      email: l.email || '',
      city: l.city || '',
      stageId: l.stage || '',
      stageLabel: resolveStageName(l.stage, pipelinesList),
      pipelineId: l.pipeline_id || '',
      pipelineName: pipeMap.get(l.pipeline_id) || 'Default',
      assignedTo: l.assigned_to || l.assignedTo || 'Unassigned',
      source: l.form_name || l.source || 'Direct',
      createdAt: ts,
      ageLabel: formatAgeLabel(ts),
      stageOptions: getPipelineStageOptions(l, pipelinesList),
      rawLead: l
    };
  });
}

/**
 * Build Live Briefing pulse strip & screen-aware prompts when modal opens
 */
export function buildAiBriefing({
  leads = [],
  deals = [],
  pipelinesList = [],
  currentUser = {},
  activeTab = 'Dashboard',
  adminSubTab = '',
  adBudget = null,
  canViewAdBudget = false
}) {
  const { salesLeads, coldLeads } = partitionCrmData({ leads, pipelinesList, activeTab: 'Leads' });
  const scopedSalesLeads = getScopedLeads(salesLeads, currentUser);

  const now = Date.now();
  const oneDayMs = 24 * 60 * 60 * 1000;
  const sevenDaysMs = 7 * oneDayMs;

  const entryLeads = scopedSalesLeads.filter((l) => isEntryStage(l, pipelinesList));
  const untouchedOver24h = entryLeads.filter((l) => {
    const ts = getLeadTimestamp(l);
    return ts && now - ts >= oneDayMs;
  });

  // Follow-ups due today or overdue
  const followUps = getStoredFollowUps().filter((f) => f && f.status !== 'completed');
  const endOfToday = new Date();
  endOfToday.setHours(23, 59, 59, 999);
  const dueOrOverdueFollowUps = followUps.filter((f) => {
    const t = new Date(f.due_date).getTime();
    return !isNaN(t) && t <= endOfToday.getTime();
  });
  const overdueCount = followUps.filter((f) => {
    const t = new Date(f.due_date).getTime();
    return !isNaN(t) && t < now;
  }).length;

  // Recent 7d won leads
  const wonStages = new Set();
  (pipelinesList || [])
    .filter((p) => p.pipeline_type !== 'cold')
    .forEach((p) => {
      (p.stages || []).forEach((s) => {
        const lbl = String(s?.label || s?.name || '').toLowerCase();
        if (s?.is_won || /(won|converted|onboarded)/i.test(lbl)) {
          if (s.id) wonStages.add(String(s.id).toLowerCase());
          if (lbl) wonStages.add(lbl);
        }
      });
    });

  const wonCount = scopedSalesLeads.filter((l) => {
    const st = String(l.stage || '').toLowerCase().trim();
    return st === 'won' || st === 'converted' || wonStages.has(st);
  }).length;

  // Ad budget runway
  let thirdPulse = {
    id: 'pipeline',
    label: 'Active Sales Leads',
    value: String(scopedSalesLeads.length),
    sublabel: `${wonCount} won total`,
    prompt: 'Give me a pipeline stage breakdown and conversion summary'
  };

  if (canViewAdBudget && adBudget) {
    const balance = adBudget.prepaidBalance ?? adBudget.remainingSpendCap ?? null;
    const todaySpend = Number(adBudget.todayInsights?.spend || 0);
    const recentDaily = Array.isArray(adBudget.dailyInsights) ? adBudget.dailyInsights.slice(-7) : [];
    const avgBurn =
      recentDaily.length > 0
        ? recentDaily.reduce((s, d) => s + (Number(d.spend) || 0), 0) / recentDaily.length
        : todaySpend;
    const runwayDays = avgBurn > 0 && balance !== null ? Math.floor(balance / avgBurn) : null;

    thirdPulse = {
      id: 'ad_budget',
      label: 'Meta Ad Budget',
      value: balance !== null ? formatCurrencyInr(balance) : formatCurrencyInr(adBudget.amountSpent || 0),
      sublabel: runwayDays !== null ? `~${runwayDays}d runway` : `${formatCurrencyInr(todaySpend)} today`,
      prompt: 'Analyze our Meta ad spend, daily burn rate, and cost per lead'
    };
  }

  const pulseItems = [
    {
      id: 'untouched',
      label: 'Untouched (>24h)',
      value: String(untouchedOver24h.length),
      sublabel: entryLeads.length > 0 ? `${entryLeads.length} total in entry` : 'All caught up',
      prompt: 'Show untouched leads waiting over 24 hours and help me triage them'
    },
    {
      id: 'followups',
      label: 'Follow-ups Due',
      value: String(dueOrOverdueFollowUps.length),
      sublabel: overdueCount > 0 ? `${overdueCount} overdue now` : 'Due today & upcoming',
      prompt: 'Show my overdue and today scheduled follow-ups'
    },
    thirdPulse
  ];

  // Context-aware chips
  const ctxMap = {
    Leads: {
      label: 'Leads Board',
      chips: [
        'Show untouched leads waiting over 24 hours',
        'Summarize stage breakdown across sales pipelines',
        'Reassign untouched leads evenly among the team',
        'Which rep worked on the most leads in the past 48 hours?'
      ]
    },
    Analytics: {
      label: 'Analytics',
      chips: [
        'Compare Meta lead forms and cost per lead',
        'Analyze our Meta ad spend and daily burn rate',
        'Show pipeline conversion and rep performance chart',
        'How many sales leads arrived this week vs yesterday?'
      ]
    },
    Prospecting: {
      label: 'Discovery',
      chips: [
        `Summarize our ${coldLeads.length} Discovery prospects`,
        'Create a new B2B discovery pipeline for interior designers in India',
        'Show Discovery prospects not contacted yet',
        'Compare our sales pipeline vs Discovery pipeline'
      ]
    },
    Messages: {
      label: 'WhatsApp Messages',
      chips: [
        'Draft a WhatsApp follow-up for the newest lead',
        'Show untouched leads waiting over 24 hours',
        'Draft an email check-in for leads in Follow Up',
        'Show my overdue and today scheduled follow-ups'
      ]
    },
    Todos: {
      label: "To-Do's",
      chips: [
        'Show my overdue and today scheduled follow-ups',
        'Create follow-up tasks for stale leads',
        'Summarize my pipeline priorities for today',
        'Remind me to review Meta leads tomorrow at 11 AM'
      ]
    },
    Admin: {
      label: adminSubTab ? `Admin · ${adminSubTab}` : 'Admin',
      chips: [
        'Show rep workload and stage distribution chart',
        'Analyze our Meta ad spend, daily burn rate, and cost per lead',
        'Reassign unassigned leads evenly across sales reps',
        'Create a custom B2B discovery pipeline'
      ]
    }
  };

  const activeConfig = ctxMap[activeTab] || {
    label: activeTab || 'Dashboard',
    chips: [
      'Show untouched leads waiting over 24 hours',
      'Give me a pipeline stage breakdown and conversion summary',
      canViewAdBudget && adBudget
        ? 'Analyze our Meta ad spend, daily burn rate, and cost per lead'
        : 'Show rep workload and past 48 hours activity',
      'Show my overdue and today scheduled follow-ups'
    ]
  };

  return {
    pulseItems,
    smartChips: activeConfig.chips,
    contextLabel: activeConfig.label
  };
}

/**
 * Build rich, structured snapshot of live CRM data strictly scoped to currentUser & sales/discovery rules
 */
export function buildCrmContext({
  leads = [],
  deals = [],
  pipelinesList = [],
  usersList = [],
  currentUser = {},
  activities = [],
  activeTab = '',
  queryText = '',
  adBudget = null
}) {
  const partitioned = partitionCrmData({ leads, pipelinesList, activeTab, queryText });
  const scopedLeads = getScopedLeads(partitioned.activeLeads, currentUser);
  const scopedSalesLeads = getScopedLeads(partitioned.salesLeads, currentUser);
  const scopedDeals = getScopedDeals(deals, scopedSalesLeads, currentUser);

  const totalLeads = scopedLeads.length;
  const totalDeals = scopedDeals.length;

  const totalPipelineValue =
    scopedDeals.reduce((sum, d) => sum + (Number(d.value) || 0), 0) +
    scopedLeads.reduce((sum, l) => sum + (Number(l.value || l.deal_value) || 0), 0);

  const stageCounts = {};
  scopedLeads.forEach((l) => {
    const st = resolveStageName(l.stage, pipelinesList);
    stageCounts[st] = (stageCounts[st] || 0) + 1;
  });

  const pipelineMap = new Map();
  (pipelinesList || []).forEach((p) => {
    pipelineMap.set(p.id, p.name);
  });

  const pipelineCounts = {};
  scopedLeads.forEach((l) => {
    const pName = pipelineMap.get(l.pipeline_id) || 'Default Pipeline';
    pipelineCounts[pName] = (pipelineCounts[pName] || 0) + 1;
  });

  const now = Date.now();
  const oneDayMs = 24 * 60 * 60 * 1000;
  const fiveDaysMs = 5 * oneDayMs;
  const twoDaysMs = 2 * oneDayMs;
  const sevenDaysMs = 7 * oneDayMs;

  const todayStart = new Date();
  todayStart.setHours(0, 0, 0, 0);
  const todayStartMs = todayStart.getTime();
  const yesterdayStartMs = todayStartMs - oneDayMs;

  const leadsToday = [];
  const todayStageCounts = {};
  const leadsYesterday = [];
  const yesterdayStageCounts = {};
  const leadsPast7Days = [];

  const staleLeads = scopedLeads.filter((l) => {
    const age = now - (getLeadTimestamp(l) || now);
    return age > fiveDaysMs && isEntryStage(l, pipelinesList);
  });

  const untouchedLeads24h = scopedLeads.filter((l) => {
    const age = now - (getLeadTimestamp(l) || now);
    return age >= oneDayMs && isEntryStage(l, pipelinesList);
  });

  const repBreakdown = {};
  scopedLeads.forEach((l) => {
    const rep = (l.assigned_to || l.assignedTo || 'Unassigned').trim();
    if (!repBreakdown[rep]) {
      repBreakdown[rep] = {
        total: 0,
        stages: {},
        newPast2Days: 0,
        newPast2DaysNames: [],
        newPast7Days: 0
      };
    }
    repBreakdown[rep].total += 1;
    const st = resolveStageName(l.stage, pipelinesList);
    repBreakdown[rep].stages[st] = (repBreakdown[rep].stages[st] || 0) + 1;

    const leadTime = getLeadTimestamp(l);
    if (leadTime) {
      if (leadTime >= todayStartMs) {
        leadsToday.push(l);
        todayStageCounts[st] = (todayStageCounts[st] || 0) + 1;
      } else if (leadTime >= yesterdayStartMs && leadTime < todayStartMs) {
        leadsYesterday.push(l);
        yesterdayStageCounts[st] = (yesterdayStageCounts[st] || 0) + 1;
      }

      const age = now - leadTime;
      if (age <= twoDaysMs) {
        repBreakdown[rep].newPast2Days += 1;
        if (repBreakdown[rep].newPast2DaysNames.length < 5) {
          repBreakdown[rep].newPast2DaysNames.push(l.name);
        }
      }
      if (age <= sevenDaysMs) {
        repBreakdown[rep].newPast7Days += 1;
        leadsPast7Days.push(l);
      }
    }
  });

  const repWorkload = {};
  Object.entries(repBreakdown).forEach(([rep, data]) => {
    repWorkload[rep] = data.total;
  });

  const topLeads = [...scopedLeads]
    .filter((l) => Number(l.value || l.deal_value) > 0)
    .sort((a, b) => (Number(b.value || b.deal_value) || 0) - (Number(a.value || a.deal_value) || 0))
    .slice(0, 6);

  const isScopeAll = !currentUser || currentUser.role === 'admin' || getLeadScope(currentUser) === 'all';

  const activitiesPast2Days = [];
  const repWorkedOnLeads2Days = {};

  activities.forEach((act) => {
    const actTime = new Date(act.created_at || 0).getTime();
    if (!actTime) return;
    const rep = (act.user_name || act.assigned_to || 'System').trim();
    if (now - actTime <= twoDaysMs) {
      activitiesPast2Days.push(act);
      if (!repWorkedOnLeads2Days[rep]) repWorkedOnLeads2Days[rep] = new Map();
      const leadKey = act.lead_id || act.lead_name || 'unknown';
      repWorkedOnLeads2Days[rep].set(leadKey, {
        leadName: act.lead_name || 'Lead',
        type: act.type,
        fromStage: resolveStageName(act.from_stage, pipelinesList),
        toStage: resolveStageName(act.to_stage, pipelinesList),
        details: act.details,
        time: act.created_at
      });
    }
  });

  const repBreakdownSummary = Object.entries(repBreakdown)
    .map(([rep, d]) => {
      const stageSummary = Object.entries(d.stages)
        .map(([st, count]) => `${st}: ${count}`)
        .join(', ');
      return `• **${rep}**: ${d.total} leads (${stageSummary})`;
    })
    .join('\n');

  const repWorkedOnSummary = Object.entries(repWorkedOnLeads2Days)
    .map(([rep, leadMap]) => {
      const items = Array.from(leadMap.values()).map((item) => {
        if (item.type === 'stage_change' && item.fromStage && item.toStage) {
          return `"${item.leadName}" (${item.fromStage} → ${item.toStage})`;
        }
        return `"${item.leadName}" (${item.type})`;
      });
      return `• **${rep}**: ${leadMap.size} lead(s) in past 48h — ${items.join('; ')}`;
    })
    .join('\n');

  // Meta Ad Budget & Form ROI metrics (strictly on sales leads, never cold prospects)
  const metaSalesLeads = scopedSalesLeads.filter((l) => {
    const src = String(l.source || l.form_name || '').toLowerCase();
    return Boolean(l.form_id || l.leadgen_id || l.form_name || src.includes('meta') || src.includes('facebook'));
  });
  const formCounts = {};
  metaSalesLeads.forEach((l) => {
    const fName = l.form_name || 'Direct Meta Form';
    formCounts[fName] = (formCounts[fName] || 0) + 1;
  });

  let adMetrics = null;
  if (adBudget) {
    const balance = adBudget.prepaidBalance ?? adBudget.remainingSpendCap ?? null;
    const todaySpend = Number(adBudget.todayInsights?.spend || 0);
    const lifetimeSpend = Number(adBudget.amountSpent || 0);
    const daily30 = Array.isArray(adBudget.dailyInsights) ? adBudget.dailyInsights : [];
    const spend30d = daily30.reduce((s, d) => s + (Number(d.spend) || 0), 0);
    const activeDays = daily30.filter((d) => Number(d.spend) > 0);
    const avgDailyBurn =
      activeDays.length > 0
        ? activeDays.slice(-7).reduce((s, d) => s + (Number(d.spend) || 0), 0) / Math.min(7, activeDays.length)
        : todaySpend;
    const runwayDays = avgDailyBurn > 0 && balance !== null ? Math.floor(balance / avgDailyBurn) : null;
    const cpl30d = metaSalesLeads.length > 0 && spend30d > 0 ? spend30d / metaSalesLeads.length : null;
    adMetrics = {
      accountName: adBudget.name || adBudget.accountId,
      balance,
      todaySpend,
      lifetimeSpend,
      spend30d,
      avgDailyBurn,
      runwayDays,
      metaLeadsCount: metaSalesLeads.length,
      cpl30d,
      formCounts
    };
  }

  return {
    isScopeAll,
    wantsDiscovery: partitioned.wantsDiscovery,
    salesLeadsCount: scopedSalesLeads.length,
    coldLeadsExcludedCount: partitioned.coldLeads.length,
    totalLeads,
    totalDeals,
    totalPipelineValue,
    stageCounts,
    pipelineCounts,
    pipelineMap,
    leadsToday,
    leadsTodayCount: leadsToday.length,
    todayStageCounts,
    leadsYesterday,
    leadsYesterdayCount: leadsYesterday.length,
    yesterdayStageCounts,
    leadsPast7Days,
    leadsPast7DaysCount: leadsPast7Days.length,
    staleLeadsCount: staleLeads.length,
    staleLeads: staleLeads.slice(0, 12),
    untouchedLeads24h,
    repWorkload,
    repBreakdown,
    repBreakdownSummary,
    repWorkedOnSummary,
    activitiesPast2DaysCount: activitiesPast2Days.length,
    activitiesPast2Days: activitiesPast2Days.slice(0, 20),
    topLeads,
    adMetrics,
    users: isScopeAll
      ? usersList.map((u) => ({ id: u.id, name: u.name, email: u.email, role: u.role }))
      : usersList.filter((u) => u.id === currentUser?.id).map((u) => ({ id: u.id, name: u.name, email: u.email, role: u.role })),
    pipelines: (partitioned.activePipelines || []).map((p) => ({
      id: p.id,
      name: p.name,
      pipeline_type: p.pipeline_type || 'sales',
      stages: (p.stages || []).map((s) => s.label || s.name || s.id)
    }))
  };
}

/**
 * Resolve which single lead is targeted by a prompt (or by chatHistory / focusLead)
 */
function resolveTargetLead(userMessage, scopedLeads = [], chatHistory = [], focusLead = null) {
  if (focusLead) {
    // Only override focusLead if user explicitly mentions a different lead in scopedLeads
    const explicit = findRelevantLeads(userMessage, scopedLeads);
    if (explicit.length === 1 && explicit[0].id !== focusLead.id) {
      return explicit[0];
    }
    return focusLead;
  }

  const matched = findRelevantLeads(userMessage, scopedLeads);
  if (matched.length === 1) return matched[0];
  if (matched.length > 1) {
    const qLower = userMessage.toLowerCase();
    const exact = matched.find((l) => l.name && qLower.includes(l.name.toLowerCase().trim()));
    if (exact) return exact;
    return matched[0];
  }

  // Fallback to pronoun / recent lead in chatHistory
  if (/\b(he|him|his|she|her|they|them|this lead|that lead)\b/i.test(userMessage) && Array.isArray(chatHistory)) {
    for (let i = chatHistory.length - 1; i >= 0; i--) {
      const m = chatHistory[i];
      if (m?.leadId) {
        const byId = scopedLeads.find((l) => l.id === m.leadId);
        if (byId) return byId;
      }
      const prevMatches = findRelevantLeads(m?.text || '', scopedLeads);
      if (prevMatches.length > 0) return prevMatches[0];
    }
  }
  return null;
}

/**
 * Deterministic Multi-Intent & Voice-to-CRM Parser
 * Turns compound requests like:
 *   "Just spoke to Prem, interested in 40 seats, move him to Call Booked, add note, and remind me Thursday at 3pm"
 * into an interactive multi-step ActionPlan preview (never executes without user confirmation).
 */
export function parseMultiActionIntent(
  userMessage,
  { scopedLeads = [], pipelinesList = [], usersList = [], currentUser = {}, chatHistory = [], focusLead = null }
) {
  const raw = String(userMessage || '').trim();
  const q = raw.toLowerCase();
  if (!raw) return null;

  const canEdit = hasPermission(currentUser, 'leads', 'edit');

  // 1. Bulk Reassign Untouched/Unassigned Leads
  const isBulkReassign =
    /\b(reassign|distribute|balance|assign)\b/i.test(q) &&
    /\b(untouched|unassigned|stale|new\s+leads|all\s+leads|between|among|evenly|equally)\b/i.test(q);

  if (isBulkReassign) {
    const activeReps = (usersList || []).filter((u) => u && u.name && u.is_active !== false);
    // Check if user named specific reps
    const namedReps = activeReps.filter((u) => {
      const n = u.name.toLowerCase();
      const first = n.split(/\s+/)[0];
      return q.includes(n) || (first.length >= 3 && new RegExp(`\\b${first}\\b`, 'i').test(q));
    });
    const targetReps = namedReps.length > 0 ? namedReps : activeReps;

    let pool = [];
    if (/\bunassigned\b/i.test(q)) {
      pool = scopedLeads.filter((l) => !l.assigned_to && !l.assignedTo);
    } else if (/\buntouched|new\b/i.test(q)) {
      pool = scopedLeads.filter((l) => isEntryStage(l, pipelinesList));
    } else {
      pool = scopedLeads.filter((l) => isEntryStage(l, pipelinesList));
    }

    if (targetReps.length === 0 || pool.length === 0) {
      return {
        text: pool.length === 0
          ? 'No matching untouched or unassigned leads were found in your current scope.'
          : 'No active team members were found to assign leads to.',
        uiBlocks: [],
        actionPlan: null,
        draftCard: null,
        model: 'local-crm-engine'
      };
    }

    const slicePool = pool.slice(0, 15);
    const assignments = slicePool.map((l, idx) => ({
      leadId: l.id,
      leadName: l.name || 'Unnamed Lead',
      currentAssignee: l.assigned_to || 'Unassigned',
      assignTo: targetReps[idx % targetReps.length].name
    }));

    return {
      text: canEdit
        ? `Prepared a balanced distribution plan for **${assignments.length} leads** across **${targetReps.map((r) => r.name).join(', ')}**. Review or adjust assignees below before applying.`
        : 'You do not have permission to edit or reassign leads.',
      uiBlocks: [],
      actionPlan: canEdit
        ? {
            type: 'action_plan',
            title: `Distribute ${assignments.length} Leads`,
            steps: [
              {
                id: `step_bulk_${Date.now()}`,
                enabled: true,
                type: 'bulk_assign_leads',
                label: 'Bulk Lead Assignment',
                assignments,
                repOptions: activeReps.map((u) => ({ value: u.name, label: u.name }))
              }
            ]
          }
        : null,
      draftCard: null,
      model: 'local-crm-engine'
    };
  }

  // 2. Single-lead compound actions (Stage + Note + Follow-up + Assignee)
  const targetLead = resolveTargetLead(raw, scopedLeads, chatHistory, focusLead);
  const steps = [];

  // 2a. Stage move detection
  const stageRegex =
    /(?:move|change|update|set|put|mark)(?:\s+\w+){0,3}?(?:\s+stage)?\s+(?:to|as|into)\s+["']?([a-zA-Z0-9\s._-]{2,32})["']?(?=,|\.|;|\band\b|\bthen\b|\badd\b|\bschedule\b|\bremind\b|\bnote\b|$)/i;
  const stageMatch = raw.match(stageRegex);
  if (stageMatch && targetLead) {
    const stageCandidate = stageMatch[1].trim();
    if (!/^(notes?|internal notes?|follow[- ]?ups?|me|crm)$/i.test(stageCandidate)) {
      const resolved = resolveStageForLead(targetLead, stageCandidate, pipelinesList);
      steps.push({
        id: `step_stage_${Date.now()}`,
        enabled: true,
        type: 'update_lead_stage',
        label: 'Pipeline Stage',
        leadId: targetLead.id,
        leadName: targetLead.name || 'Lead',
        newStageId: resolved.stageId,
        newStageLabel: resolved.stageLabel,
        stageOptions: getPipelineStageOptions(targetLead, pipelinesList)
      });
    }
  }

  // 2b. Assign single lead detection
  const assignMatch = raw.match(/\b(?:assign|reassign|give|hand\s*over)(?:\s+\w+){0,3}?\s+to\s+([a-zA-Z0-9\s._-]{2,30})(?=,|\.|;|\band\b|$)/i);
  if (assignMatch && targetLead) {
    const repQuery = assignMatch[1].trim().toLowerCase();
    const matchedUser = (usersList || []).find(
      (u) => u?.name && (u.name.toLowerCase() === repQuery || u.name.toLowerCase().includes(repQuery) || repQuery.includes(u.name.toLowerCase().split(' ')[0]))
    );
    if (matchedUser) {
      steps.push({
        id: `step_assign_${Date.now() + 1}`,
        enabled: true,
        type: 'assign_lead',
        label: 'Assigned Rep',
        leadId: targetLead.id,
        leadName: targetLead.name || 'Lead',
        assignTo: matchedUser.name,
        repOptions: (usersList || []).filter((u) => u?.name).map((u) => ({ value: u.name, label: u.name }))
      });
    }
  }

  // 2c. Internal Note detection
  const hasExplicitNote = /\b(add\s+(?:this\s+|that\s+)?(?:to\s+)?(?:the\s+)?notes?|log\s+(?:a\s+)?note|internal\s+note|note\s+that|spoke\s+(?:to|with)|called\s+\w+|he\s+wants|she\s+wants|interested\s+in|budget\s+is)\b/i.test(raw);
  if (hasExplicitNote && targetLead) {
    let noteText = '';
    const quotedNote = raw.match(/(?:note|notes)\s*[:\-]\s*["']?([^"'\n]+)["']?/i);
    if (quotedNote) {
      noteText = quotedNote[1].trim();
    } else {
      // Extract clean call context by stripping command clauses
      noteText = raw
        .replace(stageRegex, '')
        .replace(/\b(and\s+)?(remind me|schedule(?:\s+a)?\s+follow[- ]?up|follow[- ]?up).*$/i, '')
        .replace(/\b(add\s+(?:this|that)\s+to\s+notes?|log\s+(?:a\s+)?note|add\s+note)\b/gi, '')
        .replace(/^(just\s+spoke\s+(?:to|with)\s+[a-z\s]+?,?\s*)/i, '')
        .replace(/^[\s,;.\-]+|[\s,;.\-]+$/g, '')
        .trim();
      if (!noteText || noteText.length < 4) {
        noteText = raw.trim();
      }
    }
    if (noteText) {
      steps.push({
        id: `step_note_${Date.now() + 2}`,
        enabled: true,
        type: 'append_lead_note',
        label: 'Internal Note',
        leadId: targetLead.id,
        leadName: targetLead.name || 'Lead',
        noteText: noteText.charAt(0).toUpperCase() + noteText.slice(1)
      });
    }
  }

  // 2d. Follow-up / Reminder detection
  const hasFollowUpIntent = /\b(remind me|schedule(?:\s+a)?\s+follow[- ]?up|follow[- ]?up\s+(?:with|on|at|tomorrow|today|next|in)|call\s+back)\b/i.test(raw);
  if (hasFollowUpIntent) {
    const dueDate = parseNaturalDateTime(raw);
    const titleTopic = raw
      .replace(/^.*?\b(?:remind me to|schedule(?:\s+a)?\s+follow[- ]?up(?:\s+to|\s+for|\s+with)?|call back)\b/i, '')
      .replace(/\b(?:tomorrow|today|tonight|next\s+week|in\s+\d+\s+days?|on\s+\w+day|monday|tuesday|wednesday|thursday|friday|saturday|sunday)\b/gi, '')
      .replace(/\b(?:at|@)?\s*\d{1,2}(?::\d{2})?\s*(?:am|pm)\b/gi, '')
      .replace(/^[\s,;.\-]+|[\s,;.\-]+$/g, '')
      .trim();

    if (targetLead) {
      const cleanTitle = titleTopic && titleTopic.length > 3
        ? titleTopic.charAt(0).toUpperCase() + titleTopic.slice(1)
        : `Follow up with ${targetLead.name}`;
      steps.push({
        id: `step_fu_${Date.now() + 3}`,
        enabled: true,
        type: 'schedule_followup',
        label: 'Schedule Follow-up',
        leadId: targetLead.id,
        leadName: targetLead.name || 'Lead',
        leadPhone: targetLead.phone || '',
        leadEmail: targetLead.email || '',
        title: cleanTitle,
        dueDate,
        description: `Scheduled via AI Co-Pilot (${currentUser?.name || 'Rep'})`
      });
    } else if (/\btask|sticky|note\b/i.test(raw) || hasFollowUpIntent) {
      const taskTitle = titleTopic && titleTopic.length > 3
        ? titleTopic.charAt(0).toUpperCase() + titleTopic.slice(1)
        : raw.replace(/create task|add task|remind me to/gi, '').trim() || 'Follow up with priority leads';
      steps.push({
        id: `step_task_${Date.now() + 3}`,
        enabled: true,
        type: 'create_task',
        label: 'Sticky Note Task',
        title: taskTitle,
        description: `Scheduled for ${dueDate.replace('T', ' ')}`
      });
    }
  }

  if (steps.length > 0) {
    const gatedSteps = steps.filter((s) => {
      if (s.type === 'update_lead_stage' || s.type === 'append_lead_note' || s.type === 'assign_lead') {
        return canEdit;
      }
      return true;
    });

    if (gatedSteps.length === 0) {
      return {
        text: 'Your account does not have permission to edit leads. Ask an admin to grant Leads Edit access.',
        uiBlocks: [],
        actionPlan: null,
        draftCard: null,
        model: 'local-crm-engine'
      };
    }

    return {
      text: targetLead
        ? `Prepared **${gatedSteps.length} update${gatedSteps.length === 1 ? '' : 's'}** for **${targetLead.name}**. Review or edit fields below before applying.`
        : `Prepared **${gatedSteps.length} action${gatedSteps.length === 1 ? '' : 's'}** below. Review and confirm when ready.`,
      uiBlocks: [],
      actionPlan: {
        type: 'action_plan',
        title: targetLead ? `Updates for ${targetLead.name}` : 'Proposed Action',
        steps: gatedSteps
      },
      draftCard: null,
      model: 'local-crm-engine'
    };
  }

  return null;
}

/**
 * Rule-based Analytical Intelligence Engine with Structured UI Blocks
 */
export function queryLocalCrmEngine(
  userQuery,
  {
    leads = [],
    deals = [],
    pipelinesList = [],
    usersList = [],
    currentUser = {},
    activities = [],
    chatHistory = [],
    activeTab = '',
    adBudget = null,
    focusLead = null
  }
) {
  const q = String(userQuery || '').toLowerCase().trim();
  const context = buildCrmContext({
    leads,
    deals,
    pipelinesList,
    usersList,
    currentUser,
    activities,
    activeTab,
    queryText: userQuery,
    adBudget
  });

  const partitioned = partitionCrmData({ leads, pipelinesList, activeTab, queryText: userQuery });
  const scopedLeads = getScopedLeads(partitioned.activeLeads, currentUser);
  const scopeNotice = context.isScopeAll ? '' : ' (Scoped to your assigned leads)';

  // 0. Check multi-action / voice post-call commands first
  const actionIntent = parseMultiActionIntent(userQuery, {
    scopedLeads,
    pipelinesList,
    usersList,
    currentUser,
    chatHistory,
    focusLead
  });
  if (actionIntent) {
    return actionIntent;
  }

  // 0.5. Overdue & Today's Follow-ups
  if (/\b(follow[- ]?ups?|overdue|due today|callbacks?)\b/i.test(q) && !/\b(draft|message|whatsapp|email)\b/i.test(q)) {
    const followUps = getStoredFollowUps().filter((f) => f && f.status !== 'completed');
    const now = Date.now();
    const endOfToday = new Date();
    endOfToday.setHours(23, 59, 59, 999);

    const relevant = followUps
      .filter((f) => {
        const t = new Date(f.due_date).getTime();
        return !isNaN(t) && t <= endOfToday.getTime();
      })
      .sort((a, b) => new Date(a.due_date).getTime() - new Date(b.due_date).getTime());

    if (relevant.length === 0) {
      return {
        text: `No overdue or due-today follow-ups are pending. (${followUps.length} upcoming later.)`,
        uiBlocks: [],
        actionPlan: null,
        draftCard: null,
        model: 'local-crm-engine'
      };
    }

    const matchedLeads = relevant
      .map((f) =>
        f.lead_id
          ? scopedLeads.find((l) => String(l.id) === String(f.lead_id))
          : f.lead_name
            ? scopedLeads.find((l) => l.name && l.name.toLowerCase() === f.lead_name.toLowerCase())
            : null
      )
      .filter(Boolean);

    const summaryLines = relevant
      .slice(0, 6)
      .map((f) => {
        const isOver = new Date(f.due_date).getTime() < now;
        const when = new Date(f.due_date).toLocaleString('en-IN', { day: '2-digit', month: 'short', hour: 'numeric', minute: '2-digit' });
        return `• **${f.lead_name}** — ${f.title} (${isOver ? 'Overdue: ' : 'Due: '}${when})`;
      })
      .join('\n');

    return {
      text: `Found **${relevant.length} follow-up${relevant.length === 1 ? '' : 's'}** overdue or due today:\n\n${summaryLines}`,
      uiBlocks: matchedLeads.length > 0
        ? [{ type: 'leads_table', title: 'Follow-Up Leads', subtitle: `${matchedLeads.length} matching records`, leads: serializeLeadsForTable(matchedLeads.slice(0, 8), pipelinesList) }]
        : [],
      actionPlan: null,
      draftCard: null,
      model: 'local-crm-engine'
    };
  }

  // 0.7. Meta Ad Budget, Burn Rate & Form Cost-per-Lead Intelligence
  if (/\b(ad\s*budget|ad\s*spend|burn\s*rate|runway|cpl|cost\s*per\s*lead|meta\s*spend|roas|ad\s*forms?|lead\s*forms?)\b/i.test(q)) {
    if (!context.adMetrics) {
      return {
        text: 'Meta Ad Budget metrics are not loaded or your account does not have Ad Budget visibility enabled. Check **Admin → Integrations → Facebook Ads** to verify connection.',
        uiBlocks: [],
        actionPlan: null,
        draftCard: null,
        model: 'local-crm-engine'
      };
    }
    const m = context.adMetrics;
    const formEntries = Object.entries(m.formCounts).sort((a, b) => b[1] - a[1]);
    const maxFormLeads = formEntries[0]?.[1] || 1;

    const lines = [
      `**Account**: ${m.accountName}`,
      m.balance !== null ? `**Available Balance**: ${formatCurrencyInr(m.balance)}` : null,
      `**Today's Spend**: ${formatCurrencyInr(m.todaySpend)} | **30-Day Spend**: ${formatCurrencyInr(m.spend30d)}`,
      m.avgDailyBurn > 0 ? `**Avg. Daily Burn (7d)**: ${formatCurrencyInr(m.avgDailyBurn)}/day${m.runwayDays !== null ? ` (~${m.runwayDays} days runway)` : ''}` : null,
      `**Meta Sales Leads**: ${m.metaLeadsCount}${m.cpl30d ? ` (Est. 30d CPL: ${formatCurrencyInr(m.cpl30d)}/lead)` : ''} — excludes Discovery/cold prospects.`
    ].filter(Boolean);

    const uiBlocks = formEntries.length > 0
      ? [
          {
            type: 'metrics_chart',
            title: 'Meta Lead Form Volume',
            subtitle: `${m.metaLeadsCount} inbound Meta leads`,
            items: formEntries.slice(0, 6).map(([name, count]) => ({
              label: name,
              value: count,
              formattedValue: `${count} leads`,
              pct: Math.round((count / maxFormLeads) * 100)
            }))
          }
        ]
      : [];

    return {
      text: `### Meta Ad Spend & Form Performance\n\n${lines.map((l) => `• ${l}`).join('\n')}`,
      uiBlocks,
      actionPlan: null,
      draftCard: null,
      model: 'local-crm-engine'
    };
  }

  // 1. Rep-specific inquiries & multi-turn pronoun resolution
  const repNames = Object.keys(context.repBreakdown);
  const isCopyOrTemplateQuery = /\b(template|templates|draft|write|compose|copy|script|message|whatsapp|email|meta\s*ad|short\s*one|pre-?call)\b/i.test(q);
  const hasRepInquiryIntent = /\b(rep|leads?|stats?|overview|workload|performance|activity|pipeline|stage|breakdown|assigned|count|how many|working on|worked on|handled|closed|won|lost)\b/i.test(q);
  let matchedRep = !isCopyOrTemplateQuery
    ? repNames.find((r) => {
        const rLower = r.toLowerCase();
        const firstWord = rLower.split(' ')[0];
        return q.includes(rLower) || (firstWord.length > 2 && new RegExp(`\\b${firstWord}\\b`, 'i').test(q));
      })
    : undefined;

  if (!matchedRep && !isCopyOrTemplateQuery && hasRepInquiryIntent && /\b(he|him|his|she|her)\b/i.test(q) && Array.isArray(chatHistory)) {
    for (let i = chatHistory.length - 1; i >= 0; i--) {
      const prevText = (chatHistory[i]?.text || '').toLowerCase();
      const prevRep = repNames.find((r) => {
        const rLower = r.toLowerCase();
        const firstWord = rLower.split(' ')[0];
        return prevText.includes(rLower) || (firstWord.length > 2 && prevText.includes(firstWord));
      });
      if (prevRep) {
        matchedRep = prevRep;
        break;
      }
    }
  }

  if (matchedRep && !/\b(move|reassign|assign|draft|whatsapp|email)\b/i.test(q)) {
    const repData = context.repBreakdown[matchedRep];
    const stageEntries = Object.entries(repData.stages).sort((a, b) => b[1] - a[1]);
    const maxCount = stageEntries[0]?.[1] || 1;
    const repLeads = scopedLeads.filter((l) => (l.assigned_to || l.assignedTo || 'Unassigned').trim() === matchedRep);

    const repSpecificWork = (context.repWorkedOnSummary || '')
      .split('\n')
      .find((line) => line.toLowerCase().includes(matchedRep.toLowerCase()));

    return {
      text: `### Rep Overview: ${matchedRep}\n\n` +
        (repSpecificWork ? `${repSpecificWork.replace(/^• /, '')}\n\n` : 'No stage changes recorded in the past 48 hours.\n\n') +
        `**Total Assigned Leads**: ${repData.total} | **New (48h)**: ${repData.newPast2Days}`,
      uiBlocks: [
        {
          type: 'metrics_chart',
          title: `${matchedRep} — Stage Breakdown`,
          subtitle: `${repData.total} leads`,
          items: stageEntries.map(([st, cnt]) => ({
            label: st,
            value: cnt,
            formattedValue: `${cnt}`,
            pct: Math.round((cnt / maxCount) * 100)
          }))
        },
        ...(repLeads.length > 0
          ? [{ type: 'leads_table', title: `Recent Leads for ${matchedRep}`, subtitle: `${Math.min(repLeads.length, 6)} of ${repLeads.length}`, leads: serializeLeadsForTable(repLeads.slice(0, 6), pipelinesList) }]
          : [])
      ],
      actionPlan: null,
      draftCard: null,
      model: 'local-crm-engine'
    };
  }

  // 2. Draft WhatsApp / Email message (only for a named/focused lead — never hijack generic templates)
  const isGenericTemplateRequest = /\b(template|templates|sample|example|generic|reusable|placeholder)\b/i.test(q);
  if (/\b(draft|write|compose)\b/i.test(q) || /\b(whatsapp|email)\b/i.test(q)) {
    const explicitLead = resolveTargetLead(userQuery, scopedLeads, chatHistory, focusLead);
    if (explicitLead && !isGenericTemplateRequest) {
      const leadName = explicitLead.name || 'there';
      const repName = currentUser?.name || 'SimpleCRM Team';
      const isEmailPreferred = /\bemail|mail\b/i.test(q) && !/\bwhatsapp\b/i.test(q);
      const interest = explicitLead.custom_fields?.interest || explicitLead.interest || explicitLead.form_name || 'your inquiry';
      const cleanInterest = humanizeFieldVal(interest);

      const body = `Hi ${leadName},\n\nFollowing up on ${cleanInterest}. Are you available for a quick 10-minute call today or tomorrow to discuss next steps?\n\nBest regards,\n${repName}`;

      return {
        text: `Prepared an editable ${isEmailPreferred ? 'Email' : 'WhatsApp'} draft for **${leadName}**. Edit below before sending.`,
        uiBlocks: [],
        actionPlan: null,
        draftCard: {
          channel: isEmailPreferred ? 'email' : 'whatsapp',
          leadId: explicitLead.id || null,
          leadName,
          leadPhone: explicitLead.phone || '',
          leadEmail: explicitLead.email || '',
          pipelineId: explicitLead.pipeline_id || null,
          stageId: explicitLead.stage || null,
          subject: `Following up on ${cleanInterest}`,
          body
        },
        model: 'local-crm-engine'
      };
    }
  }

  // 3. Untouched (>24h) or Stale (>5d) Leads
  if (/\b(untouched|waiting over 24|24 hours|stale|inactive|attention|neglected|triage)\b/i.test(q)) {
    const is24hQuery = /\b(untouched|24|triage)\b/i.test(q);
    const targetPool = is24hQuery ? context.untouchedLeads24h : context.staleLeads;
    const thresholdLabel = is24hQuery ? 'waiting over 24 hours in entry stage' : 'stalled > 5 days';

    if (targetPool.length === 0) {
      return {
        text: `No sales leads are currently ${thresholdLabel}${scopeNotice}.`,
        uiBlocks: [],
        actionPlan: null,
        draftCard: null,
        model: 'local-crm-engine'
      };
    }

    const previewLeads = targetPool.slice(0, 8);
    return {
      text: `Found **${targetPool.length} lead${targetPool.length === 1 ? '' : 's'}** ${thresholdLabel}${scopeNotice}. You can open, message, or propose stage/rep updates inline below.`,
      uiBlocks: [
        {
          type: 'leads_table',
          title: is24hQuery ? 'Untouched Leads (>24h)' : 'Stale Leads (>5d)',
          subtitle: `Showing ${previewLeads.length} of ${targetPool.length}`,
          leads: serializeLeadsForTable(previewLeads, pipelinesList)
        }
      ],
      actionPlan: null,
      draftCard: null,
      model: 'local-crm-engine'
    };
  }

  // 4. Time-Based Inflow & Stage Distribution
  const isAskingToday = /\b(today|today's)\b/i.test(q);
  const isAskingYesterday = /\b(yesterday|yesterday's)\b/i.test(q);
  const isAskingThisWeek = /\b(this week|past week|past 7 days|last 7 days|weekly)\b/i.test(q);
  const isAskingDistribution = /\b(distribution|breakdown|split|ratio|by stage|spread|funnel|conversion|pipeline summary|overview|status)\b/i.test(q);
  const isAskingInflowCount = /\b(how many|count|total|number of|inflow|came|arrived|received|incoming)\b/i.test(q) && /\b(lead|leads|prospect|prospects)\b/i.test(q);

  if (isAskingInflowCount || isAskingDistribution || ((isAskingToday || isAskingYesterday || isAskingThisWeek) && /\blead|leads|prospect/i.test(q))) {
    let targetLeads = scopedLeads;
    let title = context.wantsDiscovery ? 'CRM & Discovery Breakdown' : 'Sales Pipeline Distribution';

    if (isAskingToday) {
      targetLeads = context.leadsToday;
      title = "Today's Lead Inflow";
    } else if (isAskingYesterday) {
      targetLeads = context.leadsYesterday;
      title = "Yesterday's Lead Inflow";
    } else if (isAskingThisWeek) {
      targetLeads = context.leadsPast7Days;
      title = 'Past 7 Days Lead Inflow';
    }

    const stageMap = {};
    targetLeads.forEach((l) => {
      const st = resolveStageName(l.stage, pipelinesList);
      stageMap[st] = (stageMap[st] || 0) + 1;
    });

    const stageEntries = Object.entries(stageMap).sort((a, b) => b[1] - a[1]);
    const totalCount = targetLeads.length;

    const chartItems = stageEntries.map(([st, cnt]) => ({
      label: st,
      value: cnt,
      formattedValue: `${cnt} (${totalCount > 0 ? Math.round((cnt / totalCount) * 100) : 0}%)`,
      pct: totalCount > 0 ? Math.round((cnt / totalCount) * 100) : 0
    }));

    const uiBlocks = [];
    if (chartItems.length > 0) {
      uiBlocks.push({
        type: 'metrics_chart',
        title: `${title} — By Stage`,
        subtitle: `${totalCount} leads`,
        items: chartItems
      });
    }
    if (targetLeads.length > 0) {
      uiBlocks.push({
        type: 'leads_table',
        title: 'Matching Leads',
        subtitle: `Showing ${Math.min(targetLeads.length, 6)} of ${targetLeads.length}`,
        leads: serializeLeadsForTable(targetLeads.slice(0, 6), pipelinesList)
      });
    }

    return {
      text: `### ${title}${scopeNotice}\n\n` +
        `• **Total Leads**: ${totalCount} | **Pipeline Value**: ${formatCurrencyInr(context.totalPipelineValue)}\n` +
        (!context.wantsDiscovery && context.coldLeadsExcludedCount > 0
          ? `• *Excluded ${context.coldLeadsExcludedCount} Discovery/cold prospects from sales metrics.*\n`
          : ''),
      uiBlocks,
      actionPlan: null,
      draftCard: null,
      model: 'local-crm-engine'
    };
  }

  // 5. Team Workload Chart
  if (/\b(team|rep|workload|rep performance)\b/i.test(q)) {
    if (!context.isScopeAll) {
      return {
        text: `Detailed team workload is only visible to Administrators. You currently have **${context.totalLeads} assigned leads**.`,
        uiBlocks: [],
        actionPlan: null,
        draftCard: null,
        model: 'local-crm-engine'
      };
    }

    const repEntries = Object.entries(context.repWorkload).sort((a, b) => b[1] - a[1]);
    const maxRep = repEntries[0]?.[1] || 1;
    return {
      text: `### Sales Team Workload${scopeNotice}\n\n` +
        (context.repWorkedOnSummary ? `**Past 48 Hours Activity:**\n${context.repWorkedOnSummary}` : 'No stage changes recorded in the past 48 hours.'),
      uiBlocks: [
        {
          type: 'metrics_chart',
          title: 'Leads per Representative',
          subtitle: `${context.totalLeads} total leads`,
          items: repEntries.map(([rep, cnt]) => ({
            label: rep,
            value: cnt,
            formattedValue: `${cnt} leads`,
            pct: Math.round((cnt / maxRep) * 100)
          }))
        }
      ],
      actionPlan: null,
      draftCard: null,
      model: 'local-crm-engine'
    };
  }

  // 6. Discovery Pipeline Creation
  const isPipelineCreationIntent =
    (q.includes('target') && (q.includes('customer') || q.includes('who') || q.includes('want') || q.includes('software') || q.includes('leads') || q.includes('buyers'))) ||
    /\b(create|setup|set up|build)\s+(a\s+)?(custom\s+|b2b\s+|b2c\s+|discovery\s+)?pipeline\b/i.test(q);

  if (isPipelineCreationIntent) {
    const generated = generateHeuristicPipelineConfig(userQuery);
    return {
      text: `Prepared a **${generated.target_mode === 'b2c' ? 'B2C' : 'B2B'} Discovery Pipeline** blueprint: **${generated.name}** (${generated.stages.length} stages). Review and confirm below to create it.`,
      uiBlocks: [],
      actionPlan: {
        type: 'action_plan',
        title: `Create Pipeline: "${generated.name}"`,
        steps: [
          {
            id: `step_pipe_${Date.now()}`,
            enabled: true,
            type: 'create_pipeline',
            label: 'New Discovery Pipeline',
            pipelineName: generated.name,
            stageSummary: (generated.stages || []).map((s) => s.name).join(' → '),
            payload: generated
          }
        ]
      },
      draftCard: null,
      model: 'local-crm-engine'
    };
  }

  // 7. Create Sticky Task
  if (/\b(create task|add task|sticky note|to-?do)\b/i.test(q)) {
    const titleMatch = userQuery.replace(/create task|add task|create a task|add sticky note/gi, '').trim();
    const taskTitle = titleMatch ? titleMatch.charAt(0).toUpperCase() + titleMatch.slice(1) : 'Follow up with priority leads';
    return {
      text: `Prepared sticky note task **${taskTitle}**. Confirm below to add it to your To-Do's board.`,
      uiBlocks: [],
      actionPlan: {
        type: 'action_plan',
        title: 'Create Sticky Note Task',
        steps: [
          {
            id: `step_task_${Date.now()}`,
            enabled: true,
            type: 'create_task',
            label: 'Sticky Note Task',
            title: taskTitle,
            description: `Created via AI Co-Pilot (${currentUser?.name || 'CRM User'})`
          }
        ]
      },
      draftCard: null,
      model: 'local-crm-engine'
    };
  }

  // 8. Individual Lead Search
  const searchMatchedLeads = findRelevantLeads(userQuery, scopedLeads);
  if (searchMatchedLeads.length > 0) {
    if (searchMatchedLeads.length > 1) {
      const exactMatch = searchMatchedLeads.find((l) => l.name && q.includes(l.name.toLowerCase().trim()));
      if (!exactMatch) {
        return {
          text: `Found **${searchMatchedLeads.length} leads** matching "${userQuery.trim()}". Select or update any row below.`,
          uiBlocks: [
            {
              type: 'leads_table',
              title: 'Matching Leads',
              subtitle: `${searchMatchedLeads.length} candidates`,
              leads: serializeLeadsForTable(searchMatchedLeads.slice(0, 8), pipelinesList)
            }
          ],
          actionPlan: null,
          draftCard: null,
          model: 'local-crm-engine'
        };
      }
    }

    const lead = searchMatchedLeads[0];
    const customEntries = lead.custom_fields && typeof lead.custom_fields === 'object'
      ? Object.entries(lead.custom_fields)
          .filter(([k, v]) => v && !/^(leadgen_id|form_id|scraped_at|is_live|submissions_history)/i.test(k))
          .slice(0, 6)
          .map(([k, v]) => `• **${k.replace(/_/g, ' ')}**: ${humanizeFieldVal(v)}`)
          .join('\n')
      : '';

    return {
      text: `### ${lead.name}\n\n` +
        `• **Stage**: ${resolveStageName(lead.stage, pipelinesList)} | **Assigned**: ${lead.assigned_to || 'Unassigned'}\n` +
        `• **Phone**: ${lead.phone || '—'} | **Email**: ${lead.email || '—'}\n` +
        (lead.city ? `• **City**: ${lead.city}\n` : '') +
        (customEntries ? `\n${customEntries}\n` : '') +
        (lead.notes ? `\n**Notes**: ${lead.notes}` : ''),
      uiBlocks: [
        {
          type: 'leads_table',
          title: 'Lead Quick Controls',
          subtitle: lead.form_name || 'CRM Lead',
          leads: serializeLeadsForTable([lead], pipelinesList)
        }
      ],
      actionPlan: null,
      draftCard: null,
      model: 'local-crm-engine'
    };
  }

  // Default overview
  return {
    text: `I have live access to **${context.salesLeadsCount} sales leads** and **${context.totalDeals} deals**${scopeNotice}.\n\n` +
      `Try asking me:\n` +
      `• *"Show untouched leads waiting over 24 hours"*\n` +
      `• *"Compare Meta lead forms and cost per lead"*\n` +
      `• *"Just spoke to Prem, move him to Call Booked, add note, and remind me tomorrow 4pm"*\n` +
      `• *"Reassign untouched leads evenly among the team"*`,
    uiBlocks: [],
    actionPlan: null,
    draftCard: null,
    model: 'local-crm-engine'
  };
}

/**
 * Call Supabase Edge Function `ai-assistant`
 */
async function invokeAiEdgeFunction({ systemPrompt, messages }) {
  try {
    const { data, error } = await supabase.functions.invoke('ai-assistant', {
      body: {
        systemPrompt,
        messages,
        temperature: 0.25
      }
    });
    if (error || !data || data.fallback || !data.text) {
      return null;
    }
    return { text: data.text, model: data.model || 'edge-ai' };
  } catch (err) {
    console.warn('Edge function ai-assistant unavailable, using local engine:', err);
    return null;
  }
}

/**
 * Optional client-side OpenRouter fallback if Edge Function has no server key and browser has a key
 */
async function callClientOpenRouter({ systemPrompt, messages }) {
  const apiKey = getOpenRouterApiKey();
  if (!apiKey) return null;

  for (const model of OPENROUTER_MODELS) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 8000);
    try {
      const res = await fetch('https://openrouter.ai/api/v1/chat/completions', {
        method: 'POST',
        signal: controller.signal,
        headers: {
          Authorization: `Bearer ${apiKey}`,
          'Content-Type': 'application/json',
          'HTTP-Referer': typeof window !== 'undefined' ? window.location.origin : 'https://simplecrm.capoasis.com',
          'X-Title': 'simplecrm AI Co-Pilot'
        },
        body: JSON.stringify({
          model,
          messages: [{ role: 'system', content: systemPrompt }, ...messages],
          temperature: 0.25,
          max_tokens: 1500
        })
      });
      clearTimeout(timer);
      if (!res.ok) continue;
      const data = await res.json();
      const text = data?.choices?.[0]?.message?.content?.trim();
      if (text) return { text, model };
    } catch {
      clearTimeout(timer);
    }
  }
  return null;
}

/**
 * Extract optional ```crm_json ... ``` structured payload from LLM text
 */
function extractStructuredJsonFromText(rawText = '', { scopedLeads = [], pipelinesList = [], usersList = [] }) {
  let cleanText = rawText;
  let parsedJson = null;

  const match = rawText.match(/```(?:crm_json|json)\s*([\s\S]*?)```/i);
  if (match) {
    try {
      parsedJson = JSON.parse(match[1].trim());
      cleanText = rawText.replace(match[0], '').trim();
    } catch {
      parsedJson = null;
    }
  }

  // Never leak raw database UUIDs in visible prose
  cleanText = cleanText
    .replace(/\s*\([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\)/gi, '')
    .trim();

  if (!parsedJson || typeof parsedJson !== 'object') {
    return { cleanText, uiBlocks: [], actionPlan: null, draftCard: null };
  }

  const uiBlocks = [];
  if (Array.isArray(parsedJson.uiBlocks)) {
    for (const blk of parsedJson.uiBlocks) {
      if (!blk || !blk.type) continue;
      if (blk.type === 'leads_table' && Array.isArray(blk.leadIds)) {
        const matched = blk.leadIds
          .map((id) => scopedLeads.find((l) => String(l.id) === String(id)))
          .filter(Boolean);
        if (matched.length > 0) {
          uiBlocks.push({
            type: 'leads_table',
            title: blk.title || 'Matching Leads',
            subtitle: blk.subtitle || `${matched.length} leads`,
            leads: serializeLeadsForTable(matched, pipelinesList)
          });
        }
      } else if (blk.type === 'metrics_chart' && Array.isArray(blk.items) && blk.items.length > 0) {
        uiBlocks.push(blk);
      }
    }
  }

  let actionPlan = null;
  if (parsedJson.actionPlan && Array.isArray(parsedJson.actionPlan.steps) && parsedJson.actionPlan.steps.length > 0) {
    const validSteps = parsedJson.actionPlan.steps
      .map((s, idx) => {
        const target = s.leadId ? scopedLeads.find((l) => String(l.id) === String(s.leadId)) : null;
        if (s.type === 'update_lead_stage' && target) {
          const resolved = resolveStageForLead(target, s.newStage || s.newStageId || s.newStageLabel, pipelinesList);
          return {
            id: `llm_step_${Date.now()}_${idx}`,
            enabled: true,
            type: 'update_lead_stage',
            label: 'Pipeline Stage',
            leadId: target.id,
            leadName: target.name || 'Lead',
            newStageId: resolved.stageId,
            newStageLabel: resolved.stageLabel,
            stageOptions: getPipelineStageOptions(target, pipelinesList)
          };
        }
        if (s.type === 'append_lead_note' && target && s.noteText) {
          return {
            id: `llm_step_${Date.now()}_${idx}`,
            enabled: true,
            type: 'append_lead_note',
            label: 'Internal Note',
            leadId: target.id,
            leadName: target.name || 'Lead',
            noteText: String(s.noteText)
          };
        }
        if (s.type === 'schedule_followup' && target) {
          return {
            id: `llm_step_${Date.now()}_${idx}`,
            enabled: true,
            type: 'schedule_followup',
            label: 'Schedule Follow-up',
            leadId: target.id,
            leadName: target.name || 'Lead',
            leadPhone: target.phone || '',
            leadEmail: target.email || '',
            title: s.title || `Follow up with ${target.name}`,
            dueDate: s.dueDate && /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}/.test(s.dueDate) ? s.dueDate.slice(0, 16) : parseNaturalDateTime(s.dueDate || 'tomorrow 11am'),
            description: s.description || ''
          };
        }
        if (s.type === 'assign_lead' && target && s.assignTo) {
          return {
            id: `llm_step_${Date.now()}_${idx}`,
            enabled: true,
            type: 'assign_lead',
            label: 'Assigned Rep',
            leadId: target.id,
            leadName: target.name || 'Lead',
            assignTo: s.assignTo,
            repOptions: (usersList || []).filter((u) => u?.name).map((u) => ({ value: u.name, label: u.name }))
          };
        }
        if (s.type === 'create_task' && s.title) {
          return {
            id: `llm_step_${Date.now()}_${idx}`,
            enabled: true,
            type: 'create_task',
            label: 'Sticky Note Task',
            title: s.title,
            description: s.description || ''
          };
        }
        return null;
      })
      .filter(Boolean);

    if (validSteps.length > 0) {
      actionPlan = {
        type: 'action_plan',
        title: parsedJson.actionPlan.title || 'Proposed CRM Updates',
        steps: validSteps
      };
    }
  }

  let draftCard = null;
  if (parsedJson.draftCard && parsedJson.draftCard.body) {
    const target = parsedJson.draftCard.leadId
      ? scopedLeads.find((l) => String(l.id) === String(parsedJson.draftCard.leadId))
      : null;
    draftCard = {
      channel: parsedJson.draftCard.channel === 'email' ? 'email' : 'whatsapp',
      leadId: target?.id || parsedJson.draftCard.leadId || null,
      leadName: target?.name || parsedJson.draftCard.leadName || 'Lead',
      leadPhone: target?.phone || parsedJson.draftCard.leadPhone || '',
      leadEmail: target?.email || parsedJson.draftCard.leadEmail || '',
      pipelineId: target?.pipeline_id || null,
      stageId: target?.stage || null,
      subject: parsedJson.draftCard.subject || 'Following up on your inquiry',
      body: parsedJson.draftCard.body
    };
  }

  return { cleanText, uiBlocks, actionPlan, draftCard };
}

/**
 * Main AI Co-Pilot Entry Point
 */
export async function askAiAssistant(
  userMessage,
  {
    leads = [],
    deals = [],
    pipelinesList = [],
    usersList = [],
    currentUser = {},
    chatHistory = [],
    activities = [],
    activeTab = '',
    adminSubTab = '',
    adBudget = null,
    focusLead = null,
    onChunk = null
  }
) {
  const partitioned = partitionCrmData({ leads, pipelinesList, activeTab, queryText: userMessage });
  const scopedLeads = getScopedLeads(partitioned.activeLeads, currentUser);
  const completeActivities = await fetchFullActivities(activities);

  // Check for AI Pipeline Creation Intent first (uses dedicated pipelineAiGenerator)
  const qLower = String(userMessage || '').toLowerCase();
  const isPipelineCreationIntent =
    (qLower.includes('target') && (qLower.includes('customer') || qLower.includes('who') || qLower.includes('want') || qLower.includes('software') || qLower.includes('leads') || qLower.includes('buyers'))) ||
    /\b(create|setup|set up|build)\s+(a\s+)?(custom\s+|b2b\s+|b2c\s+|discovery\s+)?pipeline\b/i.test(qLower);

  if (isPipelineCreationIntent) {
    const generated = await generatePipelineConfigFromPrompt(userMessage);
    const res = {
      text: `Prepared a **${generated.target_mode === 'b2c' ? 'B2C' : 'B2B'} Discovery Pipeline** blueprint for **${generated.name}** (${generated.stages.length} stages).\n\n${generated.explanation || ''}`,
      uiBlocks: [],
      actionPlan: {
        type: 'action_plan',
        title: `Create Pipeline: "${generated.name}"`,
        steps: [
          {
            id: `step_pipe_${Date.now()}`,
            enabled: true,
            type: 'create_pipeline',
            label: 'New Discovery Pipeline',
            pipelineName: generated.name,
            stageSummary: (generated.stages || []).map((s) => s.name).join(' → '),
            payload: generated
          }
        ]
      },
      draftCard: null,
      model: 'ai-pipeline-architect'
    };
    if (onChunk && res.text) onChunk(res.text);
    return res;
  }

  // Always compute structured local result so compound commands & UI blocks work reliably
  const localRes = queryLocalCrmEngine(userMessage, {
    leads,
    deals,
    pipelinesList,
    usersList,
    currentUser,
    activities: completeActivities,
    chatHistory,
    activeTab,
    adBudget,
    focusLead
  });

  // For deterministic multi-step action plans (voice post-call updates, bulk reassign) or simple drafts,
  // still enrich prose via Edge Function if available — otherwise return localRes cleanly.
  const context = buildCrmContext({
    leads,
    deals,
    pipelinesList,
    usersList,
    currentUser,
    activities: completeActivities,
    activeTab,
    queryText: userMessage,
    adBudget
  });

  const targetLead = resolveTargetLead(userMessage, scopedLeads, chatHistory, focusLead);
  const compactRoster = scopedLeads
    .slice(0, 80)
    .map((l) => `${l.id} | ${l.name || 'Unnamed'} | ${resolveStageName(l.stage, pipelinesList)} | ${l.assigned_to || '-'} | ${l.city || '-'} | ${l.phone || '-'} | ${l.email || '-'}`)
    .join('\n');

  const compactActivities = (context.activitiesPast2Days || [])
    .slice(0, 25)
    .map((a) => `${a.created_at?.slice(0, 16) || ''} | ${a.user_name || '-'} | ${a.lead_name || '-'} | ${a.type || '-'} | ${a.details || ''}`)
    .join('\n');

  const adContextStr = context.adMetrics
    ? `\nMETA AD BUDGET & SPEND (Sales Leads Only):\n- Balance: ${context.adMetrics.balance !== null ? formatCurrencyInr(context.adMetrics.balance) : 'N/A'}\n- Today Spend: ${formatCurrencyInr(context.adMetrics.todaySpend)} | 30d Spend: ${formatCurrencyInr(context.adMetrics.spend30d)} | Avg Daily Burn: ${formatCurrencyInr(context.adMetrics.avgDailyBurn)}/day${context.adMetrics.runwayDays !== null ? ` (~${context.adMetrics.runwayDays}d runway)` : ''}\n- Meta Inbound Leads: ${context.adMetrics.metaLeadsCount} | Est 30d CPL: ${context.adMetrics.cpl30d ? formatCurrencyInr(context.adMetrics.cpl30d) : 'N/A'}\n- Forms Breakdown: ${JSON.stringify(context.adMetrics.formCounts)}\n`
    : '';

  const systemPrompt = `You are the executive AI Co-Pilot inside simplecrm.
Assisting: ${currentUser?.name || 'CRM User'} (Role: ${currentUser?.role || 'member'}, Active Screen: ${activeTab || 'Dashboard'}${adminSubTab ? '/' + adminSubTab : ''}, Scope: ${context.isScopeAll ? 'Full CRM' : 'Assigned Leads Only'}).

IMPORTANT SCOPE RULE:
- Discovery / cold prospects are EXCLUDED by default (${context.coldLeadsExcludedCount} cold prospects excluded). ${context.wantsDiscovery ? 'User explicitly requested Discovery/cold context.' : 'Do NOT mix Discovery prospects into sales numbers.'}
- Never claim to have mutated CRM data directly; all CRM writes must be proposed in \`crm_json.actionPlan\` for confirmation.
- Never print raw database IDs or UUIDs (e.g. \`d61759f1-...\`) in visible prose. IDs are strictly for internal \`crm_json\` fields.
- Write concise, clear, executive prose without decorative emojis.

STRICT \`crm_json\` RULES (do not over-attach blocks):
- Only emit \`uiBlocks\` (\`leads_table\`, \`metrics_chart\`) when the user explicitly asks to view, list, filter, or summarize leads, rep stats, pipeline counts, or metrics.
- When the user asks for a generic or reusable message template (e.g. with \`{{leadName}}\`) or general copywriting, return the template text cleanly in prose — do NOT pick a random lead and do NOT emit \`draftCard\`, \`leads_table\`, or \`actionPlan\`. Only emit \`draftCard\` when a specific lead is named or focused.
- Only emit \`actionPlan\` when the user explicitly asks to update a stage, add a note, schedule a follow-up, assign/reassign leads, or create a task/pipeline.
- For very short or ambiguous messages (like \`?\` or \`what?\`), reply with a brief 1-sentence clarifying question in plain text with NO \`crm_json\` block.
${targetLead ? `\nFOCUSED LEAD:\n${JSON.stringify({ id: targetLead.id, name: targetLead.name, phone: targetLead.phone, email: targetLead.email, city: targetLead.city, stage: resolveStageName(targetLead.stage, pipelinesList), assigned_to: targetLead.assigned_to, notes: targetLead.notes, custom_fields: targetLead.custom_fields })}` : ''}
${adContextStr}
REP BREAKDOWN:
${context.repBreakdownSummary || 'None'}

RECENT 48H ACTIVITIES:
${compactActivities || 'None'}

METRICS:
- Total Accessible Leads: ${context.totalLeads} (Today: ${context.leadsTodayCount}, Yesterday: ${context.leadsYesterdayCount}, 7d: ${context.leadsPast7DaysCount})
- Stage Counts: ${JSON.stringify(context.stageCounts)}
- Pipelines: ${context.pipelines.map((p) => `${p.name} [${p.stages.join(' -> ')}]`).join('; ')}
- Users: ${context.users.map((u) => u.name).join(', ')}

LEADS ROSTER (ID | Name | Stage | Rep | City | Phone | Email):
${compactRoster}

OPTIONAL STRUCTURED RESPONSE:
At the end of your reply, if returning a list of leads, bar chart metrics, outreach draft, or CRM actions, append a single \`\`\`crm_json block:
{
  "uiBlocks": [
    { "type": "leads_table", "title": "...", "leadIds": ["id1"] },
    { "type": "metrics_chart", "title": "...", "items": [{ "label": "Stage", "value": 10, "formattedValue": "10 (50%)", "pct": 50 }] }
  ],
  "draftCard": { "channel": "whatsapp", "leadId": "id1", "leadName": "Name", "subject": "...", "body": "..." },
  "actionPlan": {
    "title": "Proposed Updates",
    "steps": [
      { "type": "update_lead_stage", "leadId": "id1", "newStage": "Call Booked" },
      { "type": "append_lead_note", "leadId": "id1", "noteText": "..." },
      { "type": "schedule_followup", "leadId": "id1", "title": "...", "dueDate": "YYYY-MM-DDTHH:mm" },
      { "type": "assign_lead", "leadId": "id1", "assignTo": "Rep Name" }
    ]
  }
}`;

  const historyMsgs = (chatHistory || [])
    .slice(-5)
    .filter((m) => m && typeof m.text === 'string' && m.text.trim())
    .map((m) => ({
      role: m.sender === 'user' ? 'user' : 'assistant',
      content: m.text
    }));
  historyMsgs.push({ role: 'user', content: userMessage });

  const aiResult =
    (await invokeAiEdgeFunction({ systemPrompt, messages: historyMsgs })) ||
    (await callClientOpenRouter({ systemPrompt, messages: historyMsgs }));

  if (aiResult && aiResult.text) {
    const parsed = extractStructuredJsonFromText(aiResult.text, {
      scopedLeads,
      pipelinesList,
      usersList
    });

    const isExplicitLocalAction = Boolean(
      localRes.actionPlan?.steps?.length > 0 &&
      localRes.actionPlan.steps.every((s) =>
        ['create_pipeline', 'create_task', 'reassign_leads', 'update_lead_stage', 'append_lead_note', 'schedule_followup', 'assign_lead'].includes(s.type)
      )
    );

    const finalRes = {
      text: parsed.cleanText || localRes.text,
      uiBlocks: parsed.uiBlocks,
      actionPlan: parsed.actionPlan || (isExplicitLocalAction ? localRes.actionPlan : null),
      draftCard: parsed.draftCard,
      model: aiResult.model || 'edge-ai'
    };
    if (onChunk && finalRes.text) onChunk(finalRes.text);
    return finalRes;
  }

  // Seamless fallback to deterministic structured engine
  await new Promise((r) => setTimeout(r, 120));
  if (onChunk && localRes.text) onChunk(localRes.text);
  return localRes;
}

/**
 * Generate structured Call Prep & Outreach Draft for inline Lead Details AI Co-Pilot
 */
export async function generateLeadCallPrep({
  lead,
  pipeline = null,
  pipelinesList = [],
  activities = [],
  followUps = [],
  currentUser = {}
}) {
  if (!lead) return null;

  const ts = getLeadTimestamp(lead);
  const ageText = formatAgeLabel(ts);
  const stageName = resolveStageName(lead.stage, pipelinesList);
  const leadFollowUp = (followUps || []).find((f) => f && f.lead_id === lead.id && f.status !== 'completed');
  const leadActs = (activities || []).filter((a) => a && (a.lead_id === lead.id || a.lead_name === lead.name)).slice(0, 4);

  const ignoredKeys = new Set([
    'scraped_at', 'is_live_scraped', 'target_mode', 'requirement', 'location', 'source',
    'domain', 'date', 'created_at', 'form_id', 'form_name', 'leadgen_id', 'assigned_to',
    'assignedTo', 'stage', 'is_local_business', 'engine', 'is_valid_email', 'source_domain',
    'form_key', 'tracking_id', 'pixel_id', 'site_domain', 'page_url', 'submission_count',
    'last_submitted_at', 'submissions_history'
  ]);

  const signals = [];
  if (lead.custom_fields && typeof lead.custom_fields === 'object') {
    Object.entries(lead.custom_fields).forEach(([k, v]) => {
      if (!v || ignoredKeys.has(k)) return;
      signals.push(`${k.replace(/_/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase())}: ${humanizeFieldVal(v)}`);
    });
  }
  if (lead.city) signals.push(`Location: ${lead.city}`);

  const signalSummary = signals.length > 0 ? signals.join(' · ') : 'No extra form responses recorded.';
  const momentumParts = [`Currently in ${stageName} (created ${ageText})`];
  if (lead.assigned_to) momentumParts.push(`Assigned to ${lead.assigned_to}`);
  if (leadFollowUp) {
    momentumParts.push(`Pending follow-up: "${leadFollowUp.title}" (${new Date(leadFollowUp.due_date).toLocaleDateString('en-IN')})`);
  }
  if (leadActs.length > 0) {
    momentumParts.push(`${leadActs.length} logged activit${leadActs.length === 1 ? 'y' : 'ies'}`);
  }

  const firstSignal = signals[0] || lead.form_name || 'your inquiry';
  const defaultWhatsapp = `Hi ${lead.name || 'there'},\n\nThanks for reaching out via ${lead.form_name || 'our form'}${signals[0] ? ` (${humanizeFieldVal(signals[0].split(': ')[1] || '')})` : ''}. Do you have 10 minutes today for a quick intro call?\n\nBest,\n${currentUser?.name || 'SimpleCRM Team'}`;

  const fallbackResult = {
    snapshotRows: [
      { label: 'Lead Profile', value: `${lead.name || 'Prospect'} · ${lead.form_name || 'Direct Inquiry'}` },
      { label: 'Form Signals', value: signalSummary },
      { label: 'Stage & Momentum', value: momentumParts.join(' · ') },
      {
        label: 'Call Talking Points',
        bullets: [
          `Confirm requirements around ${humanizeFieldVal(firstSignal)} and clarify timeline to get started.`,
          lead.notes ? `Reference existing notes: "${lead.notes.slice(0, 90)}${lead.notes.length > 90 ? '...' : ''}"` : 'Qualify decision-maker authority, budget range, and preferred start timeline.',
          'Lock in a concrete next step (demo slot or proposal review) before ending the call.'
        ]
      }
    ],
    whatsappDraft: defaultWhatsapp,
    emailSubject: `Next steps on ${lead.form_name || 'your inquiry'}`,
    emailDraft: defaultWhatsapp,
    model: 'local-call-prep'
  };

  // Try Edge Function for richer tailored prep if online & configured
  try {
    const prompt = `Prepare a crisp sales Call Prep brief in JSON for this lead:\n${JSON.stringify({
      name: lead.name,
      city: lead.city,
      stage: stageName,
      pipeline: pipeline?.name,
      form_name: lead.form_name,
      notes: lead.notes,
      signals,
      momentum: momentumParts,
      repName: currentUser?.name
    })}\n\nReturn ONLY raw JSON matching:\n{"talkingPoints":["bullet 1","bullet 2","bullet 3"],"whatsappDraft":"...","emailSubject":"...","emailDraft":"..."}`;

    const edgeRes = await invokeAiEdgeFunction({
      systemPrompt: 'You are a concise sales call prep assistant. Return valid JSON only without markdown fences.',
      messages: [{ role: 'user', content: prompt }]
    });

    if (edgeRes?.text) {
      const cleaned = edgeRes.text.replace(/```json|```/gi, '').trim();
      const parsed = JSON.parse(cleaned);
      return {
        snapshotRows: [
          ...fallbackResult.snapshotRows.slice(0, 3),
          {
            label: 'Call Talking Points',
            bullets: Array.isArray(parsed.talkingPoints) && parsed.talkingPoints.length > 0
              ? parsed.talkingPoints.slice(0, 4)
              : fallbackResult.snapshotRows[3].bullets
          }
        ],
        whatsappDraft: parsed.whatsappDraft || fallbackResult.whatsappDraft,
        emailSubject: parsed.emailSubject || fallbackResult.emailSubject,
        emailDraft: parsed.emailDraft || parsed.whatsappDraft || fallbackResult.emailDraft,
        model: edgeRes.model
      };
    }
  } catch {
    // Use fallback cleanly
  }

  return fallbackResult;
}

/**
 * Execute a single confirmed CRM step
 */
async function executeSingleStep(step, { currentUser = {}, pipelinesList = [] }) {
  const activeCompanyId = getActiveCompanyId() || currentUser?.company_id;

  // 1. Update Lead Stage
  if (step.type === 'update_lead_stage' && step.leadId) {
    if (!hasPermission(currentUser, 'leads', 'edit')) {
      return { success: false, message: 'Permission denied: Leads edit permission required.' };
    }
    if (!activeCompanyId) return { success: false, message: 'No active workspace selected.' };

    const targetStageId = step.newStageId || step.newStage;
    const { data: leadRow, error: fetchErr } = await supabase
      .from('leads')
      .select('*')
      .eq('id', step.leadId)
      .eq('company_id', activeCompanyId)
      .maybeSingle();

    if (fetchErr) throw fetchErr;
    if (!leadRow) return { success: false, message: `Lead "${step.leadName || step.leadId}" not found.` };

    const leadScope = getLeadScope(currentUser);
    if (leadScope === 'assigned' && currentUser.role !== 'admin' && !isLeadAssignedToUser(leadRow, currentUser)) {
      return { success: false, message: 'Permission denied: You can only edit leads assigned to you.' };
    }

    const oldStageLabel = resolveStageName(leadRow.stage, pipelinesList);
    const { error } = await supabase
      .from('leads')
      .update({ stage: targetStageId })
      .eq('id', step.leadId)
      .eq('company_id', activeCompanyId);
    if (error) throw error;

    const newLabel = step.newStageLabel || resolveStageName(targetStageId, pipelinesList);
    await recordActivity({
      type: 'stage_change',
      leadId: step.leadId,
      leadName: leadRow.name || step.leadName,
      fromStage: oldStageLabel,
      toStage: newLabel,
      userName: currentUser?.name || 'AI Co-Pilot',
      details: `Moved from ${oldStageLabel} to ${newLabel} via AI Co-Pilot`
    });

    if (typeof window !== 'undefined') {
      window.dispatchEvent(new CustomEvent('crm-lead-updated', { detail: { leadId: step.leadId, patch: { stage: targetStageId } } }));
    }

    // Non-blocking Meta CAPI event if stage maps to won/qualified
    const matchedPipe = (pipelinesList || []).find((p) => p.id === leadRow.pipeline_id);
    const matchedStage = (matchedPipe?.stages || []).find((s) => String(s.id) === String(targetStageId) || String(s.label || s.name) === String(newLabel));
    if (matchedStage?.capi_event) {
      sendMetaCapiEvent({
        lead: leadRow,
        eventName: matchedStage.capi_event,
        stageId: targetStageId,
        stageName: newLabel,
        pipelineId: leadRow.pipeline_id,
        pipelineName: matchedPipe?.name,
        createdBy: 'ai_copilot'
      }).catch(() => {});
    }

    return { success: true, message: `Moved ${leadRow.name || 'Lead'} to "${newLabel}"` };
  }

  // 2. Append Internal Note
  if (step.type === 'append_lead_note' && step.leadId && step.noteText) {
    if (!hasPermission(currentUser, 'leads', 'edit')) {
      return { success: false, message: 'Permission denied: Leads edit permission required.' };
    }
    if (!activeCompanyId) return { success: false, message: 'No active workspace selected.' };

    const { data: leadRow, error: fetchErr } = await supabase
      .from('leads')
      .select('id, name, notes, assigned_to')
      .eq('id', step.leadId)
      .eq('company_id', activeCompanyId)
      .maybeSingle();

    if (fetchErr) throw fetchErr;
    if (!leadRow) return { success: false, message: `Lead "${step.leadName || step.leadId}" not found.` };

    const stamp = new Date().toLocaleDateString('en-IN', { day: '2-digit', month: 'short' });
    const existing = String(leadRow.notes || '').trim();
    const nextNotes = existing ? `${existing}\n[${stamp}] ${step.noteText.trim()}` : `[${stamp}] ${step.noteText.trim()}`;

    const { error } = await supabase
      .from('leads')
      .update({ notes: nextNotes })
      .eq('id', step.leadId)
      .eq('company_id', activeCompanyId);
    if (error) throw error;

    await recordActivity({
      type: 'note_added',
      leadId: step.leadId,
      leadName: leadRow.name || step.leadName,
      userName: currentUser?.name || 'AI Co-Pilot',
      details: `Added note: "${step.noteText.trim()}"`
    });

    if (typeof window !== 'undefined') {
      window.dispatchEvent(new CustomEvent('crm-lead-updated', { detail: { leadId: step.leadId, patch: { notes: nextNotes } } }));
    }

    return { success: true, message: `Added note to ${leadRow.name || 'Lead'}` };
  }

  // 3. Schedule Follow-up
  if (step.type === 'schedule_followup' && step.dueDate) {
    const created = await createFollowUp({
      leadId: step.leadId || null,
      leadName: step.leadName || 'Prospect',
      leadPhone: step.leadPhone || '',
      leadEmail: step.leadEmail || '',
      title: step.title || `Follow up with ${step.leadName || 'Lead'}`,
      description: step.description || '',
      dueDate: step.dueDate,
      userName: currentUser?.name || 'Sales Rep'
    });
    return { success: true, message: `Scheduled follow-up "${created.title}"` };
  }

  // 4. Assign Single Lead
  if (step.type === 'assign_lead' && step.leadId && step.assignTo) {
    if (!hasPermission(currentUser, 'leads', 'edit')) {
      return { success: false, message: 'Permission denied: Leads edit permission required.' };
    }
    if (!activeCompanyId) return { success: false, message: 'No active workspace selected.' };

    const { error } = await supabase
      .from('leads')
      .update({ assigned_to: step.assignTo })
      .eq('id', step.leadId)
      .eq('company_id', activeCompanyId);
    if (error) throw error;

    await recordActivity({
      type: 'assignment',
      leadId: step.leadId,
      leadName: step.leadName || 'Lead',
      assignedTo: step.assignTo,
      userName: currentUser?.name || 'AI Co-Pilot',
      details: `Assigned to ${step.assignTo} via AI Co-Pilot`
    });

    if (typeof window !== 'undefined') {
      window.dispatchEvent(new CustomEvent('crm-lead-updated', { detail: { leadId: step.leadId, patch: { assigned_to: step.assignTo } } }));
    }
    return { success: true, message: `Assigned ${step.leadName || 'Lead'} to ${step.assignTo}` };
  }

  // 5. Bulk Assign Leads
  if (step.type === 'bulk_assign_leads' && Array.isArray(step.assignments)) {
    if (!hasPermission(currentUser, 'leads', 'edit')) {
      return { success: false, message: 'Permission denied: Leads edit permission required.' };
    }
    if (!activeCompanyId) return { success: false, message: 'No active workspace selected.' };

    const validAssignments = step.assignments.filter((item) => item?.leadId && item?.assignTo);
    const isBulk = validAssignments.length > 1;
    const bulkBatchId = isBulk ? `bulk_reassign-${Date.now()}-${Math.random().toString(36).slice(2, 8)}` : null;
    const reassignedAt = new Date().toISOString();
    const customFieldsById = new Map();

    if (isBulk) {
      const ids = validAssignments.map((a) => a.leadId);
      const { data: existingRows } = await supabase
        .from('leads')
        .select('id, custom_fields')
        .eq('company_id', activeCompanyId)
        .in('id', ids);
      if (Array.isArray(existingRows)) {
        existingRows.forEach((r) => {
          customFieldsById.set(r.id, r.custom_fields && typeof r.custom_fields === 'object' ? r.custom_fields : {});
        });
      }
    }

    let updatedCount = 0;
    const assignedCounts = new Map();
    for (const item of validAssignments) {
      const existingCustom = customFieldsById.get(item.leadId) || {};
      const nextMeta = {
        from_name: null,
        to_name: item.assignTo,
        reassigned_at: reassignedAt,
        reason: 'bulk_reassign'
      };
      const preservedHistory = isBulk ? appendReassignmentHistory(existingCustom, nextMeta) : [];
      const updatePayload = isBulk
        ? {
            assigned_to: item.assignTo,
            custom_fields: {
              ...existingCustom,
              reassigned_meta: nextMeta,
              ...(preservedHistory.length > 0 ? { reassigned_history: preservedHistory } : {})
            }
          }
        : { assigned_to: item.assignTo };
      const { error } = await supabase
        .from('leads')
        .update(updatePayload)
        .eq('id', item.leadId)
        .eq('company_id', activeCompanyId);
      if (!error) {
        updatedCount += 1;
        if (item.assignTo && item.assignTo.toLowerCase() !== 'unassigned') {
          assignedCounts.set(item.assignTo, (assignedCounts.get(item.assignTo) || 0) + 1);
        }
        if (typeof window !== 'undefined') {
          window.dispatchEvent(new CustomEvent('crm-lead-updated', { detail: { leadId: item.leadId, patch: { assigned_to: item.assignTo } } }));
        }
      }
    }
    if (isBulk && assignedCounts.size > 0) {
      await sendBulkAssignSummaryNotifications({
        supabase,
        assignedCounts,
        source: 'bulk_reassign',
        batchId: bulkBatchId
      });
    }
    await recordActivity({
      type: 'bulk_assignment',
      leadName: `${updatedCount} leads`,
      userName: currentUser?.name || 'AI Co-Pilot',
      details: `Bulk assigned ${updatedCount} leads via AI Co-Pilot`
    });
    return { success: true, message: `Reassigned ${updatedCount} leads across team` };
  }

  // 6. To-Do Task
  if (step.type === 'create_task') {
    createTask({
      title: step.title,
      description: step.description || '',
      dueDate: dateKeyToIso(getTodayDateKey()),
      priority: 'medium',
      currentUser: { name: currentUser?.name || 'AI Co-Pilot' }
    });
    return { success: true, message: `Created task "${step.title}" on To-Do's board` };
  }

  // 7. Batch To-Do Tasks
  if (step.type === 'batch_task' && Array.isArray(step.payload)) {
    for (const item of step.payload) {
      createTask({
        title: item.title,
        description: item.description || '',
        dueDate: dateKeyToIso(getTodayDateKey()),
        priority: 'medium',
        currentUser: { name: currentUser?.name || 'AI Co-Pilot' }
      });
    }
    return { success: true, message: `Created ${step.payload.length} tasks on To-Do's board` };
  }

  // 8. Create Discovery Pipeline
  if (step.type === 'create_pipeline' && step.payload) {
    const p = step.payload;
    if (!activeCompanyId) return { success: false, message: 'No active workspace selected.' };

    const formattedStages = (p.stages || []).map((st, idx) => ({
      id: `stage_${Date.now()}_${idx}`,
      name: st.name,
      is_entry: idx === 0,
      is_won: Boolean(st.is_won),
      is_lost: Boolean(st.is_lost)
    }));

    const starterFields = p.target_mode === 'b2c'
      ? [
          { key: 'name', label: 'Full Name', show_on_card: false, is_core: true },
          { key: 'phone', label: 'Phone Number', show_on_card: true, is_core: true },
          { key: 'email', label: 'Email Address', show_on_card: false, is_core: true },
          { key: 'city', label: 'City / Area', show_on_card: true, is_core: false }
        ]
      : [
          { key: 'name', label: 'Full Name', show_on_card: false, is_core: true },
          { key: 'company', label: 'Company', show_on_card: true, is_core: false },
          { key: 'designation', label: 'Job Title / Designation', show_on_card: true, is_core: false },
          { key: 'phone', label: 'Phone Number', show_on_card: false, is_core: true },
          { key: 'email', label: 'Email Address', show_on_card: false, is_core: true },
          { key: 'linkedin', label: 'LinkedIn Profile', show_on_card: false, is_core: false }
        ];

    const discoveryConfigPayload = {
      enabled: true,
      target_mode: p.target_mode || 'b2b',
      autopilot_enabled: false,
      schedule_cadence: 'weekdays',
      schedule_time: '09:00',
      source: 'web_discovery',
      target_countries: p.target_countries || [],
      target_regions: p.target_regions || [],
      target_industries: p.target_industries || [],
      target_company_sizes: p.target_company_sizes || [],
      target_roles: p.target_roles || [],
      target_personas: p.target_personas || [],
      target_interests: p.target_interests || [],
      search_queries: p.search_queries || [],
      batch_size: 25,
      dedupe: {
        check_cold_leads: true,
        check_sales_leads: true,
        match_email: true,
        match_phone: true,
        match_domain: p.target_mode !== 'b2c',
        match_linkedin: true,
        on_duplicate: 'skip'
      }
    };

    const { data: newPipe, error: insertErr } = await supabase
      .from('pipelines')
      .insert([{
        company_id: activeCompanyId,
        name: p.name,
        pipeline_type: 'cold',
        is_default: false,
        stages: formattedStages,
        pipeline_fields: starterFields,
        discovery_config: discoveryConfigPayload,
        updated_at: new Date().toISOString()
      }])
      .select()
      .single();

    if (insertErr) throw insertErr;

    if (typeof window !== 'undefined') {
      window.dispatchEvent(new CustomEvent('crm:pipeline_created', { detail: { pipeline: newPipe, ...newPipe } }));
    }

    return { success: true, message: `Created Discovery Pipeline "${p.name}" (${formattedStages.length} stages)` };
  }

  return { success: false, message: 'Unsupported action type' };
}

/**
 * Execute either a multi-step ActionPlan or a single action
 */
export async function executeCrmAction(actionOrPlan, { currentUser = {}, pipelinesList = [] } = {}) {
  if (!actionOrPlan) return { success: false, message: 'No action provided' };

  try {
    if (actionOrPlan.type === 'action_plan' && Array.isArray(actionOrPlan.steps)) {
      const enabledSteps = actionOrPlan.steps.filter((s) => s && s.enabled !== false);
      if (enabledSteps.length === 0) {
        return { success: false, message: 'Select at least one action to apply.' };
      }

      const stepResults = [];
      for (const step of enabledSteps) {
        const res = await executeSingleStep(step, { currentUser, pipelinesList });
        stepResults.push(res);
      }

      const succeeded = stepResults.filter((r) => r.success);
      const failed = stepResults.filter((r) => !r.success);

      if (succeeded.length === 0) {
        return {
          success: false,
          message: failed[0]?.message || 'Failed to apply updates.',
          stepResults
        };
      }

      return {
        success: true,
        message: succeeded.map((r) => r.message).join(' · '),
        stepResults
      };
    }

    return await executeSingleStep(actionOrPlan, { currentUser, pipelinesList });
  } catch (err) {
    console.error('Error executing CRM action:', err);
    return { success: false, message: `Failed to execute action: ${err.message}` };
  }
}
