-- Include live scores in the public scoreboard feed. Previously only final
-- games carried scores, so a score entered on an in-progress contest was
-- invisible to the public scoreboard.

CREATE OR REPLACE FUNCTION public.get_csw_public_scoreboard()
RETURNS jsonb
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $function$
  WITH settings AS (
    SELECT to_jsonb(settings_row) AS value
    FROM public.csw_public_scoreboard_settings AS settings_row
    WHERE settings_row.id = true
  ),
  recent AS (
    SELECT jsonb_agg(to_jsonb(item) ORDER BY item.game_date DESC) AS value
    FROM (
      SELECT
        game.id,
        game.team_id,
        COALESCE(team.name, game.team_id) AS team_name,
        game.opponent,
        game.game_date,
        game.game_time,
        game.location,
        game.home_away,
        game.score_us,
        game.score_them,
        game.status
      FROM public.csw_games AS game
      LEFT JOIN LATERAL (
        SELECT team_item ->> 'name' AS name
        FROM public.csw_forces_state AS state_row,
             jsonb_array_elements(COALESCE(state_row.payload -> 'teams', '[]'::jsonb)) AS team_item
        WHERE state_row.id = 'primary'
          AND team_item ->> 'id' = game.team_id
        LIMIT 1
      ) AS team ON true
      WHERE game.status = 'Final'
      ORDER BY game.game_date DESC NULLS LAST
      LIMIT 8
    ) AS item
  ),
  upcoming AS (
    SELECT jsonb_agg(to_jsonb(item) ORDER BY item.game_date ASC) AS value
    FROM (
      SELECT
        game.id,
        game.team_id,
        COALESCE(team.name, game.team_id) AS team_name,
        game.opponent,
        game.game_date,
        game.game_time,
        game.location,
        game.home_away,
        game.score_us,
        game.score_them,
        game.status
      FROM public.csw_games AS game
      LEFT JOIN LATERAL (
        SELECT team_item ->> 'name' AS name
        FROM public.csw_forces_state AS state_row,
             jsonb_array_elements(COALESCE(state_row.payload -> 'teams', '[]'::jsonb)) AS team_item
        WHERE state_row.id = 'primary'
          AND team_item ->> 'id' = game.team_id
        LIMIT 1
      ) AS team ON true
      WHERE game.status IS DISTINCT FROM 'Final'
        AND game.game_date >= now() - interval '1 day'
      ORDER BY game.game_date ASC NULLS LAST
      LIMIT 8
    ) AS item
  ),
  sponsors AS (
    SELECT jsonb_agg(
      jsonb_build_object(
        'name', sponsor.name,
        'package', sponsor.package,
        'logo_url', sponsor.logo_url,
        'link_url', sponsor.link_url,
        'recognition', sponsor.recognition
      )
      ORDER BY sponsor.public_sort, sponsor.name
    ) AS value
    FROM (
      SELECT sponsor_row.name, sponsor_row.package, sponsor_row.logo_url, sponsor_row.link_url,
             sponsor_row.recognition, sponsor_row.public_sort
      FROM public.csw_sponsors AS sponsor_row
      WHERE sponsor_row.status = 'active'
        AND sponsor_row.public_visible = true
        AND (sponsor_row.logo_url <> '' OR sponsor_row.recognition <> '')
      ORDER BY sponsor_row.public_sort, sponsor_row.name
      LIMIT 12
    ) AS sponsor
  )
  SELECT jsonb_build_object(
    'settings', COALESCE((SELECT value FROM settings), '{}'::jsonb),
    'recent', COALESCE((SELECT value FROM recent), '[]'::jsonb),
    'upcoming', COALESCE((SELECT value FROM upcoming), '[]'::jsonb),
    'sponsors', COALESCE((SELECT value FROM sponsors), '[]'::jsonb)
  );
$function$;

REVOKE ALL ON FUNCTION public.get_csw_public_scoreboard() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.get_csw_public_scoreboard() TO anon, authenticated;
