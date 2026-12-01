CREATE OR REPLACE FUNCTION public.csw_strip_game_travel(p_games jsonb)
RETURNS jsonb
LANGUAGE sql
IMMUTABLE
SET search_path = ''
AS $function$
  SELECT COALESCE(
    pg_catalog.jsonb_agg(game.value - 'busTime' - 'busNum'),
    '[]'::jsonb
  )
  FROM pg_catalog.jsonb_array_elements(
    CASE
      WHEN pg_catalog.jsonb_typeof(p_games) = 'array' THEN p_games
      ELSE '[]'::jsonb
    END
  ) AS game(value);
$function$;

REVOKE ALL ON FUNCTION public.csw_strip_game_travel(jsonb)
FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION public.csw_strip_rosters_from_public_state(p_payload jsonb)
RETURNS jsonb
LANGUAGE sql
IMMUTABLE
SET search_path = ''
AS $function$
  SELECT CASE
    WHEN pg_catalog.jsonb_typeof(p_payload) <> 'object' THEN p_payload
    ELSE p_payload || pg_catalog.jsonb_build_object(
      'teams', public.csw_strip_roster_list(p_payload -> 'teams'),
      'games', public.csw_strip_game_travel(p_payload -> 'games'),
      'archivedSports', COALESCE((
        SELECT pg_catalog.jsonb_agg(
          archive.value || pg_catalog.jsonb_build_object(
            'teams', public.csw_strip_roster_list(archive.value -> 'teams'),
            'games', public.csw_strip_game_travel(archive.value -> 'games')
          )
        )
        FROM pg_catalog.jsonb_array_elements(
          CASE
            WHEN pg_catalog.jsonb_typeof(p_payload -> 'archivedSports') = 'array'
              THEN p_payload -> 'archivedSports'
            ELSE '[]'::jsonb
          END
        ) AS archive(value)
      ), '[]'::jsonb)
    )
  END;
$function$;

CREATE OR REPLACE FUNCTION public.get_csw_forces_state()
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $function$
DECLARE
  v_payload jsonb;
  v_team_ids text[];
  v_private_games jsonb;
BEGIN
  v_payload := public.get_csw_forces_state_with_rosters();

  IF v_payload IS NULL OR v_payload ->> 'accessScope' = 'admin' THEN
    RETURN v_payload;
  END IF;

  IF v_payload ->> 'accessScope' = 'coach' THEN
    SELECT COALESCE(array_agg(team.value ->> 'teamId'), ARRAY[]::text[])
    INTO v_team_ids
    FROM pg_catalog.jsonb_array_elements(
      CASE
        WHEN pg_catalog.jsonb_typeof(v_payload -> 'privateTeams') = 'array'
          THEN v_payload -> 'privateTeams'
        ELSE '[]'::jsonb
      END
    ) AS team(value);
  ELSIF v_payload ->> 'accessScope' = 'student' THEN
    SELECT COALESCE(array_agg(team_id), ARRAY[]::text[])
    INTO v_team_ids
    FROM pg_catalog.jsonb_array_elements_text(
      CASE
        WHEN pg_catalog.jsonb_typeof(v_payload -> 'studentTeamIds') = 'array'
          THEN v_payload -> 'studentTeamIds'
        ELSE '[]'::jsonb
      END
    ) AS team(team_id);
  ELSE
    RETURN public.csw_strip_rosters_from_public_state(v_payload);
  END IF;

  SELECT COALESCE(pg_catalog.jsonb_agg(
    pg_catalog.jsonb_build_object(
      'id', game.value -> 'id',
      'teamId', game.value -> 'teamId',
      'busTime', game.value -> 'busTime',
      'busNum', game.value -> 'busNum'
    )
  ), '[]'::jsonb)
  INTO v_private_games
  FROM public.csw_forces_state AS state_row
  CROSS JOIN LATERAL pg_catalog.jsonb_array_elements(
    CASE
      WHEN pg_catalog.jsonb_typeof(state_row.payload -> 'games') = 'array'
        THEN state_row.payload -> 'games'
      ELSE '[]'::jsonb
    END
  ) AS game(value)
  WHERE state_row.id = 'primary'
    AND game.value ->> 'teamId' = ANY(v_team_ids);

  RETURN public.csw_strip_rosters_from_public_state(v_payload)
    || pg_catalog.jsonb_build_object('privateGames', v_private_games);
END;
$function$;

REVOKE ALL ON FUNCTION public.get_csw_forces_state()
FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.get_csw_forces_state() TO authenticated;

REVOKE SELECT ON TABLE public.csw_games
FROM PUBLIC, anon, authenticated;
REVOKE TRUNCATE ON TABLE
  public.csw_games,
  public.roster_players,
  public.csw_profiles,
  public.csw_forces_state
FROM PUBLIC, anon, authenticated;
DO $revoke_game_columns$
DECLARE
  v_column_name text;
BEGIN
  FOR v_column_name IN
    SELECT column_name
    FROM information_schema.columns
    WHERE table_schema = 'public'
      AND table_name = 'csw_games'
  LOOP
    EXECUTE pg_catalog.format(
      'REVOKE SELECT (%I) ON TABLE public.csw_games FROM PUBLIC, anon, authenticated',
      v_column_name
    );
  END LOOP;
END;
$revoke_game_columns$;
GRANT SELECT (
  id,
  team_id,
  opponent,
  game_date,
  game_time,
  home_away,
  location,
  status,
  score_us,
  score_them
) ON TABLE public.csw_games TO authenticated;

CREATE FUNCTION public.get_csw_public_games()
RETURNS jsonb
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $function$
  SELECT COALESCE(
    pg_catalog.jsonb_agg(
      pg_catalog.jsonb_build_object(
        'id', game.id,
        'teamId', game.team_id,
        'opponent', game.opponent,
        'date', game.game_date,
        'time', game.game_time,
        'homeAway', game.home_away,
        'location', game.location,
        'status', game.status,
        'cswScore', game.score_us,
        'oppScore', game.score_them
      )
      ORDER BY game.game_date, game.game_time
    ),
    '[]'::jsonb
  )
  FROM public.csw_games AS game;
$function$;

REVOKE ALL ON FUNCTION public.get_csw_public_games()
FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.get_csw_public_games() TO anon, authenticated;

CREATE FUNCTION public.get_csw_private_game_travel()
RETURNS jsonb
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $function$
  SELECT COALESCE(
    pg_catalog.jsonb_agg(
      pg_catalog.jsonb_build_object(
        'id', game.id,
        'teamId', game.team_id,
        'busTime', game.bus_time,
        'busNum', game.bus_num
      )
      ORDER BY game.game_date, game.game_time
    ),
    '[]'::jsonb
  )
  FROM public.csw_games AS game
  WHERE (SELECT auth.uid()) IS NOT NULL
    AND (
      public.is_csw_ad()
      OR public.can_manage_staff_student_notes(game.team_id::text)
      OR EXISTS (
        SELECT 1
        FROM public.roster_players AS player
        WHERE player.team_id::text = game.team_id::text
          AND player.student_user_id = (SELECT auth.uid())
      )
    );
$function$;

REVOKE ALL ON FUNCTION public.get_csw_private_game_travel()
FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.get_csw_private_game_travel() TO authenticated;

NOTIFY pgrst, 'reload schema';
