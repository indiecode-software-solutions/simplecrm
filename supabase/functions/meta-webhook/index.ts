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
import { resolveCompanyLeadAssignee } from "../_shared/leadDistribution.ts";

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
  let leadName = "Meta Lead";
  let leadEmail: string | null = null;
  let leadPhone: string | null = null;
  let leadCity: string | null = null;
  let formName = connectedForm?.form_name || "Instant Form";
  let campaignName = "";
  let campaignId = "";
  const customFields: Record<string, string> = {};

  if (leadData) {
    if (Array.isArray(leadData.field_data)) {
      let firstName = "";
      let lastName = "";

      for (const field of leadData.field_data) {
        const rawName = field.name || "";
        const name = rawName.toLowerCase();
        const val = field.values?.[0] || "";

        if (name === "full_name") {
          leadName = val || leadName;
        } else if (name === "first_name") {
          firstName = val || "";
        } else if (name === "last_name") {
          lastName = val || "";
        } else if (name === "email") {
          leadEmail = val || null;
        } else if (name === "phone_number" || name === "phone") {
          leadPhone = val || null;
        } else if (name === "city") {
          leadCity = val || null;
          customFields["City"] = val;
        } else {
          const cleanLabel = rawName.replace(/_/g, " ").replace(/\?$/, "?").trim();
          const formattedLabel = cleanLabel.charAt(0).toUpperCase() + cleanLabel.slice(1);
          customFields[formattedLabel] = val;
        }
      }

      if (leadName === "Meta Lead" && (firstName || lastName)) {
        leadName = `${firstName} ${lastName}`.trim();
      }
    }

    if (leadData.campaign_name) {
      campaignName = String(leadData.campaign_name).trim();
      customFields["Campaign Name"] = campaignName;
      customFields["utm_campaign"] = campaignName;
    }
    if (leadData.campaign_id) {
      campaignId = String(leadData.campaign_id).trim();
      customFields["Campaign ID"] = campaignId;
    }
    if (leadData.adset_name) customFields["Ad Set"] = String(leadData.adset_name).trim();
    if (leadData.ad_name) customFields["Ad Name"] = String(leadData.ad_name).trim();

    if (!connectedForm?.form_name && formId && effectiveToken) {
      try {
        const formRes = await fetch(
          `https://graph.facebook.com/v20.0/${encodeURIComponent(formId)}?fields=name&access_token=${encodeURIComponent(effectiveToken)}`
        );
        const formJson = await formRes.json();
        if (formJson?.name) formName = formJson.name;
      } catch {}
    }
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
    .select("id, stages, stage_automations")
    .eq("id", targetPipelineId)
    .eq("company_id", companyId)
    .limit(1)
    .maybeSingle();

  if (!targetPipe) {
    console.warn(`${logPrefix} Pipeline ${targetPipelineId} not found for company=${companyId}`);
    return { inserted: false, skippedReason: "unmapped_pipeline" };
  }

  if (Array.isArray(targetPipe.stages) && targetPipe.stages.length > 0) {
    const hasEntryStage = targetPipe.stages.some((s: any) => s.id === entryStage);
    if (!hasEntryStage) entryStage = targetPipe.stages[0].id;
  }

  const assignedTo = await resolveCompanyLeadAssignee({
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

  const createdDt = parseMetaCreatedTime(leadData?.created_time) || new Date();
  const formattedDate = `${String(createdDt.getDate()).padStart(2, "0")}/${String(createdDt.getMonth() + 1).padStart(2, "0")}/${createdDt.getFullYear()}`;

  const insertPayload: Record<string, any> = {
    company_id: companyId,
    name: leadName,
    phone: leadPhone,
    email: leadEmail,
    city: leadCity,
    form_id: formId || null,
    form_name: formName,
    pipeline_id: targetPipelineId,
    stage: entryStage,
    assigned_to: assignedTo,
    leadgen_id: leadgenId || null,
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
    console.error(`${logPrefix} Failed to insert lead:`, insertError);
    return { inserted: false, skippedReason: "insert_error" };
  }

  console.log(
    `${logPrefix} Saved lead ${insertedLead?.id} for company=${companyId} -> Pipeline ${targetPipelineId} (Stage: ${entryStage}, Assigned: ${assignedTo})`
  );

  // Stage Automations (scoped strictly to companyId)
  if (allowAutomations && insertedLead?.id && Array.isArray(targetPipe.stage_automations)) {
    try {
      const auto = targetPipe.stage_automations.find(
        (a: any) => a.stage_id === entryStage
      );
      const stageObj = (targetPipe.stages || []).find((s: any) => s.id === entryStage);
      const stageName = stageObj?.label || entryStage;

      // 1. Automated Email Dispatch (tenant Resend credentials only)
      if (auto?.email_active && auto.email_template_id && leadEmail) {
        try {
          const { data: emailSettings } = await adminClient
            .from("email_settings")
            .select("api_key, from_name, from_email, reply_to, is_connected")
            .eq("company_id", companyId)
            .order("created_at", { ascending: false })
            .limit(1)
            .maybeSingle();

          const { data: template } = await adminClient
            .from("email_templates")
            .select("id, name, subject, body_html")
            .eq("id", auto.email_template_id)
            .eq("company_id", companyId)
            .limit(1)
            .maybeSingle();

          if (emailSettings?.is_connected !== false && emailSettings?.api_key && template) {
            let finalSubject = template.subject || "Welcome";
            let finalHtml = template.body_html || "";

            const mergeVars: Record<string, string> = {
              "{{name}}": leadName || "",
              "{{company}}": customFields["Company"] || leadCity || "",
              "{{phone}}": leadPhone || "",
              "{{stage}}": stageName,
            };

            for (const [k, v] of Object.entries(mergeVars)) {
              finalSubject = finalSubject.replaceAll(k, v);
              finalHtml = finalHtml.replaceAll(k, v);
            }

            const senderFrom = `${emailSettings.from_name || "simplecrm"} <${emailSettings.from_email || "onboarding@resend.dev"}>`;
            const resendRes = await fetch("https://api.resend.com/emails", {
              method: "POST",
              headers: {
                Authorization: `Bearer ${emailSettings.api_key.trim()}`,
                "Content-Type": "application/json",
              },
              body: JSON.stringify({
                from: senderFrom,
                to: [leadEmail.trim()],
                reply_to: emailSettings.reply_to?.trim() || undefined,
                subject: finalSubject,
                html: finalHtml,
              }),
            });

            const resendJson = await resendRes.json().catch(() => ({}));
            const emailStatus = resendRes.ok ? "sent" : "failed";

            await adminClient.from("email_logs").insert({
              company_id: companyId,
              lead_id: insertedLead.id,
              lead_name: leadName,
              lead_email: leadEmail,
              pipeline_id: targetPipe.id,
              stage_id: entryStage,
              template_name: template.name,
              subject: finalSubject,
              body: finalHtml,
              status: emailStatus,
              error_message: resendRes.ok ? null : resendJson?.message || "Resend error",
              is_automated: true,
            });

            await adminClient.from("lead_activities").insert({
              company_id: companyId,
              lead_id: insertedLead.id,
              lead_name: leadName,
              type: "email_sent",
              to_stage: entryStage,
              details: `Automated Email "${template.name}" sent to ${leadEmail} on entering stage "${stageName}"`,
              user_name: "Automation",
            });
          }
        } catch (emailErr: any) {
          console.error(
            `${logPrefix} Automated email error:`,
            emailErr?.message || emailErr
          );
        }
      }

      // 2. Automated WhatsApp Dispatch (strictly using tenantMetaConfig)
      if (auto?.is_active && auto.template_name && leadPhone) {
        try {
          const waToken = tenantMetaConfig?.whatsapp_access_token?.trim();
          const waPhoneId = tenantMetaConfig?.whatsapp_phone_number_id?.trim();

          if (waToken && waPhoneId) {
            let cleanPhone = leadPhone.replace(/[^0-9]/g, "");
            if (cleanPhone.length === 10) cleanPhone = "91" + cleanPhone;

            let langCode = "en_US";
            if (Array.isArray(tenantMetaConfig?.whatsapp_templates)) {
              const tmpl = tenantMetaConfig.whatsapp_templates.find(
                (t: any) => t.name === auto.template_name
              );
              if (tmpl?.language) langCode = tmpl.language;
            } else if (auto.language_code) {
              langCode = auto.language_code;
            }

            const templatePayload: any = {
              name: auto.template_name,
              language: { code: langCode },
            };

            if (auto.template_name !== "hello_world") {
              templatePayload.components = [
                {
                  type: "body",
                  parameters: [{ type: "text", text: leadName || "there" }],
                },
              ];
            }

            const waRes = await fetch(
              `https://graph.facebook.com/v21.0/${waPhoneId}/messages`,
              {
                method: "POST",
                headers: {
                  Authorization: `Bearer ${waToken}`,
                  "Content-Type": "application/json",
                },
                body: JSON.stringify({
                  messaging_product: "whatsapp",
                  to: cleanPhone,
                  type: "template",
                  template: templatePayload,
                }),
              }
            );

            const waJson = await waRes.json().catch(() => ({}));
            if (waRes.ok) {
              await adminClient.from("lead_activities").insert({
                company_id: companyId,
                lead_id: insertedLead.id,
                lead_name: leadName,
                type: "whatsapp_sent",
                to_stage: entryStage,
                details: `Automated WhatsApp "${auto.template_name}" sent to ${cleanPhone} on entering stage "${stageName}"`,
                user_name: "Automation",
              });
            } else {
              const errMsg =
                waJson?.error?.message || `WhatsApp API error (${waRes.status})`;
              await adminClient.from("lead_activities").insert({
                company_id: companyId,
                lead_id: insertedLead.id,
                lead_name: leadName,
                type: "whatsapp_failed",
                to_stage: entryStage,
                details: `Automated WhatsApp "${auto.template_name}" failed: ${errMsg}`,
                user_name: "Automation",
              });
            }
          }
        } catch (waErr: any) {
          console.error(
            `${logPrefix} Automated WhatsApp error:`,
            waErr?.message || waErr
          );
        }
      }
    } catch (autoErr: any) {
      console.error(
        `${logPrefix} Stage automations error:`,
        autoErr?.message || autoErr
      );
    }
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

  // 2. Incoming Webhook Event (POST)
  if (req.method === "POST") {
    try {
      const rawBody = await req.text();
      let payload: Record<string, any> = {};
      try {
        payload = JSON.parse(rawBody);
      } catch {
        return jsonResponse({ error: "Invalid JSON payload." }, 400);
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
        for (const f of activeForms || []) {
          if (!f?.company_id || !f?.form_id) continue;
          const hasCampaignRules = Array.isArray(f.campaign_rules) && f.campaign_rules.length > 0;
          if (!f.pipeline_id && !hasCampaignRules) continue;
          const cid = String(f.company_id);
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

            const existingSet = new Set(
              (existingRows || []).map((r: any) => String(r.leadgen_id || "").trim())
            );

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

          // Verify X-Hub-Signature-256 whenever header is present
          if (signatureHeader && !platformSignatureValid) {
            const tenantAppSecret = tenantMetaConfig?.app_secret
              ? String(tenantMetaConfig.app_secret).trim()
              : "";
            const tenantSigValid = tenantAppSecret
              ? await verifyMetaSignature(rawBody, signatureHeader, tenantAppSecret)
              : false;
            if (!tenantSigValid) {
              console.warn(`[Meta Webhook] Invalid X-Hub-Signature-256 for company=${companyId}`);
              return jsonResponse({ error: "Invalid webhook signature." }, 403);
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
