-- Migration: Schedule automatic background Meta Lead Sync every 2 minutes via pg_cron & pg_net
-- Acts as a Development-mode bridge (while Meta App Review is pending) and a zero-duplicate webhook safety net.

create extension if not exists pg_cron;
create extension if not exists pg_net;

CREATE OR REPLACE FUNCTION public.trigger_meta_lead_sync()
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, vault, net
AS $$
DECLARE
  project_url text := 'https://xrnawvpypkggpjervppb.supabase.co';
  cron_secret text;
  request_id bigint;
  active_forms_count int;
BEGIN
  SELECT count(*)
  INTO active_forms_count
  FROM public.connected_forms cf
  JOIN public.companies c ON c.id = cf.company_id
  WHERE cf.source = 'meta'
    AND coalesce(cf.is_active, true) = true
    AND (cf.pipeline_id IS NOT NULL OR jsonb_array_length(coalesce(cf.campaign_rules, '[]'::jsonb)) > 0)
    AND (
      c.is_billing_exempt = true
      OR (
        c.subscription_status = 'active'
        AND (c.current_period_end IS NULL OR c.current_period_end + interval '3 days' > now())
      )
      OR c.subscription_status = 'past_due'
      OR (c.subscription_status IN ('trialing', 'pilot_extended') AND c.trial_ends_at > now())
    );

  IF active_forms_count = 0 THEN
    RETURN jsonb_build_object('status', 'skipped', 'reason', 'no_active_meta_forms');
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
    url := project_url || '/functions/v1/meta-webhook',
    headers := jsonb_build_object(
      'Content-Type', 'application/json',
      'X-Cron-Secret', cron_secret
    ),
    body := jsonb_build_object(
      'action', 'sync_recent_leads',
      'triggered_by', 'pg_cron',
      'lookback_hours', 48
    )
  ) INTO request_id;

  RETURN jsonb_build_object(
    'request_id', request_id,
    'status', 'queued',
    'active_forms', active_forms_count
  );
END;
$$;

REVOKE ALL ON FUNCTION public.trigger_meta_lead_sync() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.trigger_meta_lead_sync() TO postgres, service_role;

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM cron.job WHERE jobname = 'meta-lead-sync-sweep') THEN
    PERFORM cron.unschedule('meta-lead-sync-sweep');
  END IF;
END $$;

SELECT cron.schedule(
  'meta-lead-sync-sweep',
  '*/2 * * * *',
  $$SELECT public.trigger_meta_lead_sync();$$
);
