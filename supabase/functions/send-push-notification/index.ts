import { createClient } from "jsr:@supabase/supabase-js@2";
import {
  getAuthenticatedCrmCaller,
  isCronSecretRequest,
  isServiceRoleRequest,
} from "../_shared/authBridge.ts";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type, x-cron-secret",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

function jsonResponse(body: Record<string, unknown>, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, "Content-Type": "application/json" },
  });
}

function getAdminClient() {
  const url = (Deno.env.get("SUPABASE_URL") ?? "").trim();
  const key = (Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? "").trim();
  if (!url || !key) throw new Error("Missing Supabase service role environment.");
  return createClient(url, key, {
    auth: { autoRefreshToken: false, persistSession: false },
  });
}

interface ServiceAccount {
  project_id: string;
  client_email: string;
  private_key: string;
}

let cachedAccessToken: { token: string; expiresAt: number; projectId: string } | null = null;

function parseFirebaseServiceAccount(): ServiceAccount | null {
  const raw = (Deno.env.get("FIREBASE_SERVICE_ACCOUNT_JSON") ?? "").trim();
  if (!raw) return null;
  try {
    const parsed = JSON.parse(raw);
    if (parsed?.project_id && parsed?.client_email && parsed?.private_key) {
      return parsed as ServiceAccount;
    }
    return null;
  } catch {
    return null;
  }
}

function base64UrlEncode(input: Uint8Array | string): string {
  const bytes = typeof input === "string" ? new TextEncoder().encode(input) : input;
  let binary = "";
  for (let i = 0; i < bytes.length; i++) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

function pemToArrayBuffer(pem: string): ArrayBuffer {
  const cleaned = pem
    .replace(/\\n/g, "\n")
    .replace(/-----BEGIN PRIVATE KEY-----/g, "")
    .replace(/-----END PRIVATE KEY-----/g, "")
    .replace(/\s+/g, "");
  const binary = atob(cleaned);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes.buffer;
}

async function getFcmAccessToken(sa: ServiceAccount): Promise<string> {
  const nowSec = Math.floor(Date.now() / 1000);
  if (
    cachedAccessToken &&
    cachedAccessToken.projectId === sa.project_id &&
    cachedAccessToken.expiresAt - 60 > nowSec
  ) {
    return cachedAccessToken.token;
  }

  const header = base64UrlEncode(JSON.stringify({ alg: "RS256", typ: "JWT" }));
  const claimSet = base64UrlEncode(
    JSON.stringify({
      iss: sa.client_email,
      scope: "https://www.googleapis.com/auth/firebase.messaging",
      aud: "https://oauth2.googleapis.com/token",
      iat: nowSec,
      exp: nowSec + 3600,
    })
  );
  const unsignedJwt = `${header}.${claimSet}`;

  const cryptoKey = await crypto.subtle.importKey(
    "pkcs8",
    pemToArrayBuffer(sa.private_key),
    { name: "RSASSA-PKCS1-v1_5", hash: "SHA-256" },
    false,
    ["sign"]
  );

  const signature = await crypto.subtle.sign(
    "RSASSA-PKCS1-v1_5",
    cryptoKey,
    new TextEncoder().encode(unsignedJwt)
  );
  const assertion = `${unsignedJwt}.${base64UrlEncode(new Uint8Array(signature))}`;

  const tokenRes = await fetch("https://oauth2.googleapis.com/token", {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      grant_type: "urn:ietf:params:oauth:grant-type:jwt-bearer",
      assertion,
    }),
  });

  const tokenJson = await tokenRes.json();
  if (!tokenRes.ok || !tokenJson?.access_token) {
    throw new Error(`Google OAuth token exchange failed: ${JSON.stringify(tokenJson)}`);
  }

  cachedAccessToken = {
    token: tokenJson.access_token,
    expiresAt: nowSec + Number(tokenJson.expires_in || 3600),
    projectId: sa.project_id,
  };
  return tokenJson.access_token;
}

function getAndroidChannelId(eventType: string): string {
  if (eventType === "followup_due" || eventType === "followup_missed") return "crm_followups";
  if (eventType === "deal_won") return "crm_announcements";
  return "crm_alerts";
}

function serializeFcmData(notification: Record<string, any>): Record<string, string> {
  const meta = notification.metadata && typeof notification.metadata === "object"
    ? notification.metadata
    : {};
  const data: Record<string, string> = {
    notificationId: String(notification.id || ""),
    eventType: String(notification.event_type || "info"),
    type: String(notification.type || "info"),
    actionTab: String(meta.action_tab || (String(notification.event_type || "").startsWith("followup") ? "followups" : "leads")),
  };
  if (notification.lead_id) data.leadId = String(notification.lead_id);
  if (notification.pipeline_id) data.pipelineId = String(notification.pipeline_id);
  if (meta.lead_name) data.leadName = String(meta.lead_name);
  return data;
}

async function dispatchNotificationRecord(
  adminClient: ReturnType<typeof createClient>,
  notification: Record<string, any>
): Promise<{ status: "sent" | "skipped" | "failed"; reason?: string }> {
  const { data: tokens, error: tokErr } = await adminClient
    .from("user_push_tokens")
    .select("id, token, platform")
    .eq("company_id", notification.company_id)
    .eq("user_id", notification.user_id)
    .eq("enabled", true);

  if (tokErr) {
    return { status: "failed", reason: tokErr.message };
  }
  if (!tokens || tokens.length === 0) {
    await adminClient
      .from("user_notifications")
      .update({ push_status: "skipped", push_error: "NO_ACTIVE_DEVICE_TOKEN" })
      .eq("id", notification.id);
    return { status: "skipped", reason: "NO_ACTIVE_DEVICE_TOKEN" };
  }

  const sa = parseFirebaseServiceAccount();
  if (!sa) {
    await adminClient
      .from("user_notifications")
      .update({ push_status: "skipped", push_error: "MISSING_FIREBASE_SERVICE_ACCOUNT_JSON" })
      .eq("id", notification.id);
    return { status: "skipped", reason: "MISSING_FIREBASE_SERVICE_ACCOUNT_JSON" };
  }

  let accessToken = "";
  try {
    accessToken = await getFcmAccessToken(sa);
  } catch (err: any) {
    const errMsg = err?.message || "Failed to obtain FCM access token";
    await adminClient
      .from("user_notifications")
      .update({ push_status: "failed", push_error: errMsg })
      .eq("id", notification.id);
    return { status: "failed", reason: errMsg };
  }

  const endpoint = `https://fcm.googleapis.com/v1/projects/${sa.project_id}/messages:send`;
  const channelId = getAndroidChannelId(String(notification.event_type || ""));
  const dataPayload = serializeFcmData(notification);

  let sentCount = 0;
  let lastError = "";

  for (const row of tokens) {
    try {
      const fcmRes = await fetch(endpoint, {
        method: "POST",
        headers: {
          Authorization: `Bearer ${accessToken}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          message: {
            token: row.token,
            notification: {
              title: String(notification.title || "Notification"),
              body: String(notification.message || ""),
            },
            data: dataPayload,
            android: {
              priority: "HIGH",
              notification: {
                channel_id: channelId,
                sound: "default",
                default_vibrate_timings: true,
              },
            },
          },
        }),
      });

      if (fcmRes.ok) {
        sentCount += 1;
      } else {
        const errBody = await fcmRes.json().catch(() => ({}));
        const errCode = errBody?.error?.details?.[0]?.errorCode || errBody?.error?.status || "";
        lastError = errBody?.error?.message || `HTTP ${fcmRes.status}`;

        if (errCode === "UNREGISTERED" || errCode === "SENDER_ID_MISMATCH" || fcmRes.status === 404) {
          await adminClient
            .from("user_push_tokens")
            .update({ enabled: false, updated_at: new Date().toISOString() })
            .eq("id", row.id);
        }
      }
    } catch (sendErr: any) {
      lastError = sendErr?.message || "Network error sending FCM message";
    }
  }

  const finalStatus = sentCount > 0 ? "sent" : "failed";
  await adminClient
    .from("user_notifications")
    .update({
      push_status: finalStatus,
      push_sent_at: sentCount > 0 ? new Date().toISOString() : null,
      push_error: sentCount > 0 ? null : lastError,
    })
    .eq("id", notification.id);

  return { status: finalStatus, reason: sentCount > 0 ? undefined : lastError };
}

function formatInTimezone(date: Date, timeZone: string) {
  const safeTz = timeZone || "Asia/Kolkata";
  try {
    const parts = new Intl.DateTimeFormat("en-CA", {
      timeZone: safeTz,
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
      hour12: false,
    }).formatToParts(date);
    const map: Record<string, string> = {};
    for (const p of parts) {
      if (p.type !== "literal") map[p.type] = p.value;
    }
    const hourNum = Number(map.hour === "24" ? "0" : map.hour || 0);
    const minNum = Number(map.minute || 0);
    const timeFormatted = new Intl.DateTimeFormat("en-IN", {
      timeZone: safeTz,
      hour: "numeric",
      minute: "2-digit",
      hour12: true,
    }).format(date);
    return {
      dateStr: `${map.year}-${map.month}-${map.day}`,
      hour: hourNum,
      minute: minNum,
      timeFormatted,
    };
  } catch {
    return formatInTimezone(date, "Asia/Kolkata");
  }
}

function resolveUserByIdentity(users: any[], candidate: string | null | undefined): any | null {
  const clean = String(candidate || "").trim().toLowerCase();
  if (!clean || clean === "unassigned" || clean === "none" || clean === "unassigned pool") {
    return null;
  }
  return (
    users.find((u) => String(u.id || "").toLowerCase() === clean) ||
    users.find((u) => String(u.email || "").trim().toLowerCase() === clean) ||
    users.find((u) => String(u.name || "").trim().toLowerCase() === clean) ||
    users.find((u) => String(u.name || "").trim().toLowerCase().split(/\s+/)[0] === clean) ||
    null
  );
}

async function runFollowupSweep(adminClient: ReturnType<typeof createClient>) {
  const now = new Date();
  const nowMs = now.getTime();

  const { data: followUps, error: fuErr } = await adminClient
    .from("follow_ups")
    .select("id, company_id, lead_id, lead_name, lead_phone, lead_email, title, due_date, status, created_by")
    .neq("status", "completed")
    .not("due_date", "is", null)
    .order("due_date", { ascending: true })
    .limit(1000);

  if (fuErr || !followUps || followUps.length === 0) {
    return { checked: 0, created: 0, pushed: 0 };
  }

  const companyIds = Array.from(new Set(followUps.map((f: any) => f.company_id).filter(Boolean)));
  const leadIds = Array.from(new Set(followUps.map((f: any) => f.lead_id).filter(Boolean)));

  const [{ data: companies }, { data: users }, { data: leads }] = await Promise.all([
    adminClient.from("companies").select("id, timezone").in("id", companyIds),
    adminClient.from("crm_users").select("id, company_id, name, email, role, timezone").in("company_id", companyIds),
    leadIds.length > 0
      ? adminClient.from("leads").select("id, assigned_to, pipeline_id, name").in("id", leadIds)
      : Promise.resolve({ data: [] }),
  ]);

  const companyTzMap = new Map<string, string>();
  for (const c of companies || []) {
    companyTzMap.set(c.id, c.timezone || "Asia/Kolkata");
  }

  const usersByCompany = new Map<string, any[]>();
  for (const u of users || []) {
    const arr = usersByCompany.get(u.company_id) || [];
    arr.push(u);
    usersByCompany.set(u.company_id, arr);
  }

  const leadMap = new Map<string, any>();
  for (const l of leads || []) {
    leadMap.set(l.id, l);
  }

  let createdCount = 0;
  let pushedCount = 0;

  for (const fu of followUps) {
    const companyUsers = usersByCompany.get(fu.company_id) || [];
    if (companyUsers.length === 0) continue;

    const linkedLead = fu.lead_id ? leadMap.get(fu.lead_id) : null;
    const assignedRaw = String(linkedLead?.assigned_to || "").trim().toLowerCase();
    const hasExplicitAssignee =
      Boolean(assignedRaw) &&
      assignedRaw !== "unassigned" &&
      assignedRaw !== "none" &&
      assignedRaw !== "unassigned pool";
    const owner = hasExplicitAssignee
      ? resolveUserByIdentity(companyUsers, linkedLead?.assigned_to)
      : resolveUserByIdentity(companyUsers, fu.created_by);

    if (!owner) continue;

    const dueDt = new Date(fu.due_date);
    if (Number.isNaN(dueDt.getTime())) continue;

    const tz = owner.timezone || companyTzMap.get(fu.company_id) || "Asia/Kolkata";
    const nowLocal = formatInTimezone(now, tz);
    const dueLocal = formatInTimezone(dueDt, tz);
    const diffMinutes = (dueDt.getTime() - nowMs) / 60000;

    const leadLabel = fu.lead_name || linkedLead?.name || "a lead";
    const taskTitle = fu.title || "Follow-up";

    let eventType: "followup_due" | "followup_missed" | null = null;
    let notifType: "info" | "warning" = "info";
    let title = "";
    let message = "";
    let dedupKey = "";

    // Case 1: Missed follow-up (previous local day, or overdue by > 30 mins today)
    if (dueLocal.dateStr < nowLocal.dateStr) {
      if (nowLocal.hour >= 9) {
        eventType = "followup_missed";
        notifType = "warning";
        title = "Missed Follow-up";
        message = `Missed follow-up with ${leadLabel}: "${taskTitle}" (due ${dueLocal.dateStr}).`;
        dedupKey = `followup_missed:${fu.id}:${nowLocal.dateStr}`;
      }
    } else if (dueLocal.dateStr === nowLocal.dateStr) {
      if (diffMinutes < -30) {
        eventType = "followup_missed";
        notifType = "warning";
        title = "Missed Follow-up";
        message = `You missed "${taskTitle}" with ${leadLabel} (scheduled at ${dueLocal.timeFormatted}).`;
        dedupKey = `followup_missed:${fu.id}:${nowLocal.dateStr}`;
      } else if (diffMinutes <= 15 && diffMinutes >= -30) {
        eventType = "followup_due";
        notifType = "info";
        title = "Follow-up Due Now";
        message = `Follow-up with ${leadLabel}: "${taskTitle}" at ${dueLocal.timeFormatted}.`;
        dedupKey = `followup_due_time:${fu.id}:${nowLocal.dateStr}`;
      } else if (nowLocal.hour >= 9 && nowLocal.hour < 12) {
        eventType = "followup_due";
        notifType = "info";
        title = "Today's Follow-up";
        message = `Today at ${dueLocal.timeFormatted}: "${taskTitle}" with ${leadLabel}.`;
        dedupKey = `followup_today_morning:${fu.id}:${nowLocal.dateStr}`;
      }
    }

    if (!eventType || !dedupKey) continue;

    const { data: inserted, error: insErr } = await adminClient
      .from("user_notifications")
      .insert([{
        company_id: fu.company_id,
        user_id: owner.id,
        event_type: eventType,
        type: notifType,
        title,
        message,
        lead_id: fu.lead_id || null,
        pipeline_id: linkedLead?.pipeline_id || null,
        dedup_key: dedupKey,
        metadata: {
          action_tab: "followups",
          follow_up_id: fu.id,
          lead_id: fu.lead_id || null,
          lead_name: leadLabel,
          due_date: fu.due_date,
        },
      }])
      .select("*")
      .maybeSingle();

    if (!insErr && inserted) {
      createdCount += 1;
      const pushRes = await dispatchNotificationRecord(adminClient, inserted);
      if (pushRes.status === "sent") pushedCount += 1;
    }
  }

  return { checked: followUps.length, created: createdCount, pushed: pushedCount };
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") {
    return new Response("ok", { headers: corsHeaders });
  }

  try {
    const adminClient = getAdminClient();
    const body = await req.json().catch(() => ({}));
    const action = String(body?.action || "dispatch_one");

    if (action === "register_token") {
      const caller = await getAuthenticatedCrmCaller(req, adminClient);
      if (!caller) return jsonResponse({ error: "Unauthorized" }, 401);

      const token = String(body?.token || "").trim();
      const platform = String(body?.platform || "android").toLowerCase();
      const deviceLabel = String(body?.device_label || "").trim() || null;

      if (!token) return jsonResponse({ error: "Missing push token" }, 400);
      if (!["android", "ios", "web"].includes(platform)) {
        return jsonResponse({ error: "Invalid platform" }, 400);
      }

      // Prevent a shared device from receiving another user's previous session notifications
      await adminClient
        .from("user_push_tokens")
        .delete()
        .eq("token", token)
        .neq("user_id", caller.crmUser.id);

      const { error: upsertErr } = await adminClient
        .from("user_push_tokens")
        .upsert(
          [{
            company_id: caller.crmUser.company_id,
            user_id: caller.crmUser.id,
            token,
            platform,
            device_label: deviceLabel,
            enabled: true,
            last_seen_at: new Date().toISOString(),
            updated_at: new Date().toISOString(),
          }],
          { onConflict: "company_id,user_id,token" }
        );

      if (upsertErr) {
        return jsonResponse({ error: upsertErr.message }, 500);
      }
      return jsonResponse({ ok: true });
    }

    if (action === "unregister_token") {
      const caller = await getAuthenticatedCrmCaller(req, adminClient);
      if (!caller) return jsonResponse({ error: "Unauthorized" }, 401);

      const token = String(body?.token || "").trim();
      if (token) {
        await adminClient
          .from("user_push_tokens")
          .update({ enabled: false, updated_at: new Date().toISOString() })
          .eq("company_id", caller.crmUser.company_id)
          .eq("user_id", caller.crmUser.id)
          .eq("token", token);
      }
      return jsonResponse({ ok: true });
    }

    if (action === "notify_budget") {
      const caller = await getAuthenticatedCrmCaller(req, adminClient);
      if (!caller) return jsonResponse({ error: "Unauthorized" }, 401);

      const companyId = caller.crmUser.company_id;
      const accountId = String(body?.account_id || "").trim();
      const accountName = String(body?.account_name || accountId || "Meta Ad Account").trim();
      const statusBadge = String(body?.status_badge || "").toLowerCase();
      const remainingDisplay = String(body?.remaining_display || "").trim();

      if (!accountId || (statusBadge !== "warning" && statusBadge !== "exhausted")) {
        return jsonResponse({ ok: true, skipped: true });
      }

      const { data: companyRow } = await adminClient
        .from("companies")
        .select("timezone")
        .eq("id", companyId)
        .maybeSingle();

      const { dateStr } = formatInTimezone(new Date(), companyRow?.timezone || "Asia/Kolkata");
      const isExhausted = statusBadge === "exhausted";
      const eventType = isExhausted ? "budget_exhausted" : "budget_low";
      const title = isExhausted ? "Meta Ad Budget Exhausted!" : "Meta Ad Budget Running Low";
      const message = isExhausted
        ? `Ad account "${accountName}" has reached its budget limit (${remainingDisplay || "₹0.00 available"}). Inbound leads may pause until topped up.`
        : `Ad account "${accountName}" budget is about to finish (${remainingDisplay || "low balance remaining"}). Top up soon to avoid campaign pauses.`;
      const dedupKey = `${eventType}:${accountId}:${dateStr}`;

      const { data: companyUsers } = await adminClient
        .from("crm_users")
        .select("id, role, permissions")
        .eq("company_id", companyId);

      const adminRecipients = (companyUsers || []).filter(
        (u: any) =>
          u.role === "admin" ||
          u?.permissions?.admin?.view_ad_budget === true ||
          u?.permissions?.admin?.manage_meta === true
      );

      let insertedCount = 0;
      for (const recipient of adminRecipients) {
        const { data: inserted, error: insErr } = await adminClient
          .from("user_notifications")
          .insert([{
            company_id: companyId,
            user_id: recipient.id,
            event_type: eventType,
            type: "warning",
            title,
            message,
            dedup_key: dedupKey,
            metadata: {
              action_tab: "meta",
              account_id: accountId,
              account_name: accountName,
              status_badge: statusBadge,
            },
          }])
          .select("*")
          .maybeSingle();

        if (!insErr && inserted) {
          insertedCount += 1;
          await dispatchNotificationRecord(adminClient, inserted);
        }
      }

      return jsonResponse({ ok: true, notified: insertedCount });
    }

    // Protected backend actions below: require X-Cron-Secret or Service Role JWT
    const authorizedBackend =
      isCronSecretRequest(req) || (await isServiceRoleRequest(req));
    if (!authorizedBackend) {
      return jsonResponse({ error: "Forbidden" }, 403);
    }

    if (action === "dispatch_one") {
      const notificationId = String(body?.notification_id || "").trim();
      if (!notificationId) return jsonResponse({ error: "Missing notification_id" }, 400);

      const { data: notif, error: notifErr } = await adminClient
        .from("user_notifications")
        .select("*")
        .eq("id", notificationId)
        .maybeSingle();

      if (notifErr || !notif) {
        return jsonResponse({ error: "Notification not found" }, 404);
      }

      const result = await dispatchNotificationRecord(adminClient, notif);
      return jsonResponse({ ok: true, ...result });
    }

    if (action === "sweep_followups") {
      const summary = await runFollowupSweep(adminClient);
      return jsonResponse({ ok: true, ...summary });
    }

    return jsonResponse({ error: `Unknown action: ${action}` }, 400);
  } catch (err: any) {
    console.error("[send-push-notification] Error:", err);
    return jsonResponse({ error: err?.message || "Internal error" }, 500);
  }
});
