-- Multi-partner reseller attribution & isolated Razorpay revenue routing
ALTER TABLE public.companies
  ADD COLUMN IF NOT EXISTS partner_key text NOT NULL DEFAULT 'indiecode'
  CHECK (partner_key IN ('indiecode', 'capoasis'));

ALTER TABLE public.trial_enrollments
  ADD COLUMN IF NOT EXISTS partner_key text NOT NULL DEFAULT 'indiecode'
  CHECK (partner_key IN ('indiecode', 'capoasis'));

ALTER TABLE public.billing_transactions
  ADD COLUMN IF NOT EXISTS partner_key text NOT NULL DEFAULT 'indiecode'
  CHECK (partner_key IN ('indiecode', 'capoasis'));

CREATE INDEX IF NOT EXISTS idx_companies_partner_key ON public.companies (partner_key);
CREATE INDEX IF NOT EXISTS idx_billing_transactions_partner_key ON public.billing_transactions (partner_key);
CREATE INDEX IF NOT EXISTS idx_trial_enrollments_partner_key ON public.trial_enrollments (partner_key);
