-- Department operations suite: officials, budgets, staff certifications,
-- recruiting, film review, alumni/booster CRM, and a public scoreboard feed.
-- No payment processing is added. Money fields are records and reports only.

-- ---------------------------------------------------------------------------
-- Officials and assignments
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.csw_officials (
  id uuid PRIMARY KEY DEFAULT extensions.gen_random_uuid(),
  name text NOT NULL CHECK (char_length(name) BETWEEN 1 AND 200),
  email text NOT NULL DEFAULT '' CHECK (char_length(email) <= 320),
  phone text NOT NULL DEFAULT '' CHECK (char_length(phone) <= 100),
  team_id text NOT NULL DEFAULT '' CHECK (char_length(team_id) <= 100),
  certification text NOT NULL DEFAULT '' CHECK (char_length(certification) <= 200),
  status text NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'inactive')),
  notes text NOT NULL DEFAULT '' CHECK (char_length(notes) <= 4000),
  created_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  created_at timestamp with time zone NOT NULL DEFAULT now(),
  updated_at timestamp with time zone NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_csw_officials_team_status
ON public.csw_officials (team_id, status, name);

ALTER TABLE public.csw_officials ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.csw_officials FORCE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.csw_officials FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.csw_officials TO authenticated;

DROP POLICY IF EXISTS "Staff read officials" ON public.csw_officials;
CREATE POLICY "Staff read officials"
ON public.csw_officials FOR SELECT TO authenticated
USING (public.is_csw_staff());

DROP POLICY IF EXISTS "ADs manage officials" ON public.csw_officials;
CREATE POLICY "ADs manage officials"
ON public.csw_officials FOR ALL TO authenticated
USING (public.is_csw_ad_user())
WITH CHECK (public.is_csw_ad_user());

CREATE TABLE IF NOT EXISTS public.csw_official_assignments (
  id uuid PRIMARY KEY DEFAULT extensions.gen_random_uuid(),
  official_id uuid NOT NULL REFERENCES public.csw_officials(id) ON DELETE CASCADE,
  game_id uuid NOT NULL REFERENCES public.csw_games(id) ON DELETE CASCADE,
  team_id text NOT NULL CHECK (char_length(team_id) BETWEEN 1 AND 100),
  role text NOT NULL DEFAULT 'Referee' CHECK (char_length(role) <= 80),
  status text NOT NULL DEFAULT 'requested'
    CHECK (status IN ('requested', 'confirmed', 'declined', 'completed', 'cancelled')),
  fee_cents integer NOT NULL DEFAULT 0 CHECK (fee_cents >= 0),
  mileage_cents integer NOT NULL DEFAULT 0 CHECK (mileage_cents >= 0),
  notes text NOT NULL DEFAULT '' CHECK (char_length(notes) <= 2000),
  created_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  created_at timestamp with time zone NOT NULL DEFAULT now(),
  updated_at timestamp with time zone NOT NULL DEFAULT now(),
  UNIQUE (game_id, official_id, role)
);

CREATE INDEX IF NOT EXISTS idx_csw_official_assignments_game
ON public.csw_official_assignments (game_id, status);
CREATE INDEX IF NOT EXISTS idx_csw_official_assignments_team
ON public.csw_official_assignments (team_id, created_at DESC);

ALTER TABLE public.csw_official_assignments ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.csw_official_assignments FORCE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.csw_official_assignments FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.csw_official_assignments TO authenticated;

DROP POLICY IF EXISTS "Staff read official assignments" ON public.csw_official_assignments;
CREATE POLICY "Staff read official assignments"
ON public.csw_official_assignments FOR SELECT TO authenticated
USING (public.is_csw_ad_user() OR public.can_manage_csw_team(team_id));

DROP POLICY IF EXISTS "ADs manage official assignments" ON public.csw_official_assignments;
CREATE POLICY "ADs manage official assignments"
ON public.csw_official_assignments FOR ALL TO authenticated
USING (public.is_csw_ad_user())
WITH CHECK (public.is_csw_ad_user());

-- ---------------------------------------------------------------------------
-- Budgets and purchase/reimbursement requests (record keeping only)
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.csw_budgets (
  id uuid PRIMARY KEY DEFAULT extensions.gen_random_uuid(),
  name text NOT NULL CHECK (char_length(name) BETWEEN 1 AND 200),
  team_id text NOT NULL DEFAULT '' CHECK (char_length(team_id) <= 100),
  season text NOT NULL DEFAULT '' CHECK (char_length(season) <= 80),
  academic_year text NOT NULL DEFAULT '' CHECK (char_length(academic_year) <= 40),
  amount_cents integer NOT NULL DEFAULT 0 CHECK (amount_cents >= 0),
  notes text NOT NULL DEFAULT '' CHECK (char_length(notes) <= 4000),
  created_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  created_at timestamp with time zone NOT NULL DEFAULT now(),
  updated_at timestamp with time zone NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_csw_budgets_team_year
ON public.csw_budgets (team_id, academic_year, season);

ALTER TABLE public.csw_budgets ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.csw_budgets FORCE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.csw_budgets FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.csw_budgets TO authenticated;

DROP POLICY IF EXISTS "Staff read budgets" ON public.csw_budgets;
CREATE POLICY "Staff read budgets"
ON public.csw_budgets FOR SELECT TO authenticated
USING (public.is_csw_ad_user() OR public.can_manage_csw_team(team_id));

DROP POLICY IF EXISTS "ADs manage budgets" ON public.csw_budgets;
CREATE POLICY "ADs manage budgets"
ON public.csw_budgets FOR ALL TO authenticated
USING (public.is_csw_ad_user())
WITH CHECK (public.is_csw_ad_user());

CREATE TABLE IF NOT EXISTS public.csw_budget_entries (
  id uuid PRIMARY KEY DEFAULT extensions.gen_random_uuid(),
  budget_id uuid NOT NULL REFERENCES public.csw_budgets(id) ON DELETE CASCADE,
  team_id text NOT NULL DEFAULT '' CHECK (char_length(team_id) <= 100),
  entry_type text NOT NULL DEFAULT 'purchase'
    CHECK (entry_type IN ('purchase', 'reimbursement', 'adjustment', 'income')),
  description text NOT NULL CHECK (char_length(description) BETWEEN 1 AND 300),
  amount_cents integer NOT NULL DEFAULT 0 CHECK (amount_cents >= 0),
  status text NOT NULL DEFAULT 'pending'
    CHECK (status IN ('pending', 'approved', 'rejected', 'settled', 'cancelled')),
  vendor text NOT NULL DEFAULT '' CHECK (char_length(vendor) <= 200),
  requested_by text NOT NULL DEFAULT '' CHECK (char_length(requested_by) <= 200),
  entry_date date NOT NULL DEFAULT CURRENT_DATE,
  receipt_url text NOT NULL DEFAULT '' CHECK (char_length(receipt_url) <= 2000),
  notes text NOT NULL DEFAULT '' CHECK (char_length(notes) <= 2000),
  approved_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  approved_at timestamp with time zone,
  settled_at timestamp with time zone,
  created_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  created_at timestamp with time zone NOT NULL DEFAULT now(),
  updated_at timestamp with time zone NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_csw_budget_entries_budget
ON public.csw_budget_entries (budget_id, entry_date DESC);
CREATE INDEX IF NOT EXISTS idx_csw_budget_entries_team_status
ON public.csw_budget_entries (team_id, status);

ALTER TABLE public.csw_budget_entries ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.csw_budget_entries FORCE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.csw_budget_entries FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.csw_budget_entries TO authenticated;

DROP POLICY IF EXISTS "Staff read budget entries" ON public.csw_budget_entries;
CREATE POLICY "Staff read budget entries"
ON public.csw_budget_entries FOR SELECT TO authenticated
USING (public.is_csw_ad_user() OR public.can_manage_csw_team(team_id));

DROP POLICY IF EXISTS "Coaches request budget entries" ON public.csw_budget_entries;
CREATE POLICY "Coaches request budget entries"
ON public.csw_budget_entries FOR INSERT TO authenticated
WITH CHECK (public.can_manage_csw_team(team_id) AND status = 'pending');

DROP POLICY IF EXISTS "ADs manage budget entries" ON public.csw_budget_entries;
CREATE POLICY "ADs manage budget entries"
ON public.csw_budget_entries FOR ALL TO authenticated
USING (public.is_csw_ad_user())
WITH CHECK (public.is_csw_ad_user());

-- ---------------------------------------------------------------------------
-- Staff certifications and clearances
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.csw_staff_certifications (
  id uuid PRIMARY KEY DEFAULT extensions.gen_random_uuid(),
  profile_id uuid NOT NULL REFERENCES public.csw_profiles(id) ON DELETE CASCADE,
  certification_type text NOT NULL
    CHECK (certification_type IN ('cpr', 'first_aid', 'background_check', 'coaching_license', 'concussion', 'other')),
  issuer text NOT NULL DEFAULT '' CHECK (char_length(issuer) <= 200),
  certificate_number text NOT NULL DEFAULT '' CHECK (char_length(certificate_number) <= 120),
  issued_on date,
  expires_on date,
  status text NOT NULL DEFAULT 'current'
    CHECK (status IN ('current', 'pending', 'expired', 'waived')),
  document_url text NOT NULL DEFAULT '' CHECK (char_length(document_url) <= 2000),
  notes text NOT NULL DEFAULT '' CHECK (char_length(notes) <= 2000),
  created_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  created_at timestamp with time zone NOT NULL DEFAULT now(),
  updated_at timestamp with time zone NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_csw_staff_certifications_profile
ON public.csw_staff_certifications (profile_id, expires_on);

ALTER TABLE public.csw_staff_certifications ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.csw_staff_certifications FORCE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.csw_staff_certifications FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.csw_staff_certifications TO authenticated;

DROP POLICY IF EXISTS "Staff read own certifications" ON public.csw_staff_certifications;
CREATE POLICY "Staff read own certifications"
ON public.csw_staff_certifications FOR SELECT TO authenticated
USING (public.is_csw_ad_user() OR profile_id = auth.uid());

DROP POLICY IF EXISTS "ADs manage staff certifications" ON public.csw_staff_certifications;
CREATE POLICY "ADs manage staff certifications"
ON public.csw_staff_certifications FOR ALL TO authenticated
USING (public.is_csw_ad_user())
WITH CHECK (public.is_csw_ad_user());

-- ---------------------------------------------------------------------------
-- Recruiting workspace
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.csw_recruiting_profiles (
  id uuid PRIMARY KEY DEFAULT extensions.gen_random_uuid(),
  student_email text NOT NULL CHECK (char_length(student_email) BETWEEN 3 AND 320),
  student_name text NOT NULL DEFAULT '' CHECK (char_length(student_name) <= 200),
  team_id text NOT NULL DEFAULT '' CHECK (char_length(team_id) <= 100),
  graduation_year integer CHECK (graduation_year IS NULL OR graduation_year BETWEEN 2000 AND 2100),
  gpa numeric(4,2) CHECK (gpa IS NULL OR (gpa >= 0 AND gpa <= 10)),
  sat integer CHECK (sat IS NULL OR (sat >= 400 AND sat <= 1600)),
  act integer CHECK (act IS NULL OR (act >= 1 AND act <= 36)),
  eligibility_center text NOT NULL DEFAULT 'none'
    CHECK (eligibility_center IN ('none', 'ncaa', 'naia')),
  ncaa_id text NOT NULL DEFAULT '' CHECK (char_length(ncaa_id) <= 80),
  profile_url text NOT NULL DEFAULT '' CHECK (char_length(profile_url) <= 2000),
  highlight_url text NOT NULL DEFAULT '' CHECK (char_length(highlight_url) <= 2000),
  transcript_url text NOT NULL DEFAULT '' CHECK (char_length(transcript_url) <= 2000),
  target_schools text NOT NULL DEFAULT '' CHECK (char_length(target_schools) <= 2000),
  notes text NOT NULL DEFAULT '' CHECK (char_length(notes) <= 4000),
  status text NOT NULL DEFAULT 'active'
    CHECK (status IN ('active', 'paused', 'committed', 'closed')),
  created_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  created_at timestamp with time zone NOT NULL DEFAULT now(),
  updated_at timestamp with time zone NOT NULL DEFAULT now(),
  UNIQUE (student_email)
);

CREATE INDEX IF NOT EXISTS idx_csw_recruiting_profiles_team
ON public.csw_recruiting_profiles (team_id, graduation_year);

ALTER TABLE public.csw_recruiting_profiles ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.csw_recruiting_profiles FORCE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.csw_recruiting_profiles FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.csw_recruiting_profiles TO authenticated;

DROP POLICY IF EXISTS "Recruiting readers" ON public.csw_recruiting_profiles;
CREATE POLICY "Recruiting readers"
ON public.csw_recruiting_profiles FOR SELECT TO authenticated
USING (
  public.is_csw_ad_user()
  OR public.can_manage_csw_team(team_id)
  OR pg_catalog.lower(student_email) = pg_catalog.lower(COALESCE(auth.jwt() ->> 'email', ''))
);

DROP POLICY IF EXISTS "ADs and coaches manage recruiting" ON public.csw_recruiting_profiles;
CREATE POLICY "ADs and coaches manage recruiting"
ON public.csw_recruiting_profiles FOR ALL TO authenticated
USING (public.is_csw_ad_user() OR public.can_manage_csw_team(team_id))
WITH CHECK (public.is_csw_ad_user() OR public.can_manage_csw_team(team_id));

CREATE TABLE IF NOT EXISTS public.csw_recruiting_checklist (
  id uuid PRIMARY KEY DEFAULT extensions.gen_random_uuid(),
  profile_id uuid NOT NULL REFERENCES public.csw_recruiting_profiles(id) ON DELETE CASCADE,
  item text NOT NULL CHECK (char_length(item) BETWEEN 1 AND 240),
  completed boolean NOT NULL DEFAULT false,
  due_date date,
  notes text NOT NULL DEFAULT '' CHECK (char_length(notes) <= 1000),
  sort_order integer NOT NULL DEFAULT 0,
  created_at timestamp with time zone NOT NULL DEFAULT now(),
  updated_at timestamp with time zone NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_csw_recruiting_checklist_profile
ON public.csw_recruiting_checklist (profile_id, sort_order, created_at);

ALTER TABLE public.csw_recruiting_checklist ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.csw_recruiting_checklist FORCE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.csw_recruiting_checklist FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.csw_recruiting_checklist TO authenticated;

DROP POLICY IF EXISTS "Recruiting checklist readers" ON public.csw_recruiting_checklist;
CREATE POLICY "Recruiting checklist readers"
ON public.csw_recruiting_checklist FOR SELECT TO authenticated
USING (EXISTS (
  SELECT 1 FROM public.csw_recruiting_profiles AS profile
  WHERE profile.id = profile_id
    AND (
      public.is_csw_ad_user()
      OR public.can_manage_csw_team(profile.team_id)
      OR pg_catalog.lower(profile.student_email) = pg_catalog.lower(COALESCE(auth.jwt() ->> 'email', ''))
    )
));

DROP POLICY IF EXISTS "ADs and coaches manage recruiting checklist" ON public.csw_recruiting_checklist;
CREATE POLICY "ADs and coaches manage recruiting checklist"
ON public.csw_recruiting_checklist FOR ALL TO authenticated
USING (EXISTS (
  SELECT 1 FROM public.csw_recruiting_profiles AS profile
  WHERE profile.id = profile_id
    AND (public.is_csw_ad_user() OR public.can_manage_csw_team(profile.team_id))
))
WITH CHECK (EXISTS (
  SELECT 1 FROM public.csw_recruiting_profiles AS profile
  WHERE profile.id = profile_id
    AND (public.is_csw_ad_user() OR public.can_manage_csw_team(profile.team_id))
));

CREATE TABLE IF NOT EXISTS public.csw_recruiting_contacts (
  id uuid PRIMARY KEY DEFAULT extensions.gen_random_uuid(),
  profile_id uuid NOT NULL REFERENCES public.csw_recruiting_profiles(id) ON DELETE CASCADE,
  school_name text NOT NULL CHECK (char_length(school_name) BETWEEN 1 AND 240),
  coach_name text NOT NULL DEFAULT '' CHECK (char_length(coach_name) <= 200),
  email text NOT NULL DEFAULT '' CHECK (char_length(email) <= 320),
  phone text NOT NULL DEFAULT '' CHECK (char_length(phone) <= 100),
  contact_date date,
  status text NOT NULL DEFAULT 'planned'
    CHECK (status IN ('planned', 'contacted', 'interested', 'offer', 'declined')),
  notes text NOT NULL DEFAULT '' CHECK (char_length(notes) <= 2000),
  created_at timestamp with time zone NOT NULL DEFAULT now(),
  updated_at timestamp with time zone NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_csw_recruiting_contacts_profile
ON public.csw_recruiting_contacts (profile_id, contact_date DESC);

ALTER TABLE public.csw_recruiting_contacts ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.csw_recruiting_contacts FORCE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.csw_recruiting_contacts FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.csw_recruiting_contacts TO authenticated;

DROP POLICY IF EXISTS "Recruiting contact readers" ON public.csw_recruiting_contacts;
CREATE POLICY "Recruiting contact readers"
ON public.csw_recruiting_contacts FOR SELECT TO authenticated
USING (EXISTS (
  SELECT 1 FROM public.csw_recruiting_profiles AS profile
  WHERE profile.id = profile_id
    AND (
      public.is_csw_ad_user()
      OR public.can_manage_csw_team(profile.team_id)
      OR pg_catalog.lower(profile.student_email) = pg_catalog.lower(COALESCE(auth.jwt() ->> 'email', ''))
    )
));

DROP POLICY IF EXISTS "ADs and coaches manage recruiting contacts" ON public.csw_recruiting_contacts;
CREATE POLICY "ADs and coaches manage recruiting contacts"
ON public.csw_recruiting_contacts FOR ALL TO authenticated
USING (EXISTS (
  SELECT 1 FROM public.csw_recruiting_profiles AS profile
  WHERE profile.id = profile_id
    AND (public.is_csw_ad_user() OR public.can_manage_csw_team(profile.team_id))
))
WITH CHECK (EXISTS (
  SELECT 1 FROM public.csw_recruiting_profiles AS profile
  WHERE profile.id = profile_id
    AND (public.is_csw_ad_user() OR public.can_manage_csw_team(profile.team_id))
));

-- ---------------------------------------------------------------------------
-- Film room
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.csw_film_sessions (
  id uuid PRIMARY KEY DEFAULT extensions.gen_random_uuid(),
  team_id text NOT NULL CHECK (char_length(team_id) BETWEEN 1 AND 100),
  game_id uuid REFERENCES public.csw_games(id) ON DELETE SET NULL,
  title text NOT NULL CHECK (char_length(title) BETWEEN 1 AND 240),
  film_date date NOT NULL DEFAULT CURRENT_DATE,
  video_url text NOT NULL DEFAULT '' CHECK (char_length(video_url) <= 2000),
  visibility text NOT NULL DEFAULT 'staff'
    CHECK (visibility IN ('staff', 'team', 'public')),
  notes text NOT NULL DEFAULT '' CHECK (char_length(notes) <= 4000),
  created_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  created_at timestamp with time zone NOT NULL DEFAULT now(),
  updated_at timestamp with time zone NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_csw_film_sessions_team_date
ON public.csw_film_sessions (team_id, film_date DESC);

ALTER TABLE public.csw_film_sessions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.csw_film_sessions FORCE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.csw_film_sessions FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.csw_film_sessions TO authenticated;

DROP POLICY IF EXISTS "Staff read film sessions" ON public.csw_film_sessions;
CREATE POLICY "Staff read film sessions"
ON public.csw_film_sessions FOR SELECT TO authenticated
USING (public.is_csw_ad_user() OR public.can_manage_csw_team(team_id));

DROP POLICY IF EXISTS "ADs and coaches manage film sessions" ON public.csw_film_sessions;
CREATE POLICY "ADs and coaches manage film sessions"
ON public.csw_film_sessions FOR ALL TO authenticated
USING (public.is_csw_ad_user() OR public.can_manage_csw_team(team_id))
WITH CHECK (public.is_csw_ad_user() OR public.can_manage_csw_team(team_id));

CREATE TABLE IF NOT EXISTS public.csw_film_clips (
  id uuid PRIMARY KEY DEFAULT extensions.gen_random_uuid(),
  session_id uuid NOT NULL REFERENCES public.csw_film_sessions(id) ON DELETE CASCADE,
  timestamp_seconds integer NOT NULL DEFAULT 0 CHECK (timestamp_seconds >= 0),
  end_seconds integer CHECK (end_seconds IS NULL OR end_seconds >= timestamp_seconds),
  title text NOT NULL CHECK (char_length(title) BETWEEN 1 AND 240),
  tag text NOT NULL DEFAULT '' CHECK (char_length(tag) <= 80),
  notes text NOT NULL DEFAULT '' CHECK (char_length(notes) <= 2000),
  created_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  created_at timestamp with time zone NOT NULL DEFAULT now(),
  updated_at timestamp with time zone NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_csw_film_clips_session
ON public.csw_film_clips (session_id, timestamp_seconds);

ALTER TABLE public.csw_film_clips ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.csw_film_clips FORCE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.csw_film_clips FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.csw_film_clips TO authenticated;

DROP POLICY IF EXISTS "Staff read film clips" ON public.csw_film_clips;
CREATE POLICY "Staff read film clips"
ON public.csw_film_clips FOR SELECT TO authenticated
USING (EXISTS (
  SELECT 1 FROM public.csw_film_sessions AS session
  WHERE session.id = session_id
    AND (public.is_csw_ad_user() OR public.can_manage_csw_team(session.team_id))
));

DROP POLICY IF EXISTS "ADs and coaches manage film clips" ON public.csw_film_clips;
CREATE POLICY "ADs and coaches manage film clips"
ON public.csw_film_clips FOR ALL TO authenticated
USING (EXISTS (
  SELECT 1 FROM public.csw_film_sessions AS session
  WHERE session.id = session_id
    AND (public.is_csw_ad_user() OR public.can_manage_csw_team(session.team_id))
))
WITH CHECK (EXISTS (
  SELECT 1 FROM public.csw_film_sessions AS session
  WHERE session.id = session_id
    AND (public.is_csw_ad_user() OR public.can_manage_csw_team(session.team_id))
));

-- ---------------------------------------------------------------------------
-- Alumni and booster CRM
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.csw_alumni_contacts (
  id uuid PRIMARY KEY DEFAULT extensions.gen_random_uuid(),
  full_name text NOT NULL CHECK (char_length(full_name) BETWEEN 1 AND 200),
  email text NOT NULL DEFAULT '' CHECK (char_length(email) <= 320),
  phone text NOT NULL DEFAULT '' CHECK (char_length(phone) <= 100),
  graduation_year integer CHECK (graduation_year IS NULL OR graduation_year BETWEEN 1900 AND 2100),
  sports text NOT NULL DEFAULT '' CHECK (char_length(sports) <= 300),
  job_title text NOT NULL DEFAULT '' CHECK (char_length(job_title) <= 200),
  employer text NOT NULL DEFAULT '' CHECK (char_length(employer) <= 200),
  city text NOT NULL DEFAULT '' CHECK (char_length(city) <= 120),
  engagement_status text NOT NULL DEFAULT 'new'
    CHECK (engagement_status IN ('new', 'contacted', 'engaged', 'inactive')),
  booster boolean NOT NULL DEFAULT false,
  consent_to_contact boolean NOT NULL DEFAULT true,
  notes text NOT NULL DEFAULT '' CHECK (char_length(notes) <= 4000),
  created_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  created_at timestamp with time zone NOT NULL DEFAULT now(),
  updated_at timestamp with time zone NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_csw_alumni_contacts_year
ON public.csw_alumni_contacts (graduation_year DESC, full_name);

ALTER TABLE public.csw_alumni_contacts ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.csw_alumni_contacts FORCE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.csw_alumni_contacts FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.csw_alumni_contacts TO authenticated;

DROP POLICY IF EXISTS "ADs manage alumni contacts" ON public.csw_alumni_contacts;
CREATE POLICY "ADs manage alumni contacts"
ON public.csw_alumni_contacts FOR ALL TO authenticated
USING (public.is_csw_ad_user())
WITH CHECK (public.is_csw_ad_user());

-- ---------------------------------------------------------------------------
-- Public scoreboard settings and sponsor visibility
-- ---------------------------------------------------------------------------
ALTER TABLE public.csw_sponsors
  ADD COLUMN IF NOT EXISTS public_visible boolean NOT NULL DEFAULT true,
  ADD COLUMN IF NOT EXISTS public_sort integer NOT NULL DEFAULT 0;

CREATE TABLE IF NOT EXISTS public.csw_public_scoreboard_settings (
  id boolean PRIMARY KEY DEFAULT true CHECK (id = true),
  headline text NOT NULL DEFAULT 'Christwood Scoreboard' CHECK (char_length(headline) <= 120),
  subtitle text NOT NULL DEFAULT 'Recent finals and upcoming contests' CHECK (char_length(subtitle) <= 240),
  show_upcoming boolean NOT NULL DEFAULT true,
  show_recent_finals boolean NOT NULL DEFAULT true,
  show_sponsors boolean NOT NULL DEFAULT true,
  sponsor_headline text NOT NULL DEFAULT 'Thank you to our sponsors' CHECK (char_length(sponsor_headline) <= 160),
  updated_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  updated_at timestamp with time zone NOT NULL DEFAULT now()
);

INSERT INTO public.csw_public_scoreboard_settings (id)
VALUES (true)
ON CONFLICT (id) DO NOTHING;

ALTER TABLE public.csw_public_scoreboard_settings ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.csw_public_scoreboard_settings FORCE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.csw_public_scoreboard_settings FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.csw_public_scoreboard_settings TO authenticated;

DROP POLICY IF EXISTS "ADs manage public scoreboard settings" ON public.csw_public_scoreboard_settings;
CREATE POLICY "ADs manage public scoreboard settings"
ON public.csw_public_scoreboard_settings FOR ALL TO authenticated
USING (public.is_csw_ad_user())
WITH CHECK (public.is_csw_ad_user());

CREATE OR REPLACE FUNCTION public.get_csw_public_scoreboard()
RETURNS jsonb
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $function$
  WITH settings AS (
    SELECT to_jsonb(settings_row) AS value
    FROM public.csw_public_scoreboard_settings AS settings_row
    WHERE settings_row.id = true
  ),
  recent AS (
    SELECT jsonb_agg(to_jsonb(item) ORDER BY item.game_date DESC) AS value
    FROM (
      SELECT
        game.id,
        game.team_id,
        COALESCE(team.name, game.team_id) AS team_name,
        game.opponent,
        game.game_date,
        game.game_time,
        game.location,
        game.home_away,
        game.score_us,
        game.score_them,
        game.status
      FROM public.csw_games AS game
      LEFT JOIN LATERAL (
        SELECT team_item ->> 'name' AS name
        FROM public.csw_forces_state AS state_row,
             jsonb_array_elements(COALESCE(state_row.payload -> 'teams', '[]'::jsonb)) AS team_item
        WHERE state_row.id = 'primary'
          AND team_item ->> 'id' = game.team_id
        LIMIT 1
      ) AS team ON true
      WHERE game.status = 'Final'
      ORDER BY game.game_date DESC NULLS LAST
      LIMIT 8
    ) AS item
  ),
  upcoming AS (
    SELECT jsonb_agg(to_jsonb(item) ORDER BY item.game_date ASC) AS value
    FROM (
      SELECT
        game.id,
        game.team_id,
        COALESCE(team.name, game.team_id) AS team_name,
        game.opponent,
        game.game_date,
        game.game_time,
        game.location,
        game.home_away,
        game.status
      FROM public.csw_games AS game
      LEFT JOIN LATERAL (
        SELECT team_item ->> 'name' AS name
        FROM public.csw_forces_state AS state_row,
             jsonb_array_elements(COALESCE(state_row.payload -> 'teams', '[]'::jsonb)) AS team_item
        WHERE state_row.id = 'primary'
          AND team_item ->> 'id' = game.team_id
        LIMIT 1
      ) AS team ON true
      WHERE game.status IS DISTINCT FROM 'Final'
        AND game.game_date >= now() - interval '1 day'
      ORDER BY game.game_date ASC NULLS LAST
      LIMIT 8
    ) AS item
  ),
  sponsors AS (
    SELECT jsonb_agg(
      jsonb_build_object(
        'name', sponsor.name,
        'package', sponsor.package,
        'logo_url', sponsor.logo_url,
        'link_url', sponsor.link_url,
        'recognition', sponsor.recognition
      )
      ORDER BY sponsor.public_sort, sponsor.name
    ) AS value
    FROM (
      SELECT sponsor_row.name, sponsor_row.package, sponsor_row.logo_url, sponsor_row.link_url,
             sponsor_row.recognition, sponsor_row.public_sort
      FROM public.csw_sponsors AS sponsor_row
      WHERE sponsor_row.status = 'active'
        AND sponsor_row.public_visible = true
        AND (sponsor_row.logo_url <> '' OR sponsor_row.recognition <> '')
      ORDER BY sponsor_row.public_sort, sponsor_row.name
      LIMIT 12
    ) AS sponsor
  )
  SELECT jsonb_build_object(
    'settings', COALESCE((SELECT value FROM settings), '{}'::jsonb),
    'recent', COALESCE((SELECT value FROM recent), '[]'::jsonb),
    'upcoming', COALESCE((SELECT value FROM upcoming), '[]'::jsonb),
    'sponsors', COALESCE((SELECT value FROM sponsors), '[]'::jsonb)
  );
$function$;

REVOKE ALL ON FUNCTION public.get_csw_public_scoreboard() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.get_csw_public_scoreboard() TO anon, authenticated;

-- ---------------------------------------------------------------------------
-- Updated-at triggers
-- ---------------------------------------------------------------------------
DROP TRIGGER IF EXISTS csw_officials_updated_at ON public.csw_officials;
CREATE TRIGGER csw_officials_updated_at
BEFORE UPDATE ON public.csw_officials
FOR EACH ROW EXECUTE FUNCTION public.update_updated_at_column();

DROP TRIGGER IF EXISTS csw_official_assignments_updated_at ON public.csw_official_assignments;
CREATE TRIGGER csw_official_assignments_updated_at
BEFORE UPDATE ON public.csw_official_assignments
FOR EACH ROW EXECUTE FUNCTION public.update_updated_at_column();

DROP TRIGGER IF EXISTS csw_budgets_updated_at ON public.csw_budgets;
CREATE TRIGGER csw_budgets_updated_at
BEFORE UPDATE ON public.csw_budgets
FOR EACH ROW EXECUTE FUNCTION public.update_updated_at_column();

DROP TRIGGER IF EXISTS csw_budget_entries_updated_at ON public.csw_budget_entries;
CREATE TRIGGER csw_budget_entries_updated_at
BEFORE UPDATE ON public.csw_budget_entries
FOR EACH ROW EXECUTE FUNCTION public.update_updated_at_column();

DROP TRIGGER IF EXISTS csw_staff_certifications_updated_at ON public.csw_staff_certifications;
CREATE TRIGGER csw_staff_certifications_updated_at
BEFORE UPDATE ON public.csw_staff_certifications
FOR EACH ROW EXECUTE FUNCTION public.update_updated_at_column();

DROP TRIGGER IF EXISTS csw_recruiting_profiles_updated_at ON public.csw_recruiting_profiles;
CREATE TRIGGER csw_recruiting_profiles_updated_at
BEFORE UPDATE ON public.csw_recruiting_profiles
FOR EACH ROW EXECUTE FUNCTION public.update_updated_at_column();

DROP TRIGGER IF EXISTS csw_recruiting_checklist_updated_at ON public.csw_recruiting_checklist;
CREATE TRIGGER csw_recruiting_checklist_updated_at
BEFORE UPDATE ON public.csw_recruiting_checklist
FOR EACH ROW EXECUTE FUNCTION public.update_updated_at_column();

DROP TRIGGER IF EXISTS csw_recruiting_contacts_updated_at ON public.csw_recruiting_contacts;
CREATE TRIGGER csw_recruiting_contacts_updated_at
BEFORE UPDATE ON public.csw_recruiting_contacts
FOR EACH ROW EXECUTE FUNCTION public.update_updated_at_column();

DROP TRIGGER IF EXISTS csw_film_sessions_updated_at ON public.csw_film_sessions;
CREATE TRIGGER csw_film_sessions_updated_at
BEFORE UPDATE ON public.csw_film_sessions
FOR EACH ROW EXECUTE FUNCTION public.update_updated_at_column();

DROP TRIGGER IF EXISTS csw_film_clips_updated_at ON public.csw_film_clips;
CREATE TRIGGER csw_film_clips_updated_at
BEFORE UPDATE ON public.csw_film_clips
FOR EACH ROW EXECUTE FUNCTION public.update_updated_at_column();

DROP TRIGGER IF EXISTS csw_alumni_contacts_updated_at ON public.csw_alumni_contacts;
CREATE TRIGGER csw_alumni_contacts_updated_at
BEFORE UPDATE ON public.csw_alumni_contacts
FOR EACH ROW EXECUTE FUNCTION public.update_updated_at_column();

DROP TRIGGER IF EXISTS csw_public_scoreboard_settings_updated_at ON public.csw_public_scoreboard_settings;
CREATE TRIGGER csw_public_scoreboard_settings_updated_at
BEFORE UPDATE ON public.csw_public_scoreboard_settings
FOR EACH ROW EXECUTE FUNCTION public.update_updated_at_column();
