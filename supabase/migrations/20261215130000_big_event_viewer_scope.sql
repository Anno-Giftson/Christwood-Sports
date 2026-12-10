-- Scope the detailed view to viewers who can actually see a sport's points.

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
    'durationMinutes', item.duration_minutes, 'sortOrder', item.sort_order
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
    SELECT 1
    FROM public.csw_big_event_items AS item
    LEFT JOIN public.csw_big_event_team_access AS access
      ON access.event_id = item.event_id AND access.team_id = item.team_id
    WHERE item.event_id = p_event_id AND item.item_type = 'timeline'
      AND item.team_id = ANY(v_team_ids)
      AND (
        v_role = 'COACH'
        OR access.student_access = 'details'
        OR (access.student_access = 'coach_choice' AND access.students_can_view)
      )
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
    'publicSummary', v_event.public_summary, 'logisticsNotes', CASE WHEN v_viewer_scope = 'overview' THEN '' ELSE v_event.logistics_notes END,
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
  v_role text;
  v_team_ids text[] := ARRAY[]::text[];
  v_is_ad boolean;
  v_full_access boolean;
  v_viewer_scope text;
  v_team_access jsonb := '[]'::jsonb;
  v_hidden_timeline_count integer := 0;
BEGIN
  SELECT * INTO v_event FROM public.csw_big_events WHERE slug = pg_catalog.btrim(COALESCE(p_slug, ''));
  IF NOT FOUND THEN
    RETURN NULL;
  END IF;
  v_can_manage := public.can_manage_csw_big_event(v_event.id);
  v_is_ad := public.is_csw_ad_user();
  v_role := (SELECT profile.role FROM public.csw_profiles AS profile WHERE profile.id = auth.uid());
  v_team_ids := public.csw_user_team_ids();
  v_full_access := v_is_ad OR EXISTS (
    SELECT 1 FROM public.csw_big_event_collaborators AS collaborator
    WHERE collaborator.event_id = v_event.id AND collaborator.profile_id = auth.uid()
  );
  IF v_event.visibility <> 'public' AND NOT public.can_view_csw_big_event(v_event.id) THEN
    RETURN NULL;
  END IF;

  SELECT COALESCE(jsonb_agg(jsonb_build_object(
    'id', item.id, 'title', item.title, 'details', item.details, 'watchOut', item.watch_out,
    'owner', item.owner, 'category', item.category, 'teamId', item.team_id, 'teamName', item.team_name, 'startTime', item.start_time,
    'durationMinutes', item.duration_minutes, 'sortOrder', item.sort_order
  ) ORDER BY item.sort_order), '[]'::jsonb)
  INTO v_timeline
  FROM public.csw_big_event_items AS item
  LEFT JOIN public.csw_big_event_team_access AS access
    ON access.event_id = item.event_id AND access.team_id = item.team_id
  WHERE item.event_id = v_event.id AND item.item_type = 'timeline'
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
  WHERE item.event_id = v_event.id AND item.item_type = 'timeline'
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
    WHERE item.event_id = v_event.id AND item.item_type = 'checklist';
  ELSE
    v_checklist := '[]'::jsonb;
  END IF;

  IF v_full_access THEN
    SELECT COALESCE(jsonb_agg(jsonb_build_object(
      'teamId', access.team_id, 'teamName', access.team_name,
      'studentAccess', access.student_access, 'studentsCanView', access.students_can_view,
      'coachLocked', access.coach_locked
    ) ORDER BY access.team_name), '[]'::jsonb)
    INTO v_team_access
    FROM public.csw_big_event_team_access AS access
    WHERE access.event_id = v_event.id;
  ELSIF cardinality(v_team_ids) > 0 THEN
    SELECT COALESCE(jsonb_agg(jsonb_build_object(
      'teamId', access.team_id, 'teamName', access.team_name,
      'studentAccess', access.student_access, 'studentsCanView', access.students_can_view,
      'coachLocked', access.coach_locked
    ) ORDER BY access.team_name), '[]'::jsonb)
    INTO v_team_access
    FROM public.csw_big_event_team_access AS access
    WHERE access.event_id = v_event.id AND access.team_id = ANY(v_team_ids);
  ELSE
    v_team_access := '[]'::jsonb;
  END IF;

  IF v_full_access THEN
    v_viewer_scope := 'full';
  ELSIF EXISTS (
    SELECT 1
    FROM public.csw_big_event_items AS item
    LEFT JOIN public.csw_big_event_team_access AS access
      ON access.event_id = item.event_id AND access.team_id = item.team_id
    WHERE item.event_id = v_event.id AND item.item_type = 'timeline'
      AND item.team_id = ANY(v_team_ids)
      AND (
        v_role = 'COACH'
        OR access.student_access = 'details'
        OR (access.student_access = 'coach_choice' AND access.students_can_view)
      )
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
    'publicSummary', v_event.public_summary, 'logisticsNotes', CASE WHEN v_viewer_scope = 'overview' THEN '' ELSE v_event.logistics_notes END,
    'links', v_event.links, 'timeline', v_timeline, 'checklist', v_checklist,
    'rsvpCount', (SELECT count(*) FROM public.csw_big_event_rsvps AS rsvp WHERE rsvp.event_id = v_event.id),
    'canManage', v_can_manage,
    'viewerScope', v_viewer_scope, 'viewerTeamIds', to_jsonb(v_team_ids),
    'teamAccess', v_team_access, 'hiddenTimelineCount', v_hidden_timeline_count
  );
END;
$function$;

REVOKE ALL ON FUNCTION public.get_public_csw_big_event(text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.get_public_csw_big_event(text) TO anon, authenticated;
