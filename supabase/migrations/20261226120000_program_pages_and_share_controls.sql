-- Program cards and share controls for big events.
-- Run-sheet points become program pages with public/private notes, stable IDs,
-- per-program sharing, and an AD-controlled sharing policy for the full plan.

ALTER TABLE public.csw_big_events
  ADD COLUMN IF NOT EXISTS share_policy jsonb NOT NULL
    DEFAULT '{"fullPlan":"ad_only","programs":"editors","lock":false}'::jsonb
    CHECK (jsonb_typeof(share_policy) = 'object');

ALTER TABLE public.csw_big_event_items
  ADD COLUMN IF NOT EXISTS public_notes text NOT NULL DEFAULT ''
    CHECK (char_length(public_notes) <= 4000);

ALTER TABLE public.csw_big_event_items
  ADD COLUMN IF NOT EXISTS share_visibility text NOT NULL DEFAULT 'inherit'
    CHECK (share_visibility IN ('inherit', 'private', 'staff', 'public'));

ALTER TABLE public.csw_big_event_items
  ADD COLUMN IF NOT EXISTS share_audience jsonb NOT NULL DEFAULT '[]'::jsonb
    CHECK (jsonb_typeof(share_audience) = 'array');

ALTER TABLE public.csw_big_event_items
  ADD COLUMN IF NOT EXISTS shared_at timestamp with time zone;

ALTER TABLE public.csw_big_event_items
  ADD COLUMN IF NOT EXISTS shared_by uuid;

ALTER TABLE public.csw_big_event_shares
  ADD COLUMN IF NOT EXISTS item_id uuid REFERENCES public.csw_big_event_items(id) ON DELETE SET NULL;

CREATE INDEX IF NOT EXISTS csw_big_event_shares_item_idx
  ON public.csw_big_event_shares(event_id, item_id);

CREATE OR REPLACE FUNCTION public.csw_normalize_big_event_share_policy(p_policy jsonb)
RETURNS jsonb
LANGUAGE sql
IMMUTABLE
AS $function$
  SELECT jsonb_build_object(
    'fullPlan', CASE
      WHEN COALESCE(p_policy->>'fullPlan', '') IN ('ad_only', 'editors', 'staff') THEN p_policy->>'fullPlan'
      ELSE 'ad_only'
    END,
    'programs', CASE
      WHEN COALESCE(p_policy->>'programs', '') IN ('ad_only', 'editors', 'staff') THEN p_policy->>'programs'
      ELSE 'editors'
    END,
    'lock', CASE
      WHEN pg_catalog.lower(COALESCE(p_policy->>'lock', 'false')) IN ('true', 't', '1') THEN true
      ELSE false
    END
  );
$function$;

CREATE OR REPLACE FUNCTION public.can_share_csw_big_event(p_event_id uuid, p_scope text DEFAULT 'full')
RETURNS boolean
LANGUAGE plpgsql
STABLE SECURITY DEFINER
SET search_path = ''
AS $function$
DECLARE
  v_event public.csw_big_events%ROWTYPE;
  v_policy jsonb;
  v_mode text;
  v_role text;
BEGIN
  IF auth.uid() IS NULL THEN
    RETURN false;
  END IF;
  SELECT * INTO v_event FROM public.csw_big_events WHERE id = p_event_id;
  IF NOT FOUND THEN
    RETURN false;
  END IF;
  IF public.is_csw_ad_user() THEN
    RETURN true;
  END IF;
  v_policy := public.csw_normalize_big_event_share_policy(v_event.share_policy);
  IF COALESCE((v_policy->>'lock')::boolean, false) THEN
    RETURN false;
  END IF;
  v_mode := CASE WHEN p_scope = 'program' THEN v_policy->>'programs' ELSE v_policy->>'fullPlan' END;
  IF v_mode = 'ad_only' THEN
    RETURN false;
  END IF;
  IF v_mode = 'editors' THEN
    RETURN public.can_manage_csw_big_event(p_event_id);
  END IF;
  IF v_mode = 'staff' THEN
    SELECT profile.role INTO v_role FROM public.csw_profiles AS profile WHERE profile.id = auth.uid();
    RETURN v_role IN ('AD', 'COACH') AND public.can_view_csw_big_event(p_event_id);
  END IF;
  RETURN false;
END;
$function$;

REVOKE ALL ON FUNCTION public.can_share_csw_big_event(uuid, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.can_share_csw_big_event(uuid, text) TO authenticated;

CREATE OR REPLACE FUNCTION public.set_csw_big_event_share_policy(p_event_id uuid, p_policy jsonb)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $function$
DECLARE
  v_policy jsonb;
BEGIN
  IF NOT public.is_csw_ad_user() THEN
    RAISE EXCEPTION 'Only an Athletic Director can change sharing controls.';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM public.csw_big_events WHERE id = p_event_id) THEN
    RAISE EXCEPTION 'Big event not found.';
  END IF;
  v_policy := public.csw_normalize_big_event_share_policy(p_policy);
  UPDATE public.csw_big_events
     SET share_policy = v_policy,
         updated_by = auth.uid(),
         updated_at = now()
   WHERE id = p_event_id;
  RETURN v_policy;
END;
$function$;

REVOKE ALL ON FUNCTION public.set_csw_big_event_share_policy(uuid, jsonb) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.set_csw_big_event_share_policy(uuid, jsonb) TO authenticated;

CREATE OR REPLACE FUNCTION public.save_csw_big_event(p_event_id uuid, p_payload jsonb, p_items jsonb, p_checklist jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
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
  v_participants jsonb := COALESCE(p_payload->'participants', '[]'::jsonb);
  v_share_policy jsonb := '{"fullPlan":"ad_only","programs":"editors","lock":false}'::jsonb;
  v_item jsonb;
  v_item_id uuid;
  v_item_ids uuid[] := ARRAY[]::uuid[];
  v_checklist_ids uuid[] := ARRAY[]::uuid[];
  v_share_visibility text;
  v_share_audience jsonb;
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
  IF jsonb_typeof(v_participants) <> 'array' THEN
    v_participants := '[]'::jsonb;
  END IF;

  v_status := CASE
    WHEN p_payload->>'status' IN ('Draft', 'Planning', 'Ready', 'Live', 'Complete', 'Cancelled') THEN p_payload->>'status'
    ELSE 'Draft'
  END;
  v_visibility := CASE
    WHEN p_payload->>'visibility' IN ('private', 'staff', 'public') THEN p_payload->>'visibility'
    ELSE 'private'
  END;

  IF v_id IS NULL THEN
    IF NOT v_is_ad THEN
      RAISE EXCEPTION 'Only an Athletic Director can create a big event.';
    END IF;
    v_share_policy := public.csw_normalize_big_event_share_policy(p_payload->'sharePolicy');
    v_slug := public.csw_unique_big_event_slug(COALESCE(NULLIF(pg_catalog.btrim(p_payload->>'slug'), ''), v_title), NULL);
    INSERT INTO public.csw_big_events (
      slug, title, summary, description, event_date, start_time, end_time, location,
      meeting_point, event_lead, contact_email, status, visibility, public_summary,
      logistics_notes, links, participants, share_policy, created_by, updated_by, public_published_at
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
      v_links, v_participants, v_share_policy, auth.uid(), auth.uid(),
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
      IF jsonb_typeof(p_payload->'sharePolicy') = 'object' THEN
        v_share_policy := public.csw_normalize_big_event_share_policy(p_payload->'sharePolicy');
      ELSE
        v_share_policy := COALESCE(v_existing.share_policy, v_share_policy);
      END IF;
    ELSE
      v_slug := v_existing.slug;
      v_visibility := v_existing.visibility;
      v_share_policy := COALESCE(v_existing.share_policy, v_share_policy);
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
        participants = v_participants,
        share_policy = v_share_policy,
        updated_by = auth.uid(),
        updated_at = now(),
        public_published_at = CASE
          WHEN v_visibility = 'public' THEN COALESCE(v_existing.public_published_at, now())
          ELSE NULL
        END
    WHERE id = v_id;
  END IF;

  FOR v_item IN SELECT value FROM jsonb_array_elements(p_items) LOOP
    v_item_id := CASE
      WHEN COALESCE(v_item->>'id', '') ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
        THEN (v_item->>'id')::uuid
      ELSE gen_random_uuid()
    END;
    IF EXISTS (
      SELECT 1 FROM public.csw_big_event_items
      WHERE id = v_item_id AND (event_id <> v_id OR item_type <> 'timeline')
    ) THEN
      RAISE EXCEPTION 'Run-sheet item does not belong to this event.';
    END IF;
    v_share_visibility := CASE
      WHEN v_item->>'shareVisibility' IN ('inherit', 'private', 'staff', 'public') THEN v_item->>'shareVisibility'
      ELSE 'inherit'
    END;
    v_share_audience := CASE
      WHEN jsonb_typeof(v_item->'shareAudience') = 'array' THEN v_item->'shareAudience'
      ELSE '[]'::jsonb
    END;
    INSERT INTO public.csw_big_event_items
      (id, event_id, item_type, title, details, watch_out, owner, category, team_id, team_name,
       start_time, duration_minutes, participants, notes, public_notes, share_visibility,
       share_audience, shared_at, shared_by, sort_order)
    VALUES
      (v_item_id, v_id, 'timeline',
       pg_catalog.left(COALESCE(NULLIF(pg_catalog.btrim(v_item->>'title'), ''), 'Program'), 240),
       pg_catalog.left(COALESCE(v_item->>'details', ''), 4000),
       pg_catalog.left(COALESCE(v_item->>'watchOut', ''), 2000),
       pg_catalog.left(COALESCE(v_item->>'owner', ''), 160),
       pg_catalog.left(COALESCE(v_item->>'category', ''), 80),
       pg_catalog.left(COALESCE(v_item->>'teamId', ''), 80),
       pg_catalog.left(COALESCE(v_item->>'teamName', ''), 160),
       pg_catalog.left(COALESCE(v_item->>'startTime', ''), 40),
       NULLIF(v_item->>'durationMinutes', '')::integer,
       CASE WHEN jsonb_typeof(v_item->'participants') = 'array' THEN v_item->'participants' ELSE '[]'::jsonb END,
       pg_catalog.left(COALESCE(v_item->>'notes', ''), 4000),
       pg_catalog.left(COALESCE(v_item->>'publicNotes', ''), 4000),
       v_share_visibility,
       v_share_audience,
       CASE WHEN v_share_visibility = 'inherit' THEN NULL ELSE now() END,
       CASE WHEN v_share_visibility = 'inherit' THEN NULL ELSE auth.uid() END,
       v_order)
    ON CONFLICT (id) DO UPDATE SET
       title = EXCLUDED.title,
       details = EXCLUDED.details,
       watch_out = EXCLUDED.watch_out,
       owner = EXCLUDED.owner,
       category = EXCLUDED.category,
       team_id = EXCLUDED.team_id,
       team_name = EXCLUDED.team_name,
       start_time = EXCLUDED.start_time,
       duration_minutes = EXCLUDED.duration_minutes,
       participants = EXCLUDED.participants,
       notes = EXCLUDED.notes,
       public_notes = EXCLUDED.public_notes,
       share_visibility = EXCLUDED.share_visibility,
       share_audience = EXCLUDED.share_audience,
       shared_at = CASE WHEN EXCLUDED.share_visibility = 'inherit' THEN NULL ELSE public.csw_big_event_items.shared_at END,
       shared_by = CASE WHEN EXCLUDED.share_visibility = 'inherit' THEN NULL ELSE public.csw_big_event_items.shared_by END,
       sort_order = EXCLUDED.sort_order,
       updated_at = now();
    v_item_ids := array_append(v_item_ids, v_item_id);
    v_order := v_order + 1;
  END LOOP;

  DELETE FROM public.csw_big_event_items
   WHERE event_id = v_id
     AND item_type = 'timeline'
     AND NOT (id = ANY(v_item_ids));

  INSERT INTO public.csw_big_event_team_access (event_id, team_id, team_name)
  SELECT v_id,
         pg_catalog.left(COALESCE(item->>'teamId', ''), 80),
         pg_catalog.left(COALESCE(item->>'teamName', ''), 160)
  FROM jsonb_array_elements(p_items) AS item
  WHERE pg_catalog.btrim(COALESCE(item->>'teamId', '')) <> ''
  GROUP BY 2, 3
  ON CONFLICT (event_id, team_id) DO UPDATE SET team_name = EXCLUDED.team_name;

  v_order := 0;
  FOR v_item IN SELECT value FROM jsonb_array_elements(p_checklist) LOOP
    v_item_id := CASE
      WHEN COALESCE(v_item->>'id', '') ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
        THEN (v_item->>'id')::uuid
      ELSE gen_random_uuid()
    END;
    IF EXISTS (
      SELECT 1 FROM public.csw_big_event_items
      WHERE id = v_item_id AND (event_id <> v_id OR item_type <> 'checklist')
    ) THEN
      RAISE EXCEPTION 'Checklist item does not belong to this event.';
    END IF;
    INSERT INTO public.csw_big_event_items
      (id, event_id, item_type, title, details, watch_out, owner, category, due_date, completed, sort_order)
    VALUES
      (v_item_id, v_id, 'checklist',
       pg_catalog.left(COALESCE(NULLIF(pg_catalog.btrim(v_item->>'title'), ''), 'Checklist item'), 240),
       pg_catalog.left(COALESCE(v_item->>'details', ''), 4000),
       pg_catalog.left(COALESCE(v_item->>'watchOut', ''), 2000),
       pg_catalog.left(COALESCE(v_item->>'owner', ''), 160),
       pg_catalog.left(COALESCE(v_item->>'category', ''), 80),
       NULLIF(v_item->>'dueDate', '')::date,
       COALESCE((v_item->>'completed')::boolean, false),
       v_order)
    ON CONFLICT (id) DO UPDATE SET
       title = EXCLUDED.title,
       details = EXCLUDED.details,
       watch_out = EXCLUDED.watch_out,
       owner = EXCLUDED.owner,
       category = EXCLUDED.category,
       due_date = EXCLUDED.due_date,
       completed = EXCLUDED.completed,
       sort_order = EXCLUDED.sort_order,
       updated_at = now();
    v_checklist_ids := array_append(v_checklist_ids, v_item_id);
    v_order := v_order + 1;
  END LOOP;

  DELETE FROM public.csw_big_event_items
   WHERE event_id = v_id
     AND item_type = 'checklist'
     AND NOT (id = ANY(v_checklist_ids));

  RETURN jsonb_build_object('id', v_id, 'slug', v_slug);
END;
$function$;

REVOKE ALL ON FUNCTION public.save_csw_big_event(uuid, jsonb, jsonb, jsonb) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.save_csw_big_event(uuid, jsonb, jsonb, jsonb) TO authenticated;

CREATE OR REPLACE FUNCTION public.get_csw_big_event(p_event_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE
  v_event public.csw_big_events%ROWTYPE;
  v_timeline jsonb;
  v_checklist jsonb;
  v_collaborators jsonb;
  v_rsvps jsonb := '[]'::jsonb;
  v_shares jsonb := '[]'::jsonb;
  v_can_manage boolean;
  v_my_event_role text;
  v_my_responsibility text;
  v_access_level text;
  v_role text;
  v_team_ids text[] := ARRAY[]::text[];
  v_is_ad boolean;
  v_full_access boolean;
  v_viewer_scope text;
  v_team_access jsonb := '[]'::jsonb;
  v_hidden_timeline_count integer := 0;
  v_share_policy jsonb;
  v_can_share_full boolean;
  v_can_share_programs boolean;
BEGIN
  IF NOT public.can_view_csw_big_event(p_event_id) THEN
    RAISE EXCEPTION 'You do not have access to this big event.';
  END IF;

  SELECT * INTO v_event FROM public.csw_big_events WHERE id = p_event_id;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Big event not found.';
  END IF;

  v_can_manage := public.can_manage_csw_big_event(p_event_id);
  v_is_ad := public.is_csw_ad_user();
  v_role := (SELECT profile.role FROM public.csw_profiles AS profile WHERE profile.id = auth.uid());
  v_team_ids := public.csw_user_team_ids();

  SELECT collaborator.event_role, collaborator.responsibility, collaborator.access_level
  INTO v_my_event_role, v_my_responsibility, v_access_level
  FROM public.csw_big_event_collaborators AS collaborator
  WHERE collaborator.event_id = p_event_id AND collaborator.profile_id = auth.uid();

  IF v_is_ad THEN
    v_access_level := 'edit';
    v_my_event_role := COALESCE(v_my_event_role, 'Lead');
  END IF;
  v_full_access := v_is_ad OR v_access_level IS NOT NULL;
  v_share_policy := public.csw_normalize_big_event_share_policy(v_event.share_policy);
  v_can_share_full := public.can_share_csw_big_event(p_event_id, 'full');
  v_can_share_programs := public.can_share_csw_big_event(p_event_id, 'program');

  SELECT COALESCE(jsonb_agg(jsonb_build_object(
    'id', item.id, 'title', item.title, 'details', item.details, 'watchOut', item.watch_out,
    'owner', item.owner, 'category', item.category, 'teamId', item.team_id, 'teamName', item.team_name, 'startTime', item.start_time,
    'durationMinutes', item.duration_minutes, 'sortOrder', item.sort_order,
    'participants', CASE WHEN v_is_ad OR v_role = 'COACH' THEN item.participants ELSE '[]'::jsonb END,
    'notes', CASE WHEN v_is_ad OR v_role = 'COACH' THEN item.notes ELSE '' END,
    'publicNotes', item.public_notes, 'shareVisibility', item.share_visibility,
    'shareAudience', item.share_audience, 'sharedAt', item.shared_at
  ) ORDER BY item.sort_order), '[]'::jsonb)
  INTO v_timeline
  FROM public.csw_big_event_items AS item
  LEFT JOIN public.csw_big_event_team_access AS access
    ON access.event_id = item.event_id AND access.team_id = item.team_id
  WHERE item.event_id = p_event_id AND item.item_type = 'timeline'
    AND (
      v_full_access
      OR item.team_id = ''
      OR (
        item.team_id = ANY(v_team_ids)
        AND (
          v_role = 'COACH'
          OR access.student_access = 'details'
          OR (access.student_access = 'coach_choice' AND access.students_can_view)
        )
      )
      OR EXISTS (
        SELECT 1 FROM public.csw_profiles AS profile
        WHERE profile.id = auth.uid()
          AND EXISTS (
            SELECT 1 FROM jsonb_array_elements(COALESCE(item.participants, '[]'::jsonb)) AS participant
            WHERE pg_catalog.lower(COALESCE(participant->>'email', '')) = pg_catalog.lower(profile.email)
          )
      )
    );

  SELECT count(*) INTO v_hidden_timeline_count
  FROM public.csw_big_event_items AS item
  LEFT JOIN public.csw_big_event_team_access AS access
    ON access.event_id = item.event_id AND access.team_id = item.team_id
  WHERE item.event_id = p_event_id AND item.item_type = 'timeline'
    AND NOT (
      v_full_access
      OR item.team_id = ''
      OR (
        item.team_id = ANY(v_team_ids)
        AND (
          v_role = 'COACH'
          OR access.student_access = 'details'
          OR (access.student_access = 'coach_choice' AND access.students_can_view)
        )
      )
      OR EXISTS (
        SELECT 1 FROM public.csw_profiles AS profile
        WHERE profile.id = auth.uid()
          AND EXISTS (
            SELECT 1 FROM jsonb_array_elements(COALESCE(item.participants, '[]'::jsonb)) AS participant
            WHERE pg_catalog.lower(COALESCE(participant->>'email', '')) = pg_catalog.lower(profile.email)
          )
      )
    );

  IF v_full_access OR (v_role = 'COACH' AND cardinality(v_team_ids) > 0) THEN
    SELECT COALESCE(jsonb_agg(jsonb_build_object(
      'id', item.id, 'title', item.title, 'details', item.details, 'watchOut', item.watch_out,
      'owner', item.owner, 'category', item.category, 'dueDate', item.due_date,
      'completed', item.completed, 'sortOrder', item.sort_order
    ) ORDER BY item.sort_order), '[]'::jsonb)
    INTO v_checklist
    FROM public.csw_big_event_items AS item
    WHERE item.event_id = p_event_id AND item.item_type = 'checklist';
  ELSE
    v_checklist := '[]'::jsonb;
  END IF;

  SELECT COALESCE(jsonb_agg(jsonb_build_object(
    'id', collaborator.id, 'profileId', collaborator.profile_id, 'email', collaborator.email,
    'name', profile.full_name, 'role', profile.role,
    'eventRole', collaborator.event_role, 'responsibility', collaborator.responsibility,
    'accessLevel', collaborator.access_level, 'isLead', collaborator.event_role = 'Lead'
  ) ORDER BY (collaborator.event_role = 'Lead') DESC, profile.full_name), '[]'::jsonb)
  INTO v_collaborators
  FROM public.csw_big_event_collaborators AS collaborator
  LEFT JOIN public.csw_profiles AS profile ON profile.id = collaborator.profile_id
  WHERE collaborator.event_id = p_event_id;

  IF v_can_manage THEN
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
  END IF;

  IF v_is_ad OR v_access_level IS NOT NULL THEN
    SELECT COALESCE(jsonb_agg(jsonb_build_object(
      'teamId', access.team_id, 'teamName', access.team_name,
      'studentAccess', access.student_access, 'studentsCanView', access.students_can_view,
      'coachLocked', access.coach_locked
    ) ORDER BY access.team_name), '[]'::jsonb)
    INTO v_team_access
    FROM public.csw_big_event_team_access AS access
    WHERE access.event_id = p_event_id;
  ELSIF cardinality(v_team_ids) > 0 THEN
    SELECT COALESCE(jsonb_agg(jsonb_build_object(
      'teamId', access.team_id, 'teamName', access.team_name,
      'studentAccess', access.student_access, 'studentsCanView', access.students_can_view,
      'coachLocked', access.coach_locked
    ) ORDER BY access.team_name), '[]'::jsonb)
    INTO v_team_access
    FROM public.csw_big_event_team_access AS access
    WHERE access.event_id = p_event_id AND access.team_id = ANY(v_team_ids);
  ELSE
    v_team_access := '[]'::jsonb;
  END IF;

  IF v_full_access THEN
    v_viewer_scope := 'full';
  ELSIF EXISTS (
    SELECT 1 FROM public.csw_big_event_team_access AS access
    WHERE access.event_id = p_event_id AND access.team_id = ANY(v_team_ids)
  ) THEN
    v_viewer_scope := 'team';
  ELSE
    v_viewer_scope := 'overview';
  END IF;

  RETURN jsonb_build_object(
    'id', v_event.id, 'slug', v_event.slug, 'title', v_event.title,
    'summary', v_event.summary, 'description', v_event.description,
    'eventDate', v_event.event_date, 'startTime', v_event.start_time, 'endTime', v_event.end_time,
    'location', v_event.location, 'meetingPoint', v_event.meeting_point,
    'eventLead', v_event.event_lead, 'contactEmail', v_event.contact_email, 'ticketUrl', v_event.ticket_url,
    'status', v_event.status, 'visibility', v_event.visibility,
    'publicSummary', v_event.public_summary, 'logisticsNotes', v_event.logistics_notes,
    'links', v_event.links, 'participants', CASE WHEN v_is_ad OR v_role = 'COACH' THEN v_event.participants ELSE '[]'::jsonb END,
    'timeline', v_timeline, 'checklist', v_checklist,
    'collaborators', v_collaborators, 'rsvps', v_rsvps, 'shares', v_shares,
    'canManage', v_can_manage, 'canView', true,
    'sharePolicy', v_share_policy,
    'canShareFullPlan', v_can_share_full,
    'canSharePrograms', v_can_share_programs,
    'accessLevel', COALESCE(v_access_level, CASE WHEN v_can_manage THEN 'edit' ELSE 'view' END),
    'myEventRole', v_my_event_role, 'myResponsibility', v_my_responsibility,
    'viewerScope', v_viewer_scope, 'viewerTeamIds', to_jsonb(v_team_ids),
    'teamAccess', v_team_access, 'hiddenTimelineCount', v_hidden_timeline_count
  );
END;
$function$;

CREATE OR REPLACE FUNCTION public.get_public_csw_big_event(p_slug text)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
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
    'durationMinutes', item.duration_minutes, 'sortOrder', item.sort_order,
    'publicNotes', item.public_notes, 'shareVisibility', item.share_visibility,
    'shareAudience', item.share_audience, 'sharedAt', item.shared_at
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
    'ticketUrl', v_event.ticket_url,
    'status', v_event.status, 'visibility', v_event.visibility,
    'publicSummary', v_event.public_summary, 'logisticsNotes', v_event.logistics_notes,
    'links', v_event.links, 'timeline', v_timeline, 'checklist', v_checklist,
    'rsvpCount', (SELECT count(*) FROM public.csw_big_event_rsvps AS rsvp WHERE rsvp.event_id = v_event.id),
    'canManage', v_can_manage
  );
END;
$function$;

CREATE OR REPLACE FUNCTION public.can_view_csw_big_event(p_event_id uuid)
RETURNS boolean
LANGUAGE sql
STABLE SECURITY DEFINER
SET search_path TO ''
AS $function$
  SELECT auth.uid() IS NOT NULL AND (
    public.is_csw_ad_user()
    OR EXISTS (
      SELECT 1 FROM public.csw_big_event_collaborators AS collaborator
      WHERE collaborator.event_id = p_event_id
        AND collaborator.profile_id = auth.uid()
    )
    OR EXISTS (
      SELECT 1
      FROM public.csw_big_events AS event
      JOIN public.csw_profiles AS profile ON profile.id = auth.uid()
      WHERE event.id = p_event_id
        AND event.visibility = 'staff'
        AND profile.role IN ('AD', 'COACH')
    )
    OR EXISTS (
      SELECT 1
      FROM public.csw_big_event_team_access AS access
      WHERE access.event_id = p_event_id
        AND access.team_id = ANY(public.csw_user_team_ids())
    )
    OR EXISTS (
      SELECT 1
      FROM public.csw_big_events AS event
      JOIN public.csw_profiles AS profile ON profile.id = auth.uid()
      WHERE event.id = p_event_id
        AND EXISTS (
          SELECT 1 FROM jsonb_array_elements(COALESCE(event.participants, '[]'::jsonb)) AS participant
          WHERE pg_catalog.lower(COALESCE(participant->>'email', '')) = pg_catalog.lower(profile.email)
        )
    )
    OR EXISTS (
      SELECT 1
      FROM public.csw_big_event_items AS item
      JOIN public.csw_profiles AS profile ON profile.id = auth.uid()
      WHERE item.event_id = p_event_id
        AND EXISTS (
          SELECT 1 FROM jsonb_array_elements(COALESCE(item.participants, '[]'::jsonb)) AS participant
          WHERE pg_catalog.lower(COALESCE(participant->>'email', '')) = pg_catalog.lower(profile.email)
        )
    )
  );
$function$;

REVOKE ALL ON FUNCTION public.can_view_csw_big_event(uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.can_view_csw_big_event(uuid) TO authenticated;

CREATE OR REPLACE FUNCTION public.share_csw_big_event(p_event_id uuid, p_audience text[])
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE
  v_event public.csw_big_events%ROWTYPE;
  v_link text;
  v_coaches integer := 0;
  v_students integer := 0;
  v_parents integer := 0;
  v_audience text[] := COALESCE(p_audience, ARRAY[]::text[]);
BEGIN
  IF NOT public.can_share_csw_big_event(p_event_id, 'full') THEN
    RAISE EXCEPTION 'You do not have permission to share this plan.';
  END IF;
  SELECT * INTO v_event FROM public.csw_big_events WHERE id = p_event_id;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Big event not found.';
  END IF;

  v_audience := ARRAY(
    SELECT DISTINCT audience_value
    FROM pg_catalog.unnest(v_audience) AS source(audience_value)
    WHERE audience_value IN ('coaches', 'students', 'students_all', 'parents')
  );

  IF NOT public.is_csw_ad_user()
     AND ('students_all' = ANY(v_audience) OR 'parents' = ANY(v_audience)) THEN
    RAISE EXCEPTION 'Only an Athletic Director can share with every student or all parents.';
  END IF;
  IF 'parents' = ANY(v_audience) AND v_event.visibility <> 'public' THEN
    RAISE EXCEPTION 'Switch this event to Public before sharing with parents.';
  END IF;
  IF 'students_all' = ANY(v_audience) AND v_event.visibility <> 'public' THEN
    RAISE EXCEPTION 'Switch this event to Public before sharing with every student.';
  END IF;

  v_link := '#event/' || v_event.slug;

  IF 'coaches' = ANY(v_audience) THEN
    INSERT INTO public.csw_user_notifications (user_id, kind, title, body, link)
    SELECT profile.id, 'big_event',
           pg_catalog.left(v_event.title || ' — event plan shared', 160),
           pg_catalog.left(COALESCE(NULLIF(v_event.public_summary, ''), v_event.summary, 'A big event plan is ready for your team.'), 1000),
           pg_catalog.left(v_link, 500)
    FROM public.csw_profiles AS profile
    JOIN public.csw_big_event_collaborators AS collaborator
      ON collaborator.profile_id = profile.id AND collaborator.event_id = p_event_id
    WHERE profile.role IN ('COACH', 'AD')
      AND public.csw_notification_enabled(profile.id, 'big_event');
    GET DIAGNOSTICS v_coaches = ROW_COUNT;
  END IF;

  IF 'students_all' = ANY(v_audience) THEN
    INSERT INTO public.csw_user_notifications (user_id, kind, title, body, link)
    SELECT profile.id, 'big_event',
           pg_catalog.left(v_event.title || ' — event plan shared', 160),
           pg_catalog.left(COALESCE(NULLIF(v_event.public_summary, ''), v_event.summary, 'A school athletics event plan is ready.'), 1000),
           pg_catalog.left(v_link, 500)
    FROM public.csw_profiles AS profile
    WHERE profile.role = 'STUDENT'
      AND public.csw_notification_enabled(profile.id, 'big_event');
    GET DIAGNOSTICS v_students = ROW_COUNT;
  ELSIF 'students' = ANY(v_audience) THEN
    INSERT INTO public.csw_user_notifications (user_id, kind, title, body, link)
    SELECT DISTINCT profile.id, 'big_event',
           pg_catalog.left(v_event.title || ' — event plan shared', 160),
           pg_catalog.left(COALESCE(NULLIF(v_event.public_summary, ''), v_event.summary, 'A school athletics event plan is ready.'), 1000),
           pg_catalog.left(v_link, 500)
    FROM public.csw_profiles AS profile
    WHERE profile.role = 'STUDENT'
      AND public.csw_notification_enabled(profile.id, 'big_event')
      AND (
        EXISTS (
          SELECT 1 FROM public.csw_big_event_collaborators AS collaborator
          WHERE collaborator.profile_id = profile.id AND collaborator.event_id = p_event_id
        )
        OR EXISTS (
          SELECT 1 FROM jsonb_array_elements(COALESCE(v_event.participants, '[]'::jsonb)) AS participant
          WHERE pg_catalog.lower(COALESCE(participant->>'email', '')) = pg_catalog.lower(profile.email)
        )
      );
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

CREATE OR REPLACE FUNCTION public.share_csw_big_event_item(p_event_id uuid, p_item_id uuid, p_audience text[])
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $function$
DECLARE
  v_event public.csw_big_events%ROWTYPE;
  v_item public.csw_big_event_items%ROWTYPE;
  v_link text;
  v_coaches integer := 0;
  v_students integer := 0;
  v_parents integer := 0;
  v_audience text[] := COALESCE(p_audience, ARRAY[]::text[]);
  v_visibility text;
BEGIN
  IF NOT public.can_share_csw_big_event(p_event_id, 'program') THEN
    RAISE EXCEPTION 'You do not have permission to share this program.';
  END IF;
  SELECT * INTO v_event FROM public.csw_big_events WHERE id = p_event_id;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Big event not found.';
  END IF;
  SELECT * INTO v_item
    FROM public.csw_big_event_items
   WHERE id = p_item_id AND event_id = p_event_id AND item_type = 'timeline';
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Program not found.';
  END IF;

  v_audience := ARRAY(
    SELECT DISTINCT audience_value
    FROM pg_catalog.unnest(v_audience) AS source(audience_value)
    WHERE audience_value IN ('coaches', 'students', 'students_all', 'parents')
  );
  IF cardinality(v_audience) = 0 THEN
    RAISE EXCEPTION 'Choose at least one audience.';
  END IF;
  IF NOT public.is_csw_ad_user()
     AND ('students_all' = ANY(v_audience) OR 'parents' = ANY(v_audience)) THEN
    RAISE EXCEPTION 'Only an Athletic Director can share with every student or all parents.';
  END IF;
  IF ('parents' = ANY(v_audience) OR 'students_all' = ANY(v_audience))
     AND v_event.visibility <> 'public' THEN
    RAISE EXCEPTION 'Switch this event to Public before sharing with every student or parent.';
  END IF;

  v_link := '#event/' || v_event.slug || '/program/' || v_item.id::text;
  v_visibility := CASE
    WHEN 'parents' = ANY(v_audience) OR 'students_all' = ANY(v_audience) THEN 'public'
    WHEN 'coaches' = ANY(v_audience) OR 'students' = ANY(v_audience) THEN 'staff'
    ELSE 'private'
  END;

  IF 'coaches' = ANY(v_audience) THEN
    INSERT INTO public.csw_user_notifications (user_id, kind, title, body, link)
    SELECT profile.id, 'big_event',
           pg_catalog.left(v_event.title || ' — ' || v_item.title || ' shared', 160),
           pg_catalog.left(COALESCE(NULLIF(v_item.public_notes, ''), NULLIF(v_item.details, ''), 'A program in this event is ready for your team.'), 1000),
           pg_catalog.left(v_link, 500)
    FROM public.csw_profiles AS profile
    JOIN public.csw_big_event_collaborators AS collaborator
      ON collaborator.profile_id = profile.id AND collaborator.event_id = p_event_id
    WHERE profile.role IN ('COACH', 'AD')
      AND public.csw_notification_enabled(profile.id, 'big_event');
    GET DIAGNOSTICS v_coaches = ROW_COUNT;
  END IF;

  IF 'students_all' = ANY(v_audience) THEN
    INSERT INTO public.csw_user_notifications (user_id, kind, title, body, link)
    SELECT profile.id, 'big_event',
           pg_catalog.left(v_event.title || ' — ' || v_item.title || ' shared', 160),
           pg_catalog.left(COALESCE(NULLIF(v_item.public_notes, ''), NULLIF(v_item.details, ''), 'A school athletics program is ready.'), 1000),
           pg_catalog.left(v_link, 500)
    FROM public.csw_profiles AS profile
    WHERE profile.role = 'STUDENT'
      AND public.csw_notification_enabled(profile.id, 'big_event');
    GET DIAGNOSTICS v_students = ROW_COUNT;
  ELSIF 'students' = ANY(v_audience) THEN
    INSERT INTO public.csw_user_notifications (user_id, kind, title, body, link)
    SELECT DISTINCT profile.id, 'big_event',
           pg_catalog.left(v_event.title || ' — ' || v_item.title || ' shared', 160),
           pg_catalog.left(COALESCE(NULLIF(v_item.public_notes, ''), NULLIF(v_item.details, ''), 'A school athletics program is ready.'), 1000),
           pg_catalog.left(v_link, 500)
    FROM public.csw_profiles AS profile
    WHERE profile.role = 'STUDENT'
      AND public.csw_notification_enabled(profile.id, 'big_event')
      AND EXISTS (
        SELECT 1 FROM jsonb_array_elements(COALESCE(v_item.participants, '[]'::jsonb)) AS participant
        WHERE pg_catalog.lower(COALESCE(participant->>'email', '')) = pg_catalog.lower(profile.email)
      );
    GET DIAGNOSTICS v_students = ROW_COUNT;
  END IF;

  IF 'parents' = ANY(v_audience) THEN
    INSERT INTO public.csw_user_notifications (user_id, kind, title, body, link)
    SELECT profile.id, 'big_event',
           pg_catalog.left(v_event.title || ' — ' || v_item.title || ' shared', 160),
           pg_catalog.left(COALESCE(NULLIF(v_item.public_notes, ''), NULLIF(v_item.details, ''), 'A school athletics program is ready.'), 1000),
           pg_catalog.left(v_link, 500)
    FROM public.csw_profiles AS profile
    WHERE profile.role = 'PARENT'
      AND public.csw_notification_enabled(profile.id, 'big_event');
    GET DIAGNOSTICS v_parents = ROW_COUNT;
  END IF;

  UPDATE public.csw_big_event_items
     SET share_visibility = v_visibility,
         share_audience = v_audience,
         shared_at = now(),
         shared_by = auth.uid(),
         updated_at = now()
   WHERE id = p_item_id;

  INSERT INTO public.csw_big_event_shares
    (event_id, item_id, channel, audience, recipient_count, sent_by, status, detail)
  VALUES
    (p_event_id, p_item_id, 'in_app', v_audience, v_coaches + v_students + v_parents, auth.uid(), 'sent',
     pg_catalog.left('Program shared: ' || v_item.title, 2000));

  RETURN jsonb_build_object(
    'coaches', v_coaches,
    'students', v_students,
    'parents', v_parents,
    'total', v_coaches + v_students + v_parents,
    'link', v_link,
    'visibility', v_visibility
  );
END;
$function$;

REVOKE ALL ON FUNCTION public.share_csw_big_event_item(uuid, uuid, text[]) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.share_csw_big_event_item(uuid, uuid, text[]) TO authenticated;

NOTIFY pgrst, 'reload schema';
