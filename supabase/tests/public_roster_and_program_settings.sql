DO $test$
DECLARE
  v_public_state jsonb;
  v_allowed_roster_keys text[] := ARRAY['name', 'grade', 'number', 'position', 'title'];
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
      'fall-fb-b', 'fall-fb-g',
      'win-bball-b', 'win-bball-g',
      'win-vb-b', 'win-vb-g',
      'win-arch-b', 'win-arch-g',
      'spr-ath-b', 'spr-ath-g'
    )
  ) <> 10 THEN
    RAISE EXCEPTION 'The seeded athletics programs were not all present';
  END IF;

  IF EXISTS (
    SELECT 1
    FROM pg_catalog.jsonb_array_elements(COALESCE(v_public_state -> 'teams', '[]'::jsonb)) AS team(value)
    CROSS JOIN LATERAL pg_catalog.jsonb_array_elements(COALESCE(team.value -> 'roster', '[]'::jsonb)) AS player(value)
    CROSS JOIN LATERAL pg_catalog.jsonb_object_keys(player.value) AS key(value)
    WHERE key.value <> ALL (v_allowed_roster_keys)
  ) THEN
    RAISE EXCEPTION 'Public state exposes an unsafe active roster field';
  END IF;

  IF EXISTS (
    SELECT 1
    FROM pg_catalog.jsonb_array_elements(COALESCE(v_public_state -> 'archivedSports', '[]'::jsonb)) AS archive(value)
    CROSS JOIN LATERAL pg_catalog.jsonb_array_elements(COALESCE(archive.value -> 'teams', '[]'::jsonb)) AS team(value)
    CROSS JOIN LATERAL pg_catalog.jsonb_array_elements(COALESCE(team.value -> 'roster', '[]'::jsonb)) AS player(value)
    CROSS JOIN LATERAL pg_catalog.jsonb_object_keys(player.value) AS key(value)
    WHERE key.value <> ALL (v_allowed_roster_keys)
  ) THEN
    RAISE EXCEPTION 'Public state exposes an unsafe archived roster field';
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

DO $test$
BEGIN
  IF has_table_privilege('anon', 'public.csw_practices', 'SELECT')
     IS NOT TRUE
     OR has_table_privilege('anon', 'public.csw_practice_attendance', 'SELECT') THEN
    RAISE EXCEPTION 'Practice schedule visibility or attendance privacy grants are incorrect';
  END IF;

  IF NOT EXISTS (
    SELECT 1
    FROM pg_catalog.pg_class AS relation
    JOIN pg_catalog.pg_namespace AS namespace ON namespace.oid = relation.relnamespace
    WHERE namespace.nspname = 'public'
      AND relation.relname = 'csw_practice_attendance'
      AND relation.relrowsecurity
      AND relation.relforcerowsecurity
  ) OR NOT EXISTS (
    SELECT 1
    FROM pg_catalog.pg_policies
    WHERE schemaname = 'public'
      AND tablename = 'csw_practice_attendance'
      AND policyname = 'Assigned staff manage practice attendance'
      AND cmd = 'ALL'
      AND pg_catalog.strpos(COALESCE(with_check, ''), 'can_manage_staff_student_notes') > 0
  ) THEN
    RAISE EXCEPTION 'Practice attendance is missing forced RLS or assigned-team write policy';
  END IF;

  IF has_table_privilege('anon', 'public.csw_audit_log', 'SELECT')
     OR has_table_privilege('authenticated', 'public.csw_audit_log', 'INSERT')
     OR NOT EXISTS (
       SELECT 1
       FROM pg_catalog.pg_policies
       WHERE schemaname = 'public'
         AND tablename = 'csw_audit_log'
         AND policyname = 'ADs read audit log'
         AND cmd = 'SELECT'
         AND pg_catalog.strpos(COALESCE(qual, ''), 'is_csw_ad') > 0
     ) THEN
    RAISE EXCEPTION 'Audit log access is not restricted to AD readers';
  END IF;

  IF (
    SELECT count(*)
    FROM pg_catalog.pg_trigger AS trg
    JOIN pg_catalog.pg_class AS relation ON relation.oid = trg.tgrelid
    JOIN pg_catalog.pg_namespace AS namespace ON namespace.oid = relation.relnamespace
    WHERE namespace.nspname = 'public'
      AND trg.tgname IN (
        'audit_csw_profiles',
        'audit_roster_players',
        'audit_csw_games',
        'audit_csw_practices',
        'audit_csw_practice_attendance',
        'audit_csw_forces_state'
      )
      AND NOT trg.tgisinternal
  ) <> 6 THEN
    RAISE EXCEPTION 'One or more required audit triggers are missing';
  END IF;
END;
$test$;

DO $test$
DECLARE
  v_projection jsonb;
BEGIN
  IF has_table_privilege('anon', 'public.csw_games', 'SELECT') THEN
    RAISE EXCEPTION 'Anonymous role still has direct schedule table access';
  END IF;
  IF has_column_privilege('authenticated', 'public.csw_games', 'bus_time', 'SELECT')
     OR has_column_privilege('authenticated', 'public.csw_games', 'bus_num', 'SELECT') THEN
    RAISE EXCEPTION 'Authenticated clients can directly select private travel columns';
  END IF;
  IF EXISTS (
    SELECT 1
    FROM information_schema.columns
    WHERE table_schema = 'public'
      AND table_name = 'csw_games'
      AND column_name NOT IN (
        'id',
        'team_id',
        'opponent',
        'game_date',
        'game_time',
        'home_away',
        'location',
        'status',
        'score_us',
        'score_them'
      )
      AND has_column_privilege('authenticated', 'public.csw_games', column_name, 'SELECT')
  ) THEN
    RAISE EXCEPTION 'Authenticated clients can directly select an unapproved game column';
  END IF;
  IF NOT has_column_privilege('authenticated', 'public.csw_games', 'opponent', 'SELECT') THEN
    RAISE EXCEPTION 'Authenticated clients cannot select safe schedule fields needed by inserts';
  END IF;
  IF NOT has_function_privilege('anon', 'public.get_csw_public_games()', 'EXECUTE')
     OR NOT has_function_privilege('authenticated', 'public.get_csw_public_games()', 'EXECUTE')
     OR has_function_privilege('anon', 'public.get_csw_private_game_travel()', 'EXECUTE')
     OR NOT has_function_privilege('authenticated', 'public.get_csw_private_game_travel()', 'EXECUTE') THEN
    RAISE EXCEPTION 'Public or team-scoped schedule RPC grants are incorrect';
  END IF;
  IF EXISTS (
    SELECT 1
    FROM pg_catalog.jsonb_array_elements(public.get_csw_public_games()) AS game(value)
    WHERE game.value ? 'busTime' OR game.value ? 'busNum'
  ) THEN
    RAISE EXCEPTION 'Public game RPC still includes private travel details';
  END IF;

  v_projection := public.csw_strip_rosters_from_public_state(
    '{
      "teams":[{"id":"team-a","roster":[{"name":"Private Student"}]}],
      "games":[{"id":"g1","busTime":"3:00 PM","busNum":"Bus 1"}],
      "archivedSports":[{
        "teams":[{"id":"team-a","roster":[{"name":"Archived Student"}]}],
        "games":[{"id":"g2","busTime":"3:30 PM","busNum":"Bus 2"}]
      }]
    }'::jsonb
  );

  IF EXISTS (
    SELECT 1
    FROM pg_catalog.jsonb_array_elements(v_projection -> 'games') AS game(value)
    WHERE game.value ? 'busTime' OR game.value ? 'busNum'
  ) OR EXISTS (
    SELECT 1
    FROM pg_catalog.jsonb_array_elements(v_projection -> 'archivedSports') AS archive(value)
    CROSS JOIN LATERAL pg_catalog.jsonb_array_elements(archive.value -> 'games') AS game(value)
    WHERE game.value ? 'busTime' OR game.value ? 'busNum'
  ) THEN
    RAISE EXCEPTION 'Public projection still includes private travel details';
  END IF;
END;
$test$;

DO $test$
BEGIN
  IF public.csw_strip_roster_list(
    '[{"id":"team-a","rosterGroups":[{"id":"g1","name":"Varsity"}],"roster":[{"email":"student@example.test","groupId":"g1"}]}]'::jsonb
  ) <> '[{"id":"team-a","roster":[]}]'::jsonb THEN
    RAISE EXCEPTION 'Public roster stripping does not remove private roster tabs';
  END IF;

  IF EXISTS (
    SELECT 1
    FROM pg_catalog.jsonb_array_elements(COALESCE(public.get_public_forces_state() -> 'teams', '[]'::jsonb)) AS team(value)
    WHERE team.value ? 'rosterGroups'
  ) THEN
    RAISE EXCEPTION 'Public state still includes roster tabs';
  END IF;

  IF pg_catalog.strpos(
    pg_catalog.pg_get_functiondef('public.get_csw_forces_state_with_rosters()'::regprocedure),
    'rosterGroups'
  ) = 0 THEN
    RAISE EXCEPTION 'Coach state projection does not include roster tabs';
  END IF;
END;
$test$;

DO $test$
DECLARE
  v_def text := pg_catalog.pg_get_functiondef('public.save_csw_team_roster(text,jsonb,jsonb,bigint)'::regprocedure);
BEGIN
  IF has_function_privilege('anon', 'public.save_csw_team_roster(text,jsonb,jsonb,bigint)', 'EXECUTE')
     OR NOT has_function_privilege('authenticated', 'public.save_csw_team_roster(text,jsonb,jsonb,bigint)', 'EXECUTE') THEN
    RAISE EXCEPTION 'Team roster save function has unexpected privileges';
  END IF;
  IF pg_catalog.strpos(v_def, 'can_manage_staff_student_notes(p_team_id)') = 0 THEN
    RAISE EXCEPTION 'Team roster save function does not check team authorization';
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM pg_catalog.pg_trigger
    WHERE tgrelid = 'public.csw_forces_state'::regclass AND tgname = 'bump_csw_roster_versions'
  ) THEN
    RAISE EXCEPTION 'Roster version trigger is missing';
  END IF;
END;
$test$;
