-- Public sports staff directory. Only directory cards are exposed; phone and
-- student data stay private.

DROP FUNCTION IF EXISTS public.get_csw_public_staff_directory();
CREATE FUNCTION public.get_csw_public_staff_directory()
RETURNS TABLE(
  id uuid,
  full_name text,
  email text,
  role text,
  admin_title text,
  avatar_url text,
  assigned_team_ids text[]
)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $function$
  SELECT p.id,
         p.full_name,
         p.email,
         p.role,
         CASE WHEN p.role = 'AD' THEN p.admin_title ELSE NULL END,
         p.avatar_url,
         p.assigned_team_ids
  FROM public.csw_profiles p
  WHERE p.role IN ('AD', 'COACH')
    AND p.directory_visible IS NOT FALSE
  ORDER BY CASE WHEN p.role = 'AD' THEN 0 ELSE 1 END, p.full_name;
$function$;

REVOKE ALL ON FUNCTION public.get_csw_public_staff_directory() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.get_csw_public_staff_directory() TO anon, authenticated;

NOTIFY pgrst, 'reload schema';
