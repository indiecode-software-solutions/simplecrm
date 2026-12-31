import {
  constantTimeEqual,
  corsHeaders,
  createServiceClients,
  getAuthenticatedCrmCaller,
  isCronSecretRequest,
  isServiceRoleRequest,
  jsonResponse,
} from "../_shared/authBridge.ts";
import { isCompanySubscriptionActive } from "../_shared/billing.ts";
import {
  findExistingLeadByContact,
  notifyExistingOwnerOnResubmission,
  resolveActiveCompanyOwner,
} from "../_shared/leadDeduplication.ts";
import { resolveCompanyLeadAssignee } from "../_shared/leadDistribution.ts";
import { parseMetaFieldData } from "../_shared/leadFieldParser.ts";
import { dispatchEntryStageAutomations } from "../_shared/stageAutomations.ts";

async function verifyMetaSignature(
  rawBody: string,
  signatureHeader: string,
  appSecret: string
): Promise<boolean> {
  if (!signatureHeader || !appSecret) return false;
  const trimmed = signatureHeader.trim();
  if (!trimmed.toLowerCase().startsWith("sha256=")) return false;
  const providedHex = trimmed.slice(7).toLowerCase();
  if (!/^[0-9a-f]{64}$/.test(providedHex)) return false;

  try {
    const encoder = new TextEncoder();
    const key = await crypto.subtle.importKey(
      "raw",
      encoder.encode(appSecret.trim()),
      { name: "HMAC", hash: "SHA-256" },
      false,
      ["sign"]
    );
    const sigBuffer = await crypto.subtle.sign("HMAC", key, encoder.encode(rawBody));
    const bytes = new Uint8Array(sigBuffer);
    let expectedHex = "";
    for (let i = 0; i < bytes.length; i++) {
      expectedHex += bytes[i].toString(16).padStart(2, "0");
    }
    return constantTimeEqual(providedHex, expectedHex);
  } catch {
    return false;
  }
}

async function resolveFreshPageToken(
  pageId: string,
  userToken: string
): Promise<string> {
  if (!pageId || !userToken) return "";
  try {
    const res = await fetch(
      `https://graph.facebook.com/v20.0/${encodeURIComponent(pageId)}?fields=access_token&access_token=${encodeURIComponent(userToken)}`
    );
    const data = await res.json();
    return data?.access_token ? String(data.access_token).trim() : "";
  } catch {
    return "";
  }
}

function parseMetaCreatedTime(isoStr?: string | null): Date | null {
  if (!isoStr) return null;
  const normalized = String(isoStr).trim().replace(/([+-]\d{2})(\d{2})$/, "$1:$2");
  const dt = new Date(normalized);
  return Number.isNaN(dt.getTime()) ? null : dt;
}

// ---------------------------------------------------------------------------
// WhatsApp Cloud API inbound helpers
// ---------------------------------------------------------------------------

function normalizeWhatsAppDigits(value: unknown): string {
  return String(value ?? "").replace(/\D/g, "");
}

function getWhatsAppPhoneKey(value: unknown): string {
  const digits = normalizeWhatsAppDigits(value);
  return digits.length >= 10 ? digits.slice(-10) : digits;
}

function metaTimestampToIso(ts: unknown): string {
  const sec = Number(ts);
  const ms = Number.isFinite(sec) && sec > 0 ? sec * 1000 : Date.now();
  const dt = new Date(ms);
  return Number.isNaN(dt.getTime()) ? new Date().toISOString() : dt.toISOString();
}

function extractWhatsAppMessageText(msg: Record<string, any> | null | undefined): string {
  if (!msg) return "[Message]";
  const type = String(msg.type || "text").toLowerCase();
  if (type === "text") return String(msg.text?.body || "").trim() || "[Text message]";
  if (type === "button") return String(msg.button?.text || "").trim() || "[Button reply]";
  if (type === "interactive") {
    const inter = msg.interactive || {};
    return (
      String(inter.button_reply?.title || inter.list_reply?.title || inter.nfm_reply?.response_json || "").trim() ||
      "[Interactive reply]"
    );
  }
  if (["image", "video", "audio", "document", "sticker"].includes(type)) {
    const media = msg[type] || {};
    const caption = String(media.caption || "").trim();
    if (caption) return caption;
    return `[${type.charAt(0).toUpperCase()}${type.slice(1)}]`;
  }
  if (type === "location") {
    const loc = msg.location || {};
    const label = String(loc.name || loc.address || "").trim();
    const coords = loc.latitude != null && loc.longitude != null ? `${loc.latitude}, ${loc.longitude}` : "";
    return `[Location] ${[label, coords].filter(Boolean).join(" · ")}`.trim();
  }
  if (type === "contacts") {
    const names = (msg.contacts || [])
      .map((c: any) => String(c?.name?.formatted_name || c?.name?.first_name || "").trim())
      .filter(Boolean);
    return `[Contact] ${names.join(", ")}`.trim();
  }
  if (type === "reaction") return `${msg.reaction?.emoji || "👍"} Reacted to your message`;
  if (type === "order") return "[Order]";
  return `[${type.charAt(0).toUpperCase()}${type.slice(1)} message]`;
}

async function findLeadForWhatsAppInbound(
  adminClient: any,
  companyId: string,
  phoneDigits: string
): Promise<Record<string, any> | null> {
  const key = getWhatsAppPhoneKey(phoneDigits);
  if (!key) return null;

  try {
    const { data, error } = await adminClient.rpc("find_lead_by_phone_digits", {
      p_company_id: companyId,
      p_phone: key,
    });
    if (!error && Array.isArray(data) && data.length > 0) {
      return data[0];
    }
  } catch {
    // Fallback to client-side scan below if migration helper is unavailable.
  }

  try {
    const { data } = await adminClient
      .from("leads")
      .select("id,name,phone,assigned_to,pipeline_id,stage")
      .eq("company_id", companyId)
      .not("phone", "is", null)
      .order("created_at", { ascending: false })
      .limit(5000);
    return (
      (data || []).find((lead: any) => {
        const leadKey = getWhatsAppPhoneKey(lead?.phone);
        return leadKey && leadKey === key;
      }) || null
    );
  } catch {
    return null;
  }
}

async function insertWhatsAppMessageRow(
  adminClient: any,
  row: Record<string, any>
): Promise<{ ok: boolean; degraded?: boolean; error?: any }> {
  const first = await adminClient.from("whatsapp_messages").insert([row]);
  if (!first.error) return { ok: true };

  const msg = String(first.error?.message || "");
  if (/column|schema cache|does not exist/i.test(msg)) {
    const fallback = { ...row };
    delete fallback.wamid;
    delete fallback.sent_by;
    delete fallback.sent_by_user_id;
    delete fallback.error_message;
    const retry = await adminClient.from("whatsapp_messages").insert([fallback]);
    if (!retry.error) return { ok: true, degraded: true };
    return { ok: false, error: retry.error };
  }
  return { ok: false, error: first.error };
}

function resolveCrmUserByAssignee(
  users: Array<Record<string, any>>,
  assignee: unknown
): Record<string, any> | null {
  const key = String(assignee ?? "").trim().toLowerCase();
  if (!key || key === "unassigned" || key === "none" || key === "unassigned pool") return null;
  return (
    users.find((u) => {
      const name = String(u.name || "").trim().toLowerCase();
      const first = name.split(/\s+/)[0] || "";
      const email = String(u.email || "").trim().toLowerCase();
      const id = String(u.id || "").trim().toLowerCase();
      return key === name || (first && key === first) || (email && key === email) || (id && key === id);
    }) || null
  );
}

async function notifyWhatsAppInbound({
  adminClient,
  companyId,
  lead,
  profileName,
  phoneDigits,
  bodyText,
  wamid,
}: {
  adminClient: any;
  companyId: string;
  lead: Record<string, any> | null;
  profileName: string;
  phoneDigits: string;
  bodyText: string;
  wamid: string;
}) {
  try {
    const { data: users, error: usersErr } = await adminClient
      .from("crm_users")
      .select("id,name,email,role")
      .eq("company_id", companyId);
    if (usersErr || !Array.isArray(users) || users.length === 0) return;

    let recipients: Array<Record<string, any>> = [];
    const assignedUser = resolveCrmUserByAssignee(users, lead?.assigned_to);
    if (assignedUser) {
      recipients = [assignedUser];
    } else {
      // Unmatched numbers and unassigned leads belong to the admin-only
      // "Unassigned" bucket, so notify workspace admins.
      recipients = users.filter((u) => String(u.role || "").toLowerCase() === "admin");
    }
    if (recipients.length === 0) return;

    const key = getWhatsAppPhoneKey(phoneDigits);
    const displayPhone = `+${normalizeWhatsAppDigits(phoneDigits) || phoneDigits}`;
    const preview = String(bodyText || "").replace(/\s+/g, " ").trim().slice(0, 160);
    const title = lead
      ? `New WhatsApp reply from ${lead.name || profileName || displayPhone}`
      : `New unassigned WhatsApp reply from ${displayPhone}`;
    const metadata = {
      action_tab: "messages",
      lead_id: lead?.id || null,
      phone: normalizeWhatsAppDigits(phoneDigits),
      conversation_key: `phone_${key}`,
      direction: "inbound",
    };

    const rows = recipients.map((u) => ({
      company_id: companyId,
      user_id: u.id,
      event_type: "whatsapp_inbound",
      type: "info",
      title,
      message: preview || "You received a new WhatsApp message.",
      lead_id: lead?.id || null,
      pipeline_id: lead?.pipeline_id || null,
      dedup_key: `whatsapp_inbound:${wamid}:${u.id}`,
      metadata,
    }));

    const { error } = await adminClient.from("user_notifications").insert(rows);
    if (error && error.code !== "23505") {
      console.warn("[Meta Webhook] Failed to create WhatsApp inbound notification:", error);
    }
  } catch (err) {
    console.warn("[Meta Webhook] WhatsApp notification error:", err);
  }
}

async function applyWhatsAppStatusUpdate(
  adminClient: any,
  companyId: string,
  statusObj: Record<string, any>
): Promise<boolean> {
  const wamid = String(statusObj?.id || "").trim();
  const nextStatus = String(statusObj?.status || "").trim().toLowerCase();
  const ranks: Record<string, number> = { sent: 1, delivered: 2, read: 3, failed: 4 };
  if (!wamid || !ranks[nextStatus]) return false;

  try {
    const { data: existing } = await adminClient
      .from("whatsapp_messages")
      .select("id,status")
      .eq("company_id", companyId)
      .eq("wamid", wamid)
      .limit(1)
      .maybeSingle();
    if (!existing?.id) return false;

    const existingStatus = String(existing.status || "").toLowerCase();
    if (existingStatus === nextStatus) return false;
    if (nextStatus !== "failed" && (ranks[existingStatus] || 0) >= ranks[nextStatus]) return false;

    const update: Record<string, any> = { status: nextStatus };
    if (nextStatus === "failed") {
      const failure = Array.isArray(statusObj?.errors) ? statusObj.errors[0] : null;
      const errDetail = failure?.error_data?.details || failure?.title || failure?.message || "WhatsApp message failed";
      const errCode = failure?.code != null ? `(#${failure.code}) ` : "";
      update.error_message = String(`${errCode}${errDetail}`).slice(0, 500);
    }

    let { error } = await adminClient
      .from("whatsapp_messages")
      .update(update)
      .eq("id", existing.id)
      .eq("company_id", companyId);
    if (error && Object.prototype.hasOwnProperty.call(update, "error_message")) {
      delete update.error_message;
      const retry = await adminClient
        .from("whatsapp_messages")
        .update(update)
        .eq("id", existing.id)
        .eq("company_id", companyId);
      error = retry.error;
    }
    if (error) {
      console.warn("[Meta Webhook] Failed updating WhatsApp status:", error);
      return false;
    }
    return true;
  } catch (err) {
    console.warn("[Meta Webhook] WhatsApp status update error:", err);
    return false;
  }
}

async function handleWhatsAppWebhook({
  adminClient,
  payload,
  rawBody,
  signatureHeader,
  platformAppSecret,
}: {
  adminClient: any;
  payload: Record<string, any>;
  rawBody: string;
  signatureHeader: string;
  platformAppSecret: string;
}): Promise<Response> {
  const entries = Array.isArray(payload?.entry) ? payload.entry : [];
  const firstEntry = entries[0] || {};
  const firstChange = Array.isArray(firstEntry.changes) ? firstEntry.changes[0] : null;
  const value = firstChange?.value || {};
  const wabaId = String(firstEntry.id || "").trim();
  const phoneNumberId = String(value?.metadata?.phone_number_id || "").trim();

  let candidateConfigs: Array<Record<string, any>> = [];
  if (phoneNumberId) {
    const { data } = await adminClient
      .from("meta_config")
      .select("*")
      .eq("whatsapp_phone_number_id", phoneNumberId)
      .order("updated_at", { ascending: false })
      .limit(5);
    if (Array.isArray(data) && data.length > 0) candidateConfigs = data;
  }
  if (candidateConfigs.length === 0 && wabaId) {
    const { data } = await adminClient
      .from("meta_config")
      .select("*")
      .eq("whatsapp_business_account_id", wabaId)
      .order("updated_at", { ascending: false })
      .limit(5);
    if (Array.isArray(data) && data.length > 0) candidateConfigs = data;
  }
  candidateConfigs = candidateConfigs.filter((cfg) => cfg?.company_id);

  if (candidateConfigs.length === 0) {
    console.warn(`[Meta Webhook] WhatsApp event for unmapped WABA=${wabaId || "none"} phone_id=${phoneNumberId || "none"}`);
    return jsonResponse({
      status: "EVENT_RECEIVED",
      processed: 0,
      skipped: "unmapped_whatsapp_account",
    });
  }

  // Verify X-Hub-Signature-256 whenever a platform or tenant app secret is configured.
  const hasAnyWhatsAppSecret =
    Boolean(platformAppSecret) ||
    candidateConfigs.some((cfg) => Boolean(cfg?.app_secret && String(cfg.app_secret).trim()));
  if (hasAnyWhatsAppSecret) {
    if (!signatureHeader) {
      console.warn("[Meta Webhook] Missing X-Hub-Signature-256 for WhatsApp event");
      return jsonResponse({ error: "Invalid webhook signature." }, 403);
    }
    let sigValid = platformAppSecret
      ? await verifyMetaSignature(rawBody, signatureHeader, platformAppSecret)
      : false;
    if (!sigValid) {
      for (const cfg of candidateConfigs) {
        const tenantSecret = cfg?.app_secret ? String(cfg.app_secret).trim() : "";
        if (!tenantSecret) continue;
        if (await verifyMetaSignature(rawBody, signatureHeader, tenantSecret)) {
          sigValid = true;
          break;
        }
      }
    }
    if (!sigValid) {
      console.warn("[Meta Webhook] Invalid X-Hub-Signature-256 for WhatsApp event");
      return jsonResponse({ error: "Invalid webhook signature." }, 403);
    }
  }

  const primaryConfig =
    candidateConfigs.find(
      (cfg) => String(cfg.whatsapp_phone_number_id || "").trim() === phoneNumberId
    ) || candidateConfigs[0];
  const companyId = String(primaryConfig.company_id);

  try {
    const { data: billingRecord } = await adminClient
      .from("companies")
      .select("id, subscription_status, trial_ends_at, is_billing_exempt, current_period_end")
      .eq("id", companyId)
      .maybeSingle();
    if (!isCompanySubscriptionActive(billingRecord, { allowPastDue: true })) {
      console.warn(`[Meta Webhook] Skipping WhatsApp event for inactive company=${companyId}`);
      return jsonResponse({
        status: "EVENT_RECEIVED",
        processed: 0,
        skipped: "subscription_inactive",
      });
    }
  } catch (err) {
    console.warn("[Meta Webhook] WhatsApp billing check warning:", err);
  }

  let processed = 0;
  let statusesUpdated = 0;
  const skippedReasons: string[] = [];
  const seenWamids = new Set<string>();

  for (const entry of entries) {
    for (const change of Array.isArray(entry?.changes) ? entry.changes : []) {
      if (change?.field !== "messages") continue;
      const changeValue = change.value || {};
      const metadataPhoneId = String(changeValue?.metadata?.phone_number_id || "").trim();
      if (
        phoneNumberId &&
        metadataPhoneId &&
        metadataPhoneId !== phoneNumberId
      ) {
        // A single webhook payload can include multiple phone numbers if the
        // app is subscribed at WABA level; only handle the connected number here.
        if (String(primaryConfig.whatsapp_phone_number_id || "").trim() && metadataPhoneId !== phoneNumberId) {
          skippedReasons.push("other_phone_number");
          continue;
        }
      }

      const contacts = Array.isArray(changeValue.contacts) ? changeValue.contacts : [];
      const messages = Array.isArray(changeValue.messages) ? changeValue.messages : [];
      const statuses = Array.isArray(changeValue.statuses) ? changeValue.statuses : [];

      for (const msg of messages) {
        if (!msg) continue;
        const fromDigits = normalizeWhatsAppDigits(msg.from);
        const wamid = String(msg.id || "").trim();
        if (!fromDigits || !wamid) continue;
        if (seenWamids.has(wamid)) {
          skippedReasons.push("duplicate_inbound");
          continue;
        }
        seenWamids.add(wamid);

        try {
          const { data: existingMsg } = await adminClient
            .from("whatsapp_messages")
            .select("id")
            .eq("company_id", companyId)
            .eq("wamid", wamid)
            .limit(1)
            .maybeSingle();
          if (existingMsg?.id) {
            skippedReasons.push("duplicate_inbound");
            continue;
          }
        } catch {
          // Column may not exist yet before migration; insert will still run.
        }

        const lead = await findLeadForWhatsAppInbound(adminClient, companyId, fromDigits);
        const contact =
          contacts.find((c: any) => normalizeWhatsAppDigits(c?.wa_id) === fromDigits) ||
          contacts.find((c: any) => String(c?.wa_id || "") === String(msg.from || ""));
        const profileName = String(contact?.profile?.name || contact?.name || "").trim();
        const bodyText = extractWhatsAppMessageText(msg);
        const row = {
          company_id: companyId,
          lead_id: lead?.id || null,
          lead_name: lead?.name || profileName || `+${fromDigits}`,
          phone: fromDigits,
          pipeline_id: lead?.pipeline_id || null,
          stage_id: lead?.stage || null,
          template_name: null,
          message_body: bodyText,
          direction: "inbound",
          status: "received",
          is_automated: false,
          wamid,
          created_at: metaTimestampToIso(msg.timestamp),
        };

        const insertResult = await insertWhatsAppMessageRow(adminClient, row);
        if (!insertResult.ok) {
          console.error(`[Meta Webhook] Failed to store inbound WhatsApp message for company=${companyId}:`, insertResult.error);
          skippedReasons.push("whatsapp_insert_failed");
          continue;
        }
        if (insertResult.degraded) {
          console.warn("[Meta Webhook] Stored inbound WhatsApp message without wamid (run 20261218_whatsapp_inbound_two_way.sql for delivery tracking + dedupe).");
        }

        processed++;
        await notifyWhatsAppInbound({
          adminClient,
          companyId,
          lead,
          profileName,
          phoneDigits: fromDigits,
          bodyText,
          wamid,
        });
        console.log(
          `[Meta Webhook] Stored WhatsApp inbound: company=${companyId} lead=${lead?.id || "unmatched"} phone=+${fromDigits} wamid=${wamid}`
        );
      }

      // Delivery/read status callbacks for outbound messages.
      try {
        for (const statusObj of statuses) {
          const updated = await applyWhatsAppStatusUpdate(adminClient, companyId, statusObj);
          if (updated) statusesUpdated++;
        }
      } catch (err) {
        console.warn("[Meta Webhook] WhatsApp status loop warning:", err);
      }
    }
  }

  return jsonResponse({
    status: "EVENT_RECEIVED",
    processed,
    statuses_updated: statusesUpdated,
    ...(skippedReasons.length > 0 ? { skipped_reasons: skippedReasons } : {}),
  });
}

async function ingestMetaLead({
  adminClient,
  companyId,
  connectedForm,
  tenantMetaConfig,
  leadData,
  leadgenId,
  formId,
  effectiveToken,
  allowAutomations = true,
  logPrefix = "[Meta Webhook]",
}: {
  adminClient: any;
  companyId: string;
  connectedForm: Record<string, any> | null;
  tenantMetaConfig: Record<string, any> | null;
  leadData: Record<string, any> | null;
  leadgenId: string | null;
  formId: string | null;
  effectiveToken: string;
  allowAutomations?: boolean;
  logPrefix?: string;
}): Promise<{ inserted: boolean; leadId?: string; skippedReason?: string }> {
  let formName = connectedForm?.form_name || "Instant Form";
  const campaignName = leadData?.campaign_name ? String(leadData.campaign_name).trim() : "";
  const campaignId = leadData?.campaign_id ? String(leadData.campaign_id).trim() : "";

  if (leadData && !connectedForm?.form_name && formId && effectiveToken) {
    try {
      const formRes = await fetch(
        `https://graph.facebook.com/v20.0/${encodeURIComponent(formId)}?fields=name&access_token=${encodeURIComponent(effectiveToken)}`
      );
      const formJson = await formRes.json();
      if (formJson?.name) formName = formJson.name;
    } catch {}
  }

  // Check campaign-specific routing rules before falling back to form's default pipeline
  const campaignRules = Array.isArray(connectedForm?.campaign_rules)
    ? connectedForm.campaign_rules
    : [];
  let matchedCampaignRule: Record<string, any> | null = null;
  if (campaignRules.length > 0 && (campaignName || campaignId)) {
    const cNameLower = campaignName.toLowerCase();
    const cIdLower = campaignId.toLowerCase();
    matchedCampaignRule =
      campaignRules.find((r: any) => {
        const pat = String(r?.pattern || "").trim().toLowerCase();
        if (!pat || !r?.pipeline_id) return false;
        if (r.match_type === "exact") {
          return cNameLower === pat || cIdLower === pat;
        }
        return cNameLower.includes(pat) || cIdLower === pat;
      }) || null;
  }

  const targetPipelineId = matchedCampaignRule?.pipeline_id || connectedForm?.pipeline_id;
  if (!targetPipelineId) {
    console.warn(
      `${logPrefix} Form "${formName}" (ID: ${formId}, company=${companyId}) is not linked to any pipeline.`
    );
    return { inserted: false, skippedReason: "unmapped_pipeline" };
  }

  let entryStage = matchedCampaignRule?.entry_stage_id || connectedForm?.entry_stage_id || "new";

  const { data: targetPipe } = await adminClient
    .from("pipelines")
    .select("id, stages, stage_automations, pipeline_fields")
    .eq("id", targetPipelineId)
    .eq("company_id", companyId)
    .limit(1)
    .maybeSingle();

  if (!targetPipe) {
    console.warn(`${logPrefix} Pipeline ${targetPipelineId} not found for company=${companyId}`);
    return { inserted: false, skippedReason: "unmapped_pipeline" };
  }

  const parsedFields = parseMetaFieldData(
    Array.isArray(leadData?.field_data) ? leadData.field_data : [],
    {
      pipelineFields: Array.isArray(targetPipe.pipeline_fields) ? targetPipe.pipeline_fields : null,
      cleanPhoneDigitsOnly: false,
      defaultName: "Meta Lead",
    }
  );

  const leadName = parsedFields.name || "Meta Lead";
  const leadEmail: string | null = parsedFields.email || null;
  const leadPhone: string | null = parsedFields.phone || null;
  const leadCity: string | null = parsedFields.city || null;
  const leadNotes: string | null = parsedFields.notes || null;
  const customFields: Record<string, string> = { ...parsedFields.customFields };

  if (campaignName) {
    customFields["Campaign Name"] = campaignName;
    customFields["utm_campaign"] = campaignName;
  }
  if (campaignId) {
    customFields["Campaign ID"] = campaignId;
  }
  if (leadData?.adset_name) customFields["Ad Set"] = String(leadData.adset_name).trim();
  if (leadData?.ad_name) customFields["Ad Name"] = String(leadData.ad_name).trim();

  if (Array.isArray(targetPipe.stages) && targetPipe.stages.length > 0) {
    const hasEntryStage = targetPipe.stages.some((s: any) => s.id === entryStage);
    if (!hasEntryStage) entryStage = targetPipe.stages[0].id;
  }

  const cleanLeadgenId = leadgenId ? String(leadgenId).trim() : "";
  let claimedIngestLockKey: string | null = null;

  if (cleanLeadgenId) {
    // Re-verify right before claiming & assigning so concurrent sync sweeps / webhook retries
    // never consume a round-robin slot or insert duplicate rows.
    const { data: existingBeforeClaim } = await adminClient
      .from("leads")
      .select("id")
      .eq("company_id", companyId)
      .eq("leadgen_id", cleanLeadgenId)
      .limit(1)
      .maybeSingle();

    if (existingBeforeClaim?.id) {
      console.log(
        `${logPrefix} Duplicate leadgen_id=${cleanLeadgenId} already exists for company=${companyId}; skipping.`
      );
      return { inserted: false, skippedReason: "duplicate_leadgen_id" };
    }

    const claimKey = `lead_ingest:${cleanLeadgenId}`;
    try {
      const { error: claimErr } = await adminClient
        .from("automation_dispatch_locks")
        .insert({
          company_id: companyId,
          dedup_key: claimKey,
          channel: "meta_ingest",
          stage_id: String(targetPipelineId),
          recipient: cleanLeadgenId,
        });

      if (claimErr) {
        const msg = String(claimErr.message || "").toLowerCase();
        if (claimErr.code === "23505" || msg.includes("duplicate key") || msg.includes("unique")) {
          console.log(
            `${logPrefix} Concurrent ingest lock already claimed for company=${companyId}, leadgen_id=${cleanLeadgenId}; skipping.`
          );
          return { inserted: false, skippedReason: "duplicate_leadgen_id" };
        }
        console.warn(`${logPrefix} Ingest lock warning:`, claimErr.message);
      } else {
        claimedIngestLockKey = claimKey;
      }
    } catch (lockEx: any) {
      console.warn(`${logPrefix} Ingest lock exception:`, lockEx?.message || lockEx);
    }
  }

  const releaseIngestClaim = async () => {
    if (!claimedIngestLockKey) return;
    try {
      await adminClient
        .from("automation_dispatch_locks")
        .delete()
        .eq("company_id", companyId)
        .eq("dedup_key", claimedIngestLockKey);
    } catch {}
  };

  // Contact-level deduplication & cross-pipeline sticky owner (strictly scoped to companyId, fail-open).
  // Runs AFTER leadgen_id lock claim and BEFORE round-robin so duplicates never waste a slot or
  // double-fire entry-stage WhatsApp/Email welcome automations.
  const contactLookup = await findExistingLeadByContact({
    adminClient,
    companyId,
    email: leadEmail,
    phone: leadPhone,
    targetPipelineId,
  });

  if (contactLookup.samePipelineMatch) {
    const existingLead = contactLookup.samePipelineMatch;
    const prevCustom =
      existingLead.custom_fields && typeof existingLead.custom_fields === "object"
        ? existingLead.custom_fields
        : {};
    const prevHistory = Array.isArray(prevCustom.submissions_history)
      ? prevCustom.submissions_history
      : [];
    const nowIso = new Date().toISOString();
    const submissionCount = (Number(prevCustom.submission_count) || 1) + 1;

    // Preserve existing rep-edited custom fields; only add keys that were blank/missing
    const mergedCustomFields: Record<string, any> = { ...prevCustom };
    for (const [k, v] of Object.entries(customFields)) {
      if (mergedCustomFields[k] === undefined || mergedCustomFields[k] === null || String(mergedCustomFields[k]).trim() === "") {
        mergedCustomFields[k] = v;
      }
    }
    mergedCustomFields.submission_count = submissionCount;
    mergedCustomFields.last_submitted_at = nowIso;
    mergedCustomFields.submissions_history = [
      ...prevHistory,
      {
        timestamp: nowIso,
        source: "meta",
        leadgen_id: cleanLeadgenId || null,
        form_id: formId || null,
        form_name: formName,
        campaign_name: campaignName || null,
        notes: leadNotes || null,
      },
    ].slice(-25);

    const updatePayload: Record<string, any> = {
      custom_fields: mergedCustomFields,
    };
    // Fill only missing core fields — never overwrite rep-edited data, created_at, stage, assigned_to, or original leadgen_id
    if (!String(existingLead.email || "").trim() && leadEmail) updatePayload.email = leadEmail;
    if (!String(existingLead.phone || "").trim() && leadPhone) updatePayload.phone = leadPhone;
    if (!String(existingLead.city || "").trim() && leadCity) updatePayload.city = leadCity;
    if (leadNotes) {
      const stamp = new Date(nowIso).toLocaleDateString("en-IN");
      updatePayload.notes = existingLead.notes
        ? `${existingLead.notes}\n[${stamp} Meta Re-submission - ${formName}]: ${leadNotes}`
        : leadNotes;
    }

    const { error: updateErr } = await adminClient
      .from("leads")
      .update(updatePayload)
      .eq("id", existingLead.id)
      .eq("company_id", companyId);

    if (updateErr) {
      console.warn(`${logPrefix} Failed consolidating duplicate contact into lead ${existingLead.id}:`, updateErr.message);
      await releaseIngestClaim();
      return { inserted: false, skippedReason: "consolidate_error" };
    }

    // Log resubmission in activity timeline (non-critical)
    try {
      await adminClient.from("lead_activities").insert({
        company_id: companyId,
        lead_id: existingLead.id,
        lead_name: existingLead.name || leadName,
        type: "form_resubmitted",
        details: `Submitted Meta form "${formName}" again (#${submissionCount})${campaignName ? ` · Campaign: ${campaignName}` : ""}`,
        user_name: "Meta Lead Form",
      });
    } catch (actErr: any) {
      console.warn(`${logPrefix} Resubmission activity log warning:`, actErr?.message || actErr);
    }

    await notifyExistingOwnerOnResubmission({
      adminClient,
      companyId,
      existingLead,
      activeUsers: contactLookup.activeUsers,
      formName,
      sourceLabel: "Meta Form",
      dedupKeySuffix: cleanLeadgenId || `${existingLead.id}:${submissionCount}`,
      logPrefix,
    });

    console.log(
      `${logPrefix} Consolidated repeat Meta submission (leadgen_id=${cleanLeadgenId || "none"}) into existing lead ${existingLead.id} (owner=${existingLead.assigned_to || "unassigned"}, submissions=${submissionCount})`
    );
    return { inserted: false, skippedReason: "duplicate_contact_consolidated", leadId: existingLead.id };
  }

  // Option A (Sticky Owner across pipelines): if contact already has an active owner in another pipeline,
  // pin the new lead card to that exact rep and skip round-robin so two reps never call the same person.
  const stickyOwner = contactLookup.crossPipelineMatch
    ? resolveActiveCompanyOwner(contactLookup.crossPipelineMatch.assigned_to, contactLookup.activeUsers)
    : null;
  const stickyOwnerName = stickyOwner ? String(stickyOwner.name || stickyOwner.email || "").trim() : "";

  let assignedTo: string;
  if (stickyOwnerName && contactLookup.crossPipelineMatch) {
    assignedTo = stickyOwnerName;
    customFields["Sticky Owner From Lead"] = String(contactLookup.crossPipelineMatch.id);
    console.log(
      `${logPrefix} Sticky owner matched across pipelines: assigning new lead in pipeline=${targetPipelineId} to "${assignedTo}" (existing lead=${contactLookup.crossPipelineMatch.id})`
    );
  } else {
    assignedTo = await resolveCompanyLeadAssignee({
      adminClient,
      companyId,
      connectedForm,
      pipelineId: targetPipelineId,
      logPrefix,
    });

    if (
      connectedForm &&
      (connectedForm.allocation_mode === "round_robin" || connectedForm.allocation_mode === "weighted") &&
      Array.isArray(connectedForm.user_rules) &&
      connectedForm.user_rules.length > 0
    ) {
      connectedForm.round_robin_index = (Number(connectedForm.round_robin_index) || 0) + 1;
    }
  }

  const createdDt = parseMetaCreatedTime(leadData?.created_time) || new Date();
  const formattedDate = `${String(createdDt.getDate()).padStart(2, "0")}/${String(createdDt.getMonth() + 1).padStart(2, "0")}/${createdDt.getFullYear()}`;

  const insertPayload: Record<string, any> = {
    company_id: companyId,
    name: leadName,
    phone: leadPhone,
    email: leadEmail,
    city: leadCity,
    ...(leadNotes ? { notes: leadNotes } : {}),
    form_id: formId || null,
    form_name: formName,
    pipeline_id: targetPipelineId,
    stage: entryStage,
    assigned_to: assignedTo,
    leadgen_id: cleanLeadgenId || null,
    custom_fields: customFields,
    date: formattedDate,
  };
  if (leadData?.created_time && parseMetaCreatedTime(leadData.created_time)) {
    insertPayload.created_at = createdDt.toISOString();
  }

  const { data: insertedLead, error: insertError } = await adminClient
    .from("leads")
    .insert(insertPayload)
    .select()
    .maybeSingle();

  if (insertError) {
    const errMsg = String(insertError.message || "").toLowerCase();
    if (insertError.code === "23505" || errMsg.includes("duplicate key") || errMsg.includes("unique")) {
      console.log(
        `${logPrefix} Unique constraint blocked duplicate leadgen_id=${cleanLeadgenId} for company=${companyId}; skipping.`
      );
      return { inserted: false, skippedReason: "duplicate_leadgen_id" };
    }
    await releaseIngestClaim();
    console.error(`${logPrefix} Failed to insert lead:`, insertError);
    return { inserted: false, skippedReason: "insert_error" };
  }

  console.log(
    `${logPrefix} Saved lead ${insertedLead?.id} for company=${companyId} -> Pipeline ${targetPipelineId} (Stage: ${entryStage}, Assigned: ${assignedTo})`
  );

  if (stickyOwnerName && contactLookup.crossPipelineMatch && insertedLead?.id) {
    try {
      await adminClient.from("lead_activities").insert({
        company_id: companyId,
        lead_id: insertedLead.id,
        lead_name: leadName,
        type: "assignment",
        assigned_to: assignedTo,
        details: `Assigned to ${assignedTo} automatically because this contact already has a lead in another pipeline`,
        user_name: "Sticky Owner Rule",
      });
    } catch (actErr: any) {
      console.warn(`${logPrefix} Sticky owner activity log warning:`, actErr?.message || actErr);
    }
  }

  // Stage Automations (scoped strictly to companyId with atomic deduplication lock)
  if (allowAutomations && insertedLead?.id && Array.isArray(targetPipe.stage_automations)) {
    await dispatchEntryStageAutomations({
      adminClient,
      companyId,
      targetPipe,
      entryStage,
      insertedLead,
      leadName,
      leadEmail,
      leadPhone,
      leadCity,
      customFields,
      tenantMetaConfig,
      logPrefix,
    });
  }

  return { inserted: true, leadId: insertedLead?.id };
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") {
    return new Response("ok", { headers: corsHeaders });
  }

  const { adminClient } = createServiceClients();

  // 1. Meta Webhook Verification Challenge (GET)
  if (req.method === "GET") {
    const url = new URL(req.url);
    const mode = url.searchParams.get("hub.mode");
    const token = (url.searchParams.get("hub.verify_token") ?? "").trim();
    const challenge = url.searchParams.get("hub.challenge") ?? "";

    console.log(`[Meta Webhook] Verification attempt: mode=${mode}, hasToken=${Boolean(token)}`);

    if (mode !== "subscribe") {
      return new Response("Invalid request mode", { status: 400 });
    }

    if (!token) {
      return new Response("Forbidden: Missing verify token", { status: 403 });
    }

    const platformVerifyToken = (Deno.env.get("META_VERIFY_TOKEN") ?? "").trim();
    if (platformVerifyToken && constantTimeEqual(token, platformVerifyToken)) {
      console.log("[Meta Webhook] Verification succeeded via platform verify_token.");
      return new Response(challenge, {
        status: 200,
        headers: { "Content-Type": "text/plain" },
      });
    }

    try {
      const { data: matchedConfig } = await adminClient
        .from("meta_config")
        .select("id")
        .eq("verify_token", token)
        .limit(1)
        .maybeSingle();

      if (matchedConfig) {
        console.log("[Meta Webhook] Verification succeeded via tenant meta_config.");
        return new Response(challenge, {
          status: 200,
          headers: { "Content-Type": "text/plain" },
        });
      }
    } catch (err) {
      console.warn("[Meta Webhook] Failed querying tenant verify_token:", err);
    }

    console.warn("[Meta Webhook] Verification token mismatch.");
    return new Response("Forbidden: Verify token mismatch", { status: 403 });
  }

      // 2. Meta Webhook Event (POST)
  if (req.method === "POST") {
    try {
      const rawBody = await req.text();
      let payload: Record<string, any> = {};
      try {
        payload = JSON.parse(rawBody);
      } catch {
        return jsonResponse({ error: "Invalid JSON payload." }, 400);
      }

      // WhatsApp Cloud API events (messages + delivery statuses).
      if (payload.object === "whatsapp_business_account") {
        const signatureHeader = (req.headers.get("x-hub-signature-256") ?? "").trim();
        const platformAppSecret = (Deno.env.get("META_APP_SECRET") ?? "").trim();
        return await handleWhatsAppWebhook({
          adminClient,
          payload,
          rawBody,
          signatureHeader,
          platformAppSecret,
        });
      }

      const metaConfigCache = new Map<string, Record<string, any> | null>();
      const getCompanyMetaConfig = async (companyId: string) => {
        if (metaConfigCache.has(companyId)) return metaConfigCache.get(companyId) || null;
        const { data } = await adminClient
          .from("meta_config")
          .select("*")
          .eq("company_id", companyId)
          .order("created_at", { ascending: true })
          .limit(1)
          .maybeSingle();
        metaConfigCache.set(companyId, data || null);
        return data || null;
      };

      // 2a. Authenticated CRM user token exchange (short-lived OAuth -> 60-day User token -> permanent Page token)
      if (payload.action === "exchange_long_lived_token") {
        const caller = await getAuthenticatedCrmCaller(req, adminClient);
        if (!caller) {
          return jsonResponse({ error: "Unauthorized" }, 401);
        }

        const shortToken = String(payload.short_token || "").trim();
        if (!shortToken) {
          return jsonResponse({ error: "Missing short_token." }, 400);
        }

        const companyId = caller.crmUser?.company_id || null;
        const tenantCfg = companyId ? await getCompanyMetaConfig(companyId) : null;

        const platformAppId = String(Deno.env.get("META_APP_ID") || "977193864751819").trim();
        const platformAppSecret = String(Deno.env.get("META_APP_SECRET") || "").trim();
        const effectiveAppId = String(
          payload.app_id || tenantCfg?.app_id || platformAppId
        ).trim();
        const effectiveAppSecret =
          effectiveAppId === platformAppId
            ? platformAppSecret || String(tenantCfg?.app_secret || "").trim()
            : String(tenantCfg?.app_secret || platformAppSecret || "").trim();

        if (!effectiveAppSecret) {
          return jsonResponse({ error: "META_APP_SECRET is not configured on the server." }, 400);
        }

        const exchangeParams = new URLSearchParams({
          grant_type: "fb_exchange_token",
          client_id: effectiveAppId,
          client_secret: effectiveAppSecret,
          fb_exchange_token: shortToken,
        });

        const exRes = await fetch(
          `https://graph.facebook.com/v20.0/oauth/access_token?${exchangeParams.toString()}`
        );
        const exData = await exRes.json();
        if (exData.error || !exData.access_token) {
          return jsonResponse(
            {
              error: exData.error?.message || "Meta rejected long-lived token exchange.",
              code: exData.error?.code || null,
            },
            400
          );
        }

        return jsonResponse({
          access_token: exData.access_token,
          token_type: exData.token_type || "bearer",
          expires_in: exData.expires_in || null,
        });
      }

      // 2a-ii. Discover WhatsApp Business Accounts (WABAs) via debug_token granular_scopes
      // Avoids requesting broad business_management scope in Live mode OAuth popups.
      if (payload.action === "discover_whatsapp_wabas") {
        const caller = await getAuthenticatedCrmCaller(req, adminClient);
        if (!caller) {
          return jsonResponse({ error: "Unauthorized" }, 401);
        }

        const userToken = String(payload.access_token || "").trim();
        if (!userToken) {
          return jsonResponse({ error: "Missing access_token." }, 400);
        }

        const companyId = caller.crmUser?.company_id || null;
        const tenantCfg = companyId ? await getCompanyMetaConfig(companyId) : null;

        const platformAppId = String(Deno.env.get("META_APP_ID") || "977193864751819").trim();
        const platformAppSecret = String(Deno.env.get("META_APP_SECRET") || "").trim();
        const effectiveAppId = String(
          payload.app_id || tenantCfg?.app_id || platformAppId
        ).trim();
        const effectiveAppSecret =
          effectiveAppId === platformAppId
            ? platformAppSecret || String(tenantCfg?.app_secret || "").trim()
            : String(tenantCfg?.app_secret || platformAppSecret || "").trim();

        if (!effectiveAppSecret) {
          return jsonResponse({ error: "META_APP_SECRET is not configured on the server." }, 400);
        }

        const appToken = `${effectiveAppId}|${effectiveAppSecret}`;
        const debugRes = await fetch(
          `https://graph.facebook.com/v20.0/debug_token?input_token=${encodeURIComponent(userToken)}&access_token=${encodeURIComponent(appToken)}`
        );
        const debugData = await debugRes.json().catch(() => ({}));
        if (debugData?.error) {
          return jsonResponse(
            {
              error: debugData.error?.message || "Meta rejected token inspection.",
              code: debugData.error?.code || null,
            },
            400
          );
        }

        const wabaIds = new Set<string>();
        const granularScopes = Array.isArray(debugData?.data?.granular_scopes)
          ? debugData.data.granular_scopes
          : [];
        for (const gs of granularScopes) {
          if (
            gs?.scope === "whatsapp_business_management" ||
            gs?.scope === "whatsapp_business_messaging"
          ) {
            const targets = Array.isArray(gs?.target_ids) ? gs.target_ids : [];
            for (const tid of targets) {
              const clean = String(tid || "").trim();
              if (clean) wabaIds.add(clean);
            }
          }
        }

        const wabaFields =
          "id,name,phone_numbers{id,display_phone_number,verified_name,code_verification_status,quality_rating}";
        const wabas: Record<string, unknown>[] = [];

        for (const wabaId of wabaIds) {
          try {
            const wRes = await fetch(
              `https://graph.facebook.com/v20.0/${encodeURIComponent(wabaId)}?fields=${wabaFields}&access_token=${encodeURIComponent(userToken)}`
            );
            const wData = await wRes.json().catch(() => ({}));
            if (wData?.id && !wData?.error) {
              wabas.push(wData);
            }
          } catch (err) {
            console.warn(`Error fetching WABA ${wabaId}:`, err);
          }
        }

        return jsonResponse({
          wabas,
          waba_ids: Array.from(wabaIds),
        });
      }

      // 2a-iii. Discover Facebook Pages via debug_token granular_scopes + lightweight /me/accounts
      // Ensures Business Portfolio Pages (e.g. YBB, owned/client Pages) appear even when /me/accounts omits them.
      if (payload.action === "discover_facebook_pages") {
        const caller = await getAuthenticatedCrmCaller(req, adminClient);
        if (!caller) {
          return jsonResponse({ error: "Unauthorized" }, 401);
        }

        const userToken = String(payload.access_token || "").trim();
        if (!userToken) {
          return jsonResponse({ error: "Missing access_token." }, 400);
        }

        const companyId = caller.crmUser?.company_id || null;
        const tenantCfg = companyId ? await getCompanyMetaConfig(companyId) : null;

        const platformAppId = String(Deno.env.get("META_APP_ID") || "977193864751819").trim();
        const platformAppSecret = String(Deno.env.get("META_APP_SECRET") || "").trim();
        const effectiveAppId = String(
          payload.app_id || tenantCfg?.app_id || platformAppId
        ).trim();
        const effectiveAppSecret =
          effectiveAppId === platformAppId
            ? platformAppSecret || String(tenantCfg?.app_secret || "").trim()
            : String(tenantCfg?.app_secret || platformAppSecret || "").trim();

        const pageIds = new Set<string>();
        let scopes: string[] = [];

        if (effectiveAppSecret) {
          const appToken = `${effectiveAppId}|${effectiveAppSecret}`;
          const debugRes = await fetch(
            `https://graph.facebook.com/v20.0/debug_token?input_token=${encodeURIComponent(userToken)}&access_token=${encodeURIComponent(appToken)}`
          );
          const debugData = await debugRes.json().catch(() => ({}));
          if (!debugData?.error) {
            if (Array.isArray(debugData?.data?.scopes)) {
              scopes = debugData.data.scopes.map((s: unknown) => String(s || ""));
            }
            const granularScopes = Array.isArray(debugData?.data?.granular_scopes)
              ? debugData.data.granular_scopes
              : [];
            const pageScopeNames = new Set([
              "pages_show_list",
              "pages_read_engagement",
              "pages_manage_ads",
              "leads_retrieval",
              "pages_manage_metadata",
            ]);
            for (const gs of granularScopes) {
              if (pageScopeNames.has(String(gs?.scope || ""))) {
                const targets = Array.isArray(gs?.target_ids) ? gs.target_ids : [];
                for (const tid of targets) {
                  const clean = String(tid || "").trim();
                  if (clean) pageIds.add(clean);
                }
              }
            }
          }
        }

        // Also check lightweight /me/accounts without access_token field
        const litePagesById = new Map<string, Record<string, unknown>>();
        try {
          const liteRes = await fetch(
            `https://graph.facebook.com/v20.0/me/accounts?fields=id,name,category&limit=100&access_token=${encodeURIComponent(userToken)}`
          );
          const liteData = await liteRes.json().catch(() => ({}));
          if (Array.isArray(liteData?.data)) {
            for (const p of liteData.data) {
              const id = String(p?.id || "").trim();
              if (!id) continue;
              pageIds.add(id);
              litePagesById.set(id, p);
            }
          }
        } catch (err) {
          console.warn("Lightweight /me/accounts check skipped:", err);
        }

        const pages: Record<string, unknown>[] = [];
        const idList = Array.from(pageIds).slice(0, 100);
        const settled = await Promise.allSettled(
          idList.map(async (pageId) => {
            const fullRes = await fetch(
              `https://graph.facebook.com/v20.0/${encodeURIComponent(pageId)}?fields=id,name,access_token,category&access_token=${encodeURIComponent(userToken)}`
            );
            const fullData = await fullRes.json().catch(() => ({}));
            if (fullData?.id && !fullData?.error) {
              return {
                id: String(fullData.id),
                name: fullData.name || `Page ${pageId}`,
                category: fullData.category || "",
                access_token: fullData.access_token || null,
              };
            }
            const fallbackRes = await fetch(
              `https://graph.facebook.com/v20.0/${encodeURIComponent(pageId)}?fields=id,name,category&access_token=${encodeURIComponent(userToken)}`
            );
            const fallbackData = await fallbackRes.json().catch(() => ({}));
            if (fallbackData?.id && !fallbackData?.error) {
              return {
                id: String(fallbackData.id),
                name: fallbackData.name || `Page ${pageId}`,
                category: fallbackData.category || "",
                access_token: null,
              };
            }
            const lite = litePagesById.get(pageId);
            if (lite?.id) {
              return {
                id: String(lite.id),
                name: lite.name || `Page ${pageId}`,
                category: lite.category || "",
                access_token: null,
              };
            }
            return null;
          })
        );

        for (const r of settled) {
          if (r.status === "fulfilled" && r.value) {
            pages.push(r.value);
          }
        }

        return jsonResponse({
          pages,
          page_ids: Array.from(pageIds),
          scopes,
        });
      }

      // 2b. Background / On-demand Meta Form Lead Sync (bridges Development-mode webhook lock + permanent fallback)
      if (payload.action === "sync_recent_leads") {
        const isCronOrService =
          isCronSecretRequest(req) || (await isServiceRoleRequest(req));
        const caller = isCronOrService
          ? null
          : await getAuthenticatedCrmCaller(req, adminClient);

        if (!isCronOrService && !caller) {
          return jsonResponse({ error: "Unauthorized" }, 401);
        }

        const callerCompanyId = caller?.crmUser?.company_id
          ? String(caller.crmUser.company_id)
          : null;
        if (!isCronOrService && !callerCompanyId) {
          return jsonResponse({ error: "No company context." }, 400);
        }

        const lookbackHours = Math.min(
          168,
          Math.max(1, Number(payload.lookback_hours || 48))
        );
        const cutoffMs = Date.now() - lookbackHours * 60 * 60 * 1000;
        const automationMaxAgeMs = 12 * 60 * 60 * 1000;

        let formsQuery = adminClient
          .from("connected_forms")
          .select("*")
          .eq("source", "meta")
          .neq("is_active", false);

        if (callerCompanyId) {
          formsQuery = formsQuery.eq("company_id", callerCompanyId);
        }

        const { data: activeForms, error: formsErr } = await formsQuery;
        if (formsErr) {
          return jsonResponse({ error: formsErr.message || "Failed loading connected forms." }, 500);
        }

        const formsByCompany = new Map<string, Record<string, any>[]>();
        const seenCompanyFormIds = new Set<string>();
        for (const f of activeForms || []) {
          if (!f?.company_id || !f?.form_id) continue;
          const hasCampaignRules = Array.isArray(f.campaign_rules) && f.campaign_rules.length > 0;
          if (!f.pipeline_id && !hasCampaignRules) continue;
          const cid = String(f.company_id);
          const fidKey = `${cid}:${String(f.form_id).trim()}`;
          if (seenCompanyFormIds.has(fidKey)) continue;
          seenCompanyFormIds.add(fidKey);
          if (!formsByCompany.has(cid)) formsByCompany.set(cid, []);
          formsByCompany.get(cid)!.push(f);
        }

        let syncedCount = 0;
        let formsChecked = 0;
        const syncErrors: string[] = [];

        for (const [companyId, companyForms] of formsByCompany.entries()) {
          const { data: billingRecord } = await adminClient
            .from("companies")
            .select("id, subscription_status, trial_ends_at, is_billing_exempt, current_period_end")
            .eq("id", companyId)
            .maybeSingle();

          if (!isCompanySubscriptionActive(billingRecord, { allowPastDue: true })) {
            continue;
          }

          let tenantMetaConfig = await getCompanyMetaConfig(companyId);
          const userAccessToken = tenantMetaConfig?.user_access_token
            ? String(tenantMetaConfig.user_access_token).trim()
            : "";

          for (const form of companyForms) {
            formsChecked++;
            const targetPageId = String(
              form.page_id || tenantMetaConfig?.page_id || ""
            ).trim();
            const tokenCandidates = Array.from(
              new Set(
                [
                  tenantMetaConfig?.access_token ? String(tenantMetaConfig.access_token).trim() : "",
                  form.access_token ? String(form.access_token).trim() : "",
                ].filter(Boolean)
              )
            );

            if (tokenCandidates.length === 0 && userAccessToken && targetPageId) {
              const resolved = await resolveFreshPageToken(targetPageId, userAccessToken);
              if (resolved) tokenCandidates.push(resolved);
            }

            if (tokenCandidates.length === 0) continue;

            const fetchFormLeads = async (tok: string) => {
              const url = `https://graph.facebook.com/v20.0/${encodeURIComponent(form.form_id)}/leads?fields=id,created_time,field_data,ad_id,ad_name,adset_id,adset_name,campaign_id,campaign_name&limit=25&access_token=${encodeURIComponent(tok)}`;
              const res = await fetch(url);
              return await res.json();
            };

            let graphData: Record<string, any> | null = null;
            let usedToken = tokenCandidates[0];
            let lastErrMsg: string | null = null;

            for (const tok of tokenCandidates) {
              const attempt = await fetchFormLeads(tok);
              if (!attempt?.error) {
                graphData = attempt;
                usedToken = tok;
                lastErrMsg = null;
                break;
              }
              lastErrMsg = attempt.error?.message || "Graph API error";
            }

            if (!graphData && userAccessToken && targetPageId) {
              const freshPageTok = await resolveFreshPageToken(targetPageId, userAccessToken);
              if (freshPageTok && !tokenCandidates.includes(freshPageTok)) {
                const retry = await fetchFormLeads(freshPageTok);
                if (!retry?.error) {
                  graphData = retry;
                  usedToken = freshPageTok;
                  lastErrMsg = null;
                  const nowIso = new Date().toISOString();
                  if (tenantMetaConfig?.id) {
                    await adminClient
                      .from("meta_config")
                      .update({ access_token: freshPageTok, is_connected: true, updated_at: nowIso })
                      .eq("id", tenantMetaConfig.id)
                      .eq("company_id", companyId);
                    tenantMetaConfig = { ...tenantMetaConfig, access_token: freshPageTok, is_connected: true };
                    metaConfigCache.set(companyId, tenantMetaConfig);
                  }
                  if (form.id) {
                    await adminClient
                      .from("connected_forms")
                      .update({ access_token: freshPageTok, updated_at: nowIso })
                      .eq("id", form.id)
                      .eq("company_id", companyId);
                  }
                } else {
                  lastErrMsg = retry.error?.message || lastErrMsg;
                }
              }
            }

            if (!graphData || lastErrMsg) {
              syncErrors.push(`form:${form.form_id}:${lastErrMsg || "error"}`);
              continue;
            }

            const recentRawLeads = (Array.isArray(graphData.data) ? graphData.data : []).filter(
              (item: any) => {
                if (!item?.id) return false;
                const dt = parseMetaCreatedTime(item.created_time);
                return !dt || dt.getTime() >= cutoffMs;
              }
            );

            if (recentRawLeads.length === 0) continue;

            const candidateIds = recentRawLeads.map((l: any) => String(l.id).trim());
            const { data: existingRows } = await adminClient
              .from("leads")
              .select("leadgen_id")
              .eq("company_id", companyId)
              .in("leadgen_id", candidateIds);

            const { data: lockedRows } = await adminClient
              .from("automation_dispatch_locks")
              .select("recipient")
              .eq("company_id", companyId)
              .eq("channel", "meta_ingest")
              .in("recipient", candidateIds);

            const existingSet = new Set([
              ...(existingRows || []).map((r: any) => String(r.leadgen_id || "").trim()),
              ...(lockedRows || []).map((r: any) => String(r.recipient || "").trim()),
            ]);

            const brandNewLeads = recentRawLeads
              .filter((l: any) => !existingSet.has(String(l.id).trim()))
              .sort((a: any, b: any) => {
                const ta = parseMetaCreatedTime(a.created_time)?.getTime() || 0;
                const tb = parseMetaCreatedTime(b.created_time)?.getTime() || 0;
                return ta - tb;
              });

            for (const rawLead of brandNewLeads) {
              const dt = parseMetaCreatedTime(rawLead.created_time);
              const isFresh = !dt || Date.now() - dt.getTime() <= automationMaxAgeMs;
              const result = await ingestMetaLead({
                adminClient,
                companyId,
                connectedForm: form,
                tenantMetaConfig,
                leadData: rawLead,
                leadgenId: String(rawLead.id).trim(),
                formId: String(form.form_id).trim(),
                effectiveToken: usedToken,
                allowAutomations: isFresh,
                logPrefix: "[Meta Lead Sync]",
              });
              if (result.inserted) {
                syncedCount++;
              }
            }
          }
        }

        return jsonResponse({
          ok: true,
          synced: syncedCount,
          forms_checked: formsChecked,
          companies_checked: formsByCompany.size,
          ...(syncErrors.length > 0 ? { errors: syncErrors } : {}),
        });
      }

      if (payload.object !== "page") {
        return new Response("Not a page object", { status: 400, headers: corsHeaders });
      }

      const signatureHeader = (req.headers.get("x-hub-signature-256") ?? "").trim();
      const platformAppSecret = (Deno.env.get("META_APP_SECRET") ?? "").trim();
      const platformSignatureValid =
        Boolean(signatureHeader && platformAppSecret) &&
        (await verifyMetaSignature(rawBody, signatureHeader, platformAppSecret));

      const companyRecordCache = new Map<string, Record<string, any> | null>();
      let processedCount = 0;
      const skippedReasons: string[] = [];

      const getCompanyBillingRecord = async (companyId: string) => {
        if (companyRecordCache.has(companyId)) return companyRecordCache.get(companyId) || null;
        const { data } = await adminClient
          .from("companies")
          .select("id, subscription_status, trial_ends_at, is_billing_exempt, current_period_end")
          .eq("id", companyId)
          .maybeSingle();
        companyRecordCache.set(companyId, data || null);
        return data || null;
      };

      for (const entry of payload.entry || []) {
        const entryPageId = entry?.id ? String(entry.id).trim() : null;

        for (const change of entry.changes || []) {
          if (change?.field !== "leadgen") continue;

          const leadgenId = change.value?.leadgen_id ? String(change.value.leadgen_id).trim() : null;
          const formId = change.value?.form_id ? String(change.value.form_id).trim() : null;
          const changePageId = change.value?.page_id
            ? String(change.value.page_id).trim()
            : entryPageId;

          console.log(
            `[Meta Webhook] Leadgen event: page_id=${changePageId || "none"}, form_id=${formId || "none"}, leadgen_id=${leadgenId || "none"}`
          );

          // Step A: Resolve connected_forms by form_id first
          let connectedForm: Record<string, any> | null = null;
          if (formId) {
            const { data: cForm, error: formLookupErr } = await adminClient
              .from("connected_forms")
              .select("*")
              .eq("form_id", formId)
              .limit(1)
              .maybeSingle();

            if (formLookupErr) {
              console.warn("[Meta Webhook] connected_forms lookup warning:", formLookupErr);
            } else if (cForm) {
              if (cForm.is_active === false) {
                console.log(`[Meta Webhook] Skipping disabled form ${formId}`);
                skippedReasons.push("inactive_form");
                continue;
              }
              connectedForm = cForm;
            }
          }

          let companyId: string | null = connectedForm?.company_id
            ? String(connectedForm.company_id)
            : null;
          let tenantMetaConfig: Record<string, any> | null = null;

          // Step B: Fall back to page_id -> meta_config lookup if form isn't registered yet
          if (!companyId && changePageId) {
            const { data: pageConfig } = await adminClient
              .from("meta_config")
              .select("*")
              .eq("page_id", changePageId)
              .order("created_at", { ascending: true })
              .limit(1)
              .maybeSingle();

            if (pageConfig?.company_id) {
              companyId = String(pageConfig.company_id);
              tenantMetaConfig = pageConfig;
              metaConfigCache.set(companyId, pageConfig);
            }
          }

          if (!companyId) {
            console.warn("[Meta Webhook] Skipping unmapped page/form:", {
              pageId: changePageId,
              formId,
              leadgenId,
            });
            skippedReasons.push("unmapped_page_or_form");
            continue;
          }

          if (!tenantMetaConfig) {
            tenantMetaConfig = await getCompanyMetaConfig(companyId);
          }

          // Verify X-Hub-Signature-256 whenever a platform or tenant app secret is configured
          const tenantAppSecret = tenantMetaConfig?.app_secret
            ? String(tenantMetaConfig.app_secret).trim()
            : "";
          const hasAnyLeadgenSecret = Boolean(platformAppSecret || tenantAppSecret);
          if (hasAnyLeadgenSecret) {
            if (!signatureHeader) {
              console.warn(`[Meta Webhook] Missing X-Hub-Signature-256 for company=${companyId}`);
              return jsonResponse({ error: "Invalid webhook signature." }, 403);
            }
            if (!platformSignatureValid) {
              const tenantSigValid = tenantAppSecret
                ? await verifyMetaSignature(rawBody, signatureHeader, tenantAppSecret)
                : false;
              if (!tenantSigValid) {
                console.warn(`[Meta Webhook] Invalid X-Hub-Signature-256 for company=${companyId}`);
                return jsonResponse({ error: "Invalid webhook signature." }, 403);
              }
            }
          }

          // Check company subscription eligibility
          const billingRecord = await getCompanyBillingRecord(companyId);
          if (!isCompanySubscriptionActive(billingRecord, { allowPastDue: true })) {
            console.warn(
              `[Meta Webhook] Skipping event for company=${companyId} with subscription_status=${billingRecord?.subscription_status}`
            );
            skippedReasons.push("subscription_inactive");
            continue;
          }

          // Company-scoped leadgen_id deduplication
          if (leadgenId) {
            const { data: existingLead } = await adminClient
              .from("leads")
              .select("id")
              .eq("company_id", companyId)
              .eq("leadgen_id", leadgenId)
              .limit(1)
              .maybeSingle();

            if (existingLead) {
              console.log(
                `[Meta Webhook] Duplicate lead retry ignored for company=${companyId}: leadgen_id=${leadgenId}`
              );
              skippedReasons.push("duplicate_leadgen_id");
              continue;
            }
          }

          const tokenCandidates = Array.from(
            new Set(
              [
                tenantMetaConfig?.access_token ? String(tenantMetaConfig.access_token).trim() : "",
                connectedForm?.access_token ? String(connectedForm.access_token).trim() : "",
              ].filter(Boolean)
            )
          );
          const userAccessToken = tenantMetaConfig?.user_access_token
            ? String(tenantMetaConfig.user_access_token).trim()
            : "";
          const targetPageId = String(
            changePageId || connectedForm?.page_id || tenantMetaConfig?.page_id || ""
          ).trim();

          if (tokenCandidates.length === 0 && userAccessToken && targetPageId) {
            const initialPageToken = await resolveFreshPageToken(targetPageId, userAccessToken);
            if (initialPageToken) tokenCandidates.push(initialPageToken);
          }

          if (tokenCandidates.length === 0) {
            console.warn(
              `[Meta Webhook] Missing page access_token for company=${companyId} (form_id=${formId})`
            );
            skippedReasons.push("missing_page_access_token");
            continue;
          }

          let effectiveToken = tokenCandidates[0];
          let leadData: Record<string, any> | null = null;

          if (leadgenId) {
            try {
              const fetchLeadByToken = async (tok: string) => {
                const graphUrl = `https://graph.facebook.com/v20.0/${encodeURIComponent(leadgenId)}?fields=created_time,field_data,ad_id,ad_name,adset_id,adset_name,campaign_id,campaign_name&access_token=${encodeURIComponent(tok)}`;
                const res = await fetch(graphUrl);
                return await res.json();
              };

              let lastGraphError: Record<string, any> | null = null;

              for (const candidateTok of tokenCandidates) {
                const attempt = await fetchLeadByToken(candidateTok);
                if (!attempt?.error) {
                  leadData = attempt;
                  effectiveToken = candidateTok;
                  break;
                }
                lastGraphError = attempt.error;
              }

              // Fallback: resolve a fresh Page access_token from user_access_token (mirrors Import Leads)
              if (!leadData && userAccessToken && targetPageId) {
                const freshPageToken = await resolveFreshPageToken(targetPageId, userAccessToken);
                if (freshPageToken && !tokenCandidates.includes(freshPageToken)) {
                  const freshAttempt = await fetchLeadByToken(freshPageToken);
                  if (!freshAttempt?.error) {
                    leadData = freshAttempt;
                    effectiveToken = freshPageToken;
                    lastGraphError = null;

                    const refreshedAt = new Date().toISOString();
                    if (tenantMetaConfig?.id) {
                      await adminClient
                        .from("meta_config")
                        .update({
                          access_token: freshPageToken,
                          is_connected: true,
                          updated_at: refreshedAt,
                        })
                        .eq("id", tenantMetaConfig.id)
                        .eq("company_id", companyId);
                      tenantMetaConfig = { ...tenantMetaConfig, access_token: freshPageToken, is_connected: true };
                      metaConfigCache.set(companyId, tenantMetaConfig);
                    }
                    if (connectedForm?.id) {
                      await adminClient
                        .from("connected_forms")
                        .update({ access_token: freshPageToken, updated_at: refreshedAt })
                        .eq("id", connectedForm.id)
                        .eq("company_id", companyId);
                    }
                  } else {
                    lastGraphError = freshAttempt.error;
                  }
                }
              }

              if (!leadData || lastGraphError) {
                console.error(
                  `[Meta Webhook CRITICAL] Graph API error for company=${companyId}:`,
                  JSON.stringify(lastGraphError)
                );
                if (lastGraphError?.code === 190 && tenantMetaConfig?.id) {
                  await adminClient
                    .from("meta_config")
                    .update({
                      is_connected: false,
                      updated_at: new Date().toISOString(),
                    })
                    .eq("id", tenantMetaConfig.id)
                    .eq("company_id", companyId);
                }
                skippedReasons.push("graph_api_error");
                continue;
              }
            } catch (graphErr) {
              console.error("[Meta Webhook] Graph API fetch exception:", graphErr);
              skippedReasons.push("graph_api_exception");
              continue;
            }
          }

          const ingestResult = await ingestMetaLead({
            adminClient,
            companyId,
            connectedForm,
            tenantMetaConfig,
            leadData,
            leadgenId,
            formId,
            effectiveToken,
            allowAutomations: true,
            logPrefix: "[Meta Webhook]",
          });

          if (!ingestResult.inserted) {
            if (ingestResult.skippedReason) {
              skippedReasons.push(ingestResult.skippedReason);
            }
            continue;
          }

          processedCount++;
        }
      }

      if (
        processedCount === 0 &&
        skippedReasons.length > 0 &&
        skippedReasons.every((r) => r === "unmapped_page_or_form")
      ) {
        return jsonResponse({
          status: "EVENT_RECEIVED",
          skipped: "unmapped_page_or_form",
          processed: 0,
        });
      }

      return jsonResponse({
        status: "EVENT_RECEIVED",
        processed: processedCount,
        ...(skippedReasons.length > 0 ? { skipped_reasons: skippedReasons } : {}),
      });
    } catch (err: any) {
      console.error("[Meta Webhook] Processing error:", err);
      return jsonResponse({ error: err?.message || "Internal server error" }, 500);
    }
  }

  return jsonResponse({ error: "Method not allowed" }, 405);
});
