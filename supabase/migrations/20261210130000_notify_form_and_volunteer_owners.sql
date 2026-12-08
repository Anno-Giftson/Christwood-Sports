-- Notify the staff member who created a form or published a volunteer event
-- when a response or signup arrives. Legacy rows without an owner keep the
-- existing team/admin notification fallback.

CREATE OR REPLACE FUNCTION public.csw_notify_user(
  p_user_id uuid,
  p_kind text,
  p_title text,
  p_body text,
  p_link text
)
RETURNS integer
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $function$
DECLARE
  v_count integer;
BEGIN
  IF p_user_id IS NULL THEN
    RETURN 0;
  END IF;

  INSERT INTO public.csw_user_notifications (user_id, kind, title, body, link)
  SELECT profile.id,
         pg_catalog.left(COALESCE(p_kind, 'general'), 40),
         pg_catalog.left(COALESCE(p_title, 'Christwood Athletics'), 160),
         pg_catalog.left(COALESCE(p_body, ''), 1000),
         pg_catalog.left(COALESCE(p_link, ''), 500)
  FROM public.csw_profiles AS profile
  WHERE profile.id = p_user_id;

  GET DIAGNOSTICS v_count = ROW_COUNT;
  RETURN v_count;
END;
$function$;

REVOKE ALL ON FUNCTION public.csw_notify_user(uuid, text, text, text, text)
FROM PUBLIC, anon, authenticated;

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
  v_creator_id uuid;
  v_audience text;
  v_limit integer;
  v_total_limit integer;
  v_count integer;
  v_total_count integer;
  v_submitter_key text;
  v_submitted_by text;
  v_id uuid;
  v_created_at timestamp with time zone;
  v_opens_at timestamp with time zone;
  v_closes_at timestamp with time zone;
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

  SELECT profile.id
  INTO v_creator_id
  FROM public.csw_profiles AS profile
  WHERE profile.id::text = v_form ->> 'createdBy'
  LIMIT 1;

  v_audience := COALESCE(v_form ->> 'audience', 'PUBLIC');
  IF v_audience NOT IN ('PUBLIC', 'SIGNED_IN') THEN
    RAISE EXCEPTION 'This form is no longer available.' USING ERRCODE = 'P0001';
  END IF;
  IF v_audience = 'SIGNED_IN' AND auth.uid() IS NULL THEN
    RAISE EXCEPTION 'Sign in to submit this form.' USING ERRCODE = 'P0001';
  END IF;

  BEGIN
    v_opens_at := NULLIF(v_form ->> 'opensAt', '')::timestamp with time zone;
  EXCEPTION WHEN others THEN
    v_opens_at := NULL;
  END;
  BEGIN
    v_closes_at := NULLIF(v_form ->> 'closesAt', '')::timestamp with time zone;
  EXCEPTION WHEN others THEN
    v_closes_at := NULL;
  END;
  IF v_opens_at IS NOT NULL AND pg_catalog.now() < v_opens_at THEN
    RAISE EXCEPTION 'This form is not open yet.' USING ERRCODE = 'P0001';
  END IF;
  IF v_closes_at IS NOT NULL AND pg_catalog.now() > v_closes_at THEN
    RAISE EXCEPTION 'This form is closed.' USING ERRCODE = 'P0001';
  END IF;

  -- Serialize submissions per form so concurrent visitors cannot exceed the total cap.
  PERFORM pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(p_form_id, 0));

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
      THEN least(100, (v_form ->> 'submissionLimit')::numeric)::integer
    ELSE 0
  END;
  v_total_limit := CASE
    WHEN COALESCE(v_form ->> 'totalLimit', '') ~ '^[0-9]+$'
      THEN least(5000, (v_form ->> 'totalLimit')::numeric)::integer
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

  SELECT pg_catalog.count(*)
  INTO v_total_count
  FROM public.csw_team_form_submissions
  WHERE form_id = p_form_id;

  IF v_total_limit > 0 AND v_total_count >= v_total_limit THEN
    RAISE EXCEPTION 'This form has reached its total submission limit.' USING ERRCODE = 'P0001';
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

  BEGIN
    IF v_creator_id IS NOT NULL THEN
      PERFORM public.csw_notify_user(
        v_creator_id,
        'form_submission',
        'New form response',
        pg_catalog.left(COALESCE(v_form ->> 'title', 'Team form') || ' received a new response.', 1000),
        './?form=' || p_form_id
      );
    ELSE
      PERFORM public.csw_notify_team_staff(
        p_team_id,
        'form_submission',
        'New form response',
        pg_catalog.left(COALESCE(v_form ->> 'title', 'Team form') || ' received a new response.', 1000),
        './?form=' || p_form_id
      );
    END IF;
  EXCEPTION WHEN others THEN
    NULL;
  END;

  RETURN pg_catalog.jsonb_build_object(
    'id', v_id,
    'submittedAt', v_created_at,
    'remaining', CASE WHEN v_limit = 0 THEN NULL ELSE greatest(0, v_limit - v_count - 1) END,
    'totalRemaining', CASE WHEN v_total_limit = 0 THEN NULL ELSE greatest(0, v_total_limit - v_total_count - 1) END
  );
END;
$function$;

REVOKE ALL ON FUNCTION public.submit_team_form_response(text, text, text, text, jsonb)
FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.submit_team_form_response(text, text, text, text, jsonb)
TO anon, authenticated;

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
  v_creator_id uuid;
  v_page_title text;
  v_limit integer;
  v_total_limit integer;
  v_count integer;
  v_total_count integer;
  v_submitter_key text;
  v_submitted_by text;
  v_id uuid;
  v_created_at timestamp with time zone;
  v_opens_at timestamp with time zone;
  v_closes_at timestamp with time zone;
BEGIN
  IF p_payload IS NULL OR pg_catalog.jsonb_typeof(p_payload) <> 'object' OR pg_catalog.pg_column_size(p_payload) > 20000 THEN
    RAISE EXCEPTION 'The form answers are invalid.' USING ERRCODE = 'P0001';
  END IF;
  IF char_length(COALESCE(p_page_id, '')) NOT BETWEEN 1 AND 100
     OR char_length(COALESCE(p_block_id, '')) NOT BETWEEN 1 AND 100 THEN
    RAISE EXCEPTION 'The form could not be found.' USING ERRCODE = 'P0001';
  END IF;

  SELECT block.value, page.created_by, page.title
  INTO v_block, v_creator_id, v_page_title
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

  BEGIN
    v_opens_at := NULLIF(v_block ->> 'opensAt', '')::timestamp with time zone;
  EXCEPTION WHEN others THEN
    v_opens_at := NULL;
  END;
  BEGIN
    v_closes_at := NULLIF(v_block ->> 'closesAt', '')::timestamp with time zone;
  EXCEPTION WHEN others THEN
    v_closes_at := NULL;
  END;
  IF v_opens_at IS NOT NULL AND pg_catalog.now() < v_opens_at THEN
    RAISE EXCEPTION 'This form is not open yet.' USING ERRCODE = 'P0001';
  END IF;
  IF v_closes_at IS NOT NULL AND pg_catalog.now() > v_closes_at THEN
    RAISE EXCEPTION 'This form is closed.' USING ERRCODE = 'P0001';
  END IF;

  PERFORM pg_catalog.pg_advisory_xact_lock(
    pg_catalog.hashtextextended(p_page_id || ':' || p_block_id, 0)
  );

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
      THEN least(100, (v_block ->> 'submissionLimit')::numeric)::integer
    ELSE 0
  END;
  v_total_limit := CASE
    WHEN COALESCE(v_block ->> 'totalLimit', '') ~ '^[0-9]+$'
      THEN least(5000, (v_block ->> 'totalLimit')::numeric)::integer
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

  SELECT pg_catalog.count(*)
  INTO v_total_count
  FROM public.csw_custom_page_submissions
  WHERE page_id = p_page_id
    AND block_id = p_block_id;

  IF v_total_limit > 0 AND v_total_count >= v_total_limit THEN
    RAISE EXCEPTION 'This form has reached its total submission limit.' USING ERRCODE = 'P0001';
  END IF;

  v_submitted_by := pg_catalog.left(pg_catalog.btrim(COALESCE(p_submitted_by, '')), 300);

  INSERT INTO public.csw_custom_page_submissions (
    page_id, block_id, payload, submitter_key, submitted_by
  )
  VALUES (
    p_page_id, p_block_id, p_payload, v_submitter_key, NULLIF(v_submitted_by, '')
  )
  RETURNING id, created_at INTO v_id, v_created_at;

  BEGIN
    IF v_creator_id IS NOT NULL THEN
      PERFORM public.csw_notify_user(
        v_creator_id,
        'page_form_submission',
        'New page form response',
        pg_catalog.left(COALESCE(v_page_title, 'A published page') || ' received a new response.', 1000),
        './?page=' || p_page_id
      );
    ELSE
      PERFORM public.csw_notify_admins(
        'page_form_submission',
        'New page form response',
        'A published page form received a new response.',
        './?page=' || p_page_id
      );
    END IF;
  EXCEPTION WHEN others THEN
    NULL;
  END;

  RETURN pg_catalog.jsonb_build_object(
    'id', v_id,
    'submittedAt', v_created_at,
    'remaining', CASE WHEN v_limit = 0 THEN NULL ELSE greatest(0, v_limit - v_count - 1) END,
    'totalRemaining', CASE WHEN v_total_limit = 0 THEN NULL ELSE greatest(0, v_total_limit - v_total_count - 1) END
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
  v_total_limit integer;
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

  v_id := pg_catalog.left(nullif(pg_catalog.btrim(p_form ->> 'id'), ''), 100);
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
  IF p_form ? 'totalLimit' AND COALESCE(p_form ->> 'totalLimit', '') !~ '^[0-9]+$' THEN
    RAISE EXCEPTION 'The total submission limit must be a whole number.' USING ERRCODE = 'P0001';
  END IF;
  v_limit := CASE WHEN COALESCE(p_form ->> 'submissionLimit', '') ~ '^[0-9]+$'
    THEN least(100, (p_form ->> 'submissionLimit')::numeric)::integer ELSE 0 END;
  v_total_limit := CASE WHEN COALESCE(p_form ->> 'totalLimit', '') ~ '^[0-9]+$'
    THEN least(5000, (p_form ->> 'totalLimit')::numeric)::integer ELSE 0 END;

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
    'createdBy', COALESCE(NULLIF(v_existing ->> 'createdBy', ''), auth.uid()::text),
    'audience', CASE WHEN p_form ->> 'audience' = 'SIGNED_IN' THEN 'SIGNED_IN' ELSE 'PUBLIC' END,
    'title', pg_catalog.left(pg_catalog.btrim(p_form ->> 'title'), 120),
    'description', pg_catalog.left(COALESCE(p_form ->> 'description', ''), 2000),
    'submissionLimit', v_limit,
    'totalLimit', v_total_limit,
    'opensAt', pg_catalog.left(COALESCE(p_form ->> 'opensAt', ''), 40),
    'closesAt', pg_catalog.left(COALESCE(p_form ->> 'closesAt', ''), 40),
    'privateUploads', COALESCE((p_form ->> 'privateUploads')::boolean, false),
    'questions', p_form -> 'questions',
    'createdAt', COALESCE(
      nullif(p_form ->> 'createdAt', ''),
      v_existing ->> 'createdAt',
      pg_catalog.to_char(pg_catalog.now(), 'Mon DD, YYYY')
    )
  );

  SELECT coalesce(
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

CREATE OR REPLACE FUNCTION public.csw_notify_volunteer_signup()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $function$
DECLARE
  v_event public.csw_volunteer_events%ROWTYPE;
  v_body text;
BEGIN
  SELECT * INTO v_event
  FROM public.csw_volunteer_events
  WHERE id = NEW.event_id;

  IF NOT FOUND THEN
    RETURN NEW;
  END IF;

  v_body := pg_catalog.left(
    NEW.name || ' signed up for ' || v_event.title || '.',
    1000
  );

  IF v_event.created_by IS NOT NULL THEN
    PERFORM public.csw_notify_user(
      v_event.created_by,
      'volunteer_signup',
      'New volunteer signup',
      v_body,
      './?volunteer=' || v_event.id::text
    );
  ELSE
    PERFORM public.csw_notify_team_staff(
      v_event.team_id,
      'volunteer_signup',
      'New volunteer signup',
      v_body,
      './?volunteer=' || v_event.id::text
    );
  END IF;

  RETURN NEW;
EXCEPTION WHEN others THEN
  RETURN NEW;
END;
$function$;

REVOKE ALL ON FUNCTION public.csw_notify_volunteer_signup()
FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS csw_notify_volunteer_signup ON public.csw_volunteer_signups;
CREATE TRIGGER csw_notify_volunteer_signup
AFTER INSERT ON public.csw_volunteer_signups
FOR EACH ROW EXECUTE FUNCTION public.csw_notify_volunteer_signup();

NOTIFY pgrst, 'reload schema';
