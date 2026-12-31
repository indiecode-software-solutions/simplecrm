import {
  corsHeaders,
  createServiceClients,
  getAuthenticatedCrmCaller,
  jsonResponse,
} from "../_shared/authBridge.ts";
import {
  cancelRazorpaySubscription,
  finalizePaidBillingTransaction,
  getRazorpayCredentialsForPartner,
  hasBillingAccess,
  verifyRazorpayPaymentSignature,
  verifyRazorpaySubscriptionSignature,
  fetchRazorpayPaymentToken,
} from "../_shared/billing.ts";

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") {
    return new Response("ok", { headers: corsHeaders });
  }

  if (req.method === "GET") {
    return jsonResponse({ status: "active", service: "simplecrm razorpay-verify" });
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
        { success: false, error: "Only workspace billing managers can verify payments." },
        403
      );
    }

    const { data: compRow } = await adminClient
      .from("companies")
      .select("partner_key, razorpay_subscription_id")
      .eq("id", caller.crmUser.company_id)
      .maybeSingle();
    const previousSubscriptionId = String(compRow?.razorpay_subscription_id || "").trim();

    const { keyId, keySecret } = getRazorpayCredentialsForPartner(compRow?.partner_key);
    if (!keySecret) {
      return jsonResponse(
        {
          success: false,
          code: "RAZORPAY_NOT_CONFIGURED",
          error: "Online checkout is not configured for this workspace channel yet.",
        },
        503
      );
    }

    const body = await req.json().catch(() => ({}));
    const subscriptionId = String(body.razorpay_subscription_id || "").trim();
    const orderId = String(body.razorpay_order_id || subscriptionId || "").trim();
    const paymentId = String(body.razorpay_payment_id || "").trim();
    const signature = String(body.razorpay_signature || "").trim();

    if ((!orderId && !subscriptionId) || !paymentId) {
      return jsonResponse(
        { success: false, error: "Missing Razorpay payment verification fields." },
        400
      );
    }

    // Bind order/subscription lookup strictly to caller's own company BEFORE verifying
    const effectiveLookupId = orderId || subscriptionId;
    let { data: txCheck } = await adminClient
      .from("billing_transactions")
      .select("id, company_id, partner_key, razorpay_order_id, metadata")
      .eq("razorpay_order_id", effectiveLookupId)
      .maybeSingle();

    if (!txCheck && subscriptionId) {
      const { data: fallbackTx } = await adminClient
        .from("billing_transactions")
        .select("id, company_id, partner_key, razorpay_order_id, metadata")
        .eq("metadata->>razorpay_subscription_id", subscriptionId)
        .maybeSingle();
      txCheck = fallbackTx;
    }

    if (!txCheck || txCheck.company_id !== caller.crmUser.company_id) {
      return jsonResponse(
        { success: false, error: "Billing order not found for your workspace." },
        404
      );
    }

    const dbSubscriptionId = String(
      txCheck.metadata?.razorpay_subscription_id || subscriptionId || ""
    ).trim();
    const dbOrderId = String(txCheck.razorpay_order_id || orderId || "").trim();
    const resolvedCreds = txCheck.partner_key
      ? getRazorpayCredentialsForPartner(txCheck.partner_key)
      : { keyId, keySecret };
    const activeKeyId = resolvedCreds.keyId || keyId;
    const activeKeySecret = resolvedCreds.keySecret || keySecret;
    const basicAuth = activeKeyId && activeKeySecret ? btoa(`${activeKeyId}:${activeKeySecret}`) : "";

    let validSignature = false;
    let verifiedVia = "hmac";

    if (signature && dbSubscriptionId) {
      validSignature = await verifyRazorpaySubscriptionSignature({
        subscriptionId: dbSubscriptionId,
        paymentId,
        signature,
        secret: activeKeySecret,
      });
      if (validSignature) verifiedVia = "hmac_subscription";
    }
    if (!validSignature && signature && dbOrderId) {
      validSignature = await verifyRazorpayPaymentSignature({
        orderId: dbOrderId,
        paymentId,
        signature,
        secret: activeKeySecret,
      });
      if (validSignature) verifiedVia = "hmac_order";
    }

    // Server-to-server fallback via Razorpay REST API (handles UPI Autopay/subscription
    // signatures generated against the underlying invoice order_id or secret rotation)
    let fetchedPayment: any = null;
    if (!validSignature && basicAuth && paymentId) {
      try {
        const payRes = await fetch(
          `https://api.razorpay.com/v1/payments/${encodeURIComponent(paymentId)}`,
          { headers: { Authorization: `Basic ${basicAuth}` } }
        );
        if (payRes.ok) {
          fetchedPayment = await payRes.json().catch(() => null);
        } else {
          console.warn(`[razorpay-verify] Razorpay payment lookup returned HTTP ${payRes.status}`);
        }

        const rzpOrderId = String(fetchedPayment?.order_id || "").trim();
        if (signature && rzpOrderId) {
          const orderSigOk = await verifyRazorpayPaymentSignature({
            orderId: rzpOrderId,
            paymentId,
            signature,
            secret: activeKeySecret,
          });
          if (orderSigOk) {
            validSignature = true;
            verifiedVia = "hmac_rzp_order_id";
          }
        }

        const payStatus = String(fetchedPayment?.status || "").toLowerCase();
        const isPaidStatus = payStatus === "captured" || payStatus === "authorized";

        if (!validSignature && isPaidStatus) {
          if (dbSubscriptionId) {
            const subRes = await fetch(
              `https://api.razorpay.com/v1/subscriptions/${encodeURIComponent(dbSubscriptionId)}`,
              { headers: { Authorization: `Basic ${basicAuth}` } }
            );
            const subJson = subRes.ok ? await subRes.json().catch(() => null) : null;
            const subStatus = String(subJson?.status || "").toLowerCase();
            const subCompanyId = String(subJson?.notes?.company_id || "").trim();
            const payCompanyId = String(fetchedPayment?.notes?.company_id || "").trim();
            const validSubStatus = ["authenticated", "active", "completed", "pending"].includes(subStatus);

            if (
              subJson &&
              validSubStatus &&
              (subCompanyId === caller.crmUser.company_id || payCompanyId === caller.crmUser.company_id)
            ) {
              validSignature = true;
              verifiedVia = "api_subscription";
            }
          } else if (dbOrderId && rzpOrderId && rzpOrderId === dbOrderId) {
            validSignature = true;
            verifiedVia = "api_order";
          }
        }
      } catch (apiErr: any) {
        console.warn("[razorpay-verify] Razorpay API fallback error:", apiErr?.message || apiErr);
      }
    }

    if (!validSignature) {
      console.warn(
        `[razorpay-verify] Verification failed for tx=${txCheck.id} sub=${dbSubscriptionId || "none"} pay=${paymentId} status=${fetchedPayment?.status || "unknown"}`
      );
      return jsonResponse(
        { success: false, error: "Invalid Razorpay payment signature." },
        403
      );
    }

    if (verifiedVia !== "hmac_subscription" && verifiedVia !== "hmac_order") {
      console.warn(`[razorpay-verify] Verified tx=${txCheck.id} via ${verifiedVia}`);
    }

    const res = await finalizePaidBillingTransaction(adminClient, {
      orderId: txCheck.razorpay_order_id || effectiveLookupId,
      paymentId,
      signature: signature || verifiedVia,
      verifiedVia: "checkout_verify",
    });

    if (!res.ok) {
      return jsonResponse(
        { success: false, error: res.error || "Could not finalize payment." },
        res.notFound ? 404 : 500
      );
    }

    // Preserve real Razorpay subscription ID (sub_...); only fall back to token_... for non-subscription mandates
    if (dbSubscriptionId.startsWith("sub_")) {
      let customerId: string | null = fetchedPayment?.customer_id || null;
      if (!customerId && basicAuth && paymentId) {
        const tokenInfo = await fetchRazorpayPaymentToken(basicAuth, paymentId);
        customerId = tokenInfo?.customerId || null;
      }
      await adminClient
        .from("companies")
        .update({
          razorpay_subscription_id: dbSubscriptionId,
          ...(customerId ? { razorpay_customer_id: customerId } : {}),
          updated_at: new Date().toISOString(),
        })
        .eq("id", caller.crmUser.company_id);

      // Cancel any previous Razorpay subscription so upgrading or changing payment method never double-bills
      if (
        previousSubscriptionId.startsWith("sub_") &&
        previousSubscriptionId !== dbSubscriptionId &&
        basicAuth
      ) {
        const cancelRes = await cancelRazorpaySubscription(basicAuth, previousSubscriptionId);
        if (!cancelRes.ok) {
          console.warn(
            `[razorpay-verify] Could not cancel replaced subscription ${previousSubscriptionId}:`,
            cancelRes.error
          );
        }
      }
    } else if (basicAuth && paymentId) {
      const tokenInfo = await fetchRazorpayPaymentToken(basicAuth, paymentId);
      if (tokenInfo?.tokenId) {
        await adminClient
          .from("companies")
          .update({
            razorpay_subscription_id: tokenInfo.tokenId,
            ...(tokenInfo.customerId ? { razorpay_customer_id: tokenInfo.customerId } : {}),
            updated_at: new Date().toISOString(),
          })
          .eq("id", caller.crmUser.company_id);
      }
    }

    return jsonResponse({
      success: true,
      alreadyPaid: Boolean(res.alreadyPaid),
      company: res.company,
      transaction: res.transaction,
    });
  } catch (err: any) {
    console.error("[razorpay-verify] Unexpected error:", err);
    return jsonResponse(
      { success: false, error: err?.message || "Payment verification failed." },
      500
    );
  }
});

