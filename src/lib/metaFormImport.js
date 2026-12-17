import { supabase } from './supabase';

export const cleanPhoneValue = (raw) => {
  if (!raw) return '';
  return String(raw).replace(/\D/g, '');
};

export const normalizePhone = (raw) => {
  const digits = cleanPhoneValue(raw);
  return digits.length >= 10 ? digits.slice(-10) : digits;
};

export const normalizeEmail = (raw) => {
  if (!raw) return '';
  return String(raw).trim().toLowerCase();
};

const formatLeadDate = (isoString) => {
  const d = isoString ? new Date(isoString) : new Date();
  if (Number.isNaN(d.getTime())) {
    const now = new Date();
    return `${String(now.getDate()).padStart(2, '0')}/${String(now.getMonth() + 1).padStart(2, '0')}/${now.getFullYear()}`;
  }
  return `${String(d.getDate()).padStart(2, '0')}/${String(d.getMonth() + 1).padStart(2, '0')}/${d.getFullYear()}`;
};

const isSecondaryEmailKey = (cleanName) =>
  /^(email|mail|emailaddress|workemail|workemailaddress|businessemail|businessemailaddress|officialemail|personalemail|contactemail|primaryemail|corporateemail|companyemail)$/.test(
    cleanName
  );

const isPhoneKey = (cleanName) =>
  /^(phonenumber|phone|mobile|mobilenumber|whatsapp|whatsappnumber|contactnumber|workphone|workphonenumber)$/.test(cleanName);

/**
 * Parse a raw Graph API lead record into CRM fields matching meta-webhook ingestion.
 */
export function parseMetaLeadRecord(rawLead, form) {
  const leadgenId = String(rawLead?.id || '').trim();
  const fieldData = Array.isArray(rawLead?.field_data) ? rawLead.field_data : [];

  let leadName = '';
  let firstName = '';
  let lastName = '';
  let leadPhone = '';
  let primaryEmail = '';
  const extraEmails = [];
  let leadCity = '';
  const customFields = {};

  for (const field of fieldData) {
    const rawName = String(field?.name || '');
    const lowerName = rawName.toLowerCase().trim();
    const cleanKey = lowerName.replace(/[^a-z0-9]/g, '');
    const val = String(field?.values?.[0] ?? '').trim();
    if (!val) continue;

    if (lowerName === 'full_name' || cleanKey === 'fullname' || cleanKey === 'name' || cleanKey === 'yourname') {
      if (!leadName) leadName = val;
    } else if (lowerName === 'first_name' || cleanKey === 'firstname') {
      firstName = val;
    } else if (lowerName === 'last_name' || cleanKey === 'lastname') {
      lastName = val;
    } else if (isPhoneKey(cleanKey)) {
      if (!leadPhone) leadPhone = cleanPhoneValue(val);
    } else if (lowerName === 'email') {
      if (!primaryEmail) primaryEmail = val;
      else extraEmails.push(val);
    } else if (isSecondaryEmailKey(cleanKey)) {
      extraEmails.push(val);
    } else if (lowerName === 'city' || cleanKey === 'city') {
      leadCity = val;
      customFields.City = val;
    } else {
      const cleanLabel = rawName.replace(/_/g, ' ').trim();
      const formattedLabel = cleanLabel.charAt(0).toUpperCase() + cleanLabel.slice(1);
      if (formattedLabel) customFields[formattedLabel] = val;
    }
  }

  if (!leadName) {
    leadName = `${firstName} ${lastName}`.trim() || 'Meta Lead';
  }

  const email = primaryEmail || extraEmails[0] || '';
  const altEmails = extraEmails.filter(
    (e) => normalizeEmail(e) && normalizeEmail(e) !== normalizeEmail(email)
  );
  const notes = altEmails.length > 0 ? `Alt Email: ${altEmails.join(', ')}` : '';

  const campaignName = String(rawLead?.campaign_name || '').trim();
  const campaignId = String(rawLead?.campaign_id || '').trim();
  const adsetName = String(rawLead?.adset_name || '').trim();
  const adName = String(rawLead?.ad_name || '').trim();

  if (campaignName) {
    customFields['Campaign Name'] = campaignName;
    customFields.utm_campaign = campaignName;
  }
  if (campaignId) customFields['Campaign ID'] = campaignId;
  if (adsetName) customFields['Ad Set'] = adsetName;
  if (adName) customFields['Ad Name'] = adName;

  return {
    leadgenId,
    name: leadName,
    phone: leadPhone,
    email,
    altEmails,
    city: leadCity,
    notes,
    campaignName,
    campaignId,
    customFields,
    formId: form?.form_id || null,
    formName: form?.form_name || 'Instant Form',
    createdTime: rawLead?.created_time || null,
    date: formatLeadDate(rawLead?.created_time)
  };
}

/**
 * Resolve destination pipeline & entry stage using form campaign rules, falling back cleanly.
 */
export function resolveTargetPipelineForMetaLead(parsedLead, form, fallbackPipelineId, pipelines = []) {
  const campaignRules = Array.isArray(form?.campaign_rules) ? form.campaign_rules : [];
  let matchedRule = null;

  if (campaignRules.length > 0 && (parsedLead.campaignName || parsedLead.campaignId)) {
    const cNameLower = parsedLead.campaignName.toLowerCase();
    const cIdLower = parsedLead.campaignId.toLowerCase();
    matchedRule =
      campaignRules.find((r) => {
        const pat = String(r?.pattern || '').trim().toLowerCase();
        if (!pat || !r?.pipeline_id) return false;
        if (r.match_type === 'exact') {
          return cNameLower === pat || cIdLower === pat;
        }
        return cNameLower.includes(pat) || cIdLower === pat;
      }) || null;
  }

  const defaultSalesPipeline =
    pipelines.find((p) => p.is_default && p.pipeline_type !== 'cold') ||
    pipelines.find((p) => p.pipeline_type !== 'cold') ||
    pipelines[0] ||
    null;

  const targetPipelineId =
    matchedRule?.pipeline_id || fallbackPipelineId || form?.pipeline_id || defaultSalesPipeline?.id || null;
  const targetPipe = pipelines.find((p) => p.id === targetPipelineId) || defaultSalesPipeline;

  let entryStage = matchedRule?.entry_stage_id || form?.entry_stage_id || 'new';
  if (Array.isArray(targetPipe?.stages) && targetPipe.stages.length > 0) {
    const hasStage = targetPipe.stages.some((s) => s.id === entryStage);
    if (!hasStage) entryStage = targetPipe.stages[0].id;
  }

  return {
    pipelineId: targetPipe?.id || targetPipelineId,
    pipelineName: targetPipe?.name || '',
    entryStage
  };
}

/**
 * Analyze raw Meta leads against existing CRM leads for duplicates & enrichment.
 */
export function analyzeMetaLeadsForImport({
  rawLeads = [],
  form,
  existingLeads = [],
  fallbackPipelineId,
  pipelines = [],
  skipDuplicates = true,
  enrichDuplicates = true
}) {
  const existingByLeadgen = new Map();
  const existingByPhone = new Map();
  const existingByEmail = new Map();

  existingLeads.forEach((lead) => {
    if (lead.leadgen_id) existingByLeadgen.set(String(lead.leadgen_id).trim(), lead);
    const pNorm = normalizePhone(lead.phone);
    if (pNorm && !existingByPhone.has(pNorm)) existingByPhone.set(pNorm, lead);
    const eNorm = normalizeEmail(lead.email);
    if (eNorm && !existingByEmail.has(eNorm)) existingByEmail.set(eNorm, lead);
  });

  const seenLeadgenInBatch = new Set();
  const seenPhonesInBatch = new Set();
  const seenEmailsInBatch = new Set();

  let readyCount = 0;
  let enrichCount = 0;
  let duplicateCount = 0;

  const rows = rawLeads.map((raw, idx) => {
    const parsed = parseMetaLeadRecord(raw, form);
    const routing = resolveTargetPipelineForMetaLead(parsed, form, fallbackPipelineId, pipelines);

    const normP = normalizePhone(parsed.phone);
    const allEmailsNorm = [parsed.email, ...(parsed.altEmails || [])]
      .map((e) => ({ raw: e, norm: normalizeEmail(e) }))
      .filter((e) => Boolean(e.norm));

    if (skipDuplicates) {
      const inBatchLeadgen = parsed.leadgenId && seenLeadgenInBatch.has(parsed.leadgenId);
      const inBatchPhone = normP && seenPhonesInBatch.has(normP);
      const inBatchEmail = allEmailsNorm.find((e) => seenEmailsInBatch.has(e.norm));

      if (inBatchLeadgen || inBatchPhone || inBatchEmail) {
        duplicateCount++;
        return {
          ...parsed,
          ...routing,
          rowNum: idx + 1,
          status: 'duplicate',
          reason: inBatchLeadgen
            ? 'Duplicate Meta Lead ID in batch'
            : inBatchPhone
              ? `Duplicate phone in batch (${parsed.phone})`
              : `Duplicate email in batch (${inBatchEmail.raw})`
        };
      }

      let matchedLead = parsed.leadgenId ? existingByLeadgen.get(parsed.leadgenId) : null;
      let matchSource = matchedLead ? 'Meta Lead ID already in CRM' : '';

      if (!matchedLead && normP) {
        matchedLead = existingByPhone.get(normP) || null;
        if (matchedLead) matchSource = `Phone exists in CRM (${parsed.phone})`;
      }

      if (!matchedLead) {
        const emailHit = allEmailsNorm.find((e) => existingByEmail.has(e.norm));
        if (emailHit) {
          matchedLead = existingByEmail.get(emailHit.norm);
          matchSource = `Email exists in CRM (${emailHit.raw})`;
        }
      }

      if (matchedLead) {
        if (parsed.leadgenId) seenLeadgenInBatch.add(parsed.leadgenId);
        if (normP) seenPhonesInBatch.add(normP);
        allEmailsNorm.forEach((e) => seenEmailsInBatch.add(e.norm));

        if (enrichDuplicates) {
          const enrichPatch = {};
          const addedLabels = [];

          if (!matchedLead.leadgen_id && parsed.leadgenId) {
            enrichPatch.leadgen_id = parsed.leadgenId;
            addedLabels.push('Meta Lead ID');
          }
          if (!matchedLead.phone && parsed.phone) {
            enrichPatch.phone = parsed.phone;
            addedLabels.push('Phone');
          }
          if (!matchedLead.email && parsed.email) {
            enrichPatch.email = parsed.email;
            addedLabels.push('Email');
          }
          if (!matchedLead.city && parsed.city) {
            enrichPatch.city = parsed.city;
            addedLabels.push('City');
          }
          if (!matchedLead.notes && parsed.notes) {
            enrichPatch.notes = parsed.notes;
            addedLabels.push('Notes');
          }

          const existingCustom =
            matchedLead.custom_fields && typeof matchedLead.custom_fields === 'object'
              ? matchedLead.custom_fields
              : {};
          const nextCustom = { ...existingCustom };
          let customUpdated = false;

          Object.entries(parsed.customFields || {}).forEach(([k, val]) => {
            if (val && !existingCustom[k]) {
              nextCustom[k] = val;
              addedLabels.push(k);
              customUpdated = true;
            }
          });
          if (customUpdated) {
            enrichPatch.custom_fields = nextCustom;
          }

          if (addedLabels.length > 0) {
            enrichCount++;
            return {
              ...parsed,
              ...routing,
              rowNum: idx + 1,
              existingLeadId: matchedLead.id,
              enrichPatch,
              enrichLabels: addedLabels,
              status: 'enrich',
              reason: `Will fill ${addedLabels.slice(0, 3).join(', ')}${addedLabels.length > 3 ? ` +${addedLabels.length - 3} more` : ''}`
            };
          }
        }

        duplicateCount++;
        return {
          ...parsed,
          ...routing,
          rowNum: idx + 1,
          status: 'duplicate',
          reason: enrichDuplicates ? `${matchSource} (no missing fields)` : matchSource
        };
      }
    }

    if (parsed.leadgenId) seenLeadgenInBatch.add(parsed.leadgenId);
    if (normP) seenPhonesInBatch.add(normP);
    allEmailsNorm.forEach((e) => seenEmailsInBatch.add(e.norm));

    readyCount++;
    return {
      ...parsed,
      ...routing,
      rowNum: idx + 1,
      status: 'ready',
      reason: 'New lead ready to import'
    };
  });

  return {
    rows,
    stats: {
      total: rows.length,
      ready: readyCount,
      enrich: enrichCount,
      duplicate: duplicateCount
    }
  };
}

/**
 * Filter distribution rules strictly to users currently belonging to this company's active crm_users roster.
 * Prevents deleted or cross-company users lingering in JSONB routing rules from ever receiving leads.
 */
export function filterRulesToActiveUsers(rules = [], activeUsers = []) {
  if (!Array.isArray(rules) || rules.length === 0) return [];
  if (!Array.isArray(activeUsers) || activeUsers.length === 0) return [];

  const idSet = new Set();
  const emailSet = new Set();
  const nameSet = new Set();

  activeUsers.forEach((u) => {
    if (u?.id) idSet.add(String(u.id));
    if (u?.email) emailSet.add(String(u.email).trim().toLowerCase());
    if (u?.name) nameSet.add(String(u.name).trim().toLowerCase());
  });

  return rules.filter((r) => {
    if (!r || r.enabled === false || r.active === false) return false;
    if (r.id && idSet.has(String(r.id))) return true;
    if (r.email && emailSet.has(String(r.email).trim().toLowerCase())) return true;
    if (r.name && nameSet.has(String(r.name).trim().toLowerCase())) return true;
    return false;
  });
}

/**
 * Resolve a single candidate assignee strictly against active crm_users for the company.
 */
export function resolveActiveAssignee(candidate, activeUsers = [], fallback = 'unassigned') {
  const cleaned = String(candidate || '').trim();
  if (!cleaned || cleaned.toLowerCase() === 'unassigned') return 'unassigned';
  if (!Array.isArray(activeUsers) || activeUsers.length === 0) {
    return fallback || 'unassigned';
  }
  const lower = cleaned.toLowerCase();
  const matched = activeUsers.find(
    (u) =>
      (u?.name && String(u.name).trim().toLowerCase() === lower) ||
      (u?.email && String(u.email).trim().toLowerCase() === lower)
  );
  if (matched) return matched.name || matched.email || fallback;
  return fallback || 'unassigned';
}

/**
 * Insert ready leads (with pipeline-level routing & distribution) and enrich existing duplicates.
 */
export async function executeMetaLeadsImport({
  companyId,
  form,
  analyzedRows = [],
  pipelines = [],
  currentUser,
  onProgress
}) {
  if (!companyId) throw new Error('No active workspace selected.');

  const readyRows = analyzedRows.filter((r) => r.status === 'ready');
  const enrichRows = analyzedRows.filter((r) => r.status === 'enrich');
  const totalWork = readyRows.length + enrichRows.length;

  if (totalWork === 0) {
    return {
      imported: 0,
      enriched: 0,
      skippedDuplicates: analyzedRows.filter((r) => r.status === 'duplicate').length
    };
  }

  // Load active company users + latest routing/pipeline distribution from Supabase
  const [{ data: activeUsersData }, { data: globalRouting }, { data: latestPipelines }] = await Promise.all([
    supabase
      .from('crm_users')
      .select('id, name, email')
      .eq('company_id', companyId)
      .order('name', { ascending: true }),
    supabase
      .from('lead_routing_config')
      .select('*')
      .eq('company_id', companyId)
      .limit(1)
      .maybeSingle(),
    supabase
      .from('pipelines')
      .select('id, lead_distribution')
      .eq('company_id', companyId)
  ]);

  const activeUsers = Array.isArray(activeUsersData) ? activeUsersData : [];
  const defaultSafeAssignee = resolveActiveAssignee(
    currentUser?.name || activeUsers[0]?.name,
    activeUsers,
    activeUsers[0]?.name || 'unassigned'
  );

  const pipeStateMap = new Map();
  (latestPipelines || pipelines).forEach((p) => {
    if (p?.lead_distribution && typeof p.lead_distribution === 'object') {
      pipeStateMap.set(p.id, {
        dist: p.lead_distribution,
        index: Number(p.lead_distribution.round_robin_index || 0),
        touched: false
      });
    }
  });

  const globalState = {
    dist: globalRouting || null,
    index: Number(globalRouting?.round_robin_index || 0),
    touched: false
  };

  const pickFromState = (state) => {
    const dist = state?.dist;
    if (!dist) return null;
    const mode = dist.mode || 'round_robin';
    const rules = filterRulesToActiveUsers(dist.user_rules || [], activeUsers);

    if (mode === 'unassigned') return 'unassigned';
    if (mode === 'single') {
      return resolveActiveAssignee(dist.default_assignee, activeUsers, defaultSafeAssignee);
    }
    if (mode === 'round_robin' && rules.length > 0) {
      const chosen = rules[state.index % rules.length];
      state.index++;
      state.touched = true;
      return resolveActiveAssignee(chosen.name || chosen.email, activeUsers, defaultSafeAssignee);
    }
    if (mode === 'weighted') {
      const weighted = rules.filter((r) => Number(r.weight) > 0);
      const sum = weighted.reduce((acc, r) => acc + Number(r.weight), 0);
      if (weighted.length > 0 && sum > 0) {
        let cursor = 0;
        const roll = Math.random() * sum;
        for (const r of weighted) {
          cursor += Number(r.weight);
          if (roll <= cursor) {
            return resolveActiveAssignee(r.name || r.email, activeUsers, defaultSafeAssignee);
          }
        }
      }
    }
    return null;
  };

  const pickAssigneeForPipeline = (pipelineId) => {
    if (form?.allocation_mode === 'specific_user' && form?.assigned_to) {
      return resolveActiveAssignee(form.assigned_to, activeUsers, defaultSafeAssignee);
    }
    const pipeChoice = pipelineId ? pickFromState(pipeStateMap.get(pipelineId)) : null;
    if (pipeChoice !== null) return pipeChoice;

    const globalChoice = pickFromState(globalState);
    if (globalChoice !== null) return globalChoice;

    return defaultSafeAssignee;
  };

  let processed = 0;
  let importedCount = 0;
  let enrichedCount = 0;

  const BATCH_SIZE = 50;
  for (let i = 0; i < readyRows.length; i += BATCH_SIZE) {
    const chunk = readyRows.slice(i, i + BATCH_SIZE);
    const payload = chunk.map((lead) => ({
      company_id: companyId,
      name: lead.name,
      phone: lead.phone || null,
      email: lead.email || null,
      city: lead.city || null,
      notes: lead.notes || null,
      form_id: lead.formId || form?.form_id || null,
      form_name: lead.formName || form?.form_name || 'Instant Form',
      pipeline_id: lead.pipelineId || null,
      stage: lead.entryStage || 'new',
      assigned_to: pickAssigneeForPipeline(lead.pipelineId),
      leadgen_id: lead.leadgenId || null,
      custom_fields: lead.customFields || {},
      date: lead.date,
      created_at: lead.createdTime || new Date().toISOString()
    }));

    const { error: insertErr } = await supabase.from('leads').insert(payload);
    if (insertErr) {
      const isUniqueErr =
        insertErr.code === '23505' ||
        /duplicate key|unique/i.test(String(insertErr.message || ''));
      if (!isUniqueErr) throw insertErr;

      // Partial conflict fallback: insert row-by-row ignoring already-synced leadgen_ids
      for (const item of payload) {
        const { error: singleErr } = await supabase.from('leads').insert(item);
        if (singleErr) {
          const singleDup =
            singleErr.code === '23505' ||
            /duplicate key|unique/i.test(String(singleErr.message || ''));
          if (!singleDup) throw singleErr;
        } else {
          importedCount += 1;
        }
      }
    } else {
      importedCount += payload.length;
    }

    processed += payload.length;
    if (onProgress) onProgress(Math.round((processed / totalWork) * 100));
  }

  for (const row of enrichRows) {
    const { error: updateErr } = await supabase
      .from('leads')
      .update(row.enrichPatch)
      .eq('id', row.existingLeadId)
      .eq('company_id', companyId);
    if (updateErr) throw updateErr;

    enrichedCount++;
    processed++;
    if (onProgress) onProgress(Math.round((processed / totalWork) * 100));
  }

  // Persist updated round-robin counters
  for (const [pipeId, state] of pipeStateMap.entries()) {
    if (!state.touched) continue;
    await supabase
      .from('pipelines')
      .update({
        lead_distribution: {
          ...state.dist,
          round_robin_index: state.index
        },
        updated_at: new Date().toISOString()
      })
      .eq('id', pipeId)
      .eq('company_id', companyId);
  }

  if (globalState.touched && globalRouting?.id) {
    await supabase
      .from('lead_routing_config')
      .update({
        round_robin_index: globalState.index,
        updated_at: new Date().toISOString()
      })
      .eq('id', globalRouting.id)
      .eq('company_id', companyId);
  }

  return {
    imported: importedCount,
    enriched: enrichedCount,
    skippedDuplicates: analyzedRows.filter((r) => r.status === 'duplicate').length
  };
}
