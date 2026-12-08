-- Game schedule and score pushes should reach parents as well as staff and
-- athletes. Team chat keeps its own recipient list so parents do not receive
-- internal chat messages.

CREATE OR REPLACE FUNCTION public.csw_game_push_recipients(p_team_id text)
RETURNS text[]
LANGUAGE sql
STABLE SECURITY DEFINER
SET search_path TO ''
AS $function$
  SELECT COALESCE(pg_catalog.array_agg(DISTINCT pg_catalog.lower(candidate.email)), ARRAY[]::text[])
  FROM (
    SELECT profile.email
    FROM public.csw_profiles AS profile
    WHERE profile.role = 'AD'
      OR (
        profile.role = 'COACH'
        AND (
          profile.team_id = p_team_id
          OR p_team_id = ANY(COALESCE(profile.assigned_team_ids, ARRAY[]::text[]))
        )
      )
    UNION ALL
    SELECT roster.value ->> 'email'
    FROM public.csw_forces_state AS state_row
    CROSS JOIN LATERAL pg_catalog.jsonb_array_elements(
      CASE
        WHEN pg_catalog.jsonb_typeof(state_row.payload -> 'teams') = 'array'
          THEN state_row.payload -> 'teams'
        ELSE '[]'::jsonb
      END
    ) AS team(value)
    CROSS JOIN LATERAL pg_catalog.jsonb_array_elements(
      CASE
        WHEN pg_catalog.jsonb_typeof(team.value -> 'roster') = 'array'
          THEN team.value -> 'roster'
        ELSE '[]'::jsonb
      END
    ) AS roster(value)
    WHERE state_row.id = 'primary'
      AND team.value ->> 'id' = p_team_id
    UNION ALL
    SELECT parent.email
    FROM public.csw_parent_links AS link
    JOIN public.csw_parent_profiles AS parent ON parent.id = link.parent_id
    WHERE EXISTS (
      SELECT 1
      FROM public.csw_forces_state AS state_row
      CROSS JOIN LATERAL pg_catalog.jsonb_array_elements(
        CASE
          WHEN pg_catalog.jsonb_typeof(state_row.payload -> 'teams') = 'array'
            THEN state_row.payload -> 'teams'
          ELSE '[]'::jsonb
        END
      ) AS team(value)
      CROSS JOIN LATERAL pg_catalog.jsonb_array_elements(
        CASE
          WHEN pg_catalog.jsonb_typeof(team.value -> 'roster') = 'array'
            THEN team.value -> 'roster'
          ELSE '[]'::jsonb
        END
      ) AS roster(value)
      WHERE state_row.id = 'primary'
        AND team.value ->> 'id' = p_team_id
        AND pg_catalog.lower(roster.value ->> 'email') = pg_catalog.lower(link.student_email)
    )
  ) AS candidate
  WHERE candidate.email IS NOT NULL
    AND candidate.email <> '';
$function$;

REVOKE ALL ON FUNCTION public.csw_game_push_recipients(text)
FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.csw_game_push_recipients(text) TO service_role;

NOTIFY pgrst, 'reload schema';
