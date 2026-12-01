CREATE OR REPLACE FUNCTION public.admin_get_account_health()
RETURNS TABLE (
  account_id uuid,
  email text,
  full_name text,
  role text,
  auth_created_at timestamptz,
  email_confirmed boolean,
  profile_status text
)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path TO 'public', 'auth', 'pg_temp'
AS $function$
BEGIN
  IF NOT coalesce(public.is_csw_ad_user(), false) THEN
    RAISE EXCEPTION 'Only an Athletic Director can view account health';
  END IF;

  RETURN QUERY
  SELECT
    users.id,
    users.email::text,
    coalesce(staff.full_name, legacy.full_name)::text,
    coalesce(staff.role, CASE WHEN legacy.id IS NOT NULL THEN 'LEGACY' ELSE 'UNLINKED' END)::text,
    users.created_at,
    users.email_confirmed_at IS NOT NULL,
    CASE
      WHEN staff.id IS NOT NULL AND lower(btrim(staff.email)) <> lower(users.email) THEN 'EMAIL_MISMATCH'
      WHEN staff.id IS NOT NULL THEN 'LINKED'
      WHEN legacy.id IS NOT NULL THEN 'LEGACY_PROFILE_ONLY'
      ELSE 'UNLINKED'
    END::text
  FROM auth.users AS users
  LEFT JOIN public.csw_profiles AS staff ON staff.id = users.id
  LEFT JOIN public.profiles AS legacy ON legacy.id = users.id
  ORDER BY users.created_at DESC;
END;
$function$;

REVOKE ALL ON FUNCTION public.admin_get_account_health() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_get_account_health() TO authenticated;
