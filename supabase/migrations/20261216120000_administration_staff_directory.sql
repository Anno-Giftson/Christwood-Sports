-- Administration roster and staff directory cards.

ALTER TABLE public.csw_profiles
  ADD COLUMN IF NOT EXISTS avatar_url text,
  ADD COLUMN IF NOT EXISTS admin_title text,
  ADD COLUMN IF NOT EXISTS is_administrator boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS directory_visible boolean NOT NULL DEFAULT true;

ALTER TABLE public.csw_profiles
  DROP CONSTRAINT IF EXISTS csw_profiles_admin_fields_check;
ALTER TABLE public.csw_profiles
  ADD CONSTRAINT csw_profiles_admin_fields_check
  CHECK (role = 'AD' OR (admin_title IS NULL AND is_administrator = false));

CREATE OR REPLACE FUNCTION public.csw_guard_profile_admin_fields()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = public
AS $function$
BEGIN
  IF NEW.role <> 'AD' THEN
    NEW.admin_title := NULL;
    NEW.is_administrator := false;
  END IF;

  IF NEW.admin_title IS NOT NULL THEN
    NEW.admin_title := nullif(btrim(NEW.admin_title), '');
    IF NEW.admin_title IS NOT NULL AND length(NEW.admin_title) > 120 THEN
      RAISE EXCEPTION 'Administrator titles must be 120 characters or fewer';
    END IF;
  END IF;

  IF NEW.is_administrator AND NEW.admin_title IS NULL THEN
    RAISE EXCEPTION 'An administrator title is required';
  END IF;

  RETURN NEW;
END;
$function$;

DROP TRIGGER IF EXISTS csw_guard_profile_admin_fields ON public.csw_profiles;
CREATE TRIGGER csw_guard_profile_admin_fields
BEFORE INSERT OR UPDATE ON public.csw_profiles
FOR EACH ROW EXECUTE FUNCTION public.csw_guard_profile_admin_fields();

DROP FUNCTION IF EXISTS public.get_csw_staff_directory();
CREATE FUNCTION public.get_csw_staff_directory()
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
  directory_visible boolean
)
LANGUAGE plpgsql
STABLE SECURITY DEFINER
SET search_path = public, auth, pg_temp
AS $function$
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
           p.directory_visible
    FROM public.csw_profiles p
    WHERE p.role IN ('AD', 'COACH', 'NURSE')
    ORDER BY p.full_name;
END;
$function$;

REVOKE ALL ON FUNCTION public.get_csw_staff_directory() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_csw_staff_directory() TO authenticated, service_role;

INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES (
  'staff-avatars',
  'staff-avatars',
  true,
  5242880,
  ARRAY['image/jpeg', 'image/png', 'image/webp', 'image/gif']
)
ON CONFLICT (id) DO UPDATE
SET public = excluded.public,
    file_size_limit = excluded.file_size_limit,
    allowed_mime_types = excluded.allowed_mime_types;

DROP POLICY IF EXISTS "Staff avatars are publicly readable" ON storage.objects;
CREATE POLICY "Staff avatars are publicly readable"
ON storage.objects FOR SELECT
TO anon, authenticated
USING (bucket_id = 'staff-avatars');

DROP POLICY IF EXISTS "ADs manage staff avatars" ON storage.objects;
CREATE POLICY "ADs manage staff avatars"
ON storage.objects FOR ALL
TO authenticated
USING (bucket_id = 'staff-avatars' AND public.is_csw_ad_user())
WITH CHECK (bucket_id = 'staff-avatars' AND public.is_csw_ad_user());
