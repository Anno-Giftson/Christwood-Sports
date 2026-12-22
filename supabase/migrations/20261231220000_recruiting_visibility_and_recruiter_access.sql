-- Recruiting visibility controls and scoped college-recruiter access.

ALTER TABLE public.csw_profiles
  ADD COLUMN IF NOT EXISTS recruiter_access boolean NOT NULL DEFAULT false;

ALTER TABLE public.csw_school_settings
  ADD COLUMN IF NOT EXISTS recruiting_default_visibility text NOT NULL DEFAULT 'staff';

ALTER TABLE public.csw_school_settings
  DROP CONSTRAINT IF EXISTS csw_school_settings_recruiting_default_visibility_check;
ALTER TABLE public.csw_school_settings
  ADD CONSTRAINT csw_school_settings_recruiting_default_visibility_check
  CHECK (recruiting_default_visibility IN ('admins', 'staff', 'student', 'recruiters', 'all'));

ALTER TABLE public.csw_recruiting_profiles
  ADD COLUMN IF NOT EXISTS visibility text NOT NULL DEFAULT 'staff';

ALTER TABLE public.csw_recruiting_profiles
  DROP CONSTRAINT IF EXISTS csw_recruiting_profiles_visibility_check;
ALTER TABLE public.csw_recruiting_profiles
  ADD CONSTRAINT csw_recruiting_profiles_visibility_check
  CHECK (visibility IN ('admins', 'staff', 'student', 'recruiters', 'all'));

CREATE INDEX IF NOT EXISTS idx_csw_recruiting_profiles_visibility
ON public.csw_recruiting_profiles (visibility, team_id);

CREATE TABLE IF NOT EXISTS public.csw_recruiting_access (
  id uuid PRIMARY KEY DEFAULT extensions.gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  student_email text NOT NULL CHECK (char_length(student_email) BETWEEN 3 AND 320),
  created_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  created_at timestamp with time zone NOT NULL DEFAULT now(),
  UNIQUE (user_id, student_email)
);

CREATE INDEX IF NOT EXISTS idx_csw_recruiting_access_user
ON public.csw_recruiting_access (user_id, student_email);

CREATE INDEX IF NOT EXISTS idx_csw_recruiting_access_student
ON public.csw_recruiting_access (student_email);

ALTER TABLE public.csw_recruiting_access ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.csw_recruiting_access FORCE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.csw_recruiting_access FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.csw_recruiting_access TO authenticated;

DROP POLICY IF EXISTS "ADs manage recruiting access" ON public.csw_recruiting_access;
CREATE POLICY "ADs manage recruiting access"
ON public.csw_recruiting_access FOR ALL TO authenticated
USING (public.is_csw_ad_user())
WITH CHECK (public.is_csw_ad_user());

DROP POLICY IF EXISTS "Recruiters read own recruiting access" ON public.csw_recruiting_access;
CREATE POLICY "Recruiters read own recruiting access"
ON public.csw_recruiting_access FOR SELECT TO authenticated
USING (user_id = auth.uid());

DROP POLICY IF EXISTS "Recruiting readers" ON public.csw_recruiting_profiles;
CREATE POLICY "Recruiting readers"
ON public.csw_recruiting_profiles FOR SELECT TO authenticated
USING (
  public.is_csw_ad_user()
  OR (visibility IN ('staff', 'student', 'all') AND public.can_manage_csw_team(team_id))
  OR (
    visibility IN ('student', 'all')
    AND pg_catalog.lower(student_email) = pg_catalog.lower(COALESCE(auth.jwt() ->> 'email', ''))
  )
  OR (
    visibility IN ('recruiters', 'all')
    AND EXISTS (
      SELECT 1 FROM public.csw_recruiting_access AS access
      WHERE access.user_id = auth.uid()
        AND pg_catalog.lower(access.student_email) = pg_catalog.lower(csw_recruiting_profiles.student_email)
    )
  )
);

DROP POLICY IF EXISTS "ADs and coaches manage recruiting" ON public.csw_recruiting_profiles;
CREATE POLICY "ADs and coaches manage recruiting"
ON public.csw_recruiting_profiles FOR ALL TO authenticated
USING (
  public.is_csw_ad_user()
  OR (visibility IN ('staff', 'student', 'all') AND public.can_manage_csw_team(team_id))
)
WITH CHECK (
  public.is_csw_ad_user()
  OR (visibility IN ('staff', 'student', 'all') AND public.can_manage_csw_team(team_id))
);

DROP POLICY IF EXISTS "Recruiting checklist readers" ON public.csw_recruiting_checklist;
CREATE POLICY "Recruiting checklist readers"
ON public.csw_recruiting_checklist FOR SELECT TO authenticated
USING (EXISTS (
  SELECT 1 FROM public.csw_recruiting_profiles AS profile
  WHERE profile.id = profile_id
    AND (
      public.is_csw_ad_user()
      OR (profile.visibility IN ('staff', 'student', 'all') AND public.can_manage_csw_team(profile.team_id))
      OR (
        profile.visibility IN ('student', 'all')
        AND pg_catalog.lower(profile.student_email) = pg_catalog.lower(COALESCE(auth.jwt() ->> 'email', ''))
      )
      OR (
        profile.visibility IN ('recruiters', 'all')
        AND EXISTS (
          SELECT 1 FROM public.csw_recruiting_access AS access
          WHERE access.user_id = auth.uid()
            AND pg_catalog.lower(access.student_email) = pg_catalog.lower(profile.student_email)
        )
      )
    )
));

DROP POLICY IF EXISTS "ADs and coaches manage recruiting checklist" ON public.csw_recruiting_checklist;
CREATE POLICY "ADs and coaches manage recruiting checklist"
ON public.csw_recruiting_checklist FOR ALL TO authenticated
USING (EXISTS (
  SELECT 1 FROM public.csw_recruiting_profiles AS profile
  WHERE profile.id = profile_id
    AND (
      public.is_csw_ad_user()
      OR (profile.visibility IN ('staff', 'student', 'all') AND public.can_manage_csw_team(profile.team_id))
    )
))
WITH CHECK (EXISTS (
  SELECT 1 FROM public.csw_recruiting_profiles AS profile
  WHERE profile.id = profile_id
    AND (
      public.is_csw_ad_user()
      OR (profile.visibility IN ('staff', 'student', 'all') AND public.can_manage_csw_team(profile.team_id))
    )
));

DROP POLICY IF EXISTS "Recruiting contact readers" ON public.csw_recruiting_contacts;
CREATE POLICY "Recruiting contact readers"
ON public.csw_recruiting_contacts FOR SELECT TO authenticated
USING (EXISTS (
  SELECT 1 FROM public.csw_recruiting_profiles AS profile
  WHERE profile.id = profile_id
    AND (
      public.is_csw_ad_user()
      OR (profile.visibility IN ('staff', 'student', 'all') AND public.can_manage_csw_team(profile.team_id))
      OR (
        profile.visibility IN ('student', 'all')
        AND pg_catalog.lower(profile.student_email) = pg_catalog.lower(COALESCE(auth.jwt() ->> 'email', ''))
      )
      OR (
        profile.visibility IN ('recruiters', 'all')
        AND EXISTS (
          SELECT 1 FROM public.csw_recruiting_access AS access
          WHERE access.user_id = auth.uid()
            AND pg_catalog.lower(access.student_email) = pg_catalog.lower(profile.student_email)
        )
      )
    )
));

DROP POLICY IF EXISTS "ADs and coaches manage recruiting contacts" ON public.csw_recruiting_contacts;
CREATE POLICY "ADs and coaches manage recruiting contacts"
ON public.csw_recruiting_contacts FOR ALL TO authenticated
USING (EXISTS (
  SELECT 1 FROM public.csw_recruiting_profiles AS profile
  WHERE profile.id = profile_id
    AND (
      public.is_csw_ad_user()
      OR (profile.visibility IN ('staff', 'student', 'all') AND public.can_manage_csw_team(profile.team_id))
    )
))
WITH CHECK (EXISTS (
  SELECT 1 FROM public.csw_recruiting_profiles AS profile
  WHERE profile.id = profile_id
    AND (
      public.is_csw_ad_user()
      OR (profile.visibility IN ('staff', 'student', 'all') AND public.can_manage_csw_team(profile.team_id))
    )
));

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
  nurse_access boolean,
  recruiter_access boolean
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
           p.nurse_access,
           p.recruiter_access
    FROM public.csw_profiles p
    WHERE p.role IN ('AD', 'COACH', 'NURSE')
       OR (p.role = 'SUPERVISOR' AND p.recruiter_access)
    ORDER BY p.full_name;
END;
$$;

REVOKE ALL ON FUNCTION public.get_csw_staff_directory() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_csw_staff_directory() TO authenticated, service_role;

CREATE OR REPLACE FUNCTION public.set_csw_staff_role(p_user_id uuid, p_role text)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $function$
DECLARE
  v_actor uuid := auth.uid();
  v_actor_role text;
  v_current_role text;
  v_role text := pg_catalog.upper(pg_catalog.btrim(COALESCE(p_role, '')));
  v_ad_count integer;
BEGIN
  IF v_actor IS NULL THEN
    RAISE EXCEPTION 'Sign in to change staff roles.';
  END IF;
  SELECT profile.role INTO v_actor_role FROM public.csw_profiles AS profile WHERE profile.id = v_actor;
  IF v_actor_role IS DISTINCT FROM 'AD' THEN
    RAISE EXCEPTION 'Only an Athletic Director can change staff roles.';
  END IF;
  IF p_user_id IS NULL THEN
    RAISE EXCEPTION 'Choose a staff account.';
  END IF;
  IF v_role NOT IN ('AD', 'COACH', 'NURSE', 'SUPERVISOR') THEN
    RAISE EXCEPTION 'Choose AD, Coach, Nurse, or Supervisor.';
  END IF;
  IF p_user_id = v_actor THEN
    RAISE EXCEPTION 'Ask another Athletic Director to change your own role.';
  END IF;

  SELECT profile.role INTO v_current_role FROM public.csw_profiles AS profile WHERE profile.id = p_user_id FOR UPDATE;
  IF v_current_role IS NULL THEN
    RAISE EXCEPTION 'Staff account not found.';
  END IF;
  IF v_current_role NOT IN ('AD', 'COACH', 'NURSE', 'SUPERVISOR') THEN
    RAISE EXCEPTION 'Only staff roles can be changed here.';
  END IF;
  IF v_current_role = 'AD' AND v_role <> 'AD' THEN
    SELECT count(*) INTO v_ad_count FROM public.csw_profiles WHERE role = 'AD';
    IF v_ad_count <= 1 THEN
      RAISE EXCEPTION 'At least one Athletic Director must remain.';
    END IF;
  END IF;

  UPDATE public.csw_profiles
     SET role = v_role,
         nurse_access = CASE WHEN v_role = 'AD' THEN nurse_access ELSE false END,
         recruiter_access = CASE WHEN v_role = 'SUPERVISOR' THEN recruiter_access ELSE false END,
         team_id = CASE WHEN v_role = 'COACH' THEN team_id ELSE NULL END,
         assigned_team_ids = CASE WHEN v_role = 'COACH' THEN COALESCE(assigned_team_ids, '{}'::text[]) ELSE '{}'::text[] END
   WHERE id = p_user_id;

  IF v_role <> 'SUPERVISOR' THEN
    DELETE FROM public.csw_recruiting_access WHERE user_id = p_user_id;
  END IF;

  RETURN jsonb_build_object('id', p_user_id, 'role', v_role, 'previousRole', v_current_role);
END;
$function$;

REVOKE ALL ON FUNCTION public.set_csw_staff_role(uuid, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.set_csw_staff_role(uuid, text) TO authenticated;
