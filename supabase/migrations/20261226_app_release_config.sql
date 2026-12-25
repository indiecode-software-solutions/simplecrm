-- Remote mobile app version gate configuration (Hard Gate + Soft Nudge)
CREATE TABLE IF NOT EXISTS public.app_release_config (
  platform text PRIMARY KEY CHECK (platform IN ('android', 'ios')),
  min_version_code integer NOT NULL DEFAULT 1 CHECK (min_version_code >= 1),
  latest_version_code integer NOT NULL DEFAULT 1 CHECK (latest_version_code >= 1),
  latest_version_name text NOT NULL DEFAULT '1.0.35',
  title text NOT NULL DEFAULT 'Update to the latest version',
  message text NOT NULL DEFAULT 'An update is required to continue using simplecrm. Please update to the latest version.',
  soft_title text NOT NULL DEFAULT 'Update available',
  soft_message text NOT NULL DEFAULT 'A newer version of simplecrm is available with the latest improvements and fixes.',
  store_url text NOT NULL DEFAULT 'https://play.google.com/store/apps/details?id=com.capoasis.crm',
  updated_by text,
  updated_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE public.app_release_config ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Public read app release config" ON public.app_release_config;
CREATE POLICY "Public read app release config"
  ON public.app_release_config
  FOR SELECT
  TO anon, authenticated
  USING (true);

INSERT INTO public.app_release_config (
  platform,
  min_version_code,
  latest_version_code,
  latest_version_name,
  store_url,
  updated_by
)
VALUES (
  'android',
  35,
  35,
  '1.0.35',
  'https://play.google.com/store/apps/details?id=com.capoasis.crm',
  'system_seed'
)
ON CONFLICT (platform) DO NOTHING;
