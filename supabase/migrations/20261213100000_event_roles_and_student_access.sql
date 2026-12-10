-- Big-event assignments: event roles, responsibilities, and AD-controlled access.
-- Existing collaborators were staff only, so they keep edit access by default.

ALTER TABLE public.csw_big_event_collaborators
  ADD COLUMN IF NOT EXISTS event_role text NOT NULL DEFAULT 'Coach'
    CHECK (event_role IN ('Lead', 'Coach', 'Student', 'Volunteer', 'Support')),
  ADD COLUMN IF NOT EXISTS responsibility text NOT NULL DEFAULT ''
    CHECK (char_length(responsibility) <= 240),
  ADD COLUMN IF NOT EXISTS access_level text NOT NULL DEFAULT 'edit'
    CHECK (access_level IN ('view', 'edit'));

CREATE INDEX IF NOT EXISTS csw_big_event_collaborators_profile_idx
ON public.csw_big_event_collaborators (profile_id);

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
  );
$function$;

REVOKE ALL ON FUNCTION public.can_view_csw_big_event(uuid) FROM PUBLIC, anon, authenticated;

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
        AND collaborator.access_level = 'edit'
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
BEGIN
  IF NOT public.can_view_csw_big_event(p_event_id) THEN
    RAISE EXCEPTION 'You do not have access to this big event.';
  END IF;

  SELECT * INTO v_event FROM public.csw_big_events WHERE id = p_event_id;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Big event not found.';
  END IF;

  v_can_manage := public.can_manage_csw_big_event(p_event_id);

  SELECT collaborator.event_role, collaborator.responsibility, collaborator.access_level
  INTO v_my_event_role, v_my_responsibility, v_access_level
  FROM public.csw_big_event_collaborators AS collaborator
  WHERE collaborator.event_id = p_event_id AND collaborator.profile_id = auth.uid();

  IF public.is_csw_ad_user() THEN
    v_access_level := 'edit';
    v_my_event_role := COALESCE(v_my_event_role, 'Lead');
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
    'myEventRole', v_my_event_role, 'myResponsibility', v_my_responsibility
  );
END;
$function$;

REVOKE ALL ON FUNCTION public.get_csw_big_event(uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.get_csw_big_event(uuid) TO authenticated;

DROP FUNCTION IF EXISTS public.add_csw_big_event_collaborator(uuid, text);

CREATE OR REPLACE FUNCTION public.add_csw_big_event_collaborator(
  p_event_id uuid,
  p_email text,
  p_event_role text DEFAULT NULL,
  p_responsibility text DEFAULT '',
  p_access_level text DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $function$
DECLARE
  v_profile public.csw_profiles%ROWTYPE;
  v_collaborator public.csw_big_event_collaborators%ROWTYPE;
  v_event_role text;
  v_access_level text;
BEGIN
  IF NOT public.is_csw_ad_user() THEN
    RAISE EXCEPTION 'Only an Athletic Director can assign people to a big event.';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM public.csw_big_events WHERE id = p_event_id) THEN
    RAISE EXCEPTION 'Big event not found.';
  END IF;
  SELECT * INTO v_profile FROM public.csw_profiles
  WHERE pg_catalog.lower(email) = pg_catalog.lower(pg_catalog.btrim(COALESCE(p_email, '')))
    AND role IN ('COACH', 'AD', 'STUDENT')
  LIMIT 1;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'No registered coach, AD, or student account matches that email.';
  END IF;

  v_event_role := CASE
    WHEN p_event_role IN ('Lead', 'Coach', 'Student', 'Volunteer', 'Support') THEN p_event_role
    WHEN v_profile.role = 'STUDENT' THEN 'Student'
    WHEN v_profile.role = 'AD' THEN 'Lead'
    ELSE 'Coach'
  END;
  v_access_level := CASE
    WHEN p_access_level IN ('view', 'edit') THEN p_access_level
    WHEN v_profile.role = 'STUDENT' THEN 'view'
    ELSE 'edit'
  END;

  INSERT INTO public.csw_big_event_collaborators
    (event_id, profile_id, email, event_role, responsibility, access_level)
  VALUES
    (p_event_id, v_profile.id, v_profile.email, v_event_role,
     pg_catalog.left(COALESCE(p_responsibility, ''), 240), v_access_level)
  ON CONFLICT (event_id, profile_id) DO UPDATE
  SET email = EXCLUDED.email,
      event_role = EXCLUDED.event_role,
      responsibility = EXCLUDED.responsibility,
      access_level = EXCLUDED.access_level
  RETURNING * INTO v_collaborator;

  RETURN jsonb_build_object(
    'id', v_collaborator.id, 'profileId', v_collaborator.profile_id,
    'email', v_collaborator.email, 'name', v_profile.full_name, 'role', v_profile.role,
    'eventRole', v_collaborator.event_role, 'responsibility', v_collaborator.responsibility,
    'accessLevel', v_collaborator.access_level, 'isLead', v_collaborator.event_role = 'Lead'
  );
END;
$function$;

REVOKE ALL ON FUNCTION public.add_csw_big_event_collaborator(uuid, text, text, text, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.add_csw_big_event_collaborator(uuid, text, text, text, text) TO authenticated;

CREATE OR REPLACE FUNCTION public.update_csw_big_event_collaborator(
  p_event_id uuid,
  p_profile_id uuid,
  p_event_role text,
  p_responsibility text,
  p_access_level text
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $function$
DECLARE
  v_collaborator public.csw_big_event_collaborators%ROWTYPE;
  v_profile public.csw_profiles%ROWTYPE;
BEGIN
  IF NOT public.is_csw_ad_user() THEN
    RAISE EXCEPTION 'Only an Athletic Director can change event roles or access.';
  END IF;
  IF p_event_role NOT IN ('Lead', 'Coach', 'Student', 'Volunteer', 'Support') THEN
    RAISE EXCEPTION 'Choose a valid event role.';
  END IF;
  IF p_access_level NOT IN ('view', 'edit') THEN
    RAISE EXCEPTION 'Choose view or edit access.';
  END IF;

  UPDATE public.csw_big_event_collaborators
  SET event_role = p_event_role,
      responsibility = pg_catalog.left(COALESCE(p_responsibility, ''), 240),
      access_level = p_access_level
  WHERE event_id = p_event_id AND profile_id = p_profile_id
  RETURNING * INTO v_collaborator;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'This person is not assigned to the event.';
  END IF;

  SELECT * INTO v_profile FROM public.csw_profiles WHERE id = p_profile_id;
  RETURN jsonb_build_object(
    'id', v_collaborator.id, 'profileId', v_collaborator.profile_id,
    'email', v_collaborator.email, 'name', v_profile.full_name, 'role', v_profile.role,
    'eventRole', v_collaborator.event_role, 'responsibility', v_collaborator.responsibility,
    'accessLevel', v_collaborator.access_level, 'isLead', v_collaborator.event_role = 'Lead'
  );
END;
$function$;

REVOKE ALL ON FUNCTION public.update_csw_big_event_collaborator(uuid, uuid, text, text, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.update_csw_big_event_collaborator(uuid, uuid, text, text, text) TO authenticated;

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
