-- Supabase project owner recovery only.
-- First create and confirm a replacement Auth user in the Supabase dashboard.
-- Replace both values, verify the person's identity, then run in SQL Editor.
DO $recovery$
DECLARE
  target_email text := lower(btrim('REPLACE_WITH_VERIFIED_OWNER_EMAIL'));
  target_name text := btrim('REPLACE_WITH_VERIFIED_OWNER_FULL_NAME');
  target_id uuid;
BEGIN
  IF target_email = 'replace_with_verified_owner_email' OR
     target_name = 'REPLACE_WITH_VERIFIED_OWNER_FULL_NAME' OR
     target_email = '' OR target_name = '' THEN
    RAISE EXCEPTION 'Replace the recovery email and name before running this script';
  END IF;

  SELECT id INTO target_id
  FROM auth.users
  WHERE lower(email) = target_email
    AND email_confirmed_at IS NOT NULL;

  IF target_id IS NULL THEN
    RAISE EXCEPTION 'A confirmed Auth user for the verified owner email is required';
  END IF;

  IF EXISTS (
    SELECT 1 FROM public.csw_profiles WHERE id = target_id AND role = 'AD'
  ) THEN
    RAISE NOTICE 'This account is already an Athletic Director; no changes made';
    RETURN;
  END IF;

  IF EXISTS (SELECT 1 FROM public.csw_profiles WHERE id = target_id) THEN
    RAISE EXCEPTION 'This Auth user already has a non-AD staff profile; review it manually';
  END IF;

  INSERT INTO public.csw_profiles (id, email, full_name, role)
  VALUES (target_id, target_email, target_name, 'AD');
END;
$recovery$;
