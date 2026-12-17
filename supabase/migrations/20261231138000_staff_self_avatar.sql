-- Staff can manage their own profile photo from personal settings.
CREATE OR REPLACE FUNCTION public.update_my_avatar(p_avatar_url text)
RETURNS text
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, auth, pg_temp
AS $$
DECLARE
  v_profile public.csw_profiles%ROWTYPE;
  v_settings public.csw_school_settings%ROWTYPE;
  v_url text := btrim(coalesce(p_avatar_url, ''));
  v_origin text;
  v_prefix text;
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'Sign in required.';
  END IF;

  SELECT * INTO v_profile FROM public.csw_profiles WHERE id = auth.uid();
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Profile not found.';
  END IF;
  IF v_profile.role NOT IN ('STUDENT', 'COACH', 'AD', 'SUPERVISOR', 'NURSE') THEN
    RAISE EXCEPTION 'This account cannot update its own profile photo.';
  END IF;

  SELECT * INTO v_settings FROM public.csw_school_settings WHERE id = 'primary';
  IF v_profile.role = 'STUDENT' AND COALESCE(v_settings.student_avatar_updates_enabled, true) IS NOT TRUE THEN
    RAISE EXCEPTION 'Student profile photo updates are turned off.';
  END IF;
  IF v_profile.role = 'COACH' AND COALESCE(v_settings.coach_avatar_updates_enabled, true) IS NOT TRUE THEN
    RAISE EXCEPTION 'Coach profile photo updates are turned off.';
  END IF;

  IF v_url <> '' THEN
    v_origin := regexp_replace(coalesce(auth.jwt() ->> 'iss', ''), '/auth/v1/?$', '');
    v_prefix := v_origin || '/storage/v1/object/public/staff-avatars/';
    IF v_origin = ''
      OR left(v_url, length(v_prefix)) <> v_prefix
      OR v_url !~ '^[A-Za-z0-9._%/:+-]+$'
      OR v_url LIKE '%..%' THEN
      RAISE EXCEPTION 'Choose a valid profile photo.';
    END IF;
  END IF;

  UPDATE public.csw_profiles
  SET avatar_url = NULLIF(v_url, '')
  WHERE id = auth.uid();

  RETURN v_url;
END;
$$;

REVOKE ALL ON FUNCTION public.update_my_avatar(text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.update_my_avatar(text) TO authenticated;

DROP POLICY IF EXISTS "Students and coaches manage own avatars" ON storage.objects;
DROP POLICY IF EXISTS "Staff manage own avatars" ON storage.objects;
CREATE POLICY "Staff manage own avatars"
ON storage.objects
FOR ALL
TO authenticated
USING (
  bucket_id = 'staff-avatars'
  AND (storage.foldername(name))[1] = auth.uid()::text
  AND EXISTS (
    SELECT 1
    FROM public.csw_profiles AS profile
    JOIN public.csw_school_settings AS settings ON settings.id = 'primary'
    WHERE profile.id = auth.uid()
      AND (
        profile.role IN ('AD', 'SUPERVISOR', 'NURSE')
        OR (profile.role = 'STUDENT' AND settings.student_avatar_updates_enabled)
        OR (profile.role = 'COACH' AND settings.coach_avatar_updates_enabled)
      )
  )
)
WITH CHECK (
  bucket_id = 'staff-avatars'
  AND (storage.foldername(name))[1] = auth.uid()::text
  AND EXISTS (
    SELECT 1
    FROM public.csw_profiles AS profile
    JOIN public.csw_school_settings AS settings ON settings.id = 'primary'
    WHERE profile.id = auth.uid()
      AND (
        profile.role IN ('AD', 'SUPERVISOR', 'NURSE')
        OR (profile.role = 'STUDENT' AND settings.student_avatar_updates_enabled)
        OR (profile.role = 'COACH' AND settings.coach_avatar_updates_enabled)
      )
  )
);

NOTIFY pgrst, 'reload schema';
