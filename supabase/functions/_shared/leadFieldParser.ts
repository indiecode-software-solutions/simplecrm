export interface PipelineFieldDef {
  key?: string;
  label?: string;
  mapped_question?: string;
}

export interface MetaFieldItem {
  name?: string;
  values?: Array<string | number | null | undefined>;
}

export interface ParsedLeadFields {
  name: string;
  phone: string;
  email: string;
  altEmails: string[];
  altPhones: string[];
  city: string;
  notes: string;
  customFields: Record<string, string>;
}

export interface ParseMetaFieldsOptions {
  pipelineFields?: PipelineFieldDef[] | null;
  cleanPhoneDigitsOnly?: boolean;
  defaultName?: string;
}

export const CORE_EMAIL_ALIASES = new Set<string>([
  "email",
  "workemail",
  "workemailaddress",
  "workmail",
  "businessemail",
  "businessemailaddress",
  "businessmail",
  "officialemail",
  "officialemailaddress",
  "companyemail",
  "companyemailaddress",
  "corporateemail",
  "corporateemailaddress",
  "enterpriseemail",
  "emailaddress",
  "emailid",
  "mail",
  "mailid",
  "primaryemail",
  "contactemail",
  "personalemail",
  "youremail",
  "emailadd",
]);

export const CORE_PHONE_ALIASES = new Set<string>([
  "phone",
  "phonenumber",
  "phoneno",
  "contactnumber",
  "contactno",
  "tel",
  "telephone",
  "mobile",
  "mobilenumber",
  "mobileno",
  "cell",
  "cellphone",
  "workphone",
  "workphonenumber",
  "primaryphone",
  "directphone",
  "yourphone",
  "officephone",
  "whatsapp",
  "whatsappnumber",
  "whatsappno",
  "wanumber",
  "wano",
]);

const EMAIL_PRIORITY_TIERS: Array<{ priority: number; keys: Set<string> }> = [
  { priority: 1, keys: new Set(["email"]) },
  {
    priority: 2,
    keys: new Set([
      "workemail",
      "workemailaddress",
      "workmail",
      "businessemail",
      "businessemailaddress",
      "businessmail",
      "officialemail",
      "officialemailaddress",
      "companyemail",
      "companyemailaddress",
      "corporateemail",
      "corporateemailaddress",
      "enterpriseemail",
    ]),
  },
  {
    priority: 3,
    keys: new Set([
      "emailaddress",
      "emailid",
      "mail",
      "mailid",
      "primaryemail",
      "contactemail",
      "personalemail",
      "youremail",
      "emailadd",
    ]),
  },
];

const PHONE_PRIORITY_TIERS: Array<{ priority: number; keys: Set<string> }> = [
  {
    priority: 1,
    keys: new Set(["phonenumber", "phone", "phoneno", "contactnumber", "contactno", "tel", "telephone"]),
  },
  {
    priority: 2,
    keys: new Set([
      "mobilenumber",
      "mobile",
      "mobileno",
      "cellphone",
      "cell",
      "workphone",
      "workphonenumber",
      "primaryphone",
      "directphone",
      "officephone",
      "yourphone",
    ]),
  },
  {
    priority: 3,
    keys: new Set(["whatsappnumber", "whatsappno", "whatsapp", "wanumber", "wano"]),
  },
];

const FULL_NAME_KEYS = new Set([
  "fullname",
  "name",
  "yourname",
  "contactname",
  "leadname",
  "customername",
]);
const FIRST_NAME_KEYS = new Set(["firstname", "fname", "givenname"]);
const LAST_NAME_KEYS = new Set(["lastname", "lname", "surname", "familyname"]);
const CITY_PRIMARY_KEYS = new Set(["city", "cityname", "town", "hometown"]);
const CITY_FALLBACK_KEYS = new Set(["location", "state", "region"]);

export function normalizeFieldKey(raw: unknown): string {
  return String(raw ?? "")
    .toLowerCase()
    .replace(/[^a-z0-9]/g, "");
}

export function formatFieldLabel(rawName: unknown): string {
  const cleanLabel = String(rawName ?? "")
    .replace(/_/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  if (!cleanLabel) return "";
  return cleanLabel.charAt(0).toUpperCase() + cleanLabel.slice(1);
}

export function sanitizePhoneValue(raw: unknown, digitsOnly = false): string {
  let str = String(raw ?? "").trim();
  if (!str) return "";
  if (/^p:/i.test(str)) {
    str = str.slice(2).trim();
  }
  if (digitsOnly) {
    return str.replace(/\D/g, "");
  }
  return str;
}

export function normalizePhoneCompare(raw: unknown): string {
  const digits = String(raw ?? "").replace(/\D/g, "");
  return digits.length >= 10 ? digits.slice(-10) : digits;
}

export function normalizeEmailCompare(raw: unknown): string {
  return String(raw ?? "").trim().toLowerCase();
}

export function isEmailAliasKey(cleanKey: string): boolean {
  return CORE_EMAIL_ALIASES.has(cleanKey);
}

export function isPhoneAliasKey(cleanKey: string): boolean {
  return CORE_PHONE_ALIASES.has(cleanKey);
}

function getTierPriority(
  cleanKey: string,
  tiers: Array<{ priority: number; keys: Set<string> }>
): number | null {
  for (const tier of tiers) {
    if (tier.keys.has(cleanKey)) return tier.priority;
  }
  return null;
}

function buildPipelineOverrideSets(pipelineFields?: PipelineFieldDef[] | null): {
  name: Set<string>;
  phone: Set<string>;
  email: Set<string>;
  city: Set<string>;
} {
  const sets = {
    name: new Set<string>(),
    phone: new Set<string>(),
    email: new Set<string>(),
    city: new Set<string>(),
  };

  if (!Array.isArray(pipelineFields)) return sets;

  for (const field of pipelineFields) {
    const coreKey = String(field?.key || "").trim().toLowerCase();
    const mapped = String(field?.mapped_question || "").trim();
    if (!mapped) continue;
    const cleanMapped = normalizeFieldKey(mapped);
    if (!cleanMapped) continue;

    if (coreKey === "name" && cleanMapped !== "name") {
      sets.name.add(cleanMapped);
    } else if (coreKey === "phone" && cleanMapped !== "phone") {
      sets.phone.add(cleanMapped);
    } else if (coreKey === "email" && cleanMapped !== "email") {
      sets.email.add(cleanMapped);
    } else if (coreKey === "city" && cleanMapped !== "city") {
      sets.city.add(cleanMapped);
    }
  }

  return sets;
}

function setCustomFieldUnique(
  customFields: Record<string, string>,
  label: string,
  value: string
): void {
  const trimmedLabel = String(label || "").trim();
  if (!trimmedLabel || !value) return;
  const targetNorm = trimmedLabel.toLowerCase();
  const existingKey = Object.keys(customFields).find((k) => k.toLowerCase() === targetNorm);
  if (existingKey) {
    if (!customFields[existingKey]) {
      customFields[existingKey] = value;
    }
    return;
  }
  customFields[trimmedLabel] = value;
}

interface CandidateEntry {
  priority: number;
  index: number;
  label: string;
  cleanKey: string;
  value: string;
}

/**
 * Deterministic, priority-ranked Meta Instant Form `field_data` parser.
 * - Checks explicit `pipeline_fields.mapped_question` overrides first (priority 0).
 * - Resolves standard & alias email/phone/name/city keys independent of loop order.
 * - Preserves distinct secondary emails/phones in `customFields` so zero contact data is lost.
 */
export function parseMetaFieldData(
  fieldData: MetaFieldItem[] | null | undefined,
  options: ParseMetaFieldsOptions = {}
): ParsedLeadFields {
  const {
    pipelineFields = null,
    cleanPhoneDigitsOnly = false,
    defaultName = "Meta Lead",
  } = options;

  const overrides = buildPipelineOverrideSets(pipelineFields);
  const customFields: Record<string, string> = {};

  const nameCandidates: CandidateEntry[] = [];
  const emailCandidates: CandidateEntry[] = [];
  const phoneCandidates: CandidateEntry[] = [];
  const cityCandidates: CandidateEntry[] = [];

  let firstName = "";
  let lastName = "";

  const items = Array.isArray(fieldData) ? fieldData : [];

  items.forEach((field, index) => {
    const rawName = String(field?.name || "").trim();
    const rawVal = String(field?.values?.[0] ?? "").trim();
    if (!rawName || !rawVal) return;

    const cleanKey = normalizeFieldKey(rawName);
    const label = formatFieldLabel(rawName) || rawName;

    // 1. Explicit pipeline override takes top priority (priority 0)
    if (overrides.email.has(cleanKey)) {
      emailCandidates.push({ priority: 0, index, label, cleanKey, value: rawVal });
      return;
    }
    if (overrides.phone.has(cleanKey)) {
      const cleaned = sanitizePhoneValue(rawVal, cleanPhoneDigitsOnly);
      if (cleaned) {
        phoneCandidates.push({ priority: 0, index, label, cleanKey, value: cleaned });
      }
      return;
    }
    if (overrides.name.has(cleanKey)) {
      nameCandidates.push({ priority: 0, index, label, cleanKey, value: rawVal });
      return;
    }
    if (overrides.city.has(cleanKey)) {
      cityCandidates.push({ priority: 0, index, label, cleanKey, value: rawVal });
      return;
    }

    // 2. Built-in priority classification
    if (FULL_NAME_KEYS.has(cleanKey)) {
      nameCandidates.push({ priority: cleanKey === "fullname" ? 1 : 2, index, label, cleanKey, value: rawVal });
      return;
    }
    if (FIRST_NAME_KEYS.has(cleanKey)) {
      if (!firstName) firstName = rawVal;
      return;
    }
    if (LAST_NAME_KEYS.has(cleanKey)) {
      if (!lastName) lastName = rawVal;
      return;
    }

    const emailPriority = getTierPriority(cleanKey, EMAIL_PRIORITY_TIERS);
    if (emailPriority !== null) {
      // Standard Meta `email` accepts any non-empty value; aliases require `@` to prevent boolean/text questions misfiring
      if (emailPriority === 1 || rawVal.includes("@")) {
        emailCandidates.push({ priority: emailPriority, index, label, cleanKey, value: rawVal });
        return;
      }
    }

    const phonePriority = getTierPriority(cleanKey, PHONE_PRIORITY_TIERS);
    if (phonePriority !== null) {
      const digitsCount = rawVal.replace(/\D/g, "").length;
      if (phonePriority === 1 || digitsCount >= 6) {
        const cleaned = sanitizePhoneValue(rawVal, cleanPhoneDigitsOnly);
        if (cleaned) {
          phoneCandidates.push({ priority: phonePriority, index, label, cleanKey, value: cleaned });
          return;
        }
      }
    }

    if (CITY_PRIMARY_KEYS.has(cleanKey)) {
      cityCandidates.push({ priority: 1, index, label, cleanKey, value: rawVal });
      return;
    }
    if (CITY_FALLBACK_KEYS.has(cleanKey)) {
      cityCandidates.push({ priority: 2, index, label, cleanKey, value: rawVal });
      return;
    }

    // 3. Regular form question -> custom_fields
    setCustomFieldUnique(customFields, label, rawVal);
  });

  // Resolve Name
  nameCandidates.sort((a, b) => a.priority - b.priority || a.index - b.index);
  const combinedFirstLast = `${firstName} ${lastName}`.trim();
  const leadName = nameCandidates[0]?.value || combinedFirstLast || defaultName;
  // Preserve any extra name-override field only if distinct
  for (let i = 1; i < nameCandidates.length; i++) {
    const extra = nameCandidates[i];
    if (extra.value.toLowerCase() !== leadName.toLowerCase()) {
      setCustomFieldUnique(customFields, extra.label, extra.value);
    }
  }

  // Resolve Email (primary -> leads.email, distinct extras -> altEmails + customFields)
  emailCandidates.sort((a, b) => a.priority - b.priority || a.index - b.index);
  const primaryEmail = emailCandidates[0]?.value || "";
  const primaryEmailNorm = normalizeEmailCompare(primaryEmail);
  const seenEmailNorms = new Set<string>(primaryEmailNorm ? [primaryEmailNorm] : []);
  const altEmails: string[] = [];

  for (let i = 1; i < emailCandidates.length; i++) {
    const extra = emailCandidates[i];
    const norm = normalizeEmailCompare(extra.value);
    if (!norm || seenEmailNorms.has(norm)) continue;
    seenEmailNorms.add(norm);
    altEmails.push(extra.value);
    setCustomFieldUnique(customFields, extra.label, extra.value);
  }

  // Resolve Phone (primary -> leads.phone, distinct extras -> altPhones + customFields)
  phoneCandidates.sort((a, b) => a.priority - b.priority || a.index - b.index);
  const primaryPhone = phoneCandidates[0]?.value || "";
  const primaryPhoneNorm = normalizePhoneCompare(primaryPhone);
  const seenPhoneNorms = new Set<string>(primaryPhoneNorm ? [primaryPhoneNorm] : []);
  const altPhones: string[] = [];

  for (let i = 1; i < phoneCandidates.length; i++) {
    const extra = phoneCandidates[i];
    const norm = normalizePhoneCompare(extra.value);
    if (norm && seenPhoneNorms.has(norm)) continue;
    if (norm) seenPhoneNorms.add(norm);
    altPhones.push(extra.value);
    setCustomFieldUnique(customFields, extra.label, extra.value);
  }

  // Resolve City / Location
  cityCandidates.sort((a, b) => a.priority - b.priority || a.index - b.index);
  const primaryCity = cityCandidates[0]?.value || "";
  if (primaryCity) {
    setCustomFieldUnique(customFields, "City", primaryCity);
  }
  for (let i = 1; i < cityCandidates.length; i++) {
    const extra = cityCandidates[i];
    if (extra.value.toLowerCase() !== primaryCity.toLowerCase()) {
      setCustomFieldUnique(customFields, extra.label, extra.value);
    }
  }

  const notes = altEmails.length > 0 ? `Alt Email: ${altEmails.join(", ")}` : "";

  return {
    name: leadName,
    phone: primaryPhone,
    email: primaryEmail,
    altEmails,
    altPhones,
    city: primaryCity,
    notes,
    customFields,
  };
}

/**
 * Resolves a flat JSON webhook payload (website-webhook) using the same priority rules.
 */
export function resolveWebhookPayloadFields(
  payload: Record<string, unknown>,
  options: { pipelineFields?: PipelineFieldDef[] | null; ignoredKeys?: Set<string> } = {}
): ParsedLeadFields {
  const { pipelineFields = null, ignoredKeys = new Set() } = options;
  const overrides = buildPipelineOverrideSets(pipelineFields);

  const syntheticItems: MetaFieldItem[] = [];
  const passthroughFields: Array<[string, string]> = [];

  let firstName = "";
  let lastName = "";

  for (const [k, v] of Object.entries(payload || {})) {
    if (v === undefined || v === null) continue;
    const strVal = typeof v === "string" ? v.trim() : String(v).trim();
    if (!strVal) continue;
    const lowerKey = k.toLowerCase().trim();
    if (ignoredKeys.has(lowerKey)) continue;

    const cleanKey = normalizeFieldKey(k);
    if (FIRST_NAME_KEYS.has(cleanKey)) {
      if (!firstName) firstName = strVal;
      continue;
    }
    if (LAST_NAME_KEYS.has(cleanKey)) {
      if (!lastName) lastName = strVal;
      continue;
    }

    const isRecognizedCore =
      overrides.name.has(cleanKey) ||
      overrides.phone.has(cleanKey) ||
      overrides.email.has(cleanKey) ||
      overrides.city.has(cleanKey) ||
      FULL_NAME_KEYS.has(cleanKey) ||
      getTierPriority(cleanKey, EMAIL_PRIORITY_TIERS) !== null ||
      getTierPriority(cleanKey, PHONE_PRIORITY_TIERS) !== null ||
      CITY_PRIMARY_KEYS.has(cleanKey) ||
      CITY_FALLBACK_KEYS.has(cleanKey);

    if (isRecognizedCore) {
      syntheticItems.push({ name: k, values: [strVal] });
    } else {
      passthroughFields.push([k, strVal]);
    }
  }

  if (firstName) syntheticItems.push({ name: "first_name", values: [firstName] });
  if (lastName) syntheticItems.push({ name: "last_name", values: [lastName] });

  const parsed = parseMetaFieldData(syntheticItems, {
    pipelineFields,
    cleanPhoneDigitsOnly: false,
    defaultName: "Website Lead",
  });

  // Preserve website-webhook snake_case storage convention for non-core custom keys
  for (const [rawKey, val] of passthroughFields) {
    const normalizedKey = rawKey.toLowerCase().trim().replace(/[^a-z0-9]+/g, "_");
    if (normalizedKey && parsed.customFields[normalizedKey] === undefined) {
      parsed.customFields[normalizedKey] = val;
    }
  }

  if (typeof payload?.notes === "string" && payload.notes.trim()) {
    parsed.notes = parsed.altEmails.length > 0
      ? `${payload.notes.trim()} | Alt Email: ${parsed.altEmails.join(", ")}`
      : payload.notes.trim();
  }

  return parsed;
}
