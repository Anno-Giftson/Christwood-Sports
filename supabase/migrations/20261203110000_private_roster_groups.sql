-- Roster tabs: coaches/ADs group athletes into named tabs (e.g. Senior School, Middle School)
-- stored as teams[].rosterGroups and teams[].roster[].groupId in the shared
-- state payload. Tab names and assignments stay private like roster rows:
-- they are stripped from public projections and exposed to assigned coaches
-- only through privateTeams.

CREATE OR REPLACE FUNCTION public.csw_strip_roster_list(p_teams jsonb)
RETURNS jsonb
LANGUAGE sql
IMMUTABLE
SET search_path = ''
AS $function$
  SELECT COALESCE(
    pg_catalog.jsonb_agg(
      (team.value - 'rosterGroups') || pg_catalog.jsonb_build_object('roster', '[]'::jsonb)
    ),
    '[]'::jsonb
  )
  FROM pg_catalog.jsonb_array_elements(
    CASE
      WHEN pg_catalog.jsonb_typeof(p_teams) = 'array' THEN p_teams
      ELSE '[]'::jsonb
    END
  ) AS team(value);
$function$;

REVOKE ALL ON FUNCTION public.csw_strip_roster_list(jsonb)
FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION public.get_csw_forces_state_with_rosters()
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $function$
DECLARE
  v_profile public.csw_profiles%ROWTYPE;
  v_payload jsonb;
  v_public_payload jsonb;
  v_team_ids text[];
  v_signed_in_forms jsonb;
  v_private_teams jsonb;
  v_private_practices jsonb;
  v_private_forms jsonb;
BEGIN
  SELECT * INTO v_profile
  FROM public.csw_profiles
  WHERE id = auth.uid();

  IF NOT FOUND THEN
    RAISE EXCEPTION 'A Christwood staff profile is required';
  END IF;

  IF v_profile.role = 'AD' THEN
    SELECT payload INTO v_payload
    FROM public.csw_forces_state
    WHERE id = 'primary';
    RETURN COALESCE(v_payload, '{}'::jsonb) || jsonb_build_object('accessScope', 'admin');
  END IF;

  v_public_payload := public.get_public_forces_state();

  IF v_profile.role = 'STUDENT' THEN
    v_team_ids := array_remove(
      ARRAY[v_profile.team_id] || COALESCE(v_profile.assigned_team_ids, ARRAY[]::text[]),
      NULL
    );

    SELECT COALESCE(jsonb_agg(
      jsonb_build_object(
        'id', form.value -> 'id',
        'teamId', form.value -> 'teamId',
        'title', form.value -> 'title',
        'description', form.value -> 'description',
        'audience', 'SIGNED_IN',
        'createdAt', form.value -> 'createdAt',
        'questions', COALESCE((
          SELECT jsonb_agg(
            CASE
              WHEN jsonb_typeof(question.value) = 'object'
                THEN jsonb_build_object(
                  'label', question.value -> 'label',
                  'type', question.value -> 'type',
                  'options', question.value -> 'options',
                  'required', question.value -> 'required'
                )
              ELSE question.value
            END
          )
          FROM jsonb_array_elements(
            CASE
              WHEN jsonb_typeof(form.value -> 'questions') = 'array'
                THEN form.value -> 'questions'
              ELSE '[]'::jsonb
            END
          ) AS question(value)
        ), '[]'::jsonb)
      )
    ), '[]'::jsonb)
    INTO v_signed_in_forms
    FROM public.csw_forces_state AS state_row
    CROSS JOIN LATERAL jsonb_array_elements(
      CASE
        WHEN jsonb_typeof(state_row.payload -> 'teamForms') = 'array'
          THEN state_row.payload -> 'teamForms'
        ELSE '[]'::jsonb
      END
    ) AS form(value)
    WHERE state_row.id = 'primary'
      AND form.value ->> 'audience' = 'SIGNED_IN';

    RETURN v_public_payload || jsonb_build_object(
      'accessScope', 'student',
      'studentTeamIds', to_jsonb(v_team_ids),
      'teamForms', COALESCE(v_public_payload -> 'teamForms', '[]'::jsonb) || v_signed_in_forms
    );
  END IF;

  IF v_profile.role <> 'COACH' THEN
    RAISE EXCEPTION 'Staff access required';
  END IF;

  v_team_ids := array_remove(
    ARRAY[v_profile.team_id] || COALESCE(v_profile.assigned_team_ids, ARRAY[]::text[]),
    NULL
  );

  SELECT COALESCE(jsonb_agg(
    jsonb_build_object(
      'teamId', team.value -> 'id',
      'rosterVersion', COALESCE(team.value -> 'rosterVersion', '0'::jsonb),
      'rosterGroups', COALESCE((
        SELECT jsonb_agg(
          jsonb_build_object(
            'id', roster_group.value -> 'id',
            'name', roster_group.value -> 'name'
          )
        )
        FROM jsonb_array_elements(
          CASE
            WHEN jsonb_typeof(team.value -> 'rosterGroups') = 'array'
              THEN team.value -> 'rosterGroups'
            ELSE '[]'::jsonb
          END
        ) AS roster_group(value)
        WHERE jsonb_typeof(roster_group.value) = 'object'
      ), '[]'::jsonb),
      'roster', COALESCE((
        SELECT jsonb_agg(
          jsonb_build_object(
            'name', player.value -> 'name',
            'grade', player.value -> 'grade',
            'number', player.value -> 'number',
            'position', player.value -> 'position',
            'email', player.value -> 'email',
            'groupId', player.value -> 'groupId'
          )
        )
        FROM jsonb_array_elements(
          CASE
            WHEN jsonb_typeof(team.value -> 'roster') = 'array'
              THEN team.value -> 'roster'
            ELSE '[]'::jsonb
          END
        ) AS player(value)
      ), '[]'::jsonb)
    )
  ), '[]'::jsonb)
  INTO v_private_teams
  FROM public.csw_forces_state AS state_row
  CROSS JOIN LATERAL jsonb_array_elements(
    CASE
      WHEN jsonb_typeof(state_row.payload -> 'teams') = 'array'
        THEN state_row.payload -> 'teams'
      ELSE '[]'::jsonb
    END
  ) AS team(value)
  WHERE state_row.id = 'primary'
    AND team.value ->> 'id' = ANY(v_team_ids);

  SELECT COALESCE(jsonb_agg(
    jsonb_build_object(
      'id', practice.value -> 'id',
      'attendance', COALESCE(practice.value -> 'attendance', '{}'::jsonb)
    )
  ), '[]'::jsonb)
  INTO v_private_practices
  FROM public.csw_forces_state AS state_row
  CROSS JOIN LATERAL jsonb_array_elements(
    CASE
      WHEN jsonb_typeof(state_row.payload -> 'practices') = 'array'
        THEN state_row.payload -> 'practices'
      ELSE '[]'::jsonb
    END
  ) AS practice(value)
  WHERE state_row.id = 'primary'
    AND practice.value ->> 'teamId' = ANY(v_team_ids);

  SELECT COALESCE(jsonb_agg(
    jsonb_build_object(
      'id', form.value -> 'id',
      'teamId', form.value -> 'teamId',
      'title', form.value -> 'title',
      'description', form.value -> 'description',
      'audience', COALESCE(form.value -> 'audience', '"PUBLIC"'::jsonb),
      'createdAt', form.value -> 'createdAt',
      'questions', COALESCE((
        SELECT jsonb_agg(
          CASE
            WHEN jsonb_typeof(question.value) = 'object'
              THEN jsonb_build_object(
                'label', question.value -> 'label',
                'type', question.value -> 'type',
                'options', question.value -> 'options',
                'required', question.value -> 'required'
              )
            ELSE question.value
          END
        )
        FROM jsonb_array_elements(
          CASE
            WHEN jsonb_typeof(form.value -> 'questions') = 'array'
              THEN form.value -> 'questions'
            ELSE '[]'::jsonb
          END
        ) AS question(value)
      ), '[]'::jsonb),
      'responses', COALESCE(form.value -> 'responses', '[]'::jsonb)
    )
  ), '[]'::jsonb)
  INTO v_private_forms
  FROM public.csw_forces_state AS state_row
  CROSS JOIN LATERAL jsonb_array_elements(
    CASE
      WHEN jsonb_typeof(state_row.payload -> 'teamForms') = 'array'
        THEN state_row.payload -> 'teamForms'
      ELSE '[]'::jsonb
    END
  ) AS form(value)
  WHERE state_row.id = 'primary'
    AND form.value ->> 'teamId' = ANY(v_team_ids)
    AND COALESCE(form.value ->> 'audience', 'PUBLIC') IN ('PUBLIC', 'SIGNED_IN');

  RETURN v_public_payload || jsonb_build_object(
    'accessScope', 'coach',
    'privateTeams', v_private_teams,
    'privatePractices', v_private_practices,
    'privateTeamForms', v_private_forms
  );
END;
$function$;

REVOKE ALL ON FUNCTION public.get_csw_forces_state_with_rosters()
FROM PUBLIC, anon, authenticated;

NOTIFY pgrst, 'reload schema';
