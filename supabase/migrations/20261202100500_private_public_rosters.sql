-- Roster privacy migration.
-- Safe to re-run: every object is dropped/replaced or renamed conditionally.

ALTER TABLE public.roster_players ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Anyone can view rosters" ON public.roster_players;
DROP POLICY IF EXISTS "Public read rosters" ON public.roster_players;
DROP POLICY IF EXISTS "Assigned staff or student reads own roster row" ON public.roster_players;

REVOKE SELECT ON TABLE public.roster_players FROM PUBLIC, anon;
GRANT SELECT ON TABLE public.roster_players TO authenticated;

CREATE POLICY "Assigned staff or student reads own roster row"
ON public.roster_players
FOR SELECT
TO authenticated
USING (
  public.can_manage_staff_student_notes(team_id)
  OR student_user_id = (SELECT auth.uid())
);

-- Rename the original functions only once. If a previous run already renamed
-- them, or if the wrapper already exists, leave the names alone.
DO $migration$
BEGIN
  IF EXISTS (
    SELECT 1 FROM pg_proc p
    JOIN pg_namespace n ON n.oid = p.pronamespace
    WHERE n.nspname = 'public' AND p.proname = 'get_public_forces_state' AND p.pronargs = 0
  ) AND NOT EXISTS (
    SELECT 1 FROM pg_proc p
    JOIN pg_namespace n ON n.oid = p.pronamespace
    WHERE n.nspname = 'public' AND p.proname = 'get_public_forces_state_with_rosters' AND p.pronargs = 0
  ) THEN
    EXECUTE 'ALTER FUNCTION public.get_public_forces_state() RENAME TO get_public_forces_state_with_rosters';
  END IF;

  IF EXISTS (
    SELECT 1 FROM pg_proc p
    JOIN pg_namespace n ON n.oid = p.pronamespace
    WHERE n.nspname = 'public' AND p.proname = 'get_csw_forces_state' AND p.pronargs = 0
  ) AND NOT EXISTS (
    SELECT 1 FROM pg_proc p
    JOIN pg_namespace n ON n.oid = p.pronamespace
    WHERE n.nspname = 'public' AND p.proname = 'get_csw_forces_state_with_rosters' AND p.pronargs = 0
  ) THEN
    EXECUTE 'ALTER FUNCTION public.get_csw_forces_state() RENAME TO get_csw_forces_state_with_rosters';
  END IF;
END
$migration$;

REVOKE ALL ON FUNCTION public.get_public_forces_state_with_rosters()
FROM PUBLIC, anon, authenticated;

REVOKE ALL ON FUNCTION public.get_csw_forces_state_with_rosters()
FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION public.csw_strip_roster_list(p_teams jsonb)
RETURNS jsonb
LANGUAGE sql
IMMUTABLE
SET search_path = ''
AS $function$
  SELECT COALESCE(
    pg_catalog.jsonb_agg(team.value || pg_catalog.jsonb_build_object('roster', '[]'::jsonb)),
    '[]'::jsonb
  )
  FROM pg_catalog.jsonb_array_elements(
    CASE
      WHEN pg_catalog.jsonb_typeof(p_teams) = 'array' THEN p_teams
      ELSE '[]'::jsonb
    END
  ) AS team(value);
$function$;

CREATE OR REPLACE FUNCTION public.csw_strip_rosters_from_public_state(p_payload jsonb)
RETURNS jsonb
LANGUAGE sql
IMMUTABLE
SET search_path = ''
AS $function$
  SELECT CASE
    WHEN pg_catalog.jsonb_typeof(p_payload) <> 'object' THEN p_payload
    ELSE p_payload || pg_catalog.jsonb_build_object(
      'teams', public.csw_strip_roster_list(p_payload -> 'teams'),
      'archivedSports', COALESCE((
        SELECT pg_catalog.jsonb_agg(
          archive.value || pg_catalog.jsonb_build_object(
            'teams', public.csw_strip_roster_list(archive.value -> 'teams')
          )
        )
        FROM pg_catalog.jsonb_array_elements(
          CASE
            WHEN pg_catalog.jsonb_typeof(p_payload -> 'archivedSports') = 'array'
              THEN p_payload -> 'archivedSports'
            ELSE '[]'::jsonb
          END
        ) AS archive(value)
      ), '[]'::jsonb)
    )
  END;
$function$;

REVOKE ALL ON FUNCTION public.csw_strip_roster_list(jsonb)
FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.csw_strip_rosters_from_public_state(jsonb)
FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION public.get_public_forces_state()
RETURNS jsonb
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $function$
  SELECT public.csw_strip_rosters_from_public_state(
    public.get_public_forces_state_with_rosters()
  );
$function$;

REVOKE ALL ON FUNCTION public.get_public_forces_state()
FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.get_public_forces_state() TO anon;

CREATE OR REPLACE FUNCTION public.get_csw_forces_state()
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $function$
DECLARE
  v_payload jsonb;
BEGIN
  v_payload := public.get_csw_forces_state_with_rosters();

  IF v_payload IS NULL OR v_payload ->> 'accessScope' = 'admin' THEN
    RETURN v_payload;
  END IF;

  RETURN public.csw_strip_rosters_from_public_state(v_payload);
END;
$function$;

REVOKE ALL ON FUNCTION public.get_csw_forces_state()
FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.get_csw_forces_state() TO authenticated;

NOTIFY pgrst, 'reload schema';
