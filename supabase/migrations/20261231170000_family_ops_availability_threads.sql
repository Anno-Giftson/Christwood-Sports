-- Family availability, carpool details, chat replies/mentions, and family
-- self-service views for equipment and volunteer hours.

-- Parents can use the private family chat, but not team or group chat.
CREATE OR REPLACE FUNCTION public.can_access_csw_chat_channel(_channel_id text, _team_id text DEFAULT NULL)
RETURNS boolean
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $function$
DECLARE
  v_email text := pg_catalog.lower(COALESCE(auth.jwt() ->> 'email', ''));
  v_team_id text;
BEGIN
  IF auth.uid() IS NULL THEN
    RETURN false;
  END IF;
  IF EXISTS (
    SELECT 1 FROM public.csw_profiles AS profile
    WHERE profile.id = auth.uid() AND profile.role = 'PARENT'
  ) OR EXISTS (
    SELECT 1 FROM public.csw_parent_profiles AS parent
    WHERE parent.id = auth.uid()
  ) THEN
    RETURN false;
  END IF;
  IF public.is_csw_ad_user() THEN
    RETURN true;
  END IF;

  IF _channel_id LIKE 'team:%' THEN
    v_team_id := pg_catalog.substr(_channel_id, 6);
    IF _team_id IS NOT NULL AND _team_id <> v_team_id THEN
      RETURN false;
    END IF;
    RETURN public.can_manage_csw_team(v_team_id)
      OR EXISTS (
        SELECT 1
        FROM public.csw_profiles AS profile
        JOIN public.csw_forces_state AS state_row ON state_row.id = 'primary'
        CROSS JOIN LATERAL pg_catalog.jsonb_array_elements(
          CASE WHEN pg_catalog.jsonb_typeof(state_row.payload -> 'teams') = 'array' THEN state_row.payload -> 'teams' ELSE '[]'::jsonb END
        ) AS team(value)
        CROSS JOIN LATERAL pg_catalog.jsonb_array_elements(
          CASE WHEN pg_catalog.jsonb_typeof(team.value -> 'roster') = 'array' THEN team.value -> 'roster' ELSE '[]'::jsonb END
        ) AS roster(value)
        WHERE profile.id = auth.uid()
          AND profile.role = 'STUDENT'
          AND team.value ->> 'id' = v_team_id
          AND pg_catalog.lower(COALESCE(roster.value ->> 'email', '')) = v_email
      );
  END IF;

  RETURN EXISTS (
    SELECT 1 FROM public.csw_chat_channels AS channel
    WHERE channel.id = _channel_id
      AND (channel.expires_at IS NULL OR channel.expires_at > pg_catalog.now())
      AND (
        channel.created_by = auth.uid()
        OR pg_catalog.lower(COALESCE(channel.created_by_email, '')) = v_email
        OR EXISTS (
          SELECT 1 FROM pg_catalog.unnest(channel.member_emails) AS member_email
          WHERE pg_catalog.lower(member_email) = v_email
        )
        OR (channel.team_id IS NOT NULL AND public.can_manage_csw_team(channel.team_id))
      )
  );
END;
$function$;

REVOKE ALL ON FUNCTION public.can_access_csw_chat_channel(text, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.can_access_csw_chat_channel(text, text) TO authenticated;

-- ---------------------------------------------------------------------------
-- Game and practice availability
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.csw_event_availability (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  event_type text NOT NULL CHECK (event_type IN ('game', 'practice')),
  event_id text NOT NULL CHECK (pg_catalog.char_length(event_id) BETWEEN 1 AND 100),
  team_id text NOT NULL CHECK (pg_catalog.char_length(team_id) BETWEEN 1 AND 100),
  student_email text NOT NULL CHECK (pg_catalog.char_length(student_email) BETWEEN 3 AND 320),
  student_name text NOT NULL DEFAULT '' CHECK (pg_catalog.char_length(student_name) <= 200),
  status text NOT NULL DEFAULT 'pending'
    CHECK (status IN ('pending', 'available', 'unavailable', 'late')),
  note text NOT NULL DEFAULT '' CHECK (pg_catalog.char_length(note) <= 500),
  submitted_by_email text NOT NULL DEFAULT '' CHECK (pg_catalog.char_length(submitted_by_email) <= 320),
  created_at timestamp with time zone NOT NULL DEFAULT pg_catalog.now(),
  updated_at timestamp with time zone NOT NULL DEFAULT pg_catalog.now(),
  UNIQUE (event_type, event_id, student_email)
);

CREATE INDEX IF NOT EXISTS idx_csw_event_availability_event
ON public.csw_event_availability (event_type, event_id, status);

CREATE INDEX IF NOT EXISTS idx_csw_event_availability_student
ON public.csw_event_availability (pg_catalog.lower(student_email), event_type, event_id);

ALTER TABLE public.csw_event_availability ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.csw_event_availability FORCE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.csw_event_availability FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.csw_event_availability TO authenticated;

DROP POLICY IF EXISTS "Staff read event availability" ON public.csw_event_availability;
CREATE POLICY "Staff read event availability"
ON public.csw_event_availability FOR SELECT TO authenticated
USING (
  public.is_csw_ad_user()
  OR public.csw_can_manage_any_team(ARRAY[team_id])
);

DROP POLICY IF EXISTS "Staff manage event availability" ON public.csw_event_availability;
CREATE POLICY "Staff manage event availability"
ON public.csw_event_availability FOR ALL TO authenticated
USING (
  public.is_csw_ad_user()
  OR public.csw_can_manage_any_team(ARRAY[team_id])
)
WITH CHECK (
  public.is_csw_ad_user()
  OR public.csw_can_manage_any_team(ARRAY[team_id])
);

DROP POLICY IF EXISTS "Families read their event availability" ON public.csw_event_availability;
CREATE POLICY "Families read their event availability"
ON public.csw_event_availability FOR SELECT TO authenticated
USING (
  pg_catalog.lower(student_email) = pg_catalog.lower(COALESCE(auth.jwt() ->> 'email', ''))
  OR public.is_csw_parent_for_student(student_email)
);

DROP POLICY IF EXISTS "Families insert their event availability" ON public.csw_event_availability;
CREATE POLICY "Families insert their event availability"
ON public.csw_event_availability FOR INSERT TO authenticated
WITH CHECK (
  pg_catalog.lower(student_email) = pg_catalog.lower(COALESCE(auth.jwt() ->> 'email', ''))
  OR public.is_csw_parent_for_student(student_email)
);

DROP POLICY IF EXISTS "Families update their event availability" ON public.csw_event_availability;
CREATE POLICY "Families update their event availability"
ON public.csw_event_availability FOR UPDATE TO authenticated
USING (
  pg_catalog.lower(student_email) = pg_catalog.lower(COALESCE(auth.jwt() ->> 'email', ''))
  OR public.is_csw_parent_for_student(student_email)
)
WITH CHECK (
  pg_catalog.lower(student_email) = pg_catalog.lower(COALESCE(auth.jwt() ->> 'email', ''))
  OR public.is_csw_parent_for_student(student_email)
);

DROP TRIGGER IF EXISTS csw_event_availability_touch ON public.csw_event_availability;
CREATE TRIGGER csw_event_availability_touch
BEFORE UPDATE ON public.csw_event_availability
FOR EACH ROW EXECUTE FUNCTION public.csw_touch_updated_at();

-- ---------------------------------------------------------------------------
-- Carpool details on the existing away-game RSVP row
-- ---------------------------------------------------------------------------
ALTER TABLE public.csw_game_rsvps
  ADD COLUMN IF NOT EXISTS carpool_role text NOT NULL DEFAULT 'none'
    CHECK (carpool_role IN ('none', 'need_ride', 'can_drive')),
  ADD COLUMN IF NOT EXISTS seats_available integer NOT NULL DEFAULT 0
    CHECK (seats_available BETWEEN 0 AND 8),
  ADD COLUMN IF NOT EXISTS carpool_notes text NOT NULL DEFAULT ''
    CHECK (pg_catalog.char_length(carpool_notes) <= 500);

-- ---------------------------------------------------------------------------
-- Chat replies and mentions
-- ---------------------------------------------------------------------------
ALTER TABLE public.csw_chat_messages
  ADD COLUMN IF NOT EXISTS reply_to_id uuid REFERENCES public.csw_chat_messages(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS mentioned_emails text[] NOT NULL DEFAULT '{}'::text[]
    CHECK (pg_catalog.cardinality(mentioned_emails) <= 20);

CREATE INDEX IF NOT EXISTS idx_csw_chat_messages_reply
ON public.csw_chat_messages (reply_to_id);

CREATE OR REPLACE FUNCTION public.csw_notify_chat_mentions()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $function$
DECLARE
  v_email text;
  v_user_id uuid;
BEGIN
  IF NEW.mentioned_emails IS NULL OR pg_catalog.cardinality(NEW.mentioned_emails) = 0 THEN
    RETURN NEW;
  END IF;

  FOREACH v_email IN ARRAY NEW.mentioned_emails LOOP
    SELECT profile.id INTO v_user_id
    FROM public.csw_profiles AS profile
    WHERE pg_catalog.lower(profile.email) = pg_catalog.lower(v_email)
      AND profile.id IS DISTINCT FROM NEW.sender_id
    LIMIT 1;

    IF v_user_id IS NOT NULL THEN
      PERFORM public.csw_notify_user(
        v_user_id,
        'chat_mention',
        'You were mentioned in team chat',
        pg_catalog.left(COALESCE(NEW.sender_name, '') || ': ' || COALESCE(NEW.message, ''), 1000),
        './?chat=' || COALESCE(NEW.channel_id, '')
      );
    END IF;
  END LOOP;

  RETURN NEW;
END;
$function$;

REVOKE ALL ON FUNCTION public.csw_notify_chat_mentions() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS csw_notify_chat_mentions ON public.csw_chat_messages;
CREATE TRIGGER csw_notify_chat_mentions
AFTER INSERT ON public.csw_chat_messages
FOR EACH ROW EXECUTE FUNCTION public.csw_notify_chat_mentions();

-- ---------------------------------------------------------------------------
-- Family self-service views
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.get_csw_my_equipment()
RETURNS TABLE (
  id uuid,
  equipment_id uuid,
  item_name text,
  team_id text,
  assigned_to text,
  assignee_email text,
  checked_out_at timestamp with time zone,
  due_at timestamp with time zone,
  returned_at timestamp with time zone,
  notes text,
  item_status text
)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $function$
  SELECT
    checkout.id,
    checkout.equipment_id,
    equipment.name,
    checkout.team_id,
    checkout.assigned_to,
    checkout.assignee_email,
    checkout.checked_out_at,
    checkout.due_at,
    checkout.returned_at,
    checkout.notes,
    CASE
      WHEN checkout.returned_at IS NOT NULL THEN 'returned'
      WHEN checkout.due_at IS NOT NULL AND checkout.due_at < pg_catalog.now() THEN 'overdue'
      ELSE 'out'
    END
  FROM public.csw_equipment_checkouts AS checkout
  JOIN public.csw_equipment AS equipment ON equipment.id = checkout.equipment_id
  WHERE pg_catalog.lower(checkout.assignee_email) = pg_catalog.lower(COALESCE(auth.jwt() ->> 'email', ''))
     OR EXISTS (
       SELECT 1 FROM public.csw_parent_links AS link
       WHERE link.parent_id = auth.uid()
         AND pg_catalog.lower(link.student_email) = pg_catalog.lower(checkout.assignee_email)
     )
  ORDER BY checkout.returned_at NULLS FIRST, checkout.due_at NULLS LAST, checkout.checked_out_at DESC;
$function$;

REVOKE ALL ON FUNCTION public.get_csw_my_equipment() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.get_csw_my_equipment() TO authenticated;

CREATE OR REPLACE FUNCTION public.get_csw_my_volunteer_hours()
RETURNS TABLE (
  id uuid,
  event_id uuid,
  title text,
  event_date date,
  team_id text,
  role text,
  status text,
  hours numeric,
  completed_at timestamp with time zone,
  checked_in_at timestamp with time zone,
  checked_out_at timestamp with time zone
)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $function$
  SELECT
    signup.id,
    event.id,
    event.title,
    event.event_date,
    signup.team_id,
    signup.role,
    signup.status,
    signup.hours,
    signup.completed_at,
    signup.checked_in_at,
    signup.checked_out_at
  FROM public.csw_volunteer_signups AS signup
  JOIN public.csw_volunteer_events AS event ON event.id = signup.event_id
  WHERE pg_catalog.lower(signup.email) = pg_catalog.lower(COALESCE(auth.jwt() ->> 'email', ''))
     OR EXISTS (
       SELECT 1 FROM public.csw_parent_links AS link
       WHERE link.parent_id = auth.uid()
         AND pg_catalog.lower(link.student_email) = pg_catalog.lower(signup.email)
     )
  ORDER BY event.event_date DESC, signup.created_at DESC;
$function$;

REVOKE ALL ON FUNCTION public.get_csw_my_volunteer_hours() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.get_csw_my_volunteer_hours() TO authenticated;

NOTIFY pgrst, 'reload schema';
