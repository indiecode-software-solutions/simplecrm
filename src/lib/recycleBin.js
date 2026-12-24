import { supabase } from './supabase';
import { getActiveCompanyId } from './tenant';
import { isLeadAssignedToUser } from './permissions';
import { recordActivity } from './activities';
import { fetchFollowUps } from './followups';

export const RECYCLE_BIN_RETENTION_DAYS = 30;

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const isUuid = (val) => typeof val === 'string' && UUID_REGEX.test(val.trim());

const getExpiryIso = (days = RECYCLE_BIN_RETENTION_DAYS) =>
  new Date(Date.now() + days * 24 * 60 * 60 * 1000).toISOString();

const resolvePipelineMeta = (leadRow, pipelines) => {
  if (!Array.isArray(pipelines) || pipelines.length === 0) {
    return {
      pipelineId: leadRow?.pipeline_id || null,
      pipelineName: null,
      stageLabel: leadRow?.stage || null
    };
  }
  const pipe =
    (leadRow?.pipeline_id && pipelines.find((p) => p.id === leadRow.pipeline_id)) ||
    pipelines.find((p) => p.is_default && p.pipeline_type !== 'cold') ||
    pipelines.find((p) => p.pipeline_type !== 'cold') ||
    pipelines[0] ||
    null;

  const stages = Array.isArray(pipe?.stages) ? pipe.stages : [];
  const matchedStage =
    stages.find((s) => s.id === leadRow?.stage) ||
    stages.find((s) => s.is_entry) ||
    stages.find((s) => s.id === 'new') ||
    stages[0] ||
    null;

  return {
    pipelineId: isUuid(leadRow?.pipeline_id) ? leadRow.pipeline_id : (isUuid(pipe?.id) ? pipe.id : null),
    pipelineName: pipe?.name || null,
    stageLabel: matchedStage?.label || matchedStage?.name || leadRow?.stage || null
  };
};

/**
 * Archive one or more leads (along with any linked follow-ups) into recycle_bin
 * before hard-deleting from the live leads table.
 */
export async function archiveLeadsToRecycleBin({
  leads = [],
  companyId = null,
  currentUser = null,
  pipelinesList = []
}) {
  try {
    const resolvedCompanyId = companyId || getActiveCompanyId();
    if (!resolvedCompanyId || !Array.isArray(leads) || leads.length === 0) return [];

    const validIds = leads.map((l) => l?.id).filter(isUuid);
    const passedById = new Map(leads.filter((l) => l?.id).map((l) => [l.id, l]));

    // Fetch fresh full lead rows so no DB column is missed on restore
    let freshLeadsById = new Map();
    if (validIds.length > 0) {
      const { data: freshRows, error: fetchErr } = await supabase
        .from('leads')
        .select('*')
        .in('id', validIds)
        .eq('company_id', resolvedCompanyId);
      if (!fetchErr && Array.isArray(freshRows)) {
        freshLeadsById = new Map(freshRows.map((r) => [r.id, r]));
      }
    }

    const fullLeads = [];
    const seen = new Set();
    validIds.forEach((id) => {
      if (seen.has(id)) return;
      seen.add(id);
      const row = freshLeadsById.get(id) || passedById.get(id);
      if (row) fullLeads.push(row);
    });
    if (fullLeads.length === 0) return [];

    // Resolve pipelines list if not supplied
    let pipelines = Array.isArray(pipelinesList) && pipelinesList.length > 0 ? pipelinesList : [];
    if (pipelines.length === 0) {
      const { data: pipeRows } = await supabase
        .from('pipelines')
        .select('id, name, pipeline_type, is_default, stages')
        .eq('company_id', resolvedCompanyId);
      if (Array.isArray(pipeRows)) pipelines = pipeRows;
    }

    // Fetch linked follow-ups so restoring the lead brings them back cleanly
    const followUpsByLeadId = new Map();
    const linkedFollowUpIds = [];
    if (validIds.length > 0) {
      const { data: fuRows, error: fuErr } = await supabase
        .from('follow_ups')
        .select('*')
        .in('lead_id', validIds)
        .eq('company_id', resolvedCompanyId);
      if (!fuErr && Array.isArray(fuRows)) {
        fuRows.forEach((fu) => {
          if (!fu?.lead_id) return;
          if (!followUpsByLeadId.has(fu.lead_id)) {
            followUpsByLeadId.set(fu.lead_id, []);
          }
          followUpsByLeadId.get(fu.lead_id).push(fu);
          if (isUuid(fu.id)) linkedFollowUpIds.push(fu.id);
        });
      }
    }

    const nowIso = new Date().toISOString();
    const expiresAt = getExpiryIso();
    const deletedById = isUuid(currentUser?.id) ? currentUser.id : null;
    const deletedByName = currentUser?.name || currentUser?.email || null;

    const archiveRows = fullLeads.map((lead) => {
      const meta = resolvePipelineMeta(lead, pipelines);
      const subtitle = [lead.phone, lead.email].filter(Boolean).join(' · ');
      const linked = followUpsByLeadId.get(lead.id) || [];
      return {
        company_id: resolvedCompanyId,
        entity_type: 'lead',
        entity_id: String(lead.id),
        title: lead.name || lead.phone || 'Unnamed Lead',
        subtitle,
        pipeline_id: meta.pipelineId,
        pipeline_name: meta.pipelineName,
        stage_label: meta.stageLabel,
        assigned_to: lead.assigned_to || lead.assignedTo || null,
        payload: lead,
        related_payload: linked,
        deleted_by_id: deletedById,
        deleted_by_name: deletedByName,
        deleted_at: nowIso,
        expires_at: expiresAt
      };
    });

    const { data: inserted, error: insertErr } = await supabase
      .from('recycle_bin')
      .insert(archiveRows)
      .select('id, entity_id');

    if (insertErr) {
      console.warn('Could not archive lead(s) to recycle bin:', insertErr.message);
      return [];
    }

    // Remove linked follow-ups from live table so no orphans remain
    if (linkedFollowUpIds.length > 0) {
      const { error: delFuErr } = await supabase
        .from('follow_ups')
        .delete()
        .in('id', linkedFollowUpIds)
        .eq('company_id', resolvedCompanyId);
      if (!delFuErr && typeof window !== 'undefined') {
        window.dispatchEvent(new CustomEvent('crm-followups-updated', { detail: { archivedWithLead: true } }));
      }
    }

    return inserted || [];
  } catch (err) {
    console.warn('Error archiving leads to recycle bin:', err);
    return [];
  }
}

/**
 * Archive a follow-up into recycle_bin before deleting it from follow_ups.
 */
export async function archiveFollowUpToRecycleBin({
  followUp,
  companyId = null,
  currentUser = null
}) {
  try {
    const resolvedCompanyId = companyId || getActiveCompanyId();
    if (!resolvedCompanyId || !followUp) return null;

    let fullRow = followUp;
    if (isUuid(followUp.id)) {
      const { data, error } = await supabase
        .from('follow_ups')
        .select('*')
        .eq('id', followUp.id)
        .eq('company_id', resolvedCompanyId)
        .maybeSingle();
      if (!error && data) {
        fullRow = data;
      }
    }

    if (!fullRow?.id && !fullRow?.title) return null;

    const nowIso = new Date().toISOString();
    const row = {
      company_id: resolvedCompanyId,
      entity_type: 'follow_up',
      entity_id: String(fullRow.id || ''),
      title: fullRow.title || 'Follow-up',
      subtitle: [fullRow.lead_name, fullRow.lead_phone].filter(Boolean).join(' · '),
      pipeline_id: null,
      pipeline_name: null,
      stage_label: fullRow.status === 'completed' ? 'Done' : null,
      assigned_to: fullRow.assigned_to || fullRow.created_by || null,
      payload: fullRow,
      related_payload: [],
      deleted_by_id: isUuid(currentUser?.id) ? currentUser.id : null,
      deleted_by_name: currentUser?.name || currentUser?.email || null,
      deleted_at: nowIso,
      expires_at: getExpiryIso()
    };

    const { data: inserted, error: insertErr } = await supabase
      .from('recycle_bin')
      .insert([row])
      .select('id')
      .maybeSingle();

    if (insertErr) {
      console.warn('Could not archive follow-up to recycle bin:', insertErr.message);
      return null;
    }
    return inserted || null;
  } catch (err) {
    console.warn('Error archiving follow-up to recycle bin:', err);
    return null;
  }
}

/**
 * Fetch active (non-expired) recycle bin items for the current company.
 * Admins see all items; reps see items they deleted or that were assigned to them.
 */
export async function fetchRecycleBinItems({ currentUser, canViewAll = false } = {}) {
  const companyId = getActiveCompanyId();
  if (!companyId) return [];

  const nowIso = new Date().toISOString();

  // Best-effort purge of expired items
  try {
    await supabase
      .from('recycle_bin')
      .delete()
      .eq('company_id', companyId)
      .lte('expires_at', nowIso);
  } catch {
    // Non-blocking cleanup
  }

  const { data, error } = await supabase
    .from('recycle_bin')
    .select('*')
    .eq('company_id', companyId)
    .gt('expires_at', nowIso)
    .order('deleted_at', { ascending: false });

  if (error) {
    throw error;
  }

  const rows = Array.isArray(data) ? data : [];
  if (currentUser?.role === 'admin' || canViewAll) {
    return rows;
  }

  const userNameLower = String(currentUser?.name || '').trim().toLowerCase();
  const userEmailLower = String(currentUser?.email || '').trim().toLowerCase();

  return rows.filter((row) => {
    if (currentUser?.id && row.deleted_by_id && String(row.deleted_by_id) === String(currentUser.id)) {
      return true;
    }
    const deletedByLower = String(row.deleted_by_name || '').trim().toLowerCase();
    if (deletedByLower && (deletedByLower === userNameLower || deletedByLower === userEmailLower)) {
      return true;
    }
    if (row.assigned_to && isLeadAssignedToUser({ assigned_to: row.assigned_to }, currentUser)) {
      return true;
    }
    return false;
  });
}

/**
 * Restore a single archived lead or follow-up back into its live table.
 */
export async function restoreRecycleBinItem(item, { currentUser = null } = {}) {
  const companyId = getActiveCompanyId();
  if (!companyId || !item?.id) {
    throw new Error('Unable to restore item: missing workspace context.');
  }

  if (item.entity_type === 'lead') {
    const rawPayload = item.payload && typeof item.payload === 'object' ? { ...item.payload } : null;
    if (!rawPayload) {
      throw new Error('Lead snapshot is missing or corrupted.');
    }

    // Validate pipeline & stage still exist; fall back cleanly if removed
    const { data: pipelinesData } = await supabase
      .from('pipelines')
      .select('id, name, pipeline_type, is_default, stages')
      .eq('company_id', companyId);

    const pipelines = Array.isArray(pipelinesData) ? pipelinesData : [];
    let targetPipeline =
      (rawPayload.pipeline_id && pipelines.find((p) => p.id === rawPayload.pipeline_id)) ||
      pipelines.find((p) => p.is_default && p.pipeline_type !== 'cold') ||
      pipelines.find((p) => p.pipeline_type !== 'cold') ||
      pipelines[0] ||
      null;

    const stages = Array.isArray(targetPipeline?.stages) ? targetPipeline.stages : [];
    let targetStageId = rawPayload.stage;
    if (stages.length > 0 && !stages.some((s) => s.id === targetStageId)) {
      const entryStage = stages.find((s) => s.is_entry) || stages.find((s) => s.id === 'new') || stages[0];
      targetStageId = entryStage?.id || targetStageId;
    }

    const originalCustomFields =
      rawPayload.custom_fields && typeof rawPayload.custom_fields === 'object' && !Array.isArray(rawPayload.custom_fields)
        ? { ...rawPayload.custom_fields }
        : {};

    const restoreRow = {
      ...rawPayload,
      company_id: companyId,
      pipeline_id: targetPipeline?.id || rawPayload.pipeline_id || null,
      stage: targetStageId,
      // Suppress Layer-1 lead_assigned notification on restore
      custom_fields: {
        ...originalCustomFields,
        suppress_assign_notification: 'true'
      }
    };

    let { error: upsertErr } = await supabase
      .from('leads')
      .upsert([restoreRow], { onConflict: 'id' });

    if (upsertErr && upsertErr.code === '23505' && String(upsertErr.message || '').toLowerCase().includes('leadgen')) {
      const retryRow = { ...restoreRow, leadgen_id: null };
      const retryRes = await supabase
        .from('leads')
        .upsert([retryRow], { onConflict: 'id' });
      upsertErr = retryRes.error;
    }

    if (upsertErr) {
      throw upsertErr;
    }

    // Remove temporary suppress flag without touching assigned_to (fires zero notifications)
    if (restoreRow.id) {
      await supabase
        .from('leads')
        .update({ custom_fields: originalCustomFields })
        .eq('id', restoreRow.id)
        .eq('company_id', companyId);
    }

    // Restore any linked follow-ups
    const relatedFollowUps = Array.isArray(item.related_payload) ? item.related_payload : [];
    if (relatedFollowUps.length > 0) {
      const scopedFollowUps = relatedFollowUps.map((fu) => ({
        ...fu,
        company_id: companyId
      }));
      await supabase
        .from('follow_ups')
        .upsert(scopedFollowUps, { onConflict: 'id' });
      await fetchFollowUps();
      if (typeof window !== 'undefined') {
        window.dispatchEvent(new CustomEvent('crm-followups-updated', { detail: { restored: true } }));
      }
    }

    await supabase
      .from('recycle_bin')
      .delete()
      .eq('id', item.id)
      .eq('company_id', companyId);

    try {
      recordActivity({
        type: 'lead_restored',
        leadId: restoreRow.id,
        leadName: restoreRow.name || item.title,
        userName: currentUser?.name,
        details: `Restored lead from Recycle Bin${targetPipeline?.name ? ` to ${targetPipeline.name}` : ''}`
      });
    } catch {
      // Non-blocking activity log
    }

    if (typeof window !== 'undefined') {
      window.dispatchEvent(
        new CustomEvent('crm-leads-restored', {
          detail: {
            leadId: restoreRow.id,
            pipelineId: restoreRow.pipeline_id
          }
        })
      );
    }

    return {
      restoredName: restoreRow.name || item.title,
      pipelineName: targetPipeline?.name || item.pipeline_name || null,
      relatedCount: relatedFollowUps.length
    };
  }

  if (item.entity_type === 'follow_up') {
    const rawPayload = item.payload && typeof item.payload === 'object' ? { ...item.payload } : null;
    if (!rawPayload) {
      throw new Error('Follow-up snapshot is missing or corrupted.');
    }

    const row = {
      ...rawPayload,
      company_id: companyId
    };

    const { error: upsertErr } = await supabase
      .from('follow_ups')
      .upsert([row], { onConflict: 'id' });

    if (upsertErr) {
      throw upsertErr;
    }

    await supabase
      .from('recycle_bin')
      .delete()
      .eq('id', item.id)
      .eq('company_id', companyId);

    await fetchFollowUps();
    if (typeof window !== 'undefined') {
      window.dispatchEvent(new CustomEvent('crm-followups-updated', { detail: { id: row.id, restored: true } }));
      window.dispatchEvent(new CustomEvent('crm-leads-restored', { detail: { followUpId: row.id } }));
    }

    return {
      restoredName: row.title || item.title,
      pipelineName: null,
      relatedCount: 0
    };
  }

  throw new Error('Unsupported item type.');
}

/**
 * Permanently remove a single item from recycle_bin.
 */
export async function permanentlyDeleteRecycleBinItem(itemId) {
  const companyId = getActiveCompanyId();
  if (!companyId || !itemId) return;
  const { error } = await supabase
    .from('recycle_bin')
    .delete()
    .eq('id', itemId)
    .eq('company_id', companyId);
  if (error) throw error;
}

/**
 * Permanently remove a list of visible item IDs from recycle_bin.
 */
export async function emptyRecycleBinItems(itemIds = []) {
  const companyId = getActiveCompanyId();
  if (!companyId || !Array.isArray(itemIds) || itemIds.length === 0) return;
  const { error } = await supabase
    .from('recycle_bin')
    .delete()
    .in('id', itemIds)
    .eq('company_id', companyId);
  if (error) throw error;
}
