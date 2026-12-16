import { supabase } from './supabase.js';
import { Capacitor } from '@capacitor/core';
import { getActiveCompanyId, readTenantCache, writeTenantCache } from './tenant';

const EMAIL_SETTINGS_STORAGE_KEY = 'crm_email_settings';
const EMAIL_TEMPLATES_STORAGE_KEY = 'crm_email_templates';
const EMAIL_LOGS_STORAGE_KEY = 'crm_email_logs';

export const DEFAULT_EMAIL_TEMPLATES = [
  {
    id: 'tmpl-welcome-intro',
    name: 'Welcome Introduction',
    subject: 'Thank you for connecting with us, {{name}}',
    body_html: '<p>Hi {{name}},</p><p>Thank you for reaching out to us. We have received your inquiry and our team is reviewing your requirements.</p><p>Feel free to reply directly to this email if you have any questions in the meantime.</p><p>Best regards,<br/>The Team</p>'
  },
  {
    id: 'tmpl-proposal-followup',
    name: 'Proposal Follow-up',
    subject: 'Following up on your proposal - {{company}}',
    body_html: '<p>Hi {{name}},</p><p>I wanted to follow up on the proposal we shared with you recently.</p><p>Let us know if you would like to schedule a quick call to walk through the details or discuss any customizations.</p><p>Looking forward to hearing from you,<br/>The Team</p>'
  }
];

export const DEFAULT_EMAIL_SETTINGS = {
  provider: 'resend',
  api_key: '',
  from_name: 'simplecrm',
  from_email: 'onboarding@resend.dev',
  reply_to: '',
  is_connected: false
};

/**
 * Convert email HTML paragraphs into natural, human-readable plain text
 */
export function htmlToPlainText(html = '') {
  if (!html) return '';
  return html
    .replace(/<br\s*[\/]?>/gi, '\n')
    .replace(/<\/p>\s*<p[^>]*>/gi, '\n\n')
    .replace(/<p[^>]*>/gi, '')
    .replace(/<\/p>/gi, '\n\n')
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

/**
 * Convert human-readable multi-line text into clean, styled email HTML paragraphs
 */
export function plainTextToHtml(text = '') {
  if (!text) return '';
  // If user deliberately entered full block-level HTML structure, preserve it
  if (/^\s*<(?:!doctype|html|body|div|table|p)[\s>]/i.test(text)) {
    return text.trim();
  }
  const paragraphs = text.split(/\n\s*\n/);
  return paragraphs
    .map(p => {
      const clean = p.trim().replace(/\n/g, '<br/>');
      return clean ? `<p style="margin: 0 0 16px 0; line-height: 1.6; color: #334155;">${clean}</p>` : '';
    })
    .filter(Boolean)
    .join('');
}

/**
 * Get locally stored email config
 */
export function getStoredEmailConfig() {
  const parsed = readTenantCache(EMAIL_SETTINGS_STORAGE_KEY, null);
  return parsed && typeof parsed === 'object' ? { ...DEFAULT_EMAIL_SETTINGS, ...parsed } : DEFAULT_EMAIL_SETTINGS;
}

/**
 * Fetch email config from Supabase with local cache fallback
 */
export async function fetchEmailConfig() {
  const cached = getStoredEmailConfig();
  const companyId = getActiveCompanyId();
  if (!companyId) return cached;
  try {
    const { data, error } = await supabase
      .from('email_settings')
      .select('*')
      .eq('company_id', companyId)
      .limit(1)
      .maybeSingle();

    if (!error && data) {
      const merged = {
        ...DEFAULT_EMAIL_SETTINGS,
        ...data,
        is_connected: Boolean(data.api_key && data.is_connected)
      };
      writeTenantCache(EMAIL_SETTINGS_STORAGE_KEY, merged);
      return merged;
    }
  } catch (err) {
    console.warn('Note reading email_settings from Supabase:', err);
  }
  return cached;
}

/**
 * Save email config to Supabase and cache
 */
export async function saveEmailConfig(config) {
  const updated = {
    provider: 'resend',
    api_key: (config.api_key || '').trim(),
    from_name: (config.from_name || 'simplecrm').trim(),
    from_email: (config.from_email || 'onboarding@resend.dev').trim(),
    reply_to: (config.reply_to || '').trim(),
    is_connected: Boolean(config.is_connected),
    updated_at: new Date().toISOString()
  };

  writeTenantCache(EMAIL_SETTINGS_STORAGE_KEY, updated);

  const companyId = getActiveCompanyId();
  if (!companyId) return updated;

  try {
    await supabase
      .from('email_settings')
      .upsert([{ ...updated, company_id: companyId }], { onConflict: 'company_id' });
  } catch (err) {
    console.warn('Note persisting email_settings to Supabase:', err);
  }

  return updated;
}

/**
 * Fetch email templates from Supabase with fallback
 */
export async function fetchEmailTemplates() {
  const companyId = getActiveCompanyId();
  if (companyId) {
    try {
      const { data, error } = await supabase
        .from('email_templates')
        .select('*')
        .eq('company_id', companyId)
        .order('created_at', { ascending: true });

      if (!error && Array.isArray(data) && data.length > 0) {
        writeTenantCache(EMAIL_TEMPLATES_STORAGE_KEY, data);
        return data;
      }
    } catch (err) {
      console.warn('Note fetching email_templates:', err);
    }
  }

  const parsed = readTenantCache(EMAIL_TEMPLATES_STORAGE_KEY, null);
  if (Array.isArray(parsed) && parsed.length > 0) return parsed;

  return DEFAULT_EMAIL_TEMPLATES;
}

/**
 * Save or update an email template
 */
export async function saveEmailTemplate(template) {
  const isNew = !template.id || String(template.id).startsWith('tmpl-');
  const payload = {
    name: template.name,
    subject: template.subject,
    body_html: template.body_html
  };

  const companyId = getActiveCompanyId();
  if (!companyId) {
    return { ...payload, id: template.id || `tmpl-${Date.now()}` };
  }

  try {
    if (isNew) {
      const { data } = await supabase
        .from('email_templates')
        .insert([{ ...payload, company_id: companyId }])
        .select()
        .single();
      return data || { ...payload, id: `tmpl-${Date.now()}` };
    } else {
      const { data } = await supabase
        .from('email_templates')
        .update(payload)
        .eq('id', template.id)
        .eq('company_id', companyId)
        .select()
        .single();
      return data || { ...payload, id: template.id };
    }
  } catch (err) {
    console.warn('Error saving email template to Supabase:', err);
    return { ...payload, id: template.id || `tmpl-${Date.now()}` };
  }
}

/**
 * Delete an email template
 */
export async function deleteEmailTemplate(id) {
  const companyId = getActiveCompanyId();
  if (!companyId) return;
  try {
    await supabase.from('email_templates').delete().eq('id', id).eq('company_id', companyId);
  } catch (err) {
    console.warn('Error deleting email template:', err);
  }
}

export const RESEND_API_BASE = (typeof window !== 'undefined' && !Capacitor.isNativePlatform() && window.location.port === '5173')
  ? '/api/resend'
  : 'https://api.resend.com';

/**
 * Verify Resend API Key (supports both Full Access and Sending-Only keys)
 */
export async function verifyResendApiKey(apiKey) {
  if (!apiKey || !apiKey.trim().startsWith('re_')) {
    return { valid: false, error: 'API key must start with re_' };
  }
  // Primary: verify via Supabase Edge Function to bypass browser CORS
  try {
    const { data, error } = await supabase.functions.invoke('send-email', {
      body: { action: 'verify', api_key: apiKey.trim() }
    });
    if (!error && data && data.valid !== undefined) {
      return data;
    }
  } catch (e) {}

  // Fallback: direct fetch
  try {
    const res = await fetch(`${RESEND_API_BASE}/domains`, {
      headers: { 'Authorization': `Bearer ${apiKey.trim()}` }
    });
    const data = await res.json().catch(() => ({}));
    if (res.ok) {
      return { valid: true, domains: data.data || [], isFullAccess: true };
    }
    if (data.name === 'restricted_api_key') {
      return { valid: true, domains: [], isFullAccess: false };
    }
    return { valid: false, error: data.message || 'Invalid Resend API Key' };
  } catch (err) {
    return { valid: false, error: err.message };
  }
}

/**
 * Fetch domains from Resend API (requires Full Access API Key)
 */
export async function fetchResendDomains(apiKey) {
  const result = await verifyResendApiKey(apiKey);
  return result.domains || [];
}

/**
 * Generate beautifully styled HTML test email
 */
export function generateTestEmailHtml({ senderName, senderEmail, replyTo, testRecipient, dispatchedAt }) {
  const name = senderName || 'simplecrm';
  const email = senderEmail || 'onboarding@resend.dev';
  const time = dispatchedAt || new Date().toLocaleString('en-US', {
    dateStyle: 'medium',
    timeStyle: 'short'
  });

  return `
<!DOCTYPE html>
<html>
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>Resend Connection Verified</title>
</head>
<body style="margin: 0; padding: 36px 16px; background-color: #f1f5f9; font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif; -webkit-font-smoothing: antialiased;">
  <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="max-width: 560px; margin: 0 auto; background: #ffffff; border: 1px solid #e2e8f0; border-radius: 14px; overflow: hidden; box-shadow: 0 4px 12px rgba(15, 23, 42, 0.05);">
    <!-- Top Accent Gradient Stripe -->
    <tr>
      <td height="4" style="background: linear-gradient(90deg, #0284c7 0%, #38bdf8 50%, #10b981 100%); line-height: 4px; font-size: 4px;">&nbsp;</td>
    </tr>

    <!-- Main Card Body -->
    <tr>
      <td style="padding: 32px 32px 24px 32px;">
        <!-- Header Brand Row -->
        <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0">
          <tr>
            <td valign="middle">
              <span style="font-size: 13px; font-weight: 700; color: #0284c7; letter-spacing: 0.06em; text-transform: uppercase;">${name}</span>
            </td>
            <td valign="middle" align="right">
              <span style="display: inline-block; padding: 4px 10px; border-radius: 999px; background-color: #ecfdf5; border: 1px solid #a7f3d0; color: #047857; font-size: 12px; font-weight: 600;">
                &#9679; Connection Active
              </span>
            </td>
          </tr>
        </table>

        <!-- Hero Title -->
        <h1 style="font-size: 22px; font-weight: 600; color: #0f172a; margin: 20px 0 8px 0; letter-spacing: -0.02em; line-height: 1.3;">
          Resend Email Integration Verified
        </h1>
        <p style="font-size: 14px; color: #475569; margin: 0 0 24px 0; line-height: 1.55;">
          Your Resend email service has been connected to your CRM. Automated emails can now be dispatched to leads as they advance through your pipeline stages.
        </p>

        <!-- Credentials Detail Box -->
        <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="background-color: #f8fafc; border: 1px solid #e2e8f0; border-radius: 10px; overflow: hidden; font-size: 13px;">
          <tr>
            <td style="padding: 12px 16px; border-bottom: 1px solid #edf2f7; color: #64748b; width: 34%;">Sender Name</td>
            <td style="padding: 12px 16px; border-bottom: 1px solid #edf2f7; color: #0f172a; font-weight: 600;">${name}</td>
          </tr>
          <tr>
            <td style="padding: 12px 16px; border-bottom: 1px solid #edf2f7; color: #64748b;">From Address</td>
            <td style="padding: 12px 16px; border-bottom: 1px solid #edf2f7; color: #0f172a; font-family: monospace, sans-serif; font-size: 12.5px;">${email}</td>
          </tr>
          ${replyTo ? `
          <tr>
            <td style="padding: 12px 16px; border-bottom: 1px solid #edf2f7; color: #64748b;">Reply-To</td>
            <td style="padding: 12px 16px; border-bottom: 1px solid #edf2f7; color: #0f172a; font-family: monospace, sans-serif; font-size: 12.5px;">${replyTo}</td>
          </tr>
          ` : ''}
          <tr>
            <td style="padding: 12px 16px; border-bottom: 1px solid #edf2f7; color: #64748b;">Test Recipient</td>
            <td style="padding: 12px 16px; border-bottom: 1px solid #edf2f7; color: #0f172a; font-weight: 500;">${testRecipient || ''}</td>
          </tr>
          <tr>
            <td style="padding: 12px 16px; color: #64748b;">Dispatched At</td>
            <td style="padding: 12px 16px; color: #0f172a;">${time}</td>
          </tr>
        </table>

        <!-- Features Mini-list -->
        <div style="margin-top: 24px; padding-top: 20px; border-top: 1px solid #f1f5f9;">
          <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="font-size: 12.5px; color: #475569;">
            <tr>
              <td style="padding-bottom: 8px;">
                <strong style="color: #0f172a;">&#10003; Stage Automations:</strong> Automatic trigger upon stage movement.
              </td>
            </tr>
            <tr>
              <td style="padding-bottom: 8px;">
                <strong style="color: #0f172a;">&#10003; Dynamic Merge Tags:</strong> Supports {{name}}, {{email}}, {{company}}, and custom fields.
              </td>
            </tr>
            <tr>
              <td>
                <strong style="color: #0f172a;">&#10003; High Deliverability:</strong> DKIM &amp; SPF verified domain sending.
              </td>
            </tr>
          </table>
        </div>
      </td>
    </tr>

    <!-- Footer -->
    <tr>
      <td style="padding: 18px 32px; background-color: #f8fafc; border-top: 1px solid #e2e8f0; font-size: 12px; color: #64748b; text-align: center;">
        Sent via <strong>${name}</strong> CRM Integration &bull; Powered by Resend
      </td>
    </tr>
  </table>
</body>
</html>
`;
}

/**
 * Send test email via Resend to verify credentials
 */
export async function testResendCredentials({ apiKey, fromEmail, fromName, replyTo, testRecipient }) {
  if (!apiKey) {
    throw new Error('Please enter a Resend API Key');
  }
  if (!testRecipient) {
    throw new Error('Please enter a test recipient email address');
  }

  const senderName = fromName || 'simplecrm';
  const senderEmail = fromEmail || 'onboarding@resend.dev';
  const htmlContent = generateTestEmailHtml({
    senderName,
    senderEmail,
    replyTo,
    testRecipient: testRecipient.trim()
  });

  // Primary: dispatch test via Supabase Edge Function (serverless, no CORS)
  try {
    const { data, error } = await supabase.functions.invoke('send-email', {
      body: {
        action: 'send',
        api_key: apiKey.trim(),
        to: [testRecipient.trim()],
        subject: `✓ Connection Verified - ${senderName}`,
        html: htmlContent,
        from_name: senderName,
        from_email: senderEmail,
        reply_to: replyTo ? replyTo.trim() : undefined,
        template_name: 'Resend Connection Verification Test',
        is_automated: false
      }
    });

    if (!error && data) {
      if (data.success) {
        return { id: data.id };
      }
      throw new Error(data.error || 'Failed to send test email');
    }
    if (error) {
      console.warn('[Test Email Edge Function Note]:', error.message);
    }
  } catch (edgeErr) {
    if (edgeErr.message && !edgeErr.message.includes('fetch')) {
      throw edgeErr;
    }
  }

  // Fallback: direct fetch
  const response = await fetch(`${RESEND_API_BASE}/emails`, {
    method: 'POST',
    headers: {
      'Authorization': `Bearer ${apiKey.trim()}`,
      'Content-Type': 'application/json'
    },
    body: JSON.stringify({
      from: `${senderName} <${senderEmail}>`,
      to: [testRecipient.trim()],
      reply_to: replyTo ? replyTo.trim() : undefined,
      subject: `✓ Connection Verified - ${senderName}`,
      html: htmlContent
    })
  });

  const resJson = await response.json();
  if (!response.ok) {
    throw new Error(resJson.message || `Resend Error (${response.status})`);
  }

  return resJson;
}

/**
 * Replace placeholders in template text
 */
export function renderEmailVariables(templateText, lead = {}) {
  if (!templateText) return '';
  const fullName = lead.name || 'Valued Customer';
  const firstName = fullName.split(' ')[0] || fullName;
  const company = lead.company || lead.organization || lead.custom_fields?.company || 'your organization';
  const phone = lead.phone || '';
  const stage = lead.stage || '';
  const city = lead.city || lead.custom_fields?.city || '';
  const designation = lead.designation || lead.role || lead.custom_fields?.designation || '';
  const icebreaker = lead.custom_fields?.ai_icebreaker || lead.custom_fields?.icebreaker || '';
  const painPoint = lead.custom_fields?.identified_pain_point || lead.custom_fields?.pain_point || '';
  const valueProp = lead.custom_fields?.suggested_value_prop || lead.custom_fields?.value_prop || '';
  const rating = lead.custom_fields?.rating ? `${lead.custom_fields.rating}★` : '';
  const address = lead.custom_fields?.address || '';
  const category = lead.custom_fields?.category || '';

  return templateText
    .replace(/\{\{name\}\}/gi, fullName)
    .replace(/\{\{first_name\}\}/gi, firstName)
    .replace(/\{\{company\}\}/gi, company)
    .replace(/\{\{phone\}\}/gi, phone)
    .replace(/\{\{stage\}\}/gi, stage)
    .replace(/\{\{city\}\}/gi, city)
    .replace(/\{\{location\}\}/gi, city)
    .replace(/\{\{designation\}\}/gi, designation)
    .replace(/\{\{role\}\}/gi, designation)
    .replace(/\{\{icebreaker\}\}/gi, icebreaker)
    .replace(/\{\{ai_icebreaker\}\}/gi, icebreaker)
    .replace(/\{\{pain_point\}\}/gi, painPoint)
    .replace(/\{\{value_prop\}\}/gi, valueProp)
    .replace(/\{\{rating\}\}/gi, rating)
    .replace(/\{\{address\}\}/gi, address)
    .replace(/\{\{category\}\}/gi, category);
}

let lastDispatchTime = 0;
const MIN_DISPATCH_INTERVAL_MS = 350;

async function throttleEmailDispatch() {
  const now = Date.now();
  const timeSinceLast = now - lastDispatchTime;
  if (timeSinceLast < MIN_DISPATCH_INTERVAL_MS) {
    const delay = MIN_DISPATCH_INTERVAL_MS - timeSinceLast;
    await new Promise((resolve) => setTimeout(resolve, delay));
  }
  lastDispatchTime = Date.now();
}

/**
 * Send an email to a lead via Resend and log the result
 */
export async function sendEmailViaResend({
  to,
  leadId,
  leadName,
  leadCompany,
  lead,
  template,
  templateName,
  subject,
  html,
  pipelineId,
  stageId,
  isAutomated = true
}) {
  const config = await fetchEmailConfig();
  if (!config.api_key || !config.is_connected) {
    console.warn('Resend email is not configured or connected in Settings.');
    return { success: false, error: 'Email service is not connected' };
  }

  if (!to || !to.includes('@')) {
    console.warn('Cannot send email: Lead does not have a valid email address:', to);
    return { success: false, error: 'Missing or invalid recipient email' };
  }

  const resolvedTemplateName = templateName || template?.name || 'Custom Email';
  const rawSubject = subject || template?.subject || '';
  const rawHtml = html || template?.body_html || template?.body || '';

  const leadContext = {
    name: leadName || lead?.name || '',
    company: leadCompany || lead?.company || lead?.city || '',
    phone: lead?.phone || '',
    stage: lead?.stage || ''
  };

  const finalSubject = renderEmailVariables(rawSubject, leadContext);
  const finalHtml = renderEmailVariables(rawHtml, leadContext);
  const senderName = config.from_name || 'simplecrm';
  const senderEmail = config.from_email || 'onboarding@resend.dev';

  let status = 'sent';
  let errorMessage = null;
  let dispatchedViaEdge = false;

  await throttleEmailDispatch();

  // 1. Primary: Dispatch via Supabase Edge Function (serverless, zero browser CORS restrictions)
  try {
    const { data, error } = await supabase.functions.invoke('send-email', {
      body: {
        action: 'send',
        to: [to.trim()],
        subject: finalSubject,
        html: finalHtml,
        from_name: senderName,
        from_email: senderEmail,
        reply_to: config.reply_to ? config.reply_to.trim() : undefined,
        lead_id: leadId,
        lead_name: leadName || lead?.name || 'Lead',
        pipeline_id: pipelineId,
        stage_id: stageId,
        template_name: resolvedTemplateName,
        is_automated: Boolean(isAutomated)
      }
    });

    if (!error && data) {
      dispatchedViaEdge = true;
      if (data.skipped) {
        console.log(`[Resend Email Skipped — Duplicate Guard] To: ${to} | Reason: ${data.reason || 'duplicate'}`);
        return {
          success: true,
          skipped: true,
          duplicate: true,
          error: null
        };
      }
      if (data.success) {
        status = 'sent';
        console.log(`[Resend Email Sent via Edge Function] To: ${to} | ID: ${data.id}`);
      } else {
        status = 'failed';
        errorMessage = data.error || 'Failed sending email via Resend';
        console.error(`[Resend Email Failed via Edge Function] To: ${to} | Error:`, errorMessage);
      }
    } else if (error) {
      console.warn('[Send Email Edge Function Note]:', error.message);
      if (isAutomated) {
        // Never blindly fall back to a second direct Resend POST for automated emails
        // (an Edge Function timeout or network drop could otherwise send a duplicate email).
        return {
          success: false,
          error: error.message || 'Email Edge Function request failed'
        };
      }
    }
  } catch (edgeErr) {
    console.warn('[Send Email Edge Function Exception]:', edgeErr);
    if (isAutomated) {
      return {
        success: false,
        error: edgeErr?.message || 'Email Edge Function exception'
      };
    }
  }

  // 2. Fallback: If edge function was unreachable and local dev proxy is available
  if (!dispatchedViaEdge) {
    try {
      const res = await fetch(`${RESEND_API_BASE}/emails`, {
        method: 'POST',
        headers: {
          'Authorization': `Bearer ${config.api_key.trim()}`,
          'Content-Type': 'application/json'
        },
        body: JSON.stringify({
          from: `${senderName} <${senderEmail}>`,
          to: [to.trim()],
          reply_to: config.reply_to ? config.reply_to.trim() : undefined,
          subject: finalSubject,
          html: finalHtml
        })
      });

      const resJson = await res.json().catch(() => null);

      if (!res.ok) {
        status = 'failed';
        const detailMsg = resJson?.message || resJson?.error || res.statusText || 'Unknown error';
        const errorName = resJson?.name ? ` [${resJson.name}]` : '';
        errorMessage = `[Resend HTTP ${res.status}]${errorName} ${detailMsg}`;
        console.error(`[Resend Email Error] To: ${to} | Status: ${res.status} | Details:`, resJson);
      } else {
        console.log(`[Resend Email Sent] To: ${to} | ID: ${resJson?.id}`);
      }
    } catch (err) {
      status = 'failed';
      const isOnline = typeof navigator !== 'undefined' ? navigator.onLine : true;
      errorMessage = `[Network Failure] Endpoint: ${RESEND_API_BASE}/emails | Online: ${isOnline} | Error: ${err.message || 'Failed to fetch'}`;
      console.error(`[Resend Network Exception] To: ${to} | Endpoint: ${RESEND_API_BASE}/emails | Error:`, err);
    }
  }

  // Record to email_logs
  const logEntry = {
    id: `email-log-${Date.now()}-${Math.random().toString(36).substr(2, 6)}`,
    lead_id: leadId || null,
    lead_name: leadName || lead?.name || 'Lead',
    lead_email: to,
    pipeline_id: pipelineId || null,
    stage_id: stageId || null,
    template_name: resolvedTemplateName,
    subject: finalSubject,
    body: finalHtml,
    status,
    error_message: errorMessage,
    is_automated: Boolean(isAutomated),
    created_at: new Date().toISOString()
  };

  // Local storage cache
  try {
    const existing = readTenantCache(EMAIL_LOGS_STORAGE_KEY, []);
    const updated = [logEntry, ...(Array.isArray(existing) ? existing : [])].slice(0, 500);
    writeTenantCache(EMAIL_LOGS_STORAGE_KEY, updated);
  } catch (e) { }

  // Supabase persist (only if not already persisted by the edge function)
  if (!dispatchedViaEdge) {
    try {
      const companyId = getActiveCompanyId();
      if (companyId) {
        const isUuid = leadId && /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(leadId);
        await supabase.from('email_logs').insert([{
          company_id: companyId,
          lead_id: isUuid ? leadId : null,
          lead_name: logEntry.lead_name,
          lead_email: logEntry.lead_email,
          pipeline_id: logEntry.pipeline_id,
          stage_id: logEntry.stage_id,
          template_name: logEntry.template_name,
          subject: logEntry.subject,
          body: logEntry.body,
          status: logEntry.status,
          error_message: logEntry.error_message,
          is_automated: logEntry.is_automated
        }]);
      }
    } catch (e) { }
  }

  // Cross-component notification
  try {
    window.dispatchEvent(new CustomEvent('crm-email-sent', { detail: logEntry }));
  } catch (e) { }

  return {
    success: status === 'sent',
    log: logEntry,
    error: errorMessage
  };
}

/**
 * Fetch sent email logs from Supabase with local storage cache fallback
 */
export async function fetchEmailLogs() {
  const companyId = getActiveCompanyId();
  if (companyId) {
    try {
      const { data, error } = await supabase
        .from('email_logs')
        .select('*')
        .eq('company_id', companyId)
        .order('created_at', { ascending: false })
        .limit(500);

      if (!error && Array.isArray(data)) {
        try {
          writeTenantCache(EMAIL_LOGS_STORAGE_KEY, data);
        } catch (e) {}
        return data;
      }
    } catch (err) {
      console.warn('Failed to fetch email logs from Supabase, falling back to local cache:', err);
    }
  }

  const cached = readTenantCache(EMAIL_LOGS_STORAGE_KEY, []);
  return Array.isArray(cached) ? cached : [];
}

