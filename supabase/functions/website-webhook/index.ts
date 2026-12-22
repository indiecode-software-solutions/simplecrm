import { corsHeaders, createServiceClients, jsonResponse } from "../_shared/authBridge.ts";
import { isCompanySubscriptionActive } from "../_shared/billing.ts";
import {
  findExistingLeadByContact,
  notifyExistingOwnerOnResubmission,
  resolveActiveCompanyOwner,
} from "../_shared/leadDeduplication.ts";
import { resolveCompanyLeadAssignee } from "../_shared/leadDistribution.ts";
import { resolveWebhookPayloadFields } from "../_shared/leadFieldParser.ts";
import { dispatchEntryStageAutomations } from "../_shared/stageAutomations.ts";

Deno.serve(async (req) => {
  // 1. Handle CORS preflight
  if (req.method === "OPTIONS") {
    return new Response("ok", { headers: corsHeaders });
  }

  // 2. Health check endpoint (GET)
  if (req.method === "GET") {
    return jsonResponse({
      status: "active",
      service: "simplecrm Website Form Webhook",
      timestamp: new Date().toISOString(),
    });
  }

  // 3. Handle Form Submission (POST)
  if (req.method === "POST") {
    try {
      const url = new URL(req.url);
      let formId = url.searchParams.get("form_id") || url.searchParams.get("id");

      let payload: Record<string, any> = {};
      const contentType = req.headers.get("content-type") || "";

      if (contentType.includes("application/json")) {
        try {
          payload = await req.json();
        } catch {
          payload = {};
        }
      } else if (
        contentType.includes("application/x-www-form-urlencoded") ||
        contentType.includes("multipart/form-data")
      ) {
        try {
          const formData = await req.formData();
          for (const [key, val] of formData.entries()) {
            payload[key] = val;
          }
        } catch {
          payload = {};
        }
      } else {
        try {
          const text = await req.text();
          payload = JSON.parse(text);
        } catch {
          payload = {};
        }
      }

      if (!formId && payload.form_id) {
        formId = String(payload.form_id);
      }

      const trackingId = String(
        payload.tracking_id || payload.pixel_id || url.searchParams.get("pid") || ""
      ).trim();
      const formKey = String(payload.form_key || "").trim();

      if (!formId && !(trackingId && formKey)) {
        return jsonResponse({ error: "Missing required 'form_id' or pixel 'tracking_id' + 'form_key'." }, 400);
      }

      // Server-side security guard: never auto-register or ingest auth/login/password forms as leads
      const isPasswordKey = (k: string) =>
        /password|passcode|current[-_]?password|new[-_]?password|confirm[-_]?password/i.test(k);
      const hasPasswordPayload = (() => {
        const containers = [payload, payload.custom_fields, payload.fields, payload.data];
        for (const obj of containers) {
          if (obj && typeof obj === "object" && !Array.isArray(obj)) {
            if (Object.keys(obj).some((k) => isPasswordKey(k))) return true;
          }
        }
        if (Array.isArray(payload.detected_fields)) {
          if (payload.detected_fields.some((f: any) => isPasswordKey(String(f?.name || f?.key || f?.label || f || "")))) {
            return true;
          }
        }
        return false;
      })();
      const formHintText = [payload.form_name, payload.form_label, formKey].filter(Boolean).join(" ");
      const pageUrlText = String(payload.page_url || payload.url || payload.source_url || "");
      const isAuthFormHint = /\b(log\s*in|login|sign\s*in|signin|forgot\s*password|reset\s*password|master\s*sign\s*in|master\s*login|2fa|two[-_]?factor)\b/i.test(formHintText);
      const isAuthPageUrl = /\/(login|signin|sign-in|auth|reset-password|forgot-password|master)(\/|$|\?|#)/i.test(pageUrlText);

      if (hasPasswordPayload || isAuthFormHint || isAuthPageUrl) {
        return jsonResponse({
          success: true,
          skipped: true,
          reason: "Auth/password forms are never ingested as leads.",
        }, 200);
      }

      const { adminClient } = createServiceClients();

      let connectedForm: Record<string, any> | null = null;

      if (formId) {
        const { data, error: formError } = await adminClient
          .from("connected_forms")
          .select("*")
          .eq("form_id", String(formId))
          .maybeSingle();
        if (!formError && data) connectedForm = data;
      }

      // Pixel-based lookup / auto-registration using tracking_id + form_key
      if (!connectedForm && trackingId && formKey) {
        let resolvedCompanyId: string | null = null;
        const { data: compByPixel } = await adminClient
          .from("companies")
          .select("id")
          .eq("pixel_id", trackingId)
          .maybeSingle();

        if (compByPixel?.id) {
          resolvedCompanyId = compByPixel.id;
        } else if (/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(trackingId)) {
          resolvedCompanyId = trackingId;
        } else if (trackingId.startsWith("px_")) {
          const cleaned = trackingId.replace(/^px_/, "");
          if (/^[0-9a-f]{32}$/i.test(cleaned)) {
            resolvedCompanyId = `${cleaned.slice(0, 8)}-${cleaned.slice(8, 12)}-${cleaned.slice(12, 16)}-${cleaned.slice(16, 20)}-${cleaned.slice(20)}`;
          } else if (/^[0-9a-f]{12,31}$/i.test(cleaned)) {
            const { data: allComps } = await adminClient.from("companies").select("id");
            const matched = (allComps || []).find((c: any) =>
              String(c.id || "").replace(/-/g, "").toLowerCase().startsWith(cleaned.toLowerCase())
            );
            if (matched?.id) resolvedCompanyId = matched.id;
          }
        }

        if (resolvedCompanyId) {
          const domainPrefix = String(payload.site_domain || "").trim();
          const scopedKey = domainPrefix && !formKey.startsWith(domainPrefix) ? `${domainPrefix}:${formKey}` : formKey;
          const { data: existingPixelForm } = await adminClient
            .from("connected_forms")
            .select("*")
            .eq("company_id", resolvedCompanyId)
            .in("form_id", [scopedKey, formKey])
            .maybeSingle();

          if (existingPixelForm) {
            connectedForm = existingPixelForm;
          } else {
            // Auto-register newly submitted form into workspace's primary pipeline
            const { data: firstPipeline } = await adminClient
              .from("pipelines")
              .select("id")
              .eq("company_id", resolvedCompanyId)
              .order("created_at", { ascending: true })
              .limit(1)
              .maybeSingle();

            const nowIso = new Date().toISOString();
            const { data: createdForm } = await adminClient
              .from("connected_forms")
              .insert([{
                company_id: resolvedCompanyId,
                form_id: scopedKey,
                form_name: String(payload.form_name || formKey).slice(0, 120),
                source: "website",
                pipeline_id: firstPipeline?.id || null,
                entry_stage_id: "new",
                allocation_mode: "inherit_global",
                is_active: true,
                created_at: nowIso,
                updated_at: nowIso,
              }])
              .select("*")
              .maybeSingle();

            if (createdForm) {
              connectedForm = createdForm;
              formId = createdForm.form_id;
            }
          }
        }
      }

      if (!connectedForm) {
        console.warn(`[Website Webhook] Form not found for form_id: ${formId || formKey}`);
        return jsonResponse(
          { error: `Website form '${formId || formKey}' is not registered in simplecrm.` },
          404
        );
      }

      if (connectedForm.is_active === false) {
        return jsonResponse(
          { success: true, skipped: true, reason: `Website form '${connectedForm.form_name}' is paused.` },
          200
        );
      }

      const companyId = connectedForm.company_id ? String(connectedForm.company_id) : null;
      if (!companyId) {
        console.error(`[Website Webhook] Form ${formId} has null company_id; rejecting ingest.`);
        return jsonResponse({ error: "Website form is missing workspace assignment." }, 400);
      }

      // Extract domain from payload, origin, or referer
      let siteDomain = String(payload.site_domain || "").trim();
      if (!siteDomain) {
        const originHeader = req.headers.get("origin") || req.headers.get("referer");
        if (originHeader) {
          try {
            siteDomain = new URL(originHeader).hostname;
          } catch {
            siteDomain = "";
          }
        }
      }

      // Track connected domain scoped strictly to connectedForm.id + company_id
      if (siteDomain) {
        const existingList =
          Array.isArray(connectedForm.connected_sites) && connectedForm.connected_sites.length > 0
            ? connectedForm.connected_sites
            : Array.isArray(connectedForm.tags)
              ? connectedForm.tags
              : [];

        if (!existingList.includes(siteDomain)) {
          const updatedSites = [...existingList, siteDomain];
          try {
            const { error: updErr } = await adminClient
              .from("connected_forms")
              .update({ connected_sites: updatedSites, tags: updatedSites })
              .eq("id", connectedForm.id)
              .eq("company_id", companyId);

            if (updErr) {
              await adminClient
                .from("connected_forms")
                .update({ tags: updatedSites })
                .eq("id", connectedForm.id)
                .eq("company_id", companyId);
            }
          } catch {
            await adminClient
              .from("connected_forms")
              .update({ tags: updatedSites })
              .eq("id", connectedForm.id)
              .eq("company_id", companyId);
          }
        }
      }

      // Handle presence verification ping
      const isPing =
        url.searchParams.get("ping") === "true" ||
        payload.ping === true ||
        payload.action === "ping";
      if (isPing) {
        return jsonResponse({
          success: true,
          status: "connected",
          domain: siteDomain || "verified",
          form_name: connectedForm.form_name,
        });
      }

      // Verify company subscription is eligible for lead ingestion
      const { data: company } = await adminClient
        .from("companies")
        .select("id, subscription_status, trial_ends_at, is_billing_exempt")
        .eq("id", companyId)
        .maybeSingle();

      if (!isCompanySubscriptionActive(company, { allowPastDue: true })) {
        console.warn(`[Website Webhook] Rejected submission for inactive company ${companyId}`);
        return jsonResponse({ error: "Workspace subscription is inactive." }, 403);
      }

      // Check if Form is linked to a Pipeline belonging to the same company, or fallback to default
      let targetPipelineId = connectedForm.pipeline_id;
      if (!targetPipelineId) {
        // Fallback: look up workspace's default or primary pipeline
        const { data: defaultPipe } = await adminClient
          .from("pipelines")
          .select("id")
          .eq("company_id", companyId)
          .order("is_default", { ascending: false })
          .limit(1)
          .maybeSingle();

        if (defaultPipe?.id) {
          targetPipelineId = defaultPipe.id;
          try {
            await adminClient
              .from("connected_forms")
              .update({ pipeline_id: targetPipelineId })
              .eq("id", connectedForm.id)
              .eq("company_id", companyId);
          } catch {
            // non-fatal auto-heal
          }
        }
      }

      if (!targetPipelineId) {
        console.warn(
          `[Website Webhook] Form "${connectedForm.form_name}" (ID: ${formId}) has no assigned pipeline and no workspace pipeline exists.`
        );
        return jsonResponse(
          {
            error: `Form '${connectedForm.form_name}' is not attached to any pipeline. Please create a pipeline first.`,
          },
          400
        );
      }

      let { data: scopedPipeline } = await adminClient
        .from("pipelines")
        .select("id, stages, stage_automations, pipeline_fields")
        .eq("id", targetPipelineId)
        .eq("company_id", companyId)
        .maybeSingle();

      if (!scopedPipeline) {
        // Fallback if pipeline was deleted
        const { data: fallbackPipe } = await adminClient
          .from("pipelines")
          .select("id, stages, stage_automations, pipeline_fields")
          .eq("company_id", companyId)
          .order("is_default", { ascending: false })
          .limit(1)
          .maybeSingle();

        if (fallbackPipe?.id) {
          targetPipelineId = fallbackPipe.id;
          scopedPipeline = fallbackPipe;
        } else {
          return jsonResponse(
            { error: "Form is linked to an invalid pipeline." },
            400
          );
        }
      }

      const entryStage = connectedForm.entry_stage_id || "new";

      const ignoredKeys = new Set([
        "notes",
        "form_id", "formid", "form_key", "form_name", "tracking_id", "pixel_id",
        "pipeline_id", "site_domain", "page_url", "ping", "action",
      ]);

      const parsedWebhook = resolveWebhookPayloadFields(payload, {
        pipelineFields: Array.isArray(scopedPipeline?.pipeline_fields) ? scopedPipeline.pipeline_fields : null,
        ignoredKeys,
      });

      const finalName = parsedWebhook.name || "Website Lead";
      const finalPhone = parsedWebhook.phone || "";
      const finalEmail = parsedWebhook.email || "";
      const finalCity = parsedWebhook.city || "";
      const finalNotes = parsedWebhook.notes || "";
      const customFields: Record<string, any> = {
        ...parsedWebhook.customFields,
        source: payload.utm_source
          ? String(payload.utm_source).trim()
          : (siteDomain || "Website"),
      };
      if (siteDomain) {
        customFields.site_domain = siteDomain;
      }

      const now = new Date();
      const nowIso = now.toISOString();
      const dateStr = `${String(now.getDate()).padStart(2, "0")}/${String(now.getMonth() + 1).padStart(2, "0")}/${now.getFullYear()}`;
      const timeStr = now.toLocaleTimeString("en-IN", { hour: "2-digit", minute: "2-digit", hour12: true });

      // Company-scoped contact deduplication & cross-pipeline sticky owner (fail-open).
      // Runs BEFORE resolveCompanyLeadAssignee so duplicates never consume round-robin slots.
      const contactLookup = await findExistingLeadByContact({
        adminClient,
        companyId,
        email: finalEmail,
        phone: finalPhone,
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
        const submissionCount = (Number(prevCustom.submission_count) || 1) + 1;

        const newSubmissionRecord = {
          timestamp: nowIso,
          source: "website",
          form_id: connectedForm.form_id || String(formId),
          form_name: connectedForm.form_name || "Website Form",
          site_domain: siteDomain || null,
          notes: finalNotes || null,
          utm_source: customFields.utm_source || null,
          utm_medium: customFields.utm_medium || null,
          utm_campaign: customFields.utm_campaign || null,
          utm_content: customFields.utm_content || null,
          utm_term: customFields.utm_term || null,
        };

        // Preserve existing rep-edited fields; only fill blank keys + update submission metadata
        const mergedCustomFields: Record<string, any> = { ...prevCustom };
        for (const [k, v] of Object.entries(customFields)) {
          if (
            mergedCustomFields[k] === undefined ||
            mergedCustomFields[k] === null ||
            String(mergedCustomFields[k]).trim() === ""
          ) {
            mergedCustomFields[k] = v;
          }
        }
        mergedCustomFields.submission_count = submissionCount;
        mergedCustomFields.last_submitted_at = nowIso;
        mergedCustomFields.submissions_history = [...prevHistory, newSubmissionRecord].slice(-25);

        const updatePayload: Record<string, any> = {
          custom_fields: mergedCustomFields,
        };

        // Fill only missing core fields — preserve original created_at, date, stage, assigned_to, and rep-edited data
        if (!String(existingLead.name || "").trim() && finalName) updatePayload.name = finalName;
        if (!String(existingLead.email || "").trim() && finalEmail) updatePayload.email = finalEmail;
        if (!String(existingLead.phone || "").trim() && finalPhone) updatePayload.phone = finalPhone;
        if (!String(existingLead.city || "").trim() && finalCity) updatePayload.city = finalCity;

        if (finalNotes) {
          updatePayload.notes = existingLead.notes
            ? `${existingLead.notes}\n[${dateStr} ${timeStr} Re-submission]: ${finalNotes}`
            : finalNotes;
        }

        const { error: updateError } = await adminClient
          .from("leads")
          .update(updatePayload)
          .eq("id", existingLead.id)
          .eq("company_id", companyId);

        if (updateError) {
          console.error("[Website Webhook] Failed to update duplicate lead:", updateError);
          return jsonResponse({ error: "Failed to update lead: " + updateError.message }, 500);
        }

        // Record activity log for the lead timeline
        try {
          await adminClient.from("lead_activities").insert({
            company_id: companyId,
            lead_id: existingLead.id,
            lead_name: existingLead.name || finalName || "Website Lead",
            type: "form_resubmitted",
            details: `Re-submitted website form "${connectedForm.form_name || "Website Form"}" (#${submissionCount})${siteDomain ? " on " + siteDomain : ""}${finalNotes ? ": " + finalNotes : ""}`,
            user_name: "Website Form Interceptor",
          });
        } catch (actErr) {
          console.warn("[Website Webhook] Non-critical activity log error:", actErr);
        }

        await notifyExistingOwnerOnResubmission({
          adminClient,
          companyId,
          existingLead,
          activeUsers: contactLookup.activeUsers,
          formName: connectedForm.form_name || "Website Form",
          sourceLabel: "Website Form",
          dedupKeySuffix: `web:${existingLead.id}:${submissionCount}`,
          logPrefix: "[Website Webhook]",
        });

        console.log(
          `[Website Webhook] Consolidated duplicate submission into lead ${existingLead.id} for company=${companyId} ("${existingLead.name || finalName}", submissions=${submissionCount})`
        );

        return jsonResponse({
          success: true,
          message: "Existing lead updated with new form submission.",
          lead_id: existingLead.id,
          is_duplicate: true,
        });
      }

      // Resolve Assignee scoped to companyId:
      // Option A (Sticky Owner across pipelines) -> skip round-robin when an active owner exists on another pipeline
      const stickyOwner = contactLookup.crossPipelineMatch
        ? resolveActiveCompanyOwner(contactLookup.crossPipelineMatch.assigned_to, contactLookup.activeUsers)
        : null;
      const stickyOwnerName = stickyOwner ? String(stickyOwner.name || stickyOwner.email || "").trim() : "";

      let assignedTo: string;
      if (stickyOwnerName && contactLookup.crossPipelineMatch) {
        assignedTo = stickyOwnerName;
        customFields.sticky_owner_from_lead_id = String(contactLookup.crossPipelineMatch.id);
        console.log(
          `[Website Webhook] Sticky owner matched across pipelines: assigning new lead in pipeline=${targetPipelineId} to "${assignedTo}" (existing lead=${contactLookup.crossPipelineMatch.id})`
        );
      } else {
        assignedTo = await resolveCompanyLeadAssignee({
          adminClient,
          companyId,
          connectedForm,
          pipelineId: targetPipelineId,
          logPrefix: "[Website Webhook]",
        });
      }

      // NEW LEAD INSERTION
      const leadPayload = {
        company_id: companyId,
        name: finalName,
        phone: finalPhone,
        email: finalEmail,
        city: finalCity,
        stage: entryStage,
        pipeline_id: targetPipelineId,
        assigned_to: assignedTo,
        form_id: connectedForm.form_id || String(formId),
        form_name: connectedForm.form_name || "Website Form",
        notes: finalNotes,
        custom_fields: {
          ...customFields,
          submission_count: 1,
          last_submitted_at: nowIso,
          submissions_history: [
            {
              timestamp: nowIso,
              form_id: connectedForm.form_id || String(formId),
              form_name: connectedForm.form_name || "Website Form",
              site_domain: siteDomain || null,
              notes: finalNotes || null,
              utm_source: customFields.utm_source || null,
              utm_medium: customFields.utm_medium || null,
              utm_campaign: customFields.utm_campaign || null,
              utm_content: customFields.utm_content || null,
              utm_term: customFields.utm_term || null,
            },
          ],
        },
        date: dateStr,
        created_at: nowIso,
      };

      const { data: insertedLead, error: insertError } = await adminClient
        .from("leads")
        .insert([leadPayload])
        .select()
        .single();

      if (insertError) {
        console.error("[Website Webhook] Failed to insert lead:", insertError);
        return jsonResponse({ error: "Failed to store lead: " + insertError.message }, 500);
      }

      console.log(
        `[Website Webhook] Created lead ${insertedLead.id} for company=${companyId} ("${finalName}") -> Pipeline ${targetPipelineId}`
      );

      if (stickyOwnerName && contactLookup.crossPipelineMatch && insertedLead?.id) {
        try {
          await adminClient.from("lead_activities").insert({
            company_id: companyId,
            lead_id: insertedLead.id,
            lead_name: finalName,
            type: "assignment",
            assigned_to: assignedTo,
            details: `Assigned to ${assignedTo} automatically because this contact already has a lead in another pipeline`,
            user_name: "Sticky Owner Rule",
          });
        } catch (actErr: any) {
          console.warn("[Website Webhook] Sticky owner activity log warning:", actErr?.message || actErr);
        }
      }

      // Dispatch entry-stage automations once server-side (with atomic dedup lock)
      await dispatchEntryStageAutomations({
        adminClient,
        companyId,
        targetPipe: scopedPipeline,
        entryStage,
        insertedLead,
        leadName: finalName,
        leadEmail: finalEmail,
        leadPhone: finalPhone,
        leadCity: finalCity,
        customFields,
        logPrefix: "[Website Webhook]",
      });

      return jsonResponse({
        success: true,
        message: "Lead received and saved successfully.",
        lead_id: insertedLead.id,
      });
    } catch (err: any) {
      console.error("[Website Webhook] Uncaught error:", err);
      return jsonResponse(
        { error: "Internal server error: " + (err?.message || String(err)) },
        500
      );
    }
  }

  return jsonResponse({ error: "Method not allowed" }, 405);
});
