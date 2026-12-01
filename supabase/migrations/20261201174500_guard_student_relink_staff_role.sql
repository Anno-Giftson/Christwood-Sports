CREATE OR REPLACE FUNCTION public.admin_relink_student(
  target_email text,
  full_name text,
  stu_grade text
)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'auth', 'pg_temp'
AS $function$
DECLARE
  uid uuid;
  normalized_email text := lower(btrim(coalesce(target_email, '')));
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM public.csw_profiles WHERE id = auth.uid() AND role = 'AD'
  ) THEN
    RAISE EXCEPTION 'Only AD can relink users';
  END IF;

  SELECT id INTO uid
  FROM auth.users
  WHERE lower(email) = normalized_email
  LIMIT 1;

  IF uid IS NULL THEN
    RETURN NULL;
  END IF;

  IF EXISTS (
    SELECT 1
    FROM public.csw_profiles
    WHERE id = uid AND role IS DISTINCT FROM 'STUDENT'
  ) THEN
    RAISE EXCEPTION 'This email belongs to a non-student account and cannot be relinked as a student';
  END IF;

  INSERT INTO public.csw_profiles (id, email, full_name, role, grade)
  VALUES (uid, normalized_email, full_name, 'STUDENT', stu_grade)
  ON CONFLICT (id) DO UPDATE
    SET full_name = excluded.full_name,
        grade = excluded.grade
    WHERE public.csw_profiles.role = 'STUDENT';

  RETURN uid;
END;
$function$;

REVOKE ALL ON FUNCTION public.admin_relink_student(text, text, text)
FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_relink_student(text, text, text)
TO authenticated;
