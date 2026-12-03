DO $test$
DECLARE
  protected_table text;
  protected_tables text[] := ARRAY[
    'csw_profiles',
    'csw_chat_channels',
    'csw_chat_messages',
    'csw_chat_reactions',
    'csw_games',
    'csw_practice_attendance',
    'csw_excusals',
    'csw_coach_roster_notes',
    'csw_coach_attendance_notes',
    'csw_forces_state',
    'csw_portal_state',
    '_rls_policy_backup',
    'roster_players',
    'csw_audit_log'
  ];
BEGIN
  FOREACH protected_table IN ARRAY protected_tables
  LOOP
    IF has_table_privilege('anon', 'public.' || protected_table, 'SELECT') THEN
      RAISE EXCEPTION 'Anonymous role still has SELECT on %', protected_table;
    END IF;
  END LOOP;

  IF NOT has_table_privilege('anon', 'public.csw_practices', 'SELECT') THEN
    RAISE EXCEPTION 'Anonymous practice schedule access is missing';
  END IF;
  IF NOT has_table_privilege('anon', 'public.csw_team_program_settings', 'SELECT') THEN
    RAISE EXCEPTION 'Anonymous program settings access is missing';
  END IF;
  IF has_table_privilege('anon', 'public.csw_practices', 'INSERT')
     OR has_table_privilege('anon', 'public.csw_team_program_settings', 'INSERT') THEN
    RAISE EXCEPTION 'Anonymous role can write a public table';
  END IF;

  IF has_function_privilege('anon', 'public.admin_delete_user(uuid)', 'EXECUTE')
     OR has_function_privilege('anon', 'public.admin_get_account_health()', 'EXECUTE')
     OR has_function_privilege('anon', 'public.get_csw_forces_state()', 'EXECUTE') THEN
    RAISE EXCEPTION 'Anonymous role can execute a protected RPC';
  END IF;
  IF NOT has_function_privilege('anon', 'public.get_public_forces_state()', 'EXECUTE')
     OR NOT has_function_privilege('anon', 'public.get_csw_public_games()', 'EXECUTE') THEN
    RAISE EXCEPTION 'A public RPC grant is missing';
  END IF;

  IF NOT EXISTS (
    SELECT 1
    FROM pg_catalog.pg_class AS relation
    JOIN pg_catalog.pg_namespace AS namespace ON namespace.oid = relation.relnamespace
    WHERE namespace.nspname = 'public'
      AND relation.relname = 'csw_chat_messages'
      AND relation.relrowsecurity
  ) THEN
    RAISE EXCEPTION 'Chat message RLS is not enabled';
  END IF;

  IF NOT EXISTS (
    SELECT 1
    FROM pg_catalog.pg_policies
    WHERE schemaname = 'public'
      AND tablename = 'csw_chat_messages'
      AND policyname = 'Chat messages scoped to members'
      AND permissive = 'RESTRICTIVE'
  ) THEN
    RAISE EXCEPTION 'Chat message membership policy is missing';
  END IF;

  IF NOT EXISTS (
    SELECT 1
    FROM pg_catalog.pg_policies
    WHERE schemaname = 'public'
      AND tablename = 'csw_chat_channels'
      AND policyname = 'Chat channels scoped to members'
      AND permissive = 'RESTRICTIVE'
  ) THEN
    RAISE EXCEPTION 'Chat channel membership policy is missing';
  END IF;

  IF NOT EXISTS (
    SELECT 1
    FROM storage.buckets
    WHERE id = 'chat-media' AND public = false
  ) THEN
    RAISE EXCEPTION 'The chat-media bucket is missing or public';
  END IF;

  IF NOT EXISTS (
    SELECT 1
    FROM storage.buckets
    WHERE id = 'team-photos' AND public = true
  ) THEN
    RAISE EXCEPTION 'The team-photos bucket is missing or private';
  END IF;

  IF NOT EXISTS (
    SELECT 1
    FROM pg_catalog.pg_policies
    WHERE schemaname = 'storage'
      AND tablename = 'objects'
      AND policyname = 'Chat media scoped to channel members'
      AND permissive = 'RESTRICTIVE'
  ) THEN
    RAISE EXCEPTION 'Chat media storage policy is missing';
  END IF;
END;
$test$;
