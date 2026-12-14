-- Event workspace organization, public sections, volunteer slots, reminders, and share-link controls.

ALTER TABLE public.csw_big_events
  ADD COLUMN IF NOT EXISTS tags text[] NOT NULL DEFAULT '{}',
  ADD COLUMN IF NOT EXISTS folder text NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS public_sections jsonb NOT NULL DEFAULT '{}'::jsonb,
  ADD COLUMN IF NOT EXISTS volunteer_slots jsonb NOT NULL DEFAULT '[]'::jsonb,
  ADD COLUMN IF NOT EXISTS share_link_expires_at timestamptz,
  ADD COLUMN IF NOT EXISTS share_link_revoked boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS share_link_views integer NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS reminder_sent_at timestamptz;

ALTER TABLE public.csw_big_event_rsvps
  ADD COLUMN IF NOT EXISTS volunteer_slot text NOT NULL DEFAULT '';

CREATE INDEX IF NOT EXISTS csw_big_events_tags_idx ON public.csw_big_events USING gin (tags);
CREATE INDEX IF NOT EXISTS csw_big_events_folder_idx ON public.csw_big_events (folder);

CREATE OR REPLACE FUNCTION public.csw_big_event_share_link_active(p_event public.csw_big_events)
RETURNS boolean
LANGUAGE sql
STABLE
SET search_path TO ''
AS $function$
  SELECT NOT COALESCE(p_event.share_link_revoked, false)
     AND (p_event.share_link_expires_at IS NULL OR p_event.share_link_expires_at > now());
$function$;

CREATE OR REPLACE FUNCTION public.get_csw_big_event_extras(p_event_id uuid)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path TO ''
AS $function$
DECLARE
  v_event public.csw_big_events%ROWTYPE;
BEGIN
  IF NOT public.can_view_csw_big_event(p_event_id) THEN
    RAISE EXCEPTION 'You do not have access to this big event.';
  END IF;
  SELECT * INTO v_event FROM public.csw_big_events WHERE id = p_event_id;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Big event not found.';
  END IF;
  RETURN jsonb_build_object(
    'tags', COALESCE(v_event.tags, ARRAY[]::text[]),
    'folder', COALESCE(v_event.folder, ''),
    'publicSections', COALESCE(v_event.public_sections, '{}'::jsonb),
    'volunteerSlots', COALESCE(v_event.volunteer_slots, '[]'::jsonb),
    'shareLinkExpiresAt', v_event.share_link_expires_at,
    'shareLinkRevoked', COALESCE(v_event.share_link_revoked, false),
    'shareLinkViews', COALESCE(v_event.share_link_views, 0),
    'reminderSentAt', v_event.reminder_sent_at
  );
END;
$function$;

CREATE OR REPLACE FUNCTION public.save_csw_big_event_extras(p_event_id uuid, p_patch jsonb)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO ''
AS $function$
DECLARE
  v_event public.csw_big_events%ROWTYPE;
  v_tags text[];
  v_folder text;
  v_sections jsonb;
  v_slots jsonb;
BEGIN
  IF auth.uid() IS NULL OR NOT public.can_manage_csw_big_event(p_event_id) THEN
    RAISE EXCEPTION 'You do not have permission to update this big event.';
  END IF;
  SELECT * INTO v_event FROM public.csw_big_events WHERE id = p_event_id;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Big event not found.';
  END IF;

  v_tags := COALESCE(v_event.tags, ARRAY[]::text[]);
  IF jsonb_typeof(p_patch->'tags') = 'array' THEN
    SELECT COALESCE(array_agg(tag), ARRAY[]::text[])
      INTO v_tags
      FROM (
        SELECT DISTINCT pg_catalog.left(pg_catalog.btrim(value), 40) AS tag
        FROM pg_catalog.jsonb_array_elements_text(p_patch->'tags') AS value
        WHERE pg_catalog.btrim(value) <> ''
        LIMIT 20
      ) AS cleaned_tags;
  END IF;

  v_folder := COALESCE(v_event.folder, '');
  IF p_patch ? 'folder' THEN
    v_folder := pg_catalog.left(pg_catalog.btrim(COALESCE(p_patch->>'folder', '')), 80);
  END IF;

  v_sections := COALESCE(v_event.public_sections, '{}'::jsonb);
  IF jsonb_typeof(p_patch->'publicSections') = 'object' THEN
    v_sections := jsonb_build_object(
      'whatToBring', pg_catalog.left(COALESCE(p_patch->'publicSections'->>'whatToBring', ''), 2000),
      'scheduleNotes', pg_catalog.left(COALESCE(p_patch->'publicSections'->>'scheduleNotes', ''), 3000),
      'venueNotes', pg_catalog.left(COALESCE(p_patch->'publicSections'->>'venueNotes', ''), 2000),
      'mapUrl', pg_catalog.left(COALESCE(p_patch->'publicSections'->>'mapUrl', ''), 1000),
      'contactNotes', pg_catalog.left(COALESCE(p_patch->'publicSections'->>'contactNotes', ''), 2000),
      'faq', CASE WHEN jsonb_typeof(p_patch->'publicSections'->'faq') = 'array' THEN p_patch->'publicSections'->'faq' ELSE '[]'::jsonb END
    );
  END IF;

  v_slots := COALESCE(v_event.volunteer_slots, '[]'::jsonb);
  IF jsonb_typeof(p_patch->'volunteerSlots') = 'array' THEN
    SELECT COALESCE(jsonb_agg(jsonb_build_object(
      'id', COALESCE(NULLIF(pg_catalog.btrim(slot->>'id'), ''), gen_random_uuid()::text),
      'label', pg_catalog.left(COALESCE(slot->>'label', 'Volunteer slot'), 120),
      'capacity', GREATEST(0, LEAST(500, COALESCE((slot->>'capacity')::integer, 0)))
    )), '[]'::jsonb)
    INTO v_slots
    FROM pg_catalog.jsonb_array_elements(p_patch->'volunteerSlots') AS slot
    WHERE jsonb_typeof(slot) = 'object';
  END IF;

  UPDATE public.csw_big_events
  SET tags = v_tags,
      folder = v_folder,
      public_sections = v_sections,
      volunteer_slots = v_slots,
      updated_by = auth.uid(),
      updated_at = now()
  WHERE id = p_event_id;

  RETURN public.get_csw_big_event_extras(p_event_id);
END;
$function$;

CREATE OR REPLACE FUNCTION public.set_csw_big_event_share_link(p_event_id uuid, p_expires_at timestamptz, p_revoked boolean)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO ''
AS $function$
BEGIN
  IF auth.uid() IS NULL OR NOT public.can_manage_csw_big_event(p_event_id) THEN
    RAISE EXCEPTION 'You do not have permission to change this share link.';
  END IF;
  UPDATE public.csw_big_events
  SET share_link_expires_at = p_expires_at,
      share_link_revoked = COALESCE(p_revoked, false),
      updated_by = auth.uid(),
      updated_at = now()
  WHERE id = p_event_id;
  RETURN public.get_csw_big_event_extras(p_event_id);
END;
$function$;

CREATE OR REPLACE FUNCTION public.record_csw_big_event_view(p_slug text)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO ''
AS $function$
DECLARE
  v_event public.csw_big_events%ROWTYPE;
  v_views integer;
BEGIN
  SELECT * INTO v_event FROM public.csw_big_events WHERE slug = pg_catalog.btrim(COALESCE(p_slug, ''));
  IF NOT FOUND OR v_event.visibility <> 'public' OR NOT public.csw_big_event_share_link_active(v_event) THEN
    RETURN jsonb_build_object('ok', false);
  END IF;
  UPDATE public.csw_big_events
  SET share_link_views = COALESCE(share_link_views, 0) + 1
  WHERE id = v_event.id
  RETURNING share_link_views INTO v_views;
  RETURN jsonb_build_object('ok', true, 'views', v_views);
END;
$function$;

CREATE OR REPLACE FUNCTION public.send_csw_big_event_reminder(p_event_id uuid, p_note text DEFAULT '')
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO ''
AS $function$
DECLARE
  v_event public.csw_big_events%ROWTYPE;
  v_link text;
  v_count integer := 0;
BEGIN
  IF auth.uid() IS NULL OR NOT public.can_share_csw_big_event(p_event_id, 'full') THEN
    RAISE EXCEPTION 'You do not have permission to send reminders for this event.';
  END IF;
  SELECT * INTO v_event FROM public.csw_big_events WHERE id = p_event_id;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Big event not found.';
  END IF;
  v_link := '#event/' || v_event.slug;
  INSERT INTO public.csw_user_notifications (user_id, kind, title, body, link)
  SELECT DISTINCT profile.id, 'big_event',
         pg_catalog.left(v_event.title || ' — reminder', 160),
         pg_catalog.left(COALESCE(NULLIF(pg_catalog.btrim(p_note), ''), 'A quick reminder about this event. Check the plan for timing, venue, and what to bring.'), 1000),
         pg_catalog.left(v_link, 500)
  FROM public.csw_profiles AS profile
  WHERE public.csw_notification_enabled(profile.id, 'big_event')
    AND (
      profile.role = 'AD'
      OR EXISTS (
        SELECT 1 FROM public.csw_big_event_collaborators AS collaborator
        WHERE collaborator.event_id = p_event_id AND collaborator.profile_id = profile.id
      )
      OR EXISTS (
        SELECT 1 FROM jsonb_array_elements(COALESCE(v_event.participants, '[]'::jsonb)) AS participant
        WHERE pg_catalog.lower(COALESCE(participant->>'email', '')) = pg_catalog.lower(profile.email)
      )
    );
  GET DIAGNOSTICS v_count = ROW_COUNT;
  UPDATE public.csw_big_events SET reminder_sent_at = now(), updated_at = now() WHERE id = p_event_id;
  INSERT INTO public.csw_big_event_shares
    (event_id, channel, audience, recipient_count, sent_by, status, detail)
  VALUES
    (p_event_id, 'reminder', ARRAY['coaches'], v_count, auth.uid(), 'sent',
     pg_catalog.left(COALESCE(NULLIF(pg_catalog.btrim(p_note), ''), 'Reminder sent from the event workspace.'), 2000));
  RETURN jsonb_build_object('ok', true, 'sent', v_count);
END;
$function$;

CREATE OR REPLACE FUNCTION public.submit_csw_big_event_rsvp_v2(
  p_slug text,
  p_name text,
  p_email text,
  p_role text,
  p_response text,
  p_notes text,
  p_volunteer_slot text DEFAULT ''
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO ''
AS $function$
DECLARE
  v_event public.csw_big_events%ROWTYPE;
  v_email text := pg_catalog.lower(pg_catalog.btrim(COALESCE(p_email, '')));
  v_name text := pg_catalog.left(pg_catalog.btrim(COALESCE(p_name, '')), 160);
  v_slot text := pg_catalog.left(pg_catalog.btrim(COALESCE(p_volunteer_slot, '')), 120);
  v_response text := CASE
    WHEN p_response IN ('attending', 'maybe', 'not_attending', 'volunteer') THEN p_response
    ELSE 'attending'
  END;
  v_capacity integer := 0;
  v_taken integer := 0;
BEGIN
  SELECT * INTO v_event FROM public.csw_big_events WHERE slug = pg_catalog.btrim(COALESCE(p_slug, ''));
  IF NOT FOUND OR v_event.visibility <> 'public' OR v_event.status = 'Cancelled'
     OR NOT public.csw_big_event_share_link_active(v_event) THEN
    RAISE EXCEPTION 'This event is not accepting responses.';
  END IF;
  IF v_name = '' OR v_email = '' OR v_email !~* '^[^@\s]+@[^@\s]+\.[^@\s]+$' THEN
    RAISE EXCEPTION 'Enter a valid name and email address.';
  END IF;
  IF v_slot <> '' THEN
    SELECT COALESCE((slot->>'capacity')::integer, 0)
      INTO v_capacity
      FROM pg_catalog.jsonb_array_elements(COALESCE(v_event.volunteer_slots, '[]'::jsonb)) AS slot
     WHERE slot->>'id' = v_slot
     LIMIT 1;
    IF v_capacity > 0 THEN
      SELECT count(*) INTO v_taken
        FROM public.csw_big_event_rsvps
       WHERE event_id = v_event.id AND volunteer_slot = v_slot AND email <> v_email;
      IF v_taken >= v_capacity THEN
        RAISE EXCEPTION 'That volunteer slot is full.';
      END IF;
    END IF;
  END IF;

  INSERT INTO public.csw_big_event_rsvps (event_id, name, email, role, response, notes, volunteer_slot)
  VALUES (v_event.id, v_name, v_email, pg_catalog.left(COALESCE(p_role, ''), 40), v_response, pg_catalog.left(COALESCE(p_notes, ''), 2000), v_slot)
  ON CONFLICT (event_id, email) DO UPDATE
  SET name = EXCLUDED.name,
      role = EXCLUDED.role,
      response = EXCLUDED.response,
      notes = EXCLUDED.notes,
      volunteer_slot = EXCLUDED.volunteer_slot,
      updated_at = now();

  RETURN jsonb_build_object('ok', true, 'response', v_response, 'volunteerSlot', v_slot);
END;
$function$;

CREATE OR REPLACE FUNCTION public.list_csw_big_events()
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path TO ''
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
    'tags', COALESCE(event.tags, ARRAY[]::text[]),
    'folder', COALESCE(event.folder, ''),
    'publicSections', COALESCE(event.public_sections, '{}'::jsonb),
    'volunteerSlots', COALESCE(event.volunteer_slots, '[]'::jsonb),
    'shareLinkExpiresAt', event.share_link_expires_at,
    'shareLinkRevoked', COALESCE(event.share_link_revoked, false),
    'shareLinkViews', COALESCE(event.share_link_views, 0),
    'reminderSentAt', event.reminder_sent_at,
    'participantCount', jsonb_array_length(COALESCE(event.participants, '[]'::jsonb)),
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
    'volunteerSlots', COALESCE(v_event.volunteer_slots, '[]'::jsonb),
    'volunteerSlotCounts', v_slot_counts,
    'shareLinkExpiresAt', v_event.share_link_expires_at,
    'shareLinkViews', COALESCE(v_event.share_link_views, 0),
    'rsvpCount', (SELECT count(*) FROM public.csw_big_event_rsvps AS rsvp WHERE rsvp.event_id = v_event.id),
    'canManage', v_can_manage
  );
END;
$function$;

REVOKE ALL ON FUNCTION public.get_csw_big_event_extras(uuid) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.save_csw_big_event_extras(uuid, jsonb) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.set_csw_big_event_share_link(uuid, timestamptz, boolean) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.send_csw_big_event_reminder(uuid, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_csw_big_event_extras(uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.save_csw_big_event_extras(uuid, jsonb) TO authenticated;
GRANT EXECUTE ON FUNCTION public.set_csw_big_event_share_link(uuid, timestamptz, boolean) TO authenticated;
GRANT EXECUTE ON FUNCTION public.send_csw_big_event_reminder(uuid, text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.record_csw_big_event_view(text) TO anon, authenticated;
GRANT EXECUTE ON FUNCTION public.submit_csw_big_event_rsvp_v2(text, text, text, text, text, text, text) TO anon, authenticated;

NOTIFY pgrst, 'reload schema';

CREATE OR REPLACE FUNCTION public.bulk_update_csw_big_events(p_ids uuid[], p_status text DEFAULT NULL, p_visibility text DEFAULT NULL)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO ''
AS $function$
DECLARE
  v_count integer := 0;
  v_status text := CASE
    WHEN p_status IN ('Draft', 'Planning', 'Ready', 'Live', 'Complete', 'Cancelled') THEN p_status
    ELSE NULL
  END;
  v_visibility text := CASE
    WHEN p_visibility IN ('private', 'staff', 'public') THEN p_visibility
    ELSE NULL
  END;
BEGIN
  IF auth.uid() IS NULL OR NOT public.is_csw_ad_user() THEN
    RAISE EXCEPTION 'Only an Athletic Director can bulk-update events.';
  END IF;
  IF v_status IS NULL AND v_visibility IS NULL THEN
    RAISE EXCEPTION 'Choose a status or visibility to update.';
  END IF;
  UPDATE public.csw_big_events
  SET status = COALESCE(v_status, status),
      visibility = COALESCE(v_visibility, visibility),
      public_published_at = CASE
        WHEN v_visibility = 'public' THEN COALESCE(public_published_at, now())
        WHEN v_visibility IS NOT NULL THEN NULL
        ELSE public_published_at
      END,
      updated_by = auth.uid(),
      updated_at = now()
  WHERE id = ANY(COALESCE(p_ids, ARRAY[]::uuid[]));
  GET DIAGNOSTICS v_count = ROW_COUNT;
  RETURN jsonb_build_object('updated', v_count);
END;
$function$;

REVOKE ALL ON FUNCTION public.bulk_update_csw_big_events(uuid[], text, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.bulk_update_csw_big_events(uuid[], text, text) TO authenticated;
