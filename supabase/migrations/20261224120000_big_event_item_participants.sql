-- Per-event details inside a big event: participating students and staff notes.
-- Run-sheet points are the individual events inside a big event; each can carry
-- its own participant list and notes.

ALTER TABLE public.csw_big_event_items
  ADD COLUMN IF NOT EXISTS participants jsonb NOT NULL DEFAULT '[]'::jsonb
    CHECK (jsonb_typeof(participants) = 'array');

ALTER TABLE public.csw_big_event_items
  ADD COLUMN IF NOT EXISTS notes text NOT NULL DEFAULT ''
    CHECK (char_length(notes) <= 4000);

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
      (event_id, item_type, title, details, watch_out, owner, category, team_id, team_name, start_time, duration_minutes, participants, notes, sort_order)
    VALUES
      (v_id, 'timeline',
       pg_catalog.left(COALESCE(NULLIF(pg_catalog.btrim(v_item->>'title'), ''), 'Planner point'), 240),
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
       v_order);
    v_order := v_order + 1;
  END LOOP;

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

  SELECT COALESCE(jsonb_agg(jsonb_build_object(
    'id', item.id, 'title', item.title, 'details', item.details, 'watchOut', item.watch_out,
    'owner', item.owner, 'category', item.category, 'teamId', item.team_id, 'teamName', item.team_name, 'startTime', item.start_time,
    'durationMinutes', item.duration_minutes, 'sortOrder', item.sort_order,
    'participants', CASE WHEN v_is_ad OR v_role = 'COACH' THEN item.participants ELSE '[]'::jsonb END,
    'notes', CASE WHEN v_is_ad OR v_role = 'COACH' THEN item.notes ELSE '' END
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
    'eventLead', v_event.event_lead, 'contactEmail', v_event.contact_email,
    'status', v_event.status, 'visibility', v_event.visibility,
    'publicSummary', v_event.public_summary, 'logisticsNotes', v_event.logistics_notes,
    'links', v_event.links, 'timeline', v_timeline, 'checklist', v_checklist,
    'collaborators', v_collaborators, 'rsvps', v_rsvps, 'shares', v_shares,
    'canManage', v_can_manage, 'canView', true,
    'accessLevel', COALESCE(v_access_level, CASE WHEN v_can_manage THEN 'edit' ELSE 'view' END),
    'myEventRole', v_my_event_role, 'myResponsibility', v_my_responsibility,
    'viewerScope', v_viewer_scope, 'viewerTeamIds', to_jsonb(v_team_ids),
    'teamAccess', v_team_access, 'hiddenTimelineCount', v_hidden_timeline_count
  );
END;
$function$;

REVOKE ALL ON FUNCTION public.get_csw_big_event(uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.get_csw_big_event(uuid) TO authenticated;


NOTIFY pgrst, 'reload schema';
