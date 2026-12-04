-- Team form responses used to be written back into the shared state payload.
-- Public visitors cannot write that payload, and signed-in staff could
-- accidentally replace it with a role-scoped projection. Store responses in a
-- dedicated table and keep form definitions in the shared state for now.

CREATE TABLE IF NOT EXISTS public.csw_team_form_submissions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  form_id text NOT NULL
    CHECK (char_length(form_id) BETWEEN 1 AND 100),
  team_id text NOT NULL
    CHECK (char_length(team_id) BETWEEN 1 AND 100),
  submitter_key text NOT NULL
    CHECK (char_length(submitter_key) BETWEEN 8 AND 200),
  submitted_by text
    CHECK (submitted_by IS NULL OR char_length(submitted_by) <= 300),
  answers jsonb NOT NULL
    CHECK (jsonb_typeof(answers) = 'object' AND pg_column_size(answers) <= 50000),
  created_at timestamp with time zone NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_csw_team_form_submissions_form_created
ON public.csw_team_form_submissions (form_id, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_csw_team_form_submissions_form_submitter
ON public.csw_team_form_submissions (form_id, submitter_key);

CREATE INDEX IF NOT EXISTS idx_csw_team_form_submissions_team_created
ON public.csw_team_form_submissions (team_id, created_at DESC);

ALTER TABLE public.csw_team_form_submissions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.csw_team_form_submissions FORCE ROW LEVEL SECURITY;

REVOKE ALL ON TABLE public.csw_team_form_submissions FROM PUBLIC, anon, authenticated;
GRANT SELECT, DELETE ON TABLE public.csw_team_form_submissions TO authenticated;

-- INSERT is revoked from API roles; this policy lets the SECURITY DEFINER
-- submit RPC insert while direct client writes remain impossible.
DROP POLICY IF EXISTS "Team form submissions insert" ON public.csw_team_form_submissions;
CREATE POLICY "Team form submissions insert"
ON public.csw_team_form_submissions
FOR INSERT
TO public
WITH CHECK (true);

DROP POLICY IF EXISTS "Staff read team form submissions" ON public.csw_team_form_submissions;
CREATE POLICY "Staff read team form submissions"
ON public.csw_team_form_submissions
FOR SELECT
TO authenticated
USING (public.is_csw_ad_user() OR public.can_manage_csw_team(team_id));

DROP POLICY IF EXISTS "Staff delete team form submissions" ON public.csw_team_form_submissions;
CREATE POLICY "Staff delete team form submissions"
ON public.csw_team_form_submissions
FOR DELETE
TO authenticated
USING (public.is_csw_ad_user() OR public.can_manage_csw_team(team_id));

INSERT INTO public.csw_team_form_submissions (
  form_id, team_id, submitter_key, submitted_by, answers
)
SELECT
  form.value ->> 'id',
  form.value ->> 'teamId',
  'legacy-' || pg_catalog.left(pg_catalog.md5(form.value ->> 'id' || ':' || response.ordinality::text), 32),
  pg_catalog.left(COALESCE(response.value ->> 'submittedBy', 'Legacy response'), 300),
  response.value -> 'answers'
FROM public.csw_forces_state AS state_row
CROSS JOIN LATERAL pg_catalog.jsonb_array_elements(
  CASE WHEN pg_catalog.jsonb_typeof(state_row.payload -> 'teamForms') = 'array'
    THEN state_row.payload -> 'teamForms' ELSE '[]'::jsonb END
) AS form(value)
CROSS JOIN LATERAL pg_catalog.jsonb_array_elements(
  CASE WHEN pg_catalog.jsonb_typeof(form.value -> 'responses') = 'array'
    THEN form.value -> 'responses' ELSE '[]'::jsonb END
) WITH ORDINALITY AS response(value, ordinality)
WHERE state_row.id = 'primary'
  AND pg_catalog.char_length(COALESCE(form.value ->> 'id', '')) BETWEEN 1 AND 100
  AND pg_catalog.char_length(COALESCE(form.value ->> 'teamId', '')) BETWEEN 1 AND 100
  AND pg_catalog.jsonb_typeof(response.value -> 'answers') = 'object'
  AND pg_catalog.pg_column_size(response.value -> 'answers') <= 50000
  AND NOT EXISTS (
    SELECT 1
    FROM public.csw_team_form_submissions AS existing
    WHERE existing.submitter_key = 'legacy-' || pg_catalog.left(
      pg_catalog.md5(form.value ->> 'id' || ':' || response.ordinality::text), 32
    )
  );

CREATE OR REPLACE FUNCTION public.csw_add_form_limits(p_payload jsonb)
RETURNS jsonb
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $function$
  SELECT CASE
    WHEN pg_catalog.jsonb_typeof(p_payload) <> 'object' THEN p_payload
    ELSE p_payload || pg_catalog.jsonb_build_object(
      'teamForms', COALESCE((
        SELECT pg_catalog.jsonb_agg(
          (form.value - 'responses') || pg_catalog.jsonb_build_object(
            'submissionLimit', COALESCE((
              SELECT source.value -> 'submissionLimit'
              FROM public.csw_forces_state AS state_row
              CROSS JOIN LATERAL pg_catalog.jsonb_array_elements(
                CASE
                  WHEN pg_catalog.jsonb_typeof(state_row.payload -> 'teamForms') = 'array'
                    THEN state_row.payload -> 'teamForms'
                  ELSE '[]'::jsonb
                END
              ) AS source(value)
              WHERE state_row.id = 'primary'
                AND source.value ->> 'id' = form.value ->> 'id'
              LIMIT 1
            ), '0'::jsonb)
          )
        )
        FROM pg_catalog.jsonb_array_elements(
          CASE
            WHEN pg_catalog.jsonb_typeof(p_payload -> 'teamForms') = 'array'
              THEN p_payload -> 'teamForms'
            ELSE '[]'::jsonb
          END
        ) AS form(value)
      ), '[]'::jsonb),
      'privateTeamForms', COALESCE((
        SELECT pg_catalog.jsonb_agg(
          (form.value - 'responses') || pg_catalog.jsonb_build_object(
            'submissionLimit', COALESCE((
              SELECT source.value -> 'submissionLimit'
              FROM public.csw_forces_state AS state_row
              CROSS JOIN LATERAL pg_catalog.jsonb_array_elements(
                CASE
                  WHEN pg_catalog.jsonb_typeof(state_row.payload -> 'teamForms') = 'array'
                    THEN state_row.payload -> 'teamForms'
                  ELSE '[]'::jsonb
                END
              ) AS source(value)
              WHERE state_row.id = 'primary'
                AND source.value ->> 'id' = form.value ->> 'id'
              LIMIT 1
            ), '0'::jsonb)
          )
        )
        FROM pg_catalog.jsonb_array_elements(
          CASE
            WHEN pg_catalog.jsonb_typeof(p_payload -> 'privateTeamForms') = 'array'
              THEN p_payload -> 'privateTeamForms'
            ELSE '[]'::jsonb
          END
        ) AS form(value)
      ), '[]'::jsonb)
    )
  END;
$function$;

REVOKE ALL ON FUNCTION public.csw_add_form_limits(jsonb) FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION public.get_public_forces_state()
RETURNS jsonb
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $function$
  SELECT public.csw_add_form_limits(
    public.csw_add_official_links(
      public.csw_add_announcement_pins(
        public.csw_strip_rosters_from_public_state(
          public.get_public_forces_state_with_rosters()
        )
      )
    )
  );
$function$;

REVOKE ALL ON FUNCTION public.get_public_forces_state() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.get_public_forces_state() TO anon, authenticated;

CREATE OR REPLACE FUNCTION public.get_csw_forces_state()
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $function$
DECLARE
  v_payload jsonb;
  v_team_ids text[];
  v_private_games jsonb;
BEGIN
  v_payload := public.csw_add_form_limits(public.get_csw_forces_state_with_rosters());

  IF v_payload IS NULL OR v_payload ->> 'accessScope' = 'admin' THEN
    RETURN v_payload;
  END IF;

  IF v_payload ->> 'accessScope' = 'coach' THEN
    SELECT COALESCE(array_agg(team.value ->> 'teamId'), ARRAY[]::text[])
    INTO v_team_ids
    FROM pg_catalog.jsonb_array_elements(
      CASE
        WHEN pg_catalog.jsonb_typeof(v_payload -> 'privateTeams') = 'array'
          THEN v_payload -> 'privateTeams'
        ELSE '[]'::jsonb
      END
    ) AS team(value);
  ELSIF v_payload ->> 'accessScope' = 'student' THEN
    SELECT COALESCE(array_agg(team_id), ARRAY[]::text[])
    INTO v_team_ids
    FROM pg_catalog.jsonb_array_elements_text(
      CASE
        WHEN pg_catalog.jsonb_typeof(v_payload -> 'studentTeamIds') = 'array'
          THEN v_payload -> 'studentTeamIds'
        ELSE '[]'::jsonb
      END
    ) AS team(team_id);
  ELSE
    RETURN public.csw_strip_rosters_from_public_state(v_payload);
  END IF;

  SELECT COALESCE(pg_catalog.jsonb_agg(
    pg_catalog.jsonb_build_object(
      'id', game.value -> 'id',
      'teamId', game.value -> 'teamId',
      'busTime', game.value -> 'busTime',
      'busNum', game.value -> 'busNum'
    )
  ), '[]'::jsonb)
  INTO v_private_games
  FROM public.csw_forces_state AS state_row
  CROSS JOIN LATERAL pg_catalog.jsonb_array_elements(
    CASE
      WHEN pg_catalog.jsonb_typeof(state_row.payload -> 'games') = 'array'
        THEN state_row.payload -> 'games'
      ELSE '[]'::jsonb
    END
  ) AS game(value)
  WHERE state_row.id = 'primary'
    AND game.value ->> 'teamId' = ANY(v_team_ids);

  RETURN public.csw_strip_rosters_from_public_state(v_payload)
    || pg_catalog.jsonb_build_object('privateGames', v_private_games);
END;
$function$;

REVOKE ALL ON FUNCTION public.get_csw_forces_state()
FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.get_csw_forces_state() TO authenticated;

CREATE OR REPLACE FUNCTION public.submit_team_form_response(
  p_form_id text,
  p_team_id text,
  p_submitter_key text,
  p_submitted_by text,
  p_answers jsonb
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $function$
DECLARE
  v_form jsonb;
  v_audience text;
  v_limit integer;
  v_count integer;
  v_submitter_key text;
  v_submitted_by text;
  v_id uuid;
  v_created_at timestamp with time zone;
BEGIN
  IF p_answers IS NULL OR pg_catalog.jsonb_typeof(p_answers) <> 'object' OR pg_catalog.pg_column_size(p_answers) > 50000 THEN
    RAISE EXCEPTION 'The form answers are invalid.' USING ERRCODE = 'P0001';
  END IF;
  IF char_length(COALESCE(p_form_id, '')) NOT BETWEEN 1 AND 100
     OR char_length(COALESCE(p_team_id, '')) NOT BETWEEN 1 AND 100 THEN
    RAISE EXCEPTION 'The form could not be found.' USING ERRCODE = 'P0001';
  END IF;

  SELECT form.value
  INTO v_form
  FROM public.csw_forces_state AS state_row
  CROSS JOIN LATERAL pg_catalog.jsonb_array_elements(
    CASE
      WHEN pg_catalog.jsonb_typeof(state_row.payload -> 'teamForms') = 'array'
        THEN state_row.payload -> 'teamForms'
      ELSE '[]'::jsonb
    END
  ) AS form(value)
  WHERE state_row.id = 'primary'
    AND form.value ->> 'id' = p_form_id
    AND form.value ->> 'teamId' = p_team_id
  LIMIT 1;

  IF v_form IS NULL THEN
    RAISE EXCEPTION 'This form is no longer available.' USING ERRCODE = 'P0001';
  END IF;

  v_audience := COALESCE(v_form ->> 'audience', 'PUBLIC');
  IF v_audience NOT IN ('PUBLIC', 'SIGNED_IN') THEN
    RAISE EXCEPTION 'This form is no longer available.' USING ERRCODE = 'P0001';
  END IF;
  IF v_audience = 'SIGNED_IN' AND auth.uid() IS NULL THEN
    RAISE EXCEPTION 'Sign in to submit this form.' USING ERRCODE = 'P0001';
  END IF;

  IF auth.uid() IS NOT NULL THEN
    v_submitter_key := auth.uid()::text;
  ELSE
    v_submitter_key := pg_catalog.left(pg_catalog.btrim(COALESCE(p_submitter_key, '')), 200);
    IF char_length(v_submitter_key) < 8 THEN
      RAISE EXCEPTION 'A valid browser submission key is required.' USING ERRCODE = 'P0001';
    END IF;
  END IF;

  v_limit := CASE
    WHEN COALESCE(v_form ->> 'submissionLimit', '') ~ '^[0-9]+$'
      THEN pg_catalog.least(100, (v_form ->> 'submissionLimit')::numeric)::integer
    ELSE 0
  END;

  SELECT pg_catalog.count(*)
  INTO v_count
  FROM public.csw_team_form_submissions
  WHERE form_id = p_form_id
    AND submitter_key = v_submitter_key;

  IF v_limit > 0 AND v_count >= v_limit THEN
    RAISE EXCEPTION 'This form has reached its submission limit for you.' USING ERRCODE = 'P0001';
  END IF;

  v_submitted_by := pg_catalog.left(pg_catalog.btrim(COALESCE(p_submitted_by, '')), 300);

  INSERT INTO public.csw_team_form_submissions (
    form_id, team_id, submitter_key, submitted_by, answers
  )
  VALUES (
    p_form_id, p_team_id, v_submitter_key,
    NULLIF(v_submitted_by, ''), p_answers
  )
  RETURNING id, created_at INTO v_id, v_created_at;

  RETURN pg_catalog.jsonb_build_object(
    'id', v_id,
    'submittedAt', v_created_at,
    'remaining', CASE WHEN v_limit = 0 THEN NULL ELSE pg_catalog.greatest(0, v_limit - v_count - 1) END
  );
END;
$function$;

REVOKE ALL ON FUNCTION public.submit_team_form_response(text, text, text, text, jsonb)
FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.submit_team_form_response(text, text, text, text, jsonb)
TO anon, authenticated;

ALTER TABLE public.csw_custom_page_submissions
  ADD COLUMN IF NOT EXISTS submitter_key text,
  ADD COLUMN IF NOT EXISTS submitted_by text;

CREATE INDEX IF NOT EXISTS idx_csw_custom_page_submissions_page_block_submitter
ON public.csw_custom_page_submissions (page_id, block_id, submitter_key);

REVOKE INSERT ON TABLE public.csw_custom_page_submissions FROM anon, authenticated;

DROP POLICY IF EXISTS "Visitors submit published page forms" ON public.csw_custom_page_submissions;
-- INSERT is revoked from API roles; the published-page check lives in
-- submit_custom_page_form. This policy lets that SECURITY DEFINER RPC insert.
CREATE POLICY "Page form submissions insert"
ON public.csw_custom_page_submissions
FOR INSERT
TO public
WITH CHECK (true);

CREATE OR REPLACE FUNCTION public.submit_custom_page_form(
  p_page_id text,
  p_block_id text,
  p_submitter_key text,
  p_submitted_by text,
  p_payload jsonb
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $function$
DECLARE
  v_block jsonb;
  v_limit integer;
  v_count integer;
  v_submitter_key text;
  v_submitted_by text;
  v_id uuid;
  v_created_at timestamp with time zone;
BEGIN
  IF p_payload IS NULL OR pg_catalog.jsonb_typeof(p_payload) <> 'object' OR pg_catalog.pg_column_size(p_payload) > 20000 THEN
    RAISE EXCEPTION 'The form answers are invalid.' USING ERRCODE = 'P0001';
  END IF;
  IF char_length(COALESCE(p_page_id, '')) NOT BETWEEN 1 AND 100
     OR char_length(COALESCE(p_block_id, '')) NOT BETWEEN 1 AND 100 THEN
    RAISE EXCEPTION 'The form could not be found.' USING ERRCODE = 'P0001';
  END IF;

  SELECT block.value
  INTO v_block
  FROM public.csw_custom_pages AS page
  CROSS JOIN LATERAL pg_catalog.jsonb_array_elements(
    CASE
      WHEN pg_catalog.jsonb_typeof(page.blocks) = 'array'
        THEN page.blocks
      ELSE '[]'::jsonb
    END
  ) AS block(value)
  WHERE page.id = p_page_id
    AND page.status = 'published'
    AND block.value ->> 'id' = p_block_id
    AND block.value ->> 'type' = 'form'
  LIMIT 1;

  IF v_block IS NULL THEN
    RAISE EXCEPTION 'This form is no longer available.' USING ERRCODE = 'P0001';
  END IF;

  IF auth.uid() IS NOT NULL THEN
    v_submitter_key := auth.uid()::text;
  ELSE
    v_submitter_key := pg_catalog.left(pg_catalog.btrim(COALESCE(p_submitter_key, '')), 200);
    IF char_length(v_submitter_key) < 8 THEN
      RAISE EXCEPTION 'A valid browser submission key is required.' USING ERRCODE = 'P0001';
    END IF;
  END IF;

  v_limit := CASE
    WHEN COALESCE(v_block ->> 'submissionLimit', '') ~ '^[0-9]+$'
      THEN pg_catalog.least(100, (v_block ->> 'submissionLimit')::numeric)::integer
    ELSE 0
  END;

  SELECT pg_catalog.count(*)
  INTO v_count
  FROM public.csw_custom_page_submissions
  WHERE page_id = p_page_id
    AND block_id = p_block_id
    AND submitter_key = v_submitter_key;

  IF v_limit > 0 AND v_count >= v_limit THEN
    RAISE EXCEPTION 'This form has reached its submission limit for you.' USING ERRCODE = 'P0001';
  END IF;

  v_submitted_by := pg_catalog.left(pg_catalog.btrim(COALESCE(p_submitted_by, '')), 300);

  INSERT INTO public.csw_custom_page_submissions (
    page_id, block_id, payload, submitter_key, submitted_by
  )
  VALUES (
    p_page_id, p_block_id, p_payload, v_submitter_key, NULLIF(v_submitted_by, '')
  )
  RETURNING id, created_at INTO v_id, v_created_at;

  RETURN pg_catalog.jsonb_build_object(
    'id', v_id,
    'submittedAt', v_created_at,
    'remaining', CASE WHEN v_limit = 0 THEN NULL ELSE pg_catalog.greatest(0, v_limit - v_count - 1) END
  );
END;
$function$;

REVOKE ALL ON FUNCTION public.submit_custom_page_form(text, text, text, text, jsonb)
FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.submit_custom_page_form(text, text, text, text, jsonb)
TO anon, authenticated;

CREATE OR REPLACE FUNCTION public.save_team_form(p_team_id text, p_form jsonb)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $function$
DECLARE
  v_payload jsonb;
  v_existing jsonb;
  v_form jsonb;
  v_forms jsonb;
  v_id text;
  v_limit integer;
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'Sign in to manage forms.' USING ERRCODE = '42501';
  END IF;
  IF pg_catalog.char_length(COALESCE(p_team_id, '')) NOT BETWEEN 1 AND 100 THEN
    RAISE EXCEPTION 'The sport could not be found.' USING ERRCODE = 'P0001';
  END IF;
  IF NOT (public.is_csw_ad_user() OR public.can_manage_csw_team(p_team_id)) THEN
    RAISE EXCEPTION 'You can only manage forms for your assigned sports.' USING ERRCODE = '42501';
  END IF;
  IF p_form IS NULL OR pg_catalog.jsonb_typeof(p_form) <> 'object'
     OR pg_catalog.pg_column_size(p_form) > 50000 THEN
    RAISE EXCEPTION 'The form details are invalid.' USING ERRCODE = 'P0001';
  END IF;

  v_id := pg_catalog.left(pg_catalog.nullif(pg_catalog.btrim(p_form ->> 'id'), ''), 100);
  IF v_id IS NULL THEN
    RAISE EXCEPTION 'The form could not be found.' USING ERRCODE = 'P0001';
  END IF;
  IF pg_catalog.char_length(pg_catalog.btrim(COALESCE(p_form ->> 'title', ''))) NOT BETWEEN 1 AND 120 THEN
    RAISE EXCEPTION 'The form title is invalid.' USING ERRCODE = 'P0001';
  END IF;
  IF pg_catalog.jsonb_typeof(p_form -> 'questions') IS DISTINCT FROM 'array'
     OR pg_catalog.jsonb_array_length(p_form -> 'questions') NOT BETWEEN 1 AND 25 THEN
    RAISE EXCEPTION 'The form must have between 1 and 25 questions.' USING ERRCODE = 'P0001';
  END IF;
  IF p_form ? 'submissionLimit' AND COALESCE(p_form ->> 'submissionLimit', '') !~ '^[0-9]+$' THEN
    RAISE EXCEPTION 'The submission limit must be a whole number.' USING ERRCODE = 'P0001';
  END IF;
  v_limit := CASE WHEN COALESCE(p_form ->> 'submissionLimit', '') ~ '^[0-9]+$'
    THEN pg_catalog.least(100, (p_form ->> 'submissionLimit')::numeric)::integer ELSE 0 END;

  SELECT payload INTO v_payload FROM public.csw_forces_state WHERE id = 'primary';
  IF v_payload IS NULL THEN
    RAISE EXCEPTION 'The form could not be saved.' USING ERRCODE = 'P0001';
  END IF;

  SELECT item.value INTO v_existing
  FROM pg_catalog.jsonb_array_elements(
    CASE WHEN pg_catalog.jsonb_typeof(v_payload -> 'teamForms') = 'array'
      THEN v_payload -> 'teamForms' ELSE '[]'::jsonb END
  ) AS item(value)
  WHERE item.value ->> 'id' = v_id
  LIMIT 1;

  IF v_existing IS NOT NULL AND v_existing ->> 'teamId' IS DISTINCT FROM p_team_id THEN
    RAISE EXCEPTION 'The form belongs to another sport.' USING ERRCODE = '42501';
  END IF;

  v_form := (p_form - 'responses') || pg_catalog.jsonb_build_object(
    'id', v_id,
    'teamId', p_team_id,
    'audience', CASE WHEN p_form ->> 'audience' = 'SIGNED_IN' THEN 'SIGNED_IN' ELSE 'PUBLIC' END,
    'title', pg_catalog.left(pg_catalog.btrim(p_form ->> 'title'), 120),
    'description', pg_catalog.left(COALESCE(p_form ->> 'description', ''), 2000),
    'submissionLimit', v_limit,
    'questions', p_form -> 'questions',
    'createdAt', COALESCE(
      pg_catalog.nullif(p_form ->> 'createdAt', ''),
      v_existing ->> 'createdAt',
      pg_catalog.to_char(pg_catalog.now(), 'Mon DD, YYYY')
    )
  );

  SELECT pg_catalog.coalesce(
    pg_catalog.jsonb_agg(CASE WHEN item.value ->> 'id' = v_id THEN v_form ELSE item.value END),
    '[]'::jsonb
  )
  INTO v_forms
  FROM pg_catalog.jsonb_array_elements(
    CASE WHEN pg_catalog.jsonb_typeof(v_payload -> 'teamForms') = 'array'
      THEN v_payload -> 'teamForms' ELSE '[]'::jsonb END
  ) AS item(value);

  IF v_existing IS NULL THEN
    v_forms := v_forms || pg_catalog.jsonb_build_array(v_form);
  END IF;

  UPDATE public.csw_forces_state
  SET payload = pg_catalog.jsonb_set(v_payload, '{teamForms}', v_forms, true)
      || pg_catalog.jsonb_build_object(
        'lastUpdated', (EXTRACT(EPOCH FROM pg_catalog.clock_timestamp()) * 1000)::bigint
      ),
      updated_at = pg_catalog.now()
  WHERE id = 'primary';

  RETURN v_form;
END;
$function$;

REVOKE ALL ON FUNCTION public.save_team_form(text, jsonb)
FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.save_team_form(text, jsonb) TO authenticated;

CREATE OR REPLACE FUNCTION public.delete_team_form(p_form_id text)
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $function$
DECLARE
  v_payload jsonb;
  v_existing jsonb;
  v_forms jsonb;
  v_team_id text;
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'Sign in to manage forms.' USING ERRCODE = '42501';
  END IF;
  IF pg_catalog.char_length(COALESCE(p_form_id, '')) NOT BETWEEN 1 AND 100 THEN
    RETURN false;
  END IF;

  SELECT payload INTO v_payload FROM public.csw_forces_state WHERE id = 'primary';
  IF v_payload IS NULL THEN
    RETURN false;
  END IF;

  SELECT item.value INTO v_existing
  FROM pg_catalog.jsonb_array_elements(
    CASE WHEN pg_catalog.jsonb_typeof(v_payload -> 'teamForms') = 'array'
      THEN v_payload -> 'teamForms' ELSE '[]'::jsonb END
  ) AS item(value)
  WHERE item.value ->> 'id' = p_form_id
  LIMIT 1;

  IF v_existing IS NULL THEN
    RETURN false;
  END IF;

  v_team_id := v_existing ->> 'teamId';
  IF NOT (public.is_csw_ad_user() OR public.can_manage_csw_team(v_team_id)) THEN
    RAISE EXCEPTION 'You can only manage forms for your assigned sports.' USING ERRCODE = '42501';
  END IF;

  SELECT pg_catalog.coalesce(pg_catalog.jsonb_agg(item.value), '[]'::jsonb)
  INTO v_forms
  FROM pg_catalog.jsonb_array_elements(
    CASE WHEN pg_catalog.jsonb_typeof(v_payload -> 'teamForms') = 'array'
      THEN v_payload -> 'teamForms' ELSE '[]'::jsonb END
  ) AS item(value)
  WHERE item.value ->> 'id' <> p_form_id;

  UPDATE public.csw_forces_state
  SET payload = pg_catalog.jsonb_set(v_payload, '{teamForms}', v_forms, true)
      || pg_catalog.jsonb_build_object(
        'lastUpdated', (EXTRACT(EPOCH FROM pg_catalog.clock_timestamp()) * 1000)::bigint
      ),
      updated_at = pg_catalog.now()
  WHERE id = 'primary';

  DELETE FROM public.csw_team_form_submissions WHERE form_id = p_form_id;
  RETURN true;
END;
$function$;

REVOKE ALL ON FUNCTION public.delete_team_form(text)
FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.delete_team_form(text) TO authenticated;

INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES (
  'form-uploads',
  'form-uploads',
  true,
  26214400,
  ARRAY[
    'image/jpeg', 'image/png', 'image/webp', 'image/gif', 'image/heic', 'image/heif',
    'video/mp4', 'video/webm', 'video/quicktime',
    'application/pdf',
    'application/msword',
    'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    'application/vnd.ms-excel',
    'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    'application/vnd.ms-powerpoint',
    'application/vnd.openxmlformats-officedocument.presentationml.presentation',
    'text/plain', 'text/csv',
    'application/zip'
  ]
)
ON CONFLICT (id) DO UPDATE SET
  public = EXCLUDED.public,
  file_size_limit = EXCLUDED.file_size_limit,
  allowed_mime_types = EXCLUDED.allowed_mime_types;

DROP POLICY IF EXISTS "Public reads form uploads" ON storage.objects;
CREATE POLICY "Public reads form uploads"
ON storage.objects
FOR SELECT
TO anon, authenticated
USING (bucket_id = 'form-uploads');

DROP POLICY IF EXISTS "Visitors upload form files" ON storage.objects;
CREATE POLICY "Visitors upload form files"
ON storage.objects
FOR INSERT
TO anon, authenticated
WITH CHECK (
  bucket_id = 'form-uploads'
  AND (name LIKE 'team-forms/%' OR name LIKE 'page-forms/%')
);

DROP POLICY IF EXISTS "Staff delete form uploads" ON storage.objects;
CREATE POLICY "Staff delete form uploads"
ON storage.objects
FOR DELETE
TO authenticated
USING (
  bucket_id = 'form-uploads'
  AND (
    public.is_csw_ad_user()
    OR (name LIKE 'team-forms/%' AND public.can_manage_csw_team(pg_catalog.split_part(name, '/', 2)))
  )
);

NOTIFY pgrst, 'reload schema';
