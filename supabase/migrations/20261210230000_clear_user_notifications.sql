-- Clear every in-app notification for the signed-in account. The table's
-- delete policy already limits rows to the caller; this RPC keeps the browser
-- from needing to know the account's auth UUID.

CREATE OR REPLACE FUNCTION public.clear_csw_user_notifications()
RETURNS integer
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_count integer;
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'Sign in to clear notifications.' USING ERRCODE = '42501';
  END IF;
  DELETE FROM public.csw_user_notifications
  WHERE user_id = auth.uid();
  GET DIAGNOSTICS v_count = ROW_COUNT;
  RETURN v_count;
END;
$$;

REVOKE ALL ON FUNCTION public.clear_csw_user_notifications() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.clear_csw_user_notifications() TO authenticated;

NOTIFY pgrst, 'reload schema';
