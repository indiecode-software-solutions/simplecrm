-- ============================================================================
-- Prevent Workspace Admin Lockout
-- Ensures at least one administrator remains in every workspace (and the
-- workspace owner cannot be demoted from admin).
-- ============================================================================

CREATE OR REPLACE FUNCTION public.guard_crm_users_privilege_changes()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_old_billing boolean := false;
  v_new_billing boolean := false;
  v_owner_email text;
  v_remaining_billing_count integer := 0;
  v_remaining_admin_count integer := 0;
  v_via_billing_rpc boolean := false;
BEGIN
  -- Bypass only for privileged migrations / service_role backend operations
  IF auth.role() <> 'authenticated' OR auth.uid() IS NULL THEN
    IF TG_OP = 'DELETE' THEN
      RETURN OLD;
    END IF;
    RETURN NEW;
  END IF;

  IF TG_OP = 'DELETE' THEN
    v_old_billing := lower(COALESCE(OLD.permissions -> 'admin' ->> 'manage_billing', '')) = 'true';

    SELECT owner_email
    INTO v_owner_email
    FROM public.companies
    WHERE id = OLD.company_id;

    IF OLD.role = 'admin' THEN
      SELECT count(*)
      INTO v_remaining_admin_count
      FROM public.crm_users u
      WHERE u.company_id = OLD.company_id
        AND u.id <> OLD.id
        AND u.role = 'admin';

      IF v_remaining_admin_count = 0 THEN
        RAISE EXCEPTION 'At least one administrator must remain in the workspace.';
      END IF;
    END IF;

    IF v_old_billing = true THEN
      SELECT count(*)
      INTO v_remaining_billing_count
      FROM public.crm_users u
      WHERE u.company_id = OLD.company_id
        AND u.id <> OLD.id
        AND (
          lower(COALESCE(u.permissions -> 'admin' ->> 'manage_billing', '')) = 'true'
          OR (
            v_owner_email IS NOT NULL
            AND length(trim(v_owner_email)) > 0
            AND lower(trim(u.email)) = lower(trim(v_owner_email))
          )
        );

      IF v_remaining_billing_count = 0 THEN
        RAISE EXCEPTION 'At least one user in the workspace must retain billing access.';
      END IF;
    END IF;

    RETURN OLD;
  END IF;

  v_via_billing_rpc := COALESCE(current_setting('app.billing_rpc_active', true), '') = 'true';
  v_new_billing := lower(COALESCE(NEW.permissions -> 'admin' ->> 'manage_billing', '')) = 'true';

  IF TG_OP = 'INSERT' THEN
    -- Non-admins cannot create admin accounts
    IF NEW.role = 'admin' AND NOT public.is_company_admin() THEN
      RAISE EXCEPTION 'Only workspace administrators can create admin accounts.';
    END IF;

    -- Only billing managers can grant billing access at user creation
    IF v_new_billing AND NOT public.can_manage_billing() THEN
      RAISE EXCEPTION 'You do not have permission to grant billing access.';
    END IF;

    RETURN NEW;
  END IF;

  -- TG_OP = 'UPDATE'
  v_old_billing := lower(COALESCE(OLD.permissions -> 'admin' ->> 'manage_billing', '')) = 'true';

  -- Prevent non-admins from escalating roles or editing admin accounts (except via scoped billing RPC)
  IF NOT public.is_company_admin() AND NOT v_via_billing_rpc THEN
    IF NEW.role IS DISTINCT FROM OLD.role AND NEW.role = 'admin' THEN
      RAISE EXCEPTION 'Only workspace administrators can assign the Admin role.';
    END IF;
    IF OLD.role = 'admin' THEN
      RAISE EXCEPTION 'Only workspace administrators can edit Admin accounts.';
    END IF;
  END IF;

  -- Prevent demoting the workspace owner or the last remaining administrator
  IF OLD.role = 'admin' AND NEW.role IS DISTINCT FROM 'admin' THEN
    SELECT owner_email
    INTO v_owner_email
    FROM public.companies
    WHERE id = OLD.company_id;

    IF v_owner_email IS NOT NULL
       AND length(trim(v_owner_email)) > 0
       AND lower(trim(OLD.email)) = lower(trim(v_owner_email)) THEN
      RAISE EXCEPTION 'Workspace owner must remain an administrator.';
    END IF;

    SELECT count(*)
    INTO v_remaining_admin_count
    FROM public.crm_users u
    WHERE u.company_id = OLD.company_id
      AND u.id <> OLD.id
      AND u.role = 'admin';

    IF v_remaining_admin_count = 0 THEN
      RAISE EXCEPTION 'At least one administrator must remain in the workspace.';
    END IF;
  END IF;

  -- Protect billing flag modifications
  IF v_new_billing IS DISTINCT FROM v_old_billing THEN
    IF NOT public.can_manage_billing() THEN
      RAISE EXCEPTION 'Only users with billing access can modify billing permissions.';
    END IF;

    IF v_old_billing = true AND v_new_billing = false THEN
      IF v_owner_email IS NULL THEN
        SELECT owner_email
        INTO v_owner_email
        FROM public.companies
        WHERE id = OLD.company_id;
      END IF;

      IF v_owner_email IS NOT NULL
         AND length(trim(v_owner_email)) > 0
         AND lower(trim(OLD.email)) = lower(trim(v_owner_email)) THEN
        RAISE EXCEPTION 'Workspace owner billing access cannot be revoked.';
      END IF;

      SELECT count(*)
      INTO v_remaining_billing_count
      FROM public.crm_users u
      WHERE u.company_id = OLD.company_id
        AND u.id <> OLD.id
        AND (
          lower(COALESCE(u.permissions -> 'admin' ->> 'manage_billing', '')) = 'true'
          OR (
            v_owner_email IS NOT NULL
            AND length(trim(v_owner_email)) > 0
            AND lower(trim(u.email)) = lower(trim(v_owner_email))
          )
        );

      IF v_remaining_billing_count = 0 THEN
        RAISE EXCEPTION 'At least one user in the workspace must retain billing access.';
      END IF;
    END IF;
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_guard_crm_users_privilege_changes ON public.crm_users;
CREATE TRIGGER trg_guard_crm_users_privilege_changes
  BEFORE INSERT OR UPDATE OR DELETE ON public.crm_users
  FOR EACH ROW
  EXECUTE FUNCTION public.guard_crm_users_privilege_changes();
