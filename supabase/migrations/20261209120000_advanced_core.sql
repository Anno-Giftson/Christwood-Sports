-- Parent/guardian accounts, form review workflow, private uploads,
-- form templates, in-app notifications, notification preferences, weekly
-- digest data, and retention reporting.

CREATE TABLE IF NOT EXISTS public.csw_user_preferences (
  user_id uuid PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  notification_preferences jsonb NOT NULL DEFAULT '{}'::jsonb
    CHECK (jsonb_typeof(notification_preferences) = 'object'
      AND pg_column_size(notification_preferences) <= 8000),
  attendance_lock boolean NOT NULL DEFAULT true,
  language text NOT NULL DEFAULT 'en' CHECK (language IN ('en', 'ta')),
  updated_at timestamp with time zone NOT NULL DEFAULT now()
);

ALTER TABLE public.csw_user_preferences ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.csw_user_preferences FORCE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.csw_user_preferences FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT, UPDATE ON TABLE public.csw_user_preferences TO authenticated;

DROP POLICY IF EXISTS "Users read own preferences" ON public.csw_user_preferences;
CREATE POLICY "Users read own preferences"
ON public.csw_user_preferences FOR SELECT TO authenticated
USING (user_id = (SELECT auth.uid()));

DROP POLICY IF EXISTS "Users insert own preferences" ON public.csw_user_preferences;
CREATE POLICY "Users insert own preferences"
ON public.csw_user_preferences FOR INSERT TO authenticated
WITH CHECK (user_id = (SELECT auth.uid()));

DROP POLICY IF EXISTS "Users update own preferences" ON public.csw_user_preferences;
CREATE POLICY "Users update own preferences"
ON public.csw_user_preferences FOR UPDATE TO authenticated
USING (user_id = (SELECT auth.uid()))
WITH CHECK (user_id = (SELECT auth.uid()));

CREATE TABLE IF NOT EXISTS public.csw_parent_profiles (
  id uuid PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  email text NOT NULL CHECK (char_length(email) BETWEEN 3 AND 320),
  full_name text NOT NULL CHECK (char_length(full_name) BETWEEN 1 AND 200),
  phone text CHECK (phone IS NULL OR char_length(phone) <= 100),
  created_at timestamp with time zone NOT NULL DEFAULT now()
);

ALTER TABLE public.csw_parent_profiles ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.csw_parent_profiles FORCE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.csw_parent_profiles FROM PUBLIC, anon, authenticated;
GRANT SELECT ON TABLE public.csw_parent_profiles TO authenticated;

DROP POLICY IF EXISTS "Parents read own profile" ON public.csw_parent_profiles;
CREATE POLICY "Parents read own profile"
ON public.csw_parent_profiles FOR SELECT TO authenticated
USING (id = (SELECT auth.uid()) OR public.is_csw_ad_user());

CREATE TABLE IF NOT EXISTS public.csw_parent_links (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  parent_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  student_email text NOT NULL CHECK (char_length(student_email) BETWEEN 3 AND 320),
  relationship text NOT NULL DEFAULT 'Guardian' CHECK (char_length(relationship) <= 80),
  created_at timestamp with time zone NOT NULL DEFAULT now(),
  UNIQUE (parent_id, student_email)
);

CREATE INDEX IF NOT EXISTS idx_csw_parent_links_student
ON public.csw_parent_links (lower(student_email));

ALTER TABLE public.csw_parent_links ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.csw_parent_links FORCE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.csw_parent_links FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.csw_parent_links TO authenticated;

DROP POLICY IF EXISTS "Parents read own links" ON public.csw_parent_links;
CREATE POLICY "Parents read own links"
ON public.csw_parent_links FOR SELECT TO authenticated
USING (parent_id = (SELECT auth.uid()) OR public.is_csw_ad_user());

DROP POLICY IF EXISTS "Parents manage own links" ON public.csw_parent_links;
DROP POLICY IF EXISTS "Parents update own links" ON public.csw_parent_links;
DROP POLICY IF EXISTS "Parents delete own links" ON public.csw_parent_links;
DROP POLICY IF EXISTS "ADs manage parent links" ON public.csw_parent_links;
CREATE POLICY "ADs manage parent links"
ON public.csw_parent_links FOR ALL TO authenticated
USING (public.is_csw_ad_user())
WITH CHECK (public.is_csw_ad_user());

CREATE TABLE IF NOT EXISTS public.csw_user_notifications (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  kind text NOT NULL DEFAULT 'general' CHECK (char_length(kind) <= 40),
  title text NOT NULL CHECK (char_length(title) BETWEEN 1 AND 160),
  body text NOT NULL DEFAULT '' CHECK (char_length(body) <= 1000),
  link text NOT NULL DEFAULT '' CHECK (char_length(link) <= 500),
  read_at timestamp with time zone,
  created_at timestamp with time zone NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_csw_user_notifications_user_created
ON public.csw_user_notifications (user_id, created_at DESC);

ALTER TABLE public.csw_user_notifications ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.csw_user_notifications FORCE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.csw_user_notifications FROM PUBLIC, anon, authenticated;
GRANT SELECT, UPDATE, DELETE ON TABLE public.csw_user_notifications TO authenticated;

DROP POLICY IF EXISTS "Users read own notifications" ON public.csw_user_notifications;
CREATE POLICY "Users read own notifications"
ON public.csw_user_notifications FOR SELECT TO authenticated
USING (user_id = (SELECT auth.uid()));

DROP POLICY IF EXISTS "Users update own notifications" ON public.csw_user_notifications;
CREATE POLICY "Users update own notifications"
ON public.csw_user_notifications FOR UPDATE TO authenticated
USING (user_id = (SELECT auth.uid()))
WITH CHECK (user_id = (SELECT auth.uid()));

DROP POLICY IF EXISTS "Users delete own notifications" ON public.csw_user_notifications;
CREATE POLICY "Users delete own notifications"
ON public.csw_user_notifications FOR DELETE TO authenticated
USING (user_id = (SELECT auth.uid()));

CREATE OR REPLACE FUNCTION public.csw_notify_team_staff(
  p_team_id text,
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
  INSERT INTO public.csw_user_notifications (user_id, kind, title, body, link)
  SELECT profile.id,
         pg_catalog.left(COALESCE(p_kind, 'general'), 40),
         pg_catalog.left(COALESCE(p_title, 'Christwood Athletics'), 160),
         pg_catalog.left(COALESCE(p_body, ''), 1000),
         pg_catalog.left(COALESCE(p_link, ''), 500)
  FROM public.csw_profiles AS profile
  WHERE profile.role = 'AD'
     OR (
       profile.role = 'COACH'
       AND (
         profile.team_id = p_team_id
         OR p_team_id = ANY(COALESCE(profile.assigned_team_ids, ARRAY[]::text[]))
       )
     );
  GET DIAGNOSTICS v_count = ROW_COUNT;
  RETURN v_count;
END;
$function$;

REVOKE ALL ON FUNCTION public.csw_notify_team_staff(text, text, text, text, text)
FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION public.csw_notify_admins(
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
  INSERT INTO public.csw_user_notifications (user_id, kind, title, body, link)
  SELECT profile.id,
         pg_catalog.left(COALESCE(p_kind, 'general'), 40),
         pg_catalog.left(COALESCE(p_title, 'Christwood Athletics'), 160),
         pg_catalog.left(COALESCE(p_body, ''), 1000),
         pg_catalog.left(COALESCE(p_link, ''), 500)
  FROM public.csw_profiles AS profile
  WHERE profile.role = 'AD';
  GET DIAGNOSTICS v_count = ROW_COUNT;
  RETURN v_count;
END;
$function$;

REVOKE ALL ON FUNCTION public.csw_notify_admins(text, text, text, text)
FROM PUBLIC, anon, authenticated;

ALTER TABLE public.csw_team_form_submissions
  ADD COLUMN IF NOT EXISTS status text NOT NULL DEFAULT 'new'
    CHECK (status IN ('new', 'in_review', 'approved', 'needs_info', 'denied')),
  ADD COLUMN IF NOT EXISTS reviewer_id uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS review_notes text
    CHECK (review_notes IS NULL OR char_length(review_notes) <= 2000),
  ADD COLUMN IF NOT EXISTS reviewed_at timestamp with time zone,
  ADD COLUMN IF NOT EXISTS follow_up_at timestamp with time zone;

CREATE INDEX IF NOT EXISTS idx_csw_team_form_submissions_status
ON public.csw_team_form_submissions (form_id, status, created_at DESC);

GRANT UPDATE ON TABLE public.csw_team_form_submissions TO authenticated;

DROP POLICY IF EXISTS "Staff update team form submissions" ON public.csw_team_form_submissions;
CREATE POLICY "Staff update team form submissions"
ON public.csw_team_form_submissions FOR UPDATE TO authenticated
USING (public.is_csw_ad_user() OR public.can_manage_csw_team(team_id))
WITH CHECK (public.is_csw_ad_user() OR public.can_manage_csw_team(team_id));

ALTER TABLE public.csw_custom_page_submissions
  ADD COLUMN IF NOT EXISTS status text NOT NULL DEFAULT 'new'
    CHECK (status IN ('new', 'in_review', 'approved', 'needs_info', 'denied')),
  ADD COLUMN IF NOT EXISTS reviewer_id uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS review_notes text
    CHECK (review_notes IS NULL OR char_length(review_notes) <= 2000),
  ADD COLUMN IF NOT EXISTS reviewed_at timestamp with time zone,
  ADD COLUMN IF NOT EXISTS follow_up_at timestamp with time zone;

GRANT UPDATE ON TABLE public.csw_custom_page_submissions TO authenticated;

DROP POLICY IF EXISTS "ADs update page form submissions" ON public.csw_custom_page_submissions;
CREATE POLICY "ADs update page form submissions"
ON public.csw_custom_page_submissions FOR UPDATE TO authenticated
USING (public.is_csw_ad_user())
WITH CHECK (public.is_csw_ad_user());

CREATE TABLE IF NOT EXISTS public.csw_form_templates (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  team_id text,
  name text NOT NULL CHECK (char_length(name) BETWEEN 1 AND 120),
  description text NOT NULL DEFAULT '' CHECK (char_length(description) <= 2000),
  questions jsonb NOT NULL
    CHECK (jsonb_typeof(questions) = 'array'
      AND jsonb_array_length(questions) BETWEEN 1 AND 25
      AND pg_column_size(questions) <= 40000),
  is_shared boolean NOT NULL DEFAULT false,
  created_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  created_at timestamp with time zone NOT NULL DEFAULT now(),
  updated_at timestamp with time zone NOT NULL DEFAULT now()
);

ALTER TABLE public.csw_form_templates ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.csw_form_templates FORCE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.csw_form_templates FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.csw_form_templates TO authenticated;

DROP POLICY IF EXISTS "Staff read form templates" ON public.csw_form_templates;
CREATE POLICY "Staff read form templates"
ON public.csw_form_templates FOR SELECT TO authenticated
USING (
  public.is_csw_ad_user()
  OR created_by = (SELECT auth.uid())
  OR (team_id IS NOT NULL AND public.can_manage_csw_team(team_id))
  OR is_shared
);

DROP POLICY IF EXISTS "Staff create form templates" ON public.csw_form_templates;
CREATE POLICY "Staff create form templates"
ON public.csw_form_templates FOR INSERT TO authenticated
WITH CHECK (
  created_by = (SELECT auth.uid())
  AND (
    public.is_csw_ad_user()
    OR (team_id IS NOT NULL AND public.can_manage_csw_team(team_id))
  )
);

DROP POLICY IF EXISTS "Staff update form templates" ON public.csw_form_templates;
CREATE POLICY "Staff update form templates"
ON public.csw_form_templates FOR UPDATE TO authenticated
USING (
  public.is_csw_ad_user()
  OR created_by = (SELECT auth.uid())
  OR (team_id IS NOT NULL AND public.can_manage_csw_team(team_id))
)
WITH CHECK (
  public.is_csw_ad_user()
  OR created_by = (SELECT auth.uid())
  OR (team_id IS NOT NULL AND public.can_manage_csw_team(team_id))
);

DROP POLICY IF EXISTS "Staff delete form templates" ON public.csw_form_templates;
CREATE POLICY "Staff delete form templates"
ON public.csw_form_templates FOR DELETE TO authenticated
USING (
  public.is_csw_ad_user()
  OR created_by = (SELECT auth.uid())
  OR (team_id IS NOT NULL AND public.can_manage_csw_team(team_id))
);

INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES (
  'form-private-uploads',
  'form-private-uploads',
  false,
  26214400,
  ARRAY['image/jpeg', 'image/png', 'image/webp', 'image/gif', 'video/mp4', 'video/quicktime',
        'application/pdf', 'application/msword',
        'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
        'application/vnd.ms-excel',
        'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
        'application/vnd.ms-powerpoint',
        'application/vnd.openxmlformats-officedocument.presentationml.presentation',
        'text/plain', 'text/csv']
)
ON CONFLICT (id) DO UPDATE SET
  public = EXCLUDED.public,
  file_size_limit = EXCLUDED.file_size_limit,
  allowed_mime_types = EXCLUDED.allowed_mime_types;

DROP POLICY IF EXISTS "Form private uploads insert" ON storage.objects;
CREATE POLICY "Form private uploads insert"
ON storage.objects FOR INSERT TO anon, authenticated
WITH CHECK (
  bucket_id = 'form-private-uploads'
  AND (storage.foldername(name))[1] = 'team-forms'
  AND pg_catalog.array_length(storage.foldername(name), 1) >= 3
);

DROP POLICY IF EXISTS "Staff read form private uploads" ON storage.objects;
CREATE POLICY "Staff read form private uploads"
ON storage.objects FOR SELECT TO authenticated
USING (
  bucket_id = 'form-private-uploads'
  AND (
    public.is_csw_ad_user()
    OR (
      (storage.foldername(name))[1] = 'team-forms'
      AND public.can_manage_csw_team((storage.foldername(name))[2])
    )
  )
);

DROP POLICY IF EXISTS "Staff delete form private uploads" ON storage.objects;
CREATE POLICY "Staff delete form private uploads"
ON storage.objects FOR DELETE TO authenticated
USING (
  bucket_id = 'form-private-uploads'
  AND (
    public.is_csw_ad_user()
    OR (
      (storage.foldername(name))[1] = 'team-forms'
      AND public.can_manage_csw_team((storage.foldername(name))[2])
    )
  )
);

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
      THEN pg_catalog.least(100, (v_form ->> 'submissionLimit')::numeric)::integer
    ELSE 0
  END;
  v_total_limit := CASE
    WHEN COALESCE(v_form ->> 'totalLimit', '') ~ '^[0-9]+$'
      THEN pg_catalog.least(5000, (v_form ->> 'totalLimit')::numeric)::integer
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
    PERFORM public.csw_notify_team_staff(
      p_team_id,
      'form_submission',
      'New form response',
      pg_catalog.left(COALESCE(v_form ->> 'title', 'Team form') || ' received a new response.', 1000),
      './?form=' || p_form_id
    );
  EXCEPTION WHEN others THEN
    NULL;
  END;

  RETURN pg_catalog.jsonb_build_object(
    'id', v_id,
    'submittedAt', v_created_at,
    'remaining', CASE WHEN v_limit = 0 THEN NULL ELSE pg_catalog.greatest(0, v_limit - v_count - 1) END,
    'totalRemaining', CASE WHEN v_total_limit = 0 THEN NULL ELSE pg_catalog.greatest(0, v_total_limit - v_total_count - 1) END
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
      THEN pg_catalog.least(100, (v_block ->> 'submissionLimit')::numeric)::integer
    ELSE 0
  END;
  v_total_limit := CASE
    WHEN COALESCE(v_block ->> 'totalLimit', '') ~ '^[0-9]+$'
      THEN pg_catalog.least(5000, (v_block ->> 'totalLimit')::numeric)::integer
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
    PERFORM public.csw_notify_admins(
      'page_form_submission',
      'New page form response',
      'A published page form received a new response.',
      './?page=' || p_page_id
    );
  EXCEPTION WHEN others THEN
    NULL;
  END;

  RETURN pg_catalog.jsonb_build_object(
    'id', v_id,
    'submittedAt', v_created_at,
    'remaining', CASE WHEN v_limit = 0 THEN NULL ELSE pg_catalog.greatest(0, v_limit - v_count - 1) END,
    'totalRemaining', CASE WHEN v_total_limit = 0 THEN NULL ELSE pg_catalog.greatest(0, v_total_limit - v_total_count - 1) END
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
  IF p_form ? 'totalLimit' AND COALESCE(p_form ->> 'totalLimit', '') !~ '^[0-9]+$' THEN
    RAISE EXCEPTION 'The total submission limit must be a whole number.' USING ERRCODE = 'P0001';
  END IF;
  v_limit := CASE WHEN COALESCE(p_form ->> 'submissionLimit', '') ~ '^[0-9]+$'
    THEN pg_catalog.least(100, (p_form ->> 'submissionLimit')::numeric)::integer ELSE 0 END;
  v_total_limit := CASE WHEN COALESCE(p_form ->> 'totalLimit', '') ~ '^[0-9]+$'
    THEN pg_catalog.least(5000, (p_form ->> 'totalLimit')::numeric)::integer ELSE 0 END;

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
    'totalLimit', v_total_limit,
    'opensAt', pg_catalog.left(COALESCE(p_form ->> 'opensAt', ''), 40),
    'closesAt', pg_catalog.left(COALESCE(p_form ->> 'closesAt', ''), 40),
    'privateUploads', COALESCE((p_form ->> 'privateUploads')::boolean, false),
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

CREATE OR REPLACE FUNCTION public.get_csw_parent_dashboard()
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $function$
DECLARE
  v_parent public.csw_parent_profiles%ROWTYPE;
  v_students jsonb;
  v_team_ids text[];
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'Sign in as a parent or guardian.' USING ERRCODE = '42501';
  END IF;

  SELECT * INTO v_parent FROM public.csw_parent_profiles WHERE id = auth.uid();
  IF NOT FOUND THEN
    RAISE EXCEPTION 'This account is not a parent account.' USING ERRCODE = '42501';
  END IF;

  SELECT COALESCE(pg_catalog.jsonb_agg(student.value), '[]'::jsonb)
  INTO v_students
  FROM (
    SELECT DISTINCT ON (lower(link.student_email))
      pg_catalog.jsonb_build_object(
        'email', lower(link.student_email),
        'name', COALESCE(profile.full_name, link.student_email),
        'grade', profile.grade,
        'studentId', profile.id,
        'relationship', link.relationship
      ) AS value
    FROM public.csw_parent_links AS link
    LEFT JOIN public.csw_profiles AS profile
      ON lower(profile.email) = lower(link.student_email)
    WHERE link.parent_id = auth.uid()
    ORDER BY lower(link.student_email), link.created_at ASC
  ) AS student;

  SELECT COALESCE(pg_catalog.array_agg(DISTINCT team.value ->> 'id'), ARRAY[]::text[])
  INTO v_team_ids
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
    AND EXISTS (
      SELECT 1
      FROM public.csw_parent_links AS link
      WHERE link.parent_id = auth.uid()
        AND lower(link.student_email) = lower(player.value ->> 'email')
    );

  RETURN pg_catalog.jsonb_build_object(
    'parent', pg_catalog.jsonb_build_object(
      'id', v_parent.id,
      'name', v_parent.full_name,
      'email', v_parent.email,
      'phone', v_parent.phone
    ),
    'students', v_students,
    'teamIds', COALESCE(v_team_ids, ARRAY[]::text[]),
    'teams', COALESCE((
      SELECT pg_catalog.jsonb_agg(pg_catalog.jsonb_build_object(
        'id', team.value ->> 'id',
        'name', team.value ->> 'name',
        'season', team.value ->> 'season',
        'coach', team.value ->> 'coach',
        'email', team.value ->> 'email'
      ))
      FROM public.csw_forces_state AS state_row
      CROSS JOIN LATERAL pg_catalog.jsonb_array_elements(
        CASE WHEN pg_catalog.jsonb_typeof(state_row.payload -> 'teams') = 'array'
          THEN state_row.payload -> 'teams' ELSE '[]'::jsonb END
      ) AS team(value)
      WHERE state_row.id = 'primary'
        AND team.value ->> 'id' = ANY(v_team_ids)
    ), '[]'::jsonb),
    'games', COALESCE((
      SELECT pg_catalog.jsonb_agg(game.value ORDER BY game.value ->> 'date')
      FROM public.csw_forces_state AS state_row
      CROSS JOIN LATERAL pg_catalog.jsonb_array_elements(
        CASE WHEN pg_catalog.jsonb_typeof(state_row.payload -> 'games') = 'array'
          THEN state_row.payload -> 'games' ELSE '[]'::jsonb END
      ) AS game(value)
      WHERE state_row.id = 'primary'
        AND game.value ->> 'teamId' = ANY(v_team_ids)
    ), '[]'::jsonb),
    'practices', COALESCE((
      SELECT pg_catalog.jsonb_agg(practice.value ORDER BY practice.value ->> 'date')
      FROM public.csw_forces_state AS state_row
      CROSS JOIN LATERAL pg_catalog.jsonb_array_elements(
        CASE WHEN pg_catalog.jsonb_typeof(state_row.payload -> 'practices') = 'array'
          THEN state_row.payload -> 'practices' ELSE '[]'::jsonb END
      ) AS practice(value)
      WHERE state_row.id = 'primary'
        AND practice.value ->> 'teamId' = ANY(v_team_ids)
    ), '[]'::jsonb),
    'forms', COALESCE((
      SELECT pg_catalog.jsonb_agg(form.value - 'responses')
      FROM public.csw_forces_state AS state_row
      CROSS JOIN LATERAL pg_catalog.jsonb_array_elements(
        CASE WHEN pg_catalog.jsonb_typeof(state_row.payload -> 'teamForms') = 'array'
          THEN state_row.payload -> 'teamForms' ELSE '[]'::jsonb END
      ) AS form(value)
      WHERE state_row.id = 'primary'
        AND form.value ->> 'teamId' = ANY(v_team_ids)
        AND COALESCE(form.value ->> 'audience', 'PUBLIC') IN ('PUBLIC', 'SIGNED_IN')
    ), '[]'::jsonb),
    'attendance', COALESCE((
      SELECT pg_catalog.jsonb_agg(pg_catalog.jsonb_build_object(
        'practiceId', attendance.practice_id,
        'teamId', attendance.team_id,
        'studentEmail', attendance.student_email,
        'status', attendance.status,
        'practiceDate', practice.practice_date,
        'practiceTime', practice.practice_time,
        'location', practice.location
      ) ORDER BY practice.practice_date DESC)
      FROM public.csw_practice_attendance AS attendance
      LEFT JOIN public.csw_practices AS practice
        ON practice.id = attendance.practice_id AND practice.team_id = attendance.team_id
      WHERE attendance.team_id = ANY(v_team_ids)
        AND EXISTS (
          SELECT 1 FROM public.csw_parent_links AS link
          WHERE link.parent_id = auth.uid()
            AND lower(link.student_email) = lower(attendance.student_email)
        )
    ), '[]'::jsonb)
  );
END;
$function$;

REVOKE ALL ON FUNCTION public.get_csw_parent_dashboard() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.get_csw_parent_dashboard() TO authenticated;

CREATE OR REPLACE FUNCTION public.get_csw_weekly_digest_for(p_user_id uuid)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $function$
DECLARE
  v_team_ids text[];
  v_games jsonb;
  v_practices jsonb;
  v_forms jsonb;
BEGIN
  IF p_user_id IS NULL THEN
    RETURN '{}'::jsonb;
  END IF;

  SELECT COALESCE(pg_catalog.array_agg(DISTINCT team.value ->> 'id'), ARRAY[]::text[])
  INTO v_team_ids
  FROM public.csw_forces_state AS state_row
  CROSS JOIN LATERAL pg_catalog.jsonb_array_elements(
    CASE WHEN pg_catalog.jsonb_typeof(state_row.payload -> 'teams') = 'array'
      THEN state_row.payload -> 'teams' ELSE '[]'::jsonb END
  ) AS team(value)
  WHERE state_row.id = 'primary'
    AND (
      EXISTS (SELECT 1 FROM public.csw_profiles AS p WHERE p.id = p_user_id AND p.role = 'AD')
      OR EXISTS (
        SELECT 1 FROM public.csw_profiles AS p
        WHERE p.id = p_user_id
          AND p.role = 'COACH'
          AND (p.team_id = team.value ->> 'id' OR (team.value ->> 'id') = ANY(COALESCE(p.assigned_team_ids, ARRAY[]::text[])))
      )
      OR EXISTS (
        SELECT 1
        FROM public.csw_profiles AS p
        CROSS JOIN LATERAL pg_catalog.jsonb_array_elements(
          CASE WHEN pg_catalog.jsonb_typeof(team.value -> 'roster') = 'array'
            THEN team.value -> 'roster' ELSE '[]'::jsonb END
        ) AS player(value)
        WHERE p.id = p_user_id
          AND p.role = 'STUDENT'
          AND lower(p.email) = lower(player.value ->> 'email')
      )
      OR EXISTS (
        SELECT 1
        FROM public.csw_parent_links AS link
        CROSS JOIN LATERAL pg_catalog.jsonb_array_elements(
          CASE WHEN pg_catalog.jsonb_typeof(team.value -> 'roster') = 'array'
            THEN team.value -> 'roster' ELSE '[]'::jsonb END
        ) AS player(value)
        WHERE link.parent_id = p_user_id
          AND lower(link.student_email) = lower(player.value ->> 'email')
      )
    );

  SELECT COALESCE(pg_catalog.jsonb_agg(pg_catalog.jsonb_build_object(
    'id', game.value ->> 'id',
    'teamId', game.value ->> 'teamId',
    'opponent', game.value ->> 'opponent',
    'date', game.value ->> 'date',
    'time', game.value ->> 'time',
    'location', game.value ->> 'location',
    'homeAway', game.value ->> 'homeAway'
  ) ORDER BY game.value ->> 'date'), '[]'::jsonb)
  INTO v_games
  FROM public.csw_forces_state AS state_row
  CROSS JOIN LATERAL pg_catalog.jsonb_array_elements(
    CASE WHEN pg_catalog.jsonb_typeof(state_row.payload -> 'games') = 'array'
      THEN state_row.payload -> 'games' ELSE '[]'::jsonb END
  ) AS game(value)
  WHERE state_row.id = 'primary'
    AND game.value ->> 'teamId' = ANY(v_team_ids)
    AND (game.value ->> 'date')::date BETWEEN pg_catalog.current_date AND pg_catalog.current_date + 7;

  SELECT COALESCE(pg_catalog.jsonb_agg(pg_catalog.jsonb_build_object(
    'id', practice.value ->> 'id',
    'teamId', practice.value ->> 'teamId',
    'date', practice.value ->> 'date',
    'time', practice.value ->> 'time',
    'location', practice.value ->> 'location'
  ) ORDER BY practice.value ->> 'date'), '[]'::jsonb)
  INTO v_practices
  FROM public.csw_forces_state AS state_row
  CROSS JOIN LATERAL pg_catalog.jsonb_array_elements(
    CASE WHEN pg_catalog.jsonb_typeof(state_row.payload -> 'practices') = 'array'
      THEN state_row.payload -> 'practices' ELSE '[]'::jsonb END
  ) AS practice(value)
  WHERE state_row.id = 'primary'
    AND practice.value ->> 'teamId' = ANY(v_team_ids)
    AND (practice.value ->> 'date')::date BETWEEN pg_catalog.current_date AND pg_catalog.current_date + 7;

  SELECT COALESCE(pg_catalog.jsonb_agg(pg_catalog.jsonb_build_object(
    'id', form.value ->> 'id',
    'teamId', form.value ->> 'teamId',
    'title', form.value ->> 'title',
    'closesAt', form.value ->> 'closesAt'
  )), '[]'::jsonb)
  INTO v_forms
  FROM public.csw_forces_state AS state_row
  CROSS JOIN LATERAL pg_catalog.jsonb_array_elements(
    CASE WHEN pg_catalog.jsonb_typeof(state_row.payload -> 'teamForms') = 'array'
      THEN state_row.payload -> 'teamForms' ELSE '[]'::jsonb END
  ) AS form(value)
  WHERE state_row.id = 'primary'
    AND form.value ->> 'teamId' = ANY(v_team_ids)
    AND COALESCE(form.value ->> 'audience', 'PUBLIC') IN ('PUBLIC', 'SIGNED_IN')
    AND (
      COALESCE(form.value ->> 'closesAt', '') = ''
      OR (form.value ->> 'closesAt')::timestamp with time zone BETWEEN pg_catalog.now() AND pg_catalog.now() + interval '7 days'
    );

  RETURN pg_catalog.jsonb_build_object(
    'generatedAt', pg_catalog.now(),
    'games', v_games,
    'practices', v_practices,
    'forms', v_forms
  );
END;
$function$;

REVOKE ALL ON FUNCTION public.get_csw_weekly_digest_for(uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.get_csw_weekly_digest_for(uuid) TO service_role;

CREATE OR REPLACE FUNCTION public.get_csw_weekly_digest()
RETURNS jsonb
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $function$
  SELECT public.get_csw_weekly_digest_for(auth.uid());
$function$;

REVOKE ALL ON FUNCTION public.get_csw_weekly_digest() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.get_csw_weekly_digest() TO authenticated;

CREATE OR REPLACE FUNCTION public.get_csw_retention_stats()
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $function$
BEGIN
  IF NOT public.is_csw_ad_user() THEN
    RAISE EXCEPTION 'Only an Athletic Director can view retention statistics.' USING ERRCODE = '42501';
  END IF;
  RETURN pg_catalog.jsonb_build_object(
    'formSubmissionsOlderThanYear', (SELECT count(*) FROM public.csw_team_form_submissions WHERE created_at < pg_catalog.now() - interval '1 year'),
    'pageSubmissionsOlderThanYear', (SELECT count(*) FROM public.csw_custom_page_submissions WHERE created_at < pg_catalog.now() - interval '1 year'),
    'chatMessagesOlderThanYear', (SELECT count(*) FROM public.csw_chat_messages WHERE created_at < pg_catalog.now() - interval '1 year'),
    'readNotificationsOlderThan90Days', (SELECT count(*) FROM public.csw_user_notifications WHERE read_at IS NOT NULL AND created_at < pg_catalog.now() - interval '90 days'),
    'auditRowsOlderThanYear', (SELECT count(*) FROM public.csw_audit_log WHERE occurred_at < pg_catalog.now() - interval '1 year')
  );
END;
$function$;

REVOKE ALL ON FUNCTION public.get_csw_retention_stats() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.get_csw_retention_stats() TO authenticated;

CREATE OR REPLACE FUNCTION public.purge_old_form_submissions(p_before timestamp with time zone)
RETURNS integer
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $function$
DECLARE
  v_count integer;
BEGIN
  IF NOT public.is_csw_ad_user() THEN
    RAISE EXCEPTION 'Only an Athletic Director can purge form submissions.' USING ERRCODE = '42501';
  END IF;
  IF p_before IS NULL OR p_before > pg_catalog.now() THEN
    RAISE EXCEPTION 'Choose a valid cutoff date.' USING ERRCODE = 'P0001';
  END IF;
  DELETE FROM public.csw_team_form_submissions WHERE created_at < p_before;
  GET DIAGNOSTICS v_count = ROW_COUNT;
  RETURN v_count;
END;
$function$;

REVOKE ALL ON FUNCTION public.purge_old_form_submissions(timestamp with time zone)
FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.purge_old_form_submissions(timestamp with time zone) TO authenticated;

CREATE OR REPLACE FUNCTION public.purge_read_notifications()
RETURNS integer
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $function$
DECLARE
  v_count integer;
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'Sign in to clear notifications.' USING ERRCODE = '42501';
  END IF;
  DELETE FROM public.csw_user_notifications
  WHERE user_id = auth.uid()
    AND read_at IS NOT NULL
    AND created_at < pg_catalog.now() - interval '90 days';
  GET DIAGNOSTICS v_count = ROW_COUNT;
  RETURN v_count;
END;
$function$;

REVOKE ALL ON FUNCTION public.purge_read_notifications() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.purge_read_notifications() TO authenticated;

NOTIFY pgrst, 'reload schema';
