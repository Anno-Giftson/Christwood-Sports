-- Public data needed by the "Today at Christwood" dashboard and season
-- leaderboards. Both functions are read-only and expose only published,
-- public-facing aggregates.

CREATE OR REPLACE FUNCTION public.list_public_csw_big_events(p_days integer DEFAULT 14)
RETURNS jsonb
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $function$
  SELECT COALESCE(
    pg_catalog.jsonb_agg(
      pg_catalog.jsonb_build_object(
        'id', event.id,
        'slug', event.slug,
        'title', event.title,
        'eventDate', event.event_date,
        'startTime', event.start_time,
        'endTime', event.end_time,
        'location', event.location,
        'status', event.status,
        'summary', event.public_summary
      )
      ORDER BY event.event_date, event.start_time
    ),
    '[]'::jsonb
  )
  FROM public.csw_big_events AS event
  WHERE event.visibility = 'public'
    AND event.status <> 'Cancelled'
    AND event.event_date BETWEEN CURRENT_DATE
      AND CURRENT_DATE + GREATEST(1, LEAST(COALESCE(p_days, 14), 60));
$function$;

REVOKE ALL ON FUNCTION public.list_public_csw_big_events(integer) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.list_public_csw_big_events(integer) TO anon, authenticated;

CREATE OR REPLACE FUNCTION public.get_public_season_leaders(p_season text DEFAULT NULL)
RETURNS jsonb
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $function$
  WITH team_values AS (
    SELECT team.value
    FROM public.csw_forces_state AS state_row
    CROSS JOIN LATERAL pg_catalog.jsonb_array_elements(
      CASE
        WHEN pg_catalog.jsonb_typeof(state_row.payload -> 'teams') = 'array'
          THEN state_row.payload -> 'teams'
        ELSE '[]'::jsonb
      END
    ) AS team(value)
    WHERE state_row.id = 'primary'
  ),
  teams AS (
    SELECT
      team.value ->> 'id' AS team_id,
      COALESCE(team.value ->> 'name', 'Christwood') AS team_name,
      COALESCE(team.value ->> 'season', '') AS season,
      COALESCE((team.value ->> 'publicStats')::boolean, false) AS public_stats
    FROM team_values AS team
    WHERE COALESCE(team.value ->> 'id', '') <> ''
  ),
  selected_teams AS (
    SELECT *
    FROM teams
    WHERE COALESCE(pg_catalog.btrim(COALESCE(p_season, '')), '') IN ('', 'ALL')
      OR season = pg_catalog.btrim(COALESCE(p_season, ''))
  ),
  final_games AS (
    SELECT
      game.team_id,
      game.score_us,
      game.score_them
    FROM public.csw_games AS game
    JOIN selected_teams AS team ON team.team_id = game.team_id
    WHERE game.status = 'Final'
      AND game.score_us IS NOT NULL
      AND game.score_them IS NOT NULL
  ),
  records AS (
    SELECT
      team.team_id,
      team.team_name,
      team.season,
      pg_catalog.count(*) FILTER (WHERE game.score_us > game.score_them)::integer AS wins,
      pg_catalog.count(*) FILTER (WHERE game.score_us < game.score_them)::integer AS losses,
      pg_catalog.count(*) FILTER (WHERE game.score_us = game.score_them)::integer AS ties,
      pg_catalog.round(
        100.0 * pg_catalog.count(*) FILTER (WHERE game.score_us > game.score_them) /
        NULLIF(pg_catalog.count(*), 0),
        1
      ) AS win_pct
    FROM final_games AS game
    JOIN selected_teams AS team ON team.team_id = game.team_id
    GROUP BY team.team_id, team.team_name, team.season
  ),
  player_totals AS (
    SELECT
      stats.team_id,
      pg_catalog.lower(stats.student_email) AS email,
      pg_catalog.max(stats.student_name) AS name,
      pg_catalog.sum(
        CASE
          WHEN pg_catalog.jsonb_typeof(stats.stats -> 'goals') = 'number'
            THEN (stats.stats ->> 'goals')::numeric
          ELSE 0
        END
      ) AS goals,
      pg_catalog.sum(
        CASE
          WHEN pg_catalog.jsonb_typeof(stats.stats -> 'points') = 'number'
            THEN (stats.stats ->> 'points')::numeric
          ELSE 0
        END
      ) AS points
    FROM public.csw_player_stats AS stats
    JOIN selected_teams AS team ON team.team_id = stats.team_id AND team.public_stats
    GROUP BY stats.team_id, pg_catalog.lower(stats.student_email)
  ),
  top_scorers AS (
    SELECT
      player.name,
      player.team_id,
      team.team_name,
      team.season,
      player.goals,
      player.points
    FROM player_totals AS player
    JOIN selected_teams AS team ON team.team_id = player.team_id
    WHERE player.goals > 0 OR player.points > 0
    ORDER BY player.goals DESC, player.points DESC, player.name
    LIMIT 10
  ),
  attendance_totals AS (
    SELECT
      pg_catalog.lower(checkin.student_email) AS email,
      pg_catalog.max(COALESCE(NULLIF(profile.full_name, ''), 'Student-Athlete')) AS name,
      session.team_id,
      pg_catalog.count(*) FILTER (WHERE checkin.status IN ('Present', 'Tardy'))::integer AS present_count
    FROM public.csw_attendance_checkins AS checkin
    JOIN public.csw_attendance_sessions AS session ON session.id = checkin.session_id
    JOIN selected_teams AS team ON team.team_id = session.team_id
    LEFT JOIN public.csw_profiles AS profile
      ON pg_catalog.lower(profile.email) = pg_catalog.lower(checkin.student_email)
    WHERE checkin.status IN ('Present', 'Tardy')
    GROUP BY pg_catalog.lower(checkin.student_email), session.team_id
  ),
  top_attendance AS (
    SELECT
      attendance.name,
      attendance.email,
      attendance.team_id,
      team.team_name,
      team.season,
      attendance.present_count
    FROM attendance_totals AS attendance
    JOIN selected_teams AS team ON team.team_id = attendance.team_id
    ORDER BY attendance.present_count DESC, attendance.name
    LIMIT 10
  ),
  volunteer_totals AS (
    SELECT
      pg_catalog.lower(signup.email) AS email,
      pg_catalog.max(signup.name) AS name,
      signup.team_id,
      pg_catalog.sum(COALESCE(signup.hours, 0)) AS hours
    FROM public.csw_volunteer_signups AS signup
    JOIN selected_teams AS team ON team.team_id = signup.team_id
    WHERE COALESCE(signup.hours, 0) > 0
    GROUP BY pg_catalog.lower(signup.email), signup.team_id
  ),
  top_volunteers AS (
    SELECT
      volunteer.name,
      volunteer.email,
      volunteer.team_id,
      team.team_name,
      team.season,
      volunteer.hours
    FROM volunteer_totals AS volunteer
    JOIN selected_teams AS team ON team.team_id = volunteer.team_id
    ORDER BY volunteer.hours DESC, volunteer.name
    LIMIT 10
  )
  SELECT pg_catalog.jsonb_build_object(
    'season', COALESCE(pg_catalog.btrim(COALESCE(p_season, '')), 'ALL'),
    'winRecords', COALESCE((
      SELECT pg_catalog.jsonb_agg(
        pg_catalog.jsonb_build_object(
          'teamId', record.team_id,
          'teamName', record.team_name,
          'season', record.season,
          'wins', record.wins,
          'losses', record.losses,
          'ties', record.ties,
          'winPct', record.win_pct
        )
        ORDER BY record.wins DESC, record.win_pct DESC, record.team_name
      )
      FROM records AS record
    ), '[]'::jsonb),
    'topScorers', COALESCE((
      SELECT pg_catalog.jsonb_agg(
        pg_catalog.jsonb_build_object(
          'name', scorer.name,
          'teamId', scorer.team_id,
          'teamName', scorer.team_name,
          'season', scorer.season,
          'goals', scorer.goals,
          'points', scorer.points
        )
        ORDER BY scorer.goals DESC, scorer.points DESC, scorer.name
      )
      FROM top_scorers AS scorer
    ), '[]'::jsonb),
    'attendance', COALESCE((
      SELECT pg_catalog.jsonb_agg(
        pg_catalog.jsonb_build_object(
          'name', attendance.name,
          'teamId', attendance.team_id,
          'teamName', attendance.team_name,
          'season', attendance.season,
          'presentCount', attendance.present_count
        )
        ORDER BY attendance.present_count DESC, attendance.name
      )
      FROM top_attendance AS attendance
    ), '[]'::jsonb),
    'volunteerHours', COALESCE((
      SELECT pg_catalog.jsonb_agg(
        pg_catalog.jsonb_build_object(
          'name', volunteer.name,
          'teamId', volunteer.team_id,
          'teamName', volunteer.team_name,
          'season', volunteer.season,
          'hours', volunteer.hours
        )
        ORDER BY volunteer.hours DESC, volunteer.name
      )
      FROM top_volunteers AS volunteer
    ), '[]'::jsonb)
  );
$function$;

REVOKE ALL ON FUNCTION public.get_public_season_leaders(text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.get_public_season_leaders(text) TO anon, authenticated;
