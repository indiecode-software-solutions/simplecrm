import {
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
import { dispatchEntryStageAutomations } from "../_shared/stageAutomations.ts";

const MAX_ROWS_PER_SYNC = 200;

interface ParsedSheetUrl {
  spreadsheetId: string;
  sheetGid: string;
  csvUrl: string;
}

interface GoogleServiceAccount {
  client_email: string;
  private_key: string;
}

interface SheetTabInfo {
  sheetId: string;
  title: string;
}

const GOOGLE_SHEETS_SCOPE = "https://www.googleapis.com/auth/spreadsheets.readonly";
let cachedGoogleToken: { token: string; expiresAtMs: number; email: string } | null = null;

function getServiceAccountConfig(): GoogleServiceAccount | null {
  const rawJson = (Deno.env.get("GOOGLE_SERVICE_ACCOUNT_JSON") || "").trim();
  if (rawJson) {
    try {
      const parsed = JSON.parse(rawJson);
      const client_email = String(parsed?.client_email || "").trim();
      const private_key = String(parsed?.private_key || "").replace(/\\n/g, "\n").trim();
      if (client_email && private_key) {
        return { client_email, private_key };
      }
    } catch {
      console.warn("[google-sheets-sync] Failed to parse GOOGLE_SERVICE_ACCOUNT_JSON");
    }
  }

  const email = (Deno.env.get("GOOGLE_SERVICE_ACCOUNT_EMAIL") || "").trim();
  const key = (Deno.env.get("GOOGLE_SERVICE_ACCOUNT_PRIVATE_KEY") || "").replace(/\\n/g, "\n").trim();
  if (email && key) {
    return { client_email: email, private_key: key };
  }
  return null;
}

function base64UrlEncode(input: Uint8Array | string): string {
  const bytes = typeof input === "string" ? new TextEncoder().encode(input) : input;
  let binary = "";
  for (let i = 0; i < bytes.length; i++) binary += String.fromCharCode(bytes[i]);
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/g, "");
}

function pemToArrayBuffer(pem: string): ArrayBuffer {
  const cleaned = pem
    .replace(/-----BEGIN [A-Z ]+-----/g, "")
    .replace(/-----END [A-Z ]+-----/g, "")
    .replace(/\s+/g, "");
  const binary = atob(cleaned);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
  return bytes.buffer;
}

async function getGoogleAccessToken(sa: GoogleServiceAccount): Promise<string> {
  if (
    cachedGoogleToken &&
    cachedGoogleToken.email === sa.client_email &&
    cachedGoogleToken.expiresAtMs > Date.now() + 60_000
  ) {
    return cachedGoogleToken.token;
  }

  const nowSec = Math.floor(Date.now() / 1000);
  const headerB64 = base64UrlEncode(JSON.stringify({ alg: "RS256", typ: "JWT" }));
  const claimB64 = base64UrlEncode(
    JSON.stringify({
      iss: sa.client_email,
      scope: GOOGLE_SHEETS_SCOPE,
      aud: "https://oauth2.googleapis.com/token",
      iat: nowSec,
      exp: nowSec + 3600,
    })
  );
  const unsigned = `${headerB64}.${claimB64}`;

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
    new TextEncoder().encode(unsigned)
  );
  const assertion = `${unsigned}.${base64UrlEncode(new Uint8Array(signature))}`;

  const tokenRes = await fetch("https://oauth2.googleapis.com/token", {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      grant_type: "urn:ietf:params:oauth:grant-type:jwt-bearer",
      assertion,
    }),
  });
  const tokenData = await tokenRes.json().catch(() => ({}));
  if (!tokenRes.ok || !tokenData?.access_token) {
    throw new Error(tokenData?.error_description || tokenData?.error || "Failed to authenticate with Google API.");
  }

  cachedGoogleToken = {
    token: String(tokenData.access_token),
    expiresAtMs: Date.now() + 50 * 60 * 1000,
    email: sa.client_email,
  };
  return cachedGoogleToken.token;
}

async function fetchSheetViaGoogleApi(
  spreadsheetId: string,
  sheetGid: string,
  sa: GoogleServiceAccount
) {
  const token = await getGoogleAccessToken(sa);
  const metaRes = await fetch(
    `https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(spreadsheetId)}?fields=properties.title,sheets(properties(sheetId,title))`,
    { headers: { Authorization: `Bearer ${token}` } }
  );

  if (metaRes.status === 403) {
    throw new Error(
      `Access denied. Open your Google Sheet → Share → add ${sa.client_email} as Viewer, then try again.`
    );
  }
  if (metaRes.status === 404) {
    throw new Error(
      `Google Sheet not found. Verify the URL and make sure ${sa.client_email} has Viewer access.`
    );
  }
  const metaData = await metaRes.json().catch(() => ({}));
  if (!metaRes.ok) {
    throw new Error(metaData?.error?.message || `Google Sheets API error (HTTP ${metaRes.status}).`);
  }

  const spreadsheetTitle = String(metaData?.properties?.title || "").trim();
  const rawSheets = Array.isArray(metaData?.sheets) ? metaData.sheets : [];
  const availableTabs: SheetTabInfo[] = rawSheets
    .map((s: any) => ({
      sheetId: String(s?.properties?.sheetId ?? "0"),
      title: String(s?.properties?.title || "Sheet1"),
    }))
    .filter((t: SheetTabInfo) => Boolean(t.title));

  if (availableTabs.length === 0) {
    return {
      spreadsheetId,
      sheetGid: sheetGid || "0",
      csvUrl: "",
      spreadsheetTitle,
      tabTitle: "",
      availableTabs,
      headers: [] as string[],
      rows: [] as string[][],
    };
  }

  const matchedTab =
    availableTabs.find((t) => t.sheetId === String(sheetGid || "0")) || availableTabs[0];
  const escapedTitle = matchedTab.title.replace(/'/g, "''");
  const valuesRes = await fetch(
    `https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(spreadsheetId)}/values/${encodeURIComponent(`'${escapedTitle}'`)}?majorDimension=ROWS&valueRenderOption=FORMATTED_VALUE`,
    { headers: { Authorization: `Bearer ${token}` } }
  );

  const valuesData = await valuesRes.json().catch(() => ({}));
  if (!valuesRes.ok) {
    throw new Error(valuesData?.error?.message || `Could not read tab "${matchedTab.title}".`);
  }

  const matrix = Array.isArray(valuesData?.values) ? valuesData.values : [];
  if (matrix.length === 0) {
    return {
      spreadsheetId,
      sheetGid: matchedTab.sheetId,
      csvUrl: "",
      spreadsheetTitle,
      tabTitle: matchedTab.title,
      availableTabs,
      headers: [] as string[],
      rows: [] as string[][],
    };
  }

  const headers = matrix[0].map((h: unknown) => String(h ?? "").trim());
  const rows = matrix
    .slice(1)
    .map((r: unknown[]) => headers.map((_: string, idx: number) => String(r?.[idx] ?? "").trim()))
    .filter((r: string[]) => r.some((val: string) => val.length > 0));

  return {
    spreadsheetId,
    sheetGid: matchedTab.sheetId,
    csvUrl: "",
    spreadsheetTitle,
    tabTitle: matchedTab.title,
    availableTabs,
    headers,
    rows,
  };
}

function parseGoogleSheetUrl(rawUrl: string): ParsedSheetUrl | null {
  const trimmed = String(rawUrl || "").trim();
  if (!trimmed) return null;

  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    return null;
  }

  if (parsed.protocol !== "https:" && parsed.protocol !== "http:") return null;
  const host = parsed.hostname.toLowerCase();
  if (!host.endsWith("docs.google.com") && !host.endsWith("googleusercontent.com")) {
    return null;
  }

  // Handle published-to-web CSV URLs directly
  const isPublishedCsv =
    parsed.pathname.includes("/pub") &&
    (parsed.searchParams.get("output") === "csv" || parsed.searchParams.get("format") === "csv");
  if (isPublishedCsv) {
    const idMatch = parsed.pathname.match(/\/d\/(?:e\/)?([a-zA-Z0-9-_]+)/);
    const spreadsheetId = idMatch ? idMatch[1] : `pub_${Date.now()}`;
    const sheetGid = parsed.searchParams.get("gid") || "0";
    return { spreadsheetId, sheetGid, csvUrl: parsed.toString() };
  }

  const idMatch = parsed.pathname.match(/\/spreadsheets\/d\/([a-zA-Z0-9-_]+)/);
  if (!idMatch || !idMatch[1]) return null;
  const spreadsheetId = idMatch[1];

  let sheetGid = parsed.searchParams.get("gid") || "";
  if (!sheetGid && parsed.hash) {
    const hashMatch = parsed.hash.match(/gid=(\d+)/);
    if (hashMatch) sheetGid = hashMatch[1];
  }
  if (!sheetGid) sheetGid = "0";

  const csvUrl = `https://docs.google.com/spreadsheets/d/${encodeURIComponent(spreadsheetId)}/export?format=csv&gid=${encodeURIComponent(sheetGid)}`;
  return { spreadsheetId, sheetGid, csvUrl };
}

/**
 * RFC-4180 CSV parser supporting quoted fields, escaped quotes, embedded commas, and multiline cells.
 */
function parseCsv(rawText: string): string[][] {
  const text = rawText.replace(/^\uFEFF/, "");
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = "";
  let inQuotes = false;

  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    const next = text[i + 1];

    if (inQuotes) {
      if (ch === '"' && next === '"') {
        cell += '"';
        i++;
      } else if (ch === '"') {
        inQuotes = false;
      } else {
        cell += ch;
      }
      continue;
    }

    if (ch === '"') {
      inQuotes = true;
    } else if (ch === ",") {
      row.push(cell);
      cell = "";
    } else if (ch === "\r" && next === "\n") {
      row.push(cell);
      rows.push(row);
      row = [];
      cell = "";
      i++;
    } else if (ch === "\n" || ch === "\r") {
      row.push(cell);
      rows.push(row);
      row = [];
      cell = "";
    } else {
      cell += ch;
    }
  }

  if (cell.length > 0 || row.length > 0) {
    row.push(cell);
    rows.push(row);
  }

  return rows;
}

async function fetchSheetRows(
  sheetUrl: string,
  spreadsheetId?: string,
  sheetGid?: string,
  preferredGid?: string
) {
  let target: ParsedSheetUrl | null = parseGoogleSheetUrl(sheetUrl);
  if (!target && spreadsheetId) {
    const gid = preferredGid || sheetGid || "0";
    target = {
      spreadsheetId,
      sheetGid: gid,
      csvUrl: `https://docs.google.com/spreadsheets/d/${encodeURIComponent(spreadsheetId)}/export?format=csv&gid=${encodeURIComponent(gid)}`,
    };
  }
  if (!target) {
    throw new Error("Invalid Google Sheet URL. Paste the full link from docs.google.com/spreadsheets/...");
  }

  const effectiveGid = preferredGid || target.sheetGid || "0";
  const sa = getServiceAccountConfig();
  if (sa && target.spreadsheetId && !target.spreadsheetId.startsWith("pub_")) {
    return await fetchSheetViaGoogleApi(target.spreadsheetId, effectiveGid, sa);
  }

  const csvUrl = target.csvUrl.includes("/pub")
    ? target.csvUrl
    : `https://docs.google.com/spreadsheets/d/${encodeURIComponent(target.spreadsheetId)}/export?format=csv&gid=${encodeURIComponent(effectiveGid)}`;

  const res = await fetch(csvUrl, {
    method: "GET",
    redirect: "follow",
    headers: { Accept: "text/csv,text/plain;q=0.9,*/*;q=0.1" },
  });

  if (!res.ok) {
    throw new Error(
      `Google Sheets returned HTTP ${res.status}. Make sure the sheet is shared as "Anyone with the link → Viewer".`
    );
  }

  const contentType = (res.headers.get("content-type") || "").toLowerCase();
  const bodyText = await res.text();
  const trimmedStart = bodyText.trimStart().slice(0, 200).toLowerCase();

  if (
    contentType.includes("text/html") ||
    trimmedStart.startsWith("<!doctype html") ||
    trimmedStart.startsWith("<html")
  ) {
    throw new Error(
      'Cannot read this Google Sheet because it is private. In Google Sheets click Share → General access → "Anyone with the link" (Viewer), then try again.'
    );
  }

  const matrix = parseCsv(bodyText);
  if (matrix.length === 0) {
    return {
      ...target,
      sheetGid: effectiveGid,
      spreadsheetTitle: "",
      tabTitle: "",
      availableTabs: [] as SheetTabInfo[],
      headers: [] as string[],
      rows: [] as string[][],
    };
  }

  const headers = matrix[0].map((h) => String(h || "").trim());
  const rows = matrix
    .slice(1)
    .map((r) => headers.map((_, idx) => String(r[idx] ?? "").trim()))
    .filter((r) => r.some((val) => val.length > 0));

  return {
    ...target,
    sheetGid: effectiveGid,
    spreadsheetTitle: "",
    tabTitle: "",
    availableTabs: [] as SheetTabInfo[],
    headers,
    rows,
  };
}

function normHeader(h: string): string {
  return String(h || "")
    .trim()
    .toLowerCase()
    .replace(/[\s\-./]+/g, "_")
    .replace(/_+/g, "_")
    .replace(/^_|_$/g, "");
}

function suggestColumnMapping(headers: string[]): Record<string, string> {
  const candidates: Record<string, string[]> = {
    name: ["full_name", "name", "lead_name", "customer_name", "contact_name", "first_name", "your_name"],
    phone: ["phone_number", "phone", "mobile_number", "mobile", "whatsapp", "whatsapp_number", "contact_number", "tel", "telephone"],
    email: ["email", "email_address", "work_email", "mail"],
    city: ["city", "location", "town", "state", "address"],
    notes: ["notes", "note", "comments", "comment", "message", "requirements", "requirement", "description", "query"],
    external_id: ["id", "lead_id", "leadgen_id", "row_id", "external_id", "meta_lead_id"],
    created_time: ["created_time", "timestamp", "created_at", "date", "submitted_at"],
    campaign_name: ["campaign_name", "campaign", "utm_campaign"],
    adset_name: ["adset_name", "ad_set_name", "adset"],
    ad_name: ["ad_name", "ad"],
    form_name: ["form_name", "form"],
  };

  const normalized = headers.map((raw) => ({ raw, key: normHeader(raw) }));
  const mapping: Record<string, string> = {};

  for (const [field, aliasList] of Object.entries(candidates)) {
    let found = "";
    for (const alias of aliasList) {
      const exact = normalized.find((h) => h.key === alias);
      if (exact) {
        found = exact.raw;
        break;
      }
    }
    if (!found && field !== "external_id" && field !== "ad_name") {
      for (const alias of aliasList) {
        const partial = normalized.find((h) => h.key.includes(alias));
        if (partial) {
          found = partial.raw;
          break;
        }
      }
    }
    if (found) mapping[field] = found;
  }

  return mapping;
}

function cleanMetaPhone(raw: string): string {
  let s = String(raw || "").trim();
  if (/^p:/i.test(s)) s = s.replace(/^p:/i, "").trim();
  return s;
}

async function sha256Hex(input: string): Promise<string> {
  const bytes = new TextEncoder().encode(input);
  const digest = await crypto.subtle.digest("SHA-256", bytes);
  return Array.from(new Uint8Array(digest))
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
}

async function computeRowKey(
  headers: string[],
  rowValues: string[],
  externalIdCol: string
): Promise<string> {
  if (externalIdCol) {
    const idx = headers.indexOf(externalIdCol);
    if (idx >= 0) {
      const extVal = String(rowValues[idx] || "").trim();
      if (extVal) return `ext:${extVal}`;
    }
  }
  const pairs = headers
    .map((h, i) => `${normHeader(h)}=${String(rowValues[i] || "").trim().toLowerCase()}`)
    .sort()
    .join("|");
  const hash = await sha256Hex(pairs);
  return `row:${hash}`;
}

function resolveEntryStage(stages: any, preferredStageId?: string | null): string {
  if (!Array.isArray(stages) || stages.length === 0) return preferredStageId || "new";
  if (preferredStageId) {
    const exact = stages.find((s: any) => String(s?.id || "") === String(preferredStageId));
    if (exact?.id) return String(exact.id);
  }
  const byId = stages.find((s: any) => String(s?.id || "").trim().toLowerCase() === "new");
  if (byId?.id) return String(byId.id);
  const byLabel = stages.find((s: any) => {
    const label = String(s?.label || s?.name || "").trim().toLowerCase();
    return label === "new lead" || label === "new leads" || label === "new";
  });
  if (byLabel?.id) return String(byLabel.id);
  return stages[0]?.id ? String(stages[0].id) : "new";
}

async function loadExistingRowKeys(adminClient: any, connectionId: string): Promise<Set<string>> {
  const existing = new Set<string>();
  const { data } = await adminClient
    .from("google_sheet_synced_rows")
    .select("row_key")
    .eq("connection_id", connectionId)
    .limit(20000);
  for (const r of data || []) {
    if (r?.row_key) existing.add(String(r.row_key));
  }
  return existing;
}

async function syncSingleConnection(adminClient: any, connection: Record<string, any>) {
  const companyId = String(connection.company_id);
  const connId = String(connection.id);
  const nowIso = new Date().toISOString();

  const { data: company } = await adminClient
    .from("companies")
    .select("id, subscription_status, trial_ends_at, is_billing_exempt, current_period_end")
    .eq("id", companyId)
    .maybeSingle();

  if (!isCompanySubscriptionActive(company, { allowPastDue: true })) {
    return { connection_id: connId, skipped: true, reason: "inactive_subscription", imported: 0, duplicates: 0 };
  }

  let sheetData;
  try {
    sheetData = await fetchSheetRows(
      connection.sheet_url,
      connection.spreadsheet_id,
      connection.sheet_gid
    );
  } catch (err: any) {
    const errMsg = err?.message || "Failed to fetch Google Sheet.";
    await adminClient
      .from("google_sheet_connections")
      .update({ last_error: errMsg, updated_at: nowIso })
      .eq("id", connId);
    return { connection_id: connId, error: errMsg, imported: 0, duplicates: 0 };
  }

  const { headers, rows } = sheetData;
  if (headers.length === 0) {
    await adminClient
      .from("google_sheet_connections")
      .update({
        detected_headers: [],
        last_row_count: 0,
        last_synced_at: nowIso,
        last_error: null,
        updated_at: nowIso,
      })
      .eq("id", connId);
    return { connection_id: connId, imported: 0, duplicates: 0, row_count: 0 };
  }

  const storedMapping =
    connection.column_mapping && typeof connection.column_mapping === "object"
      ? (connection.column_mapping as Record<string, string>)
      : {};
  const autoMapping = suggestColumnMapping(headers);
  const mapping: Record<string, string> = { ...autoMapping };
  for (const [k, v] of Object.entries(storedMapping)) {
    if (v && headers.includes(v)) mapping[k] = v;
  }

  const existingKeys = await loadExistingRowKeys(adminClient, connId);
  const mappedHeaderSet = new Set(Object.values(mapping).filter(Boolean));
  const externalIdCol = mapping.external_id || "";

  // Resolve target pipeline once per connection
  let targetPipe: Record<string, any> | null = null;
  if (connection.pipeline_id) {
    const { data } = await adminClient
      .from("pipelines")
      .select("id, stages, stage_automations, pipeline_fields")
      .eq("id", connection.pipeline_id)
      .eq("company_id", companyId)
      .maybeSingle();
    targetPipe = data || null;
  }
  if (!targetPipe) {
    const { data } = await adminClient
      .from("pipelines")
      .select("id, stages, stage_automations, pipeline_fields")
      .eq("company_id", companyId)
      .order("is_default", { ascending: false })
      .order("created_at", { ascending: true })
      .limit(1)
      .maybeSingle();
    targetPipe = data || null;
  }

  if (!targetPipe?.id) {
    const msg = "No pipeline found in this workspace. Create a pipeline first.";
    await adminClient
      .from("google_sheet_connections")
      .update({ last_error: msg, updated_at: nowIso })
      .eq("id", connId);
    return { connection_id: connId, error: msg, imported: 0, duplicates: 0 };
  }

  const entryStage = resolveEntryStage(targetPipe.stages, connection.entry_stage_id);
  const getVal = (rowVals: string[], field: string): string => {
    const col = mapping[field];
    if (!col) return "";
    const idx = headers.indexOf(col);
    return idx >= 0 ? String(rowVals[idx] ?? "").trim() : "";
  };

  let imported = 0;
  let duplicates = 0;
  let processed = 0;
  const rowsToMark: Array<{ connection_id: string; row_key: string; lead_id: string | null }> = [];
  const formIdTag = `gsheet_${connId}`;
  const formName = String(connection.name || "Google Sheet").trim();

  for (const rowVals of rows) {
    if (processed >= MAX_ROWS_PER_SYNC) break;

    const rowKey = await computeRowKey(headers, rowVals, externalIdCol);
    if (existingKeys.has(rowKey)) continue;

    processed++;
    existingKeys.add(rowKey);

    const finalName = getVal(rowVals, "name");
    const finalPhone = cleanMetaPhone(getVal(rowVals, "phone"));
    const finalEmail = getVal(rowVals, "email").toLowerCase();
    const finalCity = getVal(rowVals, "city");
    const finalNotes = getVal(rowVals, "notes");
    const campaignName = getVal(rowVals, "campaign_name");
    const adsetName = getVal(rowVals, "adset_name");
    const adName = getVal(rowVals, "ad_name");
    const sourceFormName = getVal(rowVals, "form_name");
    const extId = getVal(rowVals, "external_id");

    // Skip rows with no contact identity at all
    if (!finalName && !finalPhone && !finalEmail) {
      rowsToMark.push({ connection_id: connId, row_key: rowKey, lead_id: null });
      continue;
    }

    const customFields: Record<string, any> = {
      source: "Google Sheets",
      sheet_connection_id: connId,
    };
    if (campaignName) customFields.campaign_name = campaignName;
    if (adsetName) customFields.adset_name = adsetName;
    if (adName) customFields.ad_name = adName;
    if (sourceFormName) customFields.source_form_name = sourceFormName;
    if (extId) customFields.external_lead_id = extId;

    // Preserve extra non-empty columns as custom fields
    headers.forEach((h, i) => {
      if (!h || mappedHeaderSet.has(h)) return;
      const val = String(rowVals[i] ?? "").trim();
      if (val) customFields[normHeader(h)] = val;
    });

    const rowNow = new Date();
    const rowNowIso = rowNow.toISOString();
    const dateStr = `${String(rowNow.getDate()).padStart(2, "0")}/${String(rowNow.getMonth() + 1).padStart(2, "0")}/${rowNow.getFullYear()}`;
    const timeStr = rowNow.toLocaleTimeString("en-IN", { hour: "2-digit", minute: "2-digit", hour12: true });

    const contactLookup = await findExistingLeadByContact({
      adminClient,
      companyId,
      email: finalEmail,
      phone: finalPhone,
      targetPipelineId: targetPipe.id,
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
      mergedCustomFields.last_submitted_at = rowNowIso;
      mergedCustomFields.submissions_history = [
        ...prevHistory,
        {
          timestamp: rowNowIso,
          source: "google_sheets",
          form_id: formIdTag,
          form_name: formName,
          campaign_name: campaignName || null,
          notes: finalNotes || null,
        },
      ].slice(-25);

      const updatePayload: Record<string, any> = { custom_fields: mergedCustomFields };
      if (!String(existingLead.name || "").trim() && finalName) updatePayload.name = finalName;
      if (!String(existingLead.email || "").trim() && finalEmail) updatePayload.email = finalEmail;
      if (!String(existingLead.phone || "").trim() && finalPhone) updatePayload.phone = finalPhone;
      if (!String(existingLead.city || "").trim() && finalCity) updatePayload.city = finalCity;
      if (finalNotes) {
        updatePayload.notes = existingLead.notes
          ? `${existingLead.notes}\n[${dateStr} ${timeStr} Sheet sync]: ${finalNotes}`
          : finalNotes;
      }

      await adminClient
        .from("leads")
        .update(updatePayload)
        .eq("id", existingLead.id)
        .eq("company_id", companyId);

      try {
        await adminClient.from("lead_activities").insert({
          company_id: companyId,
          lead_id: existingLead.id,
          lead_name: existingLead.name || finalName || "Sheet Lead",
          type: "form_resubmitted",
          details: `Re-submitted via Google Sheet "${formName}" (#${submissionCount})${finalNotes ? ": " + finalNotes : ""}`,
          user_name: "Google Sheets Sync",
        });
      } catch {
        // non-critical
      }

      await notifyExistingOwnerOnResubmission({
        adminClient,
        companyId,
        existingLead,
        activeUsers: contactLookup.activeUsers,
        formName,
        sourceLabel: "Google Sheets",
        dedupKeySuffix: `gs:${connId}:${rowKey.slice(0, 24)}`,
        logPrefix: "[Google Sheets Sync]",
      });

      rowsToMark.push({ connection_id: connId, row_key: rowKey, lead_id: existingLead.id });
      duplicates++;
      continue;
    }

    const stickyOwner = contactLookup.crossPipelineMatch
      ? resolveActiveCompanyOwner(contactLookup.crossPipelineMatch.assigned_to, contactLookup.activeUsers)
      : null;
    const stickyOwnerName = stickyOwner ? String(stickyOwner.name || stickyOwner.email || "").trim() : "";

    let assignedTo: string;
    if (stickyOwnerName && contactLookup.crossPipelineMatch) {
      assignedTo = stickyOwnerName;
      customFields.sticky_owner_from_lead_id = String(contactLookup.crossPipelineMatch.id);
    } else {
      assignedTo = await resolveCompanyLeadAssignee({
        adminClient,
        companyId,
        connectedForm: { form_id: formIdTag, form_name: formName, pipeline_id: targetPipe.id },
        pipelineId: targetPipe.id,
        logPrefix: "[Google Sheets Sync]",
      });
    }

    const leadPayload = {
      company_id: companyId,
      name: finalName || "Sheet Lead",
      phone: finalPhone,
      email: finalEmail,
      city: finalCity,
      stage: entryStage,
      pipeline_id: targetPipe.id,
      assigned_to: assignedTo,
      form_id: formIdTag,
      form_name: formName,
      notes: finalNotes,
      custom_fields: {
        ...customFields,
        submission_count: 1,
        last_submitted_at: rowNowIso,
        submissions_history: [
          {
            timestamp: rowNowIso,
            source: "google_sheets",
            form_id: formIdTag,
            form_name: formName,
            campaign_name: campaignName || null,
            notes: finalNotes || null,
          },
        ],
      },
      date: dateStr,
      created_at: rowNowIso,
    };

    const { data: insertedLead, error: insertErr } = await adminClient
      .from("leads")
      .insert([leadPayload])
      .select()
      .single();

    if (insertErr) {
      console.error(`[Google Sheets Sync] Insert error on conn=${connId}:`, insertErr);
      continue;
    }

    rowsToMark.push({ connection_id: connId, row_key: rowKey, lead_id: insertedLead.id });
    imported++;

    await dispatchEntryStageAutomations({
      adminClient,
      companyId,
      targetPipe,
      entryStage,
      insertedLead,
      leadName: leadPayload.name,
      leadEmail: finalEmail,
      leadPhone: finalPhone,
      leadCity: finalCity,
      customFields,
      logPrefix: "[Google Sheets Sync]",
    });
  }

  if (rowsToMark.length > 0) {
    await adminClient
      .from("google_sheet_synced_rows")
      .upsert(rowsToMark, { onConflict: "connection_id,row_key", ignoreDuplicates: true });
  }

  const nextTotal = (Number(connection.total_imported) || 0) + imported;
  await adminClient
    .from("google_sheet_connections")
    .update({
      detected_headers: headers,
      last_row_count: rows.length,
      total_imported: nextTotal,
      last_synced_at: nowIso,
      last_error: null,
      updated_at: nowIso,
    })
    .eq("id", connId);

  return {
    connection_id: connId,
    imported,
    duplicates,
    row_count: rows.length,
    total_imported: nextTotal,
  };
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") {
    return new Response("ok", { headers: corsHeaders });
  }

  if (req.method !== "POST") {
    return jsonResponse({ error: "Method not allowed" }, 405);
  }

  const { adminClient } = createServiceClients();
  const payload = await req.json().catch(() => ({}));
  const action = String(payload?.action || "").trim();

  try {
    // 1. Scheduled background sweep (pg_cron / service role)
    if (action === "sync_all") {
      const authorized = isCronSecretRequest(req) || (await isServiceRoleRequest(req));
      if (!authorized) {
        return jsonResponse({ error: "Unauthorized" }, 401);
      }

      const { data: connections, error } = await adminClient
        .from("google_sheet_connections")
        .select("*")
        .eq("is_active", true);

      if (error) {
        return jsonResponse({ error: error.message || "Failed loading sheet connections." }, 500);
      }

      const results = [];
      for (const conn of connections || []) {
        results.push(await syncSingleConnection(adminClient, conn));
      }
      return jsonResponse({ ok: true, count: results.length, results });
    }

    // All other actions require an authenticated CRM caller
    const caller = await getAuthenticatedCrmCaller(req, adminClient);
    if (!caller?.crmUser?.company_id) {
      return jsonResponse({ error: "Unauthorized" }, 401);
    }
    const companyId = String(caller.crmUser.company_id);

    // 1b. Integration config (returns non-secret Service Account email if configured)
    if (action === "get_config") {
      const sa = getServiceAccountConfig();
      return jsonResponse({
        ok: true,
        mode: sa ? "service_account" : "public_link",
        service_account_email: sa?.client_email || null,
      });
    }

    // 2. Preview sheet & detect columns
    if (action === "preview_sheet") {
      const sheetUrl = String(payload?.sheet_url || "").trim();
      const preferredGid = payload?.sheet_gid ? String(payload.sheet_gid).trim() : undefined;
      if (!sheetUrl) {
        return jsonResponse({ error: "Please paste a Google Sheet URL." }, 400);
      }
      const sa = getServiceAccountConfig();
      const data = await fetchSheetRows(sheetUrl, undefined, undefined, preferredGid);
      if (data.headers.length === 0) {
        return jsonResponse({ error: "This sheet tab appears to be empty. Add a header row first." }, 400);
      }
      return jsonResponse({
        ok: true,
        spreadsheet_id: data.spreadsheetId,
        sheet_gid: data.sheetGid,
        spreadsheet_title: data.spreadsheetTitle || "",
        tab_title: data.tabTitle || "",
        available_tabs: data.availableTabs || [],
        headers: data.headers,
        row_count: data.rows.length,
        sample_rows: data.rows.slice(0, 3),
        suggested_mapping: suggestColumnMapping(data.headers),
        service_account_email: sa?.client_email || null,
      });
    }

    // 3. Mark existing rows as already seen (so only future rows import)
    if (action === "baseline_existing") {
      const connectionId = String(payload?.connection_id || "").trim();
      if (!connectionId) {
        return jsonResponse({ error: "Missing connection_id." }, 400);
      }
      const { data: conn, error } = await adminClient
        .from("google_sheet_connections")
        .select("*")
        .eq("id", connectionId)
        .eq("company_id", companyId)
        .maybeSingle();
      if (error || !conn) {
        return jsonResponse({ error: "Sheet connection not found." }, 404);
      }

      const sheetData = await fetchSheetRows(conn.sheet_url, conn.spreadsheet_id, conn.sheet_gid);
      const externalIdCol = String(conn.column_mapping?.external_id || "");
      const records: Array<{ connection_id: string; row_key: string; lead_id: null }> = [];
      for (const r of sheetData.rows) {
        const key = await computeRowKey(sheetData.headers, r, externalIdCol);
        records.push({ connection_id: connectionId, row_key: key, lead_id: null });
      }
      if (records.length > 0) {
        for (let i = 0; i < records.length; i += 500) {
          await adminClient
            .from("google_sheet_synced_rows")
            .upsert(records.slice(i, i + 500), {
              onConflict: "connection_id,row_key",
              ignoreDuplicates: true,
            });
        }
      }

      const nowIso = new Date().toISOString();
      await adminClient
        .from("google_sheet_connections")
        .update({
          detected_headers: sheetData.headers,
          last_row_count: sheetData.rows.length,
          last_synced_at: nowIso,
          last_error: null,
          updated_at: nowIso,
        })
        .eq("id", connectionId)
        .eq("company_id", companyId);

      return jsonResponse({ ok: true, baselined: records.length, row_count: sheetData.rows.length });
    }

    // 4. Manual single-connection sync
    if (action === "sync_connection") {
      const connectionId = String(payload?.connection_id || "").trim();
      if (!connectionId) {
        return jsonResponse({ error: "Missing connection_id." }, 400);
      }
      const { data: conn, error } = await adminClient
        .from("google_sheet_connections")
        .select("*")
        .eq("id", connectionId)
        .eq("company_id", companyId)
        .maybeSingle();
      if (error || !conn) {
        return jsonResponse({ error: "Sheet connection not found." }, 404);
      }

      const stats = await syncSingleConnection(adminClient, conn);
      if (stats.error) {
        return jsonResponse({ ok: false, error: stats.error, ...stats }, 400);
      }
      return jsonResponse({ ok: true, ...stats });
    }

    return jsonResponse({ error: `Unknown action: ${action}` }, 400);
  } catch (err: any) {
    console.error("[google-sheets-sync] Error:", err);
    return jsonResponse({ error: err?.message || "Google Sheets sync failed." }, 500);
  }
});
