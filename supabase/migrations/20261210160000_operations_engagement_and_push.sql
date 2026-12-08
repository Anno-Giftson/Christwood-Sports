-- Operations, engagement, and push support for the features shipped with the
-- 2026-12-10 portal update. All changes are additive.

-- ---------------------------------------------------------------------------
-- Notification preference mapping and push recipient helpers
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.csw_notification_enabled(p_user_id uuid, p_kind text)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $function$
  SELECT CASE
    WHEN p_user_id IS NULL THEN false
    ELSE COALESCE((
      SELECT CASE
        WHEN preferences.notification_preferences ? mapping.pref_key
          THEN lower(COALESCE(preferences.notification_preferences ->> mapping.pref_key, 'true')) <> 'false'
        ELSE true
      END
      FROM public.csw_user_preferences AS preferences
      WHERE preferences.user_id = p_user_id
    ), true)
  END
  FROM (
    SELECT CASE
      WHEN p_kind IN ('form_submission', 'page_form_submission') THEN 'forms'
      WHEN p_kind IN ('volunteer_signup', 'volunteer_reminder', 'game_volunteer') THEN 'volunteer'
      WHEN p_kind = 'photo_submission' THEN 'photos'
      WHEN p_kind IN ('schedule', 'schedule_change', 'game_schedule') THEN 'schedule'
      WHEN p_kind IN ('score', 'scores', 'game_score') THEN 'scores'
      WHEN p_kind IN ('chat', 'team_chat') THEN 'chat'
      WHEN p_kind = 'award' THEN 'awards'
      WHEN p_kind IN ('announcement', 'announcements') THEN 'announcements'
      WHEN p_kind IN ('equipment', 'equipment_low', 'equipment_overdue') THEN 'equipment'
      WHEN p_kind IN ('travel', 'travel_rsvp', 'bus_rsvp') THEN 'travel'
      WHEN p_kind IN ('facility_booking', 'facility') THEN 'schedule'
      ELSE 'general'
    END AS pref_key
  ) AS mapping;
$function$;

REVOKE ALL ON FUNCTION public.csw_notification_enabled(uuid, text)
FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION public.csw_filter_push_emails(p_emails text[], p_kind text)
RETURNS text[]
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $function$
  SELECT COALESCE(pg_catalog.array_agg(DISTINCT profile.email), ARRAY[]::text[])
  FROM public.csw_profiles AS profile
  WHERE profile.email = ANY(COALESCE(p_emails, ARRAY[]::text[]))
    AND public.csw_notification_enabled(profile.id, p_kind);
$function$;

REVOKE ALL ON FUNCTION public.csw_filter_push_emails(text[], text)
FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.csw_filter_push_emails(text[], text) TO service_role;

CREATE OR REPLACE FUNCTION public.csw_push_team_recipients(p_team_id text, p_kind text)
RETURNS text[]
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $function$
  SELECT COALESCE(pg_catalog.array_agg(DISTINCT profile.email), ARRAY[]::text[])
  FROM public.csw_profiles AS profile
  WHERE profile.email <> ''
    AND (
      profile.role = 'AD'
      OR (
        p_team_id IS NOT NULL
        AND profile.role = 'COACH'
        AND (
          profile.team_id = p_team_id
          OR p_team_id = ANY(COALESCE(profile.assigned_team_ids, ARRAY[]::text[]))
        )
      )
    )
    AND public.csw_notification_enabled(profile.id, p_kind);
$function$;

REVOKE ALL ON FUNCTION public.csw_push_team_recipients(text, text)
FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.csw_push_team_recipients(text, text) TO service_role;

CREATE TABLE IF NOT EXISTS public.csw_push_delivery_log (
  kind text NOT NULL CHECK (pg_catalog.char_length(kind) BETWEEN 1 AND 40),
  record_id uuid NOT NULL,
  sent_at timestamp with time zone NOT NULL DEFAULT pg_catalog.now(),
  PRIMARY KEY (kind, record_id)
);

ALTER TABLE public.csw_push_delivery_log ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.csw_push_delivery_log FORCE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.csw_push_delivery_log FROM PUBLIC, anon, authenticated;
GRANT ALL ON TABLE public.csw_push_delivery_log TO service_role;

-- ---------------------------------------------------------------------------
-- Photo moderation: rejection reason and lightweight albums
-- ---------------------------------------------------------------------------
ALTER TABLE public.csw_photo_submissions
  ADD COLUMN IF NOT EXISTS rejection_reason text NOT NULL DEFAULT ''
    CHECK (pg_catalog.char_length(rejection_reason) <= 500),
  ADD COLUMN IF NOT EXISTS album text NOT NULL DEFAULT ''
    CHECK (pg_catalog.char_length(album) <= 120);

CREATE INDEX IF NOT EXISTS idx_csw_photo_submissions_album
ON public.csw_photo_submissions (album, created_at DESC);

GRANT SELECT (id, team_id, storage_path, caption, media_type, status, created_at, album)
ON TABLE public.csw_photo_submissions TO anon;

-- ---------------------------------------------------------------------------
-- Bus RSVP and travel manifests
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.csw_game_rsvps (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  game_id uuid NOT NULL REFERENCES public.csw_games(id) ON DELETE CASCADE,
  team_id text NOT NULL CHECK (pg_catalog.char_length(team_id) BETWEEN 1 AND 100),
  student_email text NOT NULL CHECK (pg_catalog.char_length(student_email) BETWEEN 3 AND 320),
  student_name text NOT NULL DEFAULT '' CHECK (pg_catalog.char_length(student_name) <= 200),
  status text NOT NULL DEFAULT 'pending'
    CHECK (status IN ('riding', 'not_riding', 'pending')),
  pickup_point text NOT NULL DEFAULT '' CHECK (pg_catalog.char_length(pickup_point) <= 200),
  notes text NOT NULL DEFAULT '' CHECK (pg_catalog.char_length(notes) <= 1000),
  submitted_by_email text NOT NULL DEFAULT '' CHECK (pg_catalog.char_length(submitted_by_email) <= 320),
  created_at timestamp with time zone NOT NULL DEFAULT pg_catalog.now(),
  updated_at timestamp with time zone NOT NULL DEFAULT pg_catalog.now(),
  UNIQUE (game_id, student_email)
);

CREATE INDEX IF NOT EXISTS idx_csw_game_rsvps_game
ON public.csw_game_rsvps (game_id, status);

ALTER TABLE public.csw_game_rsvps ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.csw_game_rsvps FORCE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.csw_game_rsvps FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.csw_game_rsvps TO authenticated;

DROP POLICY IF EXISTS "Staff manage game RSVPs" ON public.csw_game_rsvps;
CREATE POLICY "Staff manage game RSVPs"
ON public.csw_game_rsvps FOR ALL TO authenticated
USING (public.is_csw_ad_user() OR public.can_manage_csw_team(team_id))
WITH CHECK (public.is_csw_ad_user() OR public.can_manage_csw_team(team_id));

DROP POLICY IF EXISTS "Families read their game RSVPs" ON public.csw_game_rsvps;
CREATE POLICY "Families read their game RSVPs"
ON public.csw_game_rsvps FOR SELECT TO authenticated
USING (
  pg_catalog.lower(student_email) = pg_catalog.lower(COALESCE(auth.jwt() ->> 'email', ''))
  OR EXISTS (
    SELECT 1 FROM public.csw_parent_links AS link
    WHERE link.parent_id = auth.uid()
      AND pg_catalog.lower(link.student_email) = pg_catalog.lower(student_email)
  )
);

DROP POLICY IF EXISTS "Families update their game RSVPs" ON public.csw_game_rsvps;
CREATE POLICY "Families update their game RSVPs"
ON public.csw_game_rsvps FOR UPDATE TO authenticated
USING (
  pg_catalog.lower(student_email) = pg_catalog.lower(COALESCE(auth.jwt() ->> 'email', ''))
  OR EXISTS (
    SELECT 1 FROM public.csw_parent_links AS link
    WHERE link.parent_id = auth.uid()
      AND pg_catalog.lower(link.student_email) = pg_catalog.lower(student_email)
  )
)
WITH CHECK (
  pg_catalog.lower(student_email) = pg_catalog.lower(COALESCE(auth.jwt() ->> 'email', ''))
  OR EXISTS (
    SELECT 1 FROM public.csw_parent_links AS link
    WHERE link.parent_id = auth.uid()
      AND pg_catalog.lower(link.student_email) = pg_catalog.lower(student_email)
  )
);

DROP POLICY IF EXISTS "Families insert their game RSVPs" ON public.csw_game_rsvps;
CREATE POLICY "Families insert their game RSVPs"
ON public.csw_game_rsvps FOR INSERT TO authenticated
WITH CHECK (
  pg_catalog.lower(student_email) = pg_catalog.lower(COALESCE(auth.jwt() ->> 'email', ''))
  OR EXISTS (
    SELECT 1 FROM public.csw_parent_links AS link
    WHERE link.parent_id = auth.uid()
      AND pg_catalog.lower(link.student_email) = pg_catalog.lower(student_email)
  )
);

CREATE OR REPLACE FUNCTION public.csw_touch_updated_at()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = ''
AS $function$
BEGIN
  NEW.updated_at := pg_catalog.now();
  RETURN NEW;
END;
$function$;

DROP TRIGGER IF EXISTS csw_game_rsvps_touch ON public.csw_game_rsvps;
CREATE TRIGGER csw_game_rsvps_touch
BEFORE UPDATE ON public.csw_game_rsvps
FOR EACH ROW EXECUTE FUNCTION public.csw_touch_updated_at();

CREATE OR REPLACE FUNCTION public.csw_notify_game_rsvp()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $function$
DECLARE
  v_team_name text;
  v_opponent text;
  v_label text;
BEGIN
  IF TG_OP = 'UPDATE' AND NEW.status IS NOT DISTINCT FROM OLD.status THEN
    RETURN NEW;
  END IF;

  SELECT team.value ->> 'name'
  INTO v_team_name
  FROM public.csw_forces_state AS state_row
  CROSS JOIN LATERAL pg_catalog.jsonb_array_elements(
    CASE
      WHEN pg_catalog.jsonb_typeof(state_row.payload -> 'teams') = 'array'
        THEN state_row.payload -> 'teams'
      ELSE '[]'::jsonb
    END
  ) AS team(value)
  WHERE state_row.id = 'primary'
    AND team.value ->> 'id' = NEW.team_id
  LIMIT 1;

  SELECT game.opponent INTO v_opponent
  FROM public.csw_games AS game
  WHERE game.id = NEW.game_id;

  v_label := CASE NEW.status
    WHEN 'riding' THEN 'is riding the bus'
    WHEN 'not_riding' THEN 'will not ride the bus'
    ELSE 'has not answered the bus RSVP'
  END;

  PERFORM public.csw_notify_team_staff(
    NEW.team_id,
    'travel_rsvp',
    'Bus RSVP updated',
    pg_catalog.left(
      COALESCE(NULLIF(NEW.student_name, ''), NEW.student_email) || ' ' || v_label ||
      ' for ' || COALESCE(NULLIF(v_team_name, ''), NEW.team_id) ||
      COALESCE(' vs ' || NULLIF(v_opponent, ''), '') || '.',
      1000
    ),
    './?game=' || NEW.game_id::text
  );

  RETURN NEW;
EXCEPTION WHEN others THEN
  RETURN NEW;
END;
$function$;

DROP TRIGGER IF EXISTS csw_notify_game_rsvp ON public.csw_game_rsvps;
CREATE TRIGGER csw_notify_game_rsvp
AFTER INSERT OR UPDATE OF status ON public.csw_game_rsvps
FOR EACH ROW EXECUTE FUNCTION public.csw_notify_game_rsvp();

-- ---------------------------------------------------------------------------
-- Volunteer hours, reminders, and game-day assignments
-- ---------------------------------------------------------------------------
ALTER TABLE public.csw_volunteer_signups
  ADD COLUMN IF NOT EXISTS hours numeric(6, 2) NOT NULL DEFAULT 0
    CHECK (hours >= 0 AND hours <= 1000),
  ADD COLUMN IF NOT EXISTS completed_at timestamp with time zone,
  ADD COLUMN IF NOT EXISTS reminder_sent_at timestamp with time zone;

CREATE OR REPLACE FUNCTION public.csw_send_volunteer_reminder(p_signup_id uuid)
RETURNS integer
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $function$
DECLARE
  v_signup public.csw_volunteer_signups%ROWTYPE;
  v_event public.csw_volunteer_events%ROWTYPE;
  v_user_id uuid;
  v_count integer := 0;
BEGIN
  SELECT * INTO v_signup FROM public.csw_volunteer_signups WHERE id = p_signup_id;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Volunteer signup not found.' USING ERRCODE = 'P0001';
  END IF;
  IF NOT (public.is_csw_ad_user() OR public.can_manage_csw_team(v_signup.team_id)) THEN
    RAISE EXCEPTION 'You can only remind volunteers for your assigned sports.' USING ERRCODE = '42501';
  END IF;

  SELECT * INTO v_event FROM public.csw_volunteer_events WHERE id = v_signup.event_id;
  SELECT id INTO v_user_id FROM public.csw_profiles
  WHERE pg_catalog.lower(email) = pg_catalog.lower(v_signup.email)
  LIMIT 1;

  IF v_user_id IS NOT NULL THEN
    v_count := public.csw_notify_user(
      v_user_id,
      'volunteer_reminder',
      'Volunteer reminder',
      pg_catalog.left(
        COALESCE(NULLIF(v_event.title, ''), 'Your volunteer shift') ||
        CASE WHEN v_event.event_date IS NOT NULL
          THEN ' is on ' || pg_catalog.to_char(v_event.event_date, 'Mon DD, YYYY')
          ELSE '' END ||
        COALESCE(' at ' || NULLIF(v_event.location, ''), '') || '.',
        1000
      ),
      './?volunteer=' || v_signup.event_id::text
    );
  END IF;

  UPDATE public.csw_volunteer_signups
  SET reminder_sent_at = pg_catalog.now()
  WHERE id = p_signup_id;

  RETURN v_count;
END;
$function$;

REVOKE ALL ON FUNCTION public.csw_send_volunteer_reminder(uuid)
FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.csw_send_volunteer_reminder(uuid) TO authenticated;

CREATE TABLE IF NOT EXISTS public.csw_game_volunteers (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  game_id uuid NOT NULL REFERENCES public.csw_games(id) ON DELETE CASCADE,
  team_id text NOT NULL CHECK (pg_catalog.char_length(team_id) BETWEEN 1 AND 100),
  role text NOT NULL DEFAULT '' CHECK (pg_catalog.char_length(role) <= 80),
  name text NOT NULL CHECK (pg_catalog.char_length(name) BETWEEN 1 AND 160),
  email text NOT NULL DEFAULT '' CHECK (pg_catalog.char_length(email) <= 320),
  phone text NOT NULL DEFAULT '' CHECK (pg_catalog.char_length(phone) <= 100),
  status text NOT NULL DEFAULT 'assigned'
    CHECK (status IN ('assigned', 'confirmed', 'declined')),
  notes text NOT NULL DEFAULT '' CHECK (pg_catalog.char_length(notes) <= 1000),
  assigned_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  created_at timestamp with time zone NOT NULL DEFAULT pg_catalog.now(),
  updated_at timestamp with time zone NOT NULL DEFAULT pg_catalog.now()
);

CREATE INDEX IF NOT EXISTS idx_csw_game_volunteers_game
ON public.csw_game_volunteers (game_id, role);

ALTER TABLE public.csw_game_volunteers ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.csw_game_volunteers FORCE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.csw_game_volunteers FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.csw_game_volunteers TO authenticated;

DROP POLICY IF EXISTS "Staff manage game-day volunteers" ON public.csw_game_volunteers;
CREATE POLICY "Staff manage game-day volunteers"
ON public.csw_game_volunteers FOR ALL TO authenticated
USING (public.is_csw_ad_user() OR public.can_manage_csw_team(team_id))
WITH CHECK (public.is_csw_ad_user() OR public.can_manage_csw_team(team_id));

DROP TRIGGER IF EXISTS csw_game_volunteers_touch ON public.csw_game_volunteers;
CREATE TRIGGER csw_game_volunteers_touch
BEFORE UPDATE ON public.csw_game_volunteers
FOR EACH ROW EXECUTE FUNCTION public.csw_touch_updated_at();

CREATE OR REPLACE FUNCTION public.csw_notify_game_volunteer()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $function$
DECLARE
  v_user_id uuid;
  v_team_name text;
  v_opponent text;
BEGIN
  SELECT id INTO v_user_id FROM public.csw_profiles
  WHERE pg_catalog.lower(email) = pg_catalog.lower(NEW.email)
  LIMIT 1;

  IF v_user_id IS NULL THEN
    RETURN NEW;
  END IF;

  SELECT team.value ->> 'name'
  INTO v_team_name
  FROM public.csw_forces_state AS state_row
  CROSS JOIN LATERAL pg_catalog.jsonb_array_elements(
    CASE
      WHEN pg_catalog.jsonb_typeof(state_row.payload -> 'teams') = 'array'
        THEN state_row.payload -> 'teams'
      ELSE '[]'::jsonb
    END
  ) AS team(value)
  WHERE state_row.id = 'primary'
    AND team.value ->> 'id' = NEW.team_id
  LIMIT 1;

  SELECT game.opponent INTO v_opponent
  FROM public.csw_games AS game
  WHERE game.id = NEW.game_id;

  PERFORM public.csw_notify_user(
    v_user_id,
    'game_volunteer',
    'Game-day volunteer assignment',
    pg_catalog.left(
      COALESCE(NULLIF(NEW.role, ''), 'Volunteer') || ' for ' ||
      COALESCE(NULLIF(v_team_name, ''), NEW.team_id) ||
      COALESCE(' vs ' || NULLIF(v_opponent, ''), '') || '.',
      1000
    ),
    './?game=' || NEW.game_id::text
  );

  RETURN NEW;
EXCEPTION WHEN others THEN
  RETURN NEW;
END;
$function$;

DROP TRIGGER IF EXISTS csw_notify_game_volunteer ON public.csw_game_volunteers;
CREATE TRIGGER csw_notify_game_volunteer
AFTER INSERT ON public.csw_game_volunteers
FOR EACH ROW EXECUTE FUNCTION public.csw_notify_game_volunteer();

-- ---------------------------------------------------------------------------
-- Equipment checkout history, low stock, and overdue reminders
-- ---------------------------------------------------------------------------
ALTER TABLE public.csw_equipment
  ADD COLUMN IF NOT EXISTS min_quantity integer NOT NULL DEFAULT 0
    CHECK (min_quantity >= 0);

CREATE TABLE IF NOT EXISTS public.csw_equipment_checkouts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  equipment_id uuid NOT NULL REFERENCES public.csw_equipment(id) ON DELETE CASCADE,
  team_id text NOT NULL CHECK (pg_catalog.char_length(team_id) BETWEEN 1 AND 100),
  assigned_to text NOT NULL DEFAULT '' CHECK (pg_catalog.char_length(assigned_to) <= 200),
  assignee_email text NOT NULL DEFAULT '' CHECK (pg_catalog.char_length(assignee_email) <= 320),
  checked_out_at timestamp with time zone NOT NULL DEFAULT pg_catalog.now(),
  due_at timestamp with time zone,
  returned_at timestamp with time zone,
  condition_out text NOT NULL DEFAULT '' CHECK (pg_catalog.char_length(condition_out) <= 200),
  condition_in text NOT NULL DEFAULT '' CHECK (pg_catalog.char_length(condition_in) <= 200),
  notes text NOT NULL DEFAULT '' CHECK (pg_catalog.char_length(notes) <= 1000),
  created_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  reminder_sent_at timestamp with time zone
);

CREATE INDEX IF NOT EXISTS idx_csw_equipment_checkouts_equipment
ON public.csw_equipment_checkouts (equipment_id, checked_out_at DESC);

CREATE INDEX IF NOT EXISTS idx_csw_equipment_checkouts_open
ON public.csw_equipment_checkouts (team_id, returned_at, due_at);

ALTER TABLE public.csw_equipment_checkouts ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.csw_equipment_checkouts FORCE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.csw_equipment_checkouts FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.csw_equipment_checkouts TO authenticated;

DROP POLICY IF EXISTS "Staff manage equipment checkouts" ON public.csw_equipment_checkouts;
CREATE POLICY "Staff manage equipment checkouts"
ON public.csw_equipment_checkouts FOR ALL TO authenticated
USING (public.is_csw_ad_user() OR public.can_manage_csw_team(team_id))
WITH CHECK (public.is_csw_ad_user() OR public.can_manage_csw_team(team_id));

CREATE OR REPLACE FUNCTION public.csw_checkout_equipment(
  p_equipment_id uuid,
  p_assigned_to text,
  p_assignee_email text,
  p_due_at timestamp with time zone,
  p_notes text
)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $function$
DECLARE
  v_equipment public.csw_equipment%ROWTYPE;
  v_checkout_id uuid;
  v_new_quantity integer;
BEGIN
  SELECT * INTO v_equipment FROM public.csw_equipment WHERE id = p_equipment_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Equipment not found.' USING ERRCODE = 'P0001';
  END IF;
  IF NOT (public.is_csw_ad_user() OR public.can_manage_csw_team(v_equipment.team_id)) THEN
    RAISE EXCEPTION 'You can only check out equipment for your assigned sports.' USING ERRCODE = '42501';
  END IF;
  IF v_equipment.quantity <= 0 THEN
    RAISE EXCEPTION 'This item is out of stock.' USING ERRCODE = 'P0001';
  END IF;

  v_new_quantity := v_equipment.quantity - 1;

  INSERT INTO public.csw_equipment_checkouts (
    equipment_id, team_id, assigned_to, assignee_email, due_at, condition_out, notes, created_by
  ) VALUES (
    p_equipment_id,
    v_equipment.team_id,
    pg_catalog.left(COALESCE(p_assigned_to, ''), 200),
    pg_catalog.left(COALESCE(p_assignee_email, ''), 320),
    p_due_at,
    '',
    pg_catalog.left(COALESCE(p_notes, ''), 1000),
    auth.uid()
  ) RETURNING id INTO v_checkout_id;

  UPDATE public.csw_equipment
  SET quantity = v_new_quantity,
      status = CASE WHEN v_new_quantity <= 0 THEN 'checked_out' ELSE status END,
      assigned_to = pg_catalog.left(COALESCE(p_assigned_to, ''), 200),
      updated_by = auth.uid(),
      updated_at = pg_catalog.now()
  WHERE id = p_equipment_id;

  IF v_new_quantity <= v_equipment.min_quantity THEN
    PERFORM public.csw_notify_team_staff(
      v_equipment.team_id,
      'equipment_low',
      'Low equipment stock',
      pg_catalog.left(v_equipment.name || ' is down to ' || v_new_quantity::text || ' item(s).', 1000),
      './?equipment=' || p_equipment_id::text
    );
  END IF;

  RETURN v_checkout_id;
END;
$function$;

REVOKE ALL ON FUNCTION public.csw_checkout_equipment(uuid, text, text, timestamp with time zone, text)
FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.csw_checkout_equipment(uuid, text, text, timestamp with time zone, text) TO authenticated;

CREATE OR REPLACE FUNCTION public.csw_return_equipment(
  p_checkout_id uuid,
  p_condition text,
  p_notes text
)
RETURNS integer
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $function$
DECLARE
  v_checkout public.csw_equipment_checkouts%ROWTYPE;
BEGIN
  SELECT * INTO v_checkout FROM public.csw_equipment_checkouts WHERE id = p_checkout_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Checkout not found.' USING ERRCODE = 'P0001';
  END IF;
  IF v_checkout.returned_at IS NOT NULL THEN
    RAISE EXCEPTION 'This item has already been returned.' USING ERRCODE = 'P0001';
  END IF;
  IF NOT (public.is_csw_ad_user() OR public.can_manage_csw_team(v_checkout.team_id)) THEN
    RAISE EXCEPTION 'You can only return equipment for your assigned sports.' USING ERRCODE = '42501';
  END IF;

  UPDATE public.csw_equipment_checkouts
  SET returned_at = pg_catalog.now(),
      condition_in = pg_catalog.left(COALESCE(p_condition, ''), 200),
      notes = CASE WHEN COALESCE(p_notes, '') = '' THEN notes ELSE pg_catalog.left(p_notes, 1000) END
  WHERE id = p_checkout_id;

  UPDATE public.csw_equipment
  SET quantity = quantity + 1,
      status = 'available',
      assigned_to = '',
      updated_by = auth.uid(),
      updated_at = pg_catalog.now()
  WHERE id = v_checkout.equipment_id;

  RETURN 1;
END;
$function$;

REVOKE ALL ON FUNCTION public.csw_return_equipment(uuid, text, text)
FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.csw_return_equipment(uuid, text, text) TO authenticated;

CREATE OR REPLACE FUNCTION public.csw_send_equipment_overdue_reminders(p_team_id text)
RETURNS integer
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $function$
DECLARE
  v_checkout public.csw_equipment_checkouts%ROWTYPE;
  v_user_id uuid;
  v_count integer := 0;
BEGIN
  IF NOT (public.is_csw_ad_user() OR public.can_manage_csw_team(p_team_id)) THEN
    RAISE EXCEPTION 'You can only remind your assigned sports.' USING ERRCODE = '42501';
  END IF;

  FOR v_checkout IN
    SELECT * FROM public.csw_equipment_checkouts
    WHERE team_id = p_team_id
      AND returned_at IS NULL
      AND due_at IS NOT NULL
      AND due_at < pg_catalog.now()
      AND (reminder_sent_at IS NULL OR reminder_sent_at < pg_catalog.now() - interval '7 days')
  LOOP
    SELECT id INTO v_user_id FROM public.csw_profiles
    WHERE pg_catalog.lower(email) = pg_catalog.lower(v_checkout.assignee_email)
    LIMIT 1;

    IF v_user_id IS NOT NULL THEN
      v_count := v_count + public.csw_notify_user(
        v_user_id,
        'equipment_overdue',
        'Equipment return overdue',
        pg_catalog.left(
          COALESCE(NULLIF(v_checkout.assigned_to, ''), 'An equipment item') ||
          ' was due back on ' || pg_catalog.to_char(v_checkout.due_at, 'Mon DD, YYYY') || '.',
          1000
        ),
        './?equipment=' || v_checkout.equipment_id::text
      );
    END IF;

    UPDATE public.csw_equipment_checkouts
    SET reminder_sent_at = pg_catalog.now()
    WHERE id = v_checkout.id;
  END LOOP;

  RETURN v_count;
END;
$function$;

REVOKE ALL ON FUNCTION public.csw_send_equipment_overdue_reminders(text)
FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.csw_send_equipment_overdue_reminders(text) TO authenticated;

-- ---------------------------------------------------------------------------
-- Public team stat leaderboards (AD opt-in through teams[].publicStats)
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.get_public_team_stats(p_team_id text)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $function$
DECLARE
  v_team jsonb;
  v_labels jsonb;
  v_players jsonb;
BEGIN
  SELECT team.value
  INTO v_team
  FROM public.csw_forces_state AS state_row
  CROSS JOIN LATERAL pg_catalog.jsonb_array_elements(
    CASE
      WHEN pg_catalog.jsonb_typeof(state_row.payload -> 'teams') = 'array'
        THEN state_row.payload -> 'teams'
      ELSE '[]'::jsonb
    END
  ) AS team(value)
  WHERE state_row.id = 'primary'
    AND team.value ->> 'id' = p_team_id
  LIMIT 1;

  IF v_team IS NULL OR COALESCE((v_team ->> 'publicStats')::boolean, false) IS NOT TRUE THEN
    RETURN pg_catalog.jsonb_build_object('enabled', false);
  END IF;

  v_labels := CASE
    WHEN pg_catalog.jsonb_typeof(v_team -> 'statLabels') = 'array'
      THEN v_team -> 'statLabels'
    ELSE '[]'::jsonb
  END;

  SELECT COALESCE(pg_catalog.jsonb_agg(
    pg_catalog.jsonb_build_object(
      'name', player.student_name,
      'stats', player.stats
    )
  ), '[]'::jsonb)
  INTO v_players
  FROM (
    SELECT per_key.student_email,
           pg_catalog.max(per_key.student_name) AS student_name,
           pg_catalog.jsonb_object_agg(per_key.stat_key, per_key.total) AS stats
    FROM (
      SELECT stats.student_email,
             stats.student_name,
             entry.key AS stat_key,
             pg_catalog.sum(entry.value::numeric) AS total
      FROM public.csw_player_stats AS stats
      CROSS JOIN LATERAL pg_catalog.jsonb_each_text(stats.stats) AS entry(key, value)
      WHERE stats.team_id = p_team_id
        AND entry.value ~ '^-?[0-9]+(\.[0-9]+)?$'
      GROUP BY stats.student_email, stats.student_name, entry.key
    ) AS per_key
    GROUP BY per_key.student_email
  ) AS player;

  RETURN pg_catalog.jsonb_build_object(
    'enabled', true,
    'labels', v_labels,
    'players', v_players
  );
END;
$function$;

REVOKE ALL ON FUNCTION public.get_public_team_stats(text)
FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.get_public_team_stats(text) TO anon, authenticated;

-- ---------------------------------------------------------------------------
-- Announcement scheduling and audience targeting in the public projection
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.csw_add_announcement_pins(p_payload jsonb)
RETURNS jsonb
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $function$
  SELECT CASE
    WHEN pg_catalog.jsonb_typeof(p_payload) <> 'object' THEN p_payload
    ELSE p_payload || pg_catalog.jsonb_build_object(
      'announcements', COALESCE((
        SELECT pg_catalog.jsonb_agg(
          announcement.value || pg_catalog.jsonb_build_object(
            'pinned', COALESCE((
              SELECT source.value -> 'pinned'
              FROM public.csw_forces_state AS state_row
              CROSS JOIN LATERAL pg_catalog.jsonb_array_elements(
                CASE
                  WHEN pg_catalog.jsonb_typeof(state_row.payload -> 'announcements') = 'array'
                    THEN state_row.payload -> 'announcements'
                  ELSE '[]'::jsonb
                END
              ) AS source(value)
              WHERE state_row.id = 'primary'
                AND source.value ->> 'id' = announcement.value ->> 'id'
              LIMIT 1
            ), 'false'::jsonb),
            'publishAt', COALESCE((
              SELECT source.value -> 'publishAt'
              FROM public.csw_forces_state AS state_row
              CROSS JOIN LATERAL pg_catalog.jsonb_array_elements(
                CASE
                  WHEN pg_catalog.jsonb_typeof(state_row.payload -> 'announcements') = 'array'
                    THEN state_row.payload -> 'announcements'
                  ELSE '[]'::jsonb
                END
              ) AS source(value)
              WHERE state_row.id = 'primary'
                AND source.value ->> 'id' = announcement.value ->> 'id'
              LIMIT 1
            ), 'null'::jsonb),
            'audienceGrades', COALESCE((
              SELECT source.value -> 'audienceGrades'
              FROM public.csw_forces_state AS state_row
              CROSS JOIN LATERAL pg_catalog.jsonb_array_elements(
                CASE
                  WHEN pg_catalog.jsonb_typeof(state_row.payload -> 'announcements') = 'array'
                    THEN state_row.payload -> 'announcements'
                  ELSE '[]'::jsonb
                END
              ) AS source(value)
              WHERE state_row.id = 'primary'
                AND source.value ->> 'id' = announcement.value ->> 'id'
              LIMIT 1
            ), '[]'::jsonb),
            'audienceRoles', COALESCE((
              SELECT source.value -> 'audienceRoles'
              FROM public.csw_forces_state AS state_row
              CROSS JOIN LATERAL pg_catalog.jsonb_array_elements(
                CASE
                  WHEN pg_catalog.jsonb_typeof(state_row.payload -> 'announcements') = 'array'
                    THEN state_row.payload -> 'announcements'
                  ELSE '[]'::jsonb
                END
              ) AS source(value)
              WHERE state_row.id = 'primary'
                AND source.value ->> 'id' = announcement.value ->> 'id'
              LIMIT 1
            ), '[]'::jsonb)
          )
          ORDER BY announcement.position
        )
        FROM pg_catalog.jsonb_array_elements(
          CASE
            WHEN pg_catalog.jsonb_typeof(p_payload -> 'announcements') = 'array'
              THEN p_payload -> 'announcements'
            ELSE '[]'::jsonb
          END
        ) WITH ORDINALITY AS announcement(value, position)
      ), '[]'::jsonb)
    )
  END;
$function$;

REVOKE ALL ON FUNCTION public.csw_add_announcement_pins(jsonb)
FROM PUBLIC, anon, authenticated;

-- ---------------------------------------------------------------------------
-- Expanded weekly digest for families and staff
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.get_csw_weekly_digest_for(p_user_id uuid)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $function$
DECLARE
  v_team_ids text[];
  v_is_parent boolean;
  v_is_student boolean;
  v_games jsonb;
  v_practices jsonb;
  v_forms jsonb;
  v_attendance jsonb;
  v_volunteer jsonb;
  v_photos jsonb;
BEGIN
  IF p_user_id IS NULL THEN
    RETURN '{}'::jsonb;
  END IF;

  SELECT EXISTS (SELECT 1 FROM public.csw_parent_profiles WHERE id = p_user_id)
  INTO v_is_parent;

  SELECT EXISTS (SELECT 1 FROM public.csw_profiles WHERE id = p_user_id AND role = 'STUDENT')
  INTO v_is_student;

  SELECT COALESCE(pg_catalog.array_agg(DISTINCT team.value ->> 'id'), ARRAY[]::text[])
  INTO v_team_ids
  FROM public.csw_forces_state AS state_row
  CROSS JOIN LATERAL pg_catalog.jsonb_array_elements(
    CASE WHEN pg_catalog.jsonb_typeof(state_row.payload -> 'teams') = 'array'
      THEN state_row.payload -> 'teams' ELSE '[]'::jsonb END
  ) AS team(value)
  WHERE state_row.id = 'primary'
    AND (
      EXISTS (SELECT 1 FROM public.csw_profiles AS p WHERE p.id = p_user_id AND p.role = 'AD')
      OR EXISTS (
        SELECT 1 FROM public.csw_profiles AS p
        WHERE p.id = p_user_id
          AND p.role = 'COACH'
          AND (p.team_id = team.value ->> 'id' OR (team.value ->> 'id') = ANY(COALESCE(p.assigned_team_ids, ARRAY[]::text[])))
      )
      OR EXISTS (
        SELECT 1
        FROM public.csw_profiles AS p
        CROSS JOIN LATERAL pg_catalog.jsonb_array_elements(
          CASE WHEN pg_catalog.jsonb_typeof(team.value -> 'roster') = 'array'
            THEN team.value -> 'roster' ELSE '[]'::jsonb END
        ) AS player(value)
        WHERE p.id = p_user_id
          AND p.role = 'STUDENT'
          AND pg_catalog.lower(p.email) = pg_catalog.lower(player.value ->> 'email')
      )
      OR EXISTS (
        SELECT 1
        FROM public.csw_parent_links AS link
        CROSS JOIN LATERAL pg_catalog.jsonb_array_elements(
          CASE WHEN pg_catalog.jsonb_typeof(team.value -> 'roster') = 'array'
            THEN team.value -> 'roster' ELSE '[]'::jsonb END
        ) AS player(value)
        WHERE link.parent_id = p_user_id
          AND pg_catalog.lower(link.student_email) = pg_catalog.lower(player.value ->> 'email')
      )
    );

  SELECT COALESCE(pg_catalog.jsonb_agg(pg_catalog.jsonb_build_object(
    'id', game.value ->> 'id',
    'teamId', game.value ->> 'teamId',
    'opponent', game.value ->> 'opponent',
    'date', game.value ->> 'date',
    'time', game.value ->> 'time',
    'location', game.value ->> 'location',
    'homeAway', game.value ->> 'homeAway',
    'busTime', game.value ->> 'busTime',
    'busNum', game.value ->> 'busNum'
  ) ORDER BY game.value ->> 'date'), '[]'::jsonb)
  INTO v_games
  FROM public.csw_forces_state AS state_row
  CROSS JOIN LATERAL pg_catalog.jsonb_array_elements(
    CASE WHEN pg_catalog.jsonb_typeof(state_row.payload -> 'games') = 'array'
      THEN state_row.payload -> 'games' ELSE '[]'::jsonb END
  ) AS game(value)
  WHERE state_row.id = 'primary'
    AND game.value ->> 'teamId' = ANY(v_team_ids)
    AND (game.value ->> 'date')::date BETWEEN current_date AND current_date + 7;

  SELECT COALESCE(pg_catalog.jsonb_agg(pg_catalog.jsonb_build_object(
    'id', practice.value ->> 'id',
    'teamId', practice.value ->> 'teamId',
    'date', practice.value ->> 'date',
    'time', practice.value ->> 'time',
    'location', practice.value ->> 'location'
  ) ORDER BY practice.value ->> 'date'), '[]'::jsonb)
  INTO v_practices
  FROM public.csw_forces_state AS state_row
  CROSS JOIN LATERAL pg_catalog.jsonb_array_elements(
    CASE WHEN pg_catalog.jsonb_typeof(state_row.payload -> 'practices') = 'array'
      THEN state_row.payload -> 'practices' ELSE '[]'::jsonb END
  ) AS practice(value)
  WHERE state_row.id = 'primary'
    AND practice.value ->> 'teamId' = ANY(v_team_ids)
    AND (practice.value ->> 'date')::date BETWEEN current_date AND current_date + 7;

  SELECT COALESCE(pg_catalog.jsonb_agg(pg_catalog.jsonb_build_object(
    'id', form.value ->> 'id',
    'teamId', form.value ->> 'teamId',
    'title', form.value ->> 'title',
    'closesAt', form.value ->> 'closesAt'
  )), '[]'::jsonb)
  INTO v_forms
  FROM public.csw_forces_state AS state_row
  CROSS JOIN LATERAL pg_catalog.jsonb_array_elements(
    CASE WHEN pg_catalog.jsonb_typeof(state_row.payload -> 'teamForms') = 'array'
      THEN state_row.payload -> 'teamForms' ELSE '[]'::jsonb END
  ) AS form(value)
  WHERE state_row.id = 'primary'
    AND form.value ->> 'teamId' = ANY(v_team_ids)
    AND COALESCE(form.value ->> 'audience', 'PUBLIC') IN ('PUBLIC', 'SIGNED_IN')
    AND (
      COALESCE(form.value ->> 'closesAt', '') = ''
      OR (form.value ->> 'closesAt')::timestamp with time zone BETWEEN pg_catalog.now() AND pg_catalog.now() + interval '7 days'
    );

  SELECT COALESCE(pg_catalog.jsonb_agg(pg_catalog.jsonb_build_object(
    'practiceId', attendance.practice_id,
    'teamId', attendance.team_id,
    'studentEmail', attendance.student_email,
    'status', attendance.status,
    'practiceDate', practice.practice_date
  ) ORDER BY practice.practice_date DESC), '[]'::jsonb)
  INTO v_attendance
  FROM public.csw_practice_attendance AS attendance
  LEFT JOIN public.csw_practices AS practice
    ON practice.id = attendance.practice_id AND practice.team_id = attendance.team_id
  WHERE attendance.team_id = ANY(v_team_ids)
    AND practice.practice_date >= current_date - 7
    AND (
      (NOT v_is_parent AND NOT v_is_student)
      OR (
        v_is_student
        AND pg_catalog.lower(attendance.student_email) = (
          SELECT pg_catalog.lower(profile.email)
          FROM public.csw_profiles AS profile
          WHERE profile.id = p_user_id
        )
      )
      OR (
        v_is_parent
        AND EXISTS (
          SELECT 1 FROM public.csw_parent_links AS link
          WHERE link.parent_id = p_user_id
            AND pg_catalog.lower(link.student_email) = pg_catalog.lower(attendance.student_email)
        )
      )
    );

  SELECT COALESCE(pg_catalog.jsonb_agg(pg_catalog.jsonb_build_object(
    'id', event.id,
    'teamId', event.team_id,
    'title', event.title,
    'eventDate', event.event_date,
    'location', event.location,
    'roles', event.roles
  ) ORDER BY event.event_date), '[]'::jsonb)
  INTO v_volunteer
  FROM public.csw_volunteer_events AS event
  WHERE event.team_id = ANY(v_team_ids)
    AND event.event_date BETWEEN current_date AND current_date + 14;

  SELECT COALESCE(pg_catalog.jsonb_agg(pg_catalog.jsonb_build_object(
    'id', photo.id,
    'teamId', photo.team_id,
    'caption', photo.caption,
    'album', photo.album,
    'createdAt', photo.created_at
  ) ORDER BY photo.created_at DESC), '[]'::jsonb)
  INTO v_photos
  FROM (
    SELECT id, team_id, caption, album, created_at
    FROM public.csw_photo_submissions
    WHERE team_id = ANY(v_team_ids)
      AND status = 'approved'
      AND created_at >= pg_catalog.now() - interval '7 days'
    ORDER BY created_at DESC
    LIMIT 5
  ) AS photo;

  RETURN pg_catalog.jsonb_build_object(
    'generatedAt', pg_catalog.now(),
    'games', v_games,
    'practices', v_practices,
    'forms', v_forms,
    'attendance', v_attendance,
    'volunteer', v_volunteer,
    'photos', v_photos
  );
END;
$function$;

REVOKE ALL ON FUNCTION public.get_csw_weekly_digest_for(uuid)
FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.get_csw_weekly_digest_for(uuid) TO service_role;

-- ---------------------------------------------------------------------------
-- Facility booking decisions notify the requester and the program staff
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.csw_notify_facility_booking()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $function$
DECLARE
  v_facility_name text;
BEGIN
  IF TG_OP = 'UPDATE' AND NEW.status IS NOT DISTINCT FROM OLD.status THEN
    RETURN NEW;
  END IF;
  IF NEW.status NOT IN ('approved', 'cancelled') THEN
    RETURN NEW;
  END IF;

  SELECT name INTO v_facility_name FROM public.csw_facilities WHERE id = NEW.facility_id;

  IF NEW.requested_by IS NOT NULL THEN
    PERFORM public.csw_notify_user(
      NEW.requested_by,
      'facility_booking',
      'Facility booking ' || NEW.status,
      pg_catalog.left(
        COALESCE(NULLIF(NEW.title, ''), 'Facility booking') || ' at ' ||
        COALESCE(NULLIF(v_facility_name, ''), 'the facility') || ' was ' || NEW.status || '.',
        1000
      ),
      './?facility=' || NEW.id::text
    );
  END IF;

  PERFORM public.csw_notify_team_staff(
    NEW.team_id,
    'facility_booking',
    'Facility booking ' || NEW.status,
    pg_catalog.left(
      COALESCE(NULLIF(NEW.title, ''), 'Facility booking') || ' at ' ||
      COALESCE(NULLIF(v_facility_name, ''), 'the facility') || ' was ' || NEW.status || '.',
      1000
    ),
    './?facility=' || NEW.id::text
  );

  RETURN NEW;
EXCEPTION WHEN others THEN
  RETURN NEW;
END;
$function$;

DROP TRIGGER IF EXISTS csw_notify_facility_booking ON public.csw_facility_bookings;
CREATE TRIGGER csw_notify_facility_booking
AFTER UPDATE OF status ON public.csw_facility_bookings
FOR EACH ROW EXECUTE FUNCTION public.csw_notify_facility_booking();

-- ---------------------------------------------------------------------------
-- Team award categories used by the Awards panel
-- ---------------------------------------------------------------------------
INSERT INTO public.csw_award_types (name, description, template_message, is_custom)
VALUES
  (
    'MVP',
    'Most Valuable Player for the program.',
    $msg$Dear {student_name},

Congratulations on being named MVP for {team}. Your performance, leadership, and impact on the program stood out this season.

— Christwood Athletics$msg$,
    false
  ),
  (
    'Offensive Player of the Year',
    'Recognizes the top offensive contributor.',
    $msg$Dear {student_name},

Congratulations on earning Offensive Player of the Year for {team}. Your contribution on that side of the game made a real difference this season.

— Christwood Athletics$msg$,
    false
  ),
  (
    'Defensive Player of the Year',
    'Recognizes the top defensive contributor.',
    $msg$Dear {student_name},

Congratulations on earning Defensive Player of the Year for {team}. Your consistency and competitiveness on defense anchored the team this season.

— Christwood Athletics$msg$,
    false
  ),
  (
    'Newcomer of the Year',
    'Recognizes an outstanding first-year contributor.',
    $msg$Dear {student_name},

Congratulations on earning Newcomer of the Year for {team}. Your quick impact and attitude made you an important part of the program this season.

— Christwood Athletics$msg$,
    false
  )
ON CONFLICT DO NOTHING;

NOTIFY pgrst, 'reload schema';
