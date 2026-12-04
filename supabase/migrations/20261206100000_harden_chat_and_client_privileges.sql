-- Defense-in-depth hardening for the browser roles.
--
-- 1. The anonymous role may read only the two intentionally public tables.
-- 2. The anonymous role may execute only the two intentionally public RPCs.
-- 3. The chat-media bucket is private; team-photos stays public.
-- 4. The base school schema owns the chat RLS model. This migration verifies the
--    helper functions and restrictive policies exist, but it does not create
--    permissive policies. Permissive policies are OR'ed together, so adding
--    one here would weaken the base membership rules.
--
-- Run in staging first. The migration is idempotent.

DO $revoke_anon_tables$
DECLARE
  relation record;
  public_tables text[] := ARRAY['csw_practices', 'csw_team_program_settings'];
BEGIN
  FOR relation IN
    SELECT namespace.nspname, class.relname
    FROM pg_catalog.pg_class AS class
    JOIN pg_catalog.pg_namespace AS namespace ON namespace.oid = class.relnamespace
    WHERE namespace.nspname = 'public'
      AND class.relkind IN ('r', 'p', 'v', 'm', 'f')
      AND class.relname <> ALL (public_tables)
      AND NOT EXISTS (
        SELECT 1
        FROM pg_catalog.pg_depend AS dependency
        WHERE dependency.classid = 'pg_catalog.pg_class'::pg_catalog.regclass
          AND dependency.objid = class.oid
          AND dependency.deptype = 'e'
      )
  LOOP
    EXECUTE format('REVOKE ALL ON TABLE %I.%I FROM anon', relation.nspname, relation.relname);
  END LOOP;
END;
$revoke_anon_tables$;

GRANT SELECT ON TABLE public.csw_practices, public.csw_team_program_settings TO anon;
REVOKE INSERT, UPDATE, DELETE, TRUNCATE, REFERENCES, TRIGGER
ON TABLE public.csw_practices, public.csw_team_program_settings FROM anon;

DO $revoke_anon_functions$
DECLARE
  routine record;
  public_functions text[] := ARRAY['get_public_forces_state', 'get_csw_public_games'];
BEGIN
  FOR routine IN
    SELECT namespace.nspname, proc.proname, pg_catalog.pg_get_function_identity_arguments(proc.oid) AS args
    FROM pg_catalog.pg_proc AS proc
    JOIN pg_catalog.pg_namespace AS namespace ON namespace.oid = proc.pronamespace
    WHERE namespace.nspname = 'public'
      AND proc.prokind = 'f'
      AND proc.proname <> ALL (public_functions)
      AND NOT EXISTS (
        SELECT 1
        FROM pg_catalog.pg_depend AS dependency
        WHERE dependency.classid = 'pg_catalog.pg_proc'::pg_catalog.regclass
          AND dependency.objid = proc.oid
          AND dependency.deptype = 'e'
      )
  LOOP
    EXECUTE format('REVOKE ALL ON FUNCTION %I.%I(%s) FROM anon', routine.nspname, routine.proname, routine.args);
  END LOOP;
END;
$revoke_anon_functions$;

DO $revoke_trigger_helper$
BEGIN
  IF to_regprocedure('public.update_updated_at_column()') IS NOT NULL THEN
    EXECUTE 'REVOKE ALL ON FUNCTION public.update_updated_at_column() FROM PUBLIC, anon';
  END IF;
END;
$revoke_trigger_helper$;

DO $verify_chat_rls$
BEGIN
  IF to_regclass('public.csw_chat_channels') IS NULL
     OR to_regclass('public.csw_chat_messages') IS NULL
     OR to_regclass('public.csw_chat_reactions') IS NULL THEN
    RAISE EXCEPTION 'The chat tables are missing; apply the base school schema before this migration';
  END IF;

  IF to_regprocedure('public.can_access_csw_chat_channel(text,text)') IS NULL
     OR to_regprocedure('public.can_send_csw_chat_channel(text,text)') IS NULL
     OR to_regprocedure('public.can_access_csw_chat_media_channel(text)') IS NULL
     OR to_regprocedure('public.can_send_csw_chat_media_channel(text)') IS NULL THEN
    RAISE EXCEPTION 'The chat RLS helper functions are missing; apply the base school schema before this migration';
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_catalog.pg_policies
    WHERE schemaname = 'public' AND tablename = 'csw_chat_channels'
      AND cmd = 'SELECT' AND qual ILIKE '%can_access_csw_chat_channel%'
  ) OR NOT EXISTS (
    SELECT 1 FROM pg_catalog.pg_policies
    WHERE schemaname = 'public' AND tablename = 'csw_chat_messages'
      AND cmd = 'SELECT' AND qual ILIKE '%can_access_csw_chat_channel%'
  ) OR NOT EXISTS (
    SELECT 1 FROM pg_catalog.pg_policies
    WHERE schemaname = 'public' AND tablename = 'csw_chat_reactions'
      AND cmd = 'SELECT' AND qual ILIKE '%can_access_csw_chat_channel%'
  ) THEN
    RAISE EXCEPTION 'The chat membership policies are missing; apply the base school schema before this migration';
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
    RAISE EXCEPTION 'A blanket chat policy is present; remove it before applying this migration';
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
END;
$verify_chat_rls$;
