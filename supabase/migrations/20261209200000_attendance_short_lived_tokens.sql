-- Short-lived, revocable attendance links and auth-gated roster access.
-- Tokens are stored as SHA-256 hashes; raw tokens only exist in the browser
-- that received them from the attendance-token Edge Function.

ALTER TABLE public.csw_attendance_sessions
  RENAME COLUMN token TO token_hash;

ALTER TABLE public.csw_attendance_sessions
  ADD COLUMN IF NOT EXISTS token_expires_at timestamp with time zone,
  ADD COLUMN IF NOT EXISTS token_revoked_at timestamp with time zone;

UPDATE public.csw_attendance_sessions
SET token_hash = pg_catalog.encode(extensions.digest(token_hash, 'sha256'), 'hex')
WHERE token_hash !~ '^[0-9a-f]{64}$';

UPDATE public.csw_attendance_sessions
SET token_expires_at = COALESCE(closed_at, opened_at + interval '8 hours')
WHERE token_expires_at IS NULL;

ALTER TABLE public.csw_attendance_sessions
  ALTER COLUMN token_expires_at SET DEFAULT (pg_catalog.now() + interval '8 hours'),
  ALTER COLUMN token_expires_at SET NOT NULL;

ALTER TABLE public.csw_attendance_sessions
  ADD CONSTRAINT csw_attendance_sessions_token_hash_format
  CHECK (token_hash ~ '^[0-9a-f]{64}$');

CREATE INDEX IF NOT EXISTS idx_csw_attendance_sessions_token_expiry
ON public.csw_attendance_sessions (token_expires_at)
WHERE token_revoked_at IS NULL;

CREATE OR REPLACE FUNCTION public.create_attendance_session(
  p_team_id text,
  p_practice_id text DEFAULT NULL,
  p_game_id text DEFAULT NULL,
  p_kiosk_lock boolean DEFAULT true,
  p_token_hash text DEFAULT NULL,
  p_token_expires_at timestamp with time zone DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $function$
DECLARE
  v_id uuid;
  v_opened_at timestamp with time zone;
  v_token_hash text := lower(pg_catalog.btrim(COALESCE(p_token_hash, '')));
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'Sign in to start attendance mode.' USING ERRCODE = '42501';
  END IF;
  IF pg_catalog.char_length(COALESCE(p_team_id, '')) NOT BETWEEN 1 AND 100 THEN
    RAISE EXCEPTION 'Choose a sport.' USING ERRCODE = 'P0001';
  END IF;
  IF NOT (public.is_csw_ad_user() OR public.can_manage_csw_team(p_team_id)) THEN
    RAISE EXCEPTION 'You can only take attendance for your assigned sports.' USING ERRCODE = '42501';
  END IF;
  IF v_token_hash !~ '^[0-9a-f]{64}$' THEN
    RAISE EXCEPTION 'The attendance token is invalid.' USING ERRCODE = '22023';
  END IF;
  IF p_token_expires_at IS NULL
     OR p_token_expires_at <= pg_catalog.now()
     OR p_token_expires_at > pg_catalog.now() + interval '24 hours' THEN
    RAISE EXCEPTION 'The attendance token expiry is invalid.' USING ERRCODE = '22023';
  END IF;

  UPDATE public.csw_attendance_sessions
  SET closed_at = COALESCE(closed_at, pg_catalog.now()),
      token_revoked_at = COALESCE(token_revoked_at, pg_catalog.now())
  WHERE team_id = p_team_id
    AND (closed_at IS NULL OR token_revoked_at IS NULL);

  INSERT INTO public.csw_attendance_sessions (
    team_id, practice_id, game_id, token_hash, token_expires_at, opened_by, kiosk_lock
  )
  VALUES (
    p_team_id,
    NULLIF(pg_catalog.btrim(COALESCE(p_practice_id, '')), ''),
    NULLIF(pg_catalog.btrim(COALESCE(p_game_id, '')), ''),
    v_token_hash,
    p_token_expires_at,
    auth.uid(),
    COALESCE(p_kiosk_lock, true)
  )
  RETURNING id, opened_at INTO v_id, v_opened_at;

  RETURN pg_catalog.jsonb_build_object(
    'id', v_id,
    'teamId', p_team_id,
    'openedAt', v_opened_at,
    'expiresAt', p_token_expires_at,
    'kioskLock', COALESCE(p_kiosk_lock, true)
  );
END;
$function$;

REVOKE ALL ON FUNCTION public.create_attendance_session(text, text, text, boolean, text, timestamp with time zone)
FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.create_attendance_session(text, text, text, boolean, text, timestamp with time zone)
TO authenticated;

-- Kept for cached clients. New clients mint tokens through the
-- attendance-token Edge Function instead of calling this RPC directly.
CREATE OR REPLACE FUNCTION public.open_attendance_session(
  p_team_id text,
  p_practice_id text DEFAULT NULL,
  p_game_id text DEFAULT NULL,
  p_kiosk_lock boolean DEFAULT true
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $function$
DECLARE
  v_token text;
  v_result jsonb;
BEGIN
  v_token := pg_catalog.encode(extensions.gen_random_bytes(18), 'hex');
  v_result := public.create_attendance_session(
    p_team_id,
    p_practice_id,
    p_game_id,
    p_kiosk_lock,
    pg_catalog.encode(extensions.digest(v_token, 'sha256'), 'hex'),
    pg_catalog.now() + interval '8 hours'
  );
  RETURN v_result || pg_catalog.jsonb_build_object('token', v_token);
END;
$function$;

REVOKE ALL ON FUNCTION public.open_attendance_session(text, text, text, boolean)
FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.open_attendance_session(text, text, text, boolean)
TO authenticated;

CREATE OR REPLACE FUNCTION public.get_attendance_session(p_token text)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $function$
DECLARE
  v_session public.csw_attendance_sessions%ROWTYPE;
  v_actor_id uuid := auth.uid();
  v_actor_role text;
  v_actor_email text := '';
  v_staff boolean := false;
  v_open boolean := false;
  v_roster jsonb := '[]'::jsonb;
  v_checkins jsonb := '[]'::jsonb;
BEGIN
  SELECT * INTO v_session
  FROM public.csw_attendance_sessions
  WHERE token_hash = pg_catalog.encode(
    extensions.digest(pg_catalog.btrim(COALESCE(p_token, '')), 'sha256'),
    'hex'
  )
  LIMIT 1;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'This attendance link is not valid.' USING ERRCODE = 'P0001';
  END IF;

  v_open := v_session.closed_at IS NULL
    AND v_session.token_revoked_at IS NULL
    AND v_session.token_expires_at > pg_catalog.now();

  IF v_actor_id IS NOT NULL THEN
    SELECT role, COALESCE(lower(email), '')
    INTO v_actor_role, v_actor_email
    FROM public.csw_profiles
    WHERE id = v_actor_id;
  END IF;

  v_staff := public.is_csw_ad_user() OR public.can_manage_csw_team(v_session.team_id);

  IF v_staff OR (v_open AND v_actor_role = 'STUDENT' AND v_actor_email <> '') THEN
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
      AND team.value ->> 'id' = v_session.team_id
      AND (v_staff OR lower(player.value ->> 'email') = v_actor_email);

    SELECT COALESCE(pg_catalog.jsonb_agg(pg_catalog.jsonb_build_object(
      'email', lower(student_email),
      'method', method,
      'checkedInAt', checked_in_at
    ) ORDER BY checked_in_at), '[]'::jsonb)
    INTO v_checkins
    FROM public.csw_attendance_checkins
    WHERE session_id = v_session.id
      AND (v_staff OR lower(student_email) = v_actor_email);
  END IF;

  RETURN pg_catalog.jsonb_build_object(
    'id', v_session.id,
    'teamId', v_session.team_id,
    'practiceId', v_session.practice_id,
    'gameId', v_session.game_id,
    'openedAt', v_session.opened_at,
    'closedAt', v_session.closed_at,
    'expiresAt', v_session.token_expires_at,
    'revokedAt', v_session.token_revoked_at,
    'kioskLock', v_session.kiosk_lock,
    'isOpen', v_open,
    'status', CASE
      WHEN v_session.closed_at IS NOT NULL THEN 'closed'
      WHEN v_session.token_revoked_at IS NOT NULL THEN 'revoked'
      WHEN v_session.token_expires_at <= pg_catalog.now() THEN 'expired'
      ELSE 'open'
    END,
    'authenticated', v_actor_id IS NOT NULL,
    'viewerRole', v_actor_role,
    'canManage', v_staff,
    'roster', v_roster,
    'checkins', v_checkins
  );
END;
$function$;

REVOKE ALL ON FUNCTION public.get_attendance_session(text)
FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.get_attendance_session(text)
TO anon, authenticated;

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
  WHERE token_hash = pg_catalog.encode(
    extensions.digest(pg_catalog.btrim(COALESCE(p_token, '')), 'sha256'),
    'hex'
  )
  LIMIT 1;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'This attendance link is not valid.' USING ERRCODE = 'P0001';
  END IF;
  IF v_session.closed_at IS NOT NULL THEN
    RAISE EXCEPTION 'This attendance session is closed.' USING ERRCODE = 'P0001';
  END IF;
  IF v_session.token_revoked_at IS NOT NULL THEN
    RAISE EXCEPTION 'This attendance link was revoked.' USING ERRCODE = 'P0001';
  END IF;
  IF v_session.token_expires_at <= pg_catalog.now() THEN
    RAISE EXCEPTION 'This attendance link has expired.' USING ERRCODE = 'P0001';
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
  WHERE token_hash = pg_catalog.encode(
    extensions.digest(pg_catalog.btrim(COALESCE(p_token, '')), 'sha256'),
    'hex'
  )
  LIMIT 1;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'This attendance link is not valid.' USING ERRCODE = 'P0001';
  END IF;
  IF v_session.closed_at IS NOT NULL THEN
    RAISE EXCEPTION 'This attendance session is closed.' USING ERRCODE = 'P0001';
  END IF;
  IF v_session.token_revoked_at IS NOT NULL THEN
    RAISE EXCEPTION 'This attendance link was revoked.' USING ERRCODE = 'P0001';
  END IF;
  IF v_session.token_expires_at <= pg_catalog.now() THEN
    RAISE EXCEPTION 'This attendance link has expired.' USING ERRCODE = 'P0001';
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

CREATE OR REPLACE FUNCTION public.close_attendance_session(p_session_id uuid)
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $function$
DECLARE
  v_team_id text;
BEGIN
  SELECT team_id INTO v_team_id
  FROM public.csw_attendance_sessions
  WHERE id = p_session_id
  FOR UPDATE;
  IF v_team_id IS NULL THEN
    RETURN false;
  END IF;
  IF NOT (public.is_csw_ad_user() OR public.can_manage_csw_team(v_team_id)) THEN
    RAISE EXCEPTION 'You can only close attendance for your assigned sports.' USING ERRCODE = '42501';
  END IF;
  UPDATE public.csw_attendance_sessions
  SET closed_at = COALESCE(closed_at, pg_catalog.now()),
      token_revoked_at = COALESCE(token_revoked_at, pg_catalog.now())
  WHERE id = p_session_id;
  RETURN true;
END;
$function$;

REVOKE ALL ON FUNCTION public.close_attendance_session(uuid)
FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.close_attendance_session(uuid) TO authenticated;
