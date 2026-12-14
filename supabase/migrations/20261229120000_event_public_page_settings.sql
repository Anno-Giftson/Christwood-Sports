-- Per-section public page controls for big events, including independent RSVP and volunteer signup.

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
      'faq', CASE WHEN jsonb_typeof(p_patch->'publicSections'->'faq') = 'array' THEN p_patch->'publicSections'->'faq' ELSE '[]'::jsonb END,
      'pageSettings', CASE
        WHEN jsonb_typeof(p_patch->'publicSections'->'pageSettings') = 'object' THEN
          jsonb_build_object(
            'summary', CASE WHEN jsonb_typeof(p_patch->'publicSections'->'pageSettings'->'summary') = 'boolean' THEN (p_patch->'publicSections'->'pageSettings'->>'summary')::boolean ELSE true END,
            'description', CASE WHEN jsonb_typeof(p_patch->'publicSections'->'pageSettings'->'description') = 'boolean' THEN (p_patch->'publicSections'->'pageSettings'->>'description')::boolean ELSE true END,
            'goodToKnow', CASE WHEN jsonb_typeof(p_patch->'publicSections'->'pageSettings'->'goodToKnow') = 'boolean' THEN (p_patch->'publicSections'->'pageSettings'->>'goodToKnow')::boolean ELSE true END,
            'programs', CASE WHEN jsonb_typeof(p_patch->'publicSections'->'pageSettings'->'programs') = 'boolean' THEN (p_patch->'publicSections'->'pageSettings'->>'programs')::boolean ELSE true END,
            'checklist', CASE WHEN jsonb_typeof(p_patch->'publicSections'->'pageSettings'->'checklist') = 'boolean' THEN (p_patch->'publicSections'->'pageSettings'->>'checklist')::boolean ELSE true END,
            'links', CASE WHEN jsonb_typeof(p_patch->'publicSections'->'pageSettings'->'links') = 'boolean' THEN (p_patch->'publicSections'->'pageSettings'->>'links')::boolean ELSE true END,
            'eventInfo', CASE WHEN jsonb_typeof(p_patch->'publicSections'->'pageSettings'->'eventInfo') = 'boolean' THEN (p_patch->'publicSections'->'pageSettings'->>'eventInfo')::boolean ELSE true END,
            'tickets', CASE WHEN jsonb_typeof(p_patch->'publicSections'->'pageSettings'->'tickets') = 'boolean' THEN (p_patch->'publicSections'->'pageSettings'->>'tickets')::boolean ELSE true END,
            'rsvp', CASE WHEN jsonb_typeof(p_patch->'publicSections'->'pageSettings'->'rsvp') = 'boolean' THEN (p_patch->'publicSections'->'pageSettings'->>'rsvp')::boolean ELSE true END,
            'volunteer', CASE WHEN jsonb_typeof(p_patch->'publicSections'->'pageSettings'->'volunteer') = 'boolean' THEN (p_patch->'publicSections'->'pageSettings'->>'volunteer')::boolean ELSE true END
          )
        ELSE COALESCE(v_event.public_sections->'pageSettings', '{}'::jsonb)
      END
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
  v_rsvp_open boolean := true;
  v_volunteer_open boolean := true;
BEGIN
  SELECT * INTO v_event FROM public.csw_big_events WHERE slug = pg_catalog.btrim(COALESCE(p_slug, ''));
  IF NOT FOUND OR v_event.visibility <> 'public' OR v_event.status = 'Cancelled'
     OR NOT public.csw_big_event_share_link_active(v_event) THEN
    RAISE EXCEPTION 'This event is not accepting responses.';
  END IF;

  v_rsvp_open := COALESCE((v_event.public_sections->'pageSettings'->>'rsvp')::boolean, true);
  v_volunteer_open := COALESCE((v_event.public_sections->'pageSettings'->>'volunteer')::boolean, true);
  IF v_response = 'volunteer' AND NOT v_volunteer_open THEN
    RAISE EXCEPTION 'Volunteer signup is closed for this event.';
  END IF;
  IF v_response <> 'volunteer' AND NOT v_rsvp_open THEN
    RAISE EXCEPTION 'RSVP is closed for this event.';
  END IF;
  IF v_slot <> '' AND NOT v_volunteer_open THEN
    RAISE EXCEPTION 'Volunteer signup is closed for this event.';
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

REVOKE ALL ON FUNCTION public.save_csw_big_event_extras(uuid, jsonb) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.save_csw_big_event_extras(uuid, jsonb) TO authenticated;
REVOKE ALL ON FUNCTION public.submit_csw_big_event_rsvp_v2(text, text, text, text, text, text, text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.submit_csw_big_event_rsvp_v2(text, text, text, text, text, text, text) TO anon, authenticated;

NOTIFY pgrst, 'reload schema';
