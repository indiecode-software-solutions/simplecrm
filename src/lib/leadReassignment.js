import { readTenantCache, writeTenantCache } from './tenant.js';

/**
 * Computes exact proportional lead counts using the Largest Remainder (Hamilton) method
 * so that weighted splits (e.g. 50/50, 70/30, 2:1:1) sum to `totalLeads` deterministically.
 *
 * @param {number} totalLeads
 * @param {Array<{ id?: string, name: string, weight: number }>} recipients
 * @returns {Array<{ name: string, weight: number, count: number, percentage: number }>}
 */
export function computeWeightedCounts(totalLeads, recipients) {
  const valid = (recipients || [])
    .map((r) => ({
      id: r.id,
      name: r.name,
      weight: Math.max(0, Number(r.weight) || 0)
    }))
    .filter((r) => r.name && r.weight > 0);

  if (valid.length === 0) return [];

  const totalWeight = valid.reduce((sum, r) => sum + r.weight, 0);
  if (totalWeight <= 0) return [];

  const exact = valid.map((r, index) => {
    const quota = (totalLeads * r.weight) / totalWeight;
    const floorCount = Math.floor(quota);
    return {
      ...r,
      index,
      count: floorCount,
      remainder: quota - floorCount,
      percentage: (r.weight / totalWeight) * 100
    };
  });

  let remaining = totalLeads - exact.reduce((sum, r) => sum + r.count, 0);
  if (remaining > 0) {
    const byRemainder = [...exact].sort((a, b) => {
      if (b.remainder !== a.remainder) return b.remainder - a.remainder;
      if (b.weight !== a.weight) return b.weight - a.weight;
      return a.index - b.index;
    });
    for (let i = 0; i < remaining; i += 1) {
      byRemainder[i % byRemainder.length].count += 1;
    }
  }

  return exact.map(({ name, weight, count, percentage }) => ({
    name,
    weight,
    count,
    percentage
  }));
}

/**
 * Distributes `leads` across `recipients` according to their weights.
 * Leads are sorted by `stage` and interleaved so each recipient gets a balanced
 * mix across pipeline columns. Only `assigned_to` is affected; `stage` is never changed.
 *
 * @param {Array<{ id: string, stage?: string }>} leads
 * @param {Array<{ id?: string, name: string, weight: number }>} recipients
 * @returns {Map<string, string[]>} Map of assignee name -> array of lead IDs
 */
export function computeWeightedLeadBatches(leads, recipients) {
  const counts = computeWeightedCounts(leads.length, recipients);
  const batches = new Map();
  if (counts.length === 0 || leads.length === 0) return batches;

  counts.forEach((c) => {
    if (c.count > 0) batches.set(c.name, []);
  });

  // Sort leads by stage so round-robin interleaving spreads each column fairly
  const sortedLeads = [...leads].sort((a, b) =>
    String(a.stage || '').localeCompare(String(b.stage || ''))
  );

  // Build interleaved assignment slots matching exact counts
  const remaining = counts.map((c) => ({ name: c.name, left: c.count }));
  let cursor = 0;

  for (const lead of sortedLeads) {
    let attempts = 0;
    while (attempts < remaining.length && remaining[cursor].left <= 0) {
      cursor = (cursor + 1) % remaining.length;
      attempts += 1;
    }
    const target = remaining[cursor];
    if (target && target.left > 0) {
      batches.get(target.name).push(lead.id);
      target.left -= 1;
    }
    cursor = (cursor + 1) % remaining.length;
  }

  return batches;
}

/**
 * Updates cached leads in localStorage so UI views stay consistent without touching `stage`.
 */
function syncLeadCacheAssignments(idToUpdate) {
  if (!idToUpdate || idToUpdate.size === 0) return;
  for (const cacheKey of ['crm_cached_leads', 'crm_cached_cold_leads']) {
    const cached = readTenantCache(cacheKey, null);
    if (!Array.isArray(cached) || cached.length === 0) continue;
    let changed = false;
    const updated = cached.map((lead) => {
      if (!lead?.id || !idToUpdate.has(lead.id)) return lead;
      changed = true;
      const patch = idToUpdate.get(lead.id);
      return {
        ...lead,
        assigned_to: patch.assigned_to,
        assignedTo: patch.assigned_to,
        ...(patch.custom_fields ? { custom_fields: patch.custom_fields } : {})
      };
    });
    if (changed) {
      writeTenantCache(cacheKey, updated);
    }
  }
}

/**
 * Sends one summary notification per recipient after a bulk assignment / import.
 * Fail-safe: never breaks the calling flow if notification delivery fails.
 */
export async function sendBulkAssignSummaryNotifications({
  supabase,
  assignedCounts,
  source = 'bulk_reassign',
  fromName = null,
  batchId = null
}) {
  if (!supabase || !assignedCounts || assignedCounts.size === 0) return;
  const resolvedBatchId = batchId || `${source}-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;

  const tasks = [];
  for (const [assignee, count] of assignedCounts.entries()) {
    const clean = String(assignee || '').trim();
    const lower = clean.toLowerCase();
    if (!clean || lower === 'unassigned' || lower === 'none' || !count || count <= 0) continue;

    tasks.push(
      (async () => {
        try {
          const { error } = await supabase.rpc('notify_bulk_lead_assignment', {
            p_assignee_name: clean,
            p_lead_count: count,
            p_source: source,
            p_from_name: fromName || null,
            p_batch_id: resolvedBatchId
          });
          if (error) {
            console.warn('[BulkNotify] Summary notification error:', error.message || error);
          }
        } catch (err) {
          console.warn('[BulkNotify] Failed to send summary notification:', err?.message || err);
        }
      })()
    );
  }

  if (tasks.length > 0) {
    await Promise.allSettled(tasks);
  }
}

/**
 * Builds the newest-first reassignment history array without losing previous transfer hops.
 * Backward compatible with legacy leads that only have `custom_fields.reassigned_meta`.
 */
export function appendReassignmentHistory(existingCustomFields, nextMeta) {
  const base = existingCustomFields && typeof existingCustomFields === 'object' ? existingCustomFields : {};
  const existingHistory = Array.isArray(base.reassigned_history)
    ? base.reassigned_history.filter((entry) => entry && typeof entry === 'object' && entry.from_name)
    : [];

  // Seed legacy single `reassigned_meta` if `reassigned_history` was not yet created
  const seededHistory =
    existingHistory.length > 0
      ? existingHistory
      : base.reassigned_meta?.from_name
        ? [base.reassigned_meta]
        : [];

  if (!nextMeta?.from_name) {
    return seededHistory.slice(0, 20);
  }

  const keyOf = (entry) =>
    `${String(entry?.from_name || '').trim().toLowerCase()}|${String(entry?.reassigned_at || '').trim()}`;
  const nextKey = keyOf(nextMeta);
  const deduped = seededHistory.filter((entry) => keyOf(entry) !== nextKey);

  return [nextMeta, ...deduped].slice(0, 20);
}

/**
 * Returns the newest-first reassignment chain for display on Lead Cards & Lead Details.
 * Works identically for legacy leads (single `reassigned_meta`) and new leads (`reassigned_history`).
 */
export function getLeadReassignmentChain(lead) {
  const cf = lead?.custom_fields && typeof lead.custom_fields === 'object' ? lead.custom_fields : {};
  const rawHistory = Array.isArray(cf.reassigned_history)
    ? cf.reassigned_history.filter((entry) => entry && typeof entry === 'object' && String(entry.from_name || '').trim())
    : [];
  const rawMeta =
    cf.reassigned_meta && typeof cf.reassigned_meta === 'object' && String(cf.reassigned_meta.from_name || '').trim()
      ? cf.reassigned_meta
      : null;

  const combined = [];
  const seen = new Set();
  const pushUnique = (entry) => {
    const nameKey = String(entry.from_name || '').trim().toLowerCase();
    const atKey = String(entry.reassigned_at || '').trim();
    const dedup = `${nameKey}|${atKey}`;
    if (!nameKey || seen.has(dedup)) return;
    seen.add(dedup);
    combined.push(entry);
  };

  if (rawMeta) pushUnique(rawMeta);
  rawHistory.forEach(pushUnique);

  // Sort newest first (keep relative order when timestamps tie or are absent)
  combined.sort((a, b) => {
    const ta = a.reassigned_at ? new Date(a.reassigned_at).getTime() : 0;
    const tb = b.reassigned_at ? new Date(b.reassigned_at).getTime() : 0;
    return tb - ta;
  });

  if (combined.length === 0) {
    return { latest: null, chain: [], otherCount: 0 };
  }

  const latest = combined[0];
  const latestNameKey = String(latest.from_name || '').trim().toLowerCase();
  const distinctOthers = new Set();
  for (let i = 1; i < combined.length; i += 1) {
    const k = String(combined[i].from_name || '').trim().toLowerCase();
    if (k && k !== latestNameKey) distinctOthers.add(k);
  }

  return {
    latest,
    chain: combined,
    otherCount: distinctOthers.size
  };
}

/**
 * Reassigns a deleted user's leads in Supabase while strictly preserving their `stage` / column.
 * Preserves full previous transfer hops in `custom_fields.reassigned_history` and always updates
 * `custom_fields.reassigned_meta` so the DB trigger suppresses per-lead push spam.
 *
 * @param {object} params
 * @param {object} params.supabase
 * @param {string} params.companyId
 * @param {Array<{ id: string, stage?: string, custom_fields?: object }>} params.leads
 * @param {'unassigned'|'single'|'weighted'} params.mode
 * @param {string} [params.previousAssigneeName]
 * @param {string} [params.singleAssignee]
 * @param {Array<{ id?: string, name: string, weight: number }>} [params.weightedRecipients]
 * @param {'user_deleted'|'bulk_reassign'} [params.reason]
 */
export async function reassignUserLeads({
  supabase,
  companyId,
  leads,
  mode,
  previousAssigneeName,
  singleAssignee,
  weightedRecipients,
  reason = 'user_deleted'
}) {
  if (!leads || leads.length === 0) return { updatedCount: 0 };
  if (!companyId) throw new Error('No active workspace selected.');

  /** @type {Map<string, string[]>} */
  const batches = new Map();

  if (mode === 'unassigned') {
    batches.set(
      'unassigned',
      leads.map((l) => l.id)
    );
  } else if (mode === 'single') {
    const targetName = (singleAssignee || '').trim();
    if (!targetName) {
      throw new Error('Please select a team member to receive the leads.');
    }
    batches.set(
      targetName,
      leads.map((l) => l.id)
    );
  } else if (mode === 'weighted') {
    const computed = computeWeightedLeadBatches(leads, weightedRecipients);
    if (computed.size === 0) {
      throw new Error('Please select at least one team member with a positive weight.');
    }
    for (const [assignee, ids] of computed.entries()) {
      if (ids.length > 0) batches.set(assignee, ids);
    }
  } else {
    throw new Error(`Unsupported reassignment mode: ${mode}`);
  }

  const leadsById = new Map(leads.map((l) => [l.id, l]));
  const reassignedAt = new Date().toISOString();
  const fromName = (previousAssigneeName || '').trim();
  const batchId = `${reason}-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
  const idToUpdate = new Map();
  const assignedCounts = new Map();

  // Always stamp `custom_fields.reassigned_meta` so DB trigger suppresses per-lead push storms;
  // never modify `stage` or `pipeline_id`.
  for (const [assignee, ids] of batches.entries()) {
    if (!ids.length) continue;

    for (let i = 0; i < ids.length; i += 20) {
      const chunk = ids.slice(i, i + 20);
      const results = await Promise.all(
        chunk.map(async (id) => {
          const lead = leadsById.get(id);
          const baseCustom = lead?.custom_fields && typeof lead.custom_fields === 'object' ? lead.custom_fields : {};
          const nextMeta = {
            from_name: fromName || null,
            to_name: assignee,
            reassigned_at: reassignedAt,
            reason
          };
          const nextHistory = appendReassignmentHistory(baseCustom, nextMeta);
          const nextCustomFields = {
            ...baseCustom,
            reassigned_meta: nextMeta,
            ...(nextHistory.length > 0 ? { reassigned_history: nextHistory } : {})
          };
          const { error } = await supabase
            .from('leads')
            .update({ assigned_to: assignee, custom_fields: nextCustomFields })
            .eq('id', id)
            .eq('company_id', companyId);
          return { id, error, nextCustomFields };
        })
      );
      const failed = results.find((r) => r.error);
      if (failed) {
        throw new Error(failed.error.message || 'Failed to reassign leads.');
      }
      results.forEach(({ id, nextCustomFields }) => {
        idToUpdate.set(id, { assigned_to: assignee, custom_fields: nextCustomFields });
      });
    }

    if (assignee && assignee.toLowerCase() !== 'unassigned') {
      assignedCounts.set(assignee, (assignedCounts.get(assignee) || 0) + ids.length);
    }
  }

  syncLeadCacheAssignments(idToUpdate);

  // Send exactly ONE summary notification per recipient (non-blocking fail-safe)
  await sendBulkAssignSummaryNotifications({
    supabase,
    assignedCounts,
    source: reason,
    fromName: fromName || null,
    batchId
  });

  return { updatedCount: idToUpdate.size };
}
