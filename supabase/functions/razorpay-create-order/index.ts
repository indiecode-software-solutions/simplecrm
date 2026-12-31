import {
  corsHeaders,
  createServiceClients,
  getAuthenticatedCrmCaller,
  jsonResponse,
} from "../_shared/authBridge.ts";
import {
  DEFAULT_MANDATE_MAX_AMOUNT_INR,
  createOrFetchRazorpayCustomer,
  createVariableMandateOrder,
  getRazorpayCredentialsForPartner,
  hasBillingAccess,
  isCompanySubscriptionActive,
  sanitizeRazorpayContact,
} from "../_shared/billing.ts";

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") {
    return new Response("ok", { headers: corsHeaders });
  }

  if (req.method === "GET") {
    const keyId = (Deno.env.get("RAZORPAY_KEY_ID") ?? "").trim();
    const keySecret = (Deno.env.get("RAZORPAY_KEY_SECRET") ?? "").trim();
    return jsonResponse({
      status: "active",
      service: "simplecrm razorpay-create-order",
      configured: Boolean(keyId && keySecret),
    });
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
    const canBill = await hasBillingAccess(adminClient, caller.crmUser);
    if (!canBill) {
      return jsonResponse(
        { success: false, error: "Only workspace billing managers can initiate billing checkout." },
        403
      );
    }

    const companyId = caller.crmUser.company_id;
    const body = await req.json().catch(() => ({}));
    const transactionType = String(body.transactionType || "initial_activation");

    if (!["initial_activation", "seat_addon", "renewal"].includes(transactionType)) {
      return jsonResponse({ success: false, error: "Unsupported transactionType." }, 400);
    }

    const hasSeatsInput =
      body.seatsRequested !== undefined &&
      body.seatsRequested !== null &&
      body.seatsRequested !== "";
    const rawSeats = hasSeatsInput ? Number(body.seatsRequested) : 1;
    const seatsRequested = Math.round(rawSeats);
    if (!Number.isFinite(rawSeats) || seatsRequested < 1 || seatsRequested > 500) {
      return jsonResponse(
        { success: false, error: "seatsRequested must be between 1 and 500." },
        400
      );
    }

    const [{ data: company, error: compErr }, { count: activeUserCount }] = await Promise.all([
      adminClient
        .from("companies")
        .select(
          "id, name, slug, partner_key, seat_limit, price_per_seat_inr, is_billing_exempt, subscription_status, trial_ends_at, owner_email, owner_phone, razorpay_customer_id, razorpay_token_id, razorpay_mandate_max_amount_inr"
        )
        .eq("id", companyId)
        .single(),
      adminClient
        .from("crm_users")
        .select("id", { count: "exact", head: true })
        .eq("company_id", companyId),
    ]);

    if (compErr || !company) {
      return jsonResponse({ success: false, error: "Company workspace not found." }, 404);
    }

    if (company.is_billing_exempt) {
      return jsonResponse(
        { success: false, error: "This workspace is billing-exempt and does not require checkout." },
        400
      );
    }

    if (transactionType === "seat_addon" && !isCompanySubscriptionActive(company)) {
      return jsonResponse(
        {
          success: false,
          error: "Please activate your monthly plan for all active seats before adding extra seats.",
        },
        400
      );
    }

    const currentUsers = Number(activeUserCount || 0);
    const activeUserBillCount = Math.max(1, currentUsers);
    const seatsToBill =
      transactionType === "initial_activation" || transactionType === "renewal"
        ? activeUserBillCount
        : seatsRequested;

    if (
      (transactionType === "initial_activation" || transactionType === "renewal") &&
      hasSeatsInput &&
      seatsRequested < activeUserBillCount
    ) {
      return jsonResponse(
        {
          success: false,
          error: `Your workspace currently has ${currentUsers} active team member(s). Billing covers all active users.`,
        },
        400
      );
    }

    // Authoritative price computation from DB row (never trusts client amounts)
    const unitPriceInr = Math.max(1, Number(company.price_per_seat_inr || 999));
    const amountInr = seatsToBill * unitPriceInr;
    const amountPaise = Math.round(amountInr * 100);

    const { partnerKey, keyId, keySecret } = getRazorpayCredentialsForPartner(company.partner_key);

    if (!keyId || !keySecret) {
      return jsonResponse(
        {
          success: false,
          code: "RAZORPAY_NOT_CONFIGURED",
          error: "Online checkout is not configured for this workspace channel yet.",
          summary: {
            transactionType,
            seatsRequested: seatsToBill,
            unitPriceInr,
            amountInr,
            currency: "INR",
          },
        },
        503
      );
    }

    const receipt = `scrm_${company.id.slice(0, 8)}_${Date.now()}`.slice(0, 40);
    const basicAuth = btoa(`${keyId}:${keySecret}`);
    const prefillEmail = caller.crmUser.email || company.owner_email || "";
    const prefillName = caller.crmUser.name || company.name || "Workspace Admin";
    const prefillContact = sanitizeRazorpayContact(company.owner_phone) || "";

    const useVariableMandate =
      transactionType === "initial_activation" ||
      transactionType === "renewal" ||
      body.mode === "variable_mandate";

    if (useVariableMandate) {
      let customerId = String(company.razorpay_customer_id || "").trim();
      if (!customerId) {
        const custRes = await createOrFetchRazorpayCustomer(basicAuth, {
          name: prefillName,
          email: prefillEmail,
          contact: prefillContact || undefined,
          companyId: company.id,
        });
        if (!custRes?.id) {
          return jsonResponse(
            {
              success: false,
              error: custRes?.error || "Could not initialize Razorpay customer for Autopay mandate.",
            },
            502
          );
        }
        customerId = custRes.id;
        await adminClient
          .from("companies")
          .update({
            razorpay_customer_id: customerId,
            updated_at: new Date().toISOString(),
          })
          .eq("id", company.id);
      }

      const requestedMaxInr = Number(body.maxAmountInr || 0);
      const mandateMaxAmountInr = Math.max(
        DEFAULT_MANDATE_MAX_AMOUNT_INR,
        amountInr,
        Number.isFinite(requestedMaxInr) ? Math.round(requestedMaxInr) : 0
      );
      const rawMethod = String(body.mandateMethod || "upi").trim().toLowerCase();
      const mandateMethod: "upi" | "card" | "emandate" =
        rawMethod === "card"
          ? "card"
          : rawMethod === "emandate"
            ? "emandate"
            : "upi";

      const mandateRes = await createVariableMandateOrder(basicAuth, {
        amountPaise,
        customerId,
        companyId: company.id,
        companyName: company.name,
        partnerKey,
        transactionType,
        seatsToBill,
        unitPriceInr,
        receipt,
        maxAmountInr: mandateMaxAmountInr,
        method: mandateMethod,
        initiatedByEmail: caller.crmUser.email,
      });

      if (!mandateRes.ok) {
        return jsonResponse(
          {
            success: false,
            code: "MANDATE_ORDER_FAILED",
            error: mandateRes.error,
          },
          502
        );
      }

      const { data: txRow, error: txInsertErr } = await adminClient
        .from("billing_transactions")
        .insert([{
          company_id: company.id,
          transaction_type: transactionType,
          seats_delta: seatsToBill,
          amount_inr: amountInr,
          unit_price_inr: unitPriceInr,
          currency: "INR",
          razorpay_order_id: mandateRes.id,
          partner_key: partnerKey,
          status: "created",
          metadata: {
            receipt,
            partner_key: partnerKey,
            mode: "variable_mandate",
            billing_model: "variable_mandate",
            mandate_method: mandateMethod,
            razorpay_customer_id: customerId,
            mandate_max_amount_inr: mandateRes.maxAmountInr,
            initiated_by_user_id: caller.crmUser.id,
            initiated_by_email: caller.crmUser.email,
            billing_gstin: body.gstin ? String(body.gstin).trim().slice(0, 20) : null,
            billing_name: body.billingName ? String(body.billingName).trim().slice(0, 120) : null,
          },
        }])
        .select("id, razorpay_order_id, amount_inr, seats_delta, transaction_type, status")
        .single();

      if (txInsertErr || !txRow) {
        return jsonResponse(
          { success: false, error: txInsertErr?.message || "Could not record billing order." },
          500
        );
      }

      return jsonResponse({
        success: true,
        keyId,
        orderId: mandateRes.id,
        customerId,
        subscriptionId: null,
        mode: "variable_mandate",
        mandateMethod,
        recurring: true,
        mandateMaxAmountInr: mandateRes.maxAmountInr,
        amountPaise,
        amountInr,
        unitPriceInr,
        currency: "INR",
        transactionId: txRow.id,
        companyName: company.name,
        prefill: {
          name: prefillName,
          email: prefillEmail,
          contact: prefillContact,
        },
      });
    }

    // Standard one-time order (legacy fixed-subscription seat_addon only)
    const orderRes = await fetch("https://api.razorpay.com/v1/orders", {
      method: "POST",
      headers: {
        Authorization: `Basic ${basicAuth}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        amount: amountPaise,
        currency: "INR",
        receipt,
        notes: {
          company_id: company.id,
          company_name: company.name,
          partner_key: partnerKey,
          transaction_type: transactionType,
          seats_delta: String(seatsToBill),
          unit_price_inr: String(unitPriceInr),
          initiated_by: caller.crmUser.email,
        },
      }),
    });

    const orderData = await orderRes.json().catch(() => null);
    if (!orderRes.ok || !orderData?.id) {
      return jsonResponse(
        {
          success: false,
          error:
            (orderData as any)?.error?.description ||
            (orderData as any)?.error?.reason ||
            "Failed to initialize Razorpay checkout.",
        },
        502
      );
    }

    const { data: txRow, error: txInsertErr } = await adminClient
      .from("billing_transactions")
      .insert([{
        company_id: company.id,
        transaction_type: transactionType,
        seats_delta: seatsToBill,
        amount_inr: amountInr,
        unit_price_inr: unitPriceInr,
        currency: "INR",
        razorpay_order_id: orderData.id,
        partner_key: partnerKey,
        status: "created",
        metadata: {
          receipt,
          partner_key: partnerKey,
          mode: "order",
          initiated_by_user_id: caller.crmUser.id,
          initiated_by_email: caller.crmUser.email,
          billing_gstin: body.gstin ? String(body.gstin).trim().slice(0, 20) : null,
          billing_name: body.billingName ? String(body.billingName).trim().slice(0, 120) : null,
        },
      }])
      .select("id, razorpay_order_id, amount_inr, seats_delta, transaction_type, status")
      .single();

    if (txInsertErr || !txRow) {
      return jsonResponse(
        { success: false, error: txInsertErr?.message || "Could not record billing order." },
        500
      );
    }

    return jsonResponse({
      success: true,
      keyId,
      orderId: orderData.id,
      subscriptionId: null,
      mode: "order",
      recurring: false,
      amountPaise,
      amountInr,
      unitPriceInr,
      currency: "INR",
      transactionId: txRow.id,
      companyName: company.name,
      prefill: {
        name: prefillName,
        email: prefillEmail,
        contact: prefillContact,
      },
    });
  } catch (err: any) {
    console.error("[razorpay-create-order] Unexpected error:", err);
    return jsonResponse(
      { success: false, error: err?.message || "Failed to initialize checkout." },
      500
    );
  }
});
