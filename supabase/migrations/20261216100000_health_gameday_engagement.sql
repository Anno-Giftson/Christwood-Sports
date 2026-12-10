-- Safety, eligibility, nurse physicals, match prep, field status,
-- match-day pages, photo consent, volunteer check-in, and engagement metrics.

CREATE OR REPLACE FUNCTION public.is_csw_nurse_user()
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, auth, pg_temp
AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.csw_profiles p
    WHERE p.id = auth.uid() AND p.role = 'NURSE'
  );
$$;

CREATE OR REPLACE FUNCTION public.is_csw_parent_for_student(_email text)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, auth, pg_temp
AS $$
  SELECT auth.uid() IS NOT NULL AND EXISTS (
    SELECT 1 FROM public.csw_parent_links l
    WHERE l.parent_id = auth.uid()
      AND lower(l.student_email) = lower(COALESCE(_email, ''))
  );
$$;

CREATE OR REPLACE FUNCTION public.csw_can_manage_any_team(_team_ids text[])
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, auth, pg_temp
AS $$
  SELECT auth.uid() IS NOT NULL AND (
    public.is_csw_ad_user()
    OR EXISTS (
      SELECT 1 FROM public.csw_profiles p
      WHERE p.id = auth.uid()
        AND p.role = 'COACH'
        AND (
          p.team_id = ANY(COALESCE(_team_ids, ARRAY[]::text[]))
          OR COALESCE(p.assigned_team_ids, ARRAY[]::text[]) && COALESCE(_team_ids, ARRAY[]::text[])
        )
    )
  );
$$;

REVOKE ALL ON FUNCTION public.is_csw_nurse_user() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.is_csw_parent_for_student(text) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.csw_can_manage_any_team(text[]) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.is_csw_nurse_user() TO authenticated;
GRANT EXECUTE ON FUNCTION public.is_csw_parent_for_student(text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.csw_can_manage_any_team(text[]) TO authenticated;

-- Nurses receive the public projection plus a nurse access scope. The normal
-- staff projection intentionally rejects roles other than AD and COACH.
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

  IF public.is_csw_nurse_user() THEN
    RETURN public.get_public_forces_state()
      || pg_catalog.jsonb_build_object('accessScope', 'nurse');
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

REVOKE ALL ON FUNCTION public.get_csw_forces_state() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.get_csw_forces_state() TO authenticated;

-- Eligibility and consent records.
CREATE TABLE IF NOT EXISTS public.csw_athlete_eligibility (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  student_email text NOT NULL UNIQUE,
  student_name text NOT NULL DEFAULT '' CHECK (char_length(student_name) <= 200),
  grade text NOT NULL DEFAULT '' CHECK (char_length(grade) <= 40),
  team_ids text[] NOT NULL DEFAULT '{}'::text[],
  physical_status text NOT NULL DEFAULT 'pending'
    CHECK (physical_status IN ('pending', 'current', 'expired', 'waived')),
  physical_date date,
  physical_expires_on date,
  media_consent boolean NOT NULL DEFAULT true,
  consent_recorded_at timestamp with time zone,
  emergency_contact_name text NOT NULL DEFAULT '' CHECK (char_length(emergency_contact_name) <= 200),
  emergency_contact_phone text NOT NULL DEFAULT '' CHECK (char_length(emergency_contact_phone) <= 100),
  notes text NOT NULL DEFAULT '' CHECK (char_length(notes) <= 2000),
  updated_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  created_at timestamp with time zone NOT NULL DEFAULT now(),
  updated_at timestamp with time zone NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_csw_athlete_eligibility_email
ON public.csw_athlete_eligibility (lower(student_email));
CREATE INDEX IF NOT EXISTS idx_csw_athlete_eligibility_physical
ON public.csw_athlete_eligibility (physical_status, physical_expires_on);

ALTER TABLE public.csw_athlete_eligibility ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.csw_athlete_eligibility FORCE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.csw_athlete_eligibility FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.csw_athlete_eligibility TO authenticated;

DROP POLICY IF EXISTS "ADs nurses and coaches read athlete eligibility" ON public.csw_athlete_eligibility;
CREATE POLICY "ADs nurses and coaches read athlete eligibility"
ON public.csw_athlete_eligibility FOR SELECT TO authenticated
USING (
  public.is_csw_ad_user()
  OR public.is_csw_nurse_user()
  OR public.csw_can_manage_any_team(team_ids)
);

DROP POLICY IF EXISTS "ADs manage athlete eligibility" ON public.csw_athlete_eligibility;
CREATE POLICY "ADs manage athlete eligibility"
ON public.csw_athlete_eligibility FOR ALL TO authenticated
USING (public.is_csw_ad_user())
WITH CHECK (public.is_csw_ad_user());

DROP POLICY IF EXISTS "Nurses update physical status" ON public.csw_athlete_eligibility;
CREATE POLICY "Nurses update physical status"
ON public.csw_athlete_eligibility FOR UPDATE TO authenticated
USING (public.is_csw_nurse_user())
WITH CHECK (public.is_csw_nurse_user());

CREATE OR REPLACE FUNCTION public.csw_guard_nurse_eligibility_update()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, auth, pg_temp
AS $$
BEGIN
  IF public.is_csw_nurse_user() AND NOT public.is_csw_ad_user() THEN
    IF NEW.student_email IS DISTINCT FROM OLD.student_email
       OR NEW.student_name IS DISTINCT FROM OLD.student_name
       OR NEW.grade IS DISTINCT FROM OLD.grade
       OR NEW.team_ids IS DISTINCT FROM OLD.team_ids
       OR NEW.media_consent IS DISTINCT FROM OLD.media_consent
       OR NEW.consent_recorded_at IS DISTINCT FROM OLD.consent_recorded_at
       OR NEW.emergency_contact_name IS DISTINCT FROM OLD.emergency_contact_name
       OR NEW.emergency_contact_phone IS DISTINCT FROM OLD.emergency_contact_phone
    THEN
      RAISE EXCEPTION 'Nurses can only update physical status fields' USING ERRCODE = '42501';
    END IF;
  END IF;
  NEW.updated_at := now();
  NEW.updated_by := auth.uid();
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS csw_guard_nurse_eligibility_update ON public.csw_athlete_eligibility;
CREATE TRIGGER csw_guard_nurse_eligibility_update
BEFORE UPDATE ON public.csw_athlete_eligibility
FOR EACH ROW EXECUTE FUNCTION public.csw_guard_nurse_eligibility_update();

-- Injury and incident log.
CREATE TABLE IF NOT EXISTS public.csw_injury_reports (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  team_id text NOT NULL CHECK (char_length(team_id) BETWEEN 1 AND 100),
  student_email text NOT NULL DEFAULT '' CHECK (char_length(student_email) <= 320),
  student_name text NOT NULL DEFAULT '' CHECK (char_length(student_name) <= 200),
  incident_date date NOT NULL DEFAULT CURRENT_DATE,
  incident_type text NOT NULL DEFAULT 'Injury' CHECK (char_length(incident_type) <= 80),
  body_area text NOT NULL DEFAULT '' CHECK (char_length(body_area) <= 120),
  severity text NOT NULL DEFAULT 'minor'
    CHECK (severity IN ('minor', 'moderate', 'severe')),
  status text NOT NULL DEFAULT 'open'
    CHECK (status IN ('open', 'monitoring', 'return_to_play', 'closed')),
  treatment text NOT NULL DEFAULT '' CHECK (char_length(treatment) <= 2000),
  notes text NOT NULL DEFAULT '' CHECK (char_length(notes) <= 2000),
  parent_notified boolean NOT NULL DEFAULT false,
  return_to_play_date date,
  reported_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  reported_by_name text NOT NULL DEFAULT '' CHECK (char_length(reported_by_name) <= 200),
  created_at timestamp with time zone NOT NULL DEFAULT now(),
  updated_at timestamp with time zone NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_csw_injury_reports_team_date
ON public.csw_injury_reports (team_id, incident_date DESC);
CREATE INDEX IF NOT EXISTS idx_csw_injury_reports_status
ON public.csw_injury_reports (status, created_at DESC);

ALTER TABLE public.csw_injury_reports ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.csw_injury_reports FORCE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.csw_injury_reports FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.csw_injury_reports TO authenticated;

DROP POLICY IF EXISTS "Safety staff read injury reports" ON public.csw_injury_reports;
CREATE POLICY "Safety staff read injury reports"
ON public.csw_injury_reports FOR SELECT TO authenticated
USING (
  public.is_csw_ad_user()
  OR public.is_csw_nurse_user()
  OR public.csw_can_manage_any_team(ARRAY[team_id])
  OR lower(student_email) = lower(COALESCE(auth.jwt() ->> 'email', ''))
  OR public.is_csw_parent_for_student(student_email)
);

DROP POLICY IF EXISTS "Safety staff manage injury reports" ON public.csw_injury_reports;
CREATE POLICY "Safety staff manage injury reports"
ON public.csw_injury_reports FOR ALL TO authenticated
USING (
  public.is_csw_ad_user()
  OR public.is_csw_nurse_user()
  OR public.csw_can_manage_any_team(ARRAY[team_id])
)
WITH CHECK (
  public.is_csw_ad_user()
  OR public.is_csw_nurse_user()
  OR public.csw_can_manage_any_team(ARRAY[team_id])
);

-- Lineups and depth charts.
CREATE TABLE IF NOT EXISTS public.csw_team_lineups (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  team_id text NOT NULL CHECK (char_length(team_id) BETWEEN 1 AND 100),
  game_id uuid REFERENCES public.csw_games(id) ON DELETE CASCADE,
  name text NOT NULL DEFAULT 'Starting lineup' CHECK (char_length(name) <= 120),
  formation text NOT NULL DEFAULT '' CHECK (char_length(formation) <= 80),
  positions jsonb NOT NULL DEFAULT '[]'::jsonb,
  depth_chart jsonb NOT NULL DEFAULT '[]'::jsonb,
  notes text NOT NULL DEFAULT '' CHECK (char_length(notes) <= 2000),
  updated_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  created_at timestamp with time zone NOT NULL DEFAULT now(),
  updated_at timestamp with time zone NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_csw_team_lineups_team_game
ON public.csw_team_lineups (team_id, game_id, updated_at DESC);

ALTER TABLE public.csw_team_lineups ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.csw_team_lineups FORCE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.csw_team_lineups FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.csw_team_lineups TO authenticated;

DROP POLICY IF EXISTS "Staff manage team lineups" ON public.csw_team_lineups;
CREATE POLICY "Staff manage team lineups"
ON public.csw_team_lineups FOR ALL TO authenticated
USING (public.is_csw_ad_user() OR public.can_manage_csw_team(team_id))
WITH CHECK (public.is_csw_ad_user() OR public.can_manage_csw_team(team_id));

-- Opponent scouting notes.
CREATE TABLE IF NOT EXISTS public.csw_opponent_scouting (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  team_id text NOT NULL CHECK (char_length(team_id) BETWEEN 1 AND 100),
  opponent text NOT NULL CHECK (char_length(opponent) BETWEEN 1 AND 160),
  last_played date,
  formation text NOT NULL DEFAULT '' CHECK (char_length(formation) <= 80),
  strengths text NOT NULL DEFAULT '' CHECK (char_length(strengths) <= 3000),
  weaknesses text NOT NULL DEFAULT '' CHECK (char_length(weaknesses) <= 3000),
  key_players text NOT NULL DEFAULT '' CHECK (char_length(key_players) <= 2000),
  notes text NOT NULL DEFAULT '' CHECK (char_length(notes) <= 3000),
  updated_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  created_at timestamp with time zone NOT NULL DEFAULT now(),
  updated_at timestamp with time zone NOT NULL DEFAULT now(),
  UNIQUE (team_id, opponent)
);

CREATE INDEX IF NOT EXISTS idx_csw_opponent_scouting_team
ON public.csw_opponent_scouting (team_id, opponent);

ALTER TABLE public.csw_opponent_scouting ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.csw_opponent_scouting FORCE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.csw_opponent_scouting FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.csw_opponent_scouting TO authenticated;

DROP POLICY IF EXISTS "Staff manage opponent scouting" ON public.csw_opponent_scouting;
CREATE POLICY "Staff manage opponent scouting"
ON public.csw_opponent_scouting FOR ALL TO authenticated
USING (public.is_csw_ad_user() OR public.can_manage_csw_team(team_id))
WITH CHECK (public.is_csw_ad_user() OR public.can_manage_csw_team(team_id));

-- Venue and field status.
CREATE TABLE IF NOT EXISTS public.csw_venue_status (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  venue text NOT NULL UNIQUE CHECK (char_length(venue) BETWEEN 1 AND 200),
  team_ids text[] NOT NULL DEFAULT '{}'::text[],
  status text NOT NULL DEFAULT 'open'
    CHECK (status IN ('open', 'delayed', 'closed')),
  message text NOT NULL DEFAULT '' CHECK (char_length(message) <= 1000),
  updated_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  created_at timestamp with time zone NOT NULL DEFAULT now(),
  updated_at timestamp with time zone NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_csw_venue_status_updated
ON public.csw_venue_status (updated_at DESC);

ALTER TABLE public.csw_venue_status ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.csw_venue_status FORCE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.csw_venue_status FROM PUBLIC, anon, authenticated;
GRANT SELECT ON TABLE public.csw_venue_status TO anon;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.csw_venue_status TO authenticated;

DROP POLICY IF EXISTS "Public reads venue status" ON public.csw_venue_status;
CREATE POLICY "Public reads venue status"
ON public.csw_venue_status FOR SELECT TO anon, authenticated
USING (true);

DROP POLICY IF EXISTS "Staff manage venue status" ON public.csw_venue_status;
CREATE POLICY "Staff manage venue status"
ON public.csw_venue_status FOR ALL TO authenticated
USING (public.is_csw_ad_user() OR public.csw_can_manage_any_team(team_ids))
WITH CHECK (public.is_csw_ad_user() OR public.csw_can_manage_any_team(team_ids));

-- Match-day stream links and notes.
CREATE TABLE IF NOT EXISTS public.csw_match_day (
  game_id uuid PRIMARY KEY REFERENCES public.csw_games(id) ON DELETE CASCADE,
  team_id text NOT NULL CHECK (char_length(team_id) BETWEEN 1 AND 100),
  stream_url text NOT NULL DEFAULT '' CHECK (char_length(stream_url) <= 1000),
  notes text NOT NULL DEFAULT '' CHECK (char_length(notes) <= 2000),
  featured boolean NOT NULL DEFAULT false,
  updated_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  created_at timestamp with time zone NOT NULL DEFAULT now(),
  updated_at timestamp with time zone NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_csw_match_day_team
ON public.csw_match_day (team_id, updated_at DESC);

ALTER TABLE public.csw_match_day ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.csw_match_day FORCE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.csw_match_day FROM PUBLIC, anon, authenticated;
GRANT SELECT ON TABLE public.csw_match_day TO anon;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.csw_match_day TO authenticated;

DROP POLICY IF EXISTS "Public reads match day" ON public.csw_match_day;
CREATE POLICY "Public reads match day"
ON public.csw_match_day FOR SELECT TO anon, authenticated
USING (true);

DROP POLICY IF EXISTS "Staff manage match day" ON public.csw_match_day;
CREATE POLICY "Staff manage match day"
ON public.csw_match_day FOR ALL TO authenticated
USING (public.is_csw_ad_user() OR public.can_manage_csw_team(team_id))
WITH CHECK (public.is_csw_ad_user() OR public.can_manage_csw_team(team_id));

-- Anonymous engagement events. Only the event name and path are stored.
CREATE TABLE IF NOT EXISTS public.csw_portal_events (
  id bigint GENERATED BY DEFAULT AS IDENTITY PRIMARY KEY,
  event_type text NOT NULL
    CHECK (event_type IN ('public_view', 'match_day_view', 'photo_gallery_view', 'volunteer_signup', 'form_submission')),
  path text NOT NULL DEFAULT '' CHECK (char_length(path) <= 500),
  metadata jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamp with time zone NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_csw_portal_events_type_created
ON public.csw_portal_events (event_type, created_at DESC);

ALTER TABLE public.csw_portal_events ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.csw_portal_events FORCE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.csw_portal_events FROM PUBLIC, anon, authenticated;
GRANT INSERT ON TABLE public.csw_portal_events TO anon, authenticated;
GRANT SELECT ON TABLE public.csw_portal_events TO authenticated;

DROP POLICY IF EXISTS "Visitors record portal events" ON public.csw_portal_events;
CREATE POLICY "Visitors record portal events"
ON public.csw_portal_events FOR INSERT TO anon, authenticated
WITH CHECK (
  event_type IN ('public_view', 'match_day_view', 'photo_gallery_view', 'volunteer_signup', 'form_submission')
);

DROP POLICY IF EXISTS "ADs read portal events" ON public.csw_portal_events;
CREATE POLICY "ADs read portal events"
ON public.csw_portal_events FOR SELECT TO authenticated
USING (public.is_csw_ad_user());

-- Photo consent tagging.
ALTER TABLE public.csw_photo_submissions
  ADD COLUMN IF NOT EXISTS athlete_emails text[] NOT NULL DEFAULT '{}'::text[],
  ADD COLUMN IF NOT EXISTS consent_ok boolean NOT NULL DEFAULT true;

CREATE OR REPLACE FUNCTION public.csw_set_photo_consent()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, auth, pg_temp
AS $$
BEGIN
  IF NEW.athlete_emails IS NULL OR cardinality(NEW.athlete_emails) = 0 THEN
    NEW.consent_ok := true;
  ELSE
    SELECT NOT EXISTS (
      SELECT 1
      FROM public.csw_athlete_eligibility e
      WHERE lower(e.student_email) IN (
        SELECT lower(item.email) FROM unnest(NEW.athlete_emails) AS item(email)
      )
      AND e.media_consent = false
    ) INTO NEW.consent_ok;
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS csw_set_photo_consent ON public.csw_photo_submissions;
CREATE TRIGGER csw_set_photo_consent
BEFORE INSERT OR UPDATE OF athlete_emails ON public.csw_photo_submissions
FOR EACH ROW EXECUTE FUNCTION public.csw_set_photo_consent();

DROP POLICY IF EXISTS "Public reads approved photo submissions" ON public.csw_photo_submissions;
CREATE POLICY "Public reads approved photo submissions"
ON public.csw_photo_submissions FOR SELECT TO anon, authenticated
USING (status = 'approved' AND consent_ok = true);

-- Volunteer QR check-in.
ALTER TABLE public.csw_volunteer_events
  ADD COLUMN IF NOT EXISTS checkin_token text;

UPDATE public.csw_volunteer_events
SET checkin_token = substr(md5(id::text || random()::text || clock_timestamp()::text), 1, 20)
WHERE checkin_token IS NULL OR checkin_token = '';

ALTER TABLE public.csw_volunteer_events
  ALTER COLUMN checkin_token SET DEFAULT substr(md5(random()::text || clock_timestamp()::text), 1, 20),
  ALTER COLUMN checkin_token SET NOT NULL;

CREATE UNIQUE INDEX IF NOT EXISTS idx_csw_volunteer_events_checkin_token
ON public.csw_volunteer_events (checkin_token);

ALTER TABLE public.csw_volunteer_signups
  ADD COLUMN IF NOT EXISTS checked_in_at timestamp with time zone,
  ADD COLUMN IF NOT EXISTS checked_out_at timestamp with time zone;

CREATE TABLE IF NOT EXISTS public.csw_volunteer_checkins (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  event_id uuid NOT NULL REFERENCES public.csw_volunteer_events(id) ON DELETE CASCADE,
  signup_id uuid REFERENCES public.csw_volunteer_signups(id) ON DELETE SET NULL,
  email text NOT NULL CHECK (char_length(email) <= 320),
  action text NOT NULL CHECK (action IN ('checkin', 'checkout')),
  created_at timestamp with time zone NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_csw_volunteer_checkins_event
ON public.csw_volunteer_checkins (event_id, created_at DESC);

ALTER TABLE public.csw_volunteer_checkins ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.csw_volunteer_checkins FROM PUBLIC, anon, authenticated;
GRANT SELECT ON TABLE public.csw_volunteer_checkins TO authenticated;

DROP POLICY IF EXISTS "Staff read volunteer check-ins" ON public.csw_volunteer_checkins;
CREATE POLICY "Staff read volunteer check-ins"
ON public.csw_volunteer_checkins FOR SELECT TO authenticated
USING (
  public.is_csw_ad_user()
  OR EXISTS (
    SELECT 1 FROM public.csw_volunteer_events e
    WHERE e.id = event_id AND public.can_manage_csw_team(e.team_id)
  )
);

CREATE OR REPLACE FUNCTION public.volunteer_checkin_by_token(
  p_token text,
  p_email text,
  p_action text
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, auth, pg_temp
AS $$
DECLARE
  v_event public.csw_volunteer_events%ROWTYPE;
  v_signup public.csw_volunteer_signups%ROWTYPE;
  v_action text := lower(btrim(coalesce(p_action, '')));
  v_email text := lower(btrim(coalesce(p_email, '')));
  v_hours numeric := 0;
BEGIN
  IF v_action NOT IN ('checkin', 'checkout') THEN
    RAISE EXCEPTION 'Choose check in or check out';
  END IF;
  IF v_email = '' THEN
    RAISE EXCEPTION 'Enter the email used for your volunteer signup';
  END IF;

  SELECT * INTO v_event
  FROM public.csw_volunteer_events
  WHERE checkin_token = btrim(coalesce(p_token, ''))
  LIMIT 1;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'This volunteer check-in link is not valid';
  END IF;

  SELECT * INTO v_signup
  FROM public.csw_volunteer_signups
  WHERE event_id = v_event.id AND lower(email) = v_email
  LIMIT 1;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'No volunteer signup was found for this email';
  END IF;

  IF v_action = 'checkin' THEN
    UPDATE public.csw_volunteer_signups
    SET status = 'confirmed',
        checked_in_at = COALESCE(checked_in_at, now())
    WHERE id = v_signup.id
    RETURNING * INTO v_signup;
  ELSE
    IF v_signup.checked_in_at IS NULL THEN
      RAISE EXCEPTION 'Check in first before checking out';
    END IF;
    v_hours := round(extract(epoch FROM (now() - v_signup.checked_in_at)) / 3600.0, 2);
    UPDATE public.csw_volunteer_signups
    SET checked_out_at = now(),
        hours = COALESCE(hours, 0) + v_hours,
        completed_at = now()
    WHERE id = v_signup.id
    RETURNING * INTO v_signup;
  END IF;

  INSERT INTO public.csw_volunteer_checkins (event_id, signup_id, email, action)
  VALUES (v_event.id, v_signup.id, v_email, v_action);

  RETURN jsonb_build_object(
    'name', v_signup.name,
    'action', v_action,
    'hours', v_hours,
    'event', v_event.title
  );
END;
$$;

REVOKE ALL ON FUNCTION public.volunteer_checkin_by_token(text, text, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.volunteer_checkin_by_token(text, text, text) TO anon, authenticated;

-- Allow the nurse role to be relinked and listed by the staff directory.
CREATE OR REPLACE FUNCTION public.admin_relink_staff(
  target_email text,
  full_name text,
  staff_role text,
  staff_phone text,
  staff_team_ids text[]
)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'auth', 'pg_temp'
AS $function$
DECLARE
  uid uuid;
  normalized_email text := lower(btrim(coalesce(target_email, '')));
  normalized_team_ids text[] := coalesce(staff_team_ids, '{}'::text[]);
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM public.csw_profiles WHERE id = auth.uid() AND role = 'AD'
  ) THEN
    RAISE EXCEPTION 'Only an Athletic Director can relink staff accounts';
  END IF;

  IF normalized_email = '' THEN
    RAISE EXCEPTION 'A staff email is required';
  END IF;

  IF staff_role IS NULL OR staff_role NOT IN ('AD', 'COACH', 'NURSE') THEN
    RAISE EXCEPTION 'Invalid staff role';
  END IF;

  IF staff_role = 'COACH' AND cardinality(normalized_team_ids) = 0 THEN
    RAISE EXCEPTION 'A coach must be assigned to at least one sport';
  END IF;
  IF staff_role = 'NURSE' THEN
    normalized_team_ids := '{}'::text[];
  END IF;

  SELECT id INTO uid
  FROM auth.users
  WHERE lower(email) = normalized_email
  LIMIT 1;

  IF uid IS NULL THEN
    RETURN NULL;
  END IF;

  IF EXISTS (
    SELECT 1 FROM public.csw_profiles WHERE id = uid
  ) THEN
    RAISE EXCEPTION 'A profile already exists for this account';
  END IF;

  INSERT INTO public.csw_profiles (id, email, full_name, role, phone, team_id, assigned_team_ids)
  VALUES (
    uid,
    normalized_email,
    coalesce(nullif(btrim(full_name), ''), split_part(normalized_email, '@', 1)),
    staff_role,
    nullif(btrim(coalesce(staff_phone, '')), ''),
    normalized_team_ids[1],
    normalized_team_ids
  );

  RETURN uid;
END;
$function$;

REVOKE ALL ON FUNCTION public.admin_relink_staff(text, text, text, text, text[]) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_relink_staff(text, text, text, text, text[]) TO authenticated;

CREATE OR REPLACE FUNCTION public.get_csw_staff_directory()
RETURNS TABLE(id uuid, email text, full_name text, role text, team_id text, assigned_team_ids text[], phone text)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public, auth, pg_temp
AS $$
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'Authentication required';
  END IF;
  RETURN QUERY
    SELECT p.id, p.email, p.full_name, p.role, p.team_id, p.assigned_team_ids,
           CASE WHEN public.is_csw_ad_user() THEN p.phone ELSE NULL END
    FROM public.csw_profiles p
    WHERE p.role IN ('AD', 'COACH', 'NURSE')
    ORDER BY p.full_name;
END;
$$;

REVOKE ALL ON FUNCTION public.get_csw_staff_directory() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.get_csw_staff_directory() TO authenticated;

NOTIFY pgrst, 'reload schema';
