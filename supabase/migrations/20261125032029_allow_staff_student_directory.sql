-- Reconstructed from the live Supabase migration history.
-- This migration predates the repository's local migration files.

CREATE OR REPLACE FUNCTION public.get_csw_student_directory()
RETURNS TABLE(id uuid, email text, full_name text, grade text)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public, auth, pg_temp
AS $$
DECLARE
  v_role text;
BEGIN
  SELECT p.role INTO v_role FROM public.csw_profiles p WHERE p.id = auth.uid();
  IF v_role NOT IN ('AD', 'COACH') THEN
    RAISE EXCEPTION 'Staff access required';
  END IF;
  RETURN QUERY
    SELECT p.id, p.email, p.full_name, p.grade
    FROM public.csw_profiles p
    WHERE p.role = 'STUDENT'
    ORDER BY p.full_name;
END;
$$;
