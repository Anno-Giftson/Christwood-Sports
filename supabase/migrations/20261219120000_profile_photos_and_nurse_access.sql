-- Profile-photo permissions, self-service avatar updates, and nurse access.

ALTER TABLE public.csw_profiles
  ADD COLUMN IF NOT EXISTS nurse_access boolean NOT NULL DEFAULT false;

-- Existing AD accounts already had the Physicals section before this flag existed.
UPDATE public.csw_profiles
SET nurse_access = true
WHERE role = 'AD' AND nurse_access = false;

ALTER TABLE public.csw_school_settings
  ADD COLUMN IF NOT EXISTS student_avatar_updates_enabled boolean NOT NULL DEFAULT true,
  ADD COLUMN IF NOT EXISTS coach_avatar_updates_enabled boolean NOT NULL DEFAULT true;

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
  IF v_profile.role NOT IN ('STUDENT', 'COACH') THEN
    RAISE EXCEPTION 'Only students and coaches can update their own profile photo.';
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
CREATE POLICY "Students and coaches manage own avatars"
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
        (profile.role = 'STUDENT' AND settings.student_avatar_updates_enabled)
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
        (profile.role = 'STUDENT' AND settings.student_avatar_updates_enabled)
        OR (profile.role = 'COACH' AND settings.coach_avatar_updates_enabled)
      )
  )
);

DROP FUNCTION IF EXISTS public.get_csw_staff_directory();
CREATE OR REPLACE FUNCTION public.get_csw_staff_directory()
RETURNS TABLE(
  id uuid,
  email text,
  full_name text,
  role text,
  team_id text,
  assigned_team_ids text[],
  phone text,
  avatar_url text,
  admin_title text,
  is_administrator boolean,
  directory_visible boolean,
  nurse_access boolean
)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public, auth, pg_temp
AS $$
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'Authentication required';
  END IF;
  RETURN QUERY
    SELECT p.id,
           p.email,
           p.full_name,
           p.role,
           p.team_id,
           p.assigned_team_ids,
           CASE WHEN public.is_csw_ad_user() THEN p.phone ELSE NULL END,
           p.avatar_url,
           CASE WHEN p.role = 'AD' THEN p.admin_title ELSE NULL END,
           p.is_administrator,
           p.directory_visible,
           p.nurse_access
    FROM public.csw_profiles p
    WHERE p.role IN ('AD', 'COACH', 'NURSE')
    ORDER BY p.full_name;
END;
$$;

REVOKE ALL ON FUNCTION public.get_csw_staff_directory() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_csw_staff_directory() TO authenticated;

DROP FUNCTION IF EXISTS public.get_csw_student_directory();
CREATE OR REPLACE FUNCTION public.get_csw_student_directory()
RETURNS TABLE(id uuid, email text, full_name text, grade text, team_ids text[], avatar_url text)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path TO ''
AS $function$
DECLARE
  v_role text;
  v_team_id text;
  v_team_ids text[];
BEGIN
  SELECT p.role, p.team_id, p.assigned_team_ids
    INTO v_role, v_team_id, v_team_ids
  FROM public.csw_profiles p
  WHERE p.id = auth.uid();

  IF v_role = 'AD' THEN
    RETURN QUERY
      SELECT p.id,
             p.email,
             p.full_name,
             p.grade,
             COALESCE((
               SELECT array_agg(DISTINCT team.value ->> 'id')
               FROM public.csw_forces_state AS state_row
               CROSS JOIN LATERAL jsonb_array_elements(
                 CASE
                   WHEN jsonb_typeof(state_row.payload -> 'teams') = 'array'
                     THEN state_row.payload -> 'teams'
                   ELSE '[]'::jsonb
                 END
               ) AS team(value)
               CROSS JOIN LATERAL jsonb_array_elements(
                 CASE
                   WHEN jsonb_typeof(team.value -> 'roster') = 'array'
                     THEN team.value -> 'roster'
                   ELSE '[]'::jsonb
                 END
               ) AS player(value)
               WHERE state_row.id = 'primary'
                 AND lower(COALESCE(player.value ->> 'email', '')) = lower(p.email)
             ), ARRAY[]::text[]),
             p.avatar_url
      FROM public.csw_profiles p
      WHERE p.role = 'STUDENT'
      ORDER BY p.full_name;
  ELSIF v_role = 'COACH' THEN
    RETURN QUERY
      SELECT DISTINCT p.id,
             p.email,
             p.full_name,
             p.grade,
             COALESCE((
               SELECT array_agg(DISTINCT team.value ->> 'id')
               FROM public.csw_forces_state AS state_row
               CROSS JOIN LATERAL jsonb_array_elements(
                 CASE
                   WHEN jsonb_typeof(state_row.payload -> 'teams') = 'array'
                     THEN state_row.payload -> 'teams'
                   ELSE '[]'::jsonb
                 END
               ) AS team(value)
               CROSS JOIN LATERAL jsonb_array_elements(
                 CASE
                   WHEN jsonb_typeof(team.value -> 'roster') = 'array'
                     THEN team.value -> 'roster'
                   ELSE '[]'::jsonb
                 END
               ) AS player(value)
               WHERE state_row.id = 'primary'
                 AND (team.value ->> 'id' = ANY(COALESCE(v_team_ids, ARRAY[]::text[]))
                   OR team.value ->> 'id' = v_team_id)
                 AND lower(COALESCE(player.value ->> 'email', '')) = lower(p.email)
             ), ARRAY[]::text[]),
             p.avatar_url
      FROM public.csw_profiles p
      JOIN public.csw_forces_state AS state_row ON state_row.id = 'primary'
      CROSS JOIN LATERAL jsonb_array_elements(
        CASE
          WHEN jsonb_typeof(state_row.payload -> 'teams') = 'array'
            THEN state_row.payload -> 'teams'
          ELSE '[]'::jsonb
        END
      ) AS team(value)
      CROSS JOIN LATERAL jsonb_array_elements(
        CASE
          WHEN jsonb_typeof(team.value -> 'roster') = 'array'
            THEN team.value -> 'roster'
          ELSE '[]'::jsonb
        END
      ) AS player(value)
      WHERE p.role = 'STUDENT'
        AND (team.value ->> 'id' = ANY(COALESCE(v_team_ids, ARRAY[]::text[]))
          OR team.value ->> 'id' = v_team_id)
        AND lower(COALESCE(player.value ->> 'email', '')) = lower(p.email)
      ORDER BY p.full_name;
  ELSIF v_role = 'STUDENT' THEN
    RETURN QUERY
      SELECT p.id,
             NULL::text AS email,
             p.full_name,
             p.grade,
             COALESCE((
               SELECT array_agg(DISTINCT team.value ->> 'id')
               FROM public.csw_forces_state AS state_row
               CROSS JOIN LATERAL jsonb_array_elements(
                 CASE
                   WHEN jsonb_typeof(state_row.payload -> 'teams') = 'array'
                     THEN state_row.payload -> 'teams'
                   ELSE '[]'::jsonb
                 END
               ) AS team(value)
               CROSS JOIN LATERAL jsonb_array_elements(
                 CASE
                   WHEN jsonb_typeof(team.value -> 'roster') = 'array'
                     THEN team.value -> 'roster'
                   ELSE '[]'::jsonb
                 END
               ) AS player(value)
               WHERE state_row.id = 'primary'
                 AND lower(COALESCE(player.value ->> 'email', '')) = lower(p.email)
             ), ARRAY[]::text[]),
             p.avatar_url
      FROM public.csw_profiles p
      WHERE p.role = 'STUDENT'
      ORDER BY p.full_name;
  ELSE
    RAISE EXCEPTION 'Signed-in Christwood account required';
  END IF;
END;
$function$;

REVOKE ALL ON FUNCTION public.get_csw_student_directory() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_csw_student_directory() TO authenticated;

NOTIFY pgrst, 'reload schema';
