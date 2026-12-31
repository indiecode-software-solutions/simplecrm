-- ============================================================================
-- Variable Mandate UPI Autopay (Razorpay Tokens / Recurring Payments API)
-- ============================================================================
-- 1. Adds variable-mandate columns on public.companies so monthly debits scale
--    automatically with active crm_users count up to the approved RBI cap
--    (default ₹15,000 for zero-PIN UPI Autopay debits).
-- 2. Schedules pg_cron sweep every 6 hours to call razorpay-billing-cron
--    ~24–36h before current_period_end (satisfies RBI 24h Pre-Debit Notice).
-- ============================================================================

CREATE EXTENSION IF NOT EXISTS pg_cron;
CREATE EXTENSION IF NOT EXISTS pg_net;

BEGIN;

ALTER TABLE public.companies
  ADD COLUMN IF NOT EXISTS razorpay_token_id text,
  ADD COLUMN IF NOT EXISTS razorpay_mandate_max_amount_inr integer NOT NULL DEFAULT 15000,
  ADD COLUMN IF NOT EXISTS razorpay_mandate_method text,
  ADD COLUMN IF NOT EXISTS razorpay_mandate_status text,
  ADD COLUMN IF NOT EXISTS last_billing_attempt_at timestamptz;

CREATE INDEX IF NOT EXISTS idx_companies_variable_mandate_due
  ON public.companies (subscription_status, current_period_end)
  WHERE razorpay_token_id IS NOT NULL;

CREATE OR REPLACE FUNCTION public.trigger_razorpay_variable_billing()
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, vault, net
AS $$
DECLARE
  project_url text := 'https://xrnawvpypkggpjervppb.supabase.co';
  cron_secret text;
  request_id bigint;
  due_count int;
BEGIN
  SELECT count(*)
  INTO due_count
  FROM public.companies c
  WHERE coalesce(c.is_billing_exempt, false) = false
    AND c.subscription_status = 'active'
    AND c.razorpay_token_id IS NOT NULL
    AND c.razorpay_customer_id IS NOT NULL
    AND coalesce(c.razorpay_mandate_status, 'confirmed') = 'confirmed'
    AND c.current_period_end IS NOT NULL
    AND c.current_period_end <= now() + interval '36 hours'
    AND (
      c.last_billing_attempt_at IS NULL
      OR c.last_billing_attempt_at < now() - interval '48 hours'
    );

  IF due_count = 0 THEN
    RETURN jsonb_build_object('status', 'skipped', 'reason', 'no_companies_due');
  END IF;

  SELECT ds.decrypted_secret
  INTO cron_secret
  FROM vault.decrypted_secrets ds
  WHERE ds.name = 'discovery_autopilot_cron_secret'
  LIMIT 1;

  IF cron_secret IS NULL OR length(trim(cron_secret)) = 0 THEN
    RETURN jsonb_build_object('status', 'error', 'reason', 'missing_vault_cron_secret');
  END IF;

  SELECT net.http_post(
    url := project_url || '/functions/v1/razorpay-billing-cron',
    headers := jsonb_build_object(
      'Content-Type', 'application/json',
      'X-Cron-Secret', cron_secret
    ),
    body := jsonb_build_object('triggered_by', 'pg_cron')
  ) INTO request_id;

  RETURN jsonb_build_object(
    'request_id', request_id,
    'status', 'queued',
    'due_companies', due_count
  );
END;
$$;

REVOKE ALL ON FUNCTION public.trigger_razorpay_variable_billing() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.trigger_razorpay_variable_billing() TO postgres, service_role;

COMMIT;

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM cron.job WHERE jobname = 'razorpay-variable-billing-sweep') THEN
    PERFORM cron.unschedule('razorpay-variable-billing-sweep');
  END IF;
END $$;

SELECT cron.schedule(
  'razorpay-variable-billing-sweep',
  '0 */6 * * *',
  $$SELECT public.trigger_razorpay_variable_billing();$$
);
