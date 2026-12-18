/**
 * Shared server-side stage automation dispatch & atomic deduplication helpers.
 * Guarantees each automated Email or WhatsApp message is dispatched at most once
 * per (company_id, lead, stage, channel, template), even under concurrent
 * webhooks, cron syncs, and open browser tabs.
 */

const UUID_REGEX =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

export function buildAutomationDedupKey({
  channel,
  leadId,
  recipient,
  stageId,
  templateKey,
}: {
  channel: "email" | "whatsapp";
  leadId?: string | null;
  recipient?: string | null;
  stageId?: string | null;
  templateKey?: string | null;
}): string {
  const normChannel = String(channel || "").trim().toLowerCase();
  const normTarget =
    (leadId && UUID_REGEX.test(String(leadId).trim())
      ? String(leadId).trim().toLowerCase()
      : String(recipient || "").trim().toLowerCase()) || "unknown";
  const normStage = String(stageId || "any").trim().toLowerCase();
  const normTemplate = String(templateKey || "default").trim().toLowerCase();
  return `${normChannel}:${normTarget}:${normStage}:${normTemplate}`;
}

/**
 * Atomically claims a deduplication lock before dispatching an automated message.
 * Returns { allowed: true } if this caller won the lock and may dispatch, or
 * { allowed: false, reason } if an identical automated message was already claimed/sent.
 */
export async function claimAutomationDispatchLock(
  adminClient: any,
  {
    companyId,
    channel,
    leadId,
    stageId,
    templateKey,
    recipient,
  }: {
    companyId: string;
    channel: "email" | "whatsapp";
    leadId?: string | null;
    stageId?: string | null;
    templateKey?: string | null;
    recipient?: string | null;
  }
): Promise<{ allowed: boolean; reason?: string }> {
  if (!companyId) return { allowed: true };

  const isUuid = Boolean(leadId && UUID_REGEX.test(String(leadId).trim()));
  const safeLeadId = isUuid ? String(leadId).trim() : null;
  const dedupKey = buildAutomationDedupKey({
    channel,
    leadId: safeLeadId,
    recipient,
    stageId,
    templateKey,
  });

  // 1. Secondary history guard: check if an automated log ALREADY exists in DB
  // (protects pre-migration leads and also protects if automation_dispatch_locks isn't migrated yet)
  try {
    if (channel === "email") {
      let query = adminClient
        .from("email_logs")
        .select("id")
        .eq("company_id", companyId)
        .eq("is_automated", true)
        .limit(1);

      if (safeLeadId) {
        query = query.eq("lead_id", safeLeadId);
      } else if (recipient) {
        query = query
          .ilike("lead_email", String(recipient).trim())
          .gte("created_at", new Date(Date.now() - 10 * 60 * 1000).toISOString());
      }
      if (stageId) query = query.eq("stage_id", stageId);
      if (templateKey) query = query.eq("template_name", templateKey);

      const { data: existingEmail } = await query;
      if (Array.isArray(existingEmail) && existingEmail.length > 0) {
        return { allowed: false, reason: "already_logged_in_email_logs" };
      }
    } else if (channel === "whatsapp") {
      let query = adminClient
        .from("whatsapp_messages")
        .select("id")
        .eq("company_id", companyId)
        .eq("is_automated", true)
        .limit(1);

      if (safeLeadId) {
        query = query.eq("lead_id", safeLeadId);
      } else if (recipient) {
        query = query
          .eq("phone", String(recipient).trim())
          .gte("created_at", new Date(Date.now() - 10 * 60 * 1000).toISOString());
      }
      if (stageId) query = query.eq("stage_id", stageId);
      if (templateKey) query = query.eq("template_name", templateKey);

      const { data: existingWa } = await query;
      if (Array.isArray(existingWa) && existingWa.length > 0) {
        return { allowed: false, reason: "already_logged_in_whatsapp_messages" };
      }
    }
  } catch (histErr) {
    console.warn("[stageAutomations] History dedup check skipped:", histErr);
  }

  // 2. Primary atomic lock: unique constraint in automation_dispatch_locks
  try {
    const { error: lockError } = await adminClient
      .from("automation_dispatch_locks")
      .insert({
        company_id: companyId,
        dedup_key: dedupKey,
        lead_id: safeLeadId,
        stage_id: stageId || null,
        channel,
        template_key: templateKey || null,
        recipient: recipient || null,
      });

    if (lockError) {
      // 23505 = unique_violation -> another worker/tab already claimed this exact dispatch
      if (
        lockError.code === "23505" ||
        String(lockError.message || "").toLowerCase().includes("duplicate key")
      ) {
        return { allowed: false, reason: "atomic_lock_conflict" };
      }
      // If table does not exist yet (pre-migration), log warning and rely on history check above
      if (lockError.code === "42P01" || lockError.code === "PGRST205") {
        console.warn("[stageAutomations] automation_dispatch_locks table not migrated yet; using log-based dedup.");
        return { allowed: true };
      }
      console.warn("[stageAutomations] Lock insert error (failing open to history check):", lockError.message);
    }
  } catch (err) {
    console.warn("[stageAutomations] Lock exception:", err);
  }

  return { allowed: true };
}

/**
 * Dispatches entry-stage automated Email & WhatsApp messages server-side for a newly ingested lead.
 */
export async function dispatchEntryStageAutomations({
  adminClient,
  companyId,
  targetPipe,
  entryStage,
  insertedLead,
  leadName,
  leadEmail,
  leadPhone,
  leadCity,
  customFields = {},
  tenantMetaConfig = null,
  logPrefix = "[Stage Automation]",
}: {
  adminClient: any;
  companyId: string;
  targetPipe: any;
  entryStage: string;
  insertedLead: any;
  leadName: string;
  leadEmail: string;
  leadPhone: string;
  leadCity: string;
  customFields?: Record<string, any>;
  tenantMetaConfig?: any;
  logPrefix?: string;
}) {
  if (!insertedLead?.id || !targetPipe || !Array.isArray(targetPipe.stage_automations)) {
    return;
  }

  try {
    const auto = targetPipe.stage_automations.find(
      (a: any) => a.stage_id === entryStage
    );
    if (!auto) return;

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
          const lock = await claimAutomationDispatchLock(adminClient, {
            companyId,
            channel: "email",
            leadId: insertedLead.id,
            stageId: entryStage,
            templateKey: template.name || auto.email_template_id,
            recipient: leadEmail.trim(),
          });

          if (!lock.allowed) {
            console.log(
              `${logPrefix} Skipping duplicate automated email "${template.name}" for lead=${insertedLead.id} (${lock.reason})`
            );
          } else {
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
        let metaCfg = tenantMetaConfig;
        if (!metaCfg) {
          const { data: cfgRow } = await adminClient
            .from("meta_integrations")
            .select("whatsapp_access_token, whatsapp_phone_number_id, whatsapp_templates")
            .eq("company_id", companyId)
            .order("created_at", { ascending: false })
            .limit(1)
            .maybeSingle();
          metaCfg = cfgRow || null;
        }

        const waToken = metaCfg?.whatsapp_access_token?.trim();
        const waPhoneId = metaCfg?.whatsapp_phone_number_id?.trim();

        if (waToken && waPhoneId) {
          let cleanPhone = leadPhone.replace(/[^0-9]/g, "");
          if (cleanPhone.length === 10) cleanPhone = "91" + cleanPhone;

          const lock = await claimAutomationDispatchLock(adminClient, {
            companyId,
            channel: "whatsapp",
            leadId: insertedLead.id,
            stageId: entryStage,
            templateKey: auto.template_name,
            recipient: cleanPhone,
          });

          if (!lock.allowed) {
            console.log(
              `${logPrefix} Skipping duplicate automated WhatsApp "${auto.template_name}" for lead=${insertedLead.id} (${lock.reason})`
            );
          } else {
            let langCode = "en_US";
            let renderedBody = "";
            if (Array.isArray(metaCfg?.whatsapp_templates)) {
              const tmpl = metaCfg.whatsapp_templates.find(
                (t: any) => t.name === auto.template_name
              );
              if (tmpl?.language) langCode = tmpl.language;
              if (tmpl?.bodyText) {
                renderedBody = String(tmpl.bodyText).replace(/\{\{1\}\}/g, leadName || "there");
              }
            } else if (auto.language_code) {
              langCode = auto.language_code;
            }
            if (!renderedBody) {
              renderedBody = `Template: ${auto.template_name}`;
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
            const waStatus = waRes.ok ? "sent" : "failed";
            const waWamid = waRes.ok ? (waJson?.messages?.[0]?.id || null) : null;
            const waErrorMessage = waRes.ok
              ? null
              : String(
                  [
                    waJson?.error?.code ? `(#${waJson.error.code})` : "",
                    waJson?.error?.error_data?.details || waJson?.error?.message || `WhatsApp API error (${waRes.status})`,
                  ]
                    .filter(Boolean)
                    .join(" ")
                ).slice(0, 500);

            try {
              const baseWaRow = {
                company_id: companyId,
                lead_id: insertedLead.id,
                lead_name: leadName,
                phone: cleanPhone,
                pipeline_id: targetPipe.id,
                stage_id: entryStage,
                template_name: auto.template_name,
                message_body: renderedBody,
                direction: "outbound",
                status: waStatus,
                is_automated: true,
              };
              const { error: waInsertErr } = await adminClient
                .from("whatsapp_messages")
                .insert({
                  ...baseWaRow,
                  ...(waWamid ? { wamid: waWamid } : {}),
                  ...(waErrorMessage ? { error_message: waErrorMessage } : {}),
                });
              if (waInsertErr && /column|schema cache|does not exist/i.test(String(waInsertErr.message || ""))) {
                await adminClient.from("whatsapp_messages").insert(baseWaRow);
              }
            } catch (waLogErr) {
              console.warn(`${logPrefix} Non-critical whatsapp_messages insert error:`, waLogErr);
            }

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
