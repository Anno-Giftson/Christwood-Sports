-- Keep student promotion tied to the configured school year while season
-- rollover schedules advance automatically each year.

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
  v_promotion_academic_year text;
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

  IF v_settings.school_year_start IS NOT NULL THEN
    v_promotion_academic_year := EXTRACT(YEAR FROM v_settings.school_year_start)::text || '-' || (EXTRACT(YEAR FROM v_settings.school_year_start) + 1)::text;
  ELSIF v_settings.school_year_end IS NOT NULL THEN
    v_promotion_academic_year := (EXTRACT(YEAR FROM v_settings.school_year_end) - 1)::text || '-' || EXTRACT(YEAR FROM v_settings.school_year_end)::text;
  ELSE
    v_promotion_academic_year := EXTRACT(YEAR FROM v_today)::text || '-' || (EXTRACT(YEAR FROM v_today) + 1)::text;
  END IF;

  SELECT payload INTO v_old_payload
  FROM public.csw_forces_state
  WHERE id = 'primary'
  FOR UPDATE;
  v_payload := COALESCE(v_old_payload, '{}'::jsonb);

  IF v_settings.auto_promote_students
     AND v_settings.school_year_end IS NOT NULL
     AND v_settings.school_year_end <= v_today
     AND COALESCE(v_settings.last_promotion_academic_year, '') <> v_promotion_academic_year THEN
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
      last_promotion_academic_year = CASE WHEN v_promotion_due THEN v_promotion_academic_year ELSE last_promotion_academic_year END,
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
    'promotionAcademicYear', v_promotion_academic_year,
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
