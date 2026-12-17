-- Gate passes can optionally allow reentry after leaving the venue.
ALTER TABLE public.csw_gate_passes
  ADD COLUMN IF NOT EXISTS reentry_allowed boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS use_count integer NOT NULL DEFAULT 0 CHECK (use_count >= 0),
  ADD COLUMN IF NOT EXISTS last_used_at timestamp with time zone;

CREATE OR REPLACE FUNCTION public.check_in_csw_gate_pass(p_pass_code text)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $function$
DECLARE
  v_pass public.csw_gate_passes%ROWTYPE;
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'Sign in to check gate passes.' USING ERRCODE = '42501';
  END IF;

  SELECT * INTO v_pass
  FROM public.csw_gate_passes
  WHERE pass_code = pg_catalog.btrim(COALESCE(p_pass_code, ''))
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Gate pass not found.' USING ERRCODE = 'P0002';
  END IF;
  IF NOT (public.is_csw_ad_user() OR public.csw_can_manage_any_team(ARRAY[v_pass.team_id])) THEN
    RAISE EXCEPTION 'You cannot check this gate pass.' USING ERRCODE = '42501';
  END IF;
  IF v_pass.status = 'revoked' THEN
    RETURN pg_catalog.jsonb_build_object('ok', false, 'reason', 'revoked', 'holderName', v_pass.holder_name);
  END IF;
  IF NOT v_pass.reentry_allowed AND (v_pass.status = 'used' OR v_pass.use_count > 0) THEN
    RETURN pg_catalog.jsonb_build_object('ok', false, 'reason', 'already_used', 'holderName', v_pass.holder_name, 'usedAt', v_pass.used_at);
  END IF;

  UPDATE public.csw_gate_passes
  SET use_count = v_pass.use_count + 1,
      used_at = COALESCE(v_pass.used_at, now()),
      last_used_at = now(),
      status = CASE WHEN v_pass.reentry_allowed THEN 'issued' ELSE 'used' END
  WHERE id = v_pass.id;

  RETURN pg_catalog.jsonb_build_object(
    'ok', true,
    'holderName', v_pass.holder_name,
    'passCode', v_pass.pass_code,
    'reentryAllowed', v_pass.reentry_allowed,
    'useCount', v_pass.use_count + 1,
    'entryType', CASE WHEN v_pass.use_count > 0 THEN 'reentry' ELSE 'first_entry' END
  );
END;
$function$;

REVOKE ALL ON FUNCTION public.check_in_csw_gate_pass(text)
FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.check_in_csw_gate_pass(text)
TO authenticated;

NOTIFY pgrst, 'reload schema';
