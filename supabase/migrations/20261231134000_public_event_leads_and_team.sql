-- Expose the staff leading each event/program and the program team on the public page.
-- Adds teamId/teamName to public timeline items and a public-safe collaborator list.

CREATE OR REPLACE FUNCTION public.get_public_csw_big_event(p_slug text)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path TO ''
AS $function$
DECLARE
  v_event public.csw_big_events%ROWTYPE;
  v_timeline jsonb;
  v_checklist jsonb;
  v_collaborators jsonb;
  v_can_manage boolean;
  v_slot_counts jsonb := '{}'::jsonb;
BEGIN
  SELECT * INTO v_event FROM public.csw_big_events WHERE slug = pg_catalog.btrim(COALESCE(p_slug, ''));
  IF NOT FOUND THEN
    RETURN NULL;
  END IF;
  v_can_manage := public.can_manage_csw_big_event(v_event.id);
  IF v_event.visibility <> 'public' AND NOT v_can_manage THEN
    RETURN NULL;
  END IF;
  IF NOT v_can_manage AND NOT public.csw_big_event_share_link_active(v_event) THEN
    RETURN NULL;
  END IF;

  SELECT COALESCE(jsonb_agg(jsonb_build_object(
    'id', item.id, 'title', item.title, 'details', item.details, 'watchOut', item.watch_out,
    'owner', item.owner, 'category', item.category, 'teamId', item.team_id, 'teamName', item.team_name,
    'startTime', item.start_time, 'durationMinutes', item.duration_minutes, 'sortOrder', item.sort_order,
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

  SELECT COALESCE(jsonb_agg(jsonb_build_object(
    'name', COALESCE(NULLIF(profile.full_name, ''), 'Staff member'),
    'eventRole', COALESCE(collaborator.event_role, 'Coach'),
    'responsibility', COALESCE(collaborator.responsibility, ''),
    'isLead', COALESCE(collaborator.event_role = 'Lead', false)
  ) ORDER BY (collaborator.event_role = 'Lead') DESC, profile.full_name), '[]'::jsonb)
  INTO v_collaborators
  FROM public.csw_big_event_collaborators AS collaborator
  LEFT JOIN public.csw_profiles AS profile ON profile.id = collaborator.profile_id
  WHERE collaborator.event_id = v_event.id;

  SELECT COALESCE(jsonb_object_agg(volunteer_slot, slot_count), '{}'::jsonb)
  INTO v_slot_counts
  FROM (
    SELECT volunteer_slot, count(*) AS slot_count
    FROM public.csw_big_event_rsvps
    WHERE event_id = v_event.id AND volunteer_slot <> ''
    GROUP BY volunteer_slot
  ) AS counts;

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
    'tags', COALESCE(v_event.tags, ARRAY[]::text[]),
    'folder', COALESCE(v_event.folder, ''),
    'publicSections', COALESCE(v_event.public_sections, '{}'::jsonb),
    'collaborators', v_collaborators,
    'volunteerSlots', COALESCE(v_event.volunteer_slots, '[]'::jsonb),
    'volunteerSlotCounts', v_slot_counts,
    'shareLinkExpiresAt', v_event.share_link_expires_at,
    'shareLinkViews', COALESCE(v_event.share_link_views, 0),
    'rsvpCount', (SELECT count(*) FROM public.csw_big_event_rsvps AS rsvp WHERE rsvp.event_id = v_event.id),
    'canManage', v_can_manage
  );
END;
$function$;

REVOKE ALL ON FUNCTION public.get_public_csw_big_event(text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_public_csw_big_event(text) TO anon, authenticated;

NOTIFY pgrst, 'reload schema';
