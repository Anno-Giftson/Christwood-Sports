BEGIN;

CREATE OR REPLACE FUNCTION public.admin_archive_graduated_students()
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'auth', 'pg_temp'
AS $function$
DECLARE
  v_count integer := 0;
BEGIN
  IF NOT public.is_csw_ad() THEN
    RAISE EXCEPTION 'Only an AD can archive graduated students';
  END IF;

  UPDATE public.csw_profiles
  SET grade = 'Archived'
  WHERE role = 'STUDENT' AND grade = 'Graduated';
  GET DIAGNOSTICS v_count = ROW_COUNT;

  INSERT INTO public.csw_audit_log (actor_id, action, entity, record_id, team_id)
  VALUES (auth.uid(), 'UPDATE', 'csw_profiles', 'bulk:graduated:archived', NULL);

  RETURN jsonb_build_object('archived', v_count);
END;
$function$;

CREATE OR REPLACE FUNCTION public.admin_delete_students_by_status(p_status text)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'auth', 'pg_temp'
AS $function$
DECLARE
  v_count integer := 0;
  v_student record;
BEGIN
  IF NOT public.is_csw_ad() THEN
    RAISE EXCEPTION 'Only an AD can delete student accounts';
  END IF;
  IF p_status NOT IN ('Graduated', 'Archived') THEN
    RAISE EXCEPTION 'Status must be Graduated or Archived';
  END IF;

  FOR v_student IN
    SELECT id FROM public.csw_profiles
    WHERE role = 'STUDENT' AND grade = p_status
    ORDER BY full_name
  LOOP
    PERFORM public.admin_delete_user(v_student.id);
    v_count := v_count + 1;
  END LOOP;

  INSERT INTO public.csw_audit_log (actor_id, action, entity, record_id, team_id)
  VALUES (auth.uid(), 'DELETE', 'csw_profiles', 'bulk:' || lower(p_status), NULL);

  RETURN jsonb_build_object('deleted', v_count, 'status', p_status);
END;
$function$;

REVOKE ALL ON FUNCTION public.admin_archive_graduated_students() FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.admin_delete_students_by_status(text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_archive_graduated_students() TO authenticated;
GRANT EXECUTE ON FUNCTION public.admin_delete_students_by_status(text) TO authenticated;

NOTIFY pgrst, 'reload schema';

COMMIT;
