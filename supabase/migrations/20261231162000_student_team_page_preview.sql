-- Allow AD and coach preview sessions to open a student team page for a
-- student who is actually on that team's roster.
DROP FUNCTION IF EXISTS public.get_csw_student_team_page(text);

CREATE OR REPLACE FUNCTION public.get_csw_student_team_page(
  p_team_id text,
  p_student_email text DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $function$
DECLARE
  v_profile public.csw_profiles%ROWTYPE;
  v_team jsonb;
  v_settings public.csw_team_pages%ROWTYPE;
  v_roster jsonb := '[]'::jsonb;
  v_announcements jsonb := '[]'::jsonb;
  v_practices jsonb := '[]'::jsonb;
  v_games jsonb := '[]'::jsonb;
  v_stats jsonb := '[]'::jsonb;
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'Sign in to view your team page.' USING ERRCODE = '42501';
  END IF;

  SELECT * INTO v_profile FROM public.csw_profiles WHERE id = auth.uid();
  IF NOT FOUND OR v_profile.role NOT IN ('STUDENT', 'AD', 'COACH') THEN
    RAISE EXCEPTION 'Student access required.' USING ERRCODE = '42501';
  END IF;

  SELECT team.value INTO v_team
  FROM public.csw_forces_state AS state_row
  CROSS JOIN LATERAL pg_catalog.jsonb_array_elements(
    CASE
      WHEN pg_catalog.jsonb_typeof(state_row.payload -> 'teams') = 'array'
        THEN state_row.payload -> 'teams'
      ELSE '[]'::jsonb
    END
  ) AS team(value)
  WHERE state_row.id = 'primary'
    AND team.value ->> 'id' = p_team_id
  LIMIT 1;

  IF v_team IS NULL THEN
    RAISE EXCEPTION 'Team not found.' USING ERRCODE = 'P0002';
  END IF;

  IF v_profile.role = 'STUDENT' THEN
    IF NOT (pg_catalog.btrim(COALESCE(p_team_id, '')) = ANY(public.csw_user_team_ids())) THEN
      RAISE EXCEPTION 'You are not on this team.' USING ERRCODE = '42501';
    END IF;
  ELSE
    IF v_profile.role = 'COACH'
       AND NOT (pg_catalog.btrim(COALESCE(p_team_id, '')) = ANY(public.csw_user_team_ids())) THEN
      RAISE EXCEPTION 'You are not assigned to this team.' USING ERRCODE = '42501';
    END IF;

    IF pg_catalog.btrim(COALESCE(p_student_email, '')) = ''
       OR NOT EXISTS (
         SELECT 1
         FROM pg_catalog.jsonb_array_elements(
           CASE
             WHEN pg_catalog.jsonb_typeof(v_team -> 'roster') = 'array'
               THEN v_team -> 'roster'
             ELSE '[]'::jsonb
           END
         ) AS player(value)
         WHERE pg_catalog.lower(COALESCE(player.value ->> 'email', ''))
           = pg_catalog.lower(pg_catalog.btrim(p_student_email))
       ) THEN
      RAISE EXCEPTION 'Student access required.' USING ERRCODE = '42501';
    END IF;
  END IF;

  SELECT * INTO v_settings FROM public.csw_team_pages WHERE team_id = p_team_id;
  IF NOT FOUND THEN
    v_settings.show_roster := true;
    v_settings.show_announcements := true;
    v_settings.show_schedule := true;
    v_settings.show_stats := true;
    v_settings.intro := '';
  END IF;

  IF v_settings.show_roster THEN
    SELECT COALESCE(pg_catalog.jsonb_agg(
      pg_catalog.jsonb_build_object(
        'name', player.value ->> 'name',
        'grade', player.value ->> 'grade',
        'number', player.value ->> 'number',
        'position', player.value ->> 'position',
        'title', player.value ->> 'title',
        'headline', COALESCE(profile.headline, ''),
        'bio', COALESCE(profile.bio, ''),
        'links', COALESCE(profile.links, ''),
        'avatarUrl', COALESCE(profile.avatar_url, '')
      )
      ORDER BY player.value ->> 'name'
    ), '[]'::jsonb)
    INTO v_roster
    FROM pg_catalog.jsonb_array_elements(
      CASE
        WHEN pg_catalog.jsonb_typeof(v_team -> 'roster') = 'array'
          THEN v_team -> 'roster'
        ELSE '[]'::jsonb
      END
    ) AS player(value)
    LEFT JOIN public.csw_profiles AS profile
      ON pg_catalog.lower(profile.email) = pg_catalog.lower(COALESCE(player.value ->> 'email', ''))
      AND profile.role = 'STUDENT';
  END IF;

  IF v_settings.show_announcements THEN
    SELECT COALESCE(pg_catalog.jsonb_agg(
      pg_catalog.jsonb_build_object(
        'id', announcement.id,
        'title', announcement.title,
        'body', announcement.body,
        'pinned', announcement.pinned,
        'postedByName', announcement.posted_by_name,
        'publishedAt', announcement.published_at
      )
      ORDER BY announcement.pinned DESC, announcement.published_at DESC
    ), '[]'::jsonb)
    INTO v_announcements
    FROM public.csw_team_announcements AS announcement
    WHERE announcement.team_id = p_team_id;
  END IF;

  IF v_settings.show_schedule THEN
    SELECT COALESCE(pg_catalog.jsonb_agg(practice.value ORDER BY practice.value ->> 'date'), '[]'::jsonb)
    INTO v_practices
    FROM public.csw_forces_state AS state_row
    CROSS JOIN LATERAL pg_catalog.jsonb_array_elements(
      CASE
        WHEN pg_catalog.jsonb_typeof(state_row.payload -> 'practices') = 'array'
          THEN state_row.payload -> 'practices'
        ELSE '[]'::jsonb
      END
    ) AS practice(value)
    WHERE state_row.id = 'primary'
      AND practice.value ->> 'teamId' = p_team_id;

    SELECT COALESCE(pg_catalog.jsonb_agg(game.value ORDER BY game.value ->> 'date'), '[]'::jsonb)
    INTO v_games
    FROM public.csw_forces_state AS state_row
    CROSS JOIN LATERAL pg_catalog.jsonb_array_elements(
      CASE
        WHEN pg_catalog.jsonb_typeof(state_row.payload -> 'games') = 'array'
          THEN state_row.payload -> 'games'
        ELSE '[]'::jsonb
      END
    ) AS game(value)
    WHERE state_row.id = 'primary'
      AND game.value ->> 'teamId' = p_team_id;
  END IF;

  IF v_settings.show_stats THEN
    SELECT COALESCE(pg_catalog.jsonb_agg(
      pg_catalog.jsonb_build_object(
        'studentName', stats.student_name,
        'stats', stats.stats,
        'updatedAt', stats.updated_at
      )
      ORDER BY stats.student_name
    ), '[]'::jsonb)
    INTO v_stats
    FROM public.csw_player_stats AS stats
    WHERE stats.team_id = p_team_id;
  END IF;

  RETURN pg_catalog.jsonb_build_object(
    'team', pg_catalog.jsonb_build_object(
      'id', v_team ->> 'id',
      'name', v_team ->> 'name',
      'coach', v_team ->> 'coach',
      'season', v_team ->> 'season',
      'record', v_team ->> 'record',
      'level', v_team ->> 'level'
    ),
    'intro', v_settings.intro,
    'settings', pg_catalog.jsonb_build_object(
      'showRoster', v_settings.show_roster,
      'showAnnouncements', v_settings.show_announcements,
      'showSchedule', v_settings.show_schedule,
      'showStats', v_settings.show_stats
    ),
    'roster', v_roster,
    'announcements', v_announcements,
    'practices', v_practices,
    'games', v_games,
    'stats', v_stats,
    'statLabels', COALESCE(v_team -> 'statLabels', '[]'::jsonb)
  );
END;
$function$;

REVOKE ALL ON FUNCTION public.get_csw_student_team_page(text, text)
FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.get_csw_student_team_page(text, text)
TO authenticated;

NOTIFY pgrst, 'reload schema';
