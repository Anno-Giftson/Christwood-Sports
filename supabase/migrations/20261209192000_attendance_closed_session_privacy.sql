-- Closed attendance links must not expose the roster or check-ins to
-- anonymous visitors or students. Staff can still review a closed session.

CREATE OR REPLACE FUNCTION public.get_attendance_session(p_token text)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $function$
DECLARE
  v_session public.csw_attendance_sessions%ROWTYPE;
  v_roster jsonb := '[]'::jsonb;
  v_checkins jsonb := '[]'::jsonb;
  v_staff boolean := false;
BEGIN
  SELECT * INTO v_session
  FROM public.csw_attendance_sessions
  WHERE token = p_token
  LIMIT 1;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'This attendance session was not found.' USING ERRCODE = 'P0001';
  END IF;

  v_staff := public.is_csw_ad_user() OR public.can_manage_csw_team(v_session.team_id);

  IF v_session.closed_at IS NULL OR v_staff THEN
    SELECT COALESCE(pg_catalog.jsonb_agg(pg_catalog.jsonb_build_object(
      'name', player.value ->> 'name',
      'email', lower(player.value ->> 'email'),
      'number', player.value ->> 'number',
      'position', player.value ->> 'position',
      'grade', player.value ->> 'grade'
    ) ORDER BY player.value ->> 'name'), '[]'::jsonb)
    INTO v_roster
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
      AND team.value ->> 'id' = v_session.team_id;

    SELECT COALESCE(pg_catalog.jsonb_agg(pg_catalog.jsonb_build_object(
      'email', lower(student_email),
      'method', method,
      'checkedInAt', checked_in_at
    ) ORDER BY checked_in_at), '[]'::jsonb)
    INTO v_checkins
    FROM public.csw_attendance_checkins
    WHERE session_id = v_session.id;
  END IF;

  RETURN pg_catalog.jsonb_build_object(
    'id', v_session.id,
    'teamId', v_session.team_id,
    'practiceId', v_session.practice_id,
    'gameId', v_session.game_id,
    'openedAt', v_session.opened_at,
    'closedAt', v_session.closed_at,
    'kioskLock', v_session.kiosk_lock,
    'isOpen', v_session.closed_at IS NULL,
    'roster', v_roster,
    'checkins', v_checkins
  );
END;
$function$;

REVOKE ALL ON FUNCTION public.get_attendance_session(text)
FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.get_attendance_session(text)
TO anon, authenticated;
