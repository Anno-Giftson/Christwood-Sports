-- Clarify big-event access: private, staff-wide, or public.
-- Also expose readiness counts used by the event cards.

ALTER TABLE public.csw_big_events
  DROP CONSTRAINT IF EXISTS csw_big_events_visibility_check;

ALTER TABLE public.csw_big_events
  ADD CONSTRAINT csw_big_events_visibility_check
  CHECK (visibility IN ('private', 'staff', 'public'));

CREATE OR REPLACE FUNCTION public.can_view_csw_big_event(p_event_id uuid)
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
    OR EXISTS (
      SELECT 1
      FROM public.csw_big_events AS event
      JOIN public.csw_profiles AS profile ON profile.id = auth.uid()
      WHERE event.id = p_event_id
        AND event.visibility = 'staff'
        AND profile.role IN ('AD', 'COACH')
    )
  );
$function$;

REVOKE ALL ON FUNCTION public.can_view_csw_big_event(uuid) FROM PUBLIC, anon, authenticated;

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
    'checklistDoneCount', (SELECT count(*) FROM public.csw_big_event_items AS item WHERE item.event_id = event.id AND item.item_type = 'checklist' AND item.completed),
    'overdueChecklistCount', (SELECT count(*) FROM public.csw_big_event_items AS item WHERE item.event_id = event.id AND item.item_type = 'checklist' AND NOT item.completed AND item.due_date < current_date),
    'rsvpCount', (SELECT count(*) FROM public.csw_big_event_rsvps AS rsvp WHERE rsvp.event_id = event.id),
    'attendingCount', (SELECT count(*) FROM public.csw_big_event_rsvps AS rsvp WHERE rsvp.event_id = event.id AND rsvp.response IN ('attending', 'volunteer')),
    'volunteerCount', (SELECT count(*) FROM public.csw_big_event_rsvps AS rsvp WHERE rsvp.event_id = event.id AND rsvp.response = 'volunteer'),
    'collaboratorCount', (SELECT count(*) FROM public.csw_big_event_collaborators AS collaborator WHERE collaborator.event_id = event.id),
    'myEventRole', (SELECT collaborator.event_role FROM public.csw_big_event_collaborators AS collaborator WHERE collaborator.event_id = event.id AND collaborator.profile_id = auth.uid()),
    'myResponsibility', (SELECT collaborator.responsibility FROM public.csw_big_event_collaborators AS collaborator WHERE collaborator.event_id = event.id AND collaborator.profile_id = auth.uid()),
    'myAccessLevel', (SELECT collaborator.access_level FROM public.csw_big_event_collaborators AS collaborator WHERE collaborator.event_id = event.id AND collaborator.profile_id = auth.uid())
  ) ORDER BY COALESCE(event.event_date, event.created_at::date) DESC, event.updated_at DESC), '[]'::jsonb)
  INTO v_events
  FROM public.csw_big_events AS event
  WHERE public.can_view_csw_big_event(event.id);

  RETURN v_events;
END;
$function$;

REVOKE ALL ON FUNCTION public.list_csw_big_events() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.list_csw_big_events() TO authenticated;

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
  v_visibility := CASE
    WHEN p_payload->>'visibility' IN ('private', 'staff', 'public') THEN p_payload->>'visibility'
    ELSE 'private'
  END;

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
  IF v_event.visibility <> 'public' AND NOT public.can_view_csw_big_event(v_event.id) THEN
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
  IF 'parents' = ANY(v_audience) AND v_event.visibility <> 'public' THEN
    RAISE EXCEPTION 'Switch this event to Public before sharing with parents.';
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

  IF 'students' = ANY(v_audience) THEN
    INSERT INTO public.csw_user_notifications (user_id, kind, title, body, link)
    SELECT profile.id, 'big_event',
           pg_catalog.left(v_event.title || ' — event plan shared', 160),
           pg_catalog.left(COALESCE(NULLIF(v_event.public_summary, ''), v_event.summary, 'A school athletics event plan is ready.'), 1000),
           pg_catalog.left(v_link, 500)
    FROM public.csw_profiles AS profile
    JOIN public.csw_big_event_collaborators AS collaborator
      ON collaborator.profile_id = profile.id AND collaborator.event_id = p_event_id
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
