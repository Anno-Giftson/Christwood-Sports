-- Coaches cannot write the shared state row (only ADs can read it, so their
-- upserts are rejected). This function lets ADs and the coaches assigned to a
-- team save that team's roster and roster tabs, and nothing else.

-- teams[].rosterVersion is maintained by the database: it increases whenever a
-- team's roster or tabs change, and client-supplied values are ignored. Coach
-- saves must name the version they edited so stale rosters are rejected.
CREATE OR REPLACE FUNCTION public.csw_bump_roster_versions()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = ''
AS $function$
BEGIN
  IF pg_catalog.jsonb_typeof(NEW.payload -> 'teams') <> 'array' THEN
    RETURN NEW;
  END IF;

  NEW.payload := NEW.payload || pg_catalog.jsonb_build_object('teams', COALESCE((
    SELECT pg_catalog.jsonb_agg(
      CASE
        WHEN pg_catalog.jsonb_typeof(new_team.value) <> 'object' THEN new_team.value
        ELSE new_team.value || pg_catalog.jsonb_build_object('rosterVersion',
          CASE
            WHEN old_team.value IS NULL THEN 0
            ELSE COALESCE(
              CASE WHEN pg_catalog.jsonb_typeof(old_team.value -> 'rosterVersion') = 'number'
                THEN (old_team.value ->> 'rosterVersion')::bigint END,
              0
            ) + CASE
              WHEN (old_team.value -> 'roster') IS DISTINCT FROM (new_team.value -> 'roster')
                OR COALESCE(old_team.value -> 'rosterGroups', '[]'::jsonb)
                   IS DISTINCT FROM COALESCE(new_team.value -> 'rosterGroups', '[]'::jsonb)
                THEN 1 ELSE 0
            END
          END)
      END
      ORDER BY new_team.ordinality
    )
    FROM pg_catalog.jsonb_array_elements(NEW.payload -> 'teams') WITH ORDINALITY AS new_team(value, ordinality)
    LEFT JOIN LATERAL (
      SELECT candidate.value
      FROM pg_catalog.jsonb_array_elements(
        CASE WHEN pg_catalog.jsonb_typeof(OLD.payload -> 'teams') = 'array' THEN OLD.payload -> 'teams' ELSE '[]'::jsonb END
      ) AS candidate(value)
      WHERE pg_catalog.jsonb_typeof(candidate.value) = 'object'
        AND candidate.value ->> 'id' = new_team.value ->> 'id'
      LIMIT 1
    ) AS old_team ON true
  ), '[]'::jsonb));
  RETURN NEW;
END;
$function$;

REVOKE ALL ON FUNCTION public.csw_bump_roster_versions()
FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS bump_csw_roster_versions ON public.csw_forces_state;
CREATE TRIGGER bump_csw_roster_versions
BEFORE UPDATE OF payload ON public.csw_forces_state
FOR EACH ROW EXECUTE FUNCTION public.csw_bump_roster_versions();

CREATE OR REPLACE FUNCTION public.save_csw_team_roster(
  p_team_id text,
  p_roster jsonb,
  p_roster_groups jsonb,
  p_expected_version bigint
)
RETURNS bigint
LANGUAGE plpgsql
VOLATILE
SECURITY DEFINER
SET search_path = ''
AS $function$
DECLARE
  v_payload jsonb;
  v_team_index integer;
  v_existing_roster jsonb;
  v_groups jsonb := '[]'::jsonb;
  v_roster jsonb := '[]'::jsonb;
  v_group_ids text[] := ARRAY[]::text[];
  v_group_names text[] := ARRAY[]::text[];
  v_emails text[] := ARRAY[]::text[];
  v_item jsonb;
  v_id text;
  v_name text;
  v_email text;
  v_group_id text;
  v_entry jsonb;
  v_existing jsonb;
  v_updated bigint;
  v_version bigint;
BEGIN
  IF NULLIF(p_team_id, '') IS NULL OR NOT public.can_manage_staff_student_notes(p_team_id) THEN
    RAISE EXCEPTION 'You are not authorized to update this roster' USING ERRCODE = '42501';
  END IF;

  IF pg_catalog.jsonb_typeof(p_roster) IS DISTINCT FROM 'array'
     OR pg_catalog.jsonb_typeof(p_roster_groups) IS DISTINCT FROM 'array' THEN
    RAISE EXCEPTION 'Roster and roster tabs must be arrays' USING ERRCODE = '22023';
  END IF;
  IF pg_catalog.jsonb_array_length(p_roster_groups) > 20 THEN
    RAISE EXCEPTION 'A sport can have up to 20 roster tabs' USING ERRCODE = '22023';
  END IF;
  IF pg_catalog.jsonb_array_length(p_roster) > 300 THEN
    RAISE EXCEPTION 'A roster can have up to 300 athletes' USING ERRCODE = '22023';
  END IF;

  FOR v_item IN SELECT value FROM pg_catalog.jsonb_array_elements(p_roster_groups) LOOP
    v_id := CASE WHEN pg_catalog.jsonb_typeof(v_item -> 'id') = 'string' THEN v_item ->> 'id' END;
    v_name := CASE WHEN pg_catalog.jsonb_typeof(v_item -> 'name') = 'string'
      THEN pg_catalog.btrim(pg_catalog.regexp_replace(v_item ->> 'name', '\s+', ' ', 'g')) END;
    IF pg_catalog.jsonb_typeof(v_item) <> 'object'
       OR NULLIF(v_id, '') IS NULL OR pg_catalog.char_length(v_id) > 64
       OR NULLIF(v_name, '') IS NULL OR pg_catalog.char_length(v_name) > 40
       OR pg_catalog.lower(v_name) IN ('all', 'unassigned')
       OR v_id = ANY(v_group_ids)
       OR pg_catalog.lower(v_name) = ANY(v_group_names) THEN
      RAISE EXCEPTION 'Invalid or duplicate roster tab' USING ERRCODE = '22023';
    END IF;
    v_group_ids := v_group_ids || v_id;
    v_group_names := v_group_names || pg_catalog.lower(v_name);
    v_groups := v_groups || pg_catalog.jsonb_build_array(pg_catalog.jsonb_build_object('id', v_id, 'name', v_name));
  END LOOP;

  SELECT payload INTO v_payload
  FROM public.csw_forces_state
  WHERE id = 'primary'
  FOR UPDATE;

  SELECT team.ordinality - 1, team.value -> 'roster',
    CASE WHEN pg_catalog.jsonb_typeof(team.value -> 'rosterVersion') = 'number'
      THEN (team.value ->> 'rosterVersion')::bigint ELSE 0 END
  INTO v_team_index, v_existing_roster, v_version
  FROM pg_catalog.jsonb_array_elements(
    CASE WHEN pg_catalog.jsonb_typeof(v_payload -> 'teams') = 'array' THEN v_payload -> 'teams' ELSE '[]'::jsonb END
  ) WITH ORDINALITY AS team(value, ordinality)
  WHERE team.value ->> 'id' = p_team_id
  LIMIT 1;

  IF v_team_index IS NULL THEN
    RAISE EXCEPTION 'Team not found' USING ERRCODE = 'P0002';
  END IF;
  IF p_expected_version IS DISTINCT FROM v_version THEN
    RAISE EXCEPTION 'This roster was changed by someone else; reload and try again' USING ERRCODE = '40001';
  END IF;

  FOR v_item IN SELECT value FROM pg_catalog.jsonb_array_elements(p_roster) LOOP
    v_email := CASE WHEN pg_catalog.jsonb_typeof(v_item -> 'email') = 'string'
      THEN pg_catalog.lower(pg_catalog.btrim(v_item ->> 'email')) END;
    IF pg_catalog.jsonb_typeof(v_item) <> 'object'
       OR v_email IS NULL OR pg_catalog.char_length(v_email) > 320
       OR pg_catalog.strpos(v_email, '@') <= 1
       OR v_email = ANY(v_emails)
       OR EXISTS (
         SELECT 1
         FROM pg_catalog.unnest(ARRAY['name', 'grade', 'number', 'position']) AS field(key)
         WHERE v_item ? field.key
           AND (pg_catalog.jsonb_typeof(v_item -> field.key) NOT IN ('string', 'number', 'null')
                OR pg_catalog.char_length(v_item ->> field.key) > 200)
       ) THEN
      RAISE EXCEPTION 'Invalid or duplicate roster athlete' USING ERRCODE = '22023';
    END IF;
    v_emails := v_emails || v_email;

    -- Coaches only see the projected fields, so keep any other stored fields.
    SELECT player.value INTO v_existing
    FROM pg_catalog.jsonb_array_elements(
      CASE WHEN pg_catalog.jsonb_typeof(v_existing_roster) = 'array' THEN v_existing_roster ELSE '[]'::jsonb END
    ) AS player(value)
    WHERE pg_catalog.jsonb_typeof(player.value) = 'object'
      AND pg_catalog.lower(pg_catalog.btrim(player.value ->> 'email')) = v_email
    LIMIT 1;

    v_group_id := CASE WHEN pg_catalog.jsonb_typeof(v_item -> 'groupId') = 'string' THEN v_item ->> 'groupId' END;
    v_entry := (COALESCE(v_existing, '{}'::jsonb) - 'groupId')
      || pg_catalog.jsonb_strip_nulls(pg_catalog.jsonb_build_object(
        'name', v_item -> 'name',
        'grade', v_item -> 'grade',
        'number', v_item -> 'number',
        'position', v_item -> 'position'
      ))
      || pg_catalog.jsonb_build_object('email', v_item -> 'email');
    IF v_group_id = ANY(v_group_ids) THEN
      v_entry := v_entry || pg_catalog.jsonb_build_object('groupId', v_group_id);
    END IF;
    v_roster := v_roster || pg_catalog.jsonb_build_array(v_entry);
    v_existing := NULL;
  END LOOP;

  v_updated := (EXTRACT(EPOCH FROM pg_catalog.clock_timestamp()) * 1000)::bigint;
  v_payload := pg_catalog.jsonb_set(
    v_payload,
    ARRAY['teams', v_team_index::text],
    (v_payload -> 'teams' -> v_team_index) || pg_catalog.jsonb_build_object('roster', v_roster, 'rosterGroups', v_groups)
  ) || pg_catalog.jsonb_build_object('lastUpdated', v_updated);

  UPDATE public.csw_forces_state
  SET payload = v_payload, updated_at = pg_catalog.now()
  WHERE id = 'primary'
  RETURNING CASE WHEN pg_catalog.jsonb_typeof(payload -> 'teams' -> v_team_index -> 'rosterVersion') = 'number'
    THEN (payload -> 'teams' -> v_team_index ->> 'rosterVersion')::bigint ELSE 0 END
  INTO v_version;

  RETURN v_version;
END;
$function$;

REVOKE ALL ON FUNCTION public.save_csw_team_roster(text, jsonb, jsonb, bigint)
FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.save_csw_team_roster(text, jsonb, jsonb, bigint) TO authenticated;

NOTIFY pgrst, 'reload schema';
