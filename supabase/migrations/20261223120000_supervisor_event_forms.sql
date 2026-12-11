-- Link supervision assignments to scheduled events, make certificates optional,
-- and add AD-created supervisor intake forms.

ALTER TABLE public.csw_supervisor_assignments
  ADD COLUMN IF NOT EXISTS event_type text,
  ADD COLUMN IF NOT EXISTS event_id text;

CREATE INDEX IF NOT EXISTS idx_csw_supervisor_assignments_event
ON public.csw_supervisor_assignments (event_type, event_id, ends_at);

DROP FUNCTION IF EXISTS public.create_csw_supervisor_assignment(uuid, text, text, text[], timestamp with time zone, timestamp with time zone, text);

CREATE OR REPLACE FUNCTION public.create_csw_supervisor_assignment(
  p_user_id uuid,
  p_title text,
  p_team_id text,
  p_features text[],
  p_starts_at timestamp with time zone,
  p_ends_at timestamp with time zone,
  p_notes text DEFAULT '',
  p_event_type text DEFAULT NULL,
  p_event_id text DEFAULT NULL
)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $function$
DECLARE
  v_uid uuid := auth.uid();
  v_assignment_id uuid;
  v_feature text;
  v_team_id text := NULLIF(pg_catalog.btrim(COALESCE(p_team_id, '')), '');
  v_event_type text := NULLIF(pg_catalog.lower(pg_catalog.btrim(COALESCE(p_event_type, ''))), '');
  v_event_id text := NULLIF(pg_catalog.btrim(COALESCE(p_event_id, '')), '');
BEGIN
  IF NOT public.is_csw_ad_user() THEN
    RAISE EXCEPTION 'Only an Athletic Director can assign supervision.' USING ERRCODE = '42501';
  END IF;
  IF p_user_id IS NULL OR pg_catalog.btrim(COALESCE(p_title, '')) = '' THEN
    RAISE EXCEPTION 'Choose a person and a supervision title.' USING ERRCODE = '22023';
  END IF;
  IF p_features IS NULL OR cardinality(p_features) = 0 THEN
    RAISE EXCEPTION 'Choose at least one supervised feature.' USING ERRCODE = '22023';
  END IF;
  IF p_starts_at IS NULL OR p_ends_at IS NULL OR p_ends_at <= p_starts_at THEN
    RAISE EXCEPTION 'The supervision end time must be after the start time.' USING ERRCODE = '22023';
  END IF;
  IF v_event_type IS NOT NULL AND v_event_type NOT IN ('practice', 'game', 'contest') THEN
    RAISE EXCEPTION 'Choose a valid event type.' USING ERRCODE = '22023';
  END IF;
  IF (v_event_type IS NULL) <> (v_event_id IS NULL) THEN
    RAISE EXCEPTION 'Both the event type and event ID are required to link an assignment.' USING ERRCODE = '22023';
  END IF;

  FOREACH v_feature IN ARRAY p_features LOOP
    IF NOT (v_feature = ANY(public.csw_grantable_features())) THEN
      RAISE EXCEPTION 'One of the selected features cannot be delegated.' USING ERRCODE = '42501';
    END IF;
  END LOOP;

  INSERT INTO public.csw_supervisor_assignments (
    user_id, title, team_id, features, starts_at, ends_at, status, notes,
    event_type, event_id, created_by
  ) VALUES (
    p_user_id, left(pg_catalog.btrim(p_title), 160), v_team_id, p_features,
    p_starts_at, p_ends_at, 'active', left(COALESCE(p_notes, ''), 2000),
    v_event_type, left(v_event_id, 100), v_uid
  )
  RETURNING id INTO v_assignment_id;

  FOREACH v_feature IN ARRAY p_features LOOP
    INSERT INTO public.csw_feature_access (
      user_id, feature_key, access_level, team_id, granted_by,
      expires_at, supervisor_assignment_id, updated_at
    ) VALUES (
      p_user_id, v_feature, 'full', v_team_id, v_uid,
      p_ends_at, v_assignment_id, now()
    )
    ON CONFLICT (user_id, feature_key, team_id)
    DO UPDATE SET access_level = 'full',
                  granted_by = EXCLUDED.granted_by,
                  expires_at = EXCLUDED.expires_at,
                  supervisor_assignment_id = EXCLUDED.supervisor_assignment_id,
                  updated_at = now();
  END LOOP;

  RETURN v_assignment_id;
END;
$function$;

REVOKE ALL ON FUNCTION public.create_csw_supervisor_assignment(uuid, text, text, text[], timestamp with time zone, timestamp with time zone, text, text, text)
FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.create_csw_supervisor_assignment(uuid, text, text, text[], timestamp with time zone, timestamp with time zone, text, text, text)
TO authenticated;

CREATE OR REPLACE FUNCTION public.get_csw_supervisor_assignments()
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $function$
BEGIN
  IF NOT public.is_csw_ad_user() THEN
    RAISE EXCEPTION 'Only an Athletic Director can view supervision assignments.' USING ERRCODE = '42501';
  END IF;

  RETURN COALESCE((
    SELECT pg_catalog.jsonb_agg(pg_catalog.jsonb_build_object(
      'id', assignment.id,
      'userId', assignment.user_id,
      'name', COALESCE(profile.full_name, parent.full_name, assignment.user_id::text),
      'email', COALESCE(profile.email, parent.email, ''),
      'title', assignment.title,
      'teamId', assignment.team_id,
      'features', assignment.features,
      'startsAt', assignment.starts_at,
      'endsAt', assignment.ends_at,
      'eventType', assignment.event_type,
      'eventId', assignment.event_id,
      'status', CASE
        WHEN assignment.status = 'active' AND assignment.ends_at <= now() THEN 'completed'
        ELSE assignment.status
      END,
      'isActive', assignment.status = 'active' AND now() >= assignment.starts_at AND now() < assignment.ends_at,
      'notes', assignment.notes
    ) ORDER BY assignment.starts_at DESC)
    FROM public.csw_supervisor_assignments AS assignment
    LEFT JOIN public.csw_profiles AS profile ON profile.id = assignment.user_id
    LEFT JOIN public.csw_parent_profiles AS parent ON parent.id = assignment.user_id
  ), '[]'::jsonb);
END;
$function$;

REVOKE ALL ON FUNCTION public.get_csw_supervisor_assignments()
FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.get_csw_supervisor_assignments()
TO authenticated;

CREATE OR REPLACE FUNCTION public.get_my_csw_supervisor_workspace()
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $function$
DECLARE
  v_uid uuid := auth.uid();
  v_verification jsonb;
  v_assignments jsonb;
BEGIN
  IF v_uid IS NULL THEN
    RETURN '{}'::jsonb;
  END IF;

  SELECT pg_catalog.jsonb_build_object(
    'status', status,
    'documentName', document_name,
    'documentType', document_type,
    'issuedOn', issued_on,
    'expiresOn', expires_on,
    'submittedAt', submitted_at,
    'reviewedAt', reviewed_at,
    'reviewNotes', review_notes
  ) INTO v_verification
  FROM public.csw_supervisor_verifications
  WHERE user_id = v_uid;

  SELECT COALESCE(pg_catalog.jsonb_agg(
    pg_catalog.jsonb_build_object(
      'id', assignment.id,
      'title', assignment.title,
      'teamId', assignment.team_id,
      'features', assignment.features,
      'startsAt', assignment.starts_at,
      'endsAt', assignment.ends_at,
      'eventType', assignment.event_type,
      'eventId', assignment.event_id,
      'status', CASE
        WHEN assignment.status = 'active' AND assignment.ends_at <= now() THEN 'completed'
        ELSE assignment.status
      END,
      'isActive', assignment.status = 'active' AND now() >= assignment.starts_at AND now() < assignment.ends_at,
      'isUpcoming', assignment.status = 'active' AND now() < assignment.starts_at,
      'notes', assignment.notes
    ) ORDER BY assignment.starts_at DESC
  ), '[]'::jsonb) INTO v_assignments
  FROM public.csw_supervisor_assignments AS assignment
  WHERE assignment.user_id = v_uid;

  RETURN pg_catalog.jsonb_build_object(
    'userId', v_uid,
    'verification', COALESCE(v_verification, pg_catalog.jsonb_build_object('status', 'not_submitted')),
    'assignments', v_assignments,
    'activeCount', (
      SELECT count(*) FROM public.csw_supervisor_assignments
      WHERE user_id = v_uid AND status = 'active'
        AND now() >= starts_at AND now() < ends_at
    )
  );
END;
$function$;

REVOKE ALL ON FUNCTION public.get_my_csw_supervisor_workspace()
FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.get_my_csw_supervisor_workspace()
TO authenticated;

CREATE OR REPLACE FUNCTION public.review_csw_supervisor_verification(
  p_user_id uuid,
  p_status text,
  p_notes text DEFAULT ''
)
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $function$
DECLARE
  v_status text := lower(pg_catalog.btrim(COALESCE(p_status, '')));
BEGIN
  IF NOT public.is_csw_ad_user() THEN
    RAISE EXCEPTION 'Only an Athletic Director can review supervisor verification.' USING ERRCODE = '42501';
  END IF;
  IF p_user_id IS NULL OR v_status NOT IN ('verified', 'rejected') THEN
    RAISE EXCEPTION 'Choose a person and a valid review decision.' USING ERRCODE = '22023';
  END IF;

  UPDATE public.csw_supervisor_verifications
  SET status = v_status,
      reviewed_by = auth.uid(),
      reviewed_at = now(),
      review_notes = left(COALESCE(p_notes, ''), 2000),
      updated_at = now()
  WHERE user_id = p_user_id;

  RETURN true;
END;
$function$;

REVOKE ALL ON FUNCTION public.review_csw_supervisor_verification(uuid, text, text)
FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.review_csw_supervisor_verification(uuid, text, text)
TO authenticated;

CREATE TABLE IF NOT EXISTS public.csw_supervisor_forms (
  id uuid PRIMARY KEY DEFAULT extensions.gen_random_uuid(),
  title text NOT NULL CHECK (char_length(title) BETWEEN 1 AND 160),
  description text NOT NULL DEFAULT '' CHECK (char_length(description) <= 2000),
  questions jsonb NOT NULL DEFAULT '[]'::jsonb CHECK (jsonb_typeof(questions) = 'array'),
  active boolean NOT NULL DEFAULT true,
  created_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  created_at timestamp with time zone NOT NULL DEFAULT now(),
  updated_at timestamp with time zone NOT NULL DEFAULT now()
);

ALTER TABLE public.csw_supervisor_forms ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.csw_supervisor_forms FORCE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.csw_supervisor_forms FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.csw_supervisor_forms TO authenticated;

DROP POLICY IF EXISTS "ADs manage supervisor forms" ON public.csw_supervisor_forms;
CREATE POLICY "ADs manage supervisor forms"
ON public.csw_supervisor_forms FOR ALL TO authenticated
USING (public.is_csw_ad_user())
WITH CHECK (public.is_csw_ad_user());

DROP POLICY IF EXISTS "Signed-in users read active supervisor forms" ON public.csw_supervisor_forms;
CREATE POLICY "Signed-in users read active supervisor forms"
ON public.csw_supervisor_forms FOR SELECT TO authenticated
USING (active = true OR public.is_csw_ad_user());

CREATE TABLE IF NOT EXISTS public.csw_supervisor_form_responses (
  id uuid PRIMARY KEY DEFAULT extensions.gen_random_uuid(),
  form_id uuid NOT NULL REFERENCES public.csw_supervisor_forms(id) ON DELETE CASCADE,
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  answers jsonb NOT NULL DEFAULT '{}'::jsonb CHECK (jsonb_typeof(answers) = 'object'),
  submitted_at timestamp with time zone NOT NULL DEFAULT now(),
  updated_at timestamp with time zone NOT NULL DEFAULT now(),
  UNIQUE (form_id, user_id)
);

CREATE INDEX IF NOT EXISTS idx_csw_supervisor_form_responses_form
ON public.csw_supervisor_form_responses (form_id, updated_at DESC);

ALTER TABLE public.csw_supervisor_form_responses ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.csw_supervisor_form_responses FORCE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.csw_supervisor_form_responses FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.csw_supervisor_form_responses TO authenticated;

DROP POLICY IF EXISTS "ADs manage supervisor form responses" ON public.csw_supervisor_form_responses;
CREATE POLICY "ADs manage supervisor form responses"
ON public.csw_supervisor_form_responses FOR ALL TO authenticated
USING (public.is_csw_ad_user())
WITH CHECK (public.is_csw_ad_user());

DROP POLICY IF EXISTS "Supervisors manage own intake response" ON public.csw_supervisor_form_responses;
CREATE POLICY "Supervisors manage own intake response"
ON public.csw_supervisor_form_responses FOR ALL TO authenticated
USING (user_id = auth.uid())
WITH CHECK (user_id = auth.uid());

NOTIFY pgrst, 'reload schema';
