-- share_audience is jsonb, so cast the audience array before storing it.

CREATE OR REPLACE FUNCTION public.share_csw_big_event_item(p_event_id uuid, p_item_id uuid, p_audience text[])
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO ''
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
         share_audience = pg_catalog.to_jsonb(v_audience),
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
