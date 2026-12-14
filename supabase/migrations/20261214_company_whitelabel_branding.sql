-- Migration: Add white-label custom_domain & branding jsonb to companies

ALTER TABLE public.companies
  ADD COLUMN IF NOT EXISTS custom_domain text,
  ADD COLUMN IF NOT EXISTS branding jsonb NOT NULL DEFAULT '{}'::jsonb;

CREATE UNIQUE INDEX IF NOT EXISTS idx_companies_custom_domain_unique
  ON public.companies (lower(custom_domain))
  WHERE custom_domain IS NOT NULL AND length(trim(custom_domain)) > 0;
