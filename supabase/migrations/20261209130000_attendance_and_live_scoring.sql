-- Attendance kiosk/QR sessions and game-day live scoring.

CREATE TABLE IF NOT EXISTS public.csw_attendance_sessions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  team_id text NOT NULL CHECK (char_length(team_id) BETWEEN 1 AND 100),
  practice_id text CHECK (practice_id IS NULL OR char_length(practice_id) <= 100),
  game_id text CHECK (game_id IS NULL OR char_length(game_id) <= 100),
  token text NOT NULL UNIQUE CHECK (char_length(token) BETWEEN 16 AND 128),
  opened_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  opened_at timestamp with time zone NOT NULL DEFAULT now(),
  closed_at timestamp with time zone,
  kiosk_lock boolean NOT NULL DEFAULT true,
  settings jsonb NOT NULL DEFAULT '{}'::jsonb
    CHECK (jsonb_typeof(settings) = 'object' AND pg_column_size(settings) <= 4000)
);

CREATE INDEX IF NOT EXISTS idx_csw_attendance_sessions_team_open
ON public.csw_attendance_sessions (team_id, closed_at, opened_at DESC);

ALTER TABLE public.csw_attendance_sessions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.csw_attendance_sessions FORCE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.csw_attendance_sessions FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.csw_attendance_sessions TO authenticated;

DROP POLICY IF EXISTS "Staff manage attendance sessions" ON public.csw_attendance_sessions;
CREATE POLICY "Staff manage attendance sessions"
ON public.csw_attendance_sessions FOR ALL TO authenticated
USING (public.is_csw_ad_user() OR public.can_manage_csw_team(team_id))
WITH CHECK (public.is_csw_ad_user() OR public.can_manage_csw_team(team_id));

CREATE TABLE IF NOT EXISTS public.csw_attendance_checkins (
  session_id uuid NOT NULL REFERENCES public.csw_attendance_sessions(id) ON DELETE CASCADE,
  student_email text NOT NULL CHECK (char_length(student_email) BETWEEN 3 AND 320),
  method text NOT NULL DEFAULT 'kiosk' CHECK (method IN ('kiosk', 'qr', 'staff')),
  checked_in_at timestamp with time zone NOT NULL DEFAULT now(),
  PRIMARY KEY (session_id, student_email)
);

CREATE INDEX IF NOT EXISTS idx_csw_attendance_checkins_session
ON public.csw_attendance_checkins (session_id, checked_in_at);

ALTER TABLE public.csw_attendance_checkins ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.csw_attendance_checkins FORCE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.csw_attendance_checkins FROM PUBLIC, anon, authenticated;
GRANT SELECT ON TABLE public.csw_attendance_checkins TO authenticated;

DROP POLICY IF EXISTS "Staff read attendance checkins" ON public.csw_attendance_checkins;
CREATE POLICY "Staff read attendance checkins"
ON public.csw_attendance_checkins FOR SELECT TO authenticated
USING (
  EXISTS (
    SELECT 1
    FROM public.csw_attendance_sessions AS session
    WHERE session.id = session_id
      AND (public.is_csw_ad_user() OR public.can_manage_csw_team(session.team_id))
  )
);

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
  v_id uuid;
  v_token text;
  v_opened_at timestamp with time zone;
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

  UPDATE public.csw_attendance_sessions
  SET closed_at = pg_catalog.now()
  WHERE team_id = p_team_id
    AND closed_at IS NULL;

  v_token := pg_catalog.encode(pg_catalog.gen_random_bytes(18), 'hex');

  INSERT INTO public.csw_attendance_sessions (
    team_id, practice_id, game_id, token, opened_by, kiosk_lock
  )
  VALUES (
    p_team_id,
    NULLIF(pg_catalog.btrim(COALESCE(p_practice_id, '')), ''),
    NULLIF(pg_catalog.btrim(COALESCE(p_game_id, '')), ''),
    v_token,
    auth.uid(),
    COALESCE(p_kiosk_lock, true)
  )
  RETURNING id, opened_at INTO v_id, v_opened_at;

  RETURN pg_catalog.jsonb_build_object(
    'id', v_id,
    'token', v_token,
    'openedAt', v_opened_at,
    'kioskLock', COALESCE(p_kiosk_lock, true)
  );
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
  v_roster jsonb;
  v_checkins jsonb;
BEGIN
  SELECT * INTO v_session
  FROM public.csw_attendance_sessions
  WHERE token = p_token
  LIMIT 1;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'This attendance session was not found.' USING ERRCODE = 'P0001';
  END IF;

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

REVOKE ALL ON FUNCTION public.get_attendance_session(text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.get_attendance_session(text) TO anon, authenticated;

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
  v_name text;
  v_already boolean;
  v_method text;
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

  v_method := CASE WHEN p_method IN ('qr', 'staff') THEN p_method ELSE 'kiosk' END;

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
    AND lower(player.value ->> 'email') = lower(pg_catalog.btrim(COALESCE(p_student_email, '')))
  LIMIT 1;

  IF v_name IS NULL THEN
    RAISE EXCEPTION 'This athlete is not on the roster for this sport.' USING ERRCODE = 'P0001';
  END IF;

  SELECT EXISTS (
    SELECT 1 FROM public.csw_attendance_checkins
    WHERE session_id = v_session.id
      AND lower(student_email) = lower(pg_catalog.btrim(p_student_email))
  ) INTO v_already;

  INSERT INTO public.csw_attendance_checkins (session_id, student_email, method)
  VALUES (v_session.id, lower(pg_catalog.btrim(p_student_email)), v_method)
  ON CONFLICT (session_id, student_email) DO NOTHING;

  RETURN pg_catalog.jsonb_build_object(
    'ok', true,
    'name', v_name,
    'already', v_already,
    'checkedInAt', pg_catalog.now()
  );
END;
$function$;

REVOKE ALL ON FUNCTION public.attendance_check_in(text, text, text)
FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.attendance_check_in(text, text, text)
TO anon, authenticated;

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
  SET closed_at = pg_catalog.now()
  WHERE id = p_session_id AND closed_at IS NULL;
  RETURN true;
END;
$function$;

REVOKE ALL ON FUNCTION public.close_attendance_session(uuid)
FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.close_attendance_session(uuid) TO authenticated;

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

CREATE TABLE IF NOT EXISTS public.csw_live_games (
  game_id text PRIMARY KEY CHECK (char_length(game_id) BETWEEN 1 AND 100),
  team_id text NOT NULL CHECK (char_length(team_id) BETWEEN 1 AND 100),
  is_live boolean NOT NULL DEFAULT true,
  home_score integer NOT NULL DEFAULT 0 CHECK (home_score BETWEEN 0 AND 999),
  away_score integer NOT NULL DEFAULT 0 CHECK (away_score BETWEEN 0 AND 999),
  period text NOT NULL DEFAULT '' CHECK (char_length(period) <= 40),
  clock text NOT NULL DEFAULT '' CHECK (char_length(clock) <= 20),
  note text NOT NULL DEFAULT '' CHECK (char_length(note) <= 200),
  updated_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  updated_at timestamp with time zone NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_csw_live_games_live
ON public.csw_live_games (is_live, updated_at DESC);

ALTER TABLE public.csw_live_games ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.csw_live_games FORCE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.csw_live_games FROM PUBLIC, anon, authenticated;
GRANT SELECT ON TABLE public.csw_live_games TO anon, authenticated;
GRANT INSERT, UPDATE, DELETE ON TABLE public.csw_live_games TO authenticated;

DROP POLICY IF EXISTS "Public reads live games" ON public.csw_live_games;
CREATE POLICY "Public reads live games"
ON public.csw_live_games FOR SELECT TO anon, authenticated
USING (true);

DROP POLICY IF EXISTS "Staff manage live games" ON public.csw_live_games;
CREATE POLICY "Staff manage live games"
ON public.csw_live_games FOR ALL TO authenticated
USING (public.is_csw_ad_user() OR public.can_manage_csw_team(team_id))
WITH CHECK (public.is_csw_ad_user() OR public.can_manage_csw_team(team_id));

CREATE OR REPLACE FUNCTION public.upsert_live_game(
  p_game_id text,
  p_team_id text,
  p_home_score integer,
  p_away_score integer,
  p_period text DEFAULT '',
  p_clock text DEFAULT '',
  p_is_live boolean DEFAULT true,
  p_note text DEFAULT ''
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $function$
DECLARE
  v_row public.csw_live_games%ROWTYPE;
  v_existing_team text;
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'Sign in to update the live score.' USING ERRCODE = '42501';
  END IF;
  IF NOT (public.is_csw_ad_user() OR public.can_manage_csw_team(p_team_id)) THEN
    RAISE EXCEPTION 'You can only score your assigned sports.' USING ERRCODE = '42501';
  END IF;
  IF pg_catalog.char_length(COALESCE(p_game_id, '')) NOT BETWEEN 1 AND 100 THEN
    RAISE EXCEPTION 'Choose a contest.' USING ERRCODE = 'P0001';
  END IF;

  SELECT team_id INTO v_existing_team
  FROM public.csw_live_games
  WHERE game_id = p_game_id
  FOR UPDATE;
  IF v_existing_team IS NOT NULL THEN
    IF v_existing_team <> p_team_id THEN
      RAISE EXCEPTION 'This contest belongs to another sport.' USING ERRCODE = '42501';
    END IF;
    IF NOT (public.is_csw_ad_user() OR public.can_manage_csw_team(v_existing_team)) THEN
      RAISE EXCEPTION 'You can only score your assigned sports.' USING ERRCODE = '42501';
    END IF;
  END IF;

  INSERT INTO public.csw_live_games (
    game_id, team_id, home_score, away_score, period, clock, is_live, note, updated_by
  )
  VALUES (
    p_game_id, p_team_id,
    pg_catalog.least(999, pg_catalog.greatest(0, COALESCE(p_home_score, 0))),
    pg_catalog.least(999, pg_catalog.greatest(0, COALESCE(p_away_score, 0))),
    pg_catalog.left(COALESCE(p_period, ''), 40),
    pg_catalog.left(COALESCE(p_clock, ''), 20),
    COALESCE(p_is_live, true),
    pg_catalog.left(COALESCE(p_note, ''), 200),
    auth.uid()
  )
  ON CONFLICT (game_id) DO UPDATE SET
    team_id = EXCLUDED.team_id,
    home_score = EXCLUDED.home_score,
    away_score = EXCLUDED.away_score,
    period = EXCLUDED.period,
    clock = EXCLUDED.clock,
    is_live = EXCLUDED.is_live,
    note = EXCLUDED.note,
    updated_by = EXCLUDED.updated_by,
    updated_at = pg_catalog.now()
  RETURNING * INTO v_row;

  RETURN pg_catalog.to_jsonb(v_row);
END;
$function$;

REVOKE ALL ON FUNCTION public.upsert_live_game(text, text, integer, integer, text, text, boolean, text)
FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.upsert_live_game(text, text, integer, integer, text, text, boolean, text)
TO authenticated;

CREATE OR REPLACE FUNCTION public.finalize_live_game(p_game_id text)
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $function$
DECLARE
  v_live public.csw_live_games%ROWTYPE;
BEGIN
  SELECT * INTO v_live FROM public.csw_live_games WHERE game_id = p_game_id FOR UPDATE;
  IF NOT FOUND THEN
    RETURN false;
  END IF;
  IF NOT (public.is_csw_ad_user() OR public.can_manage_csw_team(v_live.team_id)) THEN
    RAISE EXCEPTION 'You can only finalize your assigned sports.' USING ERRCODE = '42501';
  END IF;

  UPDATE public.csw_games
  SET status = 'Final', score_us = v_live.home_score, score_them = v_live.away_score
  WHERE id = p_game_id AND team_id = v_live.team_id;

  UPDATE public.csw_live_games
  SET is_live = false, updated_at = pg_catalog.now()
  WHERE game_id = p_game_id;

  RETURN true;
END;
$function$;

REVOKE ALL ON FUNCTION public.finalize_live_game(text)
FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.finalize_live_game(text) TO authenticated;

NOTIFY pgrst, 'reload schema';
