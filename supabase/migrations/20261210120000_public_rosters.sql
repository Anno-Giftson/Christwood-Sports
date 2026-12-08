-- Public team pages should show the posted roster. The public projection
-- already reduces each athlete to name, grade, number, and position, so keep
-- that safe projection instead of replacing every roster with an empty array.
CREATE OR REPLACE FUNCTION public.get_public_forces_state()
RETURNS jsonb
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $function$
  SELECT public.csw_add_form_limits(
    public.csw_add_official_links(
      public.csw_add_public_extras(
        public.csw_add_announcement_pins(
          public.get_public_forces_state_with_rosters()
        )
      )
    )
  );
$function$;

REVOKE ALL ON FUNCTION public.get_public_forces_state()
FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.get_public_forces_state() TO anon, authenticated;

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
  v_payload := public.csw_add_form_limits(public.get_csw_forces_state_with_rosters());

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
    RETURN v_payload;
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

  RETURN v_payload || pg_catalog.jsonb_build_object('privateGames', v_private_games);
END;
$function$;

REVOKE ALL ON FUNCTION public.get_csw_forces_state()
FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.get_csw_forces_state() TO authenticated;

NOTIFY pgrst, 'reload schema';
