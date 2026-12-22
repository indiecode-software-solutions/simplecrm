import type { SupabaseClient } from "jsr:@supabase/supabase-js@2";

export interface ExistingLeadMatch {
  id: string;
  company_id: string;
  name?: string | null;
  phone?: string | null;
  email?: string | null;
  city?: string | null;
  notes?: string | null;
  stage?: string | null;
  pipeline_id?: string | null;
  assigned_to?: string | null;
  form_id?: string | null;
  form_name?: string | null;
  leadgen_id?: string | null;
  custom_fields?: Record<string, any> | null;
  created_at?: string | null;
}

export interface ActiveCompanyUser {
  id?: string;
  name?: string | null;
  email?: string | null;
}

export interface ContactLookupResult {
  samePipelineMatch: ExistingLeadMatch | null;
  crossPipelineMatch: ExistingLeadMatch | null;
  activeUsers: ActiveCompanyUser[];
}

function escapeIlikeLiteral(raw: string): string {
  return String(raw || "")
    .replace(/\\/g, "\\\\")
    .replace(/%/g, "\\%")
    .replace(/_/g, "\\_");
}

/**
 * Normalizes an email address for exact case-insensitive matching.
 * Returns "" if empty or clearly not an email address.
 */
export function normalizeEmailForMatch(raw?: string | null): string {
  const cleaned = String(raw || "").trim().toLowerCase();
  if (!cleaned || cleaned.length < 5 || !cleaned.includes("@")) return "";
  const parts = cleaned.split("@");
  if (parts.length !== 2 || !parts[0] || !parts[1] || !parts[1].includes(".")) return "";
  return cleaned;
}

/**
 * Extracts normalized phone digits (last 10 digits when >= 10, or raw digits when 7..9).
 * Rejects obvious placeholder numbers (e.g. 0000000000, 9999999999, 1234567890)
 * so unrelated test/dummy entries never falsely collide.
 */
export function normalizePhoneLast10(raw?: string | null): string {
  const digits = String(raw || "").replace(/\D/g, "");
  if (digits.length < 7) return "";
  const normalized = digits.length >= 10 ? digits.slice(-10) : digits;

  // Ignore repeated-digit placeholders (e.g. 0000000000, 9999999999)
  if (/^(\d)\1+$/.test(normalized)) return "";
  // Ignore sequential test placeholders
  if (normalized === "1234567890" || normalized === "0123456789" || normalized === "9876543210") {
    return "";
  }
  return normalized;
}

/**
 * Returns canonical active user name if candidateAssignee belongs to an active
 * crm_users record for this company; otherwise returns null.
 */
export function resolveActiveCompanyOwner(
  candidateAssignee?: string | null,
  activeUsers: ActiveCompanyUser[] = []
): ActiveCompanyUser | null {
  const cleaned = String(candidateAssignee || "").trim();
  if (!cleaned) return null;
  const lower = cleaned.toLowerCase();
  if (lower === "unassigned" || lower === "none" || lower === "null") return null;

  for (const u of activeUsers) {
    const uName = String(u?.name || "").trim().toLowerCase();
    const uEmail = String(u?.email || "").trim().toLowerCase();
    const uId = String(u?.id || "").trim().toLowerCase();
    if ((uName && lower === uName) || (uEmail && lower === uEmail) || (uId && lower === uId)) {
      return u;
    }
  }
  return null;
}

function pickBestLead(
  candidates: ExistingLeadMatch[],
  activeUsers: ActiveCompanyUser[]
): ExistingLeadMatch | null {
  if (candidates.length === 0) return null;

  const sorted = [...candidates].sort((a, b) => {
    const aHasActive = resolveActiveCompanyOwner(a.assigned_to, activeUsers) ? 1 : 0;
    const bHasActive = resolveActiveCompanyOwner(b.assigned_to, activeUsers) ? 1 : 0;
    if (bHasActive !== aHasActive) return bHasActive - aHasActive;

    const aTime = a.created_at ? new Date(a.created_at).getTime() : 0;
    const bTime = b.created_at ? new Date(b.created_at).getTime() : 0;
    return bTime - aTime;
  });

  return sorted[0];
}

/**
 * Fail-open company-scoped duplicate contact lookup.
 * Checks normalized email (exact) and normalized last-10 phone digits (tolerant of spaces/dashes).
 * Returns separate matches for the target pipeline vs. other pipelines so callers can:
 *   - consolidate same-pipeline duplicates into the existing lead, and
 *   - keep the same active owner (sticky owner) on cross-pipeline leads.
 */
export async function findExistingLeadByContact(params: {
  adminClient: SupabaseClient;
  companyId: string;
  email?: string | null;
  phone?: string | null;
  targetPipelineId?: string | null;
}): Promise<ContactLookupResult> {
  const { adminClient, companyId, email, phone, targetPipelineId } = params;
  const empty: ContactLookupResult = {
    samePipelineMatch: null,
    crossPipelineMatch: null,
    activeUsers: [],
  };

  if (!companyId) return empty;

  const cleanEmail = normalizeEmailForMatch(email);
  const last10Phone = normalizePhoneLast10(phone);
  if (!cleanEmail && !last10Phone) return empty;

  try {
    // Load active crm_users once so we prefer active owners & ignore deleted reps
    let activeUsers: ActiveCompanyUser[] = [];
    try {
      const { data: usersData } = await adminClient
        .from("crm_users")
        .select("id, name, email")
        .eq("company_id", companyId);
      if (Array.isArray(usersData)) activeUsers = usersData;
    } catch {
      // Non-fatal: continue lookup without active user preference
    }

    const byId = new Map<string, ExistingLeadMatch>();
    const selectCols =
      "id, company_id, name, phone, email, city, notes, stage, pipeline_id, assigned_to, form_id, form_name, leadgen_id, custom_fields, created_at";

    // 1. Email lookup (strictly verified after case-insensitive query)
    if (cleanEmail) {
      const { data: emailRows, error: emailErr } = await adminClient
        .from("leads")
        .select(selectCols)
        .eq("company_id", companyId)
        .ilike("email", escapeIlikeLiteral(cleanEmail))
        .order("created_at", { ascending: false })
        .limit(10);

      if (emailErr) {
        console.warn("[LeadDedup] Email lookup warning:", emailErr.message);
      } else if (Array.isArray(emailRows)) {
        for (const row of emailRows) {
          if (row?.id && normalizeEmailForMatch(row.email) === cleanEmail) {
            byId.set(row.id, row as ExistingLeadMatch);
          }
        }
      }
    }

    // 2. Phone lookup: fast exact suffix first, formatted wildcard fallback if needed
    if (last10Phone) {
      const { data: suffixRows, error: suffixErr } = await adminClient
        .from("leads")
        .select(selectCols)
        .eq("company_id", companyId)
        .ilike("phone", `%${last10Phone}`)
        .order("created_at", { ascending: false })
        .limit(10);

      let matchedAnyPhone = false;
      if (suffixErr) {
        console.warn("[LeadDedup] Phone suffix lookup warning:", suffixErr.message);
      } else if (Array.isArray(suffixRows)) {
        for (const row of suffixRows) {
          if (row?.id && normalizePhoneLast10(row.phone) === last10Phone) {
            byId.set(row.id, row as ExistingLeadMatch);
            matchedAnyPhone = true;
          }
        }
      }

      // Fallback catches formatted phones like "+91 91067 54573", "+91-91067-54573", or trailing whitespace
      if (!matchedAnyPhone) {
        const spacedPattern = `%${last10Phone.split("").join("%")}%`;
        const { data: fuzzyRows, error: fuzzyErr } = await adminClient
          .from("leads")
          .select(selectCols)
          .eq("company_id", companyId)
          .ilike("phone", spacedPattern)
          .order("created_at", { ascending: false })
          .limit(25);

        if (fuzzyErr) {
          console.warn("[LeadDedup] Formatted phone lookup warning:", fuzzyErr.message);
        } else if (Array.isArray(fuzzyRows)) {
          for (const row of fuzzyRows) {
            if (row?.id && normalizePhoneLast10(row.phone) === last10Phone) {
              byId.set(row.id, row as ExistingLeadMatch);
            }
          }
        }
      }
    }

    const allMatches = Array.from(byId.values());
    if (allMatches.length === 0) {
      return { samePipelineMatch: null, crossPipelineMatch: null, activeUsers };
    }

    const targetPipe = targetPipelineId ? String(targetPipelineId) : null;
    const samePipeCandidates = targetPipe
      ? allMatches.filter((m) => String(m.pipeline_id || "") === targetPipe)
      : allMatches;
    const crossPipeCandidates = targetPipe
      ? allMatches.filter((m) => String(m.pipeline_id || "") !== targetPipe)
      : [];

    return {
      samePipelineMatch: pickBestLead(samePipeCandidates, activeUsers),
      crossPipelineMatch: pickBestLead(crossPipeCandidates, activeUsers),
      activeUsers,
    };
  } catch (err: any) {
    // Strictly fail-open: never drop an incoming lead due to a dedup error
    console.warn("[LeadDedup] Unexpected error (failing open):", err?.message || err);
    return empty;
  }
}

/**
 * Sends a deduplicated in-app / push notification to the existing active owner
 * when their lead submits another form in the same pipeline.
 */
export async function notifyExistingOwnerOnResubmission(params: {
  adminClient: SupabaseClient;
  companyId: string;
  existingLead: ExistingLeadMatch;
  activeUsers: ActiveCompanyUser[];
  formName: string;
  sourceLabel: string;
  dedupKeySuffix: string;
  logPrefix?: string;
}): Promise<void> {
  const {
    adminClient,
    companyId,
    existingLead,
    activeUsers,
    formName,
    sourceLabel,
    dedupKeySuffix,
    logPrefix = "[LeadDedup]",
  } = params;

  try {
    const owner = resolveActiveCompanyOwner(existingLead.assigned_to, activeUsers);
    if (!owner?.id) return;

    const leadDisplay = String(existingLead.name || "A lead").trim();
    const safeForm = String(formName || sourceLabel).trim();

    const { error } = await adminClient.from("user_notifications").insert({
      company_id: companyId,
      user_id: owner.id,
      event_type: "lead_resubmitted",
      type: "info",
      title: `Repeat inquiry: ${leadDisplay}`,
      message: `${leadDisplay} submitted "${safeForm}" again (${sourceLabel}).`,
      lead_id: existingLead.id,
      pipeline_id: existingLead.pipeline_id || null,
      dedup_key: `lead_resubmit:${dedupKeySuffix}:${owner.id}`,
      metadata: {
        source: sourceLabel,
        form_name: safeForm,
      },
    });

    if (error && error.code !== "23505") {
      console.warn(`${logPrefix} Resubmission notification warning:`, error.message);
    }
  } catch (err: any) {
    console.warn(`${logPrefix} Resubmission notification error:`, err?.message || err);
  }
}
