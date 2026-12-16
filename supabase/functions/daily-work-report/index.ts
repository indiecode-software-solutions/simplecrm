import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
import {
  getAuthenticatedCrmCaller,
  isCronSecretRequest,
  isServiceRoleRequest
} from "../_shared/authBridge.ts";
import { generateWorkReportPdf } from "./pdfGenerator.ts";
import {
  WORK_REPORT_TYPES,
  buildWorkReportPayload,
  getLocalNowParts,
  getReportTypeMeta
} from "./reportBuilder.ts";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type, x-cron-secret",
  "Access-Control-Allow-Methods": "POST, OPTIONS"
};

const SUPABASE_URL = Deno.env.get("SUPABASE_URL") ?? "";
const SUPABASE_SERVICE_ROLE_KEY = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? "";
const RESEND_API_KEY = Deno.env.get("RESEND_API_KEY") ?? "";

const VALID_REPORT_TYPES = new Set<string>(WORK_REPORT_TYPES.map((t) => t.value));

function jsonResponse(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, "Content-Type": "application/json" }
  });
}

function uint8ToBase64(bytes: Uint8Array): string {
  let binary = "";
  const chunkSize = 0x8000;
  for (let i = 0; i < bytes.length; i += chunkSize) {
    const chunk = bytes.subarray(i, i + chunkSize);
    binary += String.fromCharCode(...chunk);
  }
  return btoa(binary);
}

async function sendReportAttachmentsEmail(params: {
  supabase: ReturnType<typeof createClient>;
  companyId: string;
  toEmail: string;
  subject: string;
  html: string;
  attachments: Array<{ filename: string; content: string }>;
}) {
  const { supabase, companyId, toEmail, subject, html, attachments } = params;

  const { data: emailSettings } = await supabase
    .from("email_settings")
    .select("api_key, from_name, from_email")
    .eq("company_id", companyId)
    .maybeSingle();

  const platformKey = (Deno.env.get("PLATFORM_RESEND_API_KEY") ?? "").trim();
  const apiKey = (emailSettings?.api_key || platformKey || RESEND_API_KEY || "").trim();
  if (!apiKey) {
    throw new Error("Email integration is not configured for this workspace.");
  }

  const fromName = emailSettings?.from_name || Deno.env.get("PLATFORM_RESEND_FROM_NAME")?.trim() || "simplecrm";
  const fromEmail = emailSettings?.from_email || Deno.env.get("PLATFORM_RESEND_FROM_EMAIL")?.trim() || "noreply@mail.capoasis.com";

  const emailRes = await fetch("https://api.resend.com/emails", {
    method: "POST",
    headers: {
      Authorization: `Bearer ${apiKey}`,
      "Content-Type": "application/json"
    },
    body: JSON.stringify({
      from: `${fromName} <${fromEmail}>`,
      to: [toEmail],
      subject,
      html,
      attachments
    })
  });

  if (!emailRes.ok) {
    const errText = await emailRes.text();
    throw new Error(`Email send failed: ${errText}`);
  }
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") {
    return new Response("ok", { headers: corsHeaders });
  }

  try {
    const supabase = createClient(SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY);
    const body = await req.json().catch(() => ({}));
    const action = body?.action || "send_now";

    if (action === "send_now") {
      const userId = body?.userId;
      const pdfBase64 = body?.pdfBase64;
      const filename = body?.filename || "Work-Report.pdf";
      const customSubject = body?.subject || "Work Report";

      if (!userId || !pdfBase64) {
        return jsonResponse({ success: false, error: "userId and pdfBase64 are required" }, 400);
      }

      const isInternal = isCronSecretRequest(req) || (await isServiceRoleRequest(req));
      if (!isInternal) {
        const caller = await getAuthenticatedCrmCaller(req, supabase);
        if (!caller?.crmUser) {
          return jsonResponse({ success: false, error: "Unauthorized" }, 401);
        }
        const isSelf = String(caller.crmUser.id) === String(userId);
        const isSameCompanyAdmin =
          caller.crmUser.role === "admin" && Boolean(caller.crmUser.company_id);
        if (!isSelf && !isSameCompanyAdmin) {
          return jsonResponse({ success: false, error: "Forbidden" }, 403);
        }
      }

      const { data: user, error: userErr } = await supabase
        .from("crm_users")
        .select("id, name, email, company_id")
        .eq("id", userId)
        .single();

      if (userErr || !user?.email) {
        return jsonResponse({ success: false, error: "User or email not found" }, 404);
      }

      await sendReportAttachmentsEmail({
        supabase,
        companyId: user.company_id,
        toEmail: user.email,
        subject: customSubject,
        html: `<div style="font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif; padding: 20px; color: #0f172a;"><p style="margin: 0 0 8px; font-size: 14px;">Hi ${user.name || "there"},</p><p style="margin: 0; font-size: 14px; color: #475569;">Please find your <strong>${customSubject}</strong> PDF attached.</p></div>`,
        attachments: [{ filename, content: pdfBase64 }]
      });

      return jsonResponse({ success: true });
    }

    if (action === "send_test") {
      const userId = body?.userId;
      if (!userId) {
        return jsonResponse({ success: false, error: "userId is required" }, 400);
      }

      const isInternal = isCronSecretRequest(req) || (await isServiceRoleRequest(req));
      if (!isInternal) {
        const caller = await getAuthenticatedCrmCaller(req, supabase);
        if (!caller?.crmUser) {
          return jsonResponse({ success: false, error: "Unauthorized" }, 401);
        }
      }

      const { data: user, error: userErr } = await supabase
        .from("crm_users")
        .select("id, name, email, role, company_id, timezone, permissions, report_schedule_scope")
        .eq("id", userId)
        .single();

      if (userErr || !user?.email) {
        return jsonResponse({ success: false, error: "User or email not found" }, 404);
      }

      const reportType = VALID_REPORT_TYPES.has(body?.reportType) ? body.reportType : "daily_basic";
      const local = getLocalNowParts(user.timezone);
      const scopeAll =
        (user.role === "admin" || user?.permissions?.work_reports?.scope === "all") &&
        (body?.scope || user.report_schedule_scope || "all") !== "personal";

      const payload = await buildWorkReportPayload(supabase, {
        user,
        reportType,
        dateStr: local.dateStr,
        scopeAll
      });
      const pdfBytes = await generateWorkReportPdf(payload);
      const meta = getReportTypeMeta(reportType);
      const subject = `[Test] ${meta.label} — ${payload.periodLabel}`;

      await sendReportAttachmentsEmail({
        supabase,
        companyId: user.company_id,
        toEmail: user.email,
        subject,
        html: `<div style="font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif; padding: 20px; color: #0f172a;"><p style="margin: 0 0 8px; font-size: 14px;">Hi ${user.name || "there"},</p><p style="margin: 0; font-size: 14px; color: #475569;">Please find your test <strong>${meta.label}</strong> (${scopeAll ? "Workspace — All team members" : "Personal"}) PDF attached.</p></div>`,
        attachments: [
          {
            filename: `Work-Report-${reportType}-${local.dateStr}.pdf`,
            content: uint8ToBase64(pdfBytes)
          }
        ]
      });

      return jsonResponse({ success: true });
    }

    if (action === "run_scheduled") {
      const isInternal = isCronSecretRequest(req) || (await isServiceRoleRequest(req));
      if (!isInternal) {
        const caller = await getAuthenticatedCrmCaller(req, supabase);
        if (!caller?.crmUser || caller.crmUser.role !== "admin") {
          return jsonResponse({ success: false, error: "Unauthorized" }, 401);
        }
      }

      const forceRun = Boolean(body?.force) && isInternal;
      const { data: users, error: usersErr } = await supabase
        .from("crm_users")
        .select(
          "id, name, email, role, company_id, timezone, permissions, report_daily_enabled, report_weekly_enabled, report_monthly_enabled, report_scheduled_types, report_schedule_scope, report_last_sent_daily, report_last_sent_weekly, report_last_sent_monthly"
        )
        .or("report_daily_enabled.eq.true,report_weekly_enabled.eq.true,report_monthly_enabled.eq.true");

      if (usersErr) {
        throw usersErr;
      }

      let sentCount = 0;
      const errors: Array<{ userId: string; error: string }> = [];

      for (const user of users || []) {
        try {
          if (!user.email || !user.company_id) continue;

          const configuredTypes: string[] = Array.isArray(user.report_scheduled_types)
            ? Array.from(new Set(user.report_scheduled_types.filter((t: unknown) => typeof t === "string" && VALID_REPORT_TYPES.has(t))))
            : [];
          if (configuredTypes.length === 0) continue;

          const local = getLocalNowParts(user.timezone);
          if (!forceRun && !local.isSixPmWindow) continue;

          const dueTypes: string[] = [];
          let sendingDaily = false;
          let sendingWeekly = false;
          let sendingMonthly = false;

          for (const type of configuredTypes) {
            const meta = getReportTypeMeta(type);
            if (
              meta.granularity === "daily" &&
              user.report_daily_enabled &&
              (forceRun || user.report_last_sent_daily !== local.dateStr)
            ) {
              dueTypes.push(type);
              sendingDaily = true;
            } else if (
              meta.granularity === "weekly" &&
              user.report_weekly_enabled &&
              (forceRun || (local.isSaturday && user.report_last_sent_weekly !== local.weekKey))
            ) {
              dueTypes.push(type);
              sendingWeekly = true;
            } else if (
              meta.granularity === "monthly" &&
              user.report_monthly_enabled &&
              (forceRun || (local.isLastDayOfMonth && user.report_last_sent_monthly !== local.monthKey))
            ) {
              dueTypes.push(type);
              sendingMonthly = true;
            }
          }

          if (dueTypes.length === 0) continue;

          const scopeAll =
            (user.role === "admin" || user?.permissions?.work_reports?.scope === "all") &&
            (user.report_schedule_scope || "all") !== "personal";

          const attachments: Array<{ filename: string; content: string }> = [];
          const summaryLabels: string[] = [];
          let firstPeriodLabel = local.dateStr;

          for (const reportType of dueTypes) {
            const payload = await buildWorkReportPayload(supabase, {
              user,
              reportType,
              dateStr: local.dateStr,
              scopeAll
            });
            const pdfBytes = await generateWorkReportPdf(payload);
            const meta = getReportTypeMeta(reportType);
            if (attachments.length === 0) firstPeriodLabel = payload.periodLabel;
            summaryLabels.push(meta.label);
            attachments.push({
              filename: `Work-Report-${reportType}-${local.dateStr}.pdf`,
              content: uint8ToBase64(pdfBytes)
            });
          }

          const scopeDesc = scopeAll ? "Workspace — All team members" : "Personal";
          const subject =
            attachments.length === 1
              ? `${summaryLabels[0]} — ${firstPeriodLabel}`
              : `Scheduled Work Reports (${attachments.length}) — ${local.dateStr}`;

          const listHtml = summaryLabels
            .map((lbl) => `<li style="margin: 4px 0;">${lbl}</li>`)
            .join("");

          const html = `
            <div style="font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif; padding: 20px; color: #0f172a;">
              <p style="margin: 0 0 8px; font-size: 14px;">Hi ${user.name || "there"},</p>
              <p style="margin: 0 0 12px; font-size: 14px; color: #475569;">
                Please find your scheduled 6:00 PM Work Report PDF${attachments.length > 1 ? "s" : ""} attached (${scopeDesc}):
              </p>
              <ul style="margin: 0; padding-left: 18px; font-size: 13.5px; color: #0f172a;">
                ${listHtml}
              </ul>
            </div>
          `;

          await sendReportAttachmentsEmail({
            supabase,
            companyId: user.company_id,
            toEmail: user.email,
            subject,
            html,
            attachments
          });

          const updates: Record<string, string> = {};
          if (sendingDaily) updates.report_last_sent_daily = local.dateStr;
          if (sendingWeekly) updates.report_last_sent_weekly = local.weekKey;
          if (sendingMonthly) updates.report_last_sent_monthly = local.monthKey;

          await supabase.from("crm_users").update(updates).eq("id", user.id);
          sentCount += 1;
        } catch (userErr: any) {
          errors.push({ userId: user.id, error: userErr?.message || "Failed for user" });
        }
      }

      return jsonResponse({ success: true, sentCount, errors });
    }

    return jsonResponse({ success: false, error: "Unsupported action" }, 400);
  } catch (err: any) {
    return jsonResponse({ success: false, error: err?.message || "Unexpected error" }, 500);
  }
});
