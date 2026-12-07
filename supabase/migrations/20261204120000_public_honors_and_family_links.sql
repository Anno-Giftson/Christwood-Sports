-- Publishes AD-managed honors and the ticket/booster/spirit-wear links to the public,
-- student and coach projections. The admin projection already returns the full payload.
CREATE OR REPLACE FUNCTION public.csw_add_public_extras(p_payload jsonb)
RETURNS jsonb
LANGUAGE sql
STABLE
SET search_path TO ''
AS $function$
  SELECT CASE
    WHEN pg_catalog.jsonb_typeof(p_payload) <> 'object' THEN p_payload
    ELSE p_payload || pg_catalog.jsonb_build_object(
      'honors', COALESCE((
        SELECT pg_catalog.jsonb_agg(
          pg_catalog.jsonb_build_object(
            'id', honor.value -> 'id',
            'teamId', honor.value -> 'teamId',
            'type', honor.value -> 'type',
            'title', honor.value -> 'title',
            'athlete', honor.value -> 'athlete',
            'year', honor.value -> 'year',
            'detail', honor.value -> 'detail'
          )
        )
        FROM public.csw_forces_state AS state_row
        CROSS JOIN LATERAL pg_catalog.jsonb_array_elements(
          CASE
            WHEN pg_catalog.jsonb_typeof(state_row.payload -> 'honors') = 'array'
              THEN state_row.payload -> 'honors'
            ELSE '[]'::jsonb
          END
        ) AS honor(value)
        WHERE state_row.id = 'primary'
          AND pg_catalog.jsonb_typeof(honor.value) = 'object'
      ), '[]'::jsonb),
      'familyResources', COALESCE(
        CASE WHEN pg_catalog.jsonb_typeof(p_payload -> 'familyResources') = 'object'
          THEN p_payload -> 'familyResources' END,
        '{}'::jsonb
      ) || COALESCE((
        SELECT pg_catalog.jsonb_strip_nulls(pg_catalog.jsonb_build_object(
          'ticketsUrl', state_row.payload #> '{familyResources,ticketsUrl}',
          'boosterUrl', state_row.payload #> '{familyResources,boosterUrl}',
          'spiritWearUrl', state_row.payload #> '{familyResources,spiritWearUrl}'
        ))
        FROM public.csw_forces_state AS state_row
        WHERE state_row.id = 'primary'
      ), '{}'::jsonb)
    )
  END;
$function$;

REVOKE ALL ON FUNCTION public.csw_add_public_extras(jsonb) FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION public.get_public_forces_state()
 RETURNS jsonb
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  SELECT public.csw_add_public_extras(
    public.csw_strip_rosters_from_public_state(
      public.get_public_forces_state_with_rosters()
    )
  );
$function$;

CREATE OR REPLACE FUNCTION public.get_csw_forces_state()
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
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
    RETURN public.csw_add_public_extras(public.csw_strip_rosters_from_public_state(v_payload));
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

  RETURN public.csw_add_public_extras(public.csw_strip_rosters_from_public_state(v_payload))
    || pg_catalog.jsonb_build_object('privateGames', v_private_games);
END;
$function$;
