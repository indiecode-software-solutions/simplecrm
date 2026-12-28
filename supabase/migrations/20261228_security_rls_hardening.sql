-- Security hardening: remove overly permissive public RLS policies

-- 1. Remove leftover public catch-all policy on connected_forms.
--    tenant_isolation_connected_forms already enforces (company_id = current_company_id()) for authenticated users.
DROP POLICY IF EXISTS "Allow public access to connected_forms" ON public.connected_forms;

-- 2. Restrict user_message_templates to the authenticated owner within their own tenant.
DROP POLICY IF EXISTS "Users can manage own message templates" ON public.user_message_templates;
CREATE POLICY "Users can manage own message templates"
  ON public.user_message_templates
  FOR ALL
  TO authenticated
  USING ((company_id = current_company_id()) AND (user_id = auth.uid()))
  WITH CHECK ((company_id = current_company_id()) AND (user_id = auth.uid()));
