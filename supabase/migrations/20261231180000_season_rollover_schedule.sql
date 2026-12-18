-- Per-season automatic rollover schedules and timezone-aware automation.

ALTER TABLE public.csw_school_settings
  ADD COLUMN IF NOT EXISTS season_rollover_settings jsonb NOT NULL DEFAULT '{}'::jsonb,
  ADD COLUMN IF NOT EXISTS automation_timezone text NOT NULL DEFAULT 'UTC';

-- Preserve existing one-off season end dates as recurring month/day schedules.
UPDATE public.csw_school_settings
SET season_rollover_settings = COALESCE((
  SELECT jsonb_object_agg(
    entry.key,
    jsonb_build_object(
      'enabled', true,
      'month', EXTRACT(MONTH FROM entry.value::date)::integer,
      'day', EXTRACT(DAY FROM entry.value::date)::integer,
      'time', '03:00'
    )
  )
  FROM jsonb_each_text(season_end_dates) AS entry
  WHERE entry.value ~ '^\d{4}-\d{2}-\d{2}$'
), '{}'::jsonb)
WHERE season_end_dates <> '{}'::jsonb
  AND (season_rollover_settings IS NULL OR season_rollover_settings = '{}'::jsonb);

CREATE OR REPLACE FUNCTION public.csw_archive_season_for_academic_year(
  p_season_key text,
  p_season_name text,
  p_academic_year text
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $function$
DECLARE
  v_payload jsonb;
  v_old_payload jsonb;
  v_archive_id text;
  v_archive jsonb;
  v_archives jsonb;
  v_season_teams jsonb;
  v_team jsonb;
  v_team_id text;
  v_snapshot jsonb;
  v_rows jsonb;
  v_archived_at text := pg_catalog.to_char(pg_catalog.now() AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"');
BEGIN
  IF p_season_key IS NULL OR p_season_name IS NULL OR p_academic_year IS NULL THEN
    RETURN pg_catalog.jsonb_build_object('archived', false, 'reason', 'invalid-input');
  END IF;

  SELECT payload INTO v_old_payload
  FROM public.csw_forces_state
  WHERE id = 'primary'
  FOR UPDATE;

  v_payload := COALESCE(v_old_payload, '{}'::jsonb);
  v_archive_id := p_academic_year || '-' || pg_catalog.lower(p_season_name);

  IF EXISTS (
    SELECT 1
    FROM pg_catalog.jsonb_array_elements(COALESCE(v_payload -> 'archivedSports', '[]'::jsonb)) AS archive
    WHERE archive ->> 'id' = v_archive_id
  ) THEN
    RETURN pg_catalog.jsonb_build_object('archived', false, 'archiveId', v_archive_id, 'reason', 'already-archived');
  END IF;

  SELECT COALESCE(pg_catalog.jsonb_agg(team), '[]'::jsonb)
  INTO v_season_teams
  FROM pg_catalog.jsonb_array_elements(COALESCE(v_payload -> 'teams', '[]'::jsonb)) AS team
  WHERE team ->> 'season' = p_season_name OR team ->> 'seasonId' = p_season_key;

  IF v_season_teams = '[]'::jsonb THEN
    RETURN pg_catalog.jsonb_build_object('archived', false, 'archiveId', v_archive_id, 'reason', 'no-teams');
  END IF;

  v_archive := pg_catalog.jsonb_build_object(
    'id', v_archive_id,
    'academicYear', p_academic_year,
    'season', p_season_name,
    'teams', '[]'::jsonb,
    'games', '[]'::jsonb,
    'practices', '[]'::jsonb,
    'teamPhotos', '[]'::jsonb,
    'teamForms', '[]'::jsonb,
    'announcements', '[]'::jsonb
  );

  FOR v_team IN SELECT value FROM pg_catalog.jsonb_array_elements(v_season_teams) LOOP
    v_team_id := v_team ->> 'id';

    v_snapshot := pg_catalog.jsonb_build_object(
      'id', v_team ->> 'id',
      'name', v_team ->> 'name',
      'season', v_team ->> 'season',
      'coach', COALESCE(v_team ->> 'coach', ''),
      'record', COALESCE(v_team ->> 'record', '0-0'),
      'email', COALESCE(v_team ->> 'email', ''),
      'bio', COALESCE(v_team ->> 'bio', ''),
      'roster', COALESCE((
        SELECT pg_catalog.jsonb_agg(pg_catalog.jsonb_build_object(
          'name', COALESCE(player ->> 'name', ''),
          'grade', COALESCE(player ->> 'grade', ''),
          'number', COALESCE(player ->> 'number', ''),
          'position', COALESCE(player ->> 'position', '')
        ))
        FROM pg_catalog.jsonb_array_elements(COALESCE(v_team -> 'roster', '[]'::jsonb)) AS player
      ), '[]'::jsonb)
    );

    v_archive := pg_catalog.jsonb_set(
      v_archive,
      '{teams}',
      COALESCE((
        SELECT pg_catalog.jsonb_agg(item)
        FROM pg_catalog.jsonb_array_elements(COALESCE(v_archive -> 'teams', '[]'::jsonb)) AS item
        WHERE item ->> 'id' <> v_team_id
      ), '[]'::jsonb) || v_snapshot,
      true
    );

    SELECT COALESCE(pg_catalog.jsonb_agg(pg_catalog.jsonb_build_object(
      'id', game.id,
      'teamId', game.team_id,
      'opponent', COALESCE(game.opponent, ''),
      'date', COALESCE(pg_catalog.to_char(game.game_date, 'YYYY-MM-DD'), ''),
      'time', COALESCE(game.game_time, ''),
      'homeAway', COALESCE(game.home_away, 'Home'),
      'location', COALESCE(game.location, ''),
      'status', COALESCE(game.status, 'Final'),
      'cswScore', game.score_us,
      'oppScore', game.score_them,
      'busTime', COALESCE(game.bus_time, ''),
      'busNum', COALESCE(game.bus_num, '')
    )), '[]'::jsonb)
    INTO v_rows
    FROM public.csw_games AS game
    WHERE game.team_id = v_team_id;
    v_archive := pg_catalog.jsonb_set(v_archive, '{games}',
      COALESCE((
        SELECT pg_catalog.jsonb_agg(item)
        FROM pg_catalog.jsonb_array_elements(COALESCE(v_archive -> 'games', '[]'::jsonb)) AS item
        WHERE item ->> 'teamId' <> v_team_id
      ), '[]'::jsonb) || v_rows, true);

    SELECT COALESCE(pg_catalog.jsonb_agg(pg_catalog.jsonb_build_object(
      'id', item ->> 'id',
      'teamId', item ->> 'teamId',
      'date', COALESCE(item ->> 'date', ''),
      'time', COALESCE(item ->> 'time', ''),
      'location', COALESCE(item ->> 'location', '')
    )), '[]'::jsonb)
    INTO v_rows
    FROM pg_catalog.jsonb_array_elements(COALESCE(v_payload -> 'practices', '[]'::jsonb)) AS item
    WHERE item ->> 'teamId' = v_team_id;
    v_archive := pg_catalog.jsonb_set(v_archive, '{practices}',
      COALESCE((
        SELECT pg_catalog.jsonb_agg(item)
        FROM pg_catalog.jsonb_array_elements(COALESCE(v_archive -> 'practices', '[]'::jsonb)) AS item
        WHERE item ->> 'teamId' <> v_team_id
      ), '[]'::jsonb) || v_rows, true);

    SELECT COALESCE(pg_catalog.jsonb_agg(pg_catalog.jsonb_build_object(
      'id', item ->> 'id',
      'teamId', item ->> 'teamId',
      'url', COALESCE(item ->> 'url', ''),
      'caption', COALESCE(item ->> 'caption', ''),
      'mediaType', COALESCE(item ->> 'mediaType', 'image')
    )), '[]'::jsonb)
    INTO v_rows
    FROM pg_catalog.jsonb_array_elements(COALESCE(v_payload -> 'teamPhotos', '[]'::jsonb)) AS item
    WHERE item ->> 'teamId' = v_team_id
      AND COALESCE(item ->> 'url', '') LIKE 'https://%';
    v_archive := pg_catalog.jsonb_set(v_archive, '{teamPhotos}',
      COALESCE((
        SELECT pg_catalog.jsonb_agg(item)
        FROM pg_catalog.jsonb_array_elements(COALESCE(v_archive -> 'teamPhotos', '[]'::jsonb)) AS item
        WHERE item ->> 'teamId' <> v_team_id
      ), '[]'::jsonb) || v_rows, true);

    SELECT COALESCE(pg_catalog.jsonb_agg(pg_catalog.jsonb_build_object(
      'id', item ->> 'id',
      'teamId', item ->> 'teamId',
      'title', COALESCE(item ->> 'title', ''),
      'description', COALESCE(item ->> 'description', ''),
      'submissionLimit', COALESCE(NULLIF(item ->> 'submissionLimit', '')::integer, 0),
      'questions', COALESCE((
        SELECT pg_catalog.jsonb_agg(
          CASE WHEN pg_catalog.jsonb_typeof(question) = 'string'
            THEN question #>> '{}'
            ELSE COALESCE(question ->> 'label', '')
          END
        )
        FROM pg_catalog.jsonb_array_elements(COALESCE(item -> 'questions', '[]'::jsonb)) AS question
      ), '[]'::jsonb)
    )), '[]'::jsonb)
    INTO v_rows
    FROM pg_catalog.jsonb_array_elements(COALESCE(v_payload -> 'teamForms', '[]'::jsonb)) AS item
    WHERE item ->> 'teamId' = v_team_id
      AND COALESCE(item ->> 'audience', 'PUBLIC') = 'PUBLIC';
    v_archive := pg_catalog.jsonb_set(v_archive, '{teamForms}',
      COALESCE((
        SELECT pg_catalog.jsonb_agg(item)
        FROM pg_catalog.jsonb_array_elements(COALESCE(v_archive -> 'teamForms', '[]'::jsonb)) AS item
        WHERE item ->> 'teamId' <> v_team_id
      ), '[]'::jsonb) || v_rows, true);

    SELECT COALESCE(pg_catalog.jsonb_agg(item), '[]'::jsonb)
    INTO v_rows
    FROM pg_catalog.jsonb_array_elements(COALESCE(v_payload -> 'announcements', '[]'::jsonb)) AS item
    WHERE item ->> 'teamId' = v_team_id;
    v_archive := pg_catalog.jsonb_set(v_archive, '{announcements}',
      COALESCE((
        SELECT pg_catalog.jsonb_agg(item)
        FROM pg_catalog.jsonb_array_elements(COALESCE(v_archive -> 'announcements', '[]'::jsonb)) AS item
        WHERE item ->> 'teamId' <> v_team_id
      ), '[]'::jsonb) || v_rows, true);
  END LOOP;

  v_archive := pg_catalog.jsonb_set(v_archive, '{archivedAt}', pg_catalog.to_jsonb(v_archived_at), true);

  SELECT COALESCE(pg_catalog.jsonb_agg(
    CASE WHEN item ->> 'id' = v_archive_id THEN v_archive ELSE item END
  ), '[]'::jsonb)
  INTO v_archives
  FROM pg_catalog.jsonb_array_elements(COALESCE(v_payload -> 'archivedSports', '[]'::jsonb)) AS item;

  IF NOT EXISTS (
    SELECT 1
    FROM pg_catalog.jsonb_array_elements(COALESCE(v_payload -> 'archivedSports', '[]'::jsonb)) AS item
    WHERE item ->> 'id' = v_archive_id
  ) THEN
    v_archives := v_archives || v_archive;
  END IF;

  v_payload := pg_catalog.jsonb_set(v_payload, '{archivedSports}', v_archives, true);

  IF v_payload IS DISTINCT FROM v_old_payload THEN
    UPDATE public.csw_forces_state
    SET payload = v_payload,
        updated_at = pg_catalog.now()
    WHERE id = 'primary';
  END IF;

  RETURN pg_catalog.jsonb_build_object(
    'archived', true,
    'archiveId', v_archive_id,
    'season', p_season_name,
    'academicYear', p_academic_year,
    'teams', pg_catalog.jsonb_array_length(v_season_teams)
  );
END;
$function$;

REVOKE ALL ON FUNCTION public.csw_archive_season_for_academic_year(text, text, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.csw_archive_season_for_academic_year(text, text, text) TO service_role;

CREATE OR REPLACE FUNCTION public.csw_run_school_automation(p_force boolean DEFAULT false)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $function$
DECLARE
  v_settings public.csw_school_settings%ROWTYPE;
  v_payload jsonb;
  v_old_payload jsonb;
  v_now_utc timestamptz := pg_catalog.now();
  v_now_local timestamp;
  v_today date;
  v_timezone text;
  v_start_month integer;
  v_start_day integer;
  v_start_year integer;
  v_academic_year text;
  v_promotion_due boolean := false;
  v_promoted integer := 0;
  v_archived text[] := ARRAY[]::text[];
  v_due_seasons jsonb := '[]'::jsonb;
  v_due_archive_ids text[] := ARRAY[]::text[];
  v_season_key text;
  v_season_name text;
  v_season_setting jsonb;
  v_season_month integer;
  v_season_day integer;
  v_season_time text;
  v_season_hour integer;
  v_season_minute integer;
  v_season_occurrence date;
  v_season_occurrence_ts timestamptz;
  v_season_academic_year text;
  v_season_archive_id text;
  v_season_end_text text;
  v_season_end date;
  v_last_day integer;
  v_valid_setting boolean;
  v_due jsonb;
  v_result jsonb;
BEGIN
  IF auth.uid() IS NOT NULL AND NOT public.is_csw_ad_user() THEN
    RAISE EXCEPTION 'Only an Athletic Director can run school automation.' USING ERRCODE = '42501';
  END IF;

  SELECT * INTO v_settings
  FROM public.csw_school_settings
  WHERE id = 'primary'
  FOR UPDATE;

  IF NOT FOUND THEN
    RETURN pg_catalog.jsonb_build_object('ok', false, 'message', 'School settings are not configured.');
  END IF;

  IF NOT v_settings.automation_enabled AND NOT p_force THEN
    RETURN pg_catalog.jsonb_build_object('ok', true, 'enabled', false, 'promoted', 0, 'archived', '[]'::jsonb);
  END IF;

  v_timezone := COALESCE(NULLIF(v_settings.automation_timezone, ''), 'UTC');
  BEGIN
    v_now_local := v_now_utc AT TIME ZONE v_timezone;
  EXCEPTION WHEN others THEN
    v_timezone := 'UTC';
    v_now_local := v_now_utc AT TIME ZONE v_timezone;
  END;
  v_today := v_now_local::date;

  IF v_settings.school_year_start IS NOT NULL THEN
    v_start_month := EXTRACT(MONTH FROM v_settings.school_year_start)::integer;
    v_start_day := EXTRACT(DAY FROM v_settings.school_year_start)::integer;
  ELSE
    v_start_month := 1;
    v_start_day := 1;
  END IF;

  IF (EXTRACT(MONTH FROM v_today)::integer, EXTRACT(DAY FROM v_today)::integer) >= (v_start_month, v_start_day) THEN
    v_start_year := EXTRACT(YEAR FROM v_today)::integer;
  ELSE
    v_start_year := EXTRACT(YEAR FROM v_today)::integer - 1;
  END IF;
  v_academic_year := v_start_year::text || '-' || (v_start_year + 1)::text;

  SELECT payload INTO v_old_payload
  FROM public.csw_forces_state
  WHERE id = 'primary'
  FOR UPDATE;
  v_payload := COALESCE(v_old_payload, '{}'::jsonb);

  IF v_settings.auto_promote_students
     AND v_settings.school_year_end IS NOT NULL
     AND v_settings.school_year_end <= v_today
     AND COALESCE(v_settings.last_promotion_academic_year, '') <> v_academic_year THEN
    v_promotion_due := true;

    UPDATE public.csw_profiles
    SET grade = public.csw_grade_after_promotion(grade)
    WHERE role = 'STUDENT'
      AND grade IN ('9', '10', '11', '12');
    GET DIAGNOSTICS v_promoted = ROW_COUNT;

    UPDATE public.csw_athlete_eligibility
    SET grade = public.csw_grade_after_promotion(grade),
        updated_at = pg_catalog.now()
    WHERE grade IN ('9', '10', '11', '12');

    v_payload := pg_catalog.jsonb_set(
      pg_catalog.jsonb_set(
        v_payload,
        '{studentDirectory}',
        COALESCE((
          SELECT pg_catalog.jsonb_agg(
            CASE WHEN entry ->> 'grade' IN ('9', '10', '11', '12')
              THEN pg_catalog.jsonb_set(entry, '{grade}', pg_catalog.to_jsonb(public.csw_grade_after_promotion(entry ->> 'grade')))
              ELSE entry
            END
          )
          FROM pg_catalog.jsonb_array_elements(COALESCE(v_payload -> 'studentDirectory', '[]'::jsonb)) AS entry
        ), '[]'::jsonb),
        true
      ),
      '{teams}',
      COALESCE((
        SELECT pg_catalog.jsonb_agg(
          pg_catalog.jsonb_set(
            team,
            '{roster}',
            COALESCE((
              SELECT pg_catalog.jsonb_agg(
                CASE WHEN player ->> 'grade' IN ('9', '10', '11', '12')
                  THEN pg_catalog.jsonb_set(player, '{grade}', pg_catalog.to_jsonb(public.csw_grade_after_promotion(player ->> 'grade')))
                  ELSE player
                END
              )
              FROM pg_catalog.jsonb_array_elements(COALESCE(team -> 'roster', '[]'::jsonb)) AS player
            ), '[]'::jsonb),
            true
          )
        )
        FROM pg_catalog.jsonb_array_elements(COALESCE(v_payload -> 'teams', '[]'::jsonb)) AS team
      ), '[]'::jsonb),
      true
    );
  END IF;

  IF v_payload IS DISTINCT FROM v_old_payload THEN
    UPDATE public.csw_forces_state
    SET payload = v_payload,
        updated_at = pg_catalog.now()
    WHERE id = 'primary';
  END IF;

  IF v_settings.auto_archive_sports
     AND pg_catalog.jsonb_typeof(v_settings.season_rollover_settings) = 'object' THEN
    FOR v_season_key, v_season_setting IN
      SELECT key, value FROM pg_catalog.jsonb_each(v_settings.season_rollover_settings)
    LOOP
      CONTINUE WHEN v_season_setting IS NULL OR pg_catalog.jsonb_typeof(v_season_setting) <> 'object';
      CONTINUE WHEN COALESCE(v_season_setting ->> 'enabled', 'false') <> 'true';

      v_valid_setting := true;
      BEGIN
        v_season_month := (v_season_setting ->> 'month')::integer;
        v_season_day := (v_season_setting ->> 'day')::integer;
      EXCEPTION WHEN others THEN
        v_valid_setting := false;
      END;
      CONTINUE WHEN NOT v_valid_setting;
      CONTINUE WHEN v_season_month IS NULL OR v_season_month NOT BETWEEN 1 AND 12;
      CONTINUE WHEN v_season_day IS NULL OR v_season_day NOT BETWEEN 1 AND 31;

      v_season_time := COALESCE(NULLIF(v_season_setting ->> 'time', ''), '23:59');
      v_valid_setting := true;
      BEGIN
        v_season_hour := pg_catalog.split_part(v_season_time, ':', 1)::integer;
        v_season_minute := pg_catalog.split_part(v_season_time, ':', 2)::integer;
      EXCEPTION WHEN others THEN
        v_valid_setting := false;
      END;
      CONTINUE WHEN NOT v_valid_setting;
      CONTINUE WHEN v_season_hour IS NULL OR v_season_hour NOT BETWEEN 0 AND 23;
      CONTINUE WHEN v_season_minute IS NULL OR v_season_minute NOT BETWEEN 0 AND 59;

      v_last_day := EXTRACT(DAY FROM (
        pg_catalog.date_trunc('month', pg_catalog.make_date(EXTRACT(YEAR FROM v_today)::integer, v_season_month, 1))
        + INTERVAL '1 month - 1 day'
      ))::integer;
      v_season_day := LEAST(v_season_day, v_last_day);

      v_season_occurrence := pg_catalog.make_date(EXTRACT(YEAR FROM v_today)::integer, v_season_month, v_season_day);
      IF v_season_occurrence > v_today THEN
        v_season_occurrence := pg_catalog.make_date(EXTRACT(YEAR FROM v_today)::integer - 1, v_season_month, v_season_day);
      END IF;

      v_season_occurrence_ts := pg_catalog.make_timestamptz(
        EXTRACT(YEAR FROM v_season_occurrence)::integer,
        v_season_month,
        v_season_day,
        v_season_hour,
        v_season_minute,
        0,
        v_timezone
      );
      CONTINUE WHEN v_now_utc < v_season_occurrence_ts;

      IF (EXTRACT(MONTH FROM v_season_occurrence)::integer, EXTRACT(DAY FROM v_season_occurrence)::integer) >= (v_start_month, v_start_day) THEN
        v_season_academic_year := EXTRACT(YEAR FROM v_season_occurrence)::text || '-' || (EXTRACT(YEAR FROM v_season_occurrence)::integer + 1)::text;
      ELSE
        v_season_academic_year := (EXTRACT(YEAR FROM v_season_occurrence)::integer - 1)::text || '-' || EXTRACT(YEAR FROM v_season_occurrence)::text;
      END IF;
      CONTINUE WHEN v_season_academic_year <> v_academic_year;

      SELECT season ->> 'name'
      INTO v_season_name
      FROM pg_catalog.jsonb_array_elements(COALESCE(v_payload -> 'seasons', '[]'::jsonb)) AS season
      WHERE season ->> 'id' = v_season_key OR season ->> 'name' = v_season_key
      LIMIT 1;
      v_season_name := COALESCE(v_season_name, v_season_key);

      v_season_archive_id := v_season_academic_year || '-' || pg_catalog.lower(v_season_name);
      CONTINUE WHEN v_season_archive_id = ANY(v_due_archive_ids);
      CONTINUE WHEN EXISTS (
        SELECT 1
        FROM pg_catalog.jsonb_array_elements(COALESCE(v_payload -> 'archivedSports', '[]'::jsonb)) AS archive
        WHERE archive ->> 'id' = v_season_archive_id
      );

      v_due_seasons := v_due_seasons || pg_catalog.jsonb_build_array(pg_catalog.jsonb_build_object(
        'key', v_season_key,
        'name', v_season_name,
        'academicYear', v_season_academic_year,
        'archiveId', v_season_archive_id
      ));
      v_due_archive_ids := pg_catalog.array_append(v_due_archive_ids, v_season_archive_id);
    END LOOP;
  END IF;

  IF v_settings.auto_archive_sports
     AND pg_catalog.jsonb_typeof(v_settings.season_end_dates) = 'object' THEN
    FOR v_season_key, v_season_end_text IN
      SELECT key, value FROM pg_catalog.jsonb_each_text(v_settings.season_end_dates)
    LOOP
      CONTINUE WHEN v_season_end_text IS NULL OR v_season_end_text = '';
      CONTINUE WHEN v_settings.season_rollover_settings ? v_season_key;

      v_valid_setting := true;
      BEGIN
        v_season_end := v_season_end_text::date;
      EXCEPTION WHEN others THEN
        v_valid_setting := false;
      END;
      CONTINUE WHEN NOT v_valid_setting;
      CONTINUE WHEN v_season_end > v_today;

      SELECT season ->> 'name'
      INTO v_season_name
      FROM pg_catalog.jsonb_array_elements(COALESCE(v_payload -> 'seasons', '[]'::jsonb)) AS season
      WHERE season ->> 'id' = v_season_key OR season ->> 'name' = v_season_key
      LIMIT 1;
      v_season_name := COALESCE(v_season_name, v_season_key);

      v_season_archive_id := v_academic_year || '-' || pg_catalog.lower(v_season_name);
      CONTINUE WHEN v_season_archive_id = ANY(v_due_archive_ids);
      CONTINUE WHEN EXISTS (
        SELECT 1
        FROM pg_catalog.jsonb_array_elements(COALESCE(v_payload -> 'archivedSports', '[]'::jsonb)) AS archive
        WHERE archive ->> 'id' = v_season_archive_id
      );

      v_due_seasons := v_due_seasons || pg_catalog.jsonb_build_array(pg_catalog.jsonb_build_object(
        'key', v_season_key,
        'name', v_season_name,
        'academicYear', v_academic_year,
        'archiveId', v_season_archive_id
      ));
      v_due_archive_ids := pg_catalog.array_append(v_due_archive_ids, v_season_archive_id);
    END LOOP;
  END IF;

  IF pg_catalog.jsonb_array_length(v_due_seasons) > 0 THEN
    FOR v_due IN SELECT value FROM pg_catalog.jsonb_array_elements(v_due_seasons) LOOP
      v_result := public.csw_archive_season_for_academic_year(
        v_due ->> 'key',
        v_due ->> 'name',
        v_due ->> 'academicYear'
      );
      IF COALESCE((v_result ->> 'archived')::boolean, false) THEN
        v_archived := pg_catalog.array_append(v_archived, v_due ->> 'name');
        v_settings.archived_season_keys := COALESCE(v_settings.archived_season_keys, '[]'::jsonb)
          || pg_catalog.to_jsonb((v_due ->> 'academicYear') || ':' || (v_due ->> 'key'));
      END IF;
    END LOOP;
  END IF;

  UPDATE public.csw_school_settings
  SET archived_season_keys = v_settings.archived_season_keys,
      last_promotion_academic_year = CASE WHEN v_promotion_due THEN v_academic_year ELSE last_promotion_academic_year END,
      last_automation_run_at = CASE
        WHEN v_promotion_due OR pg_catalog.array_length(v_archived, 1) IS NOT NULL OR p_force THEN pg_catalog.now()
        ELSE last_automation_run_at
      END,
      updated_at = pg_catalog.now()
  WHERE id = 'primary';

  RETURN pg_catalog.jsonb_build_object(
    'ok', true,
    'enabled', v_settings.automation_enabled,
    'academicYear', v_academic_year,
    'timezone', v_timezone,
    'promotionDue', v_promotion_due,
    'promoted', v_promoted,
    'archived', pg_catalog.to_jsonb(v_archived),
    'archivedKeys', v_settings.archived_season_keys
  );
END;
$function$;

REVOKE ALL ON FUNCTION public.csw_run_school_automation(boolean) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.csw_run_school_automation(boolean) TO authenticated, service_role;

DO $block$
BEGIN
  PERFORM cron.unschedule(job_name)
  FROM cron.job
  WHERE job_name = 'csw-school-automation';
EXCEPTION WHEN others THEN
  NULL;
END;
$block$;

SELECT cron.schedule(
  'csw-school-automation',
  '*/15 * * * *',
  'SELECT public.csw_run_school_automation(false);'
);

NOTIFY pgrst, 'reload schema';
