/**
 * revenue.js - Deal value, closed revenue, currency formatting & rep incentive helpers
 */

import { supabase } from './supabase';
import { getActiveCompanyId } from './tenant';

export const SUPPORTED_CURRENCIES = [
  { code: 'INR', label: 'INR (₹)', symbol: '₹', locale: 'en-IN' },
  { code: 'USD', label: 'USD ($)', symbol: '$', locale: 'en-US' },
  { code: 'EUR', label: 'EUR (€)', symbol: '€', locale: 'de-DE' },
  { code: 'GBP', label: 'GBP (£)', symbol: '£', locale: 'en-GB' },
  { code: 'AED', label: 'AED (د.إ)', symbol: 'AED ', locale: 'en-AE' }
];

export function getCurrencyMeta(currencyCode = 'INR') {
  const code = String(currencyCode || 'INR').trim().toUpperCase();
  return SUPPORTED_CURRENCIES.find((c) => c.code === code) || SUPPORTED_CURRENCIES[0];
}

export function formatMoney(amount, currencyCode = 'INR', options = {}) {
  const num = Number(amount);
  const safe = Number.isFinite(num) ? num : 0;
  const meta = getCurrencyMeta(currencyCode);
  const maximumFractionDigits = options.decimals ?? (safe % 1 === 0 ? 0 : 2);
  try {
    return new Intl.NumberFormat(meta.locale, {
      style: 'currency',
      currency: meta.code,
      maximumFractionDigits
    }).format(safe);
  } catch {
    return `${meta.symbol}${safe.toLocaleString(meta.locale, { maximumFractionDigits })}`;
  }
}

export function formatMoneyCompact(amount, currencyCode = 'INR') {
  const num = Number(amount);
  const safe = Number.isFinite(num) ? num : 0;
  const meta = getCurrencyMeta(currencyCode);
  if (Math.abs(safe) >= 10000000) {
    return `${meta.symbol}${(safe / 10000000).toFixed(safe % 10000000 === 0 ? 0 : 1)}Cr`;
  }
  if (meta.code === 'INR' && Math.abs(safe) >= 100000) {
    return `${meta.symbol}${(safe / 100000).toFixed(safe % 100000 === 0 ? 0 : 1)}L`;
  }
  if (Math.abs(safe) >= 1000) {
    return `${meta.symbol}${(safe / 1000).toFixed(safe % 1000 === 0 ? 0 : 1)}k`;
  }
  return formatMoney(safe, meta.code);
}

/**
 * Determine whether a pipeline tracks financial deal revenue & incentives.
 * Cold / discovery pipelines default to false even if their Qualified stage has is_won = true.
 */
export function doesPipelineTrackRevenue(pipeline) {
  if (!pipeline) return false;
  if (pipeline.pipeline_type === 'cold') return false;
  return Boolean(pipeline.track_revenue);
}

/**
 * Determine whether a stage ID in a pipeline represents a won/closed stage.
 */
export function isPipelineStageWon(pipeline, stageId) {
  if (!pipeline || !stageId) return false;
  const stages = Array.isArray(pipeline.stages) ? pipeline.stages : [];
  const matched = stages.find((s) => String(s.id) === String(stageId));
  if (matched) {
    if (matched.is_won === true) return true;
    const label = String(matched.label || matched.id || '').toLowerCase();
    if (pipeline.pipeline_type !== 'cold' && /\b(won|onboarded|converted|closed\s*won)\b/i.test(label)) {
      return true;
    }
    return false;
  }
  if (pipeline.pipeline_type !== 'cold' && /^(won|closed_won|converted)$/i.test(String(stageId))) {
    return true;
  }
  return false;
}

export function isLeadLostInPipeline(pipeline, stageId) {
  if (!stageId) return false;
  const stages = Array.isArray(pipeline?.stages) ? pipeline.stages : [];
  const matched = stages.find((s) => String(s.id) === String(stageId));
  if (matched?.is_lost === true) return true;
  const label = String(matched?.label || stageId || '').toLowerCase();
  return /\b(lost|disqualified|closed\s*lost|unresponsive|junk|dropped)\b/i.test(label);
}

export function getLeadDisplayValue(lead, pipeline = null) {
  if (!lead) return 0;
  const isWon = isPipelineStageWon(pipeline, lead.stage) && doesPipelineTrackRevenue(pipeline);
  if (isWon && lead.closed_value !== null && lead.closed_value !== undefined && Number.isFinite(Number(lead.closed_value))) {
    return Number(lead.closed_value);
  }
  const expected = Number(lead.deal_value ?? lead.value ?? 0);
  return Number.isFinite(expected) && expected > 0 ? expected : 0;
}

export function getLeadClosedValue(lead) {
  if (!lead) return 0;
  if (lead.closed_value !== null && lead.closed_value !== undefined && Number.isFinite(Number(lead.closed_value))) {
    return Math.max(0, Number(lead.closed_value));
  }
  const fallback = Number(lead.deal_value ?? lead.value ?? 0);
  return Number.isFinite(fallback) && fallback > 0 ? fallback : 0;
}

/**
 * Resolve a rep's incentive percentage for a specific pipeline.
 * Priority: per-pipeline override -> incentive_rates.default -> incentive_percent -> 0.
 */
export function getRepIncentivePercent(user, pipelineId = null) {
  if (!user) return 0;
  const rates = user.incentive_rates && typeof user.incentive_rates === 'object' ? user.incentive_rates : {};
  if (pipelineId && rates[pipelineId] !== undefined && rates[pipelineId] !== null && rates[pipelineId] !== '') {
    const pipeRate = Number(rates[pipelineId]);
    if (Number.isFinite(pipeRate) && pipeRate >= 0) return pipeRate;
  }
  if (rates.default !== undefined && rates.default !== null && rates.default !== '') {
    const defRate = Number(rates.default);
    if (Number.isFinite(defRate) && defRate >= 0) return defRate;
  }
  const constant = Number(user.incentive_percent);
  return Number.isFinite(constant) && constant >= 0 ? constant : 0;
}

/**
 * Effective incentive rate for a won lead: uses frozen snapshot when present,
 * falling back to the rep's current rate only for legacy won rows without a snapshot.
 */
export function getLeadIncentiveRate(lead, user) {
  if (
    lead?.incentive_rate_snapshot !== null &&
    lead?.incentive_rate_snapshot !== undefined &&
    lead?.incentive_rate_snapshot !== ''
  ) {
    const snap = Number(lead.incentive_rate_snapshot);
    if (Number.isFinite(snap) && snap >= 0) return snap;
  }
  return getRepIncentivePercent(user, lead?.pipeline_id);
}

/**
 * Match a lead's owner to a CRM user (prefers won_by_user_id snapshot when won).
 */
export function resolveLeadOwnerUser(lead, usersList = []) {
  if (!lead || !Array.isArray(usersList) || usersList.length === 0) return null;
  if (lead.won_by_user_id) {
    const bySnap = usersList.find((u) => String(u.id) === String(lead.won_by_user_id));
    if (bySnap) return bySnap;
  }
  const assigned = String(lead.assigned_to || '').trim().toLowerCase();
  if (!assigned || assigned === 'unassigned' || assigned === 'none') return null;
  return (
    usersList.find((u) => {
      const name = String(u.name || '').trim().toLowerCase();
      const first = name.split(/\s+/)[0] || '';
      const email = String(u.email || '').trim().toLowerCase();
      const id = String(u.id || '').trim().toLowerCase();
      return assigned === name || (first && assigned === first) || (email && assigned === email) || (id && assigned === id);
    }) || null
  );
}

/**
 * Fetch immutable value history rows for a lead (gracefully returns [] if migration not applied yet).
 */
export async function fetchLeadValueHistory(leadId) {
  const companyId = getActiveCompanyId();
  if (!companyId || !leadId) return [];
  try {
    const { data, error } = await supabase
      .from('lead_value_history')
      .select('*')
      .eq('company_id', companyId)
      .eq('lead_id', leadId)
      .order('created_at', { ascending: false })
      .limit(100);
    if (error || !Array.isArray(data)) return [];
    return data;
  } catch {
    return [];
  }
}

/**
 * Check if a Supabase error indicates the revenue migration hasn't been run yet.
 */
export function isMissingRevenueSchemaError(err) {
  const msg = String(err?.message || err || '');
  return /column .* does not exist|schema cache|find_lead|lead_value_history|update_lead_closed_value/i.test(msg);
}

/**
 * Safely read currency from active company object (or cached fallback).
 */
export function getActiveCurrency(company = null) {
  const code = company?.currency || 'INR';
  return getCurrencyMeta(code).code;
}
