-- Athletics growth suite: record book, scouting, playing time, highlight reels,
-- sponsor fulfillment, concessions, facility maintenance, surveys, trip packets,
-- athlete development reports, mentor network, weather thresholds, and FAQ.
-- Record-keeping only. No payment processing is added.

-- ---------------------------------------------------------------------------
-- All-time record book and championship wall
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.csw_record_book (
  id uuid PRIMARY KEY DEFAULT extensions.gen_random_uuid(),
  sport text NOT NULL CHECK (char_length(sport) BETWEEN 1 AND 120),
  category text NOT NULL DEFAULT 'record'
    CHECK (category IN ('record', 'championship', 'milestone')),
  title text NOT NULL CHECK (char_length(title) BETWEEN 1 AND 240),
  athlete_name text NOT NULL DEFAULT '' CHECK (char_length(athlete_name) <= 200),
  team_name text NOT NULL DEFAULT '' CHECK (char_length(team_name) <= 200),
  season text NOT NULL DEFAULT '' CHECK (char_length(season) <= 80),
  year integer CHECK (year IS NULL OR (year BETWEEN 1900 AND 2200)),
  value text NOT NULL DEFAULT '' CHECK (char_length(value) <= 200),
  notes text NOT NULL DEFAULT '' CHECK (char_length(notes) <= 4000),
  public_visible boolean NOT NULL DEFAULT true,
  sort_order integer NOT NULL DEFAULT 0,
  created_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  created_at timestamp with time zone NOT NULL DEFAULT now(),
  updated_at timestamp with time zone NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_csw_record_book_public
ON public.csw_record_book (public_visible, sport, category, sort_order, year DESC);

ALTER TABLE public.csw_record_book ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.csw_record_book FORCE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.csw_record_book FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.csw_record_book TO authenticated;

DROP POLICY IF EXISTS "Staff read record book" ON public.csw_record_book;
CREATE POLICY "Staff read record book"
ON public.csw_record_book FOR SELECT TO authenticated
USING (public.is_csw_staff());

DROP POLICY IF EXISTS "ADs manage record book" ON public.csw_record_book;
CREATE POLICY "ADs manage record book"
ON public.csw_record_book FOR ALL TO authenticated
USING (public.is_csw_ad_user())
WITH CHECK (public.is_csw_ad_user());

-- ---------------------------------------------------------------------------
-- Opponent scouting board (private to staff)
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.csw_scouting_reports (
  id uuid PRIMARY KEY DEFAULT extensions.gen_random_uuid(),
  team_id text NOT NULL CHECK (char_length(team_id) BETWEEN 1 AND 100),
  opponent text NOT NULL CHECK (char_length(opponent) BETWEEN 1 AND 200),
  game_date date,
  tendencies text NOT NULL DEFAULT '' CHECK (char_length(tendencies) <= 4000),
  key_players text NOT NULL DEFAULT '' CHECK (char_length(key_players) <= 4000),
  notes text NOT NULL DEFAULT '' CHECK (char_length(notes) <= 4000),
  created_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  created_at timestamp with time zone NOT NULL DEFAULT now(),
  updated_at timestamp with time zone NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_csw_scouting_reports_team
ON public.csw_scouting_reports (team_id, game_date DESC, opponent);

ALTER TABLE public.csw_scouting_reports ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.csw_scouting_reports FORCE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.csw_scouting_reports FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.csw_scouting_reports TO authenticated;

DROP POLICY IF EXISTS "Staff read scouting reports" ON public.csw_scouting_reports;
CREATE POLICY "Staff read scouting reports"
ON public.csw_scouting_reports FOR SELECT TO authenticated
USING (public.is_csw_ad_user() OR public.can_manage_csw_team(team_id));

DROP POLICY IF EXISTS "Coaches manage scouting reports" ON public.csw_scouting_reports;
CREATE POLICY "Coaches manage scouting reports"
ON public.csw_scouting_reports FOR ALL TO authenticated
USING (public.can_manage_csw_team(team_id))
WITH CHECK (public.can_manage_csw_team(team_id));

DROP POLICY IF EXISTS "ADs manage scouting reports" ON public.csw_scouting_reports;
CREATE POLICY "ADs manage scouting reports"
ON public.csw_scouting_reports FOR ALL TO authenticated
USING (public.is_csw_ad_user())
WITH CHECK (public.is_csw_ad_user());

-- ---------------------------------------------------------------------------
-- Playing-time and rotation tracker
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.csw_playing_time_entries (
  id uuid PRIMARY KEY DEFAULT extensions.gen_random_uuid(),
  game_id uuid REFERENCES public.csw_games(id) ON DELETE SET NULL,
  team_id text NOT NULL CHECK (char_length(team_id) BETWEEN 1 AND 100),
  athlete_email text NOT NULL DEFAULT '' CHECK (char_length(athlete_email) <= 320),
  athlete_name text NOT NULL CHECK (char_length(athlete_name) BETWEEN 1 AND 200),
  period text NOT NULL DEFAULT '' CHECK (char_length(period) <= 80),
  minutes numeric(6,2) NOT NULL DEFAULT 0 CHECK (minutes >= 0),
  position text NOT NULL DEFAULT '' CHECK (char_length(position) <= 80),
  notes text NOT NULL DEFAULT '' CHECK (char_length(notes) <= 2000),
  created_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  created_at timestamp with time zone NOT NULL DEFAULT now(),
  updated_at timestamp with time zone NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_csw_playing_time_game
ON public.csw_playing_time_entries (game_id, team_id, athlete_name);
CREATE INDEX IF NOT EXISTS idx_csw_playing_time_team
ON public.csw_playing_time_entries (team_id, created_at DESC);

ALTER TABLE public.csw_playing_time_entries ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.csw_playing_time_entries FORCE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.csw_playing_time_entries FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.csw_playing_time_entries TO authenticated;

DROP POLICY IF EXISTS "Staff read playing time" ON public.csw_playing_time_entries;
CREATE POLICY "Staff read playing time"
ON public.csw_playing_time_entries FOR SELECT TO authenticated
USING (public.is_csw_ad_user() OR public.can_manage_csw_team(team_id));

DROP POLICY IF EXISTS "Coaches manage playing time" ON public.csw_playing_time_entries;
CREATE POLICY "Coaches manage playing time"
ON public.csw_playing_time_entries FOR ALL TO authenticated
USING (public.can_manage_csw_team(team_id))
WITH CHECK (public.can_manage_csw_team(team_id));

DROP POLICY IF EXISTS "ADs manage playing time" ON public.csw_playing_time_entries;
CREATE POLICY "ADs manage playing time"
ON public.csw_playing_time_entries FOR ALL TO authenticated
USING (public.is_csw_ad_user())
WITH CHECK (public.is_csw_ad_user());

-- ---------------------------------------------------------------------------
-- Highlight reel builder
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.csw_highlight_reels (
  id uuid PRIMARY KEY DEFAULT extensions.gen_random_uuid(),
  team_id text NOT NULL DEFAULT '' CHECK (char_length(team_id) <= 100),
  title text NOT NULL CHECK (char_length(title) BETWEEN 1 AND 240),
  description text NOT NULL DEFAULT '' CHECK (char_length(description) <= 4000),
  video_url text NOT NULL DEFAULT '' CHECK (char_length(video_url) <= 2000),
  thumbnail_url text NOT NULL DEFAULT '' CHECK (char_length(thumbnail_url) <= 2000),
  clip_ids jsonb NOT NULL DEFAULT '[]'::jsonb,
  public_visible boolean NOT NULL DEFAULT false,
  sort_order integer NOT NULL DEFAULT 0,
  created_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  created_at timestamp with time zone NOT NULL DEFAULT now(),
  updated_at timestamp with time zone NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_csw_highlight_reels_public
ON public.csw_highlight_reels (public_visible, team_id, sort_order);

ALTER TABLE public.csw_highlight_reels ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.csw_highlight_reels FORCE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.csw_highlight_reels FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.csw_highlight_reels TO authenticated;

DROP POLICY IF EXISTS "Staff read highlight reels" ON public.csw_highlight_reels;
CREATE POLICY "Staff read highlight reels"
ON public.csw_highlight_reels FOR SELECT TO authenticated
USING (public.is_csw_ad_user() OR public.can_manage_csw_team(team_id));

DROP POLICY IF EXISTS "Coaches manage highlight reels" ON public.csw_highlight_reels;
CREATE POLICY "Coaches manage highlight reels"
ON public.csw_highlight_reels FOR ALL TO authenticated
USING (public.can_manage_csw_team(team_id))
WITH CHECK (public.can_manage_csw_team(team_id));

DROP POLICY IF EXISTS "ADs manage highlight reels" ON public.csw_highlight_reels;
CREATE POLICY "ADs manage highlight reels"
ON public.csw_highlight_reels FOR ALL TO authenticated
USING (public.is_csw_ad_user())
WITH CHECK (public.is_csw_ad_user());

-- ---------------------------------------------------------------------------
-- Sponsor fulfillment tracker
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.csw_sponsor_deliverables (
  id uuid PRIMARY KEY DEFAULT extensions.gen_random_uuid(),
  sponsor_name text NOT NULL CHECK (char_length(sponsor_name) BETWEEN 1 AND 200),
  package text NOT NULL DEFAULT '' CHECK (char_length(package) <= 120),
  deliverable text NOT NULL CHECK (char_length(deliverable) BETWEEN 1 AND 300),
  due_date date,
  status text NOT NULL DEFAULT 'planned'
    CHECK (status IN ('planned', 'in_progress', 'delivered', 'missed')),
  notes text NOT NULL DEFAULT '' CHECK (char_length(notes) <= 4000),
  created_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  created_at timestamp with time zone NOT NULL DEFAULT now(),
  updated_at timestamp with time zone NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_csw_sponsor_deliverables_due
ON public.csw_sponsor_deliverables (status, due_date, sponsor_name);

ALTER TABLE public.csw_sponsor_deliverables ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.csw_sponsor_deliverables FORCE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.csw_sponsor_deliverables FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.csw_sponsor_deliverables TO authenticated;

DROP POLICY IF EXISTS "ADs manage sponsor deliverables" ON public.csw_sponsor_deliverables;
CREATE POLICY "ADs manage sponsor deliverables"
ON public.csw_sponsor_deliverables FOR ALL TO authenticated
USING (public.is_csw_ad_user())
WITH CHECK (public.is_csw_ad_user());

-- ---------------------------------------------------------------------------
-- Concession inventory and event sales log
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.csw_concession_items (
  id uuid PRIMARY KEY DEFAULT extensions.gen_random_uuid(),
  name text NOT NULL CHECK (char_length(name) BETWEEN 1 AND 200),
  category text NOT NULL DEFAULT '' CHECK (char_length(category) <= 120),
  quantity integer NOT NULL DEFAULT 0 CHECK (quantity >= 0),
  unit text NOT NULL DEFAULT 'unit' CHECK (char_length(unit) <= 40),
  reorder_level integer NOT NULL DEFAULT 0 CHECK (reorder_level >= 0),
  unit_cost_cents integer NOT NULL DEFAULT 0 CHECK (unit_cost_cents >= 0),
  notes text NOT NULL DEFAULT '' CHECK (char_length(notes) <= 2000),
  created_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  created_at timestamp with time zone NOT NULL DEFAULT now(),
  updated_at timestamp with time zone NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_csw_concession_items_low
ON public.csw_concession_items (quantity, reorder_level, name);

ALTER TABLE public.csw_concession_items ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.csw_concession_items FORCE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.csw_concession_items FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.csw_concession_items TO authenticated;

DROP POLICY IF EXISTS "ADs manage concession items" ON public.csw_concession_items;
CREATE POLICY "ADs manage concession items"
ON public.csw_concession_items FOR ALL TO authenticated
USING (public.is_csw_ad_user())
WITH CHECK (public.is_csw_ad_user());

CREATE TABLE IF NOT EXISTS public.csw_concession_sales (
  id uuid PRIMARY KEY DEFAULT extensions.gen_random_uuid(),
  item_id uuid NOT NULL REFERENCES public.csw_concession_items(id) ON DELETE CASCADE,
  event_name text NOT NULL CHECK (char_length(event_name) BETWEEN 1 AND 240),
  sale_date date NOT NULL DEFAULT CURRENT_DATE,
  quantity integer NOT NULL DEFAULT 0 CHECK (quantity > 0),
  unit_price_cents integer NOT NULL DEFAULT 0 CHECK (unit_price_cents >= 0),
  notes text NOT NULL DEFAULT '' CHECK (char_length(notes) <= 2000),
  created_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  created_at timestamp with time zone NOT NULL DEFAULT now(),
  updated_at timestamp with time zone NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_csw_concession_sales_event
ON public.csw_concession_sales (sale_date DESC, event_name);

ALTER TABLE public.csw_concession_sales ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.csw_concession_sales FORCE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.csw_concession_sales FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.csw_concession_sales TO authenticated;

DROP POLICY IF EXISTS "ADs manage concession sales" ON public.csw_concession_sales;
CREATE POLICY "ADs manage concession sales"
ON public.csw_concession_sales FOR ALL TO authenticated
USING (public.is_csw_ad_user())
WITH CHECK (public.is_csw_ad_user());

-- ---------------------------------------------------------------------------
-- Facility maintenance and closure log
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.csw_facility_maintenance (
  id uuid PRIMARY KEY DEFAULT extensions.gen_random_uuid(),
  facility_name text NOT NULL CHECK (char_length(facility_name) BETWEEN 1 AND 200),
  issue text NOT NULL CHECK (char_length(issue) BETWEEN 1 AND 4000),
  priority text NOT NULL DEFAULT 'normal'
    CHECK (priority IN ('low', 'normal', 'high', 'urgent')),
  status text NOT NULL DEFAULT 'open'
    CHECK (status IN ('open', 'in_progress', 'resolved', 'closed')),
  reported_on date NOT NULL DEFAULT CURRENT_DATE,
  resolved_on date,
  notes text NOT NULL DEFAULT '' CHECK (char_length(notes) <= 4000),
  created_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  created_at timestamp with time zone NOT NULL DEFAULT now(),
  updated_at timestamp with time zone NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_csw_facility_maintenance_status
ON public.csw_facility_maintenance (status, priority, reported_on DESC);

ALTER TABLE public.csw_facility_maintenance ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.csw_facility_maintenance FORCE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.csw_facility_maintenance FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.csw_facility_maintenance TO authenticated;

DROP POLICY IF EXISTS "Staff read facility maintenance" ON public.csw_facility_maintenance;
CREATE POLICY "Staff read facility maintenance"
ON public.csw_facility_maintenance FOR SELECT TO authenticated
USING (public.is_csw_staff());

DROP POLICY IF EXISTS "Staff report facility maintenance" ON public.csw_facility_maintenance;
CREATE POLICY "Staff report facility maintenance"
ON public.csw_facility_maintenance FOR INSERT TO authenticated
WITH CHECK (public.is_csw_staff());

DROP POLICY IF EXISTS "ADs manage facility maintenance" ON public.csw_facility_maintenance;
CREATE POLICY "ADs manage facility maintenance"
ON public.csw_facility_maintenance FOR ALL TO authenticated
USING (public.is_csw_ad_user())
WITH CHECK (public.is_csw_ad_user());

-- ---------------------------------------------------------------------------
-- Parent pulse surveys
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.csw_surveys (
  id uuid PRIMARY KEY DEFAULT extensions.gen_random_uuid(),
  title text NOT NULL CHECK (char_length(title) BETWEEN 1 AND 240),
  description text NOT NULL DEFAULT '' CHECK (char_length(description) <= 4000),
  audience text NOT NULL DEFAULT 'families' CHECK (char_length(audience) <= 80),
  opens_on date,
  closes_on date,
  status text NOT NULL DEFAULT 'draft'
    CHECK (status IN ('draft', 'open', 'closed')),
  questions jsonb NOT NULL DEFAULT '[]'::jsonb,
  public_visible boolean NOT NULL DEFAULT false,
  created_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  created_at timestamp with time zone NOT NULL DEFAULT now(),
  updated_at timestamp with time zone NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_csw_surveys_public
ON public.csw_surveys (public_visible, status, opens_on, closes_on);

ALTER TABLE public.csw_surveys ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.csw_surveys FORCE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.csw_surveys FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.csw_surveys TO authenticated;

DROP POLICY IF EXISTS "ADs manage surveys" ON public.csw_surveys;
CREATE POLICY "ADs manage surveys"
ON public.csw_surveys FOR ALL TO authenticated
USING (public.is_csw_ad_user())
WITH CHECK (public.is_csw_ad_user());

CREATE TABLE IF NOT EXISTS public.csw_survey_responses (
  id uuid PRIMARY KEY DEFAULT extensions.gen_random_uuid(),
  survey_id uuid NOT NULL REFERENCES public.csw_surveys(id) ON DELETE CASCADE,
  respondent_name text NOT NULL DEFAULT '' CHECK (char_length(respondent_name) <= 200),
  respondent_email text NOT NULL DEFAULT '' CHECK (char_length(respondent_email) <= 320),
  answers jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamp with time zone NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_csw_survey_responses_survey
ON public.csw_survey_responses (survey_id, created_at DESC);

ALTER TABLE public.csw_survey_responses ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.csw_survey_responses FORCE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.csw_survey_responses FROM PUBLIC, anon, authenticated;
GRANT SELECT ON TABLE public.csw_survey_responses TO authenticated;

DROP POLICY IF EXISTS "ADs read survey responses" ON public.csw_survey_responses;
CREATE POLICY "ADs read survey responses"
ON public.csw_survey_responses FOR SELECT TO authenticated
USING (public.is_csw_ad_user());

-- ---------------------------------------------------------------------------
-- Trip packet and permission status board
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.csw_trip_packets (
  id uuid PRIMARY KEY DEFAULT extensions.gen_random_uuid(),
  team_id text NOT NULL CHECK (char_length(team_id) BETWEEN 1 AND 100),
  title text NOT NULL CHECK (char_length(title) BETWEEN 1 AND 240),
  destination text NOT NULL DEFAULT '' CHECK (char_length(destination) <= 240),
  starts_on date,
  ends_on date,
  itinerary text NOT NULL DEFAULT '' CHECK (char_length(itinerary) <= 8000),
  packing_list text NOT NULL DEFAULT '' CHECK (char_length(packing_list) <= 8000),
  rooming text NOT NULL DEFAULT '' CHECK (char_length(rooming) <= 8000),
  permission_status text NOT NULL DEFAULT 'pending'
    CHECK (permission_status IN ('pending', 'partial', 'complete')),
  emergency_contact text NOT NULL DEFAULT '' CHECK (char_length(emergency_contact) <= 500),
  notes text NOT NULL DEFAULT '' CHECK (char_length(notes) <= 4000),
  created_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  created_at timestamp with time zone NOT NULL DEFAULT now(),
  updated_at timestamp with time zone NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_csw_trip_packets_team
ON public.csw_trip_packets (team_id, starts_on DESC);

ALTER TABLE public.csw_trip_packets ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.csw_trip_packets FORCE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.csw_trip_packets FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.csw_trip_packets TO authenticated;

DROP POLICY IF EXISTS "Staff read trip packets" ON public.csw_trip_packets;
CREATE POLICY "Staff read trip packets"
ON public.csw_trip_packets FOR SELECT TO authenticated
USING (public.is_csw_ad_user() OR public.can_manage_csw_team(team_id));

DROP POLICY IF EXISTS "Coaches manage trip packets" ON public.csw_trip_packets;
CREATE POLICY "Coaches manage trip packets"
ON public.csw_trip_packets FOR ALL TO authenticated
USING (public.can_manage_csw_team(team_id))
WITH CHECK (public.can_manage_csw_team(team_id));

DROP POLICY IF EXISTS "ADs manage trip packets" ON public.csw_trip_packets;
CREATE POLICY "ADs manage trip packets"
ON public.csw_trip_packets FOR ALL TO authenticated
USING (public.is_csw_ad_user())
WITH CHECK (public.is_csw_ad_user());

-- ---------------------------------------------------------------------------
-- Athlete development reports
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.csw_development_reports (
  id uuid PRIMARY KEY DEFAULT extensions.gen_random_uuid(),
  team_id text NOT NULL CHECK (char_length(team_id) BETWEEN 1 AND 100),
  athlete_email text NOT NULL DEFAULT '' CHECK (char_length(athlete_email) <= 320),
  athlete_name text NOT NULL CHECK (char_length(athlete_name) BETWEEN 1 AND 200),
  term text NOT NULL DEFAULT '' CHECK (char_length(term) <= 80),
  strengths text NOT NULL DEFAULT '' CHECK (char_length(strengths) <= 4000),
  growth_areas text NOT NULL DEFAULT '' CHECK (char_length(growth_areas) <= 4000),
  goals text NOT NULL DEFAULT '' CHECK (char_length(goals) <= 4000),
  coach_comments text NOT NULL DEFAULT '' CHECK (char_length(coach_comments) <= 4000),
  status text NOT NULL DEFAULT 'draft' CHECK (status IN ('draft', 'shared')),
  created_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  created_at timestamp with time zone NOT NULL DEFAULT now(),
  updated_at timestamp with time zone NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_csw_development_reports_team
ON public.csw_development_reports (team_id, term, athlete_name);

ALTER TABLE public.csw_development_reports ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.csw_development_reports FORCE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.csw_development_reports FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.csw_development_reports TO authenticated;

DROP POLICY IF EXISTS "Staff read development reports" ON public.csw_development_reports;
CREATE POLICY "Staff read development reports"
ON public.csw_development_reports FOR SELECT TO authenticated
USING (public.is_csw_ad_user() OR public.can_manage_csw_team(team_id));

DROP POLICY IF EXISTS "Coaches manage development reports" ON public.csw_development_reports;
CREATE POLICY "Coaches manage development reports"
ON public.csw_development_reports FOR ALL TO authenticated
USING (public.can_manage_csw_team(team_id))
WITH CHECK (public.can_manage_csw_team(team_id));

DROP POLICY IF EXISTS "ADs manage development reports" ON public.csw_development_reports;
CREATE POLICY "ADs manage development reports"
ON public.csw_development_reports FOR ALL TO authenticated
USING (public.is_csw_ad_user())
WITH CHECK (public.is_csw_ad_user());

-- ---------------------------------------------------------------------------
-- Alumni mentor network
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.csw_mentor_profiles (
  id uuid PRIMARY KEY DEFAULT extensions.gen_random_uuid(),
  full_name text NOT NULL CHECK (char_length(full_name) BETWEEN 1 AND 200),
  graduation_year integer CHECK (graduation_year IS NULL OR (graduation_year BETWEEN 1900 AND 2200)),
  sport text NOT NULL DEFAULT '' CHECK (char_length(sport) <= 120),
  career_field text NOT NULL DEFAULT '' CHECK (char_length(career_field) <= 200),
  employer text NOT NULL DEFAULT '' CHECK (char_length(employer) <= 200),
  location text NOT NULL DEFAULT '' CHECK (char_length(location) <= 200),
  email text NOT NULL DEFAULT '' CHECK (char_length(email) <= 320),
  linkedin_url text NOT NULL DEFAULT '' CHECK (char_length(linkedin_url) <= 2000),
  availability text NOT NULL DEFAULT '' CHECK (char_length(availability) <= 500),
  bio text NOT NULL DEFAULT '' CHECK (char_length(bio) <= 4000),
  status text NOT NULL DEFAULT 'pending'
    CHECK (status IN ('pending', 'approved', 'hidden')),
  public_visible boolean NOT NULL DEFAULT false,
  created_at timestamp with time zone NOT NULL DEFAULT now(),
  updated_at timestamp with time zone NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_csw_mentor_profiles_public
ON public.csw_mentor_profiles (public_visible, status, graduation_year DESC);

ALTER TABLE public.csw_mentor_profiles ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.csw_mentor_profiles FORCE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.csw_mentor_profiles FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.csw_mentor_profiles TO authenticated;

DROP POLICY IF EXISTS "ADs manage mentor profiles" ON public.csw_mentor_profiles;
CREATE POLICY "ADs manage mentor profiles"
ON public.csw_mentor_profiles FOR ALL TO authenticated
USING (public.is_csw_ad_user())
WITH CHECK (public.is_csw_ad_user());

-- ---------------------------------------------------------------------------
-- Weather thresholds and alert log
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.csw_weather_policies (
  id uuid PRIMARY KEY DEFAULT extensions.gen_random_uuid(),
  name text NOT NULL UNIQUE CHECK (char_length(name) BETWEEN 1 AND 120),
  heat_index_c numeric(5,1) NOT NULL DEFAULT 40 CHECK (heat_index_c >= 0),
  lightning_km numeric(5,1) NOT NULL DEFAULT 10 CHECK (lightning_km >= 0),
  aqi integer NOT NULL DEFAULT 150 CHECK (aqi >= 0),
  notes text NOT NULL DEFAULT '' CHECK (char_length(notes) <= 2000),
  updated_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  created_at timestamp with time zone NOT NULL DEFAULT now(),
  updated_at timestamp with time zone NOT NULL DEFAULT now()
);

INSERT INTO public.csw_weather_policies (name, heat_index_c, lightning_km, aqi, notes)
VALUES ('default', 40, 10, 150, 'Default school athletics weather thresholds.')
ON CONFLICT (name) DO NOTHING;

ALTER TABLE public.csw_weather_policies ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.csw_weather_policies FORCE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.csw_weather_policies FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.csw_weather_policies TO authenticated;

DROP POLICY IF EXISTS "Staff read weather policies" ON public.csw_weather_policies;
CREATE POLICY "Staff read weather policies"
ON public.csw_weather_policies FOR SELECT TO authenticated
USING (public.is_csw_staff());

DROP POLICY IF EXISTS "ADs manage weather policies" ON public.csw_weather_policies;
CREATE POLICY "ADs manage weather policies"
ON public.csw_weather_policies FOR ALL TO authenticated
USING (public.is_csw_ad_user())
WITH CHECK (public.is_csw_ad_user());

CREATE TABLE IF NOT EXISTS public.csw_weather_alerts (
  id uuid PRIMARY KEY DEFAULT extensions.gen_random_uuid(),
  policy_id uuid REFERENCES public.csw_weather_policies(id) ON DELETE SET NULL,
  checked_at timestamp with time zone NOT NULL DEFAULT now(),
  heat_index_c numeric(5,1),
  lightning_km numeric(5,1),
  aqi integer,
  status text NOT NULL DEFAULT 'ok' CHECK (status IN ('ok', 'watch', 'alert')),
  action text NOT NULL DEFAULT '' CHECK (char_length(action) <= 500),
  notes text NOT NULL DEFAULT '' CHECK (char_length(notes) <= 2000),
  created_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  created_at timestamp with time zone NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_csw_weather_alerts_checked
ON public.csw_weather_alerts (checked_at DESC, status);

ALTER TABLE public.csw_weather_alerts ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.csw_weather_alerts FORCE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.csw_weather_alerts FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.csw_weather_alerts TO authenticated;

DROP POLICY IF EXISTS "Staff read weather alerts" ON public.csw_weather_alerts;
CREATE POLICY "Staff read weather alerts"
ON public.csw_weather_alerts FOR SELECT TO authenticated
USING (public.is_csw_staff());

DROP POLICY IF EXISTS "Staff log weather alerts" ON public.csw_weather_alerts;
CREATE POLICY "Staff log weather alerts"
ON public.csw_weather_alerts FOR INSERT TO authenticated
WITH CHECK (public.is_csw_staff());

DROP POLICY IF EXISTS "ADs manage weather alerts" ON public.csw_weather_alerts;
CREATE POLICY "ADs manage weather alerts"
ON public.csw_weather_alerts FOR ALL TO authenticated
USING (public.is_csw_ad_user())
WITH CHECK (public.is_csw_ad_user());

-- ---------------------------------------------------------------------------
-- Public FAQ / knowledge base
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.csw_faq_entries (
  id uuid PRIMARY KEY DEFAULT extensions.gen_random_uuid(),
  question text NOT NULL CHECK (char_length(question) BETWEEN 1 AND 300),
  answer text NOT NULL CHECK (char_length(answer) BETWEEN 1 AND 8000),
  category text NOT NULL DEFAULT 'General' CHECK (char_length(category) <= 120),
  sort_order integer NOT NULL DEFAULT 0,
  public_visible boolean NOT NULL DEFAULT true,
  created_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  created_at timestamp with time zone NOT NULL DEFAULT now(),
  updated_at timestamp with time zone NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_csw_faq_entries_public
ON public.csw_faq_entries (public_visible, category, sort_order, question);

ALTER TABLE public.csw_faq_entries ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.csw_faq_entries FORCE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.csw_faq_entries FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.csw_faq_entries TO authenticated;

DROP POLICY IF EXISTS "ADs manage FAQ" ON public.csw_faq_entries;
CREATE POLICY "ADs manage FAQ"
ON public.csw_faq_entries FOR ALL TO authenticated
USING (public.is_csw_ad_user())
WITH CHECK (public.is_csw_ad_user());

-- ---------------------------------------------------------------------------
-- Public hub feed
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.get_csw_athletics_hub()
RETURNS jsonb
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT jsonb_build_object(
    'record_book', COALESCE((
      SELECT jsonb_agg(to_jsonb(entry) ORDER BY entry.sort_order, entry.year DESC NULLS LAST, entry.title)
      FROM (
        SELECT id, sport, category, title, athlete_name, team_name, season, year, value, notes
        FROM public.csw_record_book
        WHERE public_visible = true
        ORDER BY sort_order, year DESC NULLS LAST, title
        LIMIT 200
      ) AS entry
    ), '[]'::jsonb),
    'reels', COALESCE((
      SELECT jsonb_agg(to_jsonb(reel) ORDER BY reel.sort_order, reel.title)
      FROM (
        SELECT id, team_id, title, description, video_url, thumbnail_url, clip_ids
        FROM public.csw_highlight_reels
        WHERE public_visible = true AND video_url <> ''
        ORDER BY sort_order, title
        LIMIT 60
      ) AS reel
    ), '[]'::jsonb),
    'faqs', COALESCE((
      SELECT jsonb_agg(to_jsonb(faq) ORDER BY faq.sort_order, faq.question)
      FROM (
        SELECT id, question, answer, category
        FROM public.csw_faq_entries
        WHERE public_visible = true
        ORDER BY sort_order, question
        LIMIT 200
      ) AS faq
    ), '[]'::jsonb),
    'surveys', COALESCE((
      SELECT jsonb_agg(to_jsonb(survey) ORDER BY survey.opens_on DESC NULLS LAST, survey.title)
      FROM (
        SELECT id, title, description, audience, opens_on, closes_on, questions
        FROM public.csw_surveys
        WHERE public_visible = true
          AND status = 'open'
          AND (opens_on IS NULL OR opens_on <= CURRENT_DATE)
          AND (closes_on IS NULL OR closes_on >= CURRENT_DATE)
        ORDER BY opens_on DESC NULLS LAST, title
        LIMIT 20
      ) AS survey
    ), '[]'::jsonb),
    'mentors', COALESCE((
      SELECT jsonb_agg(to_jsonb(mentor) ORDER BY mentor.graduation_year DESC NULLS LAST, mentor.full_name)
      FROM (
        SELECT id, full_name, graduation_year, sport, career_field, employer, location, email,
               linkedin_url, availability, bio
        FROM public.csw_mentor_profiles
        WHERE public_visible = true AND status = 'approved'
        ORDER BY graduation_year DESC NULLS LAST, full_name
        LIMIT 200
      ) AS mentor
    ), '[]'::jsonb)
  );
$$;

REVOKE ALL ON FUNCTION public.get_csw_athletics_hub() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.get_csw_athletics_hub() TO anon, authenticated;

CREATE OR REPLACE FUNCTION public.submit_csw_survey_response(
  p_survey_id uuid,
  p_name text DEFAULT '',
  p_email text DEFAULT '',
  p_answers jsonb DEFAULT '{}'::jsonb
)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  survey_row public.csw_surveys%ROWTYPE;
  response_id uuid;
  clean_email text := lower(trim(COALESCE(p_email, '')));
BEGIN
  SELECT * INTO survey_row
  FROM public.csw_surveys
  WHERE id = p_survey_id
    AND public_visible = true
    AND status = 'open'
    AND (opens_on IS NULL OR opens_on <= CURRENT_DATE)
    AND (closes_on IS NULL OR closes_on >= CURRENT_DATE);

  IF NOT FOUND THEN
    RAISE EXCEPTION 'This survey is not open.' USING ERRCODE = 'check_violation';
  END IF;

  IF clean_email <> '' AND EXISTS (
    SELECT 1 FROM public.csw_survey_responses
    WHERE survey_id = p_survey_id AND lower(respondent_email) = clean_email
  ) THEN
    RAISE EXCEPTION 'A response from this email already exists.' USING ERRCODE = 'unique_violation';
  END IF;

  INSERT INTO public.csw_survey_responses (survey_id, respondent_name, respondent_email, answers)
  VALUES (p_survey_id, left(COALESCE(p_name, ''), 200), left(clean_email, 320), COALESCE(p_answers, '{}'::jsonb))
  RETURNING id INTO response_id;

  RETURN response_id;
END;
$$;

REVOKE ALL ON FUNCTION public.submit_csw_survey_response(uuid, text, text, jsonb) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.submit_csw_survey_response(uuid, text, text, jsonb) TO anon, authenticated;

CREATE OR REPLACE FUNCTION public.submit_csw_mentor_profile(
  p_full_name text,
  p_graduation_year integer DEFAULT NULL,
  p_sport text DEFAULT '',
  p_career_field text DEFAULT '',
  p_employer text DEFAULT '',
  p_location text DEFAULT '',
  p_email text DEFAULT '',
  p_linkedin_url text DEFAULT '',
  p_availability text DEFAULT '',
  p_bio text DEFAULT ''
)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  mentor_id uuid;
BEGIN
  IF char_length(trim(COALESCE(p_full_name, ''))) < 1 THEN
    RAISE EXCEPTION 'Name is required.' USING ERRCODE = 'check_violation';
  END IF;
  IF char_length(trim(COALESCE(p_email, ''))) < 3 OR position('@' in p_email) = 0 THEN
    RAISE EXCEPTION 'A valid email is required.' USING ERRCODE = 'check_violation';
  END IF;

  INSERT INTO public.csw_mentor_profiles (
    full_name, graduation_year, sport, career_field, employer, location, email,
    linkedin_url, availability, bio, status, public_visible
  ) VALUES (
    left(trim(p_full_name), 200), p_graduation_year, left(COALESCE(p_sport, ''), 120),
    left(COALESCE(p_career_field, ''), 200), left(COALESCE(p_employer, ''), 200),
    left(COALESCE(p_location, ''), 200), left(trim(p_email), 320),
    left(COALESCE(p_linkedin_url, ''), 2000), left(COALESCE(p_availability, ''), 500),
    left(COALESCE(p_bio, ''), 4000), 'pending', false
  )
  RETURNING id INTO mentor_id;

  RETURN mentor_id;
END;
$$;

REVOKE ALL ON FUNCTION public.submit_csw_mentor_profile(text, integer, text, text, text, text, text, text, text, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.submit_csw_mentor_profile(text, integer, text, text, text, text, text, text, text, text) TO anon, authenticated;

-- ---------------------------------------------------------------------------
-- Updated-at triggers
-- ---------------------------------------------------------------------------
DO $$
DECLARE
  table_name text;
BEGIN
  FOREACH table_name IN ARRAY ARRAY[
    'csw_record_book', 'csw_scouting_reports', 'csw_playing_time_entries',
    'csw_highlight_reels', 'csw_sponsor_deliverables', 'csw_concession_items',
    'csw_concession_sales', 'csw_facility_maintenance', 'csw_surveys',
    'csw_trip_packets', 'csw_development_reports', 'csw_mentor_profiles',
    'csw_weather_policies', 'csw_faq_entries'
  ] LOOP
    EXECUTE format('DROP TRIGGER IF EXISTS %I_updated_at ON public.%I', table_name, table_name);
    EXECUTE format(
      'CREATE TRIGGER %I_updated_at BEFORE UPDATE ON public.%I FOR EACH ROW EXECUTE FUNCTION public.update_updated_at_column()',
      table_name, table_name
    );
  END LOOP;
END;
$$;
