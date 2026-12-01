-- Run only from the Supabase SQL Editor after creating the first Auth user
-- manually in the dashboard. Replace both values before running.
DO $bootstrap$
DECLARE
  target_email text := lower(btrim('REPLACE_WITH_OWNER_EMAIL'));
  target_name text := btrim('REPLACE_WITH_OWNER_FULL_NAME');
  target_id uuid;
BEGIN
  IF target_email = 'replace_with_owner_email' OR
     target_name = 'REPLACE_WITH_OWNER_FULL_NAME' OR
     target_email = '' OR target_name = '' THEN
    RAISE EXCEPTION 'Replace the bootstrap email and name before running this script';
  END IF;

  SELECT id INTO target_id
  FROM auth.users
  WHERE lower(email) = target_email
    AND email_confirmed_at IS NOT NULL;

  IF target_id IS NULL THEN
    RAISE EXCEPTION 'Create and confirm this Auth user in the Supabase dashboard first';
  END IF;

  IF EXISTS (
    SELECT 1 FROM public.csw_profiles WHERE id = target_id AND role = 'AD'
  ) THEN
    RAISE NOTICE 'This account is already an Athletic Director; no changes made';
    RETURN;
  END IF;

  IF EXISTS (SELECT 1 FROM public.csw_profiles WHERE role = 'AD') THEN
    RAISE EXCEPTION 'An Athletic Director already exists; use the documented account recovery process';
  END IF;

  IF EXISTS (SELECT 1 FROM public.csw_profiles WHERE id = target_id) THEN
    RAISE EXCEPTION 'This Auth user already has a non-AD staff profile';
  END IF;

  INSERT INTO public.csw_profiles (id, email, full_name, role)
  VALUES (target_id, target_email, target_name, 'AD');
END;
$bootstrap$;
