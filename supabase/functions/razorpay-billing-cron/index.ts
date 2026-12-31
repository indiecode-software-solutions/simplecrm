import {
  corsHeaders,
  createServiceClients,
  isCronSecretRequest,
  isServiceRoleRequest,
  jsonResponse,
  sendSystemResendEmail,
} from "../_shared/authBridge.ts";
import {
  DEFAULT_MANDATE_MAX_AMOUNT_INR,
  createRecurringChargeOrder,
  executeRecurringPayment,
  finalizePaidBillingTransaction,
  getRazorpayCredentialsForPartner,
} from "../_shared/billing.ts";

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") {
    return new Response("ok", {
      headers: {
        ...corsHeaders,
        "Access-Control-Allow-Headers":
          "authorization, x-client-info, apikey, content-type, x-cron-secret",
      },
    });
  }

  if (req.method === "GET") {
    return jsonResponse({ status: "active", service: "simplecrm razorpay-billing-cron" });
  }

  if (req.method !== "POST") {
    return jsonResponse({ success: false, error: "Method not allowed." }, 405);
  }

  const authorized = isCronSecretRequest(req) || (await isServiceRoleRequest(req));
  if (!authorized) {
    return jsonResponse({ success: false, error: "Unauthorized." }, 401);
  }

  try {
    const { adminClient } = createServiceClients();
    const body = await req.json().catch(() => ({}));
    const dryRun = Boolean(body.dryRun);
    const targetCompanyId = body.companyId ? String(body.companyId).trim() : null;

    const now = new Date();
    const nowIso = now.toISOString();
    const dueCutoffIso = new Date(now.getTime() + 36 * 60 * 60 * 1000).toISOString();
    const retryCutoffIso = new Date(now.getTime() - 48 * 60 * 60 * 1000).toISOString();
    const inFlightCutoffIso = new Date(now.getTime() - 72 * 60 * 60 * 1000).toISOString();

    let query = adminClient
      .from("companies")
      .select(
        "id, name, partner_key, subscription_status, is_billing_exempt, price_per_seat_inr, current_period_end, owner_email, owner_phone, razorpay_customer_id, razorpay_token_id, razorpay_mandate_max_amount_inr, razorpay_mandate_status, last_billing_attempt_at"
      )
      .eq("subscription_status", "active")
      .not("razorpay_token_id", "is", null)
      .not("razorpay_customer_id", "is", null)
      .not("current_period_end", "is", null)
      .lte("current_period_end", dueCutoffIso)
      .or(`last_billing_attempt_at.is.null,last_billing_attempt_at.lt.${retryCutoffIso}`);

    if (targetCompanyId) {
      query = query.eq("id", targetCompanyId);
    }

    const { data: rows, error: fetchErr } = await query;
    if (fetchErr) {
      return jsonResponse({ success: false, error: fetchErr.message }, 500);
    }

    const candidates = (rows || []).filter((c) => {
      if (c.is_billing_exempt) return false;
      const mStatus = String(c.razorpay_mandate_status || "confirmed").toLowerCase();
      return mStatus === "confirmed";
    });

    const results: Array<Record<string, unknown>> = [];

    for (const company of candidates) {
      // Skip if an automated or manual renewal order is already in flight
      const { data: inFlight } = await adminClient
        .from("billing_transactions")
        .select("id")
        .eq("company_id", company.id)
        .eq("transaction_type", "renewal")
        .eq("status", "created")
        .gt("created_at", inFlightCutoffIso)
        .limit(1)
        .maybeSingle();

      if (inFlight) {
        results.push({ companyId: company.id, status: "in_flight" });
        continue;
      }

      const { count: activeUserCount } = await adminClient
        .from("crm_users")
        .select("id", { count: "exact", head: true })
        .eq("company_id", company.id);

      const activeUsers = Math.max(1, Number(activeUserCount || 1));
      const unitPriceInr = Math.max(1, Number(company.price_per_seat_inr || 999));
      const amountInr = activeUsers * unitPriceInr;
      const amountPaise = Math.round(amountInr * 100);
      const mandateMaxInr = Math.max(
        1,
        Number(company.razorpay_mandate_max_amount_inr || DEFAULT_MANDATE_MAX_AMOUNT_INR)
      );

      const { partnerKey, keyId, keySecret } = getRazorpayCredentialsForPartner(company.partner_key);

      if (amountInr > mandateMaxInr) {
        if (!dryRun) {
          const updatePayload: Record<string, unknown> = {
            last_billing_attempt_at: nowIso,
            updated_at: nowIso,
          };
          if (company.current_period_end && new Date(company.current_period_end).getTime() <= now.getTime()) {
            updatePayload.subscription_status = "past_due";
          }
          await adminClient
            .from("companies")
            .update(updatePayload)
            .eq("id", company.id);

          if (company.owner_email) {
            const billingUrl =
              partnerKey === "capoasis"
                ? "https://simplecrm.capoasis.com/billing"
                : "https://simplecrm.indiecode.in/billing";
            await sendSystemResendEmail({
              adminClient,
              companyId: company.id,
              to: [company.owner_email],
              subject: "Action required: Raise your Autopay limit for monthly renewal",
              templateName: "billing_mandate_cap_exceeded",
              html: `
                <div style="font-family:Inter,Arial,sans-serif;color:#18181b;line-height:1.6;">
                  <p>Hi ${company.name || "there"},</p>
                  <p>Your upcoming monthly bill for <strong>${activeUsers} active user${activeUsers > 1 ? "s" : ""}</strong> is <strong>₹${amountInr.toLocaleString("en-IN")}</strong>, which exceeds your approved Autopay limit of <strong>₹${mandateMaxInr.toLocaleString("en-IN")}</strong>.</p>
                  <p>To prevent any interruption to your workspace, please visit Billing and click <strong>Raise Autopay Limit</strong> once to approve the higher limit.</p>
                  <p><a href="${billingUrl}" style="display:inline-block;padding:10px 16px;background:#18181b;color:#ffffff;text-decoration:none;border-radius:6px;font-weight:500;">Open Billing</a></p>
                </div>
              `,
            });
          }
        }

        results.push({
          companyId: company.id,
          partnerKey,
          status: "cap_exceeded",
          activeUsers,
          amountInr,
          mandateMaxInr,
        });
        continue;
      }

      if (!keyId || !keySecret) {
        results.push({ companyId: company.id, partnerKey, status: "missing_credentials" });
        continue;
      }

      if (dryRun) {
        results.push({
          companyId: company.id,
          partnerKey,
          status: "dry_run",
          activeUsers,
          amountInr,
          mandateMaxInr,
        });
        continue;
      }

      // Stamp attempt timestamp BEFORE calling Razorpay to prevent concurrent double-debits
      await adminClient
        .from("companies")
        .update({ last_billing_attempt_at: nowIso, updated_at: nowIso })
        .eq("id", company.id);

      const basicAuth = btoa(`${keyId}:${keySecret}`);
      const receipt = `scrm_ren_${company.id.slice(0, 8)}_${Date.now()}`.slice(0, 40);
      const notes = {
        company_id: company.id,
        company_name: company.name || "simplecrm",
        partner_key: partnerKey,
        transaction_type: "renewal",
        seats_delta: String(activeUsers),
        unit_price_inr: String(unitPriceInr),
        billing_model: "variable_mandate",
        triggered_by: "razorpay-billing-cron",
      };

      const orderRes = await createRecurringChargeOrder(basicAuth, {
        amountPaise,
        receipt,
        notes,
      });

      if (!orderRes.ok) {
        results.push({
          companyId: company.id,
          partnerKey,
          status: "order_failed",
          error: orderRes.error,
        });
        continue;
      }

      const { data: txRow, error: txInsertErr } = await adminClient
        .from("billing_transactions")
        .insert([{
          company_id: company.id,
          transaction_type: "renewal",
          seats_delta: activeUsers,
          amount_inr: amountInr,
          unit_price_inr: unitPriceInr,
          currency: "INR",
          razorpay_order_id: orderRes.orderId,
          partner_key: partnerKey,
          status: "created",
          metadata: {
            receipt,
            partner_key: partnerKey,
            mode: "variable_mandate",
            billing_model: "variable_mandate",
            triggered_by: "razorpay-billing-cron",
            razorpay_token_id: company.razorpay_token_id,
            razorpay_customer_id: company.razorpay_customer_id,
          },
        }])
        .select("id")
        .single();

      if (txInsertErr || !txRow) {
        results.push({
          companyId: company.id,
          partnerKey,
          status: "tx_insert_failed",
          error: txInsertErr?.message || "Could not record renewal transaction",
        });
        continue;
      }

      const payRes = await executeRecurringPayment(basicAuth, {
        email: company.owner_email || "billing@simplecrm.app",
        contact: company.owner_phone || undefined,
        amountPaise,
        orderId: orderRes.orderId,
        customerId: company.razorpay_customer_id,
        tokenId: company.razorpay_token_id,
        description: `${company.name || "simplecrm"} · ${activeUsers} Active User${activeUsers > 1 ? "s" : ""} Monthly`,
        notes,
      });

      if (!payRes.ok) {
        await adminClient
          .from("billing_transactions")
          .update({
            status: "failed",
            updated_at: new Date().toISOString(),
            metadata: {
              receipt,
              partner_key: partnerKey,
              mode: "variable_mandate",
              billing_model: "variable_mandate",
              triggered_by: "razorpay-billing-cron",
              razorpay_token_id: company.razorpay_token_id,
              razorpay_customer_id: company.razorpay_customer_id,
              failure_reason: payRes.error || "recurring_charge_failed",
            },
          })
          .eq("id", txRow.id);

        results.push({
          companyId: company.id,
          partnerKey,
          status: "failed",
          orderId: orderRes.orderId,
          error: payRes.error,
        });
        continue;
      }

      await adminClient
        .from("billing_transactions")
        .update({
          ...(payRes.paymentId ? { razorpay_payment_id: payRes.paymentId } : {}),
          updated_at: new Date().toISOString(),
        })
        .eq("id", txRow.id);

      // Immediate capture (e.g., cards) can be finalized right away;
      // UPI Autopay settles asynchronously via payment.captured webhook after 24–36h PDN.
      if (String(payRes.status || "").toLowerCase() === "captured") {
        await finalizePaidBillingTransaction(adminClient, {
          orderId: orderRes.orderId,
          paymentId: payRes.paymentId || null,
          signature: "cron_recurring_captured",
          verifiedVia: "razorpay_webhook",
        });
      }

      results.push({
        companyId: company.id,
        partnerKey,
        status: String(payRes.status || "initiated"),
        orderId: orderRes.orderId,
        paymentId: payRes.paymentId || null,
        activeUsers,
        amountInr,
      });
    }

    return jsonResponse({
      success: true,
      dryRun,
      checked: candidates.length,
      results,
    });
  } catch (err: any) {
    console.error("[razorpay-billing-cron] Unexpected error:", err);
    return jsonResponse(
      { success: false, error: err?.message || "Billing cron failed." },
      500
    );
  }
});
