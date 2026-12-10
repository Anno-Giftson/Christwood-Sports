-- Share big events with every student and let ADs manage hashtag-style
-- run-sheet and checklist tags.

CREATE TABLE IF NOT EXISTS public.csw_big_event_tags (
  kind text NOT NULL CHECK (kind IN ('timeline', 'checklist')),
  name text NOT NULL CHECK (char_length(name) BETWEEN 1 AND 40),
  sort_order integer NOT NULL DEFAULT 0,
  created_at timestamp with time zone NOT NULL DEFAULT now(),
  PRIMARY KEY (kind, name)
);

ALTER TABLE public.csw_big_event_tags ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.csw_big_event_tags FORCE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.csw_big_event_tags FROM PUBLIC, anon, authenticated;

INSERT INTO public.csw_big_event_tags (kind, name, sort_order)
SELECT 'timeline', tag, ordinality - 1
FROM unnest(ARRAY['General', 'Setup', 'Warm-up', 'Competition', 'Ceremony', 'Logistics', 'Communications', 'Safety', 'Cleanup']) WITH ORDINALITY AS source(tag, ordinality)
ON CONFLICT (kind, name) DO NOTHING;

INSERT INTO public.csw_big_event_tags (kind, name, sort_order)
SELECT 'checklist', tag, ordinality - 1
FROM unnest(ARRAY['General', 'Logistics', 'Volunteers', 'Equipment', 'Communications', 'Safety', 'Permissions', 'Ceremony', 'Competition', 'Cleanup']) WITH ORDINALITY AS source(tag, ordinality)
ON CONFLICT (kind, name) DO NOTHING;

CREATE OR REPLACE FUNCTION public.get_csw_big_event_tags()
RETURNS jsonb
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $function$
  SELECT jsonb_build_object(
    'timeline', COALESCE((
      SELECT jsonb_agg(name ORDER BY sort_order, name)
      FROM public.csw_big_event_tags
      WHERE kind = 'timeline'
    ), '[]'::jsonb),
    'checklist', COALESCE((
      SELECT jsonb_agg(name ORDER BY sort_order, name)
      FROM public.csw_big_event_tags
      WHERE kind = 'checklist'
    ), '[]'::jsonb)
  );
$function$;

REVOKE ALL ON FUNCTION public.get_csw_big_event_tags() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.get_csw_big_event_tags() TO authenticated;

CREATE OR REPLACE FUNCTION public.set_csw_big_event_tags(p_kind text, p_tags text[])
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $function$
DECLARE
  v_kind text := pg_catalog.lower(pg_catalog.btrim(COALESCE(p_kind, '')));
  v_tags text[];
BEGIN
  IF NOT public.is_csw_ad_user() THEN
    RAISE EXCEPTION 'Only an Athletic Director can change big event tags.';
  END IF;
  IF v_kind NOT IN ('timeline', 'checklist') THEN
    RAISE EXCEPTION 'Unknown tag list.';
  END IF;
  IF p_tags IS NULL OR pg_catalog.cardinality(p_tags) = 0 THEN
    RAISE EXCEPTION 'Keep at least one tag.';
  END IF;
  IF pg_catalog.cardinality(p_tags) > 30 THEN
    RAISE EXCEPTION 'Use 30 tags or fewer.';
  END IF;

  SELECT pg_catalog.array_agg(tag ORDER BY first_position)
  INTO v_tags
  FROM (
    SELECT DISTINCT ON (pg_catalog.lower(clean))
      clean AS tag,
      first_position
    FROM (
      SELECT
        pg_catalog.left(pg_catalog.regexp_replace(pg_catalog.btrim(value), '^#+', ''), 40) AS clean,
        ordinality AS first_position
      FROM pg_catalog.unnest(p_tags) WITH ORDINALITY AS source(value, ordinality)
    ) cleaned
    WHERE clean <> ''
    ORDER BY pg_catalog.lower(clean), first_position
  ) deduped;

  IF v_tags IS NULL OR pg_catalog.cardinality(v_tags) = 0 THEN
    RAISE EXCEPTION 'Keep at least one tag.';
  END IF;

  DELETE FROM public.csw_big_event_tags WHERE kind = v_kind;
  INSERT INTO public.csw_big_event_tags (kind, name, sort_order)
  SELECT v_kind, tag, ordinality - 1
  FROM pg_catalog.unnest(v_tags) WITH ORDINALITY AS source(tag, ordinality);

  RETURN public.get_csw_big_event_tags();
END;
$function$;

REVOKE ALL ON FUNCTION public.set_csw_big_event_tags(text, text[]) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.set_csw_big_event_tags(text, text[]) TO authenticated;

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

  v_audience := ARRAY(
    SELECT DISTINCT audience_value
    FROM pg_catalog.unnest(v_audience) AS source(audience_value)
    WHERE audience_value IN ('coaches', 'students', 'students_all', 'parents')
  );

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

NOTIFY pgrst, 'reload schema';
