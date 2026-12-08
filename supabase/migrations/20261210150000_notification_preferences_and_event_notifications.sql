-- Notification preferences now gate every staff/AD notification. Add photo
-- submissions, contest schedule/score changes, and team chat messages to the
-- notification stream so the existing preference checkboxes control real
-- events.

CREATE OR REPLACE FUNCTION public.csw_notification_enabled(p_user_id uuid, p_kind text)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $function$
  SELECT CASE
    WHEN p_user_id IS NULL THEN false
    ELSE COALESCE((
      SELECT CASE
        WHEN preferences.notification_preferences ? mapping.pref_key
          THEN lower(COALESCE(preferences.notification_preferences ->> mapping.pref_key, 'true')) <> 'false'
        ELSE true
      END
      FROM public.csw_user_preferences AS preferences
      WHERE preferences.user_id = p_user_id
    ), true)
  END
  FROM (
    SELECT CASE
      WHEN p_kind IN ('form_submission', 'page_form_submission') THEN 'forms'
      WHEN p_kind = 'volunteer_signup' THEN 'volunteer'
      WHEN p_kind = 'photo_submission' THEN 'photos'
      WHEN p_kind IN ('schedule', 'schedule_change', 'game_schedule') THEN 'schedule'
      WHEN p_kind IN ('score', 'scores', 'game_score') THEN 'scores'
      WHEN p_kind IN ('chat', 'team_chat') THEN 'chat'
      WHEN p_kind = 'award' THEN 'awards'
      ELSE 'general'
    END AS pref_key
  ) AS mapping;
$function$;

REVOKE ALL ON FUNCTION public.csw_notification_enabled(uuid, text)
FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION public.csw_notify_team_staff(
  p_team_id text,
  p_kind text,
  p_title text,
  p_body text,
  p_link text
)
RETURNS integer
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $function$
DECLARE
  v_count integer;
BEGIN
  INSERT INTO public.csw_user_notifications (user_id, kind, title, body, link)
  SELECT profile.id,
         pg_catalog.left(COALESCE(p_kind, 'general'), 40),
         pg_catalog.left(COALESCE(p_title, 'Christwood Athletics'), 160),
         pg_catalog.left(COALESCE(p_body, ''), 1000),
         pg_catalog.left(COALESCE(p_link, ''), 500)
  FROM public.csw_profiles AS profile
  WHERE (
      profile.role = 'AD'
      OR (
        profile.role = 'COACH'
        AND (
          profile.team_id = p_team_id
          OR p_team_id = ANY(COALESCE(profile.assigned_team_ids, ARRAY[]::text[]))
        )
      )
    )
    AND public.csw_notification_enabled(profile.id, p_kind);
  GET DIAGNOSTICS v_count = ROW_COUNT;
  RETURN v_count;
END;
$function$;

REVOKE ALL ON FUNCTION public.csw_notify_team_staff(text, text, text, text, text)
FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION public.csw_notify_admins(
  p_kind text,
  p_title text,
  p_body text,
  p_link text
)
RETURNS integer
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $function$
DECLARE
  v_count integer;
BEGIN
  INSERT INTO public.csw_user_notifications (user_id, kind, title, body, link)
  SELECT profile.id,
         pg_catalog.left(COALESCE(p_kind, 'general'), 40),
         pg_catalog.left(COALESCE(p_title, 'Christwood Athletics'), 160),
         pg_catalog.left(COALESCE(p_body, ''), 1000),
         pg_catalog.left(COALESCE(p_link, ''), 500)
  FROM public.csw_profiles AS profile
  WHERE profile.role = 'AD'
    AND public.csw_notification_enabled(profile.id, p_kind);
  GET DIAGNOSTICS v_count = ROW_COUNT;
  RETURN v_count;
END;
$function$;

REVOKE ALL ON FUNCTION public.csw_notify_admins(text, text, text, text)
FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION public.csw_notify_user(
  p_user_id uuid,
  p_kind text,
  p_title text,
  p_body text,
  p_link text
)
RETURNS integer
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $function$
DECLARE
  v_count integer;
BEGIN
  IF p_user_id IS NULL THEN
    RETURN 0;
  END IF;

  INSERT INTO public.csw_user_notifications (user_id, kind, title, body, link)
  SELECT profile.id,
         pg_catalog.left(COALESCE(p_kind, 'general'), 40),
         pg_catalog.left(COALESCE(p_title, 'Christwood Athletics'), 160),
         pg_catalog.left(COALESCE(p_body, ''), 1000),
         pg_catalog.left(COALESCE(p_link, ''), 500)
  FROM public.csw_profiles AS profile
  WHERE profile.id = p_user_id
    AND public.csw_notification_enabled(profile.id, p_kind);

  GET DIAGNOSTICS v_count = ROW_COUNT;
  RETURN v_count;
END;
$function$;

REVOKE ALL ON FUNCTION public.csw_notify_user(uuid, text, text, text, text)
FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION public.csw_notify_photo_submission()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $function$
DECLARE
  v_team_name text;
BEGIN
  SELECT team.value ->> 'name'
  INTO v_team_name
  FROM public.csw_forces_state AS state_row
  CROSS JOIN LATERAL pg_catalog.jsonb_array_elements(
    CASE
      WHEN pg_catalog.jsonb_typeof(state_row.payload -> 'teams') = 'array'
        THEN state_row.payload -> 'teams'
      ELSE '[]'::jsonb
    END
  ) AS team(value)
  WHERE state_row.id = 'primary'
    AND team.value ->> 'id' = NEW.team_id
  LIMIT 1;

  PERFORM public.csw_notify_team_staff(
    NEW.team_id,
    'photo_submission',
    'New photo submission',
    pg_catalog.left(
      COALESCE(NULLIF(NEW.submitted_by, ''), 'A family') || ' submitted a photo for ' ||
      COALESCE(NULLIF(v_team_name, ''), NEW.team_id) || '.',
      1000
    ),
    './?photo=' || NEW.id::text
  );

  RETURN NEW;
EXCEPTION WHEN others THEN
  RETURN NEW;
END;
$function$;

REVOKE ALL ON FUNCTION public.csw_notify_photo_submission()
FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS csw_notify_photo_submission ON public.csw_photo_submissions;
CREATE TRIGGER csw_notify_photo_submission
AFTER INSERT ON public.csw_photo_submissions
FOR EACH ROW EXECUTE FUNCTION public.csw_notify_photo_submission();

CREATE OR REPLACE FUNCTION public.csw_notify_game_change()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $function$
DECLARE
  v_game public.csw_games%ROWTYPE;
  v_team_name text;
  v_kind text;
  v_title text;
  v_body text;
BEGIN
  IF TG_OP = 'DELETE' THEN
    v_game := OLD;
  ELSE
    v_game := NEW;
  END IF;

  SELECT team.value ->> 'name'
  INTO v_team_name
  FROM public.csw_forces_state AS state_row
  CROSS JOIN LATERAL pg_catalog.jsonb_array_elements(
    CASE
      WHEN pg_catalog.jsonb_typeof(state_row.payload -> 'teams') = 'array'
        THEN state_row.payload -> 'teams'
      ELSE '[]'::jsonb
    END
  ) AS team(value)
  WHERE state_row.id = 'primary'
    AND team.value ->> 'id' = v_game.team_id
  LIMIT 1;

  IF TG_OP = 'INSERT' THEN
    v_kind := 'schedule';
    v_title := 'New contest added';
    v_body := COALESCE(NULLIF(v_team_name, ''), v_game.team_id) || ' added ' ||
      v_game.opponent || ' on ' || pg_catalog.to_char(v_game.game_date, 'Mon DD, YYYY') || '.';
  ELSIF TG_OP = 'DELETE' THEN
    v_kind := 'schedule';
    v_title := 'Contest removed';
    v_body := COALESCE(NULLIF(v_team_name, ''), v_game.team_id) || ' removed the contest against ' ||
      v_game.opponent || '.';
  ELSIF NEW.status = 'Final' AND (
      OLD.status IS DISTINCT FROM NEW.status
      OR OLD.score_us IS DISTINCT FROM NEW.score_us
      OR OLD.score_them IS DISTINCT FROM NEW.score_them
    ) THEN
    v_kind := 'scores';
    v_title := 'Final score posted';
    v_body := COALESCE(NULLIF(v_team_name, ''), NEW.team_id) || ' ' ||
      COALESCE(NEW.score_us::text, '-') || ' - ' || COALESCE(NEW.score_them::text, '-') || ' ' ||
      NEW.opponent || '.';
  ELSIF OLD.score_us IS DISTINCT FROM NEW.score_us
     OR OLD.score_them IS DISTINCT FROM NEW.score_them THEN
    v_kind := 'scores';
    v_title := 'Score updated';
    v_body := COALESCE(NULLIF(v_team_name, ''), NEW.team_id) || ' vs ' || NEW.opponent || ': ' ||
      COALESCE(NEW.score_us::text, '-') || ' - ' || COALESCE(NEW.score_them::text, '-') || '.';
  ELSIF OLD.game_date IS DISTINCT FROM NEW.game_date
     OR OLD.game_time IS DISTINCT FROM NEW.game_time
     OR OLD.location IS DISTINCT FROM NEW.location
     OR OLD.home_away IS DISTINCT FROM NEW.home_away
     OR OLD.status IS DISTINCT FROM NEW.status
     OR OLD.opponent IS DISTINCT FROM NEW.opponent THEN
    v_kind := 'schedule';
    v_title := 'Contest updated';
    v_body := COALESCE(NULLIF(v_team_name, ''), NEW.team_id) || ' updated ' || NEW.opponent ||
      ' on ' || pg_catalog.to_char(NEW.game_date, 'Mon DD, YYYY') || '.';
  ELSE
    IF TG_OP = 'DELETE' THEN RETURN OLD; ELSE RETURN NEW; END IF;
  END IF;

  PERFORM public.csw_notify_team_staff(
    v_game.team_id,
    v_kind,
    v_title,
    pg_catalog.left(v_body, 1000),
    './?game=' || v_game.id::text
  );

  IF TG_OP = 'DELETE' THEN RETURN OLD; ELSE RETURN NEW; END IF;
EXCEPTION WHEN others THEN
  IF TG_OP = 'DELETE' THEN RETURN OLD; ELSE RETURN NEW; END IF;
END;
$function$;

REVOKE ALL ON FUNCTION public.csw_notify_game_change()
FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS csw_notify_game_change ON public.csw_games;
CREATE TRIGGER csw_notify_game_change
AFTER INSERT OR UPDATE OR DELETE ON public.csw_games
FOR EACH ROW EXECUTE FUNCTION public.csw_notify_game_change();

CREATE OR REPLACE FUNCTION public.csw_notify_chat_message()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $function$
DECLARE
  v_team_name text;
  v_body text;
BEGIN
  SELECT team.value ->> 'name'
  INTO v_team_name
  FROM public.csw_forces_state AS state_row
  CROSS JOIN LATERAL pg_catalog.jsonb_array_elements(
    CASE
      WHEN pg_catalog.jsonb_typeof(state_row.payload -> 'teams') = 'array'
        THEN state_row.payload -> 'teams'
      ELSE '[]'::jsonb
    END
  ) AS team(value)
  WHERE state_row.id = 'primary'
    AND team.value ->> 'id' = NEW.team_id
  LIMIT 1;

  v_body := COALESCE(NULLIF(NEW.sender_name, ''), 'A team member') || ' in ' ||
    COALESCE(NULLIF(v_team_name, ''), NEW.team_id) || ': ' ||
    COALESCE(NULLIF(NEW.message, ''), '[media]');

  INSERT INTO public.csw_user_notifications (user_id, kind, title, body, link)
  SELECT profile.id,
         'chat',
         'New team chat message',
         pg_catalog.left(v_body, 1000),
         './?chat=' || COALESCE(NULLIF(NEW.channel_id, ''), 'team:' || NEW.team_id)
  FROM public.csw_profiles AS profile
  WHERE (
      profile.role = 'AD'
      OR (
        profile.role = 'COACH'
        AND (
          profile.team_id = NEW.team_id
          OR NEW.team_id = ANY(COALESCE(profile.assigned_team_ids, ARRAY[]::text[]))
        )
      )
    )
    AND profile.id IS DISTINCT FROM NEW.sender_id
    AND public.csw_notification_enabled(profile.id, 'chat');

  RETURN NEW;
EXCEPTION WHEN others THEN
  RETURN NEW;
END;
$function$;

REVOKE ALL ON FUNCTION public.csw_notify_chat_message()
FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS csw_notify_chat_message ON public.csw_chat_messages;
CREATE TRIGGER csw_notify_chat_message
AFTER INSERT ON public.csw_chat_messages
FOR EACH ROW EXECUTE FUNCTION public.csw_notify_chat_message();

NOTIFY pgrst, 'reload schema';
