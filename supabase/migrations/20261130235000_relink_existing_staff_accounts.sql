CREATE OR REPLACE FUNCTION public.admin_relink_staff(
  target_email text,
  full_name text,
  staff_role text,
  staff_phone text,
  staff_team_ids text[]
)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'auth', 'pg_temp'
AS $function$
DECLARE
  uid uuid;
  normalized_email text := lower(btrim(coalesce(target_email, '')));
  normalized_team_ids text[] := coalesce(staff_team_ids, '{}'::text[]);
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM public.csw_profiles WHERE id = auth.uid() AND role = 'AD'
  ) THEN
    RAISE EXCEPTION 'Only an Athletic Director can relink staff accounts';
  END IF;

  IF normalized_email = '' THEN
    RAISE EXCEPTION 'A staff email is required';
  END IF;

  IF staff_role IS NULL OR staff_role NOT IN ('AD', 'COACH') THEN
    RAISE EXCEPTION 'Invalid staff role';
  END IF;

  IF staff_role = 'COACH' AND cardinality(normalized_team_ids) = 0 THEN
    RAISE EXCEPTION 'A coach must be assigned to at least one sport';
  END IF;

  SELECT id INTO uid
  FROM auth.users
  WHERE lower(email) = normalized_email
  LIMIT 1;

  IF uid IS NULL THEN
    RETURN NULL;
  END IF;

  IF EXISTS (
    SELECT 1 FROM public.csw_profiles WHERE id = uid
  ) THEN
    RAISE EXCEPTION 'A profile already exists for this account';
  END IF;

  INSERT INTO public.csw_profiles (id, email, full_name, role, phone, team_id, assigned_team_ids)
  VALUES (
    uid,
    normalized_email,
    coalesce(nullif(btrim(full_name), ''), split_part(normalized_email, '@', 1)),
    staff_role,
    nullif(btrim(coalesce(staff_phone, '')), ''),
    normalized_team_ids[1],
    normalized_team_ids
  );

  RETURN uid;
END;
$function$;

REVOKE ALL ON FUNCTION public.admin_relink_staff(text, text, text, text, text[]) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_relink_staff(text, text, text, text, text[]) TO authenticated;
