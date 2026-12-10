-- Coaches and students can view the student directory without editing accounts.
-- Students receive names, grades, and team memberships only; their email
-- addresses are not exposed. Coaches keep the emails for students on their
-- assigned teams so they can contact players.

DROP FUNCTION IF EXISTS public.get_csw_student_directory();

CREATE FUNCTION public.get_csw_student_directory()
RETURNS TABLE(id uuid, email text, full_name text, grade text, team_ids text[])
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $function$
DECLARE
  v_role text;
  v_team_id text;
  v_team_ids text[];
BEGIN
  SELECT p.role, p.team_id, p.assigned_team_ids
    INTO v_role, v_team_id, v_team_ids
  FROM public.csw_profiles p
  WHERE p.id = auth.uid();

  IF v_role = 'AD' THEN
    RETURN QUERY
      SELECT p.id,
             p.email,
             p.full_name,
             p.grade,
             COALESCE((
               SELECT array_agg(DISTINCT team.value ->> 'id')
               FROM public.csw_forces_state AS state_row
               CROSS JOIN LATERAL jsonb_array_elements(
                 CASE
                   WHEN jsonb_typeof(state_row.payload -> 'teams') = 'array'
                     THEN state_row.payload -> 'teams'
                   ELSE '[]'::jsonb
                 END
               ) AS team(value)
               CROSS JOIN LATERAL jsonb_array_elements(
                 CASE
                   WHEN jsonb_typeof(team.value -> 'roster') = 'array'
                     THEN team.value -> 'roster'
                   ELSE '[]'::jsonb
                 END
               ) AS player(value)
               WHERE state_row.id = 'primary'
                 AND lower(COALESCE(player.value ->> 'email', '')) = lower(p.email)
             ), ARRAY[]::text[])
      FROM public.csw_profiles p
      WHERE p.role = 'STUDENT'
      ORDER BY p.full_name;
  ELSIF v_role = 'COACH' THEN
    RETURN QUERY
      SELECT DISTINCT p.id,
             p.email,
             p.full_name,
             p.grade,
             COALESCE((
               SELECT array_agg(DISTINCT team.value ->> 'id')
               FROM public.csw_forces_state AS state_row
               CROSS JOIN LATERAL jsonb_array_elements(
                 CASE
                   WHEN jsonb_typeof(state_row.payload -> 'teams') = 'array'
                     THEN state_row.payload -> 'teams'
                   ELSE '[]'::jsonb
                 END
               ) AS team(value)
               CROSS JOIN LATERAL jsonb_array_elements(
                 CASE
                   WHEN jsonb_typeof(team.value -> 'roster') = 'array'
                     THEN team.value -> 'roster'
                   ELSE '[]'::jsonb
                 END
               ) AS player(value)
               WHERE state_row.id = 'primary'
                 AND (team.value ->> 'id' = ANY(COALESCE(v_team_ids, ARRAY[]::text[]))
                   OR team.value ->> 'id' = v_team_id)
                 AND lower(COALESCE(player.value ->> 'email', '')) = lower(p.email)
             ), ARRAY[]::text[])
      FROM public.csw_profiles p
      JOIN public.csw_forces_state AS state_row ON state_row.id = 'primary'
      CROSS JOIN LATERAL jsonb_array_elements(
        CASE
          WHEN jsonb_typeof(state_row.payload -> 'teams') = 'array'
            THEN state_row.payload -> 'teams'
          ELSE '[]'::jsonb
        END
      ) AS team(value)
      CROSS JOIN LATERAL jsonb_array_elements(
        CASE
          WHEN jsonb_typeof(team.value -> 'roster') = 'array'
            THEN team.value -> 'roster'
          ELSE '[]'::jsonb
        END
      ) AS player(value)
      WHERE p.role = 'STUDENT'
        AND (team.value ->> 'id' = ANY(COALESCE(v_team_ids, ARRAY[]::text[]))
          OR team.value ->> 'id' = v_team_id)
        AND lower(COALESCE(player.value ->> 'email', '')) = lower(p.email)
      ORDER BY p.full_name;
  ELSIF v_role = 'STUDENT' THEN
    RETURN QUERY
      SELECT p.id,
             NULL::text AS email,
             p.full_name,
             p.grade,
             COALESCE((
               SELECT array_agg(DISTINCT team.value ->> 'id')
               FROM public.csw_forces_state AS state_row
               CROSS JOIN LATERAL jsonb_array_elements(
                 CASE
                   WHEN jsonb_typeof(state_row.payload -> 'teams') = 'array'
                     THEN state_row.payload -> 'teams'
                   ELSE '[]'::jsonb
                 END
               ) AS team(value)
               CROSS JOIN LATERAL jsonb_array_elements(
                 CASE
                   WHEN jsonb_typeof(team.value -> 'roster') = 'array'
                     THEN team.value -> 'roster'
                   ELSE '[]'::jsonb
                 END
               ) AS player(value)
               WHERE state_row.id = 'primary'
                 AND lower(COALESCE(player.value ->> 'email', '')) = lower(p.email)
             ), ARRAY[]::text[])
      FROM public.csw_profiles p
      WHERE p.role = 'STUDENT'
      ORDER BY p.full_name;
  ELSE
    RAISE EXCEPTION 'Signed-in Christwood account required';
  END IF;
END;
$function$;

REVOKE ALL ON FUNCTION public.get_csw_student_directory()
FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.get_csw_student_directory() TO authenticated;

NOTIFY pgrst, 'reload schema';
