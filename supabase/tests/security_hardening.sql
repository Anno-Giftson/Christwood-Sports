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
    IF to_regclass('public.' || protected_table) IS NOT NULL
       AND has_table_privilege('anon', 'public.' || protected_table, 'SELECT') THEN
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

  IF to_regprocedure('public.admin_delete_user(uuid)') IS NOT NULL
     AND has_function_privilege('anon', 'public.admin_delete_user(uuid)', 'EXECUTE') THEN
    RAISE EXCEPTION 'Anonymous role can execute admin_delete_user';
  END IF;
  IF to_regprocedure('public.admin_get_account_health()') IS NOT NULL
     AND has_function_privilege('anon', 'public.admin_get_account_health()', 'EXECUTE') THEN
    RAISE EXCEPTION 'Anonymous role can execute admin_get_account_health';
  END IF;
  IF to_regprocedure('public.get_csw_forces_state()') IS NOT NULL
     AND has_function_privilege('anon', 'public.get_csw_forces_state()', 'EXECUTE') THEN
    RAISE EXCEPTION 'Anonymous role can execute get_csw_forces_state';
  END IF;
  IF to_regprocedure('public.update_updated_at_column()') IS NOT NULL
     AND has_function_privilege('anon', 'public.update_updated_at_column()', 'EXECUTE') THEN
    RAISE EXCEPTION 'Anonymous role can execute update_updated_at_column';
  END IF;
  IF to_regprocedure('public.admin_cleanup_old_chat_media(integer)') IS NOT NULL
     AND has_function_privilege('anon', 'public.admin_cleanup_old_chat_media(integer)', 'EXECUTE') THEN
    RAISE EXCEPTION 'Anonymous role can execute admin_cleanup_old_chat_media';
  END IF;
  IF to_regprocedure('public.admin_archive_graduated_students()') IS NOT NULL
     AND has_function_privilege('anon', 'public.admin_archive_graduated_students()', 'EXECUTE') THEN
    RAISE EXCEPTION 'Anonymous role can execute admin_archive_graduated_students';
  END IF;
  IF to_regprocedure('public.admin_delete_students_by_status(text)') IS NOT NULL
     AND has_function_privilege('anon', 'public.admin_delete_students_by_status(text)', 'EXECUTE') THEN
    RAISE EXCEPTION 'Anonymous role can execute admin_delete_students_by_status';
  END IF;
  IF to_regprocedure('public.admin_delete_students_by_grade(text)') IS NOT NULL
     AND has_function_privilege('anon', 'public.admin_delete_students_by_grade(text)', 'EXECUTE') THEN
    RAISE EXCEPTION 'Anonymous role can execute admin_delete_students_by_grade';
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
    SELECT 1 FROM pg_catalog.pg_policies
    WHERE schemaname = 'public' AND tablename = 'csw_chat_channels'
      AND cmd = 'SELECT' AND qual ILIKE '%can_access_csw_chat_channel%'
  ) THEN
    RAISE EXCEPTION 'Chat channel membership policy is missing';
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM pg_catalog.pg_policies
    WHERE schemaname = 'public' AND tablename = 'csw_chat_messages'
      AND cmd = 'SELECT' AND qual ILIKE '%can_access_csw_chat_channel%'
  ) THEN
    RAISE EXCEPTION 'Chat message membership policy is missing';
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM pg_catalog.pg_policies
    WHERE schemaname = 'public' AND tablename = 'csw_chat_reactions'
      AND cmd = 'SELECT' AND qual ILIKE '%can_access_csw_chat_channel%'
  ) THEN
    RAISE EXCEPTION 'Chat reaction membership policy is missing';
  END IF;

  IF EXISTS (
    SELECT 1 FROM pg_catalog.pg_policies
    WHERE (schemaname = 'public' AND policyname IN (
             'Authenticated chat channels',
             'Authenticated chat messages',
             'Authenticated chat reactions'
           ))
       OR (schemaname = 'storage' AND policyname = 'Authenticated chat media access')
  ) THEN
    RAISE EXCEPTION 'A blanket chat policy is present';
  END IF;

  IF to_regprocedure('public.can_access_csw_chat_channel(text,text)') IS NULL
     OR to_regprocedure('public.can_send_csw_chat_channel(text,text)') IS NULL
     OR to_regprocedure('public.can_access_csw_chat_media_channel(text)') IS NULL
     OR to_regprocedure('public.can_send_csw_chat_media_channel(text)') IS NULL THEN
    RAISE EXCEPTION 'A chat RLS helper function is missing';
  END IF;

  IF has_function_privilege('anon', 'public.can_access_csw_chat_channel(text,text)', 'EXECUTE')
     OR has_function_privilege('anon', 'public.can_send_csw_chat_channel(text,text)', 'EXECUTE')
     OR has_function_privilege('anon', 'public.can_access_csw_chat_media_channel(text)', 'EXECUTE')
     OR has_function_privilege('anon', 'public.can_send_csw_chat_media_channel(text)', 'EXECUTE') THEN
    RAISE EXCEPTION 'Anonymous role can execute a chat RLS helper';
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM storage.buckets
    WHERE id = 'chat-media' AND public = false
  ) THEN
    RAISE EXCEPTION 'The chat-media bucket is missing or public';
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM storage.buckets
    WHERE id = 'team-photos' AND public = true
  ) THEN
    RAISE EXCEPTION 'The team-photos bucket is missing or private';
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_catalog.pg_policies
    WHERE schemaname = 'storage' AND tablename = 'objects'
      AND cmd = 'SELECT' AND qual ILIKE '%chat-media%'
      AND qual ILIKE '%can_access_csw_chat_media_channel%'
  ) THEN
    RAISE EXCEPTION 'The private chat-media read policy is missing';
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM pg_catalog.pg_policies
    WHERE schemaname = 'storage' AND tablename = 'objects'
      AND cmd = 'INSERT' AND with_check ILIKE '%chat-media%'
      AND with_check ILIKE '%can_send_csw_chat_media_channel%'
  ) THEN
    RAISE EXCEPTION 'The private chat-media upload policy is missing';
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM pg_catalog.pg_policies
    WHERE schemaname = 'storage' AND tablename = 'objects'
      AND cmd = 'DELETE' AND qual ILIKE '%chat-media%'
      AND qual ILIKE '%can_access_csw_chat_media_channel%'
  ) THEN
    RAISE EXCEPTION 'The membership-scoped private chat-media delete policy is missing';
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM pg_catalog.pg_policies
    WHERE schemaname = 'storage' AND tablename = 'objects'
      AND cmd = 'DELETE' AND qual ILIKE '%chat-media%'
      AND qual ILIKE '%is_csw_ad_user%'
  ) THEN
    RAISE EXCEPTION 'The AD chat-media cleanup delete policy is missing';
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM pg_catalog.pg_policies
    WHERE schemaname = 'storage' AND tablename = 'objects'
      AND cmd = 'SELECT' AND qual ILIKE '%chat-media%'
      AND qual ILIKE '%is_csw_ad_user%'
  ) THEN
    RAISE EXCEPTION 'The AD chat-media cleanup read policy is missing';
  END IF;

  IF to_regprocedure('public.admin_cleanup_old_chat_media(integer)') IS NOT NULL
     AND has_function_privilege('anon', 'public.admin_cleanup_old_chat_media(integer)', 'EXECUTE') THEN
    RAISE EXCEPTION 'Anonymous users can execute admin_cleanup_old_chat_media';
  END IF;
  IF to_regprocedure('public.admin_cleanup_old_chat_media(integer)') IS NOT NULL
     AND NOT has_function_privilege('authenticated', 'public.admin_cleanup_old_chat_media(integer)', 'EXECUTE') THEN
    RAISE EXCEPTION 'Authenticated users cannot execute admin_cleanup_old_chat_media';
  END IF;
END;
$test$;
