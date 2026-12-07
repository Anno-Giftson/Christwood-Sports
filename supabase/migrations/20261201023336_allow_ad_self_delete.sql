CREATE OR REPLACE FUNCTION public.admin_delete_user(target_id uuid)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'auth', 'pg_temp'
AS $function$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM public.csw_profiles WHERE id = auth.uid() AND role = 'AD'
  ) THEN
    RAISE EXCEPTION 'Only AD can delete users';
  END IF;

  PERFORM pg_advisory_xact_lock(746382910);

  IF EXISTS (
    SELECT 1 FROM public.csw_profiles WHERE id = target_id AND role = 'AD'
  ) AND (
    SELECT count(*) FROM public.csw_profiles WHERE role = 'AD'
  ) <= 1 THEN
    RAISE EXCEPTION 'Cannot delete the last Athletic Director account';
  END IF;

  DELETE FROM public.csw_profiles WHERE id = target_id;
  DELETE FROM auth.users WHERE id = target_id;
END;
$function$;
