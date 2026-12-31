import {
  corsHeaders,
  createServiceClients,
  jsonResponse,
  sendSystemResendEmail,
} from "../_shared/authBridge.ts";

const MIN_NOTICE_MS = 15 * 60 * 1000;
const FOLLOWUP_BUSY_MS = 30 * 60 * 1000;
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const DATE_KEY_RE = /^\d{4}-\d{2}-\d{2}$/;
const TIME_RE = /^([01]\d|2[0-3]):([0-5]\d)$/;

function safeTimeZone(tz: string | null | undefined): string {
  const candidate = String(tz || "Asia/Kolkata").trim() || "Asia/Kolkata";
  try {
    new Intl.DateTimeFormat("en-US", { timeZone: candidate });
    return candidate;
  } catch {
    return "Asia/Kolkata";
  }
}

function getTzParts(utcMs: number, timeZone: string) {
  const dtf = new Intl.DateTimeFormat("en-US", {
    timeZone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    hour12: false,
  });
  const parts = dtf.formatToParts(new Date(utcMs));
  const map: Record<string, number> = {};
  for (const p of parts) {
    if (p.type !== "literal") map[p.type] = Number(p.value);
  }
  const hour = map.hour === 24 ? 0 : map.hour;
  return {
    year: map.year,
    month: map.month,
    day: map.day,
    hour,
    minute: map.minute,
    second: map.second,
  };
}

/**
 * Converts a local wall-clock date ("YYYY-MM-DD") and time ("HH:MM")
 * in an IANA timezone to exact UTC epoch milliseconds.
 */
function zonedDateTimeToUtcMs(dateKey: string, hhmm: string, timeZone: string): number {
  const [y, m, d] = dateKey.split("-").map(Number);
  const [hh, mm] = hhmm.split(":").map(Number);
  const naiveUtc = Date.UTC(y, m - 1, d, hh, mm, 0);
  const parts = getTzParts(naiveUtc, timeZone);
  const renderedAsUtc = Date.UTC(parts.year, parts.month - 1, parts.day, parts.hour, parts.minute, 0);
  const offsetMs = renderedAsUtc - naiveUtc;
  let adjusted = naiveUtc - offsetMs;
  // Second pass handles DST boundary transitions cleanly
  const check = getTzParts(adjusted, timeZone);
  const checkAsUtc = Date.UTC(check.year, check.month - 1, check.day, check.hour, check.minute, 0);
  const finalOffset = checkAsUtc - adjusted;
  if (finalOffset !== offsetMs) {
    adjusted = naiveUtc - finalOffset;
  }
  return adjusted;
}

function getWeekdayInTimeZone(dateKey: string, timeZone: string): number {
  const noonUtc = zonedDateTimeToUtcMs(dateKey, "12:00", timeZone);
  const label = new Intl.DateTimeFormat("en-US", { timeZone, weekday: "short" }).format(new Date(noonUtc));
  const map: Record<string, number> = { Sun: 0, Mon: 1, Tue: 2, Wed: 3, Thu: 4, Fri: 5, Sat: 6 };
  return map[label] ?? new Date(`${dateKey}T12:00:00Z`).getUTCDay();
}

function formatInTimeZone(iso: string, timeZone: string): string {
  try {
    return new Intl.DateTimeFormat("en-US", {
      timeZone,
      weekday: "short",
      month: "short",
      day: "numeric",
      hour: "numeric",
      minute: "2-digit",
    }).format(new Date(iso));
  } catch {
    return new Date(iso).toLocaleString("en-US");
  }
}

function formatDateKeyInTz(utcMs: number, timeZone: string): string {
  const p = getTzParts(utcMs, timeZone);
  return `${String(p.year).padStart(4, "0")}-${String(p.month).padStart(2, "0")}-${String(p.day).padStart(2, "0")}`;
}

function phoneTail10(phone: string): string {
  const digits = String(phone || "").replace(/\D/g, "");
  return digits.length >= 10 ? digits.slice(-10) : digits;
}

function overlaps(aStart: number, aEnd: number, bStart: number, bEnd: number): boolean {
  return aStart < bEnd && aEnd > bStart;
}

function escapeHtml(value: string | null | undefined): string {
  return String(value ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function formatGCalStamp(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  return d.toISOString().replace(/[-:]/g, "").replace(/\.\d{3}Z$/, "Z");
}

function buildGoogleCalendarUrl(params: {
  title: string;
  startIso: string;
  endIso: string;
  details?: string;
  location?: string;
}): string {
  const qs = new URLSearchParams({
    action: "TEMPLATE",
    text: params.title,
  });
  const start = formatGCalStamp(params.startIso);
  const end = formatGCalStamp(params.endIso);
  if (start && end) qs.set("dates", `${start}/${end}`);
  if (params.details) qs.set("details", params.details);
  if (params.location) qs.set("location", params.location);
  return `https://calendar.google.com/calendar/render?${qs.toString()}`;
}

function formatFullInTimeZone(startIso: string, endIso: string, timeZone: string): string {
  try {
    const start = new Date(startIso);
    const end = new Date(endIso);
    const datePart = new Intl.DateTimeFormat("en-US", {
      timeZone,
      weekday: "long",
      month: "long",
      day: "numeric",
      year: "numeric",
    }).format(start);
    const tOpts: Intl.DateTimeFormatOptions = {
      timeZone,
      hour: "numeric",
      minute: "2-digit",
    };
    const startTime = new Intl.DateTimeFormat("en-US", tOpts).format(start);
    const endTime = new Intl.DateTimeFormat("en-US", tOpts).format(end);
    return `${datePart} · ${startTime} – ${endTime}`;
  } catch {
    return formatInTimeZone(startIso, timeZone);
  }
}

function resolveNewLeadStage(stages: any): string {
  if (!Array.isArray(stages) || stages.length === 0) return "new";
  const byId = stages.find((s: any) => String(s?.id || "").trim().toLowerCase() === "new");
  if (byId?.id) return String(byId.id);
  const byLabel = stages.find((s: any) => {
    const label = String(s?.label || s?.name || "").trim().toLowerCase();
    return label === "new lead" || label === "new leads" || label === "new";
  });
  if (byLabel?.id) return String(byLabel.id);
  return stages[0]?.id ? String(stages[0].id) : "new";
}

function buildBookingEmailHtml(params: {
  heading: string;
  subtitle: string;
  rows: Array<{ label: string; value: string }>;
  meetingUrl?: string;
  calendarUrl: string;
}): string {
  const rowsHtml = params.rows
    .filter((r) => Boolean(r.value))
    .map(
      (r) => `
      <tr>
        <td style="padding:10px 0;border-bottom:1px solid #f4f4f5;color:#71717a;font-size:13px;width:130px;vertical-align:top;">${escapeHtml(r.label)}</td>
        <td style="padding:10px 0;border-bottom:1px solid #f4f4f5;color:#09090b;font-size:14px;font-weight:500;vertical-align:top;">${escapeHtml(r.value)}</td>
      </tr>`
    )
    .join("");

  const joinBtn = params.meetingUrl
    ? `<a href="${escapeHtml(params.meetingUrl)}" target="_blank" rel="noreferrer" style="display:inline-block;background:#09090b;color:#ffffff;text-decoration:none;font-size:14px;font-weight:500;padding:11px 20px;border-radius:8px;margin-right:10px;margin-bottom:8px;">Join Meeting</a>`
    : "";

  return `<!DOCTYPE html>
<html lang="en">
<head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"></head>
<body style="margin:0;padding:28px 16px;background:#f4f4f5;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Inter,sans-serif;color:#09090b;">
  <div style="max-width:520px;margin:0 auto;background:#ffffff;border:1px solid #e4e4e7;border-radius:14px;padding:32px 28px;">
    <h1 style="margin:0 0 8px;font-size:20px;font-weight:600;letter-spacing:-0.02em;color:#09090b;">${escapeHtml(params.heading)}</h1>
    <p style="margin:0 0 22px;font-size:14px;line-height:1.55;color:#52525b;">${escapeHtml(params.subtitle)}</p>
    <table style="width:100%;border-collapse:collapse;margin-bottom:24px;">${rowsHtml}</table>
    <div>
      ${joinBtn}
      <a href="${escapeHtml(params.calendarUrl)}" target="_blank" rel="noreferrer" style="display:inline-block;background:#ffffff;color:#09090b;border:1px solid #d4d4d8;text-decoration:none;font-size:14px;font-weight:500;padding:10px 18px;border-radius:8px;margin-bottom:8px;">Add to Calendar</a>
    </div>
  </div>
  <p style="text-align:center;margin:16px 0 0;font-size:12px;color:#a1a1aa;">Powered by simplecrm</p>
</body>
</html>`;
}

async function computeSlotsForDate(params: {
  adminClient: any;
  profile: any;
  hostUser: any;
  activeLink: any;
  dateKey: string;
  hostTz: string;
}): Promise<Array<{ start: string; end: string }>> {
  const { adminClient, profile, hostUser, activeLink, dateKey, hostTz } = params;
  const weekday = getWeekdayInTimeZone(dateKey, hostTz);
  const availDays = Array.isArray(profile.available_days) ? profile.available_days.map(Number) : [1, 2, 3, 4, 5];
  if (!availDays.includes(weekday)) return [];

  const startStr = TIME_RE.test(String(profile.start_time || "")) ? String(profile.start_time) : "10:00";
  const endStr = TIME_RE.test(String(profile.end_time || "")) ? String(profile.end_time) : "18:00";
  const dayStartMs = zonedDateTimeToUtcMs(dateKey, startStr, hostTz);
  const dayEndMs = zonedDateTimeToUtcMs(dateKey, endStr, hostTz);
  const durationMs = (Number(activeLink.duration_minutes) || 30) * 60 * 1000;
  const bufferMs = Math.max(0, Number(profile.buffer_minutes) || 0) * 60 * 1000;
  const nowCutoffMs = Date.now() + MIN_NOTICE_MS;

  if (dayEndMs <= dayStartMs) return [];

  const rangeStartIso = new Date(dayStartMs - 2 * 60 * 60 * 1000).toISOString();
  const rangeEndIso = new Date(dayEndMs + 2 * 60 * 60 * 1000).toISOString();

  const [{ data: busyBookings }, { data: busyFollowUps }] = await Promise.all([
    adminClient
      .from("meeting_bookings")
      .select("start_time, end_time")
      .eq("user_id", profile.user_id)
      .eq("status", "confirmed")
      .lt("start_time", rangeEndIso)
      .gt("end_time", rangeStartIso),
    adminClient
      .from("follow_ups")
      .select("due_date, created_by")
      .eq("company_id", profile.company_id)
      .neq("status", "completed")
      .gte("due_date", rangeStartIso)
      .lte("due_date", rangeEndIso),
  ]);

  const busyIntervals: Array<[number, number]> = [];
  for (const b of busyBookings || []) {
    const s = new Date(b.start_time).getTime();
    const e = new Date(b.end_time).getTime();
    if (Number.isFinite(s) && Number.isFinite(e)) {
      busyIntervals.push([s - bufferMs, e + bufferMs]);
    }
  }

  const hostNameLower = String(hostUser?.name || "").trim().toLowerCase();
  for (const f of busyFollowUps || []) {
    const owner = String(f.created_by || "").trim().toLowerCase();
    if (!owner || (owner !== hostNameLower && owner !== String(profile.user_id).toLowerCase())) {
      continue;
    }
    const s = new Date(f.due_date).getTime();
    if (Number.isFinite(s)) {
      busyIntervals.push([s, s + FOLLOWUP_BUSY_MS]);
    }
  }

  const slots: Array<{ start: string; end: string }> = [];
  for (let t = dayStartMs; t + durationMs <= dayEndMs; t += durationMs) {
    if (t < nowCutoffMs) continue;
    const slotEnd = t + durationMs;
    const blocked = busyIntervals.some(([bs, be]) => overlaps(t, slotEnd, bs, be));
    if (!blocked) {
      slots.push({
        start: new Date(t).toISOString(),
        end: new Date(slotEnd).toISOString(),
      });
    }
  }

  return slots;
}

function addDaysToDateKey(dateKey: string, days: number): string {
  const [y, m, d] = dateKey.split("-").map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d + days));
  return `${dt.getUTCFullYear()}-${String(dt.getUTCMonth() + 1).padStart(2, "0")}-${String(dt.getUTCDate()).padStart(2, "0")}`;
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") {
    return new Response("ok", { headers: corsHeaders });
  }

  const { adminClient } = createServiceClients();

  // ── GET: Public profile, links, or available slots for a date ──────────────
  if (req.method === "GET") {
    try {
      const url = new URL(req.url);
      const handle = String(url.searchParams.get("handle") || "").toLowerCase().trim();
      const slug = String(url.searchParams.get("slug") || "").toLowerCase().trim();
      const dateKey = String(url.searchParams.get("date") || "").trim();

      if (!handle) {
        return jsonResponse({ error: "Missing booking handle." }, 400);
      }

      // Single embedded query for profile + host metadata + links
      const { data: profileRow, error: profErr } = await adminClient
        .from("booking_profiles")
        .select(
          "id, company_id, user_id, handle, display_name, headline, timezone, available_days, start_time, end_time, buffer_minutes, is_active, crm_users:user_id(id, name, avatar_url, job_title), booking_links(id, title, slug, description, duration_minutes, meeting_url, is_active, created_at)"
        )
        .eq("handle", handle)
        .eq("is_active", true)
        .maybeSingle();

      if (profErr || !profileRow) {
        return jsonResponse({ error: "Booking profile not found." }, 404);
      }

      const hostUser = Array.isArray(profileRow.crm_users)
        ? profileRow.crm_users[0]
        : profileRow.crm_users;
      const rawLinks = Array.isArray(profileRow.booking_links) ? profileRow.booking_links : [];
      const activeLinks = rawLinks
        .filter((l: any) => l && l.is_active !== false)
        .sort((a: any, b: any) => new Date(a.created_at || 0).getTime() - new Date(b.created_at || 0).getTime());

      const profile = profileRow;
      const hostTz = safeTimeZone(profile.timezone);

      // Slot calculation mode when ?date=YYYY-MM-DD is provided
      if (dateKey) {
        if (!DATE_KEY_RE.test(dateKey)) {
          return jsonResponse({ error: "Invalid date format. Use YYYY-MM-DD." }, 400);
        }
        const activeLink = slug ? activeLinks.find((l: any) => l.slug === slug) : activeLinks[0];
        if (!activeLink) {
          return jsonResponse({ error: "Meeting link not found." }, 404);
        }

        const slots = await computeSlotsForDate({
          adminClient,
          profile,
          hostUser,
          activeLink,
          dateKey,
          hostTz,
        });

        return jsonResponse({ slots, timezone: hostTz });
      }

      if (slug && !activeLinks.some((l: any) => l.slug === slug)) {
        return jsonResponse({ error: "Meeting link not found." }, 404);
      }

      // On direct /book/:handle/:slug load, precompute initial slots in the same response
      let initialSlots: { date: string; slots: Array<{ start: string; end: string }> } | undefined;
      if (slug) {
        const activeLink = activeLinks.find((l: any) => l.slug === slug);
        if (activeLink) {
          const availDays = Array.isArray(profile.available_days) ? profile.available_days.map(Number) : [1, 2, 3, 4, 5];
          const todayKey = formatDateKeyInTz(Date.now(), hostTz);
          let firstDateKey = "";
          for (let i = 0; i < 14; i++) {
            const candidate = addDaysToDateKey(todayKey, i);
            if (availDays.includes(getWeekdayInTimeZone(candidate, hostTz))) {
              firstDateKey = candidate;
              break;
            }
          }
          if (firstDateKey) {
            const slots = await computeSlotsForDate({
              adminClient,
              profile,
              hostUser,
              activeLink,
              dateKey: firstDateKey,
              hostTz,
            });
            initialSlots = { date: firstDateKey, slots };
          }
        }
      }

      const payload: Record<string, unknown> = {
        profile: {
          handle: profile.handle,
          display_name: profile.display_name || hostUser?.name || "Host",
          headline: profile.headline || hostUser?.job_title || "",
          timezone: hostTz,
          available_days: Array.isArray(profile.available_days) ? profile.available_days : [1, 2, 3, 4, 5],
          start_time: profile.start_time || "10:00",
          end_time: profile.end_time || "18:00",
          buffer_minutes: Number(profile.buffer_minutes) || 0,
          avatar_url: hostUser?.avatar_url || null,
        },
        links: activeLinks.map((l: any) => ({
          id: l.id,
          title: l.title,
          slug: l.slug,
          description: l.description || "",
          duration_minutes: Number(l.duration_minutes) || 30,
          meeting_url: l.meeting_url || "",
        })),
        ...(initialSlots ? { initial_slots: initialSlots } : {}),
      };

      const headers = new Headers({
        ...corsHeaders,
        "Content-Type": "application/json",
        ...(!slug ? { "Cache-Control": "public, max-age=20, stale-while-revalidate=60" } : {}),
      });
      return new Response(JSON.stringify(payload), { status: 200, headers });
    } catch (err: any) {
      console.error("[public-booking] GET error:", err);
      return jsonResponse({ error: err?.message || "Failed to load booking details." }, 500);
    }
  }

  // ── POST: Confirm a new booking ────────────────────────────────────────────
  if (req.method === "POST") {
    try {
      const payload = await req.json().catch(() => ({}));
      const handle = String(payload.handle || "").toLowerCase().trim();
      const slug = String(payload.slug || "").toLowerCase().trim();
      const guestName = String(payload.guest_name || "").trim().slice(0, 120);
      const guestEmail = String(payload.guest_email || "").trim().toLowerCase().slice(0, 160);
      const guestPhone = String(payload.guest_phone || "").trim().slice(0, 40);
      const guestNotes = String(payload.guest_notes || "").trim().slice(0, 1000);
      const guestTz = safeTimeZone(payload.guest_timezone);
      const startMs = new Date(payload.start_time || "").getTime();

      if (!handle || !slug) {
        return jsonResponse({ error: "Missing booking link identifier." }, 400);
      }
      if (!guestName) {
        return jsonResponse({ error: "Please enter your name." }, 400);
      }
      if (!EMAIL_RE.test(guestEmail)) {
        return jsonResponse({ error: "Please enter a valid email address." }, 400);
      }
      if (guestPhone.replace(/\D/g, "").length < 10) {
        return jsonResponse({ error: "Please enter a valid phone number." }, 400);
      }
      if (!Number.isFinite(startMs) || startMs < Date.now() + 5 * 60 * 1000) {
        return jsonResponse({ error: "Please choose an upcoming time slot." }, 400);
      }

      const { data: profile } = await adminClient
        .from("booking_profiles")
        .select("*")
        .eq("handle", handle)
        .eq("is_active", true)
        .maybeSingle();

      if (!profile) {
        return jsonResponse({ error: "Booking profile is no longer available." }, 404);
      }

      const [{ data: link }, { data: hostUser }] = await Promise.all([
        adminClient
          .from("booking_links")
          .select("*")
          .eq("profile_id", profile.id)
          .eq("slug", slug)
          .eq("is_active", true)
          .maybeSingle(),
        adminClient
          .from("crm_users")
          .select("id, name, email, company_id")
          .eq("id", profile.user_id)
          .maybeSingle(),
      ]);

      if (!link) {
        return jsonResponse({ error: "This meeting link is no longer active." }, 404);
      }

      const hostTz = safeTimeZone(profile.timezone);
      const durationMs = (Number(link.duration_minutes) || 30) * 60 * 1000;
      const bufferMs = Math.max(0, Number(profile.buffer_minutes) || 0) * 60 * 1000;
      const endMs = startMs + durationMs;
      const startIso = new Date(startMs).toISOString();
      const endIso = new Date(endMs).toISOString();

      // Re-verify conflict inside buffer window
      const { data: conflicts } = await adminClient
        .from("meeting_bookings")
        .select("id, start_time, end_time")
        .eq("user_id", profile.user_id)
        .eq("status", "confirmed")
        .lt("start_time", new Date(endMs + bufferMs).toISOString())
        .gt("end_time", new Date(startMs - bufferMs).toISOString());

      if (Array.isArray(conflicts) && conflicts.length > 0) {
        return jsonResponse(
          { error: "This time slot is no longer available. Please choose another." },
          409
        );
      }

      const hostName = String(hostUser?.name || profile.display_name || "Host").trim();
      let leadId: string | null = null;
      let followUpId: string | null = null;

      // Optionally match/create a Lead + Follow-up in the host's workspace
      if (link.create_lead_and_followup !== false) {
        try {
          const { data: existingByEmail } = await adminClient
            .from("leads")
            .select("id, name")
            .eq("company_id", profile.company_id)
            .ilike("email", guestEmail)
            .limit(1)
            .maybeSingle();

          if (existingByEmail?.id) {
            leadId = existingByEmail.id;
          } else if (guestPhone) {
            const tail = phoneTail10(guestPhone);
            if (tail.length >= 10) {
              const { data: phoneMatches } = await adminClient
                .from("leads")
                .select("id, phone")
                .eq("company_id", profile.company_id)
                .ilike("phone", `%${tail}%`)
                .limit(5);
              const exact = (phoneMatches || []).find((m: any) => phoneTail10(m.phone) === tail);
              if (exact?.id) leadId = exact.id;
            }
          }

          if (!leadId) {
            const { data: pipelines } = await adminClient
              .from("pipelines")
              .select("id, stages, pipeline_type, is_default, created_at")
              .eq("company_id", profile.company_id)
              .order("is_default", { ascending: false })
              .order("created_at", { ascending: true });

            const explicitPipeline = link.pipeline_id
              ? (pipelines || []).find((p: any) => p.id === link.pipeline_id)
              : null;
            const targetPipeline =
              explicitPipeline ||
              (pipelines || []).find((p: any) => !p.pipeline_type || p.pipeline_type === "sales") ||
              (pipelines || [])[0];

            const firstStage = resolveNewLeadStage(targetPipeline?.stages);

            const nowIso = new Date().toISOString();
            const { data: insertedLead } = await adminClient
              .from("leads")
              .insert([{
                company_id: profile.company_id,
                pipeline_id: targetPipeline?.id || null,
                stage: firstStage,
                name: guestName,
                email: guestEmail,
                phone: guestPhone,
                assigned_to: hostName,
                form_name: "Booking Link",
                notes: guestNotes,
                custom_fields: {
                  booking_link: link.title,
                  booking_handle: profile.handle,
                  booked_start_time: startIso,
                },
                date: formatDateKeyInTz(Date.now(), hostTz),
                created_at: nowIso,
              }])
              .select("id")
              .maybeSingle();

            if (insertedLead?.id) leadId = insertedLead.id;
          }

          const followUpDesc = [
            guestNotes ? guestNotes : "",
            link.meeting_url ? `Join online: ${link.meeting_url}` : "",
          ].filter(Boolean).join("\n");

          const { data: insertedFu } = await adminClient
            .from("follow_ups")
            .insert([{
              company_id: profile.company_id,
              lead_id: leadId,
              lead_name: guestName,
              lead_phone: guestPhone,
              lead_email: guestEmail,
              title: link.title,
              description: followUpDesc,
              due_date: startIso,
              status: "pending",
              created_by: hostName,
            }])
            .select("id")
            .maybeSingle();

          if (insertedFu?.id) followUpId = insertedFu.id;
        } catch (crmErr) {
          console.warn("[public-booking] Optional lead/follow-up creation failed:", crmErr);
        }
      }

      const { data: booking, error: bookErr } = await adminClient
        .from("meeting_bookings")
        .insert([{
          company_id: profile.company_id,
          user_id: profile.user_id,
          booking_link_id: link.id,
          link_title: link.title,
          meeting_url: link.meeting_url || "",
          guest_name: guestName,
          guest_email: guestEmail,
          guest_phone: guestPhone,
          guest_notes: guestNotes,
          guest_timezone: guestTz,
          start_time: startIso,
          end_time: endIso,
          status: "confirmed",
          lead_id: leadId,
          follow_up_id: followUpId,
        }])
        .select("id, link_title, meeting_url, start_time, end_time, guest_name, guest_email, guest_notes")
        .single();

      if (bookErr || !booking) {
        console.error("[public-booking] Booking insert error:", bookErr);
        return jsonResponse({ error: bookErr?.message || "Failed to save booking." }, 500);
      }

      // Send in-app notification to the host
      try {
        const displayWhen = formatInTimeZone(startIso, hostTz);
        await adminClient.from("user_notifications").insert([{
          company_id: profile.company_id,
          user_id: profile.user_id,
          event_type: "meeting_booked",
          type: "info",
          title: `New booking: ${guestName}`,
          message: `${link.title} · ${displayWhen}`,
          lead_id: leadId,
          dedup_key: `meeting_booked:${booking.id}:${profile.user_id}`,
          metadata: {
            action_tab: "calendar",
            booking_id: booking.id,
            start_time: startIso,
          },
        }]);
      } catch (notifErr) {
        console.warn("[public-booking] Notification insert error:", notifErr);
      }

      // Send confirmation emails to guest & host (non-blocking)
      try {
        const hostDisplayName = String(profile.display_name || hostName).trim();
        const calDetails = [
          link.meeting_url ? `Join online: ${link.meeting_url}` : "",
          guestNotes ? `Notes: ${guestNotes}` : "",
        ].filter(Boolean).join("\n\n");
        const calendarUrl = buildGoogleCalendarUrl({
          title: `${link.title} with ${hostDisplayName}`,
          startIso,
          endIso,
          details: calDetails,
          location: link.meeting_url || "",
        });

        const guestWhen = formatFullInTimeZone(startIso, endIso, guestTz);
        const hostWhen = formatFullInTimeZone(startIso, endIso, hostTz);
        const emailJobs: Promise<unknown>[] = [];

        emailJobs.push(
          sendSystemResendEmail({
            adminClient,
            companyId: profile.company_id,
            to: [guestEmail],
            subject: `Confirmed: ${link.title} with ${hostDisplayName}`,
            html: buildBookingEmailHtml({
              heading: "Your meeting is confirmed",
              subtitle: `You're booked for ${link.title} with ${hostDisplayName}.`,
              rows: [
                { label: "When", value: guestWhen },
                { label: "Timezone", value: guestTz.replace(/_/g, " ") },
                { label: "Host", value: hostDisplayName },
                ...(guestNotes ? [{ label: "Your note", value: guestNotes }] : []),
              ],
              meetingUrl: link.meeting_url || "",
              calendarUrl,
            }),
            templateName: "Booking Confirmation (Guest)",
            fromNameOverride: hostDisplayName,
          })
        );

        const hostEmail = String(hostUser?.email || "").trim().toLowerCase();
        if (hostEmail && EMAIL_RE.test(hostEmail) && hostEmail !== guestEmail) {
          emailJobs.push(
            sendSystemResendEmail({
              adminClient,
              companyId: profile.company_id,
              to: [hostEmail],
              subject: `New booking: ${guestName} — ${link.title}`,
              html: buildBookingEmailHtml({
                heading: `New booking from ${guestName}`,
                subtitle: `${guestName} booked ${link.title} via your booking link. The lead and follow-up are already in your CRM.`,
                rows: [
                  { label: "When", value: hostWhen },
                  { label: "Guest", value: guestName },
                  { label: "Email", value: guestEmail },
                  ...(guestPhone ? [{ label: "Phone", value: guestPhone }] : []),
                  ...(guestNotes ? [{ label: "Note", value: guestNotes }] : []),
                ],
                meetingUrl: link.meeting_url || "",
                calendarUrl,
              }),
              templateName: "Booking Confirmation (Host)",
            })
          );
        }

        const results = await Promise.allSettled(emailJobs);
        for (const r of results) {
          if (r.status === "rejected") {
            console.warn("[public-booking] Confirmation email failed:", r.reason);
          } else if (r.value && typeof r.value === "object" && (r.value as any).sent === false) {
            console.warn("[public-booking] Confirmation email skipped:", (r.value as any).reason);
          }
        }
      } catch (mailErr) {
        console.warn("[public-booking] Email dispatch error:", mailErr);
      }

      return jsonResponse({
        booking: {
          ...booking,
          host_name: profile.display_name || hostName,
          host_timezone: hostTz,
          guest_timezone: guestTz,
        },
      }, 201);
    } catch (err: any) {
      console.error("[public-booking] POST error:", err);
      return jsonResponse({ error: err?.message || "Failed to confirm booking." }, 500);
    }
  }

  return jsonResponse({ error: "Method not allowed" }, 405);
});
