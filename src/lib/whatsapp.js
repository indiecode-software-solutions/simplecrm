import { supabase } from './supabase.js';
import { getActiveCompanyId, readTenantCache, writeTenantCache } from './tenant';

/**
 * Normalizes phone number to international digits format (e.g., 919876543210)
 */
export function formatWhatsAppNumber(phone) {
  if (!phone) return '';
  let digits = String(phone).replace(/\D/g, '');
  // If Indian 10 digits without country code, prefix 91
  if (digits.length === 10) {
    digits = '91' + digits;
  }
  return digits;
}

/**
 * Fetches the active WhatsApp configuration dynamically from Supabase meta_config
 */
export async function getWhatsAppConfig() {
  const companyId = getActiveCompanyId();
  if (!companyId) return null;
  try {
    const { data, error } = await supabase
      .from('meta_config')
      .select('whatsapp_phone_number_id, whatsapp_business_account_id, whatsapp_access_token, whatsapp_template, whatsapp_auto_welcome, whatsapp_templates')
      .eq('company_id', companyId)
      .order('created_at', { ascending: true })
      .limit(1)
      .maybeSingle();

    if (error) throw error;
    return data || null;
  } catch (err) {
    console.warn('Could not load WhatsApp configuration:', err);
    return null;
  }
}

/**
 * Validates WhatsApp Cloud API Phone Number ID & Token with Meta Graph API
 */
export async function testWhatsAppCredentials({ phoneId, token }) {
  if (!phoneId || !token) {
    throw new Error('Both Phone Number ID and Access Token are required.');
  }

  const cleanPhoneId = phoneId.trim();
  const cleanToken = token.trim();

  const res = await fetch(`https://graph.facebook.com/v21.0/${cleanPhoneId}?fields=verified_name,code_verification_status,display_phone_number,quality_rating`, {
    headers: {
      Authorization: `Bearer ${cleanToken}`
    }
  });

  const data = await res.json();
  if (!res.ok || data.error) {
    throw new Error(data.error?.message || `Validation failed (HTTP ${res.status})`);
  }

  return {
    success: true,
    phoneId: cleanPhoneId,
    displayName: data.verified_name || data.display_phone_number || 'WhatsApp Business Number',
    phoneNumber: data.display_phone_number || cleanPhoneId,
    qualityRating: data.quality_rating || 'UNKNOWN',
    status: data.code_verification_status || 'VERIFIED'
  };
}

/**
 * Fetches all approved message templates for a given WABA ID
 */
export async function fetchWhatsAppTemplates({ wabaId, token }) {
  if (!wabaId || !token) {
    throw new Error('Both WhatsApp Business Account (WABA) ID and Access Token are required.');
  }

  const cleanWabaId = wabaId.trim();
  const cleanToken = token.trim();

  const res = await fetch(`https://graph.facebook.com/v21.0/${cleanWabaId}/message_templates?fields=name,status,category,language,components&limit=100`, {
    headers: {
      Authorization: `Bearer ${cleanToken}`
    }
  });

  const data = await res.json();
  if (!res.ok || data.error) {
    throw new Error(data.error?.message || `Failed to fetch templates (HTTP ${res.status})`);
  }

  const templates = (data.data || []).map((t) => {
    const bodyComp = (t.components || []).find(c => c.type === 'BODY');
    return {
      id: t.id,
      name: t.name,
      status: t.status, // 'APPROVED', 'PENDING', 'REJECTED'
      category: t.category, // 'UTILITY', 'MARKETING', etc.
      language: t.language,
      bodyText: bodyComp?.text || '',
      exampleVars: bodyComp?.example?.body_text?.[0] || []
    };
  });

  return templates;
}

/**
 * Sends a dynamic WhatsApp template message via Meta WhatsApp Cloud API
 * 
 * @param {Object} params
 * @param {string} params.to - Recipient phone number
 * @param {string} [params.leadName] - Contact name to inject into {{1}}
 * @param {string} [params.templateName] - Template name (defaults to configured or 'welcome_lead_intro')
 * @param {Object} [params.overrideConfig] - Optional config override
 */
const MESSAGES_STORAGE_KEY = 'crm_whatsapp_messages';

/**
 * Get locally stored WhatsApp messages
 */
export function getStoredWhatsAppMessages() {
  const parsed = readTenantCache(MESSAGES_STORAGE_KEY, []);
  return Array.isArray(parsed) ? parsed : [];
}

/**
 * Record a dispatched WhatsApp message into Supabase and local cache
 */
export async function recordWhatsAppMessage({
  leadId,
  leadName,
  phone,
  pipelineId,
  stageId,
  templateName,
  messageBody,
  direction = 'outbound',
  status = 'sent',
  isAutomated = true,
  wamid = null,
  sentBy = null,
  sentByUserId = null,
  errorMessage = null,
  createdAt = null
}) {
  const clientUuid =
    typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
      ? crypto.randomUUID()
      : null;
  const newMsg = {
    id: clientUuid || `wamsg-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
    lead_id: leadId || null,
    lead_name: leadName || 'Contact',
    phone: formatWhatsAppNumber(phone),
    pipeline_id: pipelineId || null,
    stage_id: stageId || null,
    template_name: templateName,
    message_body: messageBody || `[Template: ${templateName}]`,
    direction,
    status,
    is_automated: Boolean(isAutomated),
    wamid: wamid || null,
    sent_by: sentBy || null,
    sent_by_user_id: sentByUserId || null,
    error_message: errorMessage || null,
    created_at: createdAt || new Date().toISOString()
  };

  // 1. Save to localStorage immediately
  try {
    const current = getStoredWhatsAppMessages();
    const updated = [newMsg, ...current.filter(m => m.id !== newMsg.id)].slice(0, 1000);
    writeTenantCache(MESSAGES_STORAGE_KEY, updated);
  } catch (err) {
    console.warn('Error caching whatsapp message:', err);
  }

  // 2. Dispatch cross-component event for instantaneous reactivity
  try {
    window.dispatchEvent(
      new CustomEvent('crm-whatsapp-message-sent', { detail: newMsg })
    );
  } catch (e) { }

  // 3. Persist to Supabase whatsapp_messages table
  try {
    const companyId = getActiveCompanyId();
    if (companyId) {
      const isUuid = leadId && /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(leadId);
      const basePayload = {
        ...(clientUuid ? { id: clientUuid } : {}),
        company_id: companyId,
        lead_id: isUuid ? leadId : null,
        lead_name: newMsg.lead_name,
        phone: newMsg.phone,
        pipeline_id: newMsg.pipeline_id,
        stage_id: newMsg.stage_id,
        template_name: newMsg.template_name,
        message_body: newMsg.message_body,
        direction: newMsg.direction,
        status: newMsg.status,
        is_automated: newMsg.is_automated
      };
      const extendedPayload = {
        ...basePayload,
        ...(wamid ? { wamid } : {}),
        sent_by: sentBy || null,
        sent_by_user_id: sentByUserId || null,
        error_message: errorMessage || null
      };
      const insertOne = async (payloadToInsert) => {
        const res = await supabase
          .from('whatsapp_messages')
          .insert([payloadToInsert])
          .select('id, created_at')
          .maybeSingle();
        return res;
      };
      let { data, error } = await insertOne(extendedPayload);
      if (error && /column|schema cache|does not exist/i.test(String(error.message || ''))) {
        const retry = await insertOne(basePayload);
        data = retry.data;
        error = retry.error;
      }

      if (!error && data?.id && data.id !== newMsg.id) {
        const previousId = newMsg.id;
        newMsg.id = data.id;
        newMsg.created_at = data.created_at || newMsg.created_at;
        const current = getStoredWhatsAppMessages();
        const synced = current.map((m) => (m.id === previousId ? { ...m, id: data.id, created_at: newMsg.created_at } : m));
        writeTenantCache(MESSAGES_STORAGE_KEY, synced);
      }
    }
  } catch (err) {
    // Non-blocking: table might not exist in Supabase yet
  }

  return newMsg;
}

/**
 * Fetch all WhatsApp messages from Supabase merged with local cache
 */
export async function fetchWhatsAppMessages() {
  const local = getStoredWhatsAppMessages();
  const companyId = getActiveCompanyId();
  if (!companyId) return local;
  try {
    const { data, error } = await supabase
      .from('whatsapp_messages')
      .select('*')
      .eq('company_id', companyId)
      .order('created_at', { ascending: false })
      .limit(1000);

    if (!error && Array.isArray(data) && data.length > 0) {
      // Merge unique messages
      const idMap = new Map();
      data.forEach(m => idMap.set(m.id || `${m.phone}-${m.created_at}`, m));
      local.forEach(m => {
        const key = m.id || `${m.phone}-${m.created_at}`;
        if (!idMap.has(key)) idMap.set(key, m);
      });
      const merged = Array.from(idMap.values()).sort(
        (a, b) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime()
      );
      try {
        writeTenantCache(MESSAGES_STORAGE_KEY, merged.slice(0, 1000));
      } catch (e) { }
      return merged;
    }
  } catch (err) {
    console.warn('Could not fetch remote whatsapp_messages:', err);
  }
  return local;
}

/**
 * Sends a dynamic WhatsApp template message via Meta WhatsApp Cloud API and records it
 */
export async function sendWhatsAppMessage({
  to,
  leadName,
  templateName,
  templateLanguage,
  overrideConfig,
  leadId,
  pipelineId,
  stageId,
  isAutomated = false,
  sentBy = null,
  sentByUserId = null
}) {
  const config = overrideConfig || (await getWhatsAppConfig());

  if (!config) {
    throw new Error('WhatsApp configuration not found in database.');
  }

  const phoneId = config.whatsapp_phone_number_id?.trim();
  const token = config.whatsapp_access_token?.trim();
  const template = templateName || config.whatsapp_template?.trim() || 'welcome_lead_intro';

  if (!phoneId) {
    throw new Error('WhatsApp Phone Number ID is missing. Please configure it in Settings → Integrations.');
  }
  if (!token) {
    throw new Error('WhatsApp Access Token is missing. Please configure it in Settings → Integrations.');
  }

  const cleanPhone = formatWhatsAppNumber(to);
  if (!cleanPhone || cleanPhone.length < 10) {
    throw new Error(`Invalid recipient phone number: "${to}". Must include country code and valid digits.`);
  }

  // Determine message body preview text and the exact template metadata
  let renderedBody = '';
  let tmplObj = null;
  if (config.whatsapp_templates && Array.isArray(config.whatsapp_templates)) {
    tmplObj = config.whatsapp_templates.find(t => t.name === template);
    if (tmplObj?.bodyText) {
      renderedBody = tmplObj.bodyText.replace(/\{\{1\}\}/g, leadName || 'there');
    }
  }
  if (!renderedBody) {
    renderedBody = `Hello ${leadName || 'there'}, thank you for connecting with us! We have received your inquiry and our team will get in touch shortly.`;
  }

  // Meta matches templates by name AND language, so use the language that was
  // synced with the template instead of assuming en_US.
  const languageCode =
    (typeof templateLanguage === 'string' && templateLanguage.trim()) ||
    tmplObj?.language ||
    'en_US';

  // Construct template payload
  const payload = {
    messaging_product: 'whatsapp',
    recipient_type: 'individual',
    to: cleanPhone,
    type: 'template',
    template: {
      name: template,
      language: {
        code: languageCode
      }
    }
  };

  // Only send body parameters when the template actually declares placeholders.
  const bodyText = tmplObj?.bodyText || '';
  const placeholderCount = bodyText
    ? new Set(bodyText.match(/\{\{\s*\d+\s*\}\}/g) || []).size
    : 0;
  const parameterCount = bodyText ? placeholderCount : (template === 'hello_world' ? 0 : 1);

  if (parameterCount > 0) {
    payload.template.components = [
      {
        type: 'body',
        parameters: Array.from({ length: parameterCount }, () => ({
          type: 'text',
          text: leadName || 'there'
        }))
      }
    ];
  }

  // Atomic deduplication guard for automated WhatsApp dispatches
  if (isAutomated) {
    const companyId = getActiveCompanyId();
    const isUuid = leadId && /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(leadId);
    const safeLeadId = isUuid ? leadId : null;
    if (companyId) {
      try {
        let histQuery = supabase
          .from('whatsapp_messages')
          .select('id')
          .eq('company_id', companyId)
          .eq('is_automated', true)
          .eq('template_name', template)
          .limit(1);
        if (safeLeadId) {
          histQuery = histQuery.eq('lead_id', safeLeadId);
        } else {
          histQuery = histQuery
            .eq('phone', cleanPhone)
            .gte('created_at', new Date(Date.now() - 10 * 60 * 1000).toISOString());
        }
        if (stageId) histQuery = histQuery.eq('stage_id', stageId);
        const { data: existingWa } = await histQuery;
        if (Array.isArray(existingWa) && existingWa.length > 0) {
          console.log(`[WhatsApp Skipped — Duplicate Guard] Already logged for lead=${safeLeadId || cleanPhone}, template=${template}`);
          return { success: true, skipped: true, duplicate: true };
        }
      } catch (e) { }

      try {
        const dedupKey = `whatsapp:${(safeLeadId || cleanPhone).toLowerCase()}:${String(stageId || 'any').toLowerCase()}:${String(template || 'default').toLowerCase()}`;
        const { error: lockErr } = await supabase
          .from('automation_dispatch_locks')
          .insert([{
            company_id: companyId,
            dedup_key: dedupKey,
            lead_id: safeLeadId,
            stage_id: stageId || null,
            channel: 'whatsapp',
            template_key: template,
            recipient: cleanPhone
          }]);
        if (lockErr && (lockErr.code === '23505' || String(lockErr.message || '').toLowerCase().includes('duplicate key'))) {
          console.log(`[WhatsApp Skipped — Atomic Lock] Already claimed for ${dedupKey}`);
          return { success: true, skipped: true, duplicate: true };
        }
      } catch (e) { }
    }
  }

  const response = await fetch(`https://graph.facebook.com/v20.0/${phoneId}/messages`, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${token}`,
      'Content-Type': 'application/json'
    },
    body: JSON.stringify(payload)
  });

  const data = await response.json();

  if (!response.ok || data.error) {
    const errorMsg = data.error?.message || `HTTP ${response.status} failed`;
    console.error('Meta WhatsApp API Error:', data.error);
    throw new Error(errorMsg);
  }

  // Record the sent message in the database & local state
  const loggedRecord = await recordWhatsAppMessage({
    leadId,
    leadName,
    phone: cleanPhone,
    pipelineId,
    stageId,
    templateName: template,
    messageBody: renderedBody,
    direction: 'outbound',
    isAutomated: Boolean(isAutomated),
    status: 'sent',
    wamid: data.messages?.[0]?.id || null,
    sentBy,
    sentByUserId
  });

  return {
    success: true,
    messageId: data.messages?.[0]?.id,
    recipient: cleanPhone,
    template,
    loggedRecord
  };
}

/**
 * Checks whether WhatsApp Cloud API credentials exist for the active company
 */
export async function isWhatsAppCloudConnected() {
  const cfg = await getWhatsAppConfig();
  return Boolean(cfg?.whatsapp_phone_number_id?.trim() && cfg?.whatsapp_access_token?.trim());
}

/**
 * Sends a freeform text message via Meta WhatsApp Cloud API (within 24h customer care window)
 * and logs it to whatsapp_messages + lead_activities.
 */
export async function sendWhatsAppTextMessage({
  to,
  text,
  leadId = null,
  leadName = 'Lead',
  pipelineId = null,
  stageId = null,
  templateName = 'ai_copilot_direct',
  overrideConfig = null,
  sentBy = null,
  sentByUserId = null
}) {
  const config = overrideConfig || (await getWhatsAppConfig());
  if (!config) {
    throw new Error('WhatsApp Cloud API is not configured.');
  }

  const phoneId = config.whatsapp_phone_number_id?.trim();
  const token = config.whatsapp_access_token?.trim();

  if (!phoneId || !token) {
    throw new Error('WhatsApp Phone Number ID or Access Token is missing in Integrations.');
  }

  const cleanPhone = formatWhatsAppNumber(to);
  if (!cleanPhone || cleanPhone.length < 10) {
    throw new Error(`Invalid recipient phone number: "${to}".`);
  }

  const messageBody = String(text || '').trim();
  if (!messageBody) {
    throw new Error('Message text cannot be empty.');
  }

  const response = await fetch(`https://graph.facebook.com/v20.0/${phoneId}/messages`, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${token}`,
      'Content-Type': 'application/json'
    },
    body: JSON.stringify({
      messaging_product: 'whatsapp',
      recipient_type: 'individual',
      to: cleanPhone,
      type: 'text',
      text: {
        preview_url: false,
        body: messageBody
      }
    })
  });

  const data = await response.json().catch(() => ({}));
  if (!response.ok || data.error) {
    const errMsg = data?.error?.message || `WhatsApp Cloud API error (HTTP ${response.status})`;
    throw new Error(errMsg);
  }

  const loggedRecord = await recordWhatsAppMessage({
    leadId,
    leadName,
    phone: cleanPhone,
    pipelineId,
    stageId,
    templateName,
    messageBody,
    direction: 'outbound',
    isAutomated: false,
    status: 'sent',
    wamid: data.messages?.[0]?.id || null,
    sentBy,
    sentByUserId
  });

  return {
    success: true,
    messageId: data.messages?.[0]?.id || null,
    recipient: cleanPhone,
    loggedRecord
  };
}
