import {
  corsHeaders,
  createServiceClients,
  jsonResponse,
} from "../_shared/authBridge.ts";
import {
  finalizePaidBillingTransaction,
  getRazorpayCredentialsForPartner,
  normalizePartnerKey,
  verifyRazorpayWebhookSignature,
} from "../_shared/billing.ts";

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") {
    return new Response("ok", {
      headers: {
        ...corsHeaders,
        "Access-Control-Allow-Headers":
          "authorization, x-client-info, apikey, content-type, x-razorpay-signature",
      },
    });
  }

  if (req.method === "GET") {
    return jsonResponse({ status: "active", service: "simplecrm razorpay-webhook" });
  }

  if (req.method !== "POST") {
    return jsonResponse({ error: "Method not allowed." }, 405);
  }

  try {
    const reqUrl = new URL(req.url);
    const webhookPartner = normalizePartnerKey(reqUrl.searchParams.get("partner"));
    const { webhookSecret } = getRazorpayCredentialsForPartner(webhookPartner);
    if (!webhookSecret) {
      return jsonResponse({ error: "Webhook secret is not configured for this channel." }, 503);
    }

    const signature = (req.headers.get("x-razorpay-signature") ?? "").trim();
    const rawBody = await req.text();

    const valid = await verifyRazorpayWebhookSignature({
      rawBody,
      signature,
      secret: webhookSecret,
    });

    if (!valid) {
      return jsonResponse({ error: "Invalid Razorpay webhook signature." }, 403);
    }

    const eventPayload = JSON.parse(rawBody || "{}");
    const eventName = String(eventPayload.event || "");
    const paymentEntity = eventPayload.payload?.payment?.entity || null;
    const orderEntity = eventPayload.payload?.order?.entity || null;
    const subscriptionEntity = eventPayload.payload?.subscription?.entity || null;
    const tokenEntity = eventPayload.payload?.token?.entity || null;

    const orderId = String(paymentEntity?.order_id || orderEntity?.id || "").trim();
    const paymentId = paymentEntity?.id ? String(paymentEntity.id).trim() : null;
    const subscriptionId = String(subscriptionEntity?.id || "").trim();

    const { adminClient } = createServiceClients();

    // 0a. Variable mandate token confirmed
    if (eventName === "token.confirmed") {
      const tokenId = String(tokenEntity?.id || "").trim();
      const customerId = String(tokenEntity?.customer_id || "").trim();
      const method = tokenEntity?.method ? String(tokenEntity.method) : null;
      const maxAmountInr = Math.round(Number(tokenEntity?.max_amount || 0) / 100);
      const noteCompanyId = String(tokenEntity?.notes?.company_id || "").trim();

      if (!tokenId) {
        return jsonResponse({ received: true, skipped: "missing_token_id" });
      }

      let company: { id: string; partner_key?: string | null } | null = null;
      if (customerId) {
        const { data: compByCust } = await adminClient
          .from("companies")
          .select("id, partner_key")
          .eq("razorpay_customer_id", customerId)
          .maybeSingle();
        company = compByCust;
      }
      if (!company && noteCompanyId) {
        const { data: compById } = await adminClient
          .from("companies")
          .select("id, partner_key")
          .eq("id", noteCompanyId)
          .maybeSingle();
        company = compById;
      }

      if (company && (!company.partner_key || normalizePartnerKey(company.partner_key) === webhookPartner)) {
        const updatePayload: Record<string, unknown> = {
          razorpay_token_id: tokenId,
          razorpay_mandate_status: "confirmed",
          updated_at: new Date().toISOString(),
        };
        if (customerId) updatePayload.razorpay_customer_id = customerId;
        if (method) updatePayload.razorpay_mandate_method = method;
        if (maxAmountInr > 0) updatePayload.razorpay_mandate_max_amount_inr = maxAmountInr;

        await adminClient
          .from("companies")
          .update(updatePayload)
          .eq("id", company.id);
      }

      return jsonResponse({ received: true, event: eventName });
    }

    // 0b. Variable mandate token cancelled / rejected / paused
    if (
      eventName === "token.cancelled" ||
      eventName === "token.rejected" ||
      eventName === "token.paused"
    ) {
      const tokenId = String(tokenEntity?.id || "").trim();
      if (!tokenId) {
        return jsonResponse({ received: true, skipped: "missing_token_id" });
      }

      // Strict match by razorpay_token_id so deleting a replaced old token never wipes the new token
      const { data: company } = await adminClient
        .from("companies")
        .select("id, partner_key")
        .eq("razorpay_token_id", tokenId)
        .maybeSingle();

      if (company && (!company.partner_key || normalizePartnerKey(company.partner_key) === webhookPartner)) {
        const statusName = eventName.split(".")[1];
        const updatePayload: Record<string, unknown> = {
          razorpay_mandate_status: statusName,
          updated_at: new Date().toISOString(),
        };
        if (statusName === "cancelled" || statusName === "rejected") {
          updatePayload.razorpay_token_id = null;
        }
        await adminClient
          .from("companies")
          .update(updatePayload)
          .eq("id", company.id);
      }

      return jsonResponse({ received: true, event: eventName });
    }

    // 1. Subscription recurring charge succeeded (Monthly Autopay debit)
    if (eventName === "subscription.charged") {
      if (!subscriptionId) {
        return jsonResponse({ received: true, skipped: "missing_subscription_id" });
      }

      // Find company by subscription ID or notes
      const companyId = subscriptionEntity?.notes?.company_id;
      let companyQuery = adminClient
        .from("companies")
        .select("id, partner_key, seat_limit, price_per_seat_inr")
        .eq("razorpay_subscription_id", subscriptionId);

      let { data: company } = await companyQuery.maybeSingle();
      if (!company && companyId) {
        const { data: compById } = await adminClient
          .from("companies")
          .select("id, partner_key, seat_limit, price_per_seat_inr")
          .eq("id", companyId)
          .maybeSingle();
        company = compById;
      }

      if (!company) {
        return jsonResponse({ received: true, skipped: "company_not_found_for_subscription" });
      }
      if (company.partner_key && normalizePartnerKey(company.partner_key) !== webhookPartner) {
        return jsonResponse({ received: true, skipped: "partner_mismatch" });
      }

      const endSeconds = Number(subscriptionEntity.current_end || 0);
      const periodEndIso = endSeconds > 0
        ? new Date(endSeconds * 1000).toISOString()
        : new Date(Date.now() + 30 * 24 * 60 * 60 * 1000).toISOString();

      const newSeats = Math.max(1, Number(subscriptionEntity.quantity || company.seat_limit || 1));
      const amountInr = Number(paymentEntity?.amount || 0) / 100;

      await adminClient
        .from("companies")
        .update({
          subscription_status: "active",
          razorpay_subscription_id: subscriptionId,
          current_period_end: periodEndIso,
          seat_limit: newSeats,
          updated_at: new Date().toISOString(),
        })
        .eq("id", company.id);

      // Record or update transaction in ledger idempotently
      if (paymentId) {
        const { data: existingTxByPayment } = await adminClient
          .from("billing_transactions")
          .select("id")
          .eq("razorpay_payment_id", paymentId)
          .maybeSingle();

        if (!existingTxByPayment) {
          let { data: pendingTx } = await adminClient
            .from("billing_transactions")
            .select("id")
            .eq("razorpay_order_id", subscriptionId)
            .eq("status", "created")
            .maybeSingle();

          if (!pendingTx) {
            const { data: fallbackPending } = await adminClient
              .from("billing_transactions")
              .select("id")
              .eq("metadata->>razorpay_subscription_id", subscriptionId)
              .eq("status", "created")
              .maybeSingle();
            pendingTx = fallbackPending;
          }

          if (pendingTx) {
            await adminClient
              .from("billing_transactions")
              .update({
                status: "paid",
                razorpay_payment_id: paymentId,
                updated_at: new Date().toISOString(),
                metadata: {
                  razorpay_subscription_id: subscriptionId,
                  verified_via: "subscription.charged",
                },
              })
              .eq("id", pendingTx.id);
          } else {
            await adminClient.from("billing_transactions").insert([{
              company_id: company.id,
              partner_key: webhookPartner,
              transaction_type: "renewal",
              seats_delta: newSeats,
              amount_inr: amountInr || (newSeats * Number(company.price_per_seat_inr || 999)),
              unit_price_inr: Number(company.price_per_seat_inr || 999),
              currency: "INR",
              razorpay_order_id: paymentEntity?.order_id || subscriptionId,
              razorpay_payment_id: paymentId,
              status: "paid",
              metadata: {
                razorpay_subscription_id: subscriptionId,
                verified_via: "subscription.charged",
                webhook_event_id: eventPayload.id || null,
              },
            }]);
          }
        }
      }

      return jsonResponse({ received: true, event: eventName, applied: true });
    }

    // 2. Subscription activated / authenticated
    if (eventName === "subscription.activated" || eventName === "subscription.authenticated") {
      if (subscriptionId) {
        const companyId = subscriptionEntity?.notes?.company_id;
        let company: { id: string; partner_key?: string | null } | null = null;
        if (companyId) {
          const { data: compById } = await adminClient
            .from("companies")
            .select("id, partner_key")
            .eq("id", companyId)
            .maybeSingle();
          company = compById;
        }
        if (!company) {
          const { data: compBySub } = await adminClient
            .from("companies")
            .select("id, partner_key")
            .eq("razorpay_subscription_id", subscriptionId)
            .maybeSingle();
          company = compBySub;
        }

        if (company && (!company.partner_key || normalizePartnerKey(company.partner_key) === webhookPartner)) {
          const endSeconds = Number(subscriptionEntity?.current_end || 0);
          const periodEndIso = endSeconds > 0
            ? new Date(endSeconds * 1000).toISOString()
            : new Date(Date.now() + 30 * 24 * 60 * 60 * 1000).toISOString();

          await adminClient
            .from("companies")
            .update({
              subscription_status: "active",
              razorpay_subscription_id: subscriptionId,
              current_period_end: periodEndIso,
              updated_at: new Date().toISOString(),
            })
            .eq("id", company.id);

          let { data: pendingTx } = await adminClient
            .from("billing_transactions")
            .select("id")
            .eq("razorpay_order_id", subscriptionId)
            .eq("status", "created")
            .maybeSingle();

          if (!pendingTx) {
            const { data: fallbackPending } = await adminClient
              .from("billing_transactions")
              .select("id")
              .eq("metadata->>razorpay_subscription_id", subscriptionId)
              .eq("status", "created")
              .maybeSingle();
            pendingTx = fallbackPending;
          }

          if (pendingTx) {
            await adminClient
              .from("billing_transactions")
              .update({
                status: "paid",
                ...(paymentId ? { razorpay_payment_id: paymentId } : {}),
                updated_at: new Date().toISOString(),
                metadata: {
                  razorpay_subscription_id: subscriptionId,
                  verified_via: eventName,
                },
              })
              .eq("id", pendingTx.id);
          }
        }
      }
      return jsonResponse({ received: true, event: eventName });
    }

    // 3. Subscription halted (autopay debit repeatedly failed)
    if (eventName === "subscription.halted") {
      if (subscriptionId) {
        const companyId = subscriptionEntity?.notes?.company_id;
        let { data: company } = await adminClient
          .from("companies")
          .select("id, partner_key")
          .eq("razorpay_subscription_id", subscriptionId)
          .maybeSingle();
        if (!company && companyId) {
          const { data: compById } = await adminClient
            .from("companies")
            .select("id, partner_key")
            .eq("id", companyId)
            .maybeSingle();
          company = compById;
        }
        if (company && (!company.partner_key || normalizePartnerKey(company.partner_key) === webhookPartner)) {
          await adminClient
            .from("companies")
            .update({
              subscription_status: "past_due",
              updated_at: new Date().toISOString(),
            })
            .eq("id", company.id);
        }
      }
      return jsonResponse({ received: true, event: eventName });
    }

    // 4. Subscription cancelled
    if (eventName === "subscription.cancelled") {
      if (subscriptionId) {
        const companyId = subscriptionEntity?.notes?.company_id;
        let { data: company } = await adminClient
          .from("companies")
          .select("id, partner_key")
          .eq("razorpay_subscription_id", subscriptionId)
          .maybeSingle();
        if (!company && companyId) {
          const { data: compById } = await adminClient
            .from("companies")
            .select("id, partner_key")
            .eq("id", companyId)
            .maybeSingle();
          company = compById;
        }
        if (company && (!company.partner_key || normalizePartnerKey(company.partner_key) === webhookPartner)) {
          await adminClient
            .from("companies")
            .update({
              subscription_status: "cancelled",
              updated_at: new Date().toISOString(),
            })
            .eq("id", company.id);
        }
      }
      return jsonResponse({ received: true, event: eventName });
    }

    // 5. Standard order / payment verification
    if (eventName === "payment.captured" || eventName === "order.paid") {
      if (!orderId) {
        return jsonResponse({ received: true, skipped: "missing_order_id" });
      }

      const { data: txRow } = await adminClient
        .from("billing_transactions")
        .select("id, company_id, partner_key, metadata")
        .eq("razorpay_order_id", orderId)
        .maybeSingle();

      if (txRow?.partner_key && normalizePartnerKey(txRow.partner_key) !== webhookPartner) {
        return jsonResponse({ received: true, skipped: "partner_mismatch" });
      }

      const res = await finalizePaidBillingTransaction(adminClient, {
        orderId,
        paymentId,
        signature,
        verifiedVia: "razorpay_webhook",
        rawEvent: { event: eventName, payment_id: paymentId, order_id: orderId },
      });

      // Also persist token details if the user closed Checkout before razorpay-verify ran
      const capturedTokenId = paymentEntity?.token_id ? String(paymentEntity.token_id).trim() : "";
      const capturedCustomerId = paymentEntity?.customer_id ? String(paymentEntity.customer_id).trim() : "";
      const targetCompanyId = res.company?.id || txRow?.company_id || null;
      if (capturedTokenId && targetCompanyId) {
        const isMandateTx =
          txRow?.metadata?.billing_model === "variable_mandate" ||
          txRow?.metadata?.mode === "variable_mandate";
        if (isMandateTx || res.company?.razorpay_mandate_status === "pending") {
          const updatePayload: Record<string, unknown> = {
            razorpay_token_id: capturedTokenId,
            razorpay_mandate_status: "confirmed",
            updated_at: new Date().toISOString(),
          };
          if (capturedCustomerId) updatePayload.razorpay_customer_id = capturedCustomerId;
          if (paymentEntity?.method) updatePayload.razorpay_mandate_method = String(paymentEntity.method);
          await adminClient
            .from("companies")
            .update(updatePayload)
            .eq("id", targetCompanyId);
        }
      }

      return jsonResponse({
        received: true,
        event: eventName,
        applied: res.ok && !res.alreadyPaid,
        alreadyPaid: Boolean(res.alreadyPaid),
        notFound: Boolean(res.notFound),
      });
    }

    if (eventName === "payment.failed" && orderId) {
      const { data: failedTx } = await adminClient
        .from("billing_transactions")
        .select("id, company_id, metadata")
        .eq("razorpay_order_id", orderId)
        .eq("partner_key", webhookPartner)
        .maybeSingle();

      await adminClient
        .from("billing_transactions")
        .update({
          status: "failed",
          razorpay_payment_id: paymentId,
          updated_at: new Date().toISOString(),
          metadata: {
            ...(failedTx?.metadata || {}),
            failure_reason:
              paymentEntity?.error_description ||
              paymentEntity?.error_code ||
              "payment_failed",
          },
        })
        .eq("razorpay_order_id", orderId)
        .eq("partner_key", webhookPartner)
        .eq("status", "created");

      if (failedTx?.company_id && failedTx?.metadata?.triggered_by === "razorpay-billing-cron") {
        const { data: comp } = await adminClient
          .from("companies")
          .select("id, current_period_end")
          .eq("id", failedTx.company_id)
          .maybeSingle();
        if (comp?.current_period_end && new Date(comp.current_period_end).getTime() <= Date.now()) {
          await adminClient
            .from("companies")
            .update({
              subscription_status: "past_due",
              updated_at: new Date().toISOString(),
            })
            .eq("id", comp.id);
        }
      }

      return jsonResponse({ received: true, event: eventName });
    }

    return jsonResponse({ received: true, skipped: eventName || "unhandled_event" });
  } catch (err: any) {
    console.error("[razorpay-webhook] Unexpected error:", err);
    return jsonResponse({ error: err?.message || "Webhook error." }, 500);
  }
});

