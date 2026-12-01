BEGIN;

DO $test$
BEGIN
  IF has_function_privilege('anon', 'public.admin_get_account_health()', 'EXECUTE') THEN
    RAISE EXCEPTION 'Anonymous users must not execute the account-health function';
  END IF;
  IF NOT has_function_privilege('authenticated', 'public.admin_get_account_health()', 'EXECUTE') THEN
    RAISE EXCEPTION 'Authenticated users need function-level access for AD authorization checks';
  END IF;
  IF has_table_privilege('anon', 'public.csw_schedule_alert_subscriptions', 'SELECT') OR
     has_table_privilege('authenticated', 'public.csw_schedule_alert_subscriptions', 'SELECT') THEN
    RAISE EXCEPTION 'Schedule subscriber data must not be readable by browser roles';
  END IF;
  IF has_table_privilege('anon', 'public.csw_schedule_alert_tokens', 'SELECT') OR
     has_table_privilege('authenticated', 'public.csw_schedule_alert_tokens', 'SELECT') THEN
    RAISE EXCEPTION 'Schedule alert tokens must not be readable by browser roles';
  END IF;
  IF has_function_privilege(
    'authenticated',
    'public.consume_csw_schedule_alert_rate_limit(text,integer,integer)',
    'EXECUTE'
  ) THEN
    RAISE EXCEPTION 'Browser roles must not control schedule-alert rate limits';
  END IF;
  IF NOT has_function_privilege(
    'service_role',
    'public.consume_csw_schedule_alert_rate_limit(text,integer,integer)',
    'EXECUTE'
  ) THEN
    RAISE EXCEPTION 'The schedule-alert function service role needs rate-limit access';
  END IF;
END;
$test$;

ROLLBACK;
