import type { SupabaseClient } from "jsr:@supabase/supabase-js@2";
import { constantTimeEqual } from "./authBridge.ts";

export type PartnerKey = "indiecode" | "capoasis";

export function normalizePartnerKey(raw: unknown): PartnerKey {
  return String(raw || "").trim().toLowerCase() === "capoasis" ? "capoasis" : "indiecode";
}

export function resolvePartnerKeyFromUrl(rawUrl: unknown): PartnerKey | null {
  if (typeof rawUrl !== "string" || !rawUrl.trim()) return null;
  try {
    const host = new URL(rawUrl.trim()).hostname.toLowerCase();
    if (host === "simplecrm.capoasis.com") return "capoasis";
    if (host.includes("indiecode")) return "indiecode";
  } catch {
    // ignore malformed URL
  }
  return null;
}

export function getRazorpayCredentialsForPartner(partnerKey: unknown): {
  partnerKey: PartnerKey;
  keyId: string;
  keySecret: string;
  webhookSecret: string;
} {
  const key = normalizePartnerKey(partnerKey);
  if (key === "capoasis") {
    // Fail closed: NEVER fall back to IndieCode's Razorpay credentials for CapOasis workspaces
    return {
      partnerKey: key,
      keyId: (Deno.env.get("RAZORPAY_CAPOASIS_KEY_ID") ?? "").trim(),
      keySecret: (Deno.env.get("RAZORPAY_CAPOASIS_KEY_SECRET") ?? "").trim(),
      webhookSecret: (Deno.env.get("RAZORPAY_CAPOASIS_WEBHOOK_SECRET") ?? "").trim(),
    };
  }
  return {
    partnerKey: key,
    keyId: (Deno.env.get("RAZORPAY_KEY_ID") ?? "").trim(),
    keySecret: (Deno.env.get("RAZORPAY_KEY_SECRET") ?? "").trim(),
    webhookSecret: (Deno.env.get("RAZORPAY_WEBHOOK_SECRET") ?? "").trim(),
  };
}

export const DEFAULT_MANDATE_MAX_AMOUNT_INR = 15000;

export function sanitizeRazorpayContact(raw?: string | null): string | undefined {
  if (!raw) return undefined;
  const digits = String(raw).replace(/\D/g, "");
  if (digits.length === 10 && /^[6-9]/.test(digits)) {
    return digits;
  }
  if (digits.length === 12 && digits.startsWith("91") && /^[6-9]/.test(digits.slice(2))) {
    return digits.slice(2);
  }
  return undefined;
}

export interface CompanyBillingRecord {
  id: string;
  name?: string;
  slug?: string;
  partner_key?: string | null;
  subscription_status?: string | null;
  trial_starts_at?: string | null;
  trial_ends_at?: string | null;
  seat_limit?: number | null;
  price_per_seat_inr?: number | null;
  is_billing_exempt?: boolean | null;
  current_period_start?: string | null;
  current_period_end?: string | null;
  owner_email?: string | null;
  owner_phone?: string | null;
  razorpay_customer_id?: string | null;
  razorpay_subscription_id?: string | null;
  razorpay_token_id?: string | null;
  razorpay_mandate_max_amount_inr?: number | null;
  razorpay_mandate_method?: string | null;
  razorpay_mandate_status?: string | null;
}

export const PAST_DUE_GRACE_MS = 3 * 24 * 60 * 60 * 1000;

export function isCompanySubscriptionActive(
  company: CompanyBillingRecord | null | undefined,
  options: { allowPastDue?: boolean } = {}
): boolean {
  if (!company) return false;
  if (company.is_billing_exempt) return true;

  const status = String(company.subscription_status || "").toLowerCase();
  if (status === "active") {
    if (!company.current_period_end) return true;
    const endMs = new Date(company.current_period_end).getTime();
    if (!Number.isFinite(endMs)) return true;
    if (endMs > Date.now()) return true;
    if (options.allowPastDue && endMs + PAST_DUE_GRACE_MS > Date.now()) {
      return true;
    }
    return false;
  }
  if (options.allowPastDue && status === "past_due") return true;

  if (status === "trialing" || status === "pilot_extended") {
    if (!company.trial_ends_at) return false;
    return new Date(company.trial_ends_at).getTime() > Date.now();
  }

  return false;
}

export async function hasBillingAccess(
  adminClient: SupabaseClient,
  crmUser: {
    company_id?: string | null;
    email?: string | null;
    permissions?: Record<string, any> | null;
  } | null | undefined
): Promise<boolean> {
  if (!crmUser) return false;
  if (crmUser.permissions?.admin?.manage_billing === true) {
    return true;
  }
  if (!crmUser.company_id || !crmUser.email) {
    return false;
  }
  const { data: comp } = await adminClient
    .from("companies")
    .select("owner_email")
    .eq("id", crmUser.company_id)
    .maybeSingle();

  if (!comp?.owner_email) return false;
  return comp.owner_email.trim().toLowerCase() === String(crmUser.email).trim().toLowerCase();
}

export async function computeHmacSha256Hex(message: string, secret: string): Promise<string> {
  const encoder = new TextEncoder();
  const key = await crypto.subtle.importKey(
    "raw",
    encoder.encode(secret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"]
  );
  const signature = await crypto.subtle.sign("HMAC", key, encoder.encode(message));
  return Array.from(new Uint8Array(signature))
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
}

export async function verifyRazorpayPaymentSignature(params: {
  orderId: string;
  paymentId: string;
  signature: string;
  secret: string;
}): Promise<boolean> {
  const { orderId, paymentId, signature, secret } = params;
  if (!orderId || !paymentId || !signature || !secret) return false;
  const expectedHex = await computeHmacSha256Hex(`${orderId}|${paymentId}`, secret);
  return constantTimeEqual(expectedHex, signature.trim().toLowerCase());
}

export async function verifyRazorpaySubscriptionSignature(params: {
  subscriptionId: string;
  paymentId: string;
  signature: string;
  secret: string;
}): Promise<boolean> {
  const { subscriptionId, paymentId, signature, secret } = params;
  if (!subscriptionId || !paymentId || !signature || !secret) return false;
  // Razorpay subscription signature: HMAC_SHA256(payment_id + "|" + subscription_id, secret)
  const expectedHex = await computeHmacSha256Hex(`${paymentId}|${subscriptionId}`, secret);
  return constantTimeEqual(expectedHex, signature.trim().toLowerCase());
}

export async function createOrFetchRazorpayPlan(
  basicAuth: string,
  unitPriceInr: number
): Promise<{ id: string; amount: number } | null> {
  const amountPaise = Math.round(unitPriceInr * 100);
  try {
    // Reuse an existing matching monthly plan so checkouts don't create duplicates
    const listRes = await fetch("https://api.razorpay.com/v1/plans?count=100", {
      method: "GET",
      headers: { Authorization: `Basic ${basicAuth}` },
    });
    if (listRes.ok) {
      const listData = await listRes.json().catch(() => null);
      const items = Array.isArray(listData?.items) ? listData.items : [];
      const matched = items.find(
        (p: any) =>
          p?.id &&
          p?.period === "monthly" &&
          Number(p?.interval) === 1 &&
          Number(p?.item?.amount) === amountPaise &&
          String(p?.item?.currency || "").toUpperCase() === "INR" &&
          (p?.notes?.service === "simplecrm" ||
            String(p?.item?.name || "").startsWith("simplecrm Seat Plan"))
      );
      if (matched?.id) {
        return { id: matched.id, amount: matched.item?.amount || amountPaise };
      }
    }

    const res = await fetch("https://api.razorpay.com/v1/plans", {
      method: "POST",
      headers: {
        Authorization: `Basic ${basicAuth}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        period: "monthly",
        interval: 1,
        item: {
          name: `simplecrm Seat Plan (₹${unitPriceInr}/mo)`,
          amount: amountPaise,
          currency: "INR",
          description: "Monthly subscription per active team seat",
        },
        notes: {
          service: "simplecrm",
          unit_price_inr: String(unitPriceInr),
        },
      }),
    });
    const data = await res.json().catch(() => null);
    if (res.ok && data?.id) {
      return { id: data.id, amount: data.item?.amount || amountPaise };
    }
    console.error("[createOrFetchRazorpayPlan] Plan creation error:", data);
    return null;
  } catch (err) {
    console.error("[createOrFetchRazorpayPlan] Network error:", err);
    return null;
  }
}

export async function createRazorpaySubscription(
  basicAuth: string,
  params: {
    planId: string;
    quantity: number;
    companyId: string;
    companyName: string;
    partnerKey?: string;
    userEmail?: string;
    totalCount?: number;
  }
): Promise<{ id: string; status: string; shortUrl?: string } | null> {
  try {
    const res = await fetch("https://api.razorpay.com/v1/subscriptions", {
      method: "POST",
      headers: {
        Authorization: `Basic ${basicAuth}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        plan_id: params.planId,
        total_count: params.totalCount || 120, // 10 years
        quantity: Math.max(1, params.quantity),
        customer_notify: 1,
        notes: {
          company_id: params.companyId,
          company_name: params.companyName,
          partner_key: params.partnerKey || "indiecode",
          initiated_by: params.userEmail || "",
        },
      }),
    });
    const data = await res.json().catch(() => null);
    if (res.ok && data?.id) {
      return { id: data.id, status: data.status, shortUrl: data.short_url };
    }
    console.error("[createRazorpaySubscription] Error creating subscription:", data);
    return null;
  } catch (err) {
    console.error("[createRazorpaySubscription] Network error:", err);
    return null;
  }
}

export async function createOrFetchRazorpayCustomer(
  basicAuth: string,
  params: { name: string; email: string; contact?: string; companyId?: string }
): Promise<{ id?: string; name?: string; email?: string; error?: string } | null> {
  const cleanContact = sanitizeRazorpayContact(params.contact);
  try {
    const payload: Record<string, any> = {
      name: params.name || "Workspace Admin",
      email: params.email,
      fail_existing: "0",
      notes: {
        company_id: params.companyId || "",
        source: "simplecrm",
      },
    };
    if (cleanContact) {
      payload.contact = cleanContact;
    }

    const res = await fetch("https://api.razorpay.com/v1/customers", {
      method: "POST",
      headers: {
        Authorization: `Basic ${basicAuth}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify(payload),
    });
    const data = await res.json().catch(() => null);
    if (res.ok && data?.id) {
      return { id: data.id, name: data.name, email: data.email };
    }
    // If customer already exists with this email/contact, fetch from recent customers
    if (params.email) {
      const searchRes = await fetch("https://api.razorpay.com/v1/customers?count=100", {
        headers: { Authorization: `Basic ${basicAuth}` },
      });
      const searchData = await searchRes.json().catch(() => null);
      if (searchData?.items?.length) {
        const matched = searchData.items.find(
          (c: any) => c.email?.toLowerCase() === params.email.toLowerCase()
        );
        if (matched?.id) return { id: matched.id, name: matched.name, email: matched.email };
      }
    }
    console.error("[createOrFetchRazorpayCustomer] Error:", data);
    return {
      error: data?.error?.description || data?.error?.reason || "Could not create Razorpay customer.",
    };
  } catch (err: any) {
    console.error("[createOrFetchRazorpayCustomer] Network error:", err);
    return { error: err?.message || "Network error creating Razorpay customer." };
  }
}

export async function createVariableMandateOrder(
  basicAuth: string,
  params: {
    amountPaise: number;
    customerId?: string | null;
    companyId: string;
    companyName: string;
    partnerKey?: string;
    transactionType: string;
    seatsToBill: number;
    unitPriceInr: number;
    receipt: string;
    maxAmountInr?: number;
    method?: "upi" | "card" | "emandate";
    initiatedByEmail?: string;
  }
): Promise<
  | { ok: true; id: string; amount: number; maxAmountInr: number; token?: any }
  | { ok: false; error: string }
> {
  const effectiveMaxInr = Math.max(
    params.maxAmountInr || DEFAULT_MANDATE_MAX_AMOUNT_INR,
    Math.ceil(params.amountPaise / 100)
  );
  const maxCapPaise = Math.round(effectiveMaxInr * 100);
  const tenYearsFromNow = Math.floor(Date.now() / 1000) + 10 * 365 * 24 * 3600;
  const mandateMethod = params.method || "upi";

  const payload: Record<string, any> = {
    amount: params.amountPaise,
    currency: "INR",
    method: mandateMethod,
    payment_capture: 1,
    receipt: params.receipt,
    notes: {
      company_id: params.companyId,
      company_name: params.companyName,
      partner_key: params.partnerKey || "indiecode",
      transaction_type: params.transactionType,
      seats_delta: String(params.seatsToBill),
      unit_price_inr: String(params.unitPriceInr),
      initiated_by: params.initiatedByEmail || "",
      billing_model: "variable_mandate",
      mandate_method: mandateMethod,
    },
    token: {
      max_amount: Math.max(maxCapPaise, params.amountPaise),
      expire_at: tenYearsFromNow,
      frequency: "as_presented",
    },
  };

  if (params.customerId) {
    payload.customer_id = params.customerId;
  }

  try {
    const res = await fetch("https://api.razorpay.com/v1/orders", {
      method: "POST",
      headers: {
        Authorization: `Basic ${basicAuth}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify(payload),
    });

    const data = await res.json().catch(() => null);
    if (res.ok && data?.id) {
      return {
        ok: true,
        id: data.id,
        amount: data.amount,
        maxAmountInr: effectiveMaxInr,
        token: data.token,
      };
    }
    const errMsg =
      data?.error?.description ||
      data?.error?.reason ||
      "Failed to create variable mandate order.";
    console.error("[createVariableMandateOrder] Razorpay error:", data);
    return { ok: false, error: errMsg };
  } catch (err: any) {
    console.error("[createVariableMandateOrder] Network error:", err);
    return { ok: false, error: err?.message || "Network error creating variable mandate order." };
  }
}

export async function fetchRazorpayPaymentToken(
  basicAuth: string,
  paymentId: string
): Promise<{
  tokenId: string | null;
  customerId: string | null;
  method?: string;
  contact?: string | null;
  tokenStatus?: string | null;
  maxAmountPaise?: number | null;
}> {
  try {
    const res = await fetch(`https://api.razorpay.com/v1/payments/${encodeURIComponent(paymentId)}`, {
      headers: { Authorization: `Basic ${basicAuth}` },
    });
    const data = await res.json().catch(() => null);
    const tokenId: string | null = data?.token_id || (typeof data?.token === "string" ? data.token : null);
    const customerId: string | null = data?.customer_id || null;
    const method: string | undefined = data?.method || undefined;
    const contact: string | null = data?.contact ? String(data.contact) : null;

    let tokenStatus: string | null = null;
    let maxAmountPaise: number | null = null;

    if (customerId && tokenId) {
      try {
        const tokRes = await fetch(
          `https://api.razorpay.com/v1/customers/${encodeURIComponent(customerId)}/tokens/${encodeURIComponent(tokenId)}`,
          { headers: { Authorization: `Basic ${basicAuth}` } }
        );
        if (tokRes.ok) {
          const tokData = await tokRes.json().catch(() => null);
          tokenStatus = tokData?.recurring_details?.status || tokData?.status || null;
          if (Number.isFinite(Number(tokData?.max_amount)) && Number(tokData.max_amount) > 0) {
            maxAmountPaise = Number(tokData.max_amount);
          }
        }
      } catch {
        // best-effort token status lookup
      }
    }

    return {
      tokenId,
      customerId,
      method,
      contact,
      tokenStatus,
      maxAmountPaise,
    };
  } catch (err) {
    console.error("[fetchRazorpayPaymentToken] Network error:", err);
    return { tokenId: null, customerId: null, contact: null, tokenStatus: null, maxAmountPaise: null };
  }
}

export async function fetchRazorpayCustomerContact(
  basicAuth: string,
  customerId: string
): Promise<{ contact?: string; email?: string }> {
  try {
    const res = await fetch(
      `https://api.razorpay.com/v1/customers/${encodeURIComponent(customerId)}`,
      { headers: { Authorization: `Basic ${basicAuth}` } }
    );
    if (!res.ok) return {};
    const data = await res.json().catch(() => null);
    return {
      contact: data?.contact ? String(data.contact) : undefined,
      email: data?.email ? String(data.email) : undefined,
    };
  } catch {
    return {};
  }
}

export async function deleteRazorpayToken(
  basicAuth: string,
  customerId: string,
  tokenId: string
): Promise<{ ok: boolean; error?: string }> {
  try {
    const res = await fetch(
      `https://api.razorpay.com/v1/customers/${encodeURIComponent(customerId)}/tokens/${encodeURIComponent(tokenId)}`,
      {
        method: "DELETE",
        headers: { Authorization: `Basic ${basicAuth}` },
      }
    );
    if (res.ok) return { ok: true };
    const data = await res.json().catch(() => null);
    return { ok: false, error: data?.error?.description || `HTTP ${res.status}` };
  } catch (err: any) {
    return { ok: false, error: err?.message || "Network error deleting token" };
  }
}

export async function createRecurringChargeOrder(
  basicAuth: string,
  params: {
    amountPaise: number;
    receipt: string;
    notes: Record<string, string>;
  }
): Promise<{ ok: true; orderId: string } | { ok: false; error: string }> {
  try {
    const res = await fetch("https://api.razorpay.com/v1/orders", {
      method: "POST",
      headers: {
        Authorization: `Basic ${basicAuth}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        amount: params.amountPaise,
        currency: "INR",
        payment_capture: true,
        receipt: params.receipt,
        notes: params.notes,
      }),
    });
    const data = await res.json().catch(() => null);
    if (res.ok && data?.id) {
      return { ok: true, orderId: data.id };
    }
    return {
      ok: false,
      error: data?.error?.description || data?.error?.reason || `Order HTTP ${res.status}`,
    };
  } catch (err: any) {
    return { ok: false, error: err?.message || "Network error creating recurring charge order." };
  }
}

export async function executeRecurringPayment(
  basicAuth: string,
  params: {
    email: string;
    contact?: string;
    amountPaise: number;
    orderId: string;
    customerId: string;
    tokenId: string;
    description: string;
    notes: Record<string, string>;
  }
): Promise<{
  ok: boolean;
  paymentId?: string;
  status?: string;
  error?: string;
  raw?: any;
}> {
  let resolvedContact = sanitizeRazorpayContact(params.contact);
  if (!resolvedContact && params.customerId) {
    const cust = await fetchRazorpayCustomerContact(basicAuth, params.customerId);
    resolvedContact = sanitizeRazorpayContact(cust.contact);
    if (!resolvedContact && cust.contact) {
      const rawDigits = cust.contact.replace(/\D/g, "");
      if (rawDigits.length >= 10 && rawDigits.length <= 15) {
        resolvedContact = rawDigits;
      }
    }
  }
  if (!resolvedContact) {
    resolvedContact = "9999999999";
  }

  const payload: Record<string, any> = {
    email: params.email,
    contact: resolvedContact,
    amount: params.amountPaise,
    currency: "INR",
    order_id: params.orderId,
    customer_id: params.customerId,
    token: params.tokenId,
    recurring: "1",
    description: params.description,
    notes: params.notes,
  };

  try {
    const res = await fetch("https://api.razorpay.com/v1/payments/create/recurring", {
      method: "POST",
      headers: {
        Authorization: `Basic ${basicAuth}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify(payload),
    });
    const data = await res.json().catch(() => null);
    if (res.ok && data?.razorpay_payment_id) {
      return {
        ok: true,
        paymentId: data.razorpay_payment_id,
        status: data.status || "created",
        raw: data,
      };
    }
    if (res.ok && data?.id) {
      return {
        ok: true,
        paymentId: data.id,
        status: data.status || "created",
        raw: data,
      };
    }
    console.error("[executeRecurringPayment] Razorpay error:", data);
    return {
      ok: false,
      error: data?.error?.description || data?.error?.reason || `Recurring charge HTTP ${res.status}`,
      raw: data,
    };
  } catch (err: any) {
    return { ok: false, error: err?.message || "Network error executing recurring payment." };
  }
}

export async function updateRazorpaySubscriptionQuantity(
  basicAuth: string,
  subscriptionId: string,
  quantity: number
): Promise<{ ok: boolean; error?: string; subscription?: any }> {
  try {
    const res = await fetch(`https://api.razorpay.com/v1/subscriptions/${subscriptionId}`, {
      method: "PATCH",
      headers: {
        Authorization: `Basic ${basicAuth}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        quantity: Math.max(1, quantity),
        schedule_change_at: "now", // update immediately
      }),
    });
    const data = await res.json().catch(() => null);
    if (res.ok && data?.id) {
      return { ok: true, subscription: data };
    }
    return { ok: false, error: data?.error?.description || "Could not update subscription quantity" };
  } catch (err: any) {
    return { ok: false, error: err?.message || "Network error updating subscription" };
  }
}

export async function cancelRazorpaySubscription(
  basicAuth: string,
  subscriptionId: string
): Promise<{ ok: boolean; error?: string }> {
  try {
    const res = await fetch(
      `https://api.razorpay.com/v1/subscriptions/${encodeURIComponent(subscriptionId)}/cancel`,
      {
        method: "POST",
        headers: {
          Authorization: `Basic ${basicAuth}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({ cancel_at_cycle_end: 0 }),
      }
    );
    const data = await res.json().catch(() => null);
    if (res.ok) return { ok: true };
    return { ok: false, error: data?.error?.description || `HTTP ${res.status}` };
  } catch (err: any) {
    return { ok: false, error: err?.message || "Network error cancelling subscription" };
  }
}

export async function verifyRazorpayWebhookSignature(params: {
  rawBody: string;
  signature: string;
  secret: string;
}): Promise<boolean> {
  const { rawBody, signature, secret } = params;
  if (!rawBody || !signature || !secret) return false;
  const expectedHex = await computeHmacSha256Hex(rawBody, secret);
  return constantTimeEqual(expectedHex, signature.trim().toLowerCase());
}

export async function finalizePaidBillingTransaction(
  adminClient: SupabaseClient,
  params: {
    orderId: string;
    paymentId?: string | null;
    signature?: string | null;
    verifiedVia: "checkout_verify" | "razorpay_webhook";
    rawEvent?: Record<string, unknown> | null;
  }
): Promise<{
  ok: boolean;
  notFound?: boolean;
  alreadyPaid?: boolean;
  transaction?: any;
  company?: any;
  error?: string;
}> {
  const { orderId, paymentId, signature, verifiedVia, rawEvent } = params;

  // 1. Idempotency: If this payment ID was already processed (e.g. by concurrent webhook), return success immediately
  if (paymentId) {
    const { data: alreadyByPaymentId } = await adminClient
      .from("billing_transactions")
      .select("*")
      .eq("razorpay_payment_id", paymentId)
      .maybeSingle();

    if (alreadyByPaymentId) {
      const { data: currentCompany } = await adminClient
        .from("companies")
        .select("id, name, slug, subscription_status, trial_starts_at, trial_ends_at, seat_limit, price_per_seat_inr, is_billing_exempt, current_period_start, current_period_end, owner_email, owner_phone, razorpay_customer_id, razorpay_subscription_id, razorpay_token_id, razorpay_mandate_max_amount_inr, razorpay_mandate_method, razorpay_mandate_status")
        .eq("id", alreadyByPaymentId.company_id)
        .maybeSingle();

      return {
        ok: true,
        alreadyPaid: true,
        transaction: alreadyByPaymentId,
        company: currentCompany || null,
      };
    }
  }

  const { data: existingTx, error: txErr } = await adminClient
    .from("billing_transactions")
    .select("*")
    .eq("razorpay_order_id", orderId)
    .maybeSingle();

  if (txErr) {
    return { ok: false, error: txErr.message };
  }
  if (!existingTx) {
    return { ok: false, notFound: true, error: "Billing order not found." };
  }

  const now = new Date();
  const nowIso = now.toISOString();
  const periodEndIso = new Date(now.getTime() + 30 * 24 * 60 * 60 * 1000).toISOString();

  // Atomically claim the transition -> 'paid' so verify and webhook cannot double-credit seats
  const { data: claimedTx, error: claimErr } = await adminClient
    .from("billing_transactions")
    .update({
      status: "paid",
      razorpay_payment_id: paymentId || existingTx.razorpay_payment_id,
      razorpay_signature: signature || existingTx.razorpay_signature,
      updated_at: nowIso,
      metadata: {
        ...(existingTx.metadata || {}),
        verified_via: verifiedVia,
        verified_at: nowIso,
        ...(rawEvent ? { webhook_event: rawEvent } : {}),
      },
    })
    .eq("id", existingTx.id)
    .neq("status", "paid")
    .select("*")
    .maybeSingle();

  if (claimErr) {
    // If concurrent webhook already claimed the payment ID, treat as fulfilled
    if (/duplicate|23505/i.test(String(claimErr.message || ""))) {
      const { data: currentCompany } = await adminClient
        .from("companies")
        .select("id, name, slug, subscription_status, trial_starts_at, trial_ends_at, seat_limit, price_per_seat_inr, is_billing_exempt, current_period_start, current_period_end, owner_email, owner_phone, razorpay_customer_id, razorpay_subscription_id, razorpay_token_id, razorpay_mandate_max_amount_inr, razorpay_mandate_method, razorpay_mandate_status")
        .eq("id", existingTx.company_id)
        .maybeSingle();

      return {
        ok: true,
        alreadyPaid: true,
        transaction: existingTx,
        company: currentCompany || null,
      };
    }
    return { ok: false, error: claimErr.message };
  }

  const { data: currentCompany } = await adminClient
    .from("companies")
    .select("id, name, slug, subscription_status, trial_starts_at, trial_ends_at, seat_limit, price_per_seat_inr, is_billing_exempt, current_period_start, current_period_end, owner_email, owner_phone, razorpay_customer_id, razorpay_subscription_id, razorpay_token_id, razorpay_mandate_max_amount_inr, razorpay_mandate_method, razorpay_mandate_status")
    .eq("id", existingTx.company_id)
    .maybeSingle();

  if (!claimedTx) {
    return {
      ok: true,
      alreadyPaid: true,
      transaction: existingTx,
      company: currentCompany || null,
    };
  }

  if (!currentCompany) {
    return { ok: false, error: "Target company no longer exists." };
  }

  const companyUpdate: Record<string, unknown> = {
    updated_at: nowIso,
  };

  const linkedSubId =
    existingTx.metadata?.razorpay_subscription_id ||
    (String(orderId).startsWith("sub_") ? orderId : null);
  if (linkedSubId && String(linkedSubId).startsWith("sub_")) {
    companyUpdate.razorpay_subscription_id = linkedSubId;
  }

  const isVariableMandateTx =
    existingTx.metadata?.billing_model === "variable_mandate" ||
    existingTx.metadata?.mode === "variable_mandate";
  if (isVariableMandateTx) {
    if (existingTx.metadata?.razorpay_customer_id) {
      companyUpdate.razorpay_customer_id = existingTx.metadata.razorpay_customer_id;
    }
    if (Number(existingTx.metadata?.mandate_max_amount_inr || 0) > 0) {
      companyUpdate.razorpay_mandate_max_amount_inr = Math.round(
        Number(existingTx.metadata.mandate_max_amount_inr)
      );
    }
  }

  if (claimedTx.transaction_type === "seat_addon") {
    const addedSeats = Math.max(0, Number(claimedTx.seats_delta || 0));
    companyUpdate.seat_limit = Math.max(1, Number(currentCompany.seat_limit || 1) + addedSeats);
    const currentStatus = String(currentCompany.subscription_status || "").toLowerCase();
    if (currentStatus === "active") {
      companyUpdate.subscription_status = "active";
      if (!currentCompany.current_period_start) {
        companyUpdate.current_period_start = nowIso;
      }
      if (
        !currentCompany.current_period_end ||
        new Date(currentCompany.current_period_end).getTime() <= now.getTime()
      ) {
        companyUpdate.current_period_end = periodEndIso;
      }
    } else if (currentStatus === "trialing" || currentStatus === "pilot_extended") {
      companyUpdate.subscription_status = currentStatus;
    } else {
      companyUpdate.subscription_status = "active";
      companyUpdate.current_period_start = nowIso;
      companyUpdate.current_period_end = periodEndIso;
    }
  } else {
    companyUpdate.subscription_status = "active";
    const { count: currentActiveUsers } = await adminClient
      .from("crm_users")
      .select("id", { count: "exact", head: true })
      .eq("company_id", currentCompany.id);
    const purchasedTotal = Math.max(
      1,
      Number(claimedTx.seats_delta || currentActiveUsers || currentCompany.seat_limit || 1)
    );
    companyUpdate.seat_limit = purchasedTotal;
    const baseTimeMs = currentCompany.current_period_end
      ? Math.max(now.getTime(), new Date(currentCompany.current_period_end).getTime())
      : now.getTime();
    companyUpdate.current_period_start = nowIso;
    companyUpdate.current_period_end = new Date(baseTimeMs + 30 * 24 * 60 * 60 * 1000).toISOString();
  }

  const { data: updatedCompany, error: compErr } = await adminClient
    .from("companies")
    .update(companyUpdate)
    .eq("id", currentCompany.id)
    .select("id, name, slug, subscription_status, trial_starts_at, trial_ends_at, seat_limit, price_per_seat_inr, is_billing_exempt, current_period_start, current_period_end, owner_email, owner_phone, razorpay_customer_id, razorpay_subscription_id, razorpay_token_id, razorpay_mandate_max_amount_inr, razorpay_mandate_method, razorpay_mandate_status")
    .single();

  if (compErr) {
    return { ok: false, error: compErr.message };
  }

  // Mark any linked trial enrollment as converted
  await adminClient
    .from("trial_enrollments")
    .update({ status: "converted" })
    .eq("provisioned_company_id", currentCompany.id)
    .in("status", ["pending", "provisioned"]);

  return {
    ok: true,
    alreadyPaid: false,
    transaction: claimedTx,
    company: updatedCompany,
  };
}
