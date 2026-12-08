-- Attendance defaults, bulk marking, per-sport student titles, and delegated
-- feature access with a review queue for limited grants.

-- ---------- Attendance defaults ----------
ALTER TABLE public.csw_school_settings
ADD COLUMN IF NOT EXISTS attendance_unmarked_status text NOT NULL DEFAULT 'Absent';

DO $$
BEGIN
  ALTER TABLE public.csw_school_settings
  DROP CONSTRAINT IF EXISTS csw_school_settings_attendance_unmarked_status_check;
  ALTER TABLE public.csw_school_settings
  ADD CONSTRAINT csw_school_settings_attendance_unmarked_status_check
  CHECK (attendance_unmarked_status IN ('Present', 'Tardy', 'Excused', 'Absent'));
END $$;

ALTER TABLE public.csw_attendance_checkins
ADD COLUMN IF NOT EXISTS status text NOT NULL DEFAULT 'Present';

DO $$
BEGIN
  ALTER TABLE public.csw_attendance_checkins
  DROP CONSTRAINT IF EXISTS csw_attendance_checkins_status_check;
  ALTER TABLE public.csw_attendance_checkins
  ADD CONSTRAINT csw_attendance_checkins_status_check
  CHECK (status IN ('Present', 'Tardy', 'Excused', 'Absent'));
END $$;

-- ---------- Feature access ----------
CREATE TABLE IF NOT EXISTS public.csw_feature_access (
  id uuid PRIMARY KEY DEFAULT extensions.gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  feature_key text NOT NULL CHECK (feature_key ~ '^[a-z_]{2,60}$'),
  access_level text NOT NULL CHECK (access_level IN ('limited', 'full')),
  team_id text CHECK (team_id IS NULL OR char_length(team_id) <= 100),
  granted_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  created_at timestamp with time zone NOT NULL DEFAULT now(),
  updated_at timestamp with time zone NOT NULL DEFAULT now()
);

CREATE UNIQUE INDEX IF NOT EXISTS csw_feature_access_user_feature_team_idx
ON public.csw_feature_access (user_id, feature_key, team_id) NULLS NOT DISTINCT;

ALTER TABLE public.csw_feature_access ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.csw_feature_access FORCE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.csw_feature_access FROM PUBLIC, anon, authenticated;
GRANT SELECT ON TABLE public.csw_feature_access TO authenticated;

DROP POLICY IF EXISTS "Users read their own feature grants" ON public.csw_feature_access;
CREATE POLICY "Users read their own feature grants"
ON public.csw_feature_access FOR SELECT TO authenticated
USING (user_id = auth.uid() OR public.is_csw_ad_user());

CREATE TABLE IF NOT EXISTS public.csw_access_requests (
  id uuid PRIMARY KEY DEFAULT extensions.gen_random_uuid(),
  feature_key text NOT NULL CHECK (feature_key ~ '^[a-z_]{2,60}$'),
  action text NOT NULL CHECK (action ~ '^[a-z_]{2,60}$'),
  team_id text CHECK (team_id IS NULL OR char_length(team_id) <= 100),
  summary text NOT NULL CHECK (char_length(summary) BETWEEN 1 AND 300),
  payload jsonb NOT NULL DEFAULT '{}'::jsonb,
  status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'approved', 'rejected')),
  requested_by uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  reviewed_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  review_notes text CHECK (review_notes IS NULL OR char_length(review_notes) <= 2000),
  created_at timestamp with time zone NOT NULL DEFAULT now(),
  reviewed_at timestamp with time zone,
  applied_at timestamp with time zone
);

CREATE INDEX IF NOT EXISTS csw_access_requests_status_idx
ON public.csw_access_requests (status, created_at DESC);

ALTER TABLE public.csw_access_requests ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.csw_access_requests FORCE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.csw_access_requests FROM PUBLIC, anon, authenticated;
GRANT SELECT ON TABLE public.csw_access_requests TO authenticated;

DROP POLICY IF EXISTS "Requesters and managers read access requests" ON public.csw_access_requests;
CREATE POLICY "Requesters and managers read access requests"
ON public.csw_access_requests FOR SELECT TO authenticated
USING (
  requested_by = auth.uid()
  OR public.is_csw_ad_user()
  OR (team_id IS NOT NULL AND public.can_manage_csw_team(team_id))
);

CREATE OR REPLACE FUNCTION public.csw_sensitive_features()
RETURNS text[]
LANGUAGE sql
IMMUTABLE
SET search_path = ''
AS $function$
  SELECT ARRAY[
    'staff_accounts', 'parent_accounts', 'student_directory', 'storage_cleanup',
    'data_cleanup', 'season_rollover', 'school_settings', 'access_control',
    'archives', 'data_quality', 'chat_archives'
  ]::text[];
$function$;

CREATE OR REPLACE FUNCTION public.csw_grantable_features()
RETURNS text[]
LANGUAGE sql
IMMUTABLE
SET search_path = ''
AS $function$
  SELECT ARRAY[
    'attendance_mode', 'game_scores', 'team_roster', 'forms_review',
    'photos_review', 'volunteers', 'tryouts', 'teamops', 'facilities',
    'progress_notes', 'media', 'announcements', 'awards', 'honors',
    'pages', 'notifications'
  ]::text[];
$function$;

CREATE OR REPLACE FUNCTION public.csw_coach_grantable_features()
RETURNS text[]
LANGUAGE sql
IMMUTABLE
SET search_path = ''
AS $function$
  SELECT ARRAY['attendance_mode', 'forms_review', 'photos_review', 'teamops', 'volunteers']::text[];
$function$;

CREATE OR REPLACE FUNCTION public.csw_limited_features()
RETURNS text[]
LANGUAGE sql
IMMUTABLE
SET search_path = ''
AS $function$
  SELECT ARRAY[
    'attendance_mode', 'game_scores', 'team_roster', 'forms_review',
    'photos_review', 'volunteers', 'tryouts', 'teamops', 'facilities',
    'progress_notes', 'media'
  ]::text[];
$function$;

CREATE OR REPLACE FUNCTION public.csw_has_feature_access(
  p_feature text,
  p_team_id text DEFAULT NULL
)
RETURNS text
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $function$
DECLARE
  v_user_id uuid := auth.uid();
  v_level text;
BEGIN
  IF v_user_id IS NULL THEN
    RETURN '';
  END IF;
  IF public.is_csw_ad_user() THEN
    RETURN 'full';
  END IF;
  IF p_feature = ANY(public.csw_sensitive_features()) THEN
    RETURN '';
  END IF;

  SELECT access_level INTO v_level
  FROM public.csw_feature_access
  WHERE user_id = v_user_id
    AND feature_key = p_feature
    AND (team_id IS NULL OR p_team_id IS NULL OR team_id = p_team_id)
  ORDER BY (team_id IS NOT NULL AND team_id = p_team_id) DESC,
           (access_level = 'full') DESC
  LIMIT 1;

  RETURN COALESCE(v_level, '');
END;
$function$;

REVOKE ALL ON FUNCTION public.csw_has_feature_access(text, text)
FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.csw_has_feature_access(text, text) TO authenticated;

CREATE OR REPLACE FUNCTION public.grant_csw_feature_access(
  p_user_id uuid,
  p_feature_key text,
  p_access_level text,
  p_team_id text DEFAULT NULL
)
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $function$
DECLARE
  v_actor uuid := auth.uid();
  v_actor_role text;
  v_target_role text;
  v_target_email text;
  v_team_id text := NULLIF(pg_catalog.btrim(COALESCE(p_team_id, '')), '');
  v_level text := lower(pg_catalog.btrim(COALESCE(p_access_level, '')));
  v_feature text := lower(pg_catalog.btrim(COALESCE(p_feature_key, '')));
  v_on_team boolean := false;
BEGIN
  IF v_actor IS NULL THEN
    RAISE EXCEPTION 'Sign in to manage feature access.' USING ERRCODE = '42501';
  END IF;
  IF p_user_id IS NULL OR v_feature = '' OR v_level NOT IN ('limited', 'full') THEN
    RAISE EXCEPTION 'Choose a person, feature, and access level.' USING ERRCODE = '22023';
  END IF;
  IF v_feature = ANY(public.csw_sensitive_features()) OR NOT (v_feature = ANY(public.csw_grantable_features())) THEN
    RAISE EXCEPTION 'This feature cannot be delegated.' USING ERRCODE = '42501';
  END IF;
  IF v_level = 'limited' AND NOT (v_feature = ANY(public.csw_limited_features())) THEN
    RAISE EXCEPTION 'This feature does not support limited access.' USING ERRCODE = '42501';
  END IF;

  SELECT role INTO v_actor_role FROM public.csw_profiles WHERE id = v_actor;
  SELECT role, COALESCE(lower(email), '') INTO v_target_role, v_target_email
  FROM public.csw_profiles WHERE id = p_user_id;

  IF v_actor_role = 'AD' THEN
    NULL;
  ELSIF v_actor_role = 'COACH' THEN
    IF v_level <> 'limited'
       OR NOT (v_feature = ANY(public.csw_coach_grantable_features()))
       OR v_team_id IS NULL
       OR NOT public.can_manage_csw_team(v_team_id) THEN
      RAISE EXCEPTION 'Coaches can only grant limited access for their own sports.' USING ERRCODE = '42501';
    END IF;
    IF v_target_role IS DISTINCT FROM 'STUDENT' THEN
      RAISE EXCEPTION 'Coaches can only grant limited access to student-athletes.' USING ERRCODE = '42501';
    END IF;
    SELECT EXISTS (
      SELECT 1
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
        AND team.value ->> 'id' = v_team_id
        AND lower(player.value ->> 'email') = v_target_email
    ) INTO v_on_team;
    IF NOT v_on_team THEN
      RAISE EXCEPTION 'That student is not on this sport roster.' USING ERRCODE = '42501';
    END IF;
  ELSE
    RAISE EXCEPTION 'Only an AD or coach can manage feature access.' USING ERRCODE = '42501';
  END IF;

  INSERT INTO public.csw_feature_access (
    user_id, feature_key, access_level, team_id, granted_by, updated_at
  ) VALUES (
    p_user_id, v_feature, v_level, v_team_id, v_actor, pg_catalog.now()
  )
  ON CONFLICT (user_id, feature_key, team_id)
  DO UPDATE SET access_level = EXCLUDED.access_level,
                granted_by = EXCLUDED.granted_by,
                updated_at = pg_catalog.now();

  RETURN true;
END;
$function$;

REVOKE ALL ON FUNCTION public.grant_csw_feature_access(uuid, text, text, text)
FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.grant_csw_feature_access(uuid, text, text, text) TO authenticated;

CREATE OR REPLACE FUNCTION public.grant_csw_feature_access_by_email(
  p_email text,
  p_feature_key text,
  p_access_level text,
  p_team_id text DEFAULT NULL
)
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $function$
DECLARE
  v_user_id uuid;
BEGIN
  SELECT id INTO v_user_id
  FROM public.csw_profiles
  WHERE lower(email) = lower(pg_catalog.btrim(COALESCE(p_email, '')))
  LIMIT 1;
  IF v_user_id IS NULL THEN
    RAISE EXCEPTION 'That person does not have a portal account yet.' USING ERRCODE = 'P0002';
  END IF;
  RETURN public.grant_csw_feature_access(v_user_id, p_feature_key, p_access_level, p_team_id);
END;
$function$;

REVOKE ALL ON FUNCTION public.grant_csw_feature_access_by_email(text, text, text, text)
FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.grant_csw_feature_access_by_email(text, text, text, text) TO authenticated;

CREATE OR REPLACE FUNCTION public.revoke_csw_feature_access(
  p_user_id uuid,
  p_feature_key text,
  p_team_id text DEFAULT NULL
)
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $function$
BEGIN
  IF NOT public.is_csw_ad_user() THEN
    RAISE EXCEPTION 'Only an Athletic Director can revoke feature access.' USING ERRCODE = '42501';
  END IF;
  DELETE FROM public.csw_feature_access
  WHERE user_id = p_user_id
    AND feature_key = p_feature_key
    AND ((p_team_id IS NULL AND team_id IS NULL) OR team_id = p_team_id);
  RETURN true;
END;
$function$;

REVOKE ALL ON FUNCTION public.revoke_csw_feature_access(uuid, text, text)
FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.revoke_csw_feature_access(uuid, text, text) TO authenticated;

CREATE OR REPLACE FUNCTION public.get_csw_team_feature_access(p_team_id text)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $function$
BEGIN
  IF NOT (public.is_csw_ad_user() OR public.can_manage_csw_team(p_team_id)) THEN
    RAISE EXCEPTION 'You can only view access for your assigned sports.' USING ERRCODE = '42501';
  END IF;
  RETURN COALESCE((
    SELECT pg_catalog.jsonb_agg(pg_catalog.jsonb_build_object(
      'userId', access.user_id,
      'email', profile.email,
      'name', profile.full_name,
      'featureKey', access.feature_key,
      'accessLevel', access.access_level,
      'teamId', access.team_id
    ) ORDER BY profile.full_name, access.feature_key)
    FROM public.csw_feature_access AS access
    JOIN public.csw_profiles AS profile ON profile.id = access.user_id
    WHERE access.team_id = p_team_id
  ), '[]'::jsonb);
END;
$function$;

REVOKE ALL ON FUNCTION public.get_csw_team_feature_access(text)
FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.get_csw_team_feature_access(text) TO authenticated;

CREATE OR REPLACE FUNCTION public.submit_csw_access_request(
  p_feature_key text,
  p_action text,
  p_team_id text,
  p_summary text,
  p_payload jsonb DEFAULT '{}'::jsonb
)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $function$
DECLARE
  v_actor uuid := auth.uid();
  v_feature text := lower(pg_catalog.btrim(COALESCE(p_feature_key, '')));
  v_action text := lower(pg_catalog.btrim(COALESCE(p_action, '')));
  v_team_id text := NULLIF(pg_catalog.btrim(COALESCE(p_team_id, '')), '');
  v_id uuid;
BEGIN
  IF v_actor IS NULL THEN
    RAISE EXCEPTION 'Sign in to send a review request.' USING ERRCODE = '42501';
  END IF;
  IF v_feature = '' OR v_action = '' THEN
    RAISE EXCEPTION 'Choose what needs review.' USING ERRCODE = '22023';
  END IF;
  IF v_action IN ('attendance_apply', 'game_score', 'photo_status', 'form_review')
     AND v_team_id IS NULL THEN
    RAISE EXCEPTION 'Choose a sport for this review request.' USING ERRCODE = '22023';
  END IF;
  IF public.csw_has_feature_access(v_feature, v_team_id) <> 'limited' THEN
    RAISE EXCEPTION 'Only limited-access users need review.' USING ERRCODE = '42501';
  END IF;
  INSERT INTO public.csw_access_requests (
    feature_key, action, team_id, summary, payload, requested_by
  ) VALUES (
    v_feature, v_action, v_team_id,
    pg_catalog.left(pg_catalog.btrim(COALESCE(p_summary, 'Review request')), 300),
    COALESCE(p_payload, '{}'::jsonb), v_actor
  ) RETURNING id INTO v_id;
  RETURN v_id;
END;
$function$;

REVOKE ALL ON FUNCTION public.submit_csw_access_request(text, text, text, text, jsonb)
FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.submit_csw_access_request(text, text, text, text, jsonb) TO authenticated;

CREATE OR REPLACE FUNCTION public.get_csw_access_requests(
  p_status text DEFAULT 'pending',
  p_team_id text DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $function$
DECLARE
  v_status text := lower(pg_catalog.btrim(COALESCE(p_status, 'pending')));
BEGIN
  IF NOT public.is_csw_ad_user() THEN
    IF p_team_id IS NULL OR NOT public.can_manage_csw_team(p_team_id) THEN
      RAISE EXCEPTION 'You can only view review requests for your assigned sports.' USING ERRCODE = '42501';
    END IF;
  END IF;
  RETURN COALESCE((
    SELECT pg_catalog.jsonb_agg(pg_catalog.jsonb_build_object(
      'id', request.id,
      'featureKey', request.feature_key,
      'action', request.action,
      'teamId', request.team_id,
      'summary', request.summary,
      'payload', request.payload,
      'status', request.status,
      'requestedBy', request.requested_by,
      'requestedByEmail', profile.email,
      'requestedByName', profile.full_name,
      'createdAt', request.created_at,
      'reviewNotes', request.review_notes,
      'reviewedAt', request.reviewed_at,
      'appliedAt', request.applied_at
    ) ORDER BY request.created_at DESC)
    FROM public.csw_access_requests AS request
    LEFT JOIN public.csw_profiles AS profile ON profile.id = request.requested_by
    WHERE (v_status = '' OR request.status = v_status)
      AND (p_team_id IS NULL OR request.team_id = p_team_id)
      AND (public.is_csw_ad_user() OR request.team_id = p_team_id)
  ), '[]'::jsonb);
END;
$function$;

REVOKE ALL ON FUNCTION public.get_csw_access_requests(text, text)
FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.get_csw_access_requests(text, text) TO authenticated;

CREATE OR REPLACE FUNCTION public.csw_apply_access_request(p_request public.csw_access_requests)
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $function$
DECLARE
  v_payload jsonb := COALESCE(p_request.payload, '{}'::jsonb);
  v_count integer := 0;
  v_session_team text;
BEGIN
  IF p_request.team_id IS NULL
     AND p_request.action IN ('attendance_apply', 'game_score', 'photo_status', 'form_review') THEN
    RAISE EXCEPTION 'This review request is missing a sport.' USING ERRCODE = '22023';
  END IF;
  IF p_request.action = 'attendance_apply' THEN
    SELECT team_id INTO v_session_team
    FROM public.csw_attendance_sessions
    WHERE id = (v_payload ->> 'sessionId')::uuid;
    IF v_session_team IS NULL OR v_session_team IS DISTINCT FROM p_request.team_id THEN
      RAISE EXCEPTION 'Attendance session does not belong to this sport.' USING ERRCODE = '42501';
    END IF;
    PERFORM public.apply_attendance_session((v_payload ->> 'sessionId')::uuid);
    RETURN true;
  ELSIF p_request.action = 'game_score' THEN
    UPDATE public.csw_games
    SET status = COALESCE(v_payload ->> 'status', status),
        score_us = CASE WHEN v_payload ? 'scoreUs' THEN (v_payload ->> 'scoreUs')::integer ELSE score_us END,
        score_them = CASE WHEN v_payload ? 'scoreThem' THEN (v_payload ->> 'scoreThem')::integer ELSE score_them END
    WHERE id = (v_payload ->> 'gameId')::uuid
      AND (public.is_csw_ad_user() OR team_id = p_request.team_id);
    GET DIAGNOSTICS v_count = ROW_COUNT;
    IF v_count = 0 THEN
      RAISE EXCEPTION 'Game not found for this sport.' USING ERRCODE = 'P0002';
    END IF;
    RETURN true;
  ELSIF p_request.action = 'photo_status' THEN
    UPDATE public.csw_photo_submissions
    SET status = v_payload ->> 'status',
        rejection_reason = COALESCE(v_payload ->> 'reason', ''),
        reviewed_by = auth.uid(),
        reviewed_at = pg_catalog.now()
    WHERE ((v_payload ? 'photoId' AND id = (v_payload ->> 'photoId')::uuid)
       OR (v_payload ? 'photoIds' AND id = ANY(ARRAY(
         SELECT pg_catalog.jsonb_array_elements_text(v_payload -> 'photoIds')
       )::uuid[])))
      AND (public.is_csw_ad_user() OR team_id = p_request.team_id);
    GET DIAGNOSTICS v_count = ROW_COUNT;
    IF v_count = 0 THEN
      RAISE EXCEPTION 'Photo submission not found for this sport.' USING ERRCODE = 'P0002';
    END IF;
    RETURN true;
  ELSIF p_request.action = 'form_review' THEN
    UPDATE public.csw_team_form_submissions
    SET status = v_payload ->> 'status',
        review_notes = NULLIF(v_payload ->> 'notes', ''),
        follow_up_at = CASE WHEN NULLIF(v_payload ->> 'followUp', '') IS NULL
          THEN NULL ELSE (v_payload ->> 'followUp')::timestamp with time zone END,
        reviewer_id = auth.uid(),
        reviewed_at = pg_catalog.now()
    WHERE id = (v_payload ->> 'responseId')::uuid
      AND (public.is_csw_ad_user() OR team_id = p_request.team_id);
    GET DIAGNOSTICS v_count = ROW_COUNT;
    IF v_count = 0 THEN
      RAISE EXCEPTION 'Form response not found for this sport.' USING ERRCODE = 'P0002';
    END IF;
    RETURN true;
  END IF;
  RETURN false;
END;
$function$;

REVOKE ALL ON FUNCTION public.csw_apply_access_request(public.csw_access_requests)
FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION public.review_csw_access_request(
  p_request_id uuid,
  p_status text,
  p_notes text DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $function$
DECLARE
  v_request public.csw_access_requests%ROWTYPE;
  v_status text := lower(pg_catalog.btrim(COALESCE(p_status, '')));
  v_applied boolean := false;
BEGIN
  IF v_status NOT IN ('approved', 'rejected') THEN
    RAISE EXCEPTION 'Choose approved or rejected.' USING ERRCODE = '22023';
  END IF;
  SELECT * INTO v_request
  FROM public.csw_access_requests
  WHERE id = p_request_id
  FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Review request not found.' USING ERRCODE = 'P0002';
  END IF;
  IF v_request.status <> 'pending' THEN
    RAISE EXCEPTION 'This request was already reviewed.' USING ERRCODE = 'P0001';
  END IF;
  IF v_request.requested_by = auth.uid() THEN
    RAISE EXCEPTION 'You cannot review your own request.' USING ERRCODE = '42501';
  END IF;
  IF NOT (public.is_csw_ad_user()
          OR (v_request.team_id IS NOT NULL
              AND public.can_manage_csw_team(v_request.team_id)
              AND public.csw_has_feature_access(v_request.feature_key, v_request.team_id) <> 'limited')) THEN
    RAISE EXCEPTION 'Only a full-access reviewer can approve requests for this sport.' USING ERRCODE = '42501';
  END IF;

  IF v_status = 'approved' THEN
    v_applied := public.csw_apply_access_request(v_request);
  END IF;

  UPDATE public.csw_access_requests
  SET status = v_status,
      reviewed_by = auth.uid(),
      review_notes = NULLIF(pg_catalog.btrim(COALESCE(p_notes, '')), ''),
      reviewed_at = pg_catalog.now(),
      applied_at = CASE WHEN v_applied THEN pg_catalog.now() ELSE applied_at END
  WHERE id = p_request_id;

  RETURN pg_catalog.jsonb_build_object('status', v_status, 'applied', v_applied);
END;
$function$;

REVOKE ALL ON FUNCTION public.review_csw_access_request(uuid, text, text)
FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.review_csw_access_request(uuid, text, text) TO authenticated;

-- ---------- Attendance status functions ----------
DROP FUNCTION IF EXISTS public.attendance_check_in(text, text, text);

CREATE OR REPLACE FUNCTION public.attendance_check_in(
  p_token text,
  p_student_email text,
  p_method text DEFAULT 'kiosk',
  p_status text DEFAULT 'Present'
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
  v_status text := CASE WHEN p_status IN ('Present', 'Tardy', 'Excused', 'Absent') THEN p_status ELSE 'Present' END;
  v_student_email text := lower(pg_catalog.btrim(COALESCE(p_student_email, '')));
  v_can_manage boolean := false;
BEGIN
  SELECT * INTO v_session
  FROM public.csw_attendance_sessions
  WHERE token_hash = pg_catalog.encode(
    extensions.digest(pg_catalog.btrim(COALESCE(p_token, '')), 'sha256'),
    'hex'
  )
  LIMIT 1;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'This attendance session was not found.' USING ERRCODE = 'P0001';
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
  v_can_manage := public.is_csw_ad_user()
    OR public.can_manage_csw_team(v_session.team_id)
    OR public.csw_has_feature_access('attendance_mode', v_session.team_id) <> '';

  IF v_method = 'qr' THEN
    IF v_actor_role <> 'STUDENT' OR v_actor_email <> v_student_email THEN
      RAISE EXCEPTION 'You can only check in your own attendance from this link.' USING ERRCODE = '42501';
    END IF;
    v_status := 'Present';
  ELSIF NOT v_can_manage THEN
    RAISE EXCEPTION 'Only a coach, AD, or attendance leader can check in athletes from this device.' USING ERRCODE = '42501';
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

  INSERT INTO public.csw_attendance_checkins (session_id, student_email, method, status)
  VALUES (v_session.id, v_student_email, v_method, v_status)
  ON CONFLICT (session_id, student_email)
  DO UPDATE SET status = EXCLUDED.status,
                method = EXCLUDED.method,
                checked_in_at = pg_catalog.now();

  RETURN pg_catalog.jsonb_build_object(
    'ok', true,
    'name', v_name,
    'already', v_already,
    'method', v_method,
    'status', v_status,
    'checkedInAt', pg_catalog.now()
  );
END;
$function$;

REVOKE ALL ON FUNCTION public.attendance_check_in(text, text, text, text)
FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.attendance_check_in(text, text, text, text)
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
    RAISE EXCEPTION 'This attendance session was not found.' USING ERRCODE = 'P0001';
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

  IF NOT (public.is_csw_ad_user()
          OR public.can_manage_csw_team(v_session.team_id)
          OR public.csw_has_feature_access('attendance_mode', v_session.team_id) <> '')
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
GRANT EXECUTE ON FUNCTION public.attendance_check_out(text, text) TO authenticated;

CREATE OR REPLACE FUNCTION public.attendance_set_status(
  p_token text,
  p_student_email text,
  p_status text
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $function$
DECLARE
  v_session public.csw_attendance_sessions%ROWTYPE;
  v_actor_id uuid := auth.uid();
  v_status text := CASE WHEN p_status IN ('Present', 'Tardy', 'Excused', 'Absent') THEN p_status ELSE NULL END;
  v_student_email text := lower(pg_catalog.btrim(COALESCE(p_student_email, '')));
  v_name text;
BEGIN
  IF v_status IS NULL THEN
    RAISE EXCEPTION 'Choose a valid attendance status.' USING ERRCODE = '22023';
  END IF;
  SELECT * INTO v_session
  FROM public.csw_attendance_sessions
  WHERE token_hash = pg_catalog.encode(
    extensions.digest(pg_catalog.btrim(COALESCE(p_token, '')), 'sha256'),
    'hex'
  )
  LIMIT 1;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'This attendance session was not found.' USING ERRCODE = 'P0001';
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
  IF NOT (public.is_csw_ad_user()
          OR public.can_manage_csw_team(v_session.team_id)
          OR public.csw_has_feature_access('attendance_mode', v_session.team_id) <> '') THEN
    RAISE EXCEPTION 'You can only change attendance for your assigned sports.' USING ERRCODE = '42501';
  END IF;

  SELECT player.value ->> 'name' INTO v_name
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

  INSERT INTO public.csw_attendance_checkins (session_id, student_email, method, status)
  VALUES (v_session.id, v_student_email, 'staff', v_status)
  ON CONFLICT (session_id, student_email)
  DO UPDATE SET status = EXCLUDED.status,
                method = 'staff',
                checked_in_at = pg_catalog.now();

  RETURN pg_catalog.jsonb_build_object('ok', true, 'name', v_name, 'status', v_status);
END;
$function$;

REVOKE ALL ON FUNCTION public.attendance_set_status(text, text, text)
FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.attendance_set_status(text, text, text) TO authenticated;

CREATE OR REPLACE FUNCTION public.attendance_bulk_mark(
  p_token text,
  p_status text
)
RETURNS integer
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $function$
DECLARE
  v_session public.csw_attendance_sessions%ROWTYPE;
  v_actor_id uuid := auth.uid();
  v_status text := CASE WHEN p_status IN ('Present', 'Tardy', 'Excused', 'Absent') THEN p_status ELSE NULL END;
  v_count integer := 0;
BEGIN
  IF v_status IS NULL THEN
    RAISE EXCEPTION 'Choose a valid attendance status.' USING ERRCODE = '22023';
  END IF;
  SELECT * INTO v_session
  FROM public.csw_attendance_sessions
  WHERE token_hash = pg_catalog.encode(
    extensions.digest(pg_catalog.btrim(COALESCE(p_token, '')), 'sha256'),
    'hex'
  )
  LIMIT 1;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'This attendance session was not found.' USING ERRCODE = 'P0001';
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
  IF NOT (public.is_csw_ad_user()
          OR public.can_manage_csw_team(v_session.team_id)
          OR public.csw_has_feature_access('attendance_mode', v_session.team_id) <> '') THEN
    RAISE EXCEPTION 'You can only change attendance for your assigned sports.' USING ERRCODE = '42501';
  END IF;

  INSERT INTO public.csw_attendance_checkins (session_id, student_email, method, status)
  SELECT v_session.id, lower(player.value ->> 'email'), 'staff', v_status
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
    AND lower(player.value ->> 'email') <> ''
  ON CONFLICT (session_id, student_email)
  DO UPDATE SET status = EXCLUDED.status,
                method = 'staff',
                checked_in_at = pg_catalog.now();

  GET DIAGNOSTICS v_count = ROW_COUNT;
  RETURN v_count;
END;
$function$;

REVOKE ALL ON FUNCTION public.attendance_bulk_mark(text, text)
FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.attendance_bulk_mark(text, text) TO authenticated;

DROP FUNCTION IF EXISTS public.apply_attendance_session(uuid);

CREATE OR REPLACE FUNCTION public.apply_attendance_session(
  p_session_id uuid,
  p_unmarked_status text DEFAULT NULL
)
RETURNS integer
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $function$
DECLARE
  v_session public.csw_attendance_sessions%ROWTYPE;
  v_count integer := 0;
  v_status text;
BEGIN
  SELECT * INTO v_session
  FROM public.csw_attendance_sessions
  WHERE id = p_session_id;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Attendance session not found.' USING ERRCODE = 'P0001';
  END IF;
  IF NOT (public.is_csw_ad_user()
          OR public.csw_has_feature_access('attendance_mode', v_session.team_id) = 'full'
          OR (public.csw_has_feature_access('attendance_mode', v_session.team_id) = ''
              AND public.can_manage_csw_team(v_session.team_id))) THEN
    RAISE EXCEPTION 'Only full attendance access can apply a session without review.' USING ERRCODE = '42501';
  END IF;
  IF v_session.practice_id IS NULL THEN
    RETURN 0;
  END IF;

  v_status := CASE
    WHEN p_unmarked_status IN ('Present', 'Tardy', 'Excused', 'Absent') THEN p_unmarked_status
    ELSE COALESCE((SELECT attendance_unmarked_status FROM public.csw_school_settings WHERE id = 'primary'), 'Absent')
  END;
  IF v_status NOT IN ('Present', 'Tardy', 'Excused', 'Absent') THEN
    v_status := 'Absent';
  END IF;

  INSERT INTO public.csw_practice_attendance (
    practice_id, team_id, student_email, status, updated_by, updated_at
  )
  SELECT v_session.practice_id, v_session.team_id, lower(checkin.student_email),
         checkin.status, auth.uid(), pg_catalog.now()
  FROM public.csw_attendance_checkins AS checkin
  WHERE checkin.session_id = v_session.id
  ON CONFLICT (practice_id, team_id, student_email)
  DO UPDATE SET status = EXCLUDED.status, updated_by = EXCLUDED.updated_by, updated_at = pg_catalog.now();

  GET DIAGNOSTICS v_count = ROW_COUNT;

  INSERT INTO public.csw_practice_attendance (
    practice_id, team_id, student_email, status, updated_by, updated_at
  )
  SELECT v_session.practice_id, v_session.team_id, lower(player.value ->> 'email'),
         v_status, auth.uid(), pg_catalog.now()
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
    AND lower(player.value ->> 'email') <> ''
    AND NOT EXISTS (
      SELECT 1 FROM public.csw_attendance_checkins AS checkin
      WHERE checkin.session_id = v_session.id
        AND lower(checkin.student_email) = lower(player.value ->> 'email')
    )
  ON CONFLICT (practice_id, team_id, student_email)
  DO UPDATE SET status = EXCLUDED.status, updated_by = EXCLUDED.updated_by, updated_at = pg_catalog.now();

  v_count := v_count + (SELECT count(*) FROM public.csw_practice_attendance WHERE practice_id = v_session.practice_id AND team_id = v_session.team_id);
  RETURN v_count;
END;
$function$;

REVOKE ALL ON FUNCTION public.apply_attendance_session(uuid, text)
FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.apply_attendance_session(uuid, text) TO authenticated;

-- Attendance leaders (students with a limited/full attendance grant) can read
-- the full kiosk roster and check athletes in, but only full access can apply.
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

  v_staff := public.is_csw_ad_user()
    OR public.can_manage_csw_team(v_session.team_id)
    OR public.csw_has_feature_access('attendance_mode', v_session.team_id) <> '';

  IF v_staff OR (v_open AND v_actor_role = 'STUDENT' AND v_actor_email <> '') THEN
    SELECT COALESCE(pg_catalog.jsonb_agg(pg_catalog.jsonb_build_object(
      'name', player.value ->> 'name',
      'email', lower(player.value ->> 'email'),
      'number', player.value ->> 'number',
      'position', player.value ->> 'position',
      'grade', player.value ->> 'grade',
      'title', player.value -> 'title'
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
      'status', status,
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
  IF NOT (public.is_csw_ad_user()
          OR public.can_manage_csw_team(p_team_id)
          OR public.csw_has_feature_access('attendance_mode', p_team_id) <> '') THEN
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

-- ---------- Per-sport student titles ----------
CREATE OR REPLACE FUNCTION public.csw_add_roster_titles(p_payload jsonb)
RETURNS jsonb
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $function$
  SELECT CASE
    WHEN pg_catalog.jsonb_typeof(p_payload) <> 'object' THEN p_payload
    ELSE p_payload || pg_catalog.jsonb_build_object(
      'teams', COALESCE((
        SELECT pg_catalog.jsonb_agg(
          team.value || pg_catalog.jsonb_build_object('roster', COALESCE((
            SELECT pg_catalog.jsonb_agg(
              player.value || pg_catalog.jsonb_build_object('title', raw.value -> 'title')
            )
            FROM pg_catalog.jsonb_array_elements(
              CASE WHEN pg_catalog.jsonb_typeof(team.value -> 'roster') = 'array'
                THEN team.value -> 'roster' ELSE '[]'::jsonb END
            ) AS player(value)
            LEFT JOIN LATERAL (
              SELECT source_player.value
              FROM public.csw_forces_state AS state_row
              CROSS JOIN LATERAL pg_catalog.jsonb_array_elements(
                CASE WHEN pg_catalog.jsonb_typeof(state_row.payload -> 'teams') = 'array'
                  THEN state_row.payload -> 'teams' ELSE '[]'::jsonb END
              ) AS source_team(value)
              CROSS JOIN LATERAL pg_catalog.jsonb_array_elements(
                CASE WHEN pg_catalog.jsonb_typeof(source_team.value -> 'roster') = 'array'
                  THEN source_team.value -> 'roster' ELSE '[]'::jsonb END
              ) AS source_player(value)
              WHERE state_row.id = 'primary'
                AND source_team.value ->> 'id' = team.value ->> 'id'
                AND lower(source_player.value ->> 'name') = lower(player.value ->> 'name')
                AND COALESCE(source_player.value ->> 'number', '') = COALESCE(player.value ->> 'number', '')
              LIMIT 1
            ) AS raw ON true
          ), '[]'::jsonb))
        )
        FROM pg_catalog.jsonb_array_elements(
          CASE WHEN pg_catalog.jsonb_typeof(p_payload -> 'teams') = 'array'
            THEN p_payload -> 'teams' ELSE '[]'::jsonb END
        ) AS team(value)
      ), '[]'::jsonb),
      'studentRosters', COALESCE((
        SELECT pg_catalog.jsonb_agg(
          entry.value || pg_catalog.jsonb_build_object('title', raw.value -> 'title')
        )
        FROM pg_catalog.jsonb_array_elements(
          CASE WHEN pg_catalog.jsonb_typeof(p_payload -> 'studentRosters') = 'array'
            THEN p_payload -> 'studentRosters' ELSE '[]'::jsonb END
        ) AS entry(value)
        LEFT JOIN LATERAL (
          SELECT source_player.value
          FROM public.csw_forces_state AS state_row
          CROSS JOIN LATERAL pg_catalog.jsonb_array_elements(
            CASE WHEN pg_catalog.jsonb_typeof(state_row.payload -> 'teams') = 'array'
              THEN state_row.payload -> 'teams' ELSE '[]'::jsonb END
          ) AS source_team(value)
          CROSS JOIN LATERAL pg_catalog.jsonb_array_elements(
            CASE WHEN pg_catalog.jsonb_typeof(source_team.value -> 'roster') = 'array'
              THEN source_team.value -> 'roster' ELSE '[]'::jsonb END
          ) AS source_player(value)
          WHERE state_row.id = 'primary'
            AND source_team.value ->> 'id' = entry.value ->> 'teamId'
            AND lower(source_player.value ->> 'name') = lower(entry.value ->> 'name')
            AND COALESCE(source_player.value ->> 'number', '') = COALESCE(entry.value ->> 'number', '')
          LIMIT 1
        ) AS raw ON true
      ), '[]'::jsonb)
    )
  END;
$function$;

REVOKE ALL ON FUNCTION public.csw_add_roster_titles(jsonb)
FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION public.get_public_forces_state()
RETURNS jsonb
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $function$
  SELECT public.csw_add_roster_titles(
    public.csw_add_form_limits(
      public.csw_add_official_links(
        public.csw_add_public_extras(
          public.csw_add_announcement_pins(
            public.get_public_forces_state_with_rosters()
          )
        )
      )
    )
  );
$function$;

REVOKE ALL ON FUNCTION public.get_public_forces_state()
FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.get_public_forces_state() TO anon, authenticated;

CREATE OR REPLACE FUNCTION public.get_csw_forces_state()
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $function$
DECLARE
  v_payload jsonb;
  v_team_ids text[];
  v_private_games jsonb;
BEGIN
  IF (SELECT auth.uid()) IS NOT NULL
    AND EXISTS (
      SELECT 1 FROM public.csw_parent_profiles AS parent
      WHERE parent.id = (SELECT auth.uid())
    ) THEN
    RETURN public.get_public_forces_state()
      || pg_catalog.jsonb_build_object('accessScope', 'parent');
  END IF;

  v_payload := public.csw_add_roster_titles(
    public.csw_add_form_limits(public.get_csw_forces_state_with_rosters())
  );

  IF v_payload IS NULL OR v_payload ->> 'accessScope' = 'admin' THEN
    RETURN v_payload;
  END IF;

  IF v_payload ->> 'accessScope' = 'coach' THEN
    SELECT COALESCE(array_agg(team.value ->> 'teamId'), ARRAY[]::text[])
    INTO v_team_ids
    FROM pg_catalog.jsonb_array_elements(
      CASE
        WHEN pg_catalog.jsonb_typeof(v_payload -> 'privateTeams') = 'array'
          THEN v_payload -> 'privateTeams'
        ELSE '[]'::jsonb
      END
    ) AS team(value);
  ELSIF v_payload ->> 'accessScope' = 'student' THEN
    SELECT COALESCE(array_agg(team_id), ARRAY[]::text[])
    INTO v_team_ids
    FROM pg_catalog.jsonb_array_elements_text(
      CASE
        WHEN pg_catalog.jsonb_typeof(v_payload -> 'studentTeamIds') = 'array'
          THEN v_payload -> 'studentTeamIds'
        ELSE '[]'::jsonb
      END
    ) AS team(team_id);
  ELSE
    RETURN v_payload;
  END IF;

  SELECT COALESCE(pg_catalog.jsonb_agg(
    pg_catalog.jsonb_build_object(
      'id', game.value -> 'id',
      'teamId', game.value -> 'teamId',
      'busTime', game.value -> 'busTime',
      'busNum', game.value -> 'busNum'
    )
  ), '[]'::jsonb)
  INTO v_private_games
  FROM public.csw_forces_state AS state_row
  CROSS JOIN LATERAL pg_catalog.jsonb_array_elements(
    CASE
      WHEN pg_catalog.jsonb_typeof(state_row.payload -> 'games') = 'array'
        THEN state_row.payload -> 'games'
      ELSE '[]'::jsonb
    END
  ) AS game(value)
  WHERE state_row.id = 'primary'
    AND game.value ->> 'teamId' = ANY(v_team_ids);

  RETURN v_payload || pg_catalog.jsonb_build_object('privateGames', v_private_games);
END;
$function$;

REVOKE ALL ON FUNCTION public.get_csw_forces_state()
FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.get_csw_forces_state() TO authenticated;

CREATE OR REPLACE FUNCTION public.close_attendance_session(p_session_id uuid)
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $function$
DECLARE
  v_session public.csw_attendance_sessions%ROWTYPE;
BEGIN
  SELECT * INTO v_session
  FROM public.csw_attendance_sessions
  WHERE id = p_session_id
  FOR UPDATE;
  IF NOT FOUND THEN
    RETURN false;
  END IF;
  IF NOT (public.is_csw_ad_user()
          OR public.can_manage_csw_team(v_session.team_id)
          OR public.csw_has_feature_access('attendance_mode', v_session.team_id) <> '') THEN
    RAISE EXCEPTION 'You can only close attendance for your assigned sports.' USING ERRCODE = '42501';
  END IF;
  IF v_session.practice_id IS NOT NULL
     AND v_session.closed_at IS NULL
     AND (public.is_csw_ad_user()
          OR public.can_manage_csw_team(v_session.team_id)
          OR public.csw_has_feature_access('attendance_mode', v_session.team_id) = 'full') THEN
    PERFORM public.apply_attendance_session(v_session.id);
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

CREATE OR REPLACE FUNCTION public.save_csw_team_roster(
  p_team_id text,
  p_roster jsonb,
  p_roster_groups jsonb,
  p_expected_version bigint
)
RETURNS bigint
LANGUAGE plpgsql
VOLATILE
SECURITY DEFINER
SET search_path = ''
AS $function$
DECLARE
  v_payload jsonb;
  v_team_index integer;
  v_existing_roster jsonb;
  v_groups jsonb := '[]'::jsonb;
  v_roster jsonb := '[]'::jsonb;
  v_group_ids text[] := ARRAY[]::text[];
  v_group_names text[] := ARRAY[]::text[];
  v_emails text[] := ARRAY[]::text[];
  v_item jsonb;
  v_id text;
  v_name text;
  v_email text;
  v_group_id text;
  v_entry jsonb;
  v_existing jsonb;
  v_updated bigint;
  v_version bigint;
BEGIN
  IF NULLIF(p_team_id, '') IS NULL OR NOT public.can_manage_staff_student_notes(p_team_id) THEN
    RAISE EXCEPTION 'You are not authorized to update this roster' USING ERRCODE = '42501';
  END IF;

  IF pg_catalog.jsonb_typeof(p_roster) IS DISTINCT FROM 'array'
     OR pg_catalog.jsonb_typeof(p_roster_groups) IS DISTINCT FROM 'array' THEN
    RAISE EXCEPTION 'Roster and roster tabs must be arrays' USING ERRCODE = '22023';
  END IF;
  IF pg_catalog.jsonb_array_length(p_roster_groups) > 20 THEN
    RAISE EXCEPTION 'A sport can have up to 20 roster tabs' USING ERRCODE = '22023';
  END IF;
  IF pg_catalog.jsonb_array_length(p_roster) > 300 THEN
    RAISE EXCEPTION 'A roster can have up to 300 athletes' USING ERRCODE = '22023';
  END IF;

  FOR v_item IN SELECT value FROM pg_catalog.jsonb_array_elements(p_roster_groups) LOOP
    v_id := CASE WHEN pg_catalog.jsonb_typeof(v_item -> 'id') = 'string' THEN v_item ->> 'id' END;
    v_name := CASE WHEN pg_catalog.jsonb_typeof(v_item -> 'name') = 'string'
      THEN pg_catalog.btrim(pg_catalog.regexp_replace(v_item ->> 'name', '\s+', ' ', 'g')) END;
    IF pg_catalog.jsonb_typeof(v_item) <> 'object'
       OR NULLIF(v_id, '') IS NULL OR pg_catalog.char_length(v_id) > 64
       OR NULLIF(v_name, '') IS NULL OR pg_catalog.char_length(v_name) > 40
       OR pg_catalog.lower(v_name) IN ('all', 'unassigned')
       OR v_id = ANY(v_group_ids)
       OR pg_catalog.lower(v_name) = ANY(v_group_names) THEN
      RAISE EXCEPTION 'Invalid or duplicate roster tab' USING ERRCODE = '22023';
    END IF;
    v_group_ids := v_group_ids || v_id;
    v_group_names := v_group_names || pg_catalog.lower(v_name);
    v_groups := v_groups || pg_catalog.jsonb_build_array(pg_catalog.jsonb_build_object('id', v_id, 'name', v_name));
  END LOOP;

  SELECT payload INTO v_payload
  FROM public.csw_forces_state
  WHERE id = 'primary'
  FOR UPDATE;

  SELECT team.ordinality - 1, team.value -> 'roster',
    CASE WHEN pg_catalog.jsonb_typeof(team.value -> 'rosterVersion') = 'number'
      THEN (team.value ->> 'rosterVersion')::bigint ELSE 0 END
  INTO v_team_index, v_existing_roster, v_version
  FROM pg_catalog.jsonb_array_elements(
    CASE WHEN pg_catalog.jsonb_typeof(v_payload -> 'teams') = 'array' THEN v_payload -> 'teams' ELSE '[]'::jsonb END
  ) WITH ORDINALITY AS team(value, ordinality)
  WHERE team.value ->> 'id' = p_team_id
  LIMIT 1;

  IF v_team_index IS NULL THEN
    RAISE EXCEPTION 'Team not found' USING ERRCODE = 'P0002';
  END IF;
  IF p_expected_version IS DISTINCT FROM v_version THEN
    RAISE EXCEPTION 'This roster was changed by someone else; reload and try again' USING ERRCODE = '40001';
  END IF;

  FOR v_item IN SELECT value FROM pg_catalog.jsonb_array_elements(p_roster) LOOP
    v_email := CASE WHEN pg_catalog.jsonb_typeof(v_item -> 'email') = 'string'
      THEN pg_catalog.lower(pg_catalog.btrim(v_item ->> 'email')) END;
    IF pg_catalog.jsonb_typeof(v_item) <> 'object'
       OR v_email IS NULL OR pg_catalog.char_length(v_email) > 320
       OR pg_catalog.strpos(v_email, '@') <= 1
       OR v_email = ANY(v_emails)
       OR EXISTS (
         SELECT 1
         FROM pg_catalog.unnest(ARRAY['name', 'grade', 'number', 'position', 'title']) AS field(key)
         WHERE v_item ? field.key
           AND (pg_catalog.jsonb_typeof(v_item -> field.key) NOT IN ('string', 'number', 'null')
                OR pg_catalog.char_length(v_item ->> field.key) > 200)
       ) THEN
      RAISE EXCEPTION 'Invalid or duplicate roster athlete' USING ERRCODE = '22023';
    END IF;
    v_emails := v_emails || v_email;

    -- Coaches only see the projected fields, so keep any other stored fields.
    SELECT player.value INTO v_existing
    FROM pg_catalog.jsonb_array_elements(
      CASE WHEN pg_catalog.jsonb_typeof(v_existing_roster) = 'array' THEN v_existing_roster ELSE '[]'::jsonb END
    ) AS player(value)
    WHERE pg_catalog.jsonb_typeof(player.value) = 'object'
      AND pg_catalog.lower(pg_catalog.btrim(player.value ->> 'email')) = v_email
    LIMIT 1;

    v_group_id := CASE WHEN pg_catalog.jsonb_typeof(v_item -> 'groupId') = 'string' THEN v_item ->> 'groupId' END;
    v_entry := (COALESCE(v_existing, '{}'::jsonb) - 'groupId')
      || pg_catalog.jsonb_strip_nulls(pg_catalog.jsonb_build_object(
        'name', v_item -> 'name',
        'grade', v_item -> 'grade',
        'number', v_item -> 'number',
        'position', v_item -> 'position',
        'title', v_item -> 'title'
      ))
      || pg_catalog.jsonb_build_object('email', v_item -> 'email');
    IF v_group_id = ANY(v_group_ids) THEN
      v_entry := v_entry || pg_catalog.jsonb_build_object('groupId', v_group_id);
    END IF;
    v_roster := v_roster || pg_catalog.jsonb_build_array(v_entry);
    v_existing := NULL;
  END LOOP;

  v_updated := (EXTRACT(EPOCH FROM pg_catalog.clock_timestamp()) * 1000)::bigint;
  v_payload := pg_catalog.jsonb_set(
    v_payload,
    ARRAY['teams', v_team_index::text],
    (v_payload -> 'teams' -> v_team_index) || pg_catalog.jsonb_build_object('roster', v_roster, 'rosterGroups', v_groups)
  ) || pg_catalog.jsonb_build_object('lastUpdated', v_updated);

  UPDATE public.csw_forces_state
  SET payload = v_payload, updated_at = pg_catalog.now()
  WHERE id = 'primary'
  RETURNING CASE WHEN pg_catalog.jsonb_typeof(payload -> 'teams' -> v_team_index -> 'rosterVersion') = 'number'
    THEN (payload -> 'teams' -> v_team_index ->> 'rosterVersion')::bigint ELSE 0 END
  INTO v_version;

  RETURN v_version;
END;
$function$;

REVOKE ALL ON FUNCTION public.save_csw_team_roster(text, jsonb, jsonb, bigint)
FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.save_csw_team_roster(text, jsonb, jsonb, bigint) TO authenticated;

-- ---------- Enforce limited-access review on direct writes ----------
DROP POLICY IF EXISTS "Assigned staff manage games" ON public.csw_games;
DROP POLICY IF EXISTS "Assigned staff read games" ON public.csw_games;
CREATE POLICY "Assigned staff read games"
ON public.csw_games FOR SELECT TO authenticated
USING (public.can_manage_csw_team(team_id));
CREATE POLICY "Assigned staff manage games"
ON public.csw_games FOR ALL TO authenticated
USING (
  public.can_manage_csw_team(team_id)
  AND public.csw_has_feature_access('game_scores', team_id) <> 'limited'
)
WITH CHECK (
  public.can_manage_csw_team(team_id)
  AND public.csw_has_feature_access('game_scores', team_id) <> 'limited'
);

DROP POLICY IF EXISTS "Staff review photo submissions" ON public.csw_photo_submissions;
CREATE POLICY "Staff review photo submissions"
ON public.csw_photo_submissions FOR UPDATE TO authenticated
USING (
  (public.is_csw_ad_user() OR public.can_manage_csw_team(team_id))
  AND public.csw_has_feature_access('photos_review', team_id) <> 'limited'
)
WITH CHECK (
  (public.is_csw_ad_user() OR public.can_manage_csw_team(team_id))
  AND public.csw_has_feature_access('photos_review', team_id) <> 'limited'
);

DROP POLICY IF EXISTS "Staff delete photo submissions" ON public.csw_photo_submissions;
CREATE POLICY "Staff delete photo submissions"
ON public.csw_photo_submissions FOR DELETE TO authenticated
USING (
  (public.is_csw_ad_user() OR public.can_manage_csw_team(team_id))
  AND public.csw_has_feature_access('photos_review', team_id) <> 'limited'
);

DROP POLICY IF EXISTS "Staff update team form submissions" ON public.csw_team_form_submissions;
CREATE POLICY "Staff update team form submissions"
ON public.csw_team_form_submissions FOR UPDATE TO authenticated
USING (
  (public.is_csw_ad_user() OR public.can_manage_csw_team(team_id))
  AND public.csw_has_feature_access('forms_review', team_id) <> 'limited'
)
WITH CHECK (
  (public.is_csw_ad_user() OR public.can_manage_csw_team(team_id))
  AND public.csw_has_feature_access('forms_review', team_id) <> 'limited'
);

DROP POLICY IF EXISTS "Staff delete team form submissions" ON public.csw_team_form_submissions;
CREATE POLICY "Staff delete team form submissions"
ON public.csw_team_form_submissions FOR DELETE TO authenticated
USING (
  (public.is_csw_ad_user() OR public.can_manage_csw_team(team_id))
  AND public.csw_has_feature_access('forms_review', team_id) <> 'limited'
);

DROP POLICY IF EXISTS "Assigned staff read practice attendance" ON public.csw_practice_attendance;
DROP POLICY IF EXISTS "Assigned staff manage practice attendance" ON public.csw_practice_attendance;
CREATE POLICY "Assigned staff read practice attendance"
ON public.csw_practice_attendance FOR SELECT TO authenticated
USING (public.can_manage_staff_student_notes(team_id));
CREATE POLICY "Assigned staff manage practice attendance"
ON public.csw_practice_attendance FOR ALL TO authenticated
USING (
  public.can_manage_staff_student_notes(team_id)
  AND public.csw_has_feature_access('attendance_mode', team_id) <> 'limited'
)
WITH CHECK (
  public.can_manage_staff_student_notes(team_id)
  AND public.csw_has_feature_access('attendance_mode', team_id) <> 'limited'
  AND (updated_by IS NULL OR updated_by = (SELECT auth.uid()))
);

NOTIFY pgrst, 'reload schema';
