import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS"
};

const SUPABASE_URL = Deno.env.get("SUPABASE_URL") ?? "";
const SUPABASE_SERVICE_ROLE_KEY = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? "";
const RESEND_API_KEY = Deno.env.get("RESEND_API_KEY") ?? "";
const FROM_EMAIL = Deno.env.get("DAILY_REPORT_FROM_EMAIL") || "simplecrm <reports@simplecrm.in>";

function getLocalDateParts(tz: string) {
  const safeTz = tz || "Asia/Kolkata";
  const now = new Date();
  const dateStr = new Intl.DateTimeFormat("en-CA", {
    timeZone: safeTz,
    year: "numeric",
    month: "2-digit",
    day: "2-digit"
  }).format(now);
  const hourStr = new Intl.DateTimeFormat("en-GB", {
    timeZone: safeTz,
    hour: "2-digit",
    hour12: false
  }).format(now);
  return { dateStr, hourStr: `${hourStr}:00` };
}

const GEMINI_API_KEY = Deno.env.get("GEMINI_API_KEY") ?? "";

function toBase64Utf8(str: string): string {
  const bytes = new TextEncoder().encode(str);
  let bin = "";
  for (let i = 0; i < bytes.length; i++) {
    bin += String.fromCharCode(bytes[i]);
  }
  return btoa(bin);
}

async function generateAiSummary(stats: {
  userName: string;
  isAdmin: boolean;
  dateStr: string;
  newLeadsToday: number;
  activitiesCount: number;
  completedToday: number;
  overdueCount: number;
  untouchedCount: number;
  totalLeads: number;
  topStages: [string, number][];
}): Promise<{ summary: string; focus: string }> {
  const fallback = {
    summary: `${stats.isAdmin ? "Workspace" : "Personal"} activity for ${stats.dateStr}: ${stats.newLeadsToday} new lead(s) added, ${stats.activitiesCount} interaction(s) logged, and ${stats.completedToday} follow-up(s) completed out of ${stats.totalLeads} total leads.`,
    focus: stats.overdueCount > 0
      ? `Prioritize ${stats.overdueCount} overdue follow-up(s) first thing tomorrow${stats.untouchedCount > 0 ? ` and reach out to ${stats.untouchedCount} untouched lead(s) waiting over 24h` : ""}.`
      : stats.untouchedCount > 0
        ? `Follow up with ${stats.untouchedCount} untouched lead(s) waiting over 24h to keep response times fast.`
        : "Pipeline is up to date. Focus on advancing active prospects to the next stage."
  };

  if (!GEMINI_API_KEY) return fallback;

  try {
    const prompt = `You are a CRM analyst. Write a crisp 2-sentence executive summary and 1-sentence next-day recommendation for ${stats.userName} (${stats.isAdmin ? "Admin" : "Sales Rep"}) on ${stats.dateStr}.
Data: New Leads=${stats.newLeadsToday}, Activities=${stats.activitiesCount}, Completed Follow-ups=${stats.completedToday}, Overdue Follow-ups=${stats.overdueCount}, Untouched >24h=${stats.untouchedCount}, Total Leads=${stats.totalLeads}, Top Stages=${stats.topStages.map(([k, v]) => `${k}:${v}`).join(", ")}.
Return strict JSON: {"summary":"...","focus":"..."}`;

    const res = await fetch(
      `https://generativelanguage.googleapis.com/v1beta/models/gemini-2.0-flash:generateContent?key=${GEMINI_API_KEY}`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          contents: [{ parts: [{ text: prompt }] }],
          generationConfig: { responseMimeType: "application/json", temperature: 0.3 }
        })
      }
    );
    if (!res.ok) return fallback;
    const json = await res.json();
    const rawText = json?.candidates?.[0]?.content?.parts?.[0]?.text || "";
    const parsed = JSON.parse(rawText);
    return {
      summary: parsed?.summary || fallback.summary,
      focus: parsed?.focus || fallback.focus
    };
  } catch {
    return fallback;
  }
}

async function buildAndSendReport(supabase: ReturnType<typeof createClient>, user: any, isTest = false) {
  const { dateStr } = getLocalDateParts(user.timezone);
  const startOfDayIso = `${dateStr}T00:00:00.000Z`;
  const endOfDayIso = `${dateStr}T23:59:59.999Z`;
  const twentyFourHoursAgoIso = new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString();
  const isAdmin = user.role === "admin";

  let allLeadsQuery = supabase
    .from("leads")
    .select("id, name, stage, assigned_to, created_at")
    .eq("company_id", user.company_id);
  if (!isAdmin) allLeadsQuery = allLeadsQuery.eq("assigned_to", user.id);

  let activitiesQuery = supabase
    .from("lead_activities")
    .select("id, user_id, created_at")
    .eq("company_id", user.company_id)
    .gte("created_at", startOfDayIso);
  if (!isAdmin) activitiesQuery = activitiesQuery.eq("user_id", user.id);

  let followUpsQuery = supabase
    .from("follow_ups")
    .select("id, title, status, due_date, lead_id, assigned_to, updated_at")
    .eq("company_id", user.company_id);
  if (!isAdmin) followUpsQuery = followUpsQuery.eq("assigned_to", user.id);

  const [leadsRes, activitiesRes, followUpsRes, usersRes, pipelinesRes, companyRes] = await Promise.all([
    allLeadsQuery,
    activitiesQuery,
    followUpsQuery,
    isAdmin
      ? supabase.from("crm_users").select("id, name").eq("company_id", user.company_id)
      : Promise.resolve({ data: [] }),
    supabase.from("pipelines").select("id, name, stages").eq("company_id", user.company_id),
    supabase.from("companies").select("name").eq("id", user.company_id).maybeSingle()
  ]);

  const leads = leadsRes.data || [];
  const activities = activitiesRes.data || [];
  const followUps = followUpsRes.data || [];
  const teamUsers = usersRes.data || [];
  const pipelines = pipelinesRes.data || [];
  const companyName = companyRes.data?.name || "Workspace";

  // Map stage IDs to human-readable stage names
  const stageNameMap: Record<string, string> = {};
  for (const p of pipelines) {
    const stagesArr = Array.isArray(p.stages) ? p.stages : [];
    for (const s of stagesArr) {
      if (s?.id && s?.name) stageNameMap[String(s.id)] = String(s.name);
    }
  }

  const newLeadsToday = leads.filter((l: any) => l.created_at >= startOfDayIso).length;
  const untouchedCount = leads.filter(
    (l: any) => l.created_at <= twentyFourHoursAgoIso && (!l.stage || /new|entry|lead/i.test(String(stageNameMap[l.stage] || l.stage)))
  ).length;

  const pendingFollowUps = followUps.filter((f: any) => f.status !== "completed");
  const overdueFollowUps = pendingFollowUps.filter((f: any) => f.due_date && f.due_date < startOfDayIso);
  const dueTodayFollowUps = pendingFollowUps.filter(
    (f: any) => f.due_date && f.due_date >= startOfDayIso && f.due_date <= endOfDayIso
  );
  const completedToday = followUps.filter(
    (f: any) => f.status === "completed" && f.updated_at && f.updated_at >= startOfDayIso
  ).length;

  const stageCounts: Record<string, number> = {};
  for (const l of leads) {
    const raw = String(l.stage || "Unstaged");
    const label = stageNameMap[raw] || raw;
    stageCounts[label] = (stageCounts[label] || 0) + 1;
  }
  const topStages = Object.entries(stageCounts)
    .sort((a, b) => b[1] - a[1])
    .slice(0, 6);

  const ai = await generateAiSummary({
    userName: user.name || "Member",
    isAdmin,
    dateStr,
    newLeadsToday,
    activitiesCount: activities.length,
    completedToday,
    overdueCount: overdueFollowUps.length,
    untouchedCount,
    totalLeads: leads.length,
    topStages
  });

  // Admin: team table
  let teamSectionHtml = "";
  if (isAdmin && teamUsers.length > 0) {
    const activityByUser: Record<string, number> = {};
    for (const a of activities) {
      if (a.user_id) activityByUser[a.user_id] = (activityByUser[a.user_id] || 0) + 1;
    }
    const rankedReps = teamUsers
      .map((u: any) => ({ name: u.name || "Member", count: activityByUser[u.id] || 0 }))
      .sort((a: any, b: any) => b.count - a.count);

    teamSectionHtml = `
      <div class="section">
        <div class="tab-label">TEAM ACTIVITY</div>
        <div class="box">
          <table>
            <thead><tr><th>Team Member</th><th class="num">Activities Logged</th></tr></thead>
            <tbody>
              ${rankedReps.map((r: any) => `<tr><td>${r.name}</td><td class="num">${r.count}</td></tr>`).join("")}
            </tbody>
          </table>
        </div>
      </div>`;
  }

  const urgentList = [...overdueFollowUps, ...dueTodayFollowUps].slice(0, 6);
  const reportDocumentHtml = `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <title>Daily Work Report - ${dateStr}</title>
  <style>
    * { box-sizing: border-box; }
    body { margin: 0; padding: 36px 24px; background: #f1f5f9; font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif; color: #0f172a; }
    .page { max-width: 780px; margin: 0 auto; background: #ffffff; border: 1px solid #cbd5e1; padding: 36px 40px; }
    .doc-title { text-align: center; font-size: 28px; font-weight: 800; letter-spacing: 0.04em; margin: 0 0 24px; }
    .meta-table { width: 100%; border-collapse: collapse; margin-bottom: 24px; }
    .meta-table td { border: 1px solid #334155; padding: 9px 14px; font-size: 13px; }
    .meta-key { font-weight: 700; width: 140px; background: #f8fafc; }
    .section { margin-top: 22px; }
    .tab-label { display: inline-block; background: #0f172a; color: #ffffff; font-size: 11px; font-weight: 700; letter-spacing: 0.06em; padding: 6px 14px; text-transform: uppercase; }
    .box { border: 1px solid #334155; padding: 14px 16px; font-size: 13.5px; line-height: 1.6; }
    .kpi-grid { display: grid; grid-template-columns: repeat(4, 1fr); border: 1px solid #334155; }
    .kpi-cell { padding: 14px 12px; text-align: center; border-right: 1px solid #334155; }
    .kpi-cell:last-child { border-right: none; }
    .kpi-val { font-size: 22px; font-weight: 700; }
    .kpi-lbl { font-size: 11px; color: #475569; margin-top: 3px; text-transform: uppercase; letter-spacing: 0.04em; }
    .two-col { display: grid; grid-template-columns: 1fr 1fr; gap: 18px; margin-top: 22px; }
    table { width: 100%; border-collapse: collapse; }
    th, td { padding: 8px 10px; font-size: 13px; border-bottom: 1px solid #e2e8f0; text-align: left; }
    th { font-size: 11px; text-transform: uppercase; color: #475569; }
    tr:last-child td { border-bottom: none; }
    .num { text-align: right; font-weight: 600; }
    .badge-overdue { color: #dc2626; font-weight: 600; }
    @media print { body { background: #ffffff; padding: 0; } .page { border: none; padding: 20px; } }
  </style>
</head>
<body>
  <div class="page">
    <h1 class="doc-title">DAILY WORK REPORT</h1>
    <table class="meta-table">
      <tr>
        <td class="meta-key">WORKSPACE</td><td>${companyName}</td>
        <td class="meta-key">DATE</td><td>${dateStr}</td>
      </tr>
      <tr>
        <td class="meta-key">PREPARED FOR</td><td>${user.name || "Member"}</td>
        <td class="meta-key">SCOPE</td><td>${isAdmin ? "Workspace-wide (Admin)" : "Personal (Rep)"}</td>
      </tr>
    </table>

    <div class="section">
      <div class="tab-label">EXECUTIVE SUMMARY</div>
      <div class="box">${ai.summary}</div>
    </div>

    <div class="section">
      <div class="tab-label">KEY METRICS</div>
      <div class="kpi-grid">
        <div class="kpi-cell"><div class="kpi-val">${newLeadsToday}</div><div class="kpi-lbl">New Leads</div></div>
        <div class="kpi-cell"><div class="kpi-val">${activities.length}</div><div class="kpi-lbl">Activities</div></div>
        <div class="kpi-cell"><div class="kpi-val">${completedToday}</div><div class="kpi-lbl">Completed</div></div>
        <div class="kpi-cell"><div class="kpi-val" style="${overdueFollowUps.length > 0 ? "color:#dc2626;" : ""}">${overdueFollowUps.length}</div><div class="kpi-lbl">Overdue</div></div>
      </div>
    </div>

    <div class="two-col">
      <div>
        <div class="tab-label">PIPELINE BREAKDOWN</div>
        <div class="box" style="padding: 6px 10px;">
          <table>
            <thead><tr><th>Stage</th><th class="num">Leads</th></tr></thead>
            <tbody>
              ${topStages.map(([name, count]) => `<tr><td>${name}</td><td class="num">${count}</td></tr>`).join("")}
            </tbody>
          </table>
        </div>
      </div>
      <div>
        <div class="tab-label">PRIORITY FOLLOW-UPS</div>
        <div class="box" style="padding: 6px 10px;">
          ${urgentList.length === 0
            ? `<div style="padding: 12px 6px; color: #64748b; font-size: 13px;">No overdue or due-today follow-ups.</div>`
            : `<table>
                <thead><tr><th>Task</th><th class="num">Status</th></tr></thead>
                <tbody>
                  ${urgentList.map((f: any) => `<tr><td>${f.title || "Follow-up"}</td><td class="num ${f.due_date && f.due_date < startOfDayIso ? "badge-overdue" : ""}">${f.due_date && f.due_date < startOfDayIso ? "Overdue" : "Due Today"}</td></tr>`).join("")}
                </tbody>
              </table>`}
        </div>
      </div>
    </div>

    ${teamSectionHtml}

    <div class="section">
      <div class="tab-label">NEXT-DAY FOCUS</div>
      <div class="box">${ai.focus}</div>
    </div>
  </div>
</body>
</html>`;

  const subject = `${isTest ? "[Test] " : ""}Daily Work Report — ${dateStr}`;
  const html = `
    <div style="font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif; max-width: 540px; margin: 0 auto; padding: 24px; color: #0f172a;">
      <h2 style="margin: 0 0 8px; font-size: 18px;">Daily Work Report — ${dateStr}</h2>
      <p style="margin: 0 0 16px; font-size: 14px; color: #475569; line-height: 1.55;">
        Hi ${user.name || "there"}, your ${isAdmin ? "workspace" : "personal"} Daily Work Report document is attached to this email.
      </p>
      <p style="margin: 0; font-size: 13px; color: #64748b;">
        Open the attached <strong>Daily-Work-Report-${dateStr}.html</strong> file to view or print the full formatted report.
      </p>
    </div>
  `;

  const { data: emailSettings } = await supabase
    .from("email_settings")
    .select("api_key, from_name, from_email")
    .eq("company_id", user.company_id)
    .maybeSingle();

  const platformKey = (Deno.env.get("PLATFORM_RESEND_API_KEY") ?? "").trim();
  const apiKey = (emailSettings?.api_key || platformKey || RESEND_API_KEY || "").trim();
  if (!apiKey) {
    throw new Error("Email integration is not configured for this workspace.");
  }

  const fromName = emailSettings?.from_name || Deno.env.get("PLATFORM_RESEND_FROM_NAME")?.trim() || "simplecrm";
  const fromEmail = emailSettings?.from_email || Deno.env.get("PLATFORM_RESEND_FROM_EMAIL")?.trim() || "noreply@mail.capoasis.com";
  const fromHeader = `${fromName} <${fromEmail}>`;

  const emailRes = await fetch("https://api.resend.com/emails", {
    method: "POST",
    headers: {
      Authorization: `Bearer ${apiKey}`,
      "Content-Type": "application/json"
    },
    body: JSON.stringify({
      from: fromHeader,
      to: [user.email],
      subject,
      html,
      attachments: [
        {
          filename: `Daily-Work-Report-${dateStr}.html`,
          content: toBase64Utf8(reportDocumentHtml)
        }
      ]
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
    const action = body?.action || "send_test";

    if (action === "send_test") {
      const userId = body?.userId;
      if (!userId) {
        return new Response(JSON.stringify({ success: false, error: "userId is required" }), {
          status: 400,
          headers: { ...corsHeaders, "Content-Type": "application/json" }
        });
      }

      const { data: user, error: userErr } = await supabase
        .from("crm_users")
        .select("id, name, email, role, company_id, timezone")
        .eq("id", userId)
        .single();

      if (userErr || !user?.email) {
        return new Response(JSON.stringify({ success: false, error: "User or email not found" }), {
          status: 404,
          headers: { ...corsHeaders, "Content-Type": "application/json" }
        });
      }

      await buildAndSendReport(supabase, user, true);
      return new Response(JSON.stringify({ success: true }), {
        headers: { ...corsHeaders, "Content-Type": "application/json" }
      });
    }

    if (action === "run_scheduled") {
      const { data: users } = await supabase
        .from("crm_users")
        .select("id, name, email, role, company_id, timezone, daily_report_time, daily_report_last_sent_date")
        .eq("daily_report_enabled", true);

      let sentCount = 0;
      for (const user of users || []) {
        if (!user.email) continue;
        const { dateStr, hourStr } = getLocalDateParts(user.timezone);
        if (user.daily_report_last_sent_date === dateStr) continue;
        if ((user.daily_report_time || "20:00") !== hourStr) continue;

        await buildAndSendReport(supabase, user, false);
        await supabase
          .from("crm_users")
          .update({ daily_report_last_sent_date: dateStr })
          .eq("id", user.id);
        sentCount++;
      }

      return new Response(JSON.stringify({ success: true, sentCount }), {
        headers: { ...corsHeaders, "Content-Type": "application/json" }
      });
    }

    return new Response(JSON.stringify({ success: false, error: "Unsupported action" }), {
      status: 400,
      headers: { ...corsHeaders, "Content-Type": "application/json" }
    });
  } catch (err: any) {
    return new Response(JSON.stringify({ success: false, error: err?.message || "Unexpected error" }), {
      status: 200,
      headers: { ...corsHeaders, "Content-Type": "application/json" }
    });
  }
});
