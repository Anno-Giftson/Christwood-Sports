DO $test$
DECLARE
  v_policy_count integer;
BEGIN
  IF to_regclass('public.csw_announcement_acknowledgements') IS NULL THEN
    RAISE EXCEPTION 'Announcement acknowledgement table is missing';
  END IF;

  IF has_table_privilege('anon', 'public.csw_announcement_acknowledgements', 'SELECT')
     OR has_table_privilege('anon', 'public.csw_announcement_acknowledgements', 'INSERT')
     OR has_table_privilege('anon', 'public.csw_announcement_acknowledgements', 'UPDATE') THEN
    RAISE EXCEPTION 'Anonymous role can access announcement acknowledgements';
  END IF;

  IF NOT has_table_privilege('authenticated', 'public.csw_announcement_acknowledgements', 'SELECT') THEN
    RAISE EXCEPTION 'Authenticated acknowledgement SELECT grant is missing';
  END IF;

  IF has_table_privilege('authenticated', 'public.csw_announcement_acknowledgements', 'INSERT')
     OR has_table_privilege('authenticated', 'public.csw_announcement_acknowledgements', 'UPDATE')
     OR has_table_privilege('authenticated', 'public.csw_announcement_acknowledgements', 'DELETE')
     OR has_table_privilege('authenticated', 'public.csw_announcement_acknowledgements', 'TRUNCATE')
     OR has_table_privilege('authenticated', 'public.csw_announcement_acknowledgements', 'REFERENCES')
     OR has_table_privilege('authenticated', 'public.csw_announcement_acknowledgements', 'TRIGGER') THEN
    RAISE EXCEPTION 'Authenticated role retains a direct write or bypass privilege on acknowledgements';
  END IF;

  SELECT count(*) INTO v_policy_count
  FROM pg_catalog.pg_policies
  WHERE schemaname = 'public'
    AND tablename = 'csw_announcement_acknowledgements'
    AND cmd IN ('SELECT', 'INSERT', 'UPDATE');
  IF v_policy_count < 3 THEN
    RAISE EXCEPTION 'Announcement acknowledgement RLS policies are incomplete';
  END IF;

  IF NOT has_function_privilege('authenticated', 'public.acknowledge_csw_announcement(text)', 'EXECUTE')
     OR NOT has_function_privilege('authenticated', 'public.resend_csw_announcement_to_unacknowledged(text,text,text,text,text[],text[])', 'EXECUTE') THEN
    RAISE EXCEPTION 'Authenticated acknowledgement RPC grants are missing';
  END IF;

  IF has_function_privilege('anon', 'public.acknowledge_csw_announcement(text)', 'EXECUTE')
     OR has_function_privilege('anon', 'public.resend_csw_announcement_to_unacknowledged(text,text,text,text,text[],text[])', 'EXECUTE') THEN
    RAISE EXCEPTION 'Anonymous role can execute acknowledgement RPCs';
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_catalog.pg_proc
    WHERE oid = 'public.acknowledge_csw_announcement(text)'::regprocedure
      AND prosecdef = true
  ) OR NOT EXISTS (
    SELECT 1 FROM pg_catalog.pg_proc
    WHERE oid = 'public.resend_csw_announcement_to_unacknowledged(text,text,text,text,text[],text[])'::regprocedure
      AND prosecdef = true
  ) THEN
    RAISE EXCEPTION 'Acknowledgement RPCs must be security definer functions';
  END IF;

  IF position('csw_parent_profiles' IN pg_get_functiondef('public.resend_csw_announcement_to_unacknowledged(text,text,text,text,text[],text[])'::regprocedure)) = 0 THEN
    RAISE EXCEPTION 'Announcement reminders must include parent profiles';
  END IF;
END
$test$;
