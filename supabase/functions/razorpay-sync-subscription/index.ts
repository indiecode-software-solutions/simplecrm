import {
  corsHeaders,
  createServiceClients,
  getAuthenticatedCrmCaller,
  jsonResponse,
} from "../_shared/authBridge.ts";
import {
  DEFAULT_MANDATE_MAX_AMOUNT_INR,
  getRazorpayCredentialsForPartner,
  updateRazorpaySubscriptionQuantity,
} from "../_shared/billing.ts";

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") {
    return new Response("ok", { headers: corsHeaders });
  }

  if (req.method === "GET") {
    return jsonResponse({ status: "active", service: "simplecrm razorpay-sync-subscription" });
  }

  if (req.method !== "POST") {
    return jsonResponse({ success: false, error: "Method not allowed." }, 405);
  }

  try {
    const { adminClient } = createServiceClients();
    const caller = await getAuthenticatedCrmCaller(req, adminClient);
    if (!caller) {
      return jsonResponse({ success: false, error: "Authentication required." }, 401);
    }

    await req.json().catch(() => ({}));
    const targetCompanyId = caller.crmUser.company_id;

    if (!targetCompanyId) {
      return jsonResponse({ success: false, error: "Access denied." }, 403);
    }

    // 1. Fetch company and active user count
    const [{ data: company, error: compErr }, { count: activeUserCount }] = await Promise.all([
      adminClient
        .from("companies")
        .select("id, name, partner_key, razorpay_subscription_id, razorpay_token_id, razorpay_mandate_max_amount_inr, razorpay_mandate_status, price_per_seat_inr, seat_limit, subscription_status")
        .eq("id", targetCompanyId)
        .single(),
      adminClient
        .from("crm_users")
        .select("id", { count: "exact", head: true })
        .eq("company_id", targetCompanyId),
    ]);

    if (compErr || !company) {
      return jsonResponse({ success: false, error: "Company not found." }, 404);
    }

    const currentUsers = Math.max(1, Number(activeUserCount || 1));
    const existingSeatLimit = Math.max(1, Number(company.seat_limit || 1));
    const companyStatus = String(company.subscription_status || "").toLowerCase();
    const mandateStatus = String(company.razorpay_mandate_status || "confirmed").toLowerCase();
    const hasVariableMandate =
      Boolean(company.razorpay_token_id) &&
      mandateStatus !== "cancelled" &&
      mandateStatus !== "rejected";

    // Variable-mandate workspaces auto-bill active user count next cycle — no Razorpay PATCH needed
    if (hasVariableMandate) {
      await adminClient
        .from("companies")
        .update({
          seat_limit: currentUsers,
          updated_at: new Date().toISOString(),
        })
        .eq("id", company.id);

      const unitPriceInr = Math.max(1, Number(company.price_per_seat_inr || 999));
      const mandateMaxAmountInr = Math.max(
        DEFAULT_MANDATE_MAX_AMOUNT_INR,
        Number(company.razorpay_mandate_max_amount_inr || DEFAULT_MANDATE_MAX_AMOUNT_INR)
      );
      const exceedsMandateCap = currentUsers * unitPriceInr > mandateMaxAmountInr;

      return jsonResponse({
        success: true,
        mode: "variable_mandate",
        companyId: company.id,
        activeUsers: currentUsers,
        paidSeats: currentUsers,
        mandateMaxAmountInr,
        exceedsMandateCap,
        razorpaySynced: true,
        requiresSeatUpdate: false,
      });
    }

    // 2. If an active Razorpay subscription exists, update quantity on Razorpay
    const subId = company.razorpay_subscription_id;
    const { keyId, keySecret } = getRazorpayCredentialsForPartner(company.partner_key);

    let razorpaySynced = false;
    let rzpError: string | null = null;

    if (subId && keyId && keySecret) {
      const basicAuth = btoa(`${keyId}:${keySecret}`);
      const updateRes = await updateRazorpaySubscriptionQuantity(basicAuth, subId, currentUsers);
      if (updateRes.ok) {
        razorpaySynced = true;
      } else {
        rzpError = updateRes.error || "Failed to update quantity on Razorpay";
        console.warn(`[razorpay-sync-subscription] Warning updating subscription ${subId}:`, rzpError);
      }
    }

    // 3. Only raise seat_limit when Razorpay confirmed the new quantity (prevents free extra seats on UPI Autopay)
    const shouldUpdateSeatLimit =
      razorpaySynced ||
      currentUsers <= existingSeatLimit ||
      (!subId && companyStatus !== "active");

    if (shouldUpdateSeatLimit) {
      await adminClient
        .from("companies")
        .update({
          seat_limit: currentUsers,
          updated_at: new Date().toISOString(),
        })
        .eq("id", company.id);
    }

    return jsonResponse({
      success: true,
      companyId: company.id,
      activeUsers: currentUsers,
      paidSeats: shouldUpdateSeatLimit ? currentUsers : existingSeatLimit,
      subscriptionId: subId || null,
      razorpaySynced,
      requiresSeatUpdate: Boolean(subId && !razorpaySynced && currentUsers > existingSeatLimit),
      warning: rzpError,
    });
  } catch (err: any) {
    console.error("[razorpay-sync-subscription] Unexpected error:", err);
    return jsonResponse(
      { success: false, error: err?.message || "Failed to synchronize seats." },
      500
    );
  }
});

