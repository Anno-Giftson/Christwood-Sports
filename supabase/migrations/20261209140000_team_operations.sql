-- Tryouts, player stats, volunteers/transport, facilities, practice plans,
-- equipment, awards, family photo submissions, and alumni honors.

CREATE TABLE IF NOT EXISTS public.csw_tryout_templates (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  team_id text,
  name text NOT NULL CHECK (char_length(name) BETWEEN 1 AND 120),
  criteria jsonb NOT NULL
    CHECK (jsonb_typeof(criteria) = 'array'
      AND jsonb_array_length(criteria) BETWEEN 1 AND 20
      AND pg_column_size(criteria) <= 20000),
  is_shared boolean NOT NULL DEFAULT false,
  created_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  created_at timestamp with time zone NOT NULL DEFAULT now(),
  updated_at timestamp with time zone NOT NULL DEFAULT now()
);

ALTER TABLE public.csw_tryout_templates ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.csw_tryout_templates FORCE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.csw_tryout_templates FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.csw_tryout_templates TO authenticated;

DROP POLICY IF EXISTS "Staff read tryout templates" ON public.csw_tryout_templates;
CREATE POLICY "Staff read tryout templates"
ON public.csw_tryout_templates FOR SELECT TO authenticated
USING (
  public.is_csw_ad_user()
  OR created_by = (SELECT auth.uid())
  OR (team_id IS NOT NULL AND public.can_manage_csw_team(team_id))
  OR is_shared
);

DROP POLICY IF EXISTS "Staff manage tryout templates" ON public.csw_tryout_templates;
CREATE POLICY "Staff manage tryout templates"
ON public.csw_tryout_templates FOR ALL TO authenticated
USING (
  public.is_csw_ad_user()
  OR created_by = (SELECT auth.uid())
  OR (team_id IS NOT NULL AND public.can_manage_csw_team(team_id))
)
WITH CHECK (
  created_by = (SELECT auth.uid())
  AND (
    public.is_csw_ad_user()
    OR (team_id IS NOT NULL AND public.can_manage_csw_team(team_id))
  )
);

CREATE TABLE IF NOT EXISTS public.csw_tryout_evaluations (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  team_id text NOT NULL CHECK (char_length(team_id) BETWEEN 1 AND 100),
  template_id uuid REFERENCES public.csw_tryout_templates(id) ON DELETE SET NULL,
  student_email text NOT NULL CHECK (char_length(student_email) BETWEEN 3 AND 320),
  student_name text NOT NULL DEFAULT '' CHECK (char_length(student_name) <= 200),
  evaluator_id uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  scores jsonb NOT NULL DEFAULT '{}'::jsonb
    CHECK (jsonb_typeof(scores) = 'object' AND pg_column_size(scores) <= 10000),
  notes text NOT NULL DEFAULT '' CHECK (char_length(notes) <= 2000),
  status text NOT NULL DEFAULT 'pending'
    CHECK (status IN ('pending', 'selected', 'waitlist', 'not_selected')),
  created_at timestamp with time zone NOT NULL DEFAULT now(),
  updated_at timestamp with time zone NOT NULL DEFAULT now(),
  UNIQUE (team_id, template_id, student_email, evaluator_id)
);

CREATE INDEX IF NOT EXISTS idx_csw_tryout_evaluations_team
ON public.csw_tryout_evaluations (team_id, status, updated_at DESC);

ALTER TABLE public.csw_tryout_evaluations ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.csw_tryout_evaluations FORCE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.csw_tryout_evaluations FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.csw_tryout_evaluations TO authenticated;

DROP POLICY IF EXISTS "Staff manage tryout evaluations" ON public.csw_tryout_evaluations;
CREATE POLICY "Staff manage tryout evaluations"
ON public.csw_tryout_evaluations FOR ALL TO authenticated
USING (public.is_csw_ad_user() OR public.can_manage_csw_team(team_id))
WITH CHECK (public.is_csw_ad_user() OR public.can_manage_csw_team(team_id));

CREATE TABLE IF NOT EXISTS public.csw_player_stats (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  team_id text NOT NULL CHECK (char_length(team_id) BETWEEN 1 AND 100),
  game_id text NOT NULL DEFAULT '' CHECK (char_length(game_id) <= 100),
  student_email text NOT NULL CHECK (char_length(student_email) BETWEEN 3 AND 320),
  student_name text NOT NULL DEFAULT '' CHECK (char_length(student_name) <= 200),
  stats jsonb NOT NULL DEFAULT '{}'::jsonb
    CHECK (jsonb_typeof(stats) = 'object' AND pg_column_size(stats) <= 10000),
  updated_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  updated_at timestamp with time zone NOT NULL DEFAULT now(),
  UNIQUE (team_id, game_id, student_email)
);

CREATE INDEX IF NOT EXISTS idx_csw_player_stats_team
ON public.csw_player_stats (team_id, updated_at DESC);

ALTER TABLE public.csw_player_stats ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.csw_player_stats FORCE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.csw_player_stats FROM PUBLIC, anon, authenticated;
GRANT SELECT ON TABLE public.csw_player_stats TO authenticated;
GRANT INSERT, UPDATE, DELETE ON TABLE public.csw_player_stats TO authenticated;

DROP POLICY IF EXISTS "Public reads player stats" ON public.csw_player_stats;
DROP POLICY IF EXISTS "Staff read player stats" ON public.csw_player_stats;
CREATE POLICY "Staff read player stats"
ON public.csw_player_stats FOR SELECT TO authenticated
USING (public.is_csw_ad_user() OR public.can_manage_csw_team(team_id));

DROP POLICY IF EXISTS "Staff manage player stats" ON public.csw_player_stats;
CREATE POLICY "Staff manage player stats"
ON public.csw_player_stats FOR ALL TO authenticated
USING (public.is_csw_ad_user() OR public.can_manage_csw_team(team_id))
WITH CHECK (public.is_csw_ad_user() OR public.can_manage_csw_team(team_id));

CREATE TABLE IF NOT EXISTS public.csw_volunteer_events (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  team_id text NOT NULL CHECK (char_length(team_id) BETWEEN 1 AND 100),
  title text NOT NULL CHECK (char_length(title) BETWEEN 1 AND 160),
  event_date date NOT NULL,
  location text NOT NULL DEFAULT '' CHECK (char_length(location) <= 500),
  roles jsonb NOT NULL DEFAULT '[]'::jsonb
    CHECK (jsonb_typeof(roles) = 'array' AND pg_column_size(roles) <= 8000),
  notes text NOT NULL DEFAULT '' CHECK (char_length(notes) <= 2000),
  created_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  created_at timestamp with time zone NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_csw_volunteer_events_team_date
ON public.csw_volunteer_events (team_id, event_date);

ALTER TABLE public.csw_volunteer_events ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.csw_volunteer_events FORCE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.csw_volunteer_events FROM PUBLIC, anon, authenticated;
GRANT SELECT (id, team_id, title, event_date, location, roles, notes, created_at) ON TABLE public.csw_volunteer_events TO anon;
GRANT SELECT ON TABLE public.csw_volunteer_events TO authenticated;
GRANT INSERT, UPDATE, DELETE ON TABLE public.csw_volunteer_events TO authenticated;

DROP POLICY IF EXISTS "Public reads volunteer events" ON public.csw_volunteer_events;
CREATE POLICY "Public reads volunteer events"
ON public.csw_volunteer_events FOR SELECT TO anon, authenticated
USING (true);

DROP POLICY IF EXISTS "Staff manage volunteer events" ON public.csw_volunteer_events;
CREATE POLICY "Staff manage volunteer events"
ON public.csw_volunteer_events FOR ALL TO authenticated
USING (public.is_csw_ad_user() OR public.can_manage_csw_team(team_id))
WITH CHECK (public.is_csw_ad_user() OR public.can_manage_csw_team(team_id));

CREATE TABLE IF NOT EXISTS public.csw_volunteer_signups (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  event_id uuid NOT NULL REFERENCES public.csw_volunteer_events(id) ON DELETE CASCADE,
  team_id text NOT NULL CHECK (char_length(team_id) BETWEEN 1 AND 100),
  role text NOT NULL DEFAULT '' CHECK (char_length(role) <= 120),
  name text NOT NULL CHECK (char_length(name) BETWEEN 1 AND 160),
  email text NOT NULL CHECK (char_length(email) BETWEEN 3 AND 320),
  phone text NOT NULL DEFAULT '' CHECK (char_length(phone) <= 100),
  notes text NOT NULL DEFAULT '' CHECK (char_length(notes) <= 1000),
  status text NOT NULL DEFAULT 'pending'
    CHECK (status IN ('pending', 'confirmed', 'declined')),
  created_at timestamp with time zone NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_csw_volunteer_signups_event
ON public.csw_volunteer_signups (event_id, created_at DESC);

ALTER TABLE public.csw_volunteer_signups ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.csw_volunteer_signups FORCE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.csw_volunteer_signups FROM PUBLIC, anon, authenticated;
GRANT SELECT, UPDATE, DELETE ON TABLE public.csw_volunteer_signups TO authenticated;
GRANT INSERT ON TABLE public.csw_volunteer_signups TO anon, authenticated;

DROP POLICY IF EXISTS "Visitors sign up for volunteer events" ON public.csw_volunteer_signups;
CREATE POLICY "Visitors sign up for volunteer events"
ON public.csw_volunteer_signups FOR INSERT TO anon, authenticated
WITH CHECK (
  status = 'pending'
  AND EXISTS (
    SELECT 1 FROM public.csw_volunteer_events AS event
    WHERE event.id = event_id AND event.team_id = team_id
  )
);

DROP POLICY IF EXISTS "Staff read volunteer signups" ON public.csw_volunteer_signups;
CREATE POLICY "Staff read volunteer signups"
ON public.csw_volunteer_signups FOR SELECT TO authenticated
USING (public.is_csw_ad_user() OR public.can_manage_csw_team(team_id));

DROP POLICY IF EXISTS "Staff update volunteer signups" ON public.csw_volunteer_signups;
CREATE POLICY "Staff update volunteer signups"
ON public.csw_volunteer_signups FOR UPDATE TO authenticated
USING (public.is_csw_ad_user() OR public.can_manage_csw_team(team_id))
WITH CHECK (public.is_csw_ad_user() OR public.can_manage_csw_team(team_id));

DROP POLICY IF EXISTS "Staff delete volunteer signups" ON public.csw_volunteer_signups;
CREATE POLICY "Staff delete volunteer signups"
ON public.csw_volunteer_signups FOR DELETE TO authenticated
USING (public.is_csw_ad_user() OR public.can_manage_csw_team(team_id));

CREATE TABLE IF NOT EXISTS public.csw_facilities (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name text NOT NULL CHECK (char_length(name) BETWEEN 1 AND 160),
  location text NOT NULL DEFAULT '' CHECK (char_length(location) <= 500),
  description text NOT NULL DEFAULT '' CHECK (char_length(description) <= 2000),
  capacity integer CHECK (capacity IS NULL OR capacity BETWEEN 0 AND 100000),
  is_active boolean NOT NULL DEFAULT true,
  created_at timestamp with time zone NOT NULL DEFAULT now()
);

ALTER TABLE public.csw_facilities ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.csw_facilities FORCE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.csw_facilities FROM PUBLIC, anon, authenticated;
GRANT SELECT ON TABLE public.csw_facilities TO anon, authenticated;
GRANT INSERT, UPDATE, DELETE ON TABLE public.csw_facilities TO authenticated;

DROP POLICY IF EXISTS "Public reads facilities" ON public.csw_facilities;
CREATE POLICY "Public reads facilities"
ON public.csw_facilities FOR SELECT TO anon, authenticated
USING (is_active);

DROP POLICY IF EXISTS "ADs manage facilities" ON public.csw_facilities;
CREATE POLICY "ADs manage facilities"
ON public.csw_facilities FOR ALL TO authenticated
USING (public.is_csw_ad_user())
WITH CHECK (public.is_csw_ad_user());

CREATE TABLE IF NOT EXISTS public.csw_facility_bookings (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  facility_id uuid NOT NULL REFERENCES public.csw_facilities(id) ON DELETE CASCADE,
  team_id text NOT NULL CHECK (char_length(team_id) BETWEEN 1 AND 100),
  title text NOT NULL CHECK (char_length(title) BETWEEN 1 AND 160),
  starts_at timestamp with time zone NOT NULL,
  ends_at timestamp with time zone NOT NULL,
  status text NOT NULL DEFAULT 'pending'
    CHECK (status IN ('pending', 'approved', 'cancelled')),
  requested_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  notes text NOT NULL DEFAULT '' CHECK (char_length(notes) <= 2000),
  created_at timestamp with time zone NOT NULL DEFAULT now(),
  CHECK (ends_at > starts_at)
);

CREATE INDEX IF NOT EXISTS idx_csw_facility_bookings_facility_time
ON public.csw_facility_bookings (facility_id, starts_at, ends_at);

ALTER TABLE public.csw_facility_bookings ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.csw_facility_bookings FORCE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.csw_facility_bookings FROM PUBLIC, anon, authenticated;
GRANT SELECT ON TABLE public.csw_facility_bookings TO authenticated;
GRANT INSERT, UPDATE, DELETE ON TABLE public.csw_facility_bookings TO authenticated;

DROP POLICY IF EXISTS "Public reads approved facility bookings" ON public.csw_facility_bookings;

DROP POLICY IF EXISTS "Staff manage facility bookings" ON public.csw_facility_bookings;
CREATE POLICY "Staff manage facility bookings"
ON public.csw_facility_bookings FOR ALL TO authenticated
USING (public.is_csw_ad_user() OR public.can_manage_csw_team(team_id))
WITH CHECK (public.is_csw_ad_user() OR public.can_manage_csw_team(team_id));

CREATE OR REPLACE FUNCTION public.csw_check_facility_booking_conflict()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $function$
BEGIN
  IF NEW.status = 'approved' AND EXISTS (
    SELECT 1
    FROM public.csw_facility_bookings AS booking
    WHERE booking.facility_id = NEW.facility_id
      AND booking.status = 'approved'
      AND booking.id <> NEW.id
      AND pg_catalog.tstzrange(booking.starts_at, booking.ends_at, '[)')
          && pg_catalog.tstzrange(NEW.starts_at, NEW.ends_at, '[)')
  ) THEN
    RAISE EXCEPTION 'That facility is already booked for the selected time.' USING ERRCODE = 'P0001';
  END IF;
  RETURN NEW;
END;
$function$;

DROP TRIGGER IF EXISTS csw_facility_booking_conflict ON public.csw_facility_bookings;
CREATE TRIGGER csw_facility_booking_conflict
BEFORE INSERT OR UPDATE OF facility_id, starts_at, ends_at, status
ON public.csw_facility_bookings
FOR EACH ROW EXECUTE FUNCTION public.csw_check_facility_booking_conflict();

CREATE TABLE IF NOT EXISTS public.csw_practice_plans (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  team_id text NOT NULL CHECK (char_length(team_id) BETWEEN 1 AND 100),
  title text NOT NULL CHECK (char_length(title) BETWEEN 1 AND 160),
  plan_date date NOT NULL,
  focus text NOT NULL DEFAULT '' CHECK (char_length(focus) <= 500),
  drills jsonb NOT NULL DEFAULT '[]'::jsonb
    CHECK (jsonb_typeof(drills) = 'array' AND pg_column_size(drills) <= 20000),
  notes text NOT NULL DEFAULT '' CHECK (char_length(notes) <= 4000),
  created_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  created_at timestamp with time zone NOT NULL DEFAULT now(),
  updated_at timestamp with time zone NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_csw_practice_plans_team_date
ON public.csw_practice_plans (team_id, plan_date DESC);

ALTER TABLE public.csw_practice_plans ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.csw_practice_plans FORCE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.csw_practice_plans FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.csw_practice_plans TO authenticated;

DROP POLICY IF EXISTS "Staff manage practice plans" ON public.csw_practice_plans;
CREATE POLICY "Staff manage practice plans"
ON public.csw_practice_plans FOR ALL TO authenticated
USING (public.is_csw_ad_user() OR public.can_manage_csw_team(team_id))
WITH CHECK (public.is_csw_ad_user() OR public.can_manage_csw_team(team_id));

CREATE TABLE IF NOT EXISTS public.csw_equipment (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  team_id text NOT NULL CHECK (char_length(team_id) BETWEEN 1 AND 100),
  name text NOT NULL CHECK (char_length(name) BETWEEN 1 AND 160),
  category text NOT NULL DEFAULT '' CHECK (char_length(category) <= 80),
  size text NOT NULL DEFAULT '' CHECK (char_length(size) <= 80),
  quantity integer NOT NULL DEFAULT 1 CHECK (quantity BETWEEN 0 AND 100000),
  assigned_to text NOT NULL DEFAULT '' CHECK (char_length(assigned_to) <= 200),
  status text NOT NULL DEFAULT 'available'
    CHECK (status IN ('available', 'checked_out', 'maintenance', 'retired')),
  notes text NOT NULL DEFAULT '' CHECK (char_length(notes) <= 2000),
  updated_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  updated_at timestamp with time zone NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_csw_equipment_team
ON public.csw_equipment (team_id, status, updated_at DESC);

ALTER TABLE public.csw_equipment ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.csw_equipment FORCE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.csw_equipment FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.csw_equipment TO authenticated;

DROP POLICY IF EXISTS "Staff manage equipment" ON public.csw_equipment;
CREATE POLICY "Staff manage equipment"
ON public.csw_equipment FOR ALL TO authenticated
USING (public.is_csw_ad_user() OR public.can_manage_csw_team(team_id))
WITH CHECK (public.is_csw_ad_user() OR public.can_manage_csw_team(team_id));

CREATE TABLE IF NOT EXISTS public.csw_awards (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  team_id text NOT NULL CHECK (char_length(team_id) BETWEEN 1 AND 100),
  student_email text NOT NULL DEFAULT '' CHECK (char_length(student_email) <= 320),
  student_name text NOT NULL CHECK (char_length(student_name) BETWEEN 1 AND 200),
  award text NOT NULL CHECK (char_length(award) BETWEEN 1 AND 160),
  season text NOT NULL DEFAULT '' CHECK (char_length(season) <= 80),
  award_year integer NOT NULL CHECK (award_year BETWEEN 1900 AND 2200),
  notes text NOT NULL DEFAULT '' CHECK (char_length(notes) <= 2000),
  created_at timestamp with time zone NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_csw_awards_team_year
ON public.csw_awards (team_id, award_year DESC);

ALTER TABLE public.csw_awards ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.csw_awards FORCE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.csw_awards FROM PUBLIC, anon, authenticated;
GRANT SELECT (id, team_id, student_name, award, season, award_year, notes, created_at) ON TABLE public.csw_awards TO anon;
GRANT SELECT ON TABLE public.csw_awards TO authenticated;
GRANT INSERT, UPDATE, DELETE ON TABLE public.csw_awards TO authenticated;

DROP POLICY IF EXISTS "Public reads awards" ON public.csw_awards;
CREATE POLICY "Public reads awards"
ON public.csw_awards FOR SELECT TO anon, authenticated
USING (true);

DROP POLICY IF EXISTS "Staff manage awards" ON public.csw_awards;
CREATE POLICY "Staff manage awards"
ON public.csw_awards FOR ALL TO authenticated
USING (public.is_csw_ad_user() OR public.can_manage_csw_team(team_id))
WITH CHECK (public.is_csw_ad_user() OR public.can_manage_csw_team(team_id));

CREATE TABLE IF NOT EXISTS public.csw_photo_submissions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  team_id text NOT NULL CHECK (char_length(team_id) BETWEEN 1 AND 100),
  storage_path text NOT NULL CHECK (char_length(storage_path) BETWEEN 1 AND 500),
  caption text NOT NULL DEFAULT '' CHECK (char_length(caption) <= 500),
  media_type text NOT NULL DEFAULT 'image' CHECK (media_type IN ('image', 'video')),
  submitted_by text NOT NULL DEFAULT '' CHECK (char_length(submitted_by) <= 200),
  status text NOT NULL DEFAULT 'pending'
    CHECK (status IN ('pending', 'approved', 'rejected')),
  reviewed_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  reviewed_at timestamp with time zone,
  created_at timestamp with time zone NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_csw_photo_submissions_status
ON public.csw_photo_submissions (status, created_at DESC);

ALTER TABLE public.csw_photo_submissions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.csw_photo_submissions FORCE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.csw_photo_submissions FROM PUBLIC, anon, authenticated;
GRANT SELECT (id, team_id, storage_path, caption, media_type, status, created_at) ON TABLE public.csw_photo_submissions TO anon;
GRANT SELECT ON TABLE public.csw_photo_submissions TO authenticated;
GRANT INSERT ON TABLE public.csw_photo_submissions TO anon, authenticated;
GRANT UPDATE, DELETE ON TABLE public.csw_photo_submissions TO authenticated;

DROP POLICY IF EXISTS "Public reads approved photo submissions" ON public.csw_photo_submissions;
CREATE POLICY "Public reads approved photo submissions"
ON public.csw_photo_submissions FOR SELECT TO anon, authenticated
USING (status = 'approved');

DROP POLICY IF EXISTS "Visitors submit photos for review" ON public.csw_photo_submissions;
CREATE POLICY "Visitors submit photos for review"
ON public.csw_photo_submissions FOR INSERT TO anon, authenticated
WITH CHECK (status = 'pending');

DROP POLICY IF EXISTS "Staff read photo submissions" ON public.csw_photo_submissions;
CREATE POLICY "Staff read photo submissions"
ON public.csw_photo_submissions FOR SELECT TO authenticated
USING (public.is_csw_ad_user() OR public.can_manage_csw_team(team_id));

DROP POLICY IF EXISTS "Staff review photo submissions" ON public.csw_photo_submissions;
CREATE POLICY "Staff review photo submissions"
ON public.csw_photo_submissions FOR UPDATE TO authenticated
USING (public.is_csw_ad_user() OR public.can_manage_csw_team(team_id))
WITH CHECK (public.is_csw_ad_user() OR public.can_manage_csw_team(team_id));

DROP POLICY IF EXISTS "Staff delete photo submissions" ON public.csw_photo_submissions;
CREATE POLICY "Staff delete photo submissions"
ON public.csw_photo_submissions FOR DELETE TO authenticated
USING (public.is_csw_ad_user() OR public.can_manage_csw_team(team_id));

INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES (
  'photo-submissions',
  'photo-submissions',
  true,
  26214400,
  ARRAY['image/jpeg', 'image/png', 'image/webp', 'image/gif', 'video/mp4', 'video/quicktime']
)
ON CONFLICT (id) DO UPDATE SET
  public = EXCLUDED.public,
  file_size_limit = EXCLUDED.file_size_limit,
  allowed_mime_types = EXCLUDED.allowed_mime_types;

DROP POLICY IF EXISTS "Visitors upload photo submissions" ON storage.objects;
CREATE POLICY "Visitors upload photo submissions"
ON storage.objects FOR INSERT TO anon, authenticated
WITH CHECK (
  bucket_id = 'photo-submissions'
  AND pg_catalog.array_length(storage.foldername(name), 1) >= 3
);

DROP POLICY IF EXISTS "Public reads photo submission files" ON storage.objects;
CREATE POLICY "Public reads photo submission files"
ON storage.objects FOR SELECT TO anon, authenticated
USING (bucket_id = 'photo-submissions');

DROP POLICY IF EXISTS "Staff delete photo submission files" ON storage.objects;
CREATE POLICY "Staff delete photo submission files"
ON storage.objects FOR DELETE TO authenticated
USING (bucket_id = 'photo-submissions' AND public.is_csw_ad_user());

CREATE TABLE IF NOT EXISTS public.csw_alumni_honors (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name text NOT NULL CHECK (char_length(name) BETWEEN 1 AND 200),
  graduation_year integer CHECK (graduation_year IS NULL OR graduation_year BETWEEN 1900 AND 2200),
  sport text NOT NULL DEFAULT '' CHECK (char_length(sport) <= 160),
  honor text NOT NULL DEFAULT '' CHECK (char_length(honor) <= 300),
  bio text NOT NULL DEFAULT '' CHECK (char_length(bio) <= 4000),
  photo_url text NOT NULL DEFAULT '' CHECK (char_length(photo_url) <= 2000),
  created_at timestamp with time zone NOT NULL DEFAULT now()
);

ALTER TABLE public.csw_alumni_honors ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.csw_alumni_honors FORCE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.csw_alumni_honors FROM PUBLIC, anon, authenticated;
GRANT SELECT ON TABLE public.csw_alumni_honors TO anon, authenticated;
GRANT INSERT, UPDATE, DELETE ON TABLE public.csw_alumni_honors TO authenticated;

DROP POLICY IF EXISTS "Public reads alumni honors" ON public.csw_alumni_honors;
CREATE POLICY "Public reads alumni honors"
ON public.csw_alumni_honors FOR SELECT TO anon, authenticated
USING (true);

DROP POLICY IF EXISTS "ADs manage alumni honors" ON public.csw_alumni_honors;
CREATE POLICY "ADs manage alumni honors"
ON public.csw_alumni_honors FOR ALL TO authenticated
USING (public.is_csw_ad_user())
WITH CHECK (public.is_csw_ad_user());

NOTIFY pgrst, 'reload schema';
