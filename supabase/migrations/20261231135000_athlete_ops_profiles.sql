-- Athlete operations: profiles/portfolios with AD-controlled permissions,
-- sponsorship CRM, uniform issuance, return-to-play workflow, and a public
-- live-event log for game-day pages.
--
-- This migration is additive and idempotent. It does not remove or rewrite
-- existing eligibility, injury, equipment, or match-day records.

-- ---------------------------------------------------------------------------
-- AD-controlled athlete self-service settings
-- ---------------------------------------------------------------------------
ALTER TABLE public.csw_school_settings
  ADD COLUMN IF NOT EXISTS student_profile_updates_enabled boolean NOT NULL DEFAULT true,
  ADD COLUMN IF NOT EXISTS student_portfolio_updates_enabled boolean NOT NULL DEFAULT true,
  ADD COLUMN IF NOT EXISTS student_profile_requires_approval boolean NOT NULL DEFAULT true,
  ADD COLUMN IF NOT EXISTS student_portfolio_public_default boolean NOT NULL DEFAULT false;

-- ---------------------------------------------------------------------------
-- Athlete profiles and portfolios
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.csw_athlete_profiles (
  id uuid PRIMARY KEY DEFAULT extensions.gen_random_uuid(),
  student_email text NOT NULL UNIQUE CHECK (char_length(student_email) BETWEEN 3 AND 320),
  student_name text NOT NULL DEFAULT '' CHECK (char_length(student_name) <= 200),
  grade text NOT NULL DEFAULT '' CHECK (char_length(grade) <= 40),
  bio text NOT NULL DEFAULT '' CHECK (char_length(bio) <= 4000),
  achievements text NOT NULL DEFAULT '' CHECK (char_length(achievements) <= 8000),
  sports text[] NOT NULL DEFAULT ARRAY[]::text[],
  photo_url text NOT NULL DEFAULT '' CHECK (char_length(photo_url) <= 2000),
  portfolio jsonb NOT NULL DEFAULT '{}'::jsonb CHECK (jsonb_typeof(portfolio) = 'object'),
  visibility text NOT NULL DEFAULT 'staff' CHECK (visibility IN ('staff', 'public')),
  updated_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  updated_at timestamp with time zone NOT NULL DEFAULT now(),
  created_at timestamp with time zone NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_csw_athlete_profiles_email
ON public.csw_athlete_profiles (lower(student_email));

CREATE INDEX IF NOT EXISTS idx_csw_athlete_profiles_public
ON public.csw_athlete_profiles (visibility, updated_at DESC);

ALTER TABLE public.csw_athlete_profiles ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.csw_athlete_profiles FORCE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.csw_athlete_profiles FROM PUBLIC, anon, authenticated;
GRANT SELECT (id, student_email, student_name, grade, bio, achievements, sports, photo_url, portfolio, visibility, updated_at)
  ON TABLE public.csw_athlete_profiles TO anon;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.csw_athlete_profiles TO authenticated;

DROP POLICY IF EXISTS "Public reads public athlete profiles" ON public.csw_athlete_profiles;
CREATE POLICY "Public reads public athlete profiles"
ON public.csw_athlete_profiles FOR SELECT TO anon, authenticated
USING (visibility = 'public');

DROP POLICY IF EXISTS "Staff read athlete profiles" ON public.csw_athlete_profiles;
CREATE POLICY "Staff read athlete profiles"
ON public.csw_athlete_profiles FOR SELECT TO authenticated
USING (
  public.is_csw_ad_user()
  OR public.is_csw_nurse_user()
  OR lower(student_email) = lower(COALESCE(auth.jwt() ->> 'email', ''))
  OR public.is_csw_parent_for_student(student_email)
  OR EXISTS (
    SELECT 1
    FROM public.csw_athlete_eligibility AS eligibility
    WHERE lower(eligibility.student_email) = lower(csw_athlete_profiles.student_email)
      AND public.csw_can_manage_any_team(eligibility.team_ids)
  )
);

DROP POLICY IF EXISTS "ADs manage athlete profiles" ON public.csw_athlete_profiles;
CREATE POLICY "ADs manage athlete profiles"
ON public.csw_athlete_profiles FOR ALL TO authenticated
USING (public.is_csw_ad_user())
WITH CHECK (public.is_csw_ad_user());

CREATE TABLE IF NOT EXISTS public.csw_athlete_profile_requests (
  id uuid PRIMARY KEY DEFAULT extensions.gen_random_uuid(),
  student_email text NOT NULL CHECK (char_length(student_email) BETWEEN 3 AND 320),
  requested_by uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  payload jsonb NOT NULL DEFAULT '{}'::jsonb CHECK (jsonb_typeof(payload) = 'object'),
  status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'approved', 'rejected')),
  review_note text NOT NULL DEFAULT '' CHECK (char_length(review_note) <= 2000),
  reviewed_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  reviewed_at timestamp with time zone,
  created_at timestamp with time zone NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_csw_athlete_profile_requests_status
ON public.csw_athlete_profile_requests (status, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_csw_athlete_profile_requests_student
ON public.csw_athlete_profile_requests (lower(student_email), created_at DESC);

ALTER TABLE public.csw_athlete_profile_requests ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.csw_athlete_profile_requests FORCE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.csw_athlete_profile_requests FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.csw_athlete_profile_requests TO authenticated;

DROP POLICY IF EXISTS "ADs manage athlete profile requests" ON public.csw_athlete_profile_requests;
CREATE POLICY "ADs manage athlete profile requests"
ON public.csw_athlete_profile_requests FOR ALL TO authenticated
USING (public.is_csw_ad_user())
WITH CHECK (public.is_csw_ad_user());

DROP POLICY IF EXISTS "Athletes read own profile requests" ON public.csw_athlete_profile_requests;
CREATE POLICY "Athletes read own profile requests"
ON public.csw_athlete_profile_requests FOR SELECT TO authenticated
USING (
  requested_by = (SELECT auth.uid())
  OR lower(student_email) = lower(COALESCE(auth.jwt() ->> 'email', ''))
  OR public.is_csw_parent_for_student(student_email)
);

CREATE OR REPLACE FUNCTION public.csw_apply_athlete_profile_payload(
  p_student_email text,
  p_payload jsonb,
  p_updated_by uuid
)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $function$
DECLARE
  v_email text := lower(btrim(COALESCE(p_student_email, '')));
  v_payload jsonb := CASE WHEN jsonb_typeof(COALESCE(p_payload, '{}'::jsonb)) = 'object'
    THEN COALESCE(p_payload, '{}'::jsonb) ELSE '{}'::jsonb END;
  v_name text;
  v_grade text;
  v_bio text;
  v_achievements text;
  v_photo text;
  v_visibility text;
  v_sports text[];
  v_portfolio jsonb;
BEGIN
  IF v_email = '' THEN
    RAISE EXCEPTION 'A student email is required.' USING ERRCODE = '22023';
  END IF;

  SELECT COALESCE(NULLIF(profile.full_name, ''), ''), COALESCE(profile.grade, '')
  INTO v_name, v_grade
  FROM public.csw_profiles AS profile
  WHERE lower(profile.email) = v_email
  LIMIT 1;

  v_name := left(COALESCE(NULLIF(btrim(COALESCE(v_payload ->> 'student_name', '')), ''), v_name, ''), 200);
  v_grade := left(COALESCE(NULLIF(btrim(COALESCE(v_payload ->> 'grade', '')), ''), v_grade, ''), 40);
  v_bio := left(COALESCE(v_payload ->> 'bio', ''), 4000);
  v_achievements := left(COALESCE(v_payload ->> 'achievements', ''), 8000);
  v_photo := left(COALESCE(v_payload ->> 'photo_url', ''), 2000);
  v_visibility := CASE WHEN v_payload ->> 'visibility' = 'public' THEN 'public' ELSE 'staff' END;
  v_sports := CASE
    WHEN jsonb_typeof(v_payload -> 'sports') = 'array'
      THEN ARRAY(
        SELECT left(value, 120)
        FROM jsonb_array_elements_text(v_payload -> 'sports') AS value
        WHERE btrim(value) <> ''
        LIMIT 30
      )
    ELSE ARRAY[]::text[]
  END;
  v_portfolio := CASE
    WHEN jsonb_typeof(v_payload -> 'portfolio') = 'object'
      THEN v_payload -> 'portfolio'
    ELSE '{}'::jsonb
  END;

  INSERT INTO public.csw_athlete_profiles (
    student_email, student_name, grade, bio, achievements, sports, photo_url,
    portfolio, visibility, updated_by, updated_at
  ) VALUES (
    v_email, v_name, v_grade, v_bio, v_achievements, v_sports, v_photo,
    v_portfolio, v_visibility, p_updated_by, now()
  )
  ON CONFLICT (student_email) DO UPDATE SET
    student_name = EXCLUDED.student_name,
    grade = EXCLUDED.grade,
    bio = EXCLUDED.bio,
    achievements = EXCLUDED.achievements,
    sports = EXCLUDED.sports,
    photo_url = EXCLUDED.photo_url,
    portfolio = EXCLUDED.portfolio,
    visibility = EXCLUDED.visibility,
    updated_by = EXCLUDED.updated_by,
    updated_at = now();
END;
$function$;

REVOKE ALL ON FUNCTION public.csw_apply_athlete_profile_payload(text, jsonb, uuid)
FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION public.submit_csw_athlete_profile_change(
  p_student_email text,
  p_payload jsonb
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $function$
DECLARE
  v_email text := lower(btrim(COALESCE(p_student_email, '')));
  v_payload jsonb := CASE WHEN jsonb_typeof(COALESCE(p_payload, '{}'::jsonb)) = 'object'
    THEN COALESCE(p_payload, '{}'::jsonb) ELSE '{}'::jsonb END;
  v_is_ad boolean := public.is_csw_ad_user();
  v_is_self boolean;
  v_is_parent boolean;
  v_requires_approval boolean := true;
  v_profile_enabled boolean := true;
  v_portfolio_enabled boolean := true;
  v_photo_enabled boolean := true;
  v_request_id uuid;
  v_has_profile_fields boolean;
  v_has_portfolio_fields boolean;
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'Sign in to update an athlete profile.' USING ERRCODE = '42501';
  END IF;
  IF v_email = '' THEN
    RAISE EXCEPTION 'A student email is required.' USING ERRCODE = '22023';
  END IF;

  v_is_self := lower(COALESCE(auth.jwt() ->> 'email', '')) = v_email;
  v_is_parent := public.is_csw_parent_for_student(v_email);
  IF NOT (v_is_ad OR v_is_self OR v_is_parent) THEN
    RAISE EXCEPTION 'You can only update your own athlete profile or a linked child.' USING ERRCODE = '42501';
  END IF;

  SELECT
    COALESCE(student_profile_updates_enabled, true),
    COALESCE(student_portfolio_updates_enabled, true),
    COALESCE(student_profile_requires_approval, true),
    COALESCE(student_avatar_updates_enabled, true)
  INTO v_profile_enabled, v_portfolio_enabled, v_requires_approval, v_photo_enabled
  FROM public.csw_school_settings
  WHERE id = 'primary';

  v_has_profile_fields := v_payload ?| ARRAY['student_name', 'grade', 'bio', 'achievements', 'sports', 'visibility'];
  v_has_portfolio_fields := v_payload ? 'portfolio';
  IF NOT v_is_ad THEN
    IF (v_has_profile_fields OR v_payload ? 'photo_url') AND NOT v_profile_enabled THEN
      RAISE EXCEPTION 'Profile editing is currently disabled by the Athletic Director.' USING ERRCODE = '42501';
    END IF;
    IF v_has_portfolio_fields AND NOT v_portfolio_enabled THEN
      RAISE EXCEPTION 'Portfolio editing is currently disabled by the Athletic Director.' USING ERRCODE = '42501';
    END IF;
    IF v_payload ? 'photo_url' AND NOT v_photo_enabled THEN
      RAISE EXCEPTION 'Profile photo changes are currently disabled by the Athletic Director.' USING ERRCODE = '42501';
    END IF;
  END IF;

  IF v_is_ad OR NOT v_requires_approval THEN
    PERFORM public.csw_apply_athlete_profile_payload(v_email, v_payload, auth.uid());
    RETURN jsonb_build_object('status', 'applied');
  END IF;

  INSERT INTO public.csw_athlete_profile_requests (student_email, requested_by, payload)
  VALUES (v_email, auth.uid(), v_payload)
  RETURNING id INTO v_request_id;

  RETURN jsonb_build_object('status', 'pending', 'requestId', v_request_id);
END;
$function$;

REVOKE ALL ON FUNCTION public.submit_csw_athlete_profile_change(text, jsonb)
FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.submit_csw_athlete_profile_change(text, jsonb) TO authenticated;

CREATE OR REPLACE FUNCTION public.review_csw_athlete_profile_change(
  p_request_id uuid,
  p_status text,
  p_review_note text DEFAULT ''
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $function$
DECLARE
  v_request public.csw_athlete_profile_requests%ROWTYPE;
  v_status text := lower(btrim(COALESCE(p_status, '')));
BEGIN
  IF NOT public.is_csw_ad_user() THEN
    RAISE EXCEPTION 'Only an Athletic Director can review athlete profile changes.' USING ERRCODE = '42501';
  END IF;
  IF v_status NOT IN ('approved', 'rejected') THEN
    RAISE EXCEPTION 'Review status must be approved or rejected.' USING ERRCODE = '22023';
  END IF;

  SELECT * INTO v_request
  FROM public.csw_athlete_profile_requests
  WHERE id = p_request_id
  FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Profile request not found.' USING ERRCODE = 'P0002';
  END IF;
  IF v_request.status <> 'pending' THEN
    RAISE EXCEPTION 'This profile request has already been reviewed.' USING ERRCODE = 'P0001';
  END IF;

  IF v_status = 'approved' THEN
    PERFORM public.csw_apply_athlete_profile_payload(v_request.student_email, v_request.payload, auth.uid());
  END IF;

  UPDATE public.csw_athlete_profile_requests
  SET status = v_status,
      review_note = left(COALESCE(p_review_note, ''), 2000),
      reviewed_by = auth.uid(),
      reviewed_at = now()
  WHERE id = p_request_id;

  RETURN jsonb_build_object('status', v_status, 'studentEmail', v_request.student_email);
END;
$function$;

REVOKE ALL ON FUNCTION public.review_csw_athlete_profile_change(uuid, text, text)
FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.review_csw_athlete_profile_change(uuid, text, text) TO authenticated;

-- ---------------------------------------------------------------------------
-- Sponsorship and booster CRM
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.csw_sponsors (
  id uuid PRIMARY KEY DEFAULT extensions.gen_random_uuid(),
  name text NOT NULL CHECK (char_length(name) BETWEEN 1 AND 200),
  contact_name text NOT NULL DEFAULT '' CHECK (char_length(contact_name) <= 200),
  email text NOT NULL DEFAULT '' CHECK (char_length(email) <= 320),
  phone text NOT NULL DEFAULT '' CHECK (char_length(phone) <= 100),
  package text NOT NULL DEFAULT '' CHECK (char_length(package) <= 120),
  amount_cents integer NOT NULL DEFAULT 0 CHECK (amount_cents >= 0),
  paid_cents integer NOT NULL DEFAULT 0 CHECK (paid_cents >= 0),
  status text NOT NULL DEFAULT 'prospect'
    CHECK (status IN ('prospect', 'active', 'renewal', 'lapsed', 'declined')),
  renewal_date date,
  recognition text NOT NULL DEFAULT '' CHECK (char_length(recognition) <= 1000),
  logo_url text NOT NULL DEFAULT '' CHECK (char_length(logo_url) <= 2000),
  link_url text NOT NULL DEFAULT '' CHECK (char_length(link_url) <= 2000),
  notes text NOT NULL DEFAULT '' CHECK (char_length(notes) <= 4000),
  created_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  created_at timestamp with time zone NOT NULL DEFAULT now(),
  updated_at timestamp with time zone NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_csw_sponsors_status_renewal
ON public.csw_sponsors (status, renewal_date);

ALTER TABLE public.csw_sponsors ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.csw_sponsors FORCE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.csw_sponsors FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.csw_sponsors TO authenticated;

DROP POLICY IF EXISTS "ADs manage sponsors" ON public.csw_sponsors;
CREATE POLICY "ADs manage sponsors"
ON public.csw_sponsors FOR ALL TO authenticated
USING (public.is_csw_ad_user())
WITH CHECK (public.is_csw_ad_user());

-- ---------------------------------------------------------------------------
-- Uniform and equipment issuance
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.csw_uniform_assignments (
  id uuid PRIMARY KEY DEFAULT extensions.gen_random_uuid(),
  team_id text NOT NULL CHECK (char_length(team_id) BETWEEN 1 AND 100),
  student_email text NOT NULL CHECK (char_length(student_email) BETWEEN 3 AND 320),
  student_name text NOT NULL DEFAULT '' CHECK (char_length(student_name) <= 200),
  item text NOT NULL CHECK (char_length(item) BETWEEN 1 AND 160),
  uniform_number text NOT NULL DEFAULT '' CHECK (char_length(uniform_number) <= 40),
  size text NOT NULL DEFAULT '' CHECK (char_length(size) <= 40),
  issued_at date NOT NULL DEFAULT CURRENT_DATE,
  due_at date,
  returned_at date,
  condition_out text NOT NULL DEFAULT '' CHECK (char_length(condition_out) <= 200),
  condition_in text NOT NULL DEFAULT '' CHECK (char_length(condition_in) <= 200),
  replacement_cost_cents integer NOT NULL DEFAULT 0 CHECK (replacement_cost_cents >= 0),
  status text NOT NULL DEFAULT 'issued'
    CHECK (status IN ('issued', 'returned', 'damaged', 'lost')),
  notes text NOT NULL DEFAULT '' CHECK (char_length(notes) <= 2000),
  created_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  created_at timestamp with time zone NOT NULL DEFAULT now(),
  updated_at timestamp with time zone NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_csw_uniform_assignments_team
ON public.csw_uniform_assignments (team_id, status, issued_at DESC);

CREATE INDEX IF NOT EXISTS idx_csw_uniform_assignments_student
ON public.csw_uniform_assignments (lower(student_email), issued_at DESC);

ALTER TABLE public.csw_uniform_assignments ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.csw_uniform_assignments FORCE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.csw_uniform_assignments FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.csw_uniform_assignments TO authenticated;

DROP POLICY IF EXISTS "Staff manage uniform assignments" ON public.csw_uniform_assignments;
CREATE POLICY "Staff manage uniform assignments"
ON public.csw_uniform_assignments FOR ALL TO authenticated
USING (public.is_csw_ad_user() OR public.csw_can_manage_any_team(ARRAY[team_id]))
WITH CHECK (public.is_csw_ad_user() OR public.csw_can_manage_any_team(ARRAY[team_id]));

DROP POLICY IF EXISTS "Athletes read own uniform assignments" ON public.csw_uniform_assignments;
CREATE POLICY "Athletes read own uniform assignments"
ON public.csw_uniform_assignments FOR SELECT TO authenticated
USING (
  lower(student_email) = lower(COALESCE(auth.jwt() ->> 'email', ''))
  OR public.is_csw_parent_for_student(student_email)
);

-- ---------------------------------------------------------------------------
-- Return-to-play workflow
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.csw_return_to_play_cases (
  id uuid PRIMARY KEY DEFAULT extensions.gen_random_uuid(),
  injury_id uuid REFERENCES public.csw_injury_reports(id) ON DELETE SET NULL,
  team_id text NOT NULL CHECK (char_length(team_id) BETWEEN 1 AND 100),
  student_email text NOT NULL CHECK (char_length(student_email) BETWEEN 3 AND 320),
  student_name text NOT NULL DEFAULT '' CHECK (char_length(student_name) <= 200),
  injury_date date NOT NULL DEFAULT CURRENT_DATE,
  stage integer NOT NULL DEFAULT 0 CHECK (stage BETWEEN 0 AND 5),
  doctor_clearance boolean NOT NULL DEFAULT false,
  doctor_name text NOT NULL DEFAULT '' CHECK (char_length(doctor_name) <= 200),
  clearance_date date,
  parent_signoff boolean NOT NULL DEFAULT false,
  parent_signoff_at timestamp with time zone,
  coach_ack boolean NOT NULL DEFAULT false,
  coach_ack_at timestamp with time zone,
  expected_return date,
  notes text NOT NULL DEFAULT '' CHECK (char_length(notes) <= 4000),
  status text NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'cleared', 'closed')),
  created_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  created_at timestamp with time zone NOT NULL DEFAULT now(),
  updated_at timestamp with time zone NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_csw_return_to_play_team
ON public.csw_return_to_play_cases (team_id, status, injury_date DESC);

CREATE INDEX IF NOT EXISTS idx_csw_return_to_play_student
ON public.csw_return_to_play_cases (lower(student_email), created_at DESC);

ALTER TABLE public.csw_return_to_play_cases ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.csw_return_to_play_cases FORCE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.csw_return_to_play_cases FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.csw_return_to_play_cases TO authenticated;

DROP POLICY IF EXISTS "Staff manage return-to-play cases" ON public.csw_return_to_play_cases;
CREATE POLICY "Staff manage return-to-play cases"
ON public.csw_return_to_play_cases FOR ALL TO authenticated
USING (public.is_csw_ad_user() OR public.is_csw_nurse_user() OR public.csw_can_manage_any_team(ARRAY[team_id]))
WITH CHECK (public.is_csw_ad_user() OR public.is_csw_nurse_user() OR public.csw_can_manage_any_team(ARRAY[team_id]));

DROP POLICY IF EXISTS "Athletes read own return-to-play cases" ON public.csw_return_to_play_cases;
CREATE POLICY "Athletes read own return-to-play cases"
ON public.csw_return_to_play_cases FOR SELECT TO authenticated
USING (
  lower(student_email) = lower(COALESCE(auth.jwt() ->> 'email', ''))
  OR public.is_csw_parent_for_student(student_email)
);

CREATE OR REPLACE FUNCTION public.csw_advance_return_to_play(
  p_case_id uuid,
  p_stage integer,
  p_notes text DEFAULT ''
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $function$
DECLARE
  v_case public.csw_return_to_play_cases%ROWTYPE;
  v_stage integer := greatest(0, least(5, COALESCE(p_stage, 0)));
  v_status text;
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'Sign in to update a return-to-play case.' USING ERRCODE = '42501';
  END IF;

  SELECT * INTO v_case FROM public.csw_return_to_play_cases WHERE id = p_case_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Return-to-play case not found.' USING ERRCODE = 'P0002';
  END IF;
  IF NOT (public.is_csw_ad_user() OR public.is_csw_nurse_user() OR public.csw_can_manage_any_team(ARRAY[v_case.team_id])) THEN
    RAISE EXCEPTION 'You can only update return-to-play cases for your assigned sports.' USING ERRCODE = '42501';
  END IF;

  v_status := CASE WHEN v_stage >= 5 AND v_case.doctor_clearance AND v_case.parent_signoff AND v_case.coach_ack
    THEN 'cleared' ELSE 'active' END;

  UPDATE public.csw_return_to_play_cases
  SET stage = v_stage,
      notes = left(COALESCE(p_notes, notes, ''), 4000),
      status = v_status,
      updated_at = now()
  WHERE id = p_case_id;

  RETURN jsonb_build_object('stage', v_stage, 'status', v_status);
END;
$function$;

REVOKE ALL ON FUNCTION public.csw_advance_return_to_play(uuid, integer, text)
FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.csw_advance_return_to_play(uuid, integer, text) TO authenticated;

CREATE OR REPLACE FUNCTION public.csw_parent_sign_return_to_play(p_case_id uuid)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $function$
DECLARE
  v_case public.csw_return_to_play_cases%ROWTYPE;
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'Sign in to sign a return-to-play form.' USING ERRCODE = '42501';
  END IF;

  SELECT * INTO v_case FROM public.csw_return_to_play_cases WHERE id = p_case_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Return-to-play case not found.' USING ERRCODE = 'P0002';
  END IF;
  IF NOT (
    lower(v_case.student_email) = lower(COALESCE(auth.jwt() ->> 'email', ''))
    OR public.is_csw_parent_for_student(v_case.student_email)
  ) THEN
    RAISE EXCEPTION 'Only the athlete or a linked parent can sign this form.' USING ERRCODE = '42501';
  END IF;

  UPDATE public.csw_return_to_play_cases
  SET parent_signoff = true,
      parent_signoff_at = now(),
      status = CASE WHEN stage >= 5 AND doctor_clearance AND coach_ack THEN 'cleared' ELSE status END,
      updated_at = now()
  WHERE id = p_case_id;

  RETURN jsonb_build_object('signed', true);
END;
$function$;

REVOKE ALL ON FUNCTION public.csw_parent_sign_return_to_play(uuid)
FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.csw_parent_sign_return_to_play(uuid) TO authenticated;

CREATE OR REPLACE FUNCTION public.csw_coach_ack_return_to_play(p_case_id uuid)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $function$
DECLARE
  v_case public.csw_return_to_play_cases%ROWTYPE;
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'Sign in to acknowledge a return-to-play plan.' USING ERRCODE = '42501';
  END IF;

  SELECT * INTO v_case FROM public.csw_return_to_play_cases WHERE id = p_case_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Return-to-play case not found.' USING ERRCODE = 'P0002';
  END IF;
  IF NOT (public.is_csw_ad_user() OR public.is_csw_nurse_user() OR public.csw_can_manage_any_team(ARRAY[v_case.team_id])) THEN
    RAISE EXCEPTION 'You can only acknowledge return-to-play plans for your assigned sports.' USING ERRCODE = '42501';
  END IF;

  UPDATE public.csw_return_to_play_cases
  SET coach_ack = true,
      coach_ack_at = now(),
      status = CASE WHEN stage >= 5 AND doctor_clearance AND parent_signoff THEN 'cleared' ELSE status END,
      updated_at = now()
  WHERE id = p_case_id;

  RETURN jsonb_build_object('acknowledged', true);
END;
$function$;

REVOKE ALL ON FUNCTION public.csw_coach_ack_return_to_play(uuid)
FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.csw_coach_ack_return_to_play(uuid) TO authenticated;

-- ---------------------------------------------------------------------------
-- Public live-event log and richer match-day page
-- ---------------------------------------------------------------------------
ALTER TABLE public.csw_match_day
  ADD COLUMN IF NOT EXISTS recap text NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS venue_info text NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS roster_public jsonb NOT NULL DEFAULT '[]'::jsonb,
  ADD COLUMN IF NOT EXISTS live_page_enabled boolean NOT NULL DEFAULT true;

CREATE TABLE IF NOT EXISTS public.csw_live_events (
  id uuid PRIMARY KEY DEFAULT extensions.gen_random_uuid(),
  game_id text NOT NULL CHECK (char_length(game_id) BETWEEN 1 AND 100),
  team_id text NOT NULL CHECK (char_length(team_id) BETWEEN 1 AND 100),
  event_type text NOT NULL DEFAULT 'note' CHECK (char_length(event_type) <= 40),
  message text NOT NULL DEFAULT '' CHECK (char_length(message) <= 1000),
  home_score integer CHECK (home_score IS NULL OR home_score BETWEEN 0 AND 999),
  away_score integer CHECK (away_score IS NULL OR away_score BETWEEN 0 AND 999),
  period text NOT NULL DEFAULT '' CHECK (char_length(period) <= 40),
  clock text NOT NULL DEFAULT '' CHECK (char_length(clock) <= 20),
  created_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  created_at timestamp with time zone NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_csw_live_events_game
ON public.csw_live_events (game_id, created_at DESC);

ALTER TABLE public.csw_live_events ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.csw_live_events FORCE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.csw_live_events FROM PUBLIC, anon, authenticated;
GRANT SELECT ON TABLE public.csw_live_events TO anon, authenticated;
GRANT INSERT, UPDATE, DELETE ON TABLE public.csw_live_events TO authenticated;

DROP POLICY IF EXISTS "Public reads live events" ON public.csw_live_events;
CREATE POLICY "Public reads live events"
ON public.csw_live_events FOR SELECT TO anon, authenticated
USING (true);

DROP POLICY IF EXISTS "Staff manage live events" ON public.csw_live_events;
CREATE POLICY "Staff manage live events"
ON public.csw_live_events FOR ALL TO authenticated
USING (public.is_csw_ad_user() OR public.can_manage_csw_team(team_id))
WITH CHECK (public.is_csw_ad_user() OR public.can_manage_csw_team(team_id));

-- ---------------------------------------------------------------------------
-- Content approval and version history
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.csw_content_versions (
  id uuid PRIMARY KEY DEFAULT extensions.gen_random_uuid(),
  content_type text NOT NULL DEFAULT 'announcement'
    CHECK (content_type IN ('announcement', 'page', 'event')),
  content_id text NOT NULL CHECK (char_length(content_id) BETWEEN 1 AND 160),
  title text NOT NULL DEFAULT '' CHECK (char_length(title) <= 240),
  payload jsonb NOT NULL DEFAULT '{}'::jsonb CHECK (jsonb_typeof(payload) = 'object'),
  status text NOT NULL DEFAULT 'draft'
    CHECK (status IN ('draft', 'review', 'published', 'archived')),
  version integer NOT NULL DEFAULT 1 CHECK (version > 0),
  note text NOT NULL DEFAULT '' CHECK (char_length(note) <= 2000),
  created_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  reviewed_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  reviewed_at timestamp with time zone,
  published_at timestamp with time zone,
  created_at timestamp with time zone NOT NULL DEFAULT now(),
  UNIQUE (content_type, content_id, version)
);

CREATE INDEX IF NOT EXISTS idx_csw_content_versions_content
ON public.csw_content_versions (content_type, content_id, version DESC);

CREATE INDEX IF NOT EXISTS idx_csw_content_versions_status
ON public.csw_content_versions (status, created_at DESC);

ALTER TABLE public.csw_content_versions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.csw_content_versions FORCE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.csw_content_versions FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.csw_content_versions TO authenticated;

DROP POLICY IF EXISTS "Staff read content versions" ON public.csw_content_versions;
CREATE POLICY "Staff read content versions"
ON public.csw_content_versions FOR SELECT TO authenticated
USING (
  public.is_csw_ad_user()
  OR EXISTS (SELECT 1 FROM public.csw_profiles AS profile WHERE profile.id = auth.uid() AND profile.role IN ('COACH', 'SUPERVISOR', 'NURSE'))
);

DROP POLICY IF EXISTS "Staff create content versions" ON public.csw_content_versions;
CREATE POLICY "Staff create content versions"
ON public.csw_content_versions FOR INSERT TO authenticated
WITH CHECK (
  created_by = (SELECT auth.uid())
  AND (public.is_csw_ad_user() OR EXISTS (
    SELECT 1 FROM public.csw_profiles AS profile WHERE profile.id = auth.uid() AND profile.role IN ('COACH', 'SUPERVISOR', 'NURSE')
  ))
);

DROP POLICY IF EXISTS "Staff update own content versions" ON public.csw_content_versions;
CREATE POLICY "Staff update own content versions"
ON public.csw_content_versions FOR UPDATE TO authenticated
USING (public.is_csw_ad_user() OR created_by = (SELECT auth.uid()))
WITH CHECK (public.is_csw_ad_user() OR created_by = (SELECT auth.uid()));

DROP POLICY IF EXISTS "ADs delete content versions" ON public.csw_content_versions;
CREATE POLICY "ADs delete content versions"
ON public.csw_content_versions FOR DELETE TO authenticated
USING (public.is_csw_ad_user());

-- ---------------------------------------------------------------------------
-- One in-app reminder to athlete, linked parents, and team coaches
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.csw_send_compliance_reminder(
  p_student_email text,
  p_team_id text,
  p_title text,
  p_body text
)
RETURNS integer
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $function$
DECLARE
  v_email text := lower(btrim(COALESCE(p_student_email, '')));
  v_team_id text := btrim(COALESCE(p_team_id, ''));
  v_title text := left(COALESCE(NULLIF(btrim(COALESCE(p_title, '')), ''), 'Athletics compliance reminder'), 160);
  v_body text := left(COALESCE(p_body, ''), 1000);
  v_count integer := 0;
  v_inserted integer := 0;
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'Sign in to send a compliance reminder.' USING ERRCODE = '42501';
  END IF;
  IF v_email = '' OR v_team_id = '' THEN
    RAISE EXCEPTION 'Student email and team are required.' USING ERRCODE = '22023';
  END IF;
  IF NOT (public.is_csw_ad_user() OR public.csw_can_manage_any_team(ARRAY[v_team_id])) THEN
    RAISE EXCEPTION 'You can only remind families for your assigned sports.' USING ERRCODE = '42501';
  END IF;

  INSERT INTO public.csw_user_notifications (user_id, kind, title, body, link)
  SELECT profile.id, 'compliance', v_title, v_body, './?compliance=1'
  FROM public.csw_profiles AS profile
  WHERE lower(profile.email) = v_email
     OR (profile.role = 'COACH' AND (
       profile.team_id = v_team_id
       OR v_team_id = ANY(COALESCE(profile.assigned_team_ids, ARRAY[]::text[]))
     ))
     OR profile.role = 'AD';
  GET DIAGNOSTICS v_inserted = ROW_COUNT;
  v_count := v_count + v_inserted;

  INSERT INTO public.csw_user_notifications (user_id, kind, title, body, link)
  SELECT parent.id, 'compliance', v_title, v_body, './?compliance=1'
  FROM public.csw_parent_profiles AS parent
  JOIN public.csw_parent_links AS link ON link.parent_id = parent.id
  WHERE lower(link.student_email) = v_email;
  GET DIAGNOSTICS v_inserted = ROW_COUNT;
  v_count := v_count + v_inserted;

  RETURN v_count;
END;
$function$;

REVOKE ALL ON FUNCTION public.csw_send_compliance_reminder(text, text, text, text)
FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.csw_send_compliance_reminder(text, text, text, text) TO authenticated;

NOTIFY pgrst, 'reload schema';
