BEGIN;

CREATE OR REPLACE FUNCTION public.admin_delete_students_by_grade(p_grade text)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'auth', 'pg_temp'
AS $function$
DECLARE
  v_count integer := 0;
  v_student record;
  v_grade text := NULLIF(btrim(p_grade), '');
BEGIN
  IF NOT public.is_csw_ad() THEN
    RAISE EXCEPTION 'Only an AD can delete student accounts';
  END IF;
  IF v_grade IS NULL OR v_grade NOT IN ('ALL', '9', '10', '11', '12', 'Graduated', 'Archived') THEN
    RAISE EXCEPTION 'Grade must be ALL, 9, 10, 11, 12, Graduated, or Archived';
  END IF;

  FOR v_student IN
    SELECT id FROM public.csw_profiles
    WHERE role = 'STUDENT'
      AND (v_grade = 'ALL' OR grade = v_grade)
    ORDER BY full_name
  LOOP
    PERFORM public.admin_delete_user(v_student.id);
    v_count := v_count + 1;
  END LOOP;

  INSERT INTO public.csw_audit_log (actor_id, action, entity, record_id, team_id)
  VALUES (auth.uid(), 'DELETE', 'csw_profiles', 'bulk:' || lower(v_grade), NULL);

  RETURN jsonb_build_object('deleted', v_count, 'grade', v_grade);
END;
$function$;

REVOKE ALL ON FUNCTION public.admin_delete_students_by_grade(text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_delete_students_by_grade(text) TO authenticated;

NOTIFY pgrst, 'reload schema';

COMMIT;
