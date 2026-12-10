-- AD accounts already have full access, so they cannot receive delegated grants.

DELETE FROM public.csw_feature_access AS access_row
USING public.csw_profiles AS profile
WHERE access_row.user_id = profile.id
  AND profile.role = 'AD';

CREATE OR REPLACE FUNCTION public.grant_csw_feature_access(
  p_user_id uuid,
  p_feature_key text,
  p_access_level text,
  p_team_id text DEFAULT NULL::text
)
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO ''
AS $function$
DECLARE
  v_actor uuid := auth.uid();
  v_actor_role text;
  v_target_role text;
  v_target_email text;
  v_team_id text := NULLIF(pg_catalog.btrim(COALESCE(p_team_id, '')), '');
  v_level text := lower(pg_catalog.btrim(COALESCE(p_access_level, '')));
  v_feature text := lower(pg_catalog.btrim(COALESCE(p_feature_key, '')));
  v_on_team boolean := false;
BEGIN
  IF v_actor IS NULL THEN
    RAISE EXCEPTION 'Sign in to manage feature access.' USING ERRCODE = '42501';
  END IF;
  IF p_user_id IS NULL OR v_feature = '' OR v_level NOT IN ('limited', 'full') THEN
    RAISE EXCEPTION 'Choose a person, feature, and access level.' USING ERRCODE = '22023';
  END IF;
  IF v_feature = ANY(public.csw_sensitive_features()) OR NOT (v_feature = ANY(public.csw_grantable_features())) THEN
    RAISE EXCEPTION 'This feature cannot be delegated.' USING ERRCODE = '42501';
  END IF;
  IF v_level = 'limited' AND NOT (v_feature = ANY(public.csw_limited_features())) THEN
    RAISE EXCEPTION 'This feature does not support limited access.' USING ERRCODE = '42501';
  END IF;

  SELECT role INTO v_actor_role FROM public.csw_profiles WHERE id = v_actor;
  SELECT role, COALESCE(lower(email), '') INTO v_target_role, v_target_email
  FROM public.csw_profiles WHERE id = p_user_id;

  IF v_target_role = 'AD' THEN
    RAISE EXCEPTION 'AD accounts already have full access.' USING ERRCODE = '42501';
  END IF;

  IF v_actor_role = 'AD' THEN
    NULL;
  ELSIF v_actor_role = 'COACH' THEN
    IF v_level <> 'limited'
       OR NOT (v_feature = ANY(public.csw_coach_grantable_features()))
       OR v_team_id IS NULL
       OR NOT public.can_manage_csw_team(v_team_id) THEN
      RAISE EXCEPTION 'Coaches can only grant limited access for their own sports.' USING ERRCODE = '42501';
    END IF;
    IF v_target_role IS DISTINCT FROM 'STUDENT' THEN
      RAISE EXCEPTION 'Coaches can only grant limited access to student-athletes.' USING ERRCODE = '42501';
    END IF;
    SELECT EXISTS (
      SELECT 1
      FROM public.csw_forces_state AS state_row
      CROSS JOIN LATERAL pg_catalog.jsonb_array_elements(
        CASE WHEN pg_catalog.jsonb_typeof(state_row.payload -> 'teams') = 'array'
          THEN state_row.payload -> 'teams' ELSE '[]'::jsonb END
      ) AS team(value)
      CROSS JOIN LATERAL pg_catalog.jsonb_array_elements(
        CASE WHEN pg_catalog.jsonb_typeof(team.value -> 'roster') = 'array'
          THEN team.value -> 'roster' ELSE '[]'::jsonb END
      ) AS player(value)
      WHERE state_row.id = 'primary'
        AND team.value ->> 'id' = v_team_id
        AND lower(player.value ->> 'email') = v_target_email
    ) INTO v_on_team;
    IF NOT v_on_team THEN
      RAISE EXCEPTION 'That student is not on this sport roster.' USING ERRCODE = '42501';
    END IF;
  ELSE
    RAISE EXCEPTION 'Only an AD or coach can manage feature access.' USING ERRCODE = '42501';
  END IF;

  INSERT INTO public.csw_feature_access (
    user_id, feature_key, access_level, team_id, granted_by, updated_at
  ) VALUES (
    p_user_id, v_feature, v_level, v_team_id, v_actor, pg_catalog.now()
  )
  ON CONFLICT (user_id, feature_key, team_id)
  DO UPDATE SET access_level = EXCLUDED.access_level,
                granted_by = EXCLUDED.granted_by,
                updated_at = pg_catalog.now();

  RETURN true;
END;
$function$;
