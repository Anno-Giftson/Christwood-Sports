DO $test$
DECLARE
  v_public_state jsonb;
BEGIN
  IF has_table_privilege('anon', 'public.roster_players', 'SELECT') THEN
    RAISE EXCEPTION 'Anonymous role still has direct roster SELECT';
  END IF;
  IF NOT has_table_privilege('authenticated', 'public.roster_players', 'SELECT')
     OR NOT EXISTS (
       SELECT 1
       FROM pg_catalog.pg_policies
       WHERE schemaname = 'public'
         AND tablename = 'roster_players'
         AND policyname = 'Assigned staff or student reads own roster row'
         AND cmd = 'SELECT'
         AND pg_catalog.strpos(COALESCE(qual, ''), 'student_user_id') > 0
     ) THEN
    RAISE EXCEPTION 'Private roster access policy is missing or incomplete';
  END IF;
  IF EXISTS (
    SELECT 1
    FROM pg_catalog.pg_policies
    WHERE schemaname = 'public'
      AND tablename = 'roster_players'
      AND cmd = 'SELECT'
      AND policyname <> 'Assigned staff or student reads own roster row'
  ) THEN
    RAISE EXCEPTION 'An unexpected roster SELECT policy may bypass the private access rule';
  END IF;

  IF EXISTS (
    SELECT 1
    FROM pg_catalog.pg_class AS c
    JOIN pg_catalog.pg_namespace AS n ON n.oid = c.relnamespace
    WHERE n.nspname = 'public'
      AND c.relkind IN ('r', 'p')
      AND (
        pg_catalog.has_table_privilege('anon', c.oid, 'TRUNCATE')
        OR pg_catalog.has_table_privilege('authenticated', c.oid, 'TRUNCATE')
      )
  ) THEN
    RAISE EXCEPTION 'Client role retains a TRUNCATE privilege';
  END IF;

  IF has_function_privilege('anon', 'public.get_public_forces_state_with_rosters()', 'EXECUTE') THEN
    RAISE EXCEPTION 'Anonymous role can execute the unfiltered public-state function';
  END IF;
  IF NOT has_function_privilege('anon', 'public.get_public_forces_state()', 'EXECUTE')
     OR NOT has_function_privilege('authenticated', 'public.get_csw_forces_state()', 'EXECUTE') THEN
    RAISE EXCEPTION 'Sanitized state RPCs are missing their intended grants';
  END IF;

  v_public_state := public.get_public_forces_state();
  IF (
    SELECT count(*)
    FROM pg_catalog.jsonb_array_elements(COALESCE(v_public_state -> 'teams', '[]'::jsonb)) AS team(value)
    WHERE team.value ->> 'id' IN (
      'fall-flag-g', 'fall-band', 'fall-crew', 'win-dance', 'win-wrest-g', 'spr-crew'
    )
  ) <> 6 THEN
    RAISE EXCEPTION 'The six verified missing programs were not all seeded';
  END IF;

  IF EXISTS (
    SELECT 1
    FROM pg_catalog.jsonb_array_elements(COALESCE(v_public_state -> 'teams', '[]'::jsonb)) AS team(value)
    WHERE pg_catalog.jsonb_array_length(COALESCE(team.value -> 'roster', '[]'::jsonb)) > 0
  ) THEN
    RAISE EXCEPTION 'Public state still includes active roster rows';
  END IF;

  IF EXISTS (
    SELECT 1
    FROM pg_catalog.jsonb_array_elements(COALESCE(v_public_state -> 'archivedSports', '[]'::jsonb)) AS archive(value)
    CROSS JOIN LATERAL pg_catalog.jsonb_array_elements(COALESCE(archive.value -> 'teams', '[]'::jsonb)) AS team(value)
    WHERE pg_catalog.jsonb_array_length(COALESCE(team.value -> 'roster', '[]'::jsonb)) > 0
  ) THEN
    RAISE EXCEPTION 'Public state still includes archived roster rows';
  END IF;

  IF has_table_privilege('anon', 'public.csw_team_program_settings', 'INSERT')
     OR NOT has_table_privilege('anon', 'public.csw_team_program_settings', 'SELECT') THEN
    RAISE EXCEPTION 'Public program settings grants are not least-privilege';
  END IF;

  IF NOT EXISTS (
    SELECT 1
    FROM pg_catalog.pg_policies
    WHERE schemaname = 'public'
      AND tablename = 'csw_team_program_settings'
      AND policyname = 'Assigned staff manage program information'
      AND cmd = 'ALL'
      AND pg_catalog.strpos(COALESCE(with_check, ''), 'can_manage_staff_student_notes') > 0
  ) THEN
    RAISE EXCEPTION 'Program settings are missing the assigned-team write policy';
  END IF;
END;
$test$;
