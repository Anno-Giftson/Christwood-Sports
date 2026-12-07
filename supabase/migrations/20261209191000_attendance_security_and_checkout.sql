-- Attendance self check-in, staff-only kiosk check-in, and undo support.

CREATE OR REPLACE FUNCTION public.attendance_check_in(
  p_token text,
  p_student_email text,
  p_method text DEFAULT 'kiosk'
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $function$
DECLARE
  v_session public.csw_attendance_sessions%ROWTYPE;
  v_actor_id uuid := auth.uid();
  v_actor_role text;
  v_actor_email text;
  v_name text;
  v_already boolean;
  v_method text;
  v_student_email text := lower(pg_catalog.btrim(COALESCE(p_student_email, '')));
BEGIN
  SELECT * INTO v_session
  FROM public.csw_attendance_sessions
  WHERE token = p_token
  LIMIT 1;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'This attendance session was not found.' USING ERRCODE = 'P0001';
  END IF;
  IF v_session.closed_at IS NOT NULL THEN
    RAISE EXCEPTION 'This attendance session is closed.' USING ERRCODE = 'P0001';
  END IF;
  IF v_actor_id IS NULL THEN
    RAISE EXCEPTION 'Sign in to check in.' USING ERRCODE = '42501';
  END IF;

  SELECT role, COALESCE(lower(email), '') INTO v_actor_role, v_actor_email
  FROM public.csw_profiles
  WHERE id = v_actor_id;
  IF v_actor_role IS NULL THEN
    RAISE EXCEPTION 'Your account is not linked to a portal profile.' USING ERRCODE = '42501';
  END IF;

  v_method := CASE WHEN p_method IN ('qr', 'staff') THEN p_method ELSE 'kiosk' END;

  IF v_method = 'qr' THEN
    IF v_actor_role <> 'STUDENT' OR v_actor_email <> v_student_email THEN
      RAISE EXCEPTION 'You can only check in your own attendance from this link.' USING ERRCODE = '42501';
    END IF;
  ELSIF NOT (public.is_csw_ad_user() OR public.can_manage_csw_team(v_session.team_id)) THEN
    RAISE EXCEPTION 'Only a coach or AD can check in athletes from this device.' USING ERRCODE = '42501';
  END IF;

  SELECT player.value ->> 'name'
  INTO v_name
  FROM public.csw_forces_state AS state_row
  CROSS JOIN LATERAL pg_catalog.jsonb_array_elements(
    CASE WHEN pg_catalog.jsonb_typeof(state_row.payload -> 'teams') = 'array'
      THEN state_row.payload -> 'teams' ELSE '[]'::jsonb END
  ) AS team(value)
  CROSS JOIN LATERAL pg_catalog.jsonb_array_elements(
    CASE WHEN pg_catalog.jsonb_typeof(team.value -> 'roster') = 'array'
      THEN team.value -> 'roster' ELSE '[]'::jsonb END
  ) AS player(value)
  WHERE state_row.id = 'primary'
    AND team.value ->> 'id' = v_session.team_id
    AND lower(player.value ->> 'email') = v_student_email
  LIMIT 1;

  IF v_name IS NULL THEN
    RAISE EXCEPTION 'This athlete is not on the roster for this sport.' USING ERRCODE = 'P0001';
  END IF;

  SELECT EXISTS (
    SELECT 1 FROM public.csw_attendance_checkins
    WHERE session_id = v_session.id
      AND lower(student_email) = v_student_email
  ) INTO v_already;

  INSERT INTO public.csw_attendance_checkins (session_id, student_email, method)
  VALUES (v_session.id, v_student_email, v_method)
  ON CONFLICT (session_id, student_email) DO NOTHING;

  RETURN pg_catalog.jsonb_build_object(
    'ok', true,
    'name', v_name,
    'already', v_already,
    'method', v_method,
    'checkedInAt', pg_catalog.now()
  );
END;
$function$;

REVOKE ALL ON FUNCTION public.attendance_check_in(text, text, text)
FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.attendance_check_in(text, text, text)
TO authenticated;

CREATE OR REPLACE FUNCTION public.attendance_check_out(
  p_token text,
  p_student_email text
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $function$
DECLARE
  v_session public.csw_attendance_sessions%ROWTYPE;
  v_actor_id uuid := auth.uid();
  v_actor_role text;
  v_actor_email text;
  v_name text;
  v_student_email text := lower(pg_catalog.btrim(COALESCE(p_student_email, '')));
BEGIN
  SELECT * INTO v_session
  FROM public.csw_attendance_sessions
  WHERE token = p_token
  LIMIT 1;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'This attendance session was not found.' USING ERRCODE = 'P0001';
  END IF;
  IF v_session.closed_at IS NOT NULL THEN
    RAISE EXCEPTION 'This attendance session is closed.' USING ERRCODE = 'P0001';
  END IF;
  IF v_actor_id IS NULL THEN
    RAISE EXCEPTION 'Sign in to change attendance.' USING ERRCODE = '42501';
  END IF;

  SELECT role, COALESCE(lower(email), '') INTO v_actor_role, v_actor_email
  FROM public.csw_profiles
  WHERE id = v_actor_id;
  IF v_actor_role IS NULL THEN
    RAISE EXCEPTION 'Your account is not linked to a portal profile.' USING ERRCODE = '42501';
  END IF;

  IF NOT (public.is_csw_ad_user() OR public.can_manage_csw_team(v_session.team_id))
     AND NOT (v_actor_role = 'STUDENT' AND v_actor_email = v_student_email) THEN
    RAISE EXCEPTION 'You can only undo your own attendance.' USING ERRCODE = '42501';
  END IF;

  SELECT player.value ->> 'name'
  INTO v_name
  FROM public.csw_forces_state AS state_row
  CROSS JOIN LATERAL pg_catalog.jsonb_array_elements(
    CASE WHEN pg_catalog.jsonb_typeof(state_row.payload -> 'teams') = 'array'
      THEN state_row.payload -> 'teams' ELSE '[]'::jsonb END
  ) AS team(value)
  CROSS JOIN LATERAL pg_catalog.jsonb_array_elements(
    CASE WHEN pg_catalog.jsonb_typeof(team.value -> 'roster') = 'array'
      THEN team.value -> 'roster' ELSE '[]'::jsonb END
  ) AS player(value)
  WHERE state_row.id = 'primary'
    AND team.value ->> 'id' = v_session.team_id
    AND lower(player.value ->> 'email') = v_student_email
  LIMIT 1;

  IF v_name IS NULL THEN
    RAISE EXCEPTION 'This athlete is not on the roster for this sport.' USING ERRCODE = 'P0001';
  END IF;

  DELETE FROM public.csw_attendance_checkins
  WHERE session_id = v_session.id
    AND lower(student_email) = v_student_email;

  IF v_session.practice_id IS NOT NULL THEN
    DELETE FROM public.csw_practice_attendance
    WHERE practice_id = v_session.practice_id
      AND team_id = v_session.team_id
      AND lower(student_email) = v_student_email;
  END IF;

  RETURN pg_catalog.jsonb_build_object(
    'ok', true,
    'name', v_name,
    'checkedOut', true
  );
END;
$function$;

REVOKE ALL ON FUNCTION public.attendance_check_out(text, text)
FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.attendance_check_out(text, text)
TO authenticated;

CREATE OR REPLACE FUNCTION public.apply_attendance_session(p_session_id uuid)
RETURNS integer
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $function$
DECLARE
  v_session public.csw_attendance_sessions%ROWTYPE;
  v_count integer;
BEGIN
  SELECT * INTO v_session
  FROM public.csw_attendance_sessions
  WHERE id = p_session_id;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Attendance session not found.' USING ERRCODE = 'P0001';
  END IF;
  IF NOT (public.is_csw_ad_user() OR public.can_manage_csw_team(v_session.team_id)) THEN
    RAISE EXCEPTION 'You can only update attendance for your assigned sports.' USING ERRCODE = '42501';
  END IF;
  IF v_session.practice_id IS NULL THEN
    RETURN 0;
  END IF;

  INSERT INTO public.csw_practice_attendance (
    practice_id, team_id, student_email, status, updated_by, updated_at
  )
  SELECT v_session.practice_id, v_session.team_id, lower(checkin.student_email), 'Present', auth.uid(), pg_catalog.now()
  FROM public.csw_attendance_checkins AS checkin
  WHERE checkin.session_id = v_session.id
  ON CONFLICT (practice_id, team_id, student_email)
  DO UPDATE SET status = 'Present', updated_by = EXCLUDED.updated_by, updated_at = pg_catalog.now();

  GET DIAGNOSTICS v_count = ROW_COUNT;
  RETURN v_count;
END;
$function$;

REVOKE ALL ON FUNCTION public.apply_attendance_session(uuid)
FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.apply_attendance_session(uuid) TO authenticated;
