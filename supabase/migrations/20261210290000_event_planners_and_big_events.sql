-- Per-game and per-practice event planners plus AD-managed big-event projects.
-- Plans are optional and stored separately from the public schedule.

CREATE TABLE IF NOT EXISTS public.csw_event_plans (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  event_type text NOT NULL CHECK (event_type IN ('game', 'practice')),
  event_id text NOT NULL,
  team_id text NOT NULL,
  enabled boolean NOT NULL DEFAULT true,
  title text NOT NULL DEFAULT 'Event plan' CHECK (char_length(title) <= 160),
  notes text NOT NULL DEFAULT '' CHECK (char_length(notes) <= 4000),
  items jsonb NOT NULL DEFAULT '[]'::jsonb CHECK (jsonb_typeof(items) = 'array'),
  created_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  updated_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (event_type, event_id)
);

CREATE INDEX IF NOT EXISTS csw_event_plans_team_idx
ON public.csw_event_plans (team_id, updated_at DESC);

ALTER TABLE public.csw_event_plans ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.csw_event_plans FORCE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.csw_event_plans FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS csw_event_plans_updated_at ON public.csw_event_plans;
CREATE TRIGGER csw_event_plans_updated_at
BEFORE UPDATE ON public.csw_event_plans
FOR EACH ROW EXECUTE FUNCTION public.update_updated_at_column();

CREATE TABLE IF NOT EXISTS public.csw_event_plan_templates (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name text NOT NULL CHECK (char_length(name) BETWEEN 1 AND 160),
  team_id text,
  items jsonb NOT NULL DEFAULT '[]'::jsonb CHECK (jsonb_typeof(items) = 'array'),
  created_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS csw_event_plan_templates_team_idx
ON public.csw_event_plan_templates (team_id, updated_at DESC);

ALTER TABLE public.csw_event_plan_templates ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.csw_event_plan_templates FORCE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.csw_event_plan_templates FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS csw_event_plan_templates_updated_at ON public.csw_event_plan_templates;
CREATE TRIGGER csw_event_plan_templates_updated_at
BEFORE UPDATE ON public.csw_event_plan_templates
FOR EACH ROW EXECUTE FUNCTION public.update_updated_at_column();

CREATE OR REPLACE FUNCTION public.csw_event_plan_team_id(p_event_type text, p_event_id text)
RETURNS text
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $function$
DECLARE
  v_team_id text;
BEGIN
  IF p_event_type = 'game' THEN
    SELECT game.team_id INTO v_team_id
    FROM public.csw_games AS game
    WHERE game.id::text = p_event_id;
  ELSIF p_event_type = 'practice' THEN
    SELECT practice.team_id INTO v_team_id
    FROM public.csw_practices AS practice
    WHERE practice.id = p_event_id;
  ELSE
    RAISE EXCEPTION 'Unsupported event type.';
  END IF;

  IF v_team_id IS NULL THEN
    RAISE EXCEPTION 'Event not found.';
  END IF;
  RETURN v_team_id;
END;
$function$;

REVOKE ALL ON FUNCTION public.csw_event_plan_team_id(text, text) FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION public.get_csw_event_plan(p_event_type text, p_event_id text)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $function$
DECLARE
  v_team_id text := public.csw_event_plan_team_id(p_event_type, p_event_id);
  v_plan public.csw_event_plans%ROWTYPE;
BEGIN
  IF auth.uid() IS NULL OR NOT public.can_manage_csw_team(v_team_id) THEN
    RAISE EXCEPTION 'You do not have access to this event plan.';
  END IF;

  SELECT * INTO v_plan
  FROM public.csw_event_plans
  WHERE event_type = p_event_type AND event_id = p_event_id;

  RETURN jsonb_build_object(
    'exists', FOUND,
    'enabled', COALESCE(v_plan.enabled, false),
    'title', COALESCE(v_plan.title, 'Event plan'),
    'notes', COALESCE(v_plan.notes, ''),
    'items', COALESCE(v_plan.items, '[]'::jsonb),
    'teamId', v_team_id,
    'updatedAt', v_plan.updated_at
  );
END;
$function$;

REVOKE ALL ON FUNCTION public.get_csw_event_plan(text, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.get_csw_event_plan(text, text) TO authenticated;

CREATE OR REPLACE FUNCTION public.save_csw_event_plan(
  p_event_type text,
  p_event_id text,
  p_enabled boolean,
  p_title text,
  p_notes text,
  p_items jsonb
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $function$
DECLARE
  v_team_id text := public.csw_event_plan_team_id(p_event_type, p_event_id);
  v_plan public.csw_event_plans%ROWTYPE;
BEGIN
  IF auth.uid() IS NULL OR NOT public.can_manage_csw_team(v_team_id) THEN
    RAISE EXCEPTION 'You do not have access to this event plan.';
  END IF;
  IF p_items IS NULL OR jsonb_typeof(p_items) <> 'array' OR jsonb_array_length(p_items) > 200 THEN
    RAISE EXCEPTION 'Plan items must be an array of 200 or fewer items.';
  END IF;

  INSERT INTO public.csw_event_plans
    (event_type, event_id, team_id, enabled, title, notes, items, created_by, updated_by)
  VALUES
    (p_event_type, p_event_id, v_team_id, COALESCE(p_enabled, true),
     pg_catalog.left(COALESCE(NULLIF(pg_catalog.btrim(p_title), ''), 'Event plan'), 160),
     pg_catalog.left(COALESCE(p_notes, ''), 4000), p_items, auth.uid(), auth.uid())
  ON CONFLICT (event_type, event_id) DO UPDATE
  SET enabled = EXCLUDED.enabled,
      title = EXCLUDED.title,
      notes = EXCLUDED.notes,
      items = EXCLUDED.items,
      updated_by = auth.uid(),
      updated_at = now()
  RETURNING * INTO v_plan;

  RETURN jsonb_build_object(
    'exists', true,
    'enabled', v_plan.enabled,
    'title', v_plan.title,
    'notes', v_plan.notes,
    'items', v_plan.items,
    'teamId', v_plan.team_id,
    'updatedAt', v_plan.updated_at
  );
END;
$function$;

REVOKE ALL ON FUNCTION public.save_csw_event_plan(text, text, boolean, text, text, jsonb) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.save_csw_event_plan(text, text, boolean, text, text, jsonb) TO authenticated;

CREATE OR REPLACE FUNCTION public.delete_csw_event_plan(p_event_type text, p_event_id text)
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $function$
DECLARE
  v_team_id text := public.csw_event_plan_team_id(p_event_type, p_event_id);
BEGIN
  IF auth.uid() IS NULL OR NOT public.can_manage_csw_team(v_team_id) THEN
    RAISE EXCEPTION 'You do not have access to this event plan.';
  END IF;
  DELETE FROM public.csw_event_plans
  WHERE event_type = p_event_type AND event_id = p_event_id;
  RETURN FOUND;
END;
$function$;

REVOKE ALL ON FUNCTION public.delete_csw_event_plan(text, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.delete_csw_event_plan(text, text) TO authenticated;

CREATE OR REPLACE FUNCTION public.list_csw_event_plan_reuse(p_team_id text)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $function$
DECLARE
  v_templates jsonb;
  v_plans jsonb;
BEGIN
  IF auth.uid() IS NULL OR NOT public.can_manage_csw_team(p_team_id) THEN
    RAISE EXCEPTION 'You do not have access to these plans.';
  END IF;

  SELECT COALESCE(jsonb_agg(jsonb_build_object(
    'id', template.id,
    'name', template.name,
    'items', template.items,
    'teamId', template.team_id,
    'updatedAt', template.updated_at
  ) ORDER BY template.updated_at DESC), '[]'::jsonb)
  INTO v_templates
  FROM public.csw_event_plan_templates AS template
  WHERE template.team_id IS NULL OR template.team_id = p_team_id;

  SELECT COALESCE(jsonb_agg(jsonb_build_object(
    'id', recent.id,
    'eventType', recent.event_type,
    'eventId', recent.event_id,
    'title', recent.title,
    'items', recent.items,
    'updatedAt', recent.updated_at,
    'eventLabel', recent.event_label
  ) ORDER BY recent.updated_at DESC), '[]'::jsonb)
  INTO v_plans
  FROM (
    SELECT plan.*,
      CASE
        WHEN plan.event_type = 'game' THEN
          COALESCE('Game vs ' || game.opponent || ' · ' || pg_catalog.to_char(game.game_date, 'Mon DD, YYYY'), 'Game')
        WHEN plan.event_type = 'practice' THEN
          COALESCE('Practice · ' || pg_catalog.to_char(practice.practice_date, 'Mon DD, YYYY'), 'Practice')
        ELSE 'Event'
      END AS event_label
    FROM public.csw_event_plans AS plan
    LEFT JOIN public.csw_games AS game
      ON plan.event_type = 'game' AND game.id::text = plan.event_id
    LEFT JOIN public.csw_practices AS practice
      ON plan.event_type = 'practice' AND practice.id = plan.event_id
    WHERE plan.team_id = p_team_id
    ORDER BY plan.updated_at DESC
    LIMIT 50
  ) AS recent;

  RETURN jsonb_build_object('templates', v_templates, 'plans', v_plans);
END;
$function$;

REVOKE ALL ON FUNCTION public.list_csw_event_plan_reuse(text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.list_csw_event_plan_reuse(text) TO authenticated;

CREATE OR REPLACE FUNCTION public.save_csw_event_plan_template(p_name text, p_team_id text, p_items jsonb)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $function$
DECLARE
  v_template public.csw_event_plan_templates%ROWTYPE;
BEGIN
  IF auth.uid() IS NULL OR NOT public.can_manage_csw_team(p_team_id) THEN
    RAISE EXCEPTION 'You do not have access to save this plan template.';
  END IF;
  IF p_items IS NULL OR jsonb_typeof(p_items) <> 'array' THEN
    RAISE EXCEPTION 'Template items must be an array.';
  END IF;

  INSERT INTO public.csw_event_plan_templates (name, team_id, items, created_by)
  VALUES (pg_catalog.left(COALESCE(NULLIF(pg_catalog.btrim(p_name), ''), 'Reusable plan'), 160), p_team_id, p_items, auth.uid())
  RETURNING * INTO v_template;

  RETURN jsonb_build_object('id', v_template.id, 'name', v_template.name, 'items', v_template.items);
END;
$function$;

REVOKE ALL ON FUNCTION public.save_csw_event_plan_template(text, text, jsonb) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.save_csw_event_plan_template(text, text, jsonb) TO authenticated;

CREATE OR REPLACE FUNCTION public.delete_csw_event_plan_template(p_id uuid)
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $function$
DECLARE
  v_team_id text;
BEGIN
  SELECT team_id INTO v_team_id FROM public.csw_event_plan_templates WHERE id = p_id;
  IF NOT FOUND THEN
    RETURN false;
  END IF;
  IF auth.uid() IS NULL OR NOT (public.is_csw_ad_user() OR (v_team_id IS NOT NULL AND public.can_manage_csw_team(v_team_id))) THEN
    RAISE EXCEPTION 'You do not have access to delete this template.';
  END IF;
  DELETE FROM public.csw_event_plan_templates WHERE id = p_id;
  RETURN true;
END;
$function$;

REVOKE ALL ON FUNCTION public.delete_csw_event_plan_template(uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.delete_csw_event_plan_template(uuid) TO authenticated;

-- Big-event projects -------------------------------------------------------

CREATE TABLE IF NOT EXISTS public.csw_big_events (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  slug text NOT NULL UNIQUE CHECK (char_length(slug) BETWEEN 1 AND 120),
  title text NOT NULL CHECK (char_length(title) BETWEEN 1 AND 180),
  summary text NOT NULL DEFAULT '' CHECK (char_length(summary) <= 600),
  description text NOT NULL DEFAULT '' CHECK (char_length(description) <= 6000),
  event_date date,
  start_time text NOT NULL DEFAULT '' CHECK (char_length(start_time) <= 80),
  end_time text NOT NULL DEFAULT '' CHECK (char_length(end_time) <= 80),
  location text NOT NULL DEFAULT '' CHECK (char_length(location) <= 500),
  meeting_point text NOT NULL DEFAULT '' CHECK (char_length(meeting_point) <= 500),
  event_lead text NOT NULL DEFAULT '' CHECK (char_length(event_lead) <= 160),
  contact_email text NOT NULL DEFAULT '' CHECK (char_length(contact_email) <= 320),
  status text NOT NULL DEFAULT 'Draft' CHECK (status IN ('Draft', 'Planning', 'Ready', 'Live', 'Complete', 'Cancelled')),
  visibility text NOT NULL DEFAULT 'private' CHECK (visibility IN ('private', 'public')),
  public_summary text NOT NULL DEFAULT '' CHECK (char_length(public_summary) <= 2000),
  logistics_notes text NOT NULL DEFAULT '' CHECK (char_length(logistics_notes) <= 6000),
  links jsonb NOT NULL DEFAULT '[]'::jsonb CHECK (jsonb_typeof(links) = 'array'),
  created_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  updated_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  public_published_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS csw_big_events_date_idx
ON public.csw_big_events (event_date, status);

ALTER TABLE public.csw_big_events ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.csw_big_events FORCE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.csw_big_events FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS csw_big_events_updated_at ON public.csw_big_events;
CREATE TRIGGER csw_big_events_updated_at
BEFORE UPDATE ON public.csw_big_events
FOR EACH ROW EXECUTE FUNCTION public.update_updated_at_column();

CREATE TABLE IF NOT EXISTS public.csw_big_event_items (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  event_id uuid NOT NULL REFERENCES public.csw_big_events(id) ON DELETE CASCADE,
  item_type text NOT NULL CHECK (item_type IN ('timeline', 'checklist')),
  title text NOT NULL CHECK (char_length(title) BETWEEN 1 AND 240),
  details text NOT NULL DEFAULT '' CHECK (char_length(details) <= 4000),
  watch_out text NOT NULL DEFAULT '' CHECK (char_length(watch_out) <= 2000),
  owner text NOT NULL DEFAULT '' CHECK (char_length(owner) <= 160),
  category text NOT NULL DEFAULT '' CHECK (char_length(category) <= 80),
  start_time text NOT NULL DEFAULT '' CHECK (char_length(start_time) <= 40),
  duration_minutes integer CHECK (duration_minutes IS NULL OR duration_minutes BETWEEN 1 AND 1440),
  due_date date,
  completed boolean NOT NULL DEFAULT false,
  sort_order integer NOT NULL DEFAULT 0,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS csw_big_event_items_event_idx
ON public.csw_big_event_items (event_id, item_type, sort_order);

ALTER TABLE public.csw_big_event_items ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.csw_big_event_items FORCE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.csw_big_event_items FROM PUBLIC, anon, authenticated;

CREATE TABLE IF NOT EXISTS public.csw_big_event_collaborators (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  event_id uuid NOT NULL REFERENCES public.csw_big_events(id) ON DELETE CASCADE,
  profile_id uuid NOT NULL REFERENCES public.csw_profiles(id) ON DELETE CASCADE,
  email text NOT NULL DEFAULT '' CHECK (char_length(email) <= 320),
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (event_id, profile_id)
);

CREATE INDEX IF NOT EXISTS csw_big_event_collaborators_event_idx
ON public.csw_big_event_collaborators (event_id);

ALTER TABLE public.csw_big_event_collaborators ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.csw_big_event_collaborators FORCE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.csw_big_event_collaborators FROM PUBLIC, anon, authenticated;

CREATE TABLE IF NOT EXISTS public.csw_big_event_shares (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  event_id uuid NOT NULL REFERENCES public.csw_big_events(id) ON DELETE CASCADE,
  channel text NOT NULL CHECK (channel IN ('in_app', 'email')),
  audience text[] NOT NULL DEFAULT ARRAY[]::text[],
  recipient_count integer NOT NULL DEFAULT 0,
  sent_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  sent_at timestamptz NOT NULL DEFAULT now(),
  status text NOT NULL DEFAULT 'sent' CHECK (status IN ('sent', 'partial', 'failed')),
  detail text NOT NULL DEFAULT '' CHECK (char_length(detail) <= 2000)
);

CREATE INDEX IF NOT EXISTS csw_big_event_shares_event_idx
ON public.csw_big_event_shares (event_id, sent_at DESC);

ALTER TABLE public.csw_big_event_shares ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.csw_big_event_shares FORCE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.csw_big_event_shares FROM PUBLIC, anon, authenticated;

CREATE TABLE IF NOT EXISTS public.csw_big_event_rsvps (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  event_id uuid NOT NULL REFERENCES public.csw_big_events(id) ON DELETE CASCADE,
  name text NOT NULL CHECK (char_length(name) BETWEEN 1 AND 160),
  email text NOT NULL CHECK (char_length(email) <= 320),
  role text NOT NULL DEFAULT '' CHECK (char_length(role) <= 40),
  response text NOT NULL DEFAULT 'attending' CHECK (response IN ('attending', 'maybe', 'not_attending', 'volunteer')),
  notes text NOT NULL DEFAULT '' CHECK (char_length(notes) <= 2000),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (event_id, email)
);

CREATE INDEX IF NOT EXISTS csw_big_event_rsvps_event_idx
ON public.csw_big_event_rsvps (event_id, created_at DESC);

ALTER TABLE public.csw_big_event_rsvps ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.csw_big_event_rsvps FORCE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.csw_big_event_rsvps FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS csw_big_event_rsvps_updated_at ON public.csw_big_event_rsvps;
CREATE TRIGGER csw_big_event_rsvps_updated_at
BEFORE UPDATE ON public.csw_big_event_rsvps
FOR EACH ROW EXECUTE FUNCTION public.update_updated_at_column();

CREATE OR REPLACE FUNCTION public.csw_slugify(p_text text)
RETURNS text
LANGUAGE sql
IMMUTABLE
SET search_path = ''
AS $function$
  SELECT COALESCE(NULLIF(pg_catalog.btrim(pg_catalog.regexp_replace(pg_catalog.lower(COALESCE(p_text, '')), '[^a-z0-9]+', '-', 'g'), '-'), ''), 'event');
$function$;

REVOKE ALL ON FUNCTION public.csw_slugify(text) FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION public.csw_unique_big_event_slug(p_base text, p_event_id uuid DEFAULT NULL)
RETURNS text
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $function$
DECLARE
  v_base text := public.csw_slugify(p_base);
  v_candidate text := v_base;
  v_index integer := 1;
BEGIN
  WHILE EXISTS (
    SELECT 1 FROM public.csw_big_events AS event
    WHERE event.slug = v_candidate
      AND (p_event_id IS NULL OR event.id <> p_event_id)
  ) LOOP
    v_index := v_index + 1;
    v_candidate := v_base || '-' || v_index;
  END LOOP;
  RETURN pg_catalog.left(v_candidate, 120);
END;
$function$;

REVOKE ALL ON FUNCTION public.csw_unique_big_event_slug(text, uuid) FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION public.can_manage_csw_big_event(p_event_id uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $function$
  SELECT auth.uid() IS NOT NULL AND (
    public.is_csw_ad_user()
    OR EXISTS (
      SELECT 1 FROM public.csw_big_event_collaborators AS collaborator
      WHERE collaborator.event_id = p_event_id
        AND collaborator.profile_id = auth.uid()
    )
  );
$function$;

REVOKE ALL ON FUNCTION public.can_manage_csw_big_event(uuid) FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION public.list_csw_big_events()
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $function$
DECLARE
  v_events jsonb;
BEGIN
  IF auth.uid() IS NULL THEN
    RETURN '[]'::jsonb;
  END IF;

  SELECT COALESCE(jsonb_agg(jsonb_build_object(
    'id', event.id,
    'slug', event.slug,
    'title', event.title,
    'summary', event.summary,
    'eventDate', event.event_date,
    'startTime', event.start_time,
    'endTime', event.end_time,
    'location', event.location,
    'status', event.status,
    'visibility', event.visibility,
    'updatedAt', event.updated_at,
    'timelineCount', (SELECT count(*) FROM public.csw_big_event_items AS item WHERE item.event_id = event.id AND item.item_type = 'timeline'),
    'checklistCount', (SELECT count(*) FROM public.csw_big_event_items AS item WHERE item.event_id = event.id AND item.item_type = 'checklist'),
    'rsvpCount', (SELECT count(*) FROM public.csw_big_event_rsvps AS rsvp WHERE rsvp.event_id = event.id),
    'collaboratorCount', (SELECT count(*) FROM public.csw_big_event_collaborators AS collaborator WHERE collaborator.event_id = event.id)
  ) ORDER BY COALESCE(event.event_date, event.created_at::date) DESC, event.updated_at DESC), '[]'::jsonb)
  INTO v_events
  FROM public.csw_big_events AS event
  WHERE public.is_csw_ad_user()
     OR EXISTS (
       SELECT 1 FROM public.csw_big_event_collaborators AS collaborator
       WHERE collaborator.event_id = event.id AND collaborator.profile_id = auth.uid()
     );

  RETURN v_events;
END;
$function$;

REVOKE ALL ON FUNCTION public.list_csw_big_events() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.list_csw_big_events() TO authenticated;

CREATE OR REPLACE FUNCTION public.get_csw_big_event(p_event_id uuid)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $function$
DECLARE
  v_event public.csw_big_events%ROWTYPE;
  v_timeline jsonb;
  v_checklist jsonb;
  v_collaborators jsonb;
  v_rsvps jsonb;
  v_shares jsonb;
BEGIN
  IF NOT public.can_manage_csw_big_event(p_event_id) THEN
    RAISE EXCEPTION 'You do not have access to this big event.';
  END IF;

  SELECT * INTO v_event FROM public.csw_big_events WHERE id = p_event_id;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Big event not found.';
  END IF;

  SELECT COALESCE(jsonb_agg(jsonb_build_object(
    'id', item.id, 'title', item.title, 'details', item.details, 'watchOut', item.watch_out,
    'owner', item.owner, 'category', item.category, 'startTime', item.start_time,
    'durationMinutes', item.duration_minutes, 'sortOrder', item.sort_order
  ) ORDER BY item.sort_order), '[]'::jsonb)
  INTO v_timeline
  FROM public.csw_big_event_items AS item
  WHERE item.event_id = p_event_id AND item.item_type = 'timeline';

  SELECT COALESCE(jsonb_agg(jsonb_build_object(
    'id', item.id, 'title', item.title, 'details', item.details, 'watchOut', item.watch_out,
    'owner', item.owner, 'category', item.category, 'dueDate', item.due_date,
    'completed', item.completed, 'sortOrder', item.sort_order
  ) ORDER BY item.sort_order), '[]'::jsonb)
  INTO v_checklist
  FROM public.csw_big_event_items AS item
  WHERE item.event_id = p_event_id AND item.item_type = 'checklist';

  SELECT COALESCE(jsonb_agg(jsonb_build_object(
    'id', collaborator.id, 'profileId', collaborator.profile_id, 'email', collaborator.email,
    'name', profile.full_name, 'role', profile.role
  ) ORDER BY profile.full_name), '[]'::jsonb)
  INTO v_collaborators
  FROM public.csw_big_event_collaborators AS collaborator
  LEFT JOIN public.csw_profiles AS profile ON profile.id = collaborator.profile_id
  WHERE collaborator.event_id = p_event_id;

  SELECT COALESCE(jsonb_agg(jsonb_build_object(
    'id', rsvp.id, 'name', rsvp.name, 'email', rsvp.email, 'role', rsvp.role,
    'response', rsvp.response, 'notes', rsvp.notes, 'createdAt', rsvp.created_at
  ) ORDER BY rsvp.created_at DESC), '[]'::jsonb)
  INTO v_rsvps
  FROM public.csw_big_event_rsvps AS rsvp
  WHERE rsvp.event_id = p_event_id;

  SELECT COALESCE(jsonb_agg(jsonb_build_object(
    'id', share.id, 'channel', share.channel, 'audience', share.audience,
    'recipientCount', share.recipient_count, 'sentAt', share.sent_at,
    'status', share.status, 'detail', share.detail
  ) ORDER BY share.sent_at DESC), '[]'::jsonb)
  INTO v_shares
  FROM public.csw_big_event_shares AS share
  WHERE share.event_id = p_event_id;

  RETURN jsonb_build_object(
    'id', v_event.id, 'slug', v_event.slug, 'title', v_event.title,
    'summary', v_event.summary, 'description', v_event.description,
    'eventDate', v_event.event_date, 'startTime', v_event.start_time, 'endTime', v_event.end_time,
    'location', v_event.location, 'meetingPoint', v_event.meeting_point,
    'eventLead', v_event.event_lead, 'contactEmail', v_event.contact_email,
    'status', v_event.status, 'visibility', v_event.visibility,
    'publicSummary', v_event.public_summary, 'logisticsNotes', v_event.logistics_notes,
    'links', v_event.links, 'timeline', v_timeline, 'checklist', v_checklist,
    'collaborators', v_collaborators, 'rsvps', v_rsvps, 'shares', v_shares,
    'canManage', true
  );
END;
$function$;

REVOKE ALL ON FUNCTION public.get_csw_big_event(uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.get_csw_big_event(uuid) TO authenticated;

CREATE OR REPLACE FUNCTION public.save_csw_big_event(
  p_event_id uuid,
  p_payload jsonb,
  p_items jsonb,
  p_checklist jsonb
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $function$
DECLARE
  v_id uuid := p_event_id;
  v_existing public.csw_big_events%ROWTYPE;
  v_is_ad boolean := public.is_csw_ad_user();
  v_title text := pg_catalog.left(COALESCE(NULLIF(pg_catalog.btrim(p_payload->>'title'), ''), 'Untitled big event'), 180);
  v_slug text;
  v_status text;
  v_visibility text;
  v_links jsonb := COALESCE(p_payload->'links', '[]'::jsonb);
  v_item jsonb;
  v_order integer := 0;
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'Sign in to save a big event.';
  END IF;
  IF p_items IS NULL OR jsonb_typeof(p_items) <> 'array' OR jsonb_array_length(p_items) > 300 THEN
    RAISE EXCEPTION 'Timeline items must be an array of 300 or fewer items.';
  END IF;
  IF p_checklist IS NULL OR jsonb_typeof(p_checklist) <> 'array' OR jsonb_array_length(p_checklist) > 300 THEN
    RAISE EXCEPTION 'Checklist items must be an array of 300 or fewer items.';
  END IF;
  IF jsonb_typeof(v_links) <> 'array' THEN
    v_links := '[]'::jsonb;
  END IF;

  v_status := CASE
    WHEN p_payload->>'status' IN ('Draft', 'Planning', 'Ready', 'Live', 'Complete', 'Cancelled') THEN p_payload->>'status'
    ELSE 'Draft'
  END;
  v_visibility := CASE WHEN p_payload->>'visibility' = 'public' THEN 'public' ELSE 'private' END;

  IF v_id IS NULL THEN
    IF NOT v_is_ad THEN
      RAISE EXCEPTION 'Only an Athletic Director can create a big event.';
    END IF;
    v_slug := public.csw_unique_big_event_slug(COALESCE(NULLIF(pg_catalog.btrim(p_payload->>'slug'), ''), v_title), NULL);
    INSERT INTO public.csw_big_events (
      slug, title, summary, description, event_date, start_time, end_time, location,
      meeting_point, event_lead, contact_email, status, visibility, public_summary,
      logistics_notes, links, created_by, updated_by, public_published_at
    ) VALUES (
      v_slug, v_title,
      pg_catalog.left(COALESCE(p_payload->>'summary', ''), 600),
      pg_catalog.left(COALESCE(p_payload->>'description', ''), 6000),
      NULLIF(p_payload->>'eventDate', '')::date,
      pg_catalog.left(COALESCE(p_payload->>'startTime', ''), 80),
      pg_catalog.left(COALESCE(p_payload->>'endTime', ''), 80),
      pg_catalog.left(COALESCE(p_payload->>'location', ''), 500),
      pg_catalog.left(COALESCE(p_payload->>'meetingPoint', ''), 500),
      pg_catalog.left(COALESCE(p_payload->>'eventLead', ''), 160),
      pg_catalog.left(COALESCE(p_payload->>'contactEmail', ''), 320),
      v_status, v_visibility,
      pg_catalog.left(COALESCE(p_payload->>'publicSummary', ''), 2000),
      pg_catalog.left(COALESCE(p_payload->>'logisticsNotes', ''), 6000),
      v_links, auth.uid(), auth.uid(),
      CASE WHEN v_visibility = 'public' THEN now() ELSE NULL END
    ) RETURNING id, slug INTO v_id, v_slug;
  ELSE
    SELECT * INTO v_existing FROM public.csw_big_events WHERE id = v_id FOR UPDATE;
    IF NOT FOUND THEN
      RAISE EXCEPTION 'Big event not found.';
    END IF;
    IF NOT public.can_manage_csw_big_event(v_id) THEN
      RAISE EXCEPTION 'You do not have access to edit this big event.';
    END IF;

    IF v_is_ad THEN
      v_slug := public.csw_unique_big_event_slug(COALESCE(NULLIF(pg_catalog.btrim(p_payload->>'slug'), ''), v_existing.slug, v_title), v_id);
    ELSE
      v_slug := v_existing.slug;
      v_visibility := v_existing.visibility;
    END IF;

    UPDATE public.csw_big_events
    SET slug = v_slug,
        title = v_title,
        summary = pg_catalog.left(COALESCE(p_payload->>'summary', ''), 600),
        description = pg_catalog.left(COALESCE(p_payload->>'description', ''), 6000),
        event_date = NULLIF(p_payload->>'eventDate', '')::date,
        start_time = pg_catalog.left(COALESCE(p_payload->>'startTime', ''), 80),
        end_time = pg_catalog.left(COALESCE(p_payload->>'endTime', ''), 80),
        location = pg_catalog.left(COALESCE(p_payload->>'location', ''), 500),
        meeting_point = pg_catalog.left(COALESCE(p_payload->>'meetingPoint', ''), 500),
        event_lead = pg_catalog.left(COALESCE(p_payload->>'eventLead', ''), 160),
        contact_email = pg_catalog.left(COALESCE(p_payload->>'contactEmail', ''), 320),
        status = v_status,
        visibility = v_visibility,
        public_summary = pg_catalog.left(COALESCE(p_payload->>'publicSummary', ''), 2000),
        logistics_notes = pg_catalog.left(COALESCE(p_payload->>'logisticsNotes', ''), 6000),
        links = v_links,
        updated_by = auth.uid(),
        updated_at = now(),
        public_published_at = CASE
          WHEN v_visibility = 'public' THEN COALESCE(v_existing.public_published_at, now())
          ELSE NULL
        END
    WHERE id = v_id;
  END IF;

  DELETE FROM public.csw_big_event_items WHERE event_id = v_id;

  FOR v_item IN SELECT value FROM jsonb_array_elements(p_items) LOOP
    INSERT INTO public.csw_big_event_items
      (event_id, item_type, title, details, watch_out, owner, category, start_time, duration_minutes, sort_order)
    VALUES
      (v_id, 'timeline',
       pg_catalog.left(COALESCE(NULLIF(pg_catalog.btrim(v_item->>'title'), ''), 'Planner point'), 240),
       pg_catalog.left(COALESCE(v_item->>'details', ''), 4000),
       pg_catalog.left(COALESCE(v_item->>'watchOut', ''), 2000),
       pg_catalog.left(COALESCE(v_item->>'owner', ''), 160),
       pg_catalog.left(COALESCE(v_item->>'category', ''), 80),
       pg_catalog.left(COALESCE(v_item->>'startTime', ''), 40),
       NULLIF(v_item->>'durationMinutes', '')::integer,
       v_order);
    v_order := v_order + 1;
  END LOOP;

  v_order := 0;
  FOR v_item IN SELECT value FROM jsonb_array_elements(p_checklist) LOOP
    INSERT INTO public.csw_big_event_items
      (event_id, item_type, title, details, watch_out, owner, category, due_date, completed, sort_order)
    VALUES
      (v_id, 'checklist',
       pg_catalog.left(COALESCE(NULLIF(pg_catalog.btrim(v_item->>'title'), ''), 'Checklist item'), 240),
       pg_catalog.left(COALESCE(v_item->>'details', ''), 4000),
       pg_catalog.left(COALESCE(v_item->>'watchOut', ''), 2000),
       pg_catalog.left(COALESCE(v_item->>'owner', ''), 160),
       pg_catalog.left(COALESCE(v_item->>'category', ''), 80),
       NULLIF(v_item->>'dueDate', '')::date,
       COALESCE((v_item->>'completed')::boolean, false),
       v_order);
    v_order := v_order + 1;
  END LOOP;

  RETURN jsonb_build_object('id', v_id, 'slug', v_slug);
END;
$function$;

REVOKE ALL ON FUNCTION public.save_csw_big_event(uuid, jsonb, jsonb, jsonb) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.save_csw_big_event(uuid, jsonb, jsonb, jsonb) TO authenticated;

CREATE OR REPLACE FUNCTION public.delete_csw_big_event(p_event_id uuid)
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $function$
BEGIN
  IF NOT public.is_csw_ad_user() THEN
    RAISE EXCEPTION 'Only an Athletic Director can delete a big event.';
  END IF;
  DELETE FROM public.csw_big_events WHERE id = p_event_id;
  RETURN FOUND;
END;
$function$;

REVOKE ALL ON FUNCTION public.delete_csw_big_event(uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.delete_csw_big_event(uuid) TO authenticated;

CREATE OR REPLACE FUNCTION public.add_csw_big_event_collaborator(p_event_id uuid, p_email text)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $function$
DECLARE
  v_profile public.csw_profiles%ROWTYPE;
  v_collaborator public.csw_big_event_collaborators%ROWTYPE;
BEGIN
  IF NOT public.is_csw_ad_user() THEN
    RAISE EXCEPTION 'Only an Athletic Director can add collaborators.';
  END IF;
  SELECT * INTO v_profile FROM public.csw_profiles
  WHERE pg_catalog.lower(email) = pg_catalog.lower(pg_catalog.btrim(COALESCE(p_email, '')))
    AND role IN ('COACH', 'AD')
  LIMIT 1;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'No coach or AD account matches that email.';
  END IF;
  INSERT INTO public.csw_big_event_collaborators (event_id, profile_id, email)
  VALUES (p_event_id, v_profile.id, v_profile.email)
  ON CONFLICT (event_id, profile_id) DO UPDATE SET email = EXCLUDED.email
  RETURNING * INTO v_collaborator;
  RETURN jsonb_build_object('id', v_collaborator.id, 'profileId', v_collaborator.profile_id, 'email', v_collaborator.email, 'name', v_profile.full_name, 'role', v_profile.role);
END;
$function$;

REVOKE ALL ON FUNCTION public.add_csw_big_event_collaborator(uuid, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.add_csw_big_event_collaborator(uuid, text) TO authenticated;

CREATE OR REPLACE FUNCTION public.remove_csw_big_event_collaborator(p_event_id uuid, p_profile_id uuid)
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $function$
BEGIN
  IF NOT public.is_csw_ad_user() THEN
    RAISE EXCEPTION 'Only an Athletic Director can remove collaborators.';
  END IF;
  DELETE FROM public.csw_big_event_collaborators
  WHERE event_id = p_event_id AND profile_id = p_profile_id;
  RETURN FOUND;
END;
$function$;

REVOKE ALL ON FUNCTION public.remove_csw_big_event_collaborator(uuid, uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.remove_csw_big_event_collaborator(uuid, uuid) TO authenticated;

CREATE OR REPLACE FUNCTION public.share_csw_big_event(p_event_id uuid, p_audience text[])
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $function$
DECLARE
  v_event public.csw_big_events%ROWTYPE;
  v_link text;
  v_coaches integer := 0;
  v_students integer := 0;
  v_parents integer := 0;
  v_audience text[] := COALESCE(p_audience, ARRAY[]::text[]);
BEGIN
  IF NOT public.is_csw_ad_user() THEN
    RAISE EXCEPTION 'Only an Athletic Director can share a big event.';
  END IF;
  SELECT * INTO v_event FROM public.csw_big_events WHERE id = p_event_id;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Big event not found.';
  END IF;

  v_link := CASE WHEN v_event.visibility = 'public' THEN '#event/' || v_event.slug ELSE '' END;

  IF 'coaches' = ANY(v_audience) THEN
    INSERT INTO public.csw_user_notifications (user_id, kind, title, body, link)
    SELECT profile.id, 'big_event',
           pg_catalog.left(v_event.title || ' — event plan shared', 160),
           pg_catalog.left(COALESCE(NULLIF(v_event.public_summary, ''), v_event.summary, 'A big event plan is ready for your team.'), 1000),
           pg_catalog.left(v_link, 500)
    FROM public.csw_profiles AS profile
    JOIN public.csw_big_event_collaborators AS collaborator
      ON collaborator.profile_id = profile.id AND collaborator.event_id = p_event_id
    WHERE public.csw_notification_enabled(profile.id, 'big_event');
    GET DIAGNOSTICS v_coaches = ROW_COUNT;
  END IF;

  IF 'students' = ANY(v_audience) THEN
    INSERT INTO public.csw_user_notifications (user_id, kind, title, body, link)
    SELECT profile.id, 'big_event',
           pg_catalog.left(v_event.title || ' — event plan shared', 160),
           pg_catalog.left(COALESCE(NULLIF(v_event.public_summary, ''), v_event.summary, 'A school athletics event plan is ready.'), 1000),
           pg_catalog.left(v_link, 500)
    FROM public.csw_profiles AS profile
    WHERE profile.role = 'STUDENT'
      AND public.csw_notification_enabled(profile.id, 'big_event');
    GET DIAGNOSTICS v_students = ROW_COUNT;
  END IF;

  IF 'parents' = ANY(v_audience) THEN
    INSERT INTO public.csw_user_notifications (user_id, kind, title, body, link)
    SELECT profile.id, 'big_event',
           pg_catalog.left(v_event.title || ' — event plan shared', 160),
           pg_catalog.left(COALESCE(NULLIF(v_event.public_summary, ''), v_event.summary, 'A school athletics event plan is ready.'), 1000),
           pg_catalog.left(v_link, 500)
    FROM public.csw_profiles AS profile
    WHERE profile.role = 'PARENT'
      AND public.csw_notification_enabled(profile.id, 'big_event');
    GET DIAGNOSTICS v_parents = ROW_COUNT;
  END IF;

  INSERT INTO public.csw_big_event_shares
    (event_id, channel, audience, recipient_count, sent_by, status, detail)
  VALUES
    (p_event_id, 'in_app', v_audience, v_coaches + v_students + v_parents, auth.uid(), 'sent',
     pg_catalog.left('In-app notifications queued.', 2000));

  RETURN jsonb_build_object(
    'coaches', v_coaches,
    'students', v_students,
    'parents', v_parents,
    'total', v_coaches + v_students + v_parents,
    'link', v_link
  );
END;
$function$;

REVOKE ALL ON FUNCTION public.share_csw_big_event(uuid, text[]) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.share_csw_big_event(uuid, text[]) TO authenticated;

CREATE OR REPLACE FUNCTION public.list_csw_big_event_rsvps(p_event_id uuid)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $function$
DECLARE
  v_rows jsonb;
BEGIN
  IF NOT public.can_manage_csw_big_event(p_event_id) THEN
    RAISE EXCEPTION 'You do not have access to these responses.';
  END IF;
  SELECT COALESCE(jsonb_agg(jsonb_build_object(
    'id', rsvp.id, 'name', rsvp.name, 'email', rsvp.email, 'role', rsvp.role,
    'response', rsvp.response, 'notes', rsvp.notes, 'createdAt', rsvp.created_at
  ) ORDER BY rsvp.created_at DESC), '[]'::jsonb)
  INTO v_rows
  FROM public.csw_big_event_rsvps AS rsvp
  WHERE rsvp.event_id = p_event_id;
  RETURN v_rows;
END;
$function$;

REVOKE ALL ON FUNCTION public.list_csw_big_event_rsvps(uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.list_csw_big_event_rsvps(uuid) TO authenticated;

CREATE OR REPLACE FUNCTION public.get_public_csw_big_event(p_slug text)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $function$
DECLARE
  v_event public.csw_big_events%ROWTYPE;
  v_timeline jsonb;
  v_checklist jsonb;
  v_can_manage boolean;
BEGIN
  SELECT * INTO v_event FROM public.csw_big_events WHERE slug = pg_catalog.btrim(COALESCE(p_slug, ''));
  IF NOT FOUND THEN
    RETURN NULL;
  END IF;
  v_can_manage := public.can_manage_csw_big_event(v_event.id);
  IF v_event.visibility <> 'public' AND NOT v_can_manage THEN
    RETURN NULL;
  END IF;

  SELECT COALESCE(jsonb_agg(jsonb_build_object(
    'id', item.id, 'title', item.title, 'details', item.details, 'watchOut', item.watch_out,
    'owner', item.owner, 'category', item.category, 'startTime', item.start_time,
    'durationMinutes', item.duration_minutes, 'sortOrder', item.sort_order
  ) ORDER BY item.sort_order), '[]'::jsonb)
  INTO v_timeline
  FROM public.csw_big_event_items AS item
  WHERE item.event_id = v_event.id AND item.item_type = 'timeline';

  SELECT COALESCE(jsonb_agg(jsonb_build_object(
    'id', item.id, 'title', item.title, 'details', item.details, 'watchOut', item.watch_out,
    'owner', item.owner, 'category', item.category, 'dueDate', item.due_date,
    'completed', item.completed, 'sortOrder', item.sort_order
  ) ORDER BY item.sort_order), '[]'::jsonb)
  INTO v_checklist
  FROM public.csw_big_event_items AS item
  WHERE item.event_id = v_event.id AND item.item_type = 'checklist';

  RETURN jsonb_build_object(
    'id', v_event.id, 'slug', v_event.slug, 'title', v_event.title,
    'summary', v_event.summary, 'description', v_event.description,
    'eventDate', v_event.event_date, 'startTime', v_event.start_time, 'endTime', v_event.end_time,
    'location', v_event.location, 'meetingPoint', v_event.meeting_point,
    'eventLead', v_event.event_lead, 'contactEmail', v_event.contact_email,
    'status', v_event.status, 'visibility', v_event.visibility,
    'publicSummary', v_event.public_summary, 'logisticsNotes', v_event.logistics_notes,
    'links', v_event.links, 'timeline', v_timeline, 'checklist', v_checklist,
    'rsvpCount', (SELECT count(*) FROM public.csw_big_event_rsvps AS rsvp WHERE rsvp.event_id = v_event.id),
    'canManage', v_can_manage
  );
END;
$function$;

REVOKE ALL ON FUNCTION public.get_public_csw_big_event(text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.get_public_csw_big_event(text) TO anon, authenticated;

CREATE OR REPLACE FUNCTION public.submit_csw_big_event_rsvp(
  p_slug text,
  p_name text,
  p_email text,
  p_role text,
  p_response text,
  p_notes text
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $function$
DECLARE
  v_event public.csw_big_events%ROWTYPE;
  v_email text := pg_catalog.lower(pg_catalog.btrim(COALESCE(p_email, '')));
  v_name text := pg_catalog.left(pg_catalog.btrim(COALESCE(p_name, '')), 160);
  v_response text := CASE
    WHEN p_response IN ('attending', 'maybe', 'not_attending', 'volunteer') THEN p_response
    ELSE 'attending'
  END;
BEGIN
  SELECT * INTO v_event FROM public.csw_big_events WHERE slug = pg_catalog.btrim(COALESCE(p_slug, ''));
  IF NOT FOUND OR v_event.visibility <> 'public' OR v_event.status = 'Cancelled' THEN
    RAISE EXCEPTION 'This event is not accepting responses.';
  END IF;
  IF v_name = '' OR v_email = '' OR v_email !~* '^[^@\s]+@[^@\s]+\.[^@\s]+$' THEN
    RAISE EXCEPTION 'Enter a valid name and email address.';
  END IF;

  INSERT INTO public.csw_big_event_rsvps (event_id, name, email, role, response, notes)
  VALUES (v_event.id, v_name, v_email, pg_catalog.left(COALESCE(p_role, ''), 40), v_response, pg_catalog.left(COALESCE(p_notes, ''), 2000))
  ON CONFLICT (event_id, email) DO UPDATE
  SET name = EXCLUDED.name,
      role = EXCLUDED.role,
      response = EXCLUDED.response,
      notes = EXCLUDED.notes,
      updated_at = now();

  RETURN jsonb_build_object('ok', true, 'response', v_response);
END;
$function$;

REVOKE ALL ON FUNCTION public.submit_csw_big_event_rsvp(text, text, text, text, text, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.submit_csw_big_event_rsvp(text, text, text, text, text, text) TO anon, authenticated;
