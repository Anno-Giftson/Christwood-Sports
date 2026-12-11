-- Supervisor accounts, time-limited supervision, secure background verification,
-- compliance/safety operations, equipment lifecycle, volunteer clearances,
-- gate passes, and form signatures.

-- ---------- Roles and feature expiry ----------
ALTER TABLE public.csw_profiles DROP CONSTRAINT IF EXISTS csw_profiles_role_check;
ALTER TABLE public.csw_profiles
  ADD CONSTRAINT csw_profiles_role_check
  CHECK (role IN ('AD', 'COACH', 'NURSE', 'STUDENT', 'SUPERVISOR'));

ALTER TABLE public.csw_feature_access
  ADD COLUMN IF NOT EXISTS expires_at timestamp with time zone,
  ADD COLUMN IF NOT EXISTS supervisor_assignment_id uuid;

CREATE INDEX IF NOT EXISTS idx_csw_feature_access_expiry
ON public.csw_feature_access (user_id, expires_at);

CREATE OR REPLACE FUNCTION public.csw_grantable_features()
RETURNS text[]
LANGUAGE sql
IMMUTABLE
SET search_path = ''
AS $function$
  SELECT ARRAY[
    'attendance_mode', 'game_scores', 'team_roster', 'forms_review',
    'photos_review', 'volunteers', 'tryouts', 'teamops', 'facilities',
    'equipment', 'progress_notes', 'media', 'announcements', 'awards',
    'honors', 'pages', 'notifications'
  ]::text[];
$function$;

-- ---------- Secure supervisor verification ----------
CREATE TABLE IF NOT EXISTS public.csw_supervisor_verifications (
  user_id uuid PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  status text NOT NULL DEFAULT 'not_submitted'
    CHECK (status IN ('not_submitted', 'pending', 'verified', 'rejected', 'expired')),
  document_path text CHECK (document_path IS NULL OR char_length(document_path) <= 1000),
  document_name text NOT NULL DEFAULT '' CHECK (char_length(document_name) <= 260),
  document_type text NOT NULL DEFAULT 'certificate' CHECK (char_length(document_type) <= 80),
  issued_on date,
  expires_on date,
  submitted_at timestamp with time zone,
  reviewed_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  reviewed_at timestamp with time zone,
  review_notes text NOT NULL DEFAULT '' CHECK (char_length(review_notes) <= 2000),
  updated_at timestamp with time zone NOT NULL DEFAULT now()
);

ALTER TABLE public.csw_supervisor_verifications ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.csw_supervisor_verifications FORCE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.csw_supervisor_verifications FROM PUBLIC, anon, authenticated;
GRANT SELECT ON TABLE public.csw_supervisor_verifications TO authenticated;

DROP POLICY IF EXISTS "Supervisors read own verification" ON public.csw_supervisor_verifications;
CREATE POLICY "Supervisors read own verification"
ON public.csw_supervisor_verifications FOR SELECT TO authenticated
USING (user_id = auth.uid() OR public.is_csw_ad_user());

-- ---------- Time-limited supervisor assignments ----------
CREATE TABLE IF NOT EXISTS public.csw_supervisor_assignments (
  id uuid PRIMARY KEY DEFAULT extensions.gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  title text NOT NULL CHECK (char_length(title) BETWEEN 1 AND 160),
  team_id text CHECK (team_id IS NULL OR char_length(team_id) <= 100),
  features text[] NOT NULL DEFAULT '{}'::text[]
    CHECK (cardinality(features) BETWEEN 1 AND 20),
  starts_at timestamp with time zone NOT NULL DEFAULT now(),
  ends_at timestamp with time zone NOT NULL,
  status text NOT NULL DEFAULT 'active'
    CHECK (status IN ('active', 'revoked', 'completed')),
  notes text NOT NULL DEFAULT '' CHECK (char_length(notes) <= 2000),
  created_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  created_at timestamp with time zone NOT NULL DEFAULT now(),
  updated_at timestamp with time zone NOT NULL DEFAULT now(),
  CHECK (ends_at > starts_at)
);

CREATE INDEX IF NOT EXISTS idx_csw_supervisor_assignments_user_window
ON public.csw_supervisor_assignments (user_id, starts_at, ends_at);

CREATE INDEX IF NOT EXISTS idx_csw_supervisor_assignments_team
ON public.csw_supervisor_assignments (team_id, ends_at);

ALTER TABLE public.csw_supervisor_assignments ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.csw_supervisor_assignments FORCE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.csw_supervisor_assignments FROM PUBLIC, anon, authenticated;
GRANT SELECT ON TABLE public.csw_supervisor_assignments TO authenticated;

DROP POLICY IF EXISTS "Supervisors read own assignments" ON public.csw_supervisor_assignments;
CREATE POLICY "Supervisors read own assignments"
ON public.csw_supervisor_assignments FOR SELECT TO authenticated
USING (user_id = auth.uid() OR public.is_csw_ad_user());

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conname = 'csw_feature_access_supervisor_assignment_fk'
  ) THEN
    ALTER TABLE public.csw_feature_access
      ADD CONSTRAINT csw_feature_access_supervisor_assignment_fk
      FOREIGN KEY (supervisor_assignment_id)
      REFERENCES public.csw_supervisor_assignments(id) ON DELETE CASCADE;
  END IF;
END $$;

-- ---------- Private certificate bucket ----------
INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES (
  'supervisor-verifications',
  'supervisor-verifications',
  false,
  10485760,
  ARRAY['application/pdf', 'image/jpeg', 'image/png', 'image/webp']
)
ON CONFLICT (id) DO UPDATE
SET public = excluded.public,
    file_size_limit = excluded.file_size_limit,
    allowed_mime_types = excluded.allowed_mime_types;

DROP POLICY IF EXISTS "Supervisors upload own verification" ON storage.objects;
CREATE POLICY "Supervisors upload own verification"
ON storage.objects FOR INSERT TO authenticated
WITH CHECK (
  bucket_id = 'supervisor-verifications'
  AND (storage.foldername(name))[1] = auth.uid()::text
);

DROP POLICY IF EXISTS "Supervisors and ADs read verification files" ON storage.objects;
CREATE POLICY "Supervisors and ADs read verification files"
ON storage.objects FOR SELECT TO authenticated
USING (
  bucket_id = 'supervisor-verifications'
  AND ((storage.foldername(name))[1] = auth.uid()::text OR public.is_csw_ad_user())
);

DROP POLICY IF EXISTS "Supervisors replace own pending verification" ON storage.objects;
CREATE POLICY "Supervisors replace own pending verification"
ON storage.objects FOR UPDATE TO authenticated
USING (
  bucket_id = 'supervisor-verifications'
  AND (storage.foldername(name))[1] = auth.uid()::text
)
WITH CHECK (
  bucket_id = 'supervisor-verifications'
  AND (storage.foldername(name))[1] = auth.uid()::text
);

DROP POLICY IF EXISTS "ADs delete verification files" ON storage.objects;
CREATE POLICY "ADs delete verification files"
ON storage.objects FOR DELETE TO authenticated
USING (bucket_id = 'supervisor-verifications' AND public.is_csw_ad_user());

-- ---------- Verification RPCs ----------
CREATE OR REPLACE FUNCTION public.submit_csw_supervisor_verification(
  p_document_path text,
  p_document_name text,
  p_document_type text DEFAULT 'certificate',
  p_issued_on date DEFAULT NULL,
  p_expires_on date DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $function$
DECLARE
  v_uid uuid := auth.uid();
  v_path text := pg_catalog.btrim(COALESCE(p_document_path, ''));
  v_name text := pg_catalog.btrim(COALESCE(p_document_name, ''));
  v_type text := pg_catalog.btrim(COALESCE(p_document_type, 'certificate'));
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'Sign in to submit a verification document.' USING ERRCODE = '42501';
  END IF;
  IF v_path = '' OR v_name = '' THEN
    RAISE EXCEPTION 'Choose a certificate or clearance document.' USING ERRCODE = '22023';
  END IF;
  IF left(v_path, length(v_uid::text) + 1) <> v_uid::text || '/'
     OR v_path LIKE '%..%' THEN
    RAISE EXCEPTION 'Choose a valid verification upload.' USING ERRCODE = '22023';
  END IF;
  IF p_expires_on IS NOT NULL AND p_issued_on IS NOT NULL AND p_expires_on < p_issued_on THEN
    RAISE EXCEPTION 'The expiry date must be after the issue date.' USING ERRCODE = '22023';
  END IF;

  INSERT INTO public.csw_supervisor_verifications (
    user_id, status, document_path, document_name, document_type,
    issued_on, expires_on, submitted_at, reviewed_by, reviewed_at,
    review_notes, updated_at
  ) VALUES (
    v_uid, 'pending', v_path, left(v_name, 260), left(v_type, 80),
    p_issued_on, p_expires_on, now(), NULL, NULL, '', now()
  )
  ON CONFLICT (user_id) DO UPDATE SET
    status = 'pending',
    document_path = EXCLUDED.document_path,
    document_name = EXCLUDED.document_name,
    document_type = EXCLUDED.document_type,
    issued_on = EXCLUDED.issued_on,
    expires_on = EXCLUDED.expires_on,
    submitted_at = now(),
    reviewed_by = NULL,
    reviewed_at = NULL,
    review_notes = '',
    updated_at = now();

  RETURN (
    SELECT pg_catalog.jsonb_build_object(
      'userId', user_id,
      'status', status,
      'documentPath', document_path,
      'documentName', document_name,
      'documentType', document_type,
      'issuedOn', issued_on,
      'expiresOn', expires_on,
      'submittedAt', submitted_at
    ) FROM public.csw_supervisor_verifications WHERE user_id = v_uid
  );
END;
$function$;

REVOKE ALL ON FUNCTION public.submit_csw_supervisor_verification(text, text, text, date, date)
FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.submit_csw_supervisor_verification(text, text, text, date, date)
TO authenticated;

CREATE OR REPLACE FUNCTION public.review_csw_supervisor_verification(
  p_user_id uuid,
  p_status text,
  p_notes text DEFAULT ''
)
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $function$
DECLARE
  v_status text := lower(pg_catalog.btrim(COALESCE(p_status, '')));
BEGIN
  IF NOT public.is_csw_ad_user() THEN
    RAISE EXCEPTION 'Only an Athletic Director can review supervisor verification.' USING ERRCODE = '42501';
  END IF;
  IF p_user_id IS NULL OR v_status NOT IN ('verified', 'rejected') THEN
    RAISE EXCEPTION 'Choose a person and a valid review decision.' USING ERRCODE = '22023';
  END IF;

  UPDATE public.csw_supervisor_verifications
  SET status = v_status,
      reviewed_by = auth.uid(),
      reviewed_at = now(),
      review_notes = left(COALESCE(p_notes, ''), 2000),
      updated_at = now()
  WHERE user_id = p_user_id;

  IF v_status = 'rejected' THEN
    UPDATE public.csw_supervisor_assignments
    SET status = 'revoked', updated_at = now()
    WHERE user_id = p_user_id AND status = 'active';
    DELETE FROM public.csw_feature_access
    WHERE user_id = p_user_id AND supervisor_assignment_id IS NOT NULL;
  END IF;

  RETURN true;
END;
$function$;

REVOKE ALL ON FUNCTION public.review_csw_supervisor_verification(uuid, text, text)
FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.review_csw_supervisor_verification(uuid, text, text)
TO authenticated;

-- ---------- Assignment RPCs ----------
CREATE OR REPLACE FUNCTION public.create_csw_supervisor_assignment(
  p_user_id uuid,
  p_title text,
  p_team_id text,
  p_features text[],
  p_starts_at timestamp with time zone,
  p_ends_at timestamp with time zone,
  p_notes text DEFAULT ''
)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $function$
DECLARE
  v_uid uuid := auth.uid();
  v_assignment_id uuid;
  v_feature text;
  v_team_id text := NULLIF(pg_catalog.btrim(COALESCE(p_team_id, '')), '');
  v_verification public.csw_supervisor_verifications%ROWTYPE;
BEGIN
  IF NOT public.is_csw_ad_user() THEN
    RAISE EXCEPTION 'Only an Athletic Director can assign supervision.' USING ERRCODE = '42501';
  END IF;
  IF p_user_id IS NULL OR pg_catalog.btrim(COALESCE(p_title, '')) = '' THEN
    RAISE EXCEPTION 'Choose a person and a supervision title.' USING ERRCODE = '22023';
  END IF;
  IF p_features IS NULL OR cardinality(p_features) = 0 THEN
    RAISE EXCEPTION 'Choose at least one supervised feature.' USING ERRCODE = '22023';
  END IF;
  IF p_starts_at IS NULL OR p_ends_at IS NULL OR p_ends_at <= p_starts_at THEN
    RAISE EXCEPTION 'The supervision end time must be after the start time.' USING ERRCODE = '22023';
  END IF;

  SELECT * INTO v_verification
  FROM public.csw_supervisor_verifications
  WHERE user_id = p_user_id;

  IF NOT FOUND OR v_verification.status <> 'verified'
     OR (v_verification.expires_on IS NOT NULL AND v_verification.expires_on < CURRENT_DATE) THEN
    RAISE EXCEPTION 'This account does not have a current verified background certificate.' USING ERRCODE = '42501';
  END IF;

  FOREACH v_feature IN ARRAY p_features LOOP
    IF NOT (v_feature = ANY(public.csw_grantable_features())) THEN
      RAISE EXCEPTION 'One of the selected features cannot be delegated.' USING ERRCODE = '42501';
    END IF;
  END LOOP;

  INSERT INTO public.csw_supervisor_assignments (
    user_id, title, team_id, features, starts_at, ends_at, status, notes, created_by
  ) VALUES (
    p_user_id, left(pg_catalog.btrim(p_title), 160), v_team_id, p_features,
    p_starts_at, p_ends_at, 'active', left(COALESCE(p_notes, ''), 2000), v_uid
  )
  RETURNING id INTO v_assignment_id;

  FOREACH v_feature IN ARRAY p_features LOOP
    INSERT INTO public.csw_feature_access (
      user_id, feature_key, access_level, team_id, granted_by,
      expires_at, supervisor_assignment_id, updated_at
    ) VALUES (
      p_user_id, v_feature, 'full', v_team_id, v_uid,
      p_ends_at, v_assignment_id, now()
    )
    ON CONFLICT (user_id, feature_key, team_id)
    DO UPDATE SET access_level = 'full',
                  granted_by = EXCLUDED.granted_by,
                  expires_at = EXCLUDED.expires_at,
                  supervisor_assignment_id = EXCLUDED.supervisor_assignment_id,
                  updated_at = now();
  END LOOP;

  RETURN v_assignment_id;
END;
$function$;

REVOKE ALL ON FUNCTION public.create_csw_supervisor_assignment(uuid, text, text, text[], timestamp with time zone, timestamp with time zone, text)
FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.create_csw_supervisor_assignment(uuid, text, text, text[], timestamp with time zone, timestamp with time zone, text)
TO authenticated;

CREATE OR REPLACE FUNCTION public.revoke_csw_supervisor_assignment(p_assignment_id uuid)
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $function$
BEGIN
  IF NOT public.is_csw_ad_user() THEN
    RAISE EXCEPTION 'Only an Athletic Director can revoke supervision.' USING ERRCODE = '42501';
  END IF;
  UPDATE public.csw_supervisor_assignments
  SET status = 'revoked', updated_at = now()
  WHERE id = p_assignment_id;
  DELETE FROM public.csw_feature_access WHERE supervisor_assignment_id = p_assignment_id;
  RETURN true;
END;
$function$;

REVOKE ALL ON FUNCTION public.revoke_csw_supervisor_assignment(uuid)
FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.revoke_csw_supervisor_assignment(uuid)
TO authenticated;

CREATE OR REPLACE FUNCTION public.get_my_csw_supervisor_workspace()
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $function$
DECLARE
  v_uid uuid := auth.uid();
  v_verification jsonb;
  v_assignments jsonb;
BEGIN
  IF v_uid IS NULL THEN
    RETURN '{}'::jsonb;
  END IF;

  SELECT pg_catalog.jsonb_build_object(
    'status', status,
    'documentName', document_name,
    'documentType', document_type,
    'issuedOn', issued_on,
    'expiresOn', expires_on,
    'submittedAt', submitted_at,
    'reviewedAt', reviewed_at,
    'reviewNotes', review_notes
  ) INTO v_verification
  FROM public.csw_supervisor_verifications
  WHERE user_id = v_uid;

  SELECT COALESCE(pg_catalog.jsonb_agg(
    pg_catalog.jsonb_build_object(
      'id', assignment.id,
      'title', assignment.title,
      'teamId', assignment.team_id,
      'features', assignment.features,
      'startsAt', assignment.starts_at,
      'endsAt', assignment.ends_at,
      'status', CASE
        WHEN assignment.status = 'active' AND assignment.ends_at <= now() THEN 'completed'
        ELSE assignment.status
      END,
      'isActive', assignment.status = 'active' AND now() >= assignment.starts_at AND now() < assignment.ends_at,
      'isUpcoming', assignment.status = 'active' AND now() < assignment.starts_at,
      'notes', assignment.notes
    ) ORDER BY assignment.starts_at DESC
  ), '[]'::jsonb) INTO v_assignments
  FROM public.csw_supervisor_assignments AS assignment
  WHERE assignment.user_id = v_uid;

  RETURN pg_catalog.jsonb_build_object(
    'userId', v_uid,
    'verification', COALESCE(v_verification, pg_catalog.jsonb_build_object('status', 'not_submitted')),
    'assignments', v_assignments,
    'activeCount', (
      SELECT count(*) FROM public.csw_supervisor_assignments
      WHERE user_id = v_uid AND status = 'active'
        AND now() >= starts_at AND now() < ends_at
    )
  );
END;
$function$;

REVOKE ALL ON FUNCTION public.get_my_csw_supervisor_workspace()
FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.get_my_csw_supervisor_workspace()
TO authenticated;

CREATE OR REPLACE FUNCTION public.get_csw_supervisor_directory()
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $function$
BEGIN
  IF NOT public.is_csw_ad_user() THEN
    RAISE EXCEPTION 'Only an Athletic Director can view supervisor accounts.' USING ERRCODE = '42501';
  END IF;

  RETURN COALESCE((
    SELECT pg_catalog.jsonb_agg(row_data ORDER BY row_data ->> 'name')
    FROM (
      SELECT pg_catalog.jsonb_build_object(
        'userId', profile.id,
        'name', profile.full_name,
        'email', profile.email,
        'role', profile.role,
        'kind', 'staff',
        'verificationStatus', COALESCE(verification.status, 'not_submitted'),
        'verificationExpiresOn', verification.expires_on,
        'activeAssignments', (
          SELECT count(*) FROM public.csw_supervisor_assignments AS assignment
          WHERE assignment.user_id = profile.id AND assignment.status = 'active'
            AND now() >= assignment.starts_at AND now() < assignment.ends_at
        )
      ) AS row_data
      FROM public.csw_profiles AS profile
      LEFT JOIN public.csw_supervisor_verifications AS verification ON verification.user_id = profile.id
      UNION ALL
      SELECT pg_catalog.jsonb_build_object(
        'userId', parent.id,
        'name', parent.full_name,
        'email', parent.email,
        'role', 'PARENT',
        'kind', 'parent',
        'verificationStatus', COALESCE(verification.status, 'not_submitted'),
        'verificationExpiresOn', verification.expires_on,
        'activeAssignments', (
          SELECT count(*) FROM public.csw_supervisor_assignments AS assignment
          WHERE assignment.user_id = parent.id AND assignment.status = 'active'
            AND now() >= assignment.starts_at AND now() < assignment.ends_at
        )
      ) AS row_data
      FROM public.csw_parent_profiles AS parent
      LEFT JOIN public.csw_supervisor_verifications AS verification ON verification.user_id = parent.id
    ) AS rows
  ), '[]'::jsonb);
END;
$function$;

REVOKE ALL ON FUNCTION public.get_csw_supervisor_directory()
FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.get_csw_supervisor_directory()
TO authenticated;

CREATE OR REPLACE FUNCTION public.get_csw_supervisor_assignments()
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $function$
BEGIN
  IF NOT public.is_csw_ad_user() THEN
    RAISE EXCEPTION 'Only an Athletic Director can view supervision assignments.' USING ERRCODE = '42501';
  END IF;

  RETURN COALESCE((
    SELECT pg_catalog.jsonb_agg(pg_catalog.jsonb_build_object(
      'id', assignment.id,
      'userId', assignment.user_id,
      'name', COALESCE(profile.full_name, parent.full_name, assignment.user_id::text),
      'email', COALESCE(profile.email, parent.email, ''),
      'title', assignment.title,
      'teamId', assignment.team_id,
      'features', assignment.features,
      'startsAt', assignment.starts_at,
      'endsAt', assignment.ends_at,
      'status', CASE
        WHEN assignment.status = 'active' AND assignment.ends_at <= now() THEN 'completed'
        ELSE assignment.status
      END,
      'isActive', assignment.status = 'active' AND now() >= assignment.starts_at AND now() < assignment.ends_at,
      'notes', assignment.notes
    ) ORDER BY assignment.starts_at DESC)
    FROM public.csw_supervisor_assignments AS assignment
    LEFT JOIN public.csw_profiles AS profile ON profile.id = assignment.user_id
    LEFT JOIN public.csw_parent_profiles AS parent ON parent.id = assignment.user_id
  ), '[]'::jsonb);
END;
$function$;

REVOKE ALL ON FUNCTION public.get_csw_supervisor_assignments()
FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.get_csw_supervisor_assignments()
TO authenticated;

-- ---------- Feature access honours expiry ----------
CREATE OR REPLACE FUNCTION public.csw_has_feature_access(
  p_feature text,
  p_team_id text DEFAULT NULL
)
RETURNS text
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $function$
DECLARE
  v_user_id uuid := auth.uid();
  v_level text;
BEGIN
  IF v_user_id IS NULL THEN
    RETURN '';
  END IF;
  IF public.is_csw_ad_user() THEN
    RETURN 'full';
  END IF;
  IF p_feature = ANY(public.csw_sensitive_features()) THEN
    RETURN '';
  END IF;

  SELECT access_level INTO v_level
  FROM public.csw_feature_access
  WHERE user_id = v_user_id
    AND feature_key = p_feature
    AND (team_id IS NULL OR p_team_id IS NULL OR team_id = p_team_id)
    AND (expires_at IS NULL OR expires_at > now())
  ORDER BY (team_id IS NOT NULL AND team_id = p_team_id) DESC,
           (access_level = 'full') DESC
  LIMIT 1;

  RETURN COALESCE(v_level, '');
END;
$function$;

REVOKE ALL ON FUNCTION public.csw_has_feature_access(text, text)
FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.csw_has_feature_access(text, text) TO authenticated;

-- ---------- Active supervisors can manage their assigned team ----------
CREATE OR REPLACE FUNCTION public.can_manage_csw_team(_team_id text)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, auth, pg_temp
AS $$
  SELECT auth.uid() IS NOT NULL AND (
    public.is_csw_ad_user()
    OR EXISTS (
      SELECT 1 FROM public.csw_profiles p
      WHERE p.id = auth.uid()
        AND p.role = 'COACH'
        AND (_team_id = ANY(COALESCE(p.assigned_team_ids, ARRAY[]::text[])) OR p.team_id = _team_id)
    )
    OR EXISTS (
      SELECT 1 FROM public.csw_supervisor_assignments a
      WHERE a.user_id = auth.uid()
        AND a.status = 'active'
        AND (a.team_id IS NULL OR a.team_id = _team_id)
        AND now() >= a.starts_at
        AND now() < a.ends_at
    )
  );
$$;

REVOKE ALL ON FUNCTION public.can_manage_csw_team(text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.can_manage_csw_team(text) TO authenticated;

CREATE OR REPLACE FUNCTION public.csw_can_manage_any_team(_team_ids text[])
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, auth, pg_temp
AS $$
  SELECT auth.uid() IS NOT NULL AND (
    public.is_csw_ad_user()
    OR EXISTS (
      SELECT 1 FROM public.csw_profiles p
      WHERE p.id = auth.uid()
        AND p.role = 'COACH'
        AND (
          p.team_id = ANY(COALESCE(_team_ids, ARRAY[]::text[]))
          OR COALESCE(p.assigned_team_ids, ARRAY[]::text[]) && COALESCE(_team_ids, ARRAY[]::text[])
        )
    )
    OR EXISTS (
      SELECT 1 FROM public.csw_supervisor_assignments a
      WHERE a.user_id = auth.uid()
        AND a.status = 'active'
        AND (a.team_id IS NULL OR a.team_id = ANY(COALESCE(_team_ids, ARRAY[]::text[])))
        AND now() >= a.starts_at
        AND now() < a.ends_at
    )
  );
$$;

REVOKE ALL ON FUNCTION public.csw_can_manage_any_team(text[]) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.csw_can_manage_any_team(text[]) TO authenticated;

-- ---------- Relink existing supervisor accounts ----------
CREATE OR REPLACE FUNCTION public.admin_relink_staff(
  target_email text,
  full_name text,
  staff_role text,
  staff_phone text,
  staff_team_ids text[]
)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'auth', 'pg_temp'
AS $function$
DECLARE
  uid uuid;
  normalized_email text := lower(btrim(coalesce(target_email, '')));
  normalized_team_ids text[] := coalesce(staff_team_ids, '{}'::text[]);
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM public.csw_profiles WHERE id = auth.uid() AND role = 'AD'
  ) THEN
    RAISE EXCEPTION 'Only an Athletic Director can relink staff accounts';
  END IF;

  IF normalized_email = '' THEN
    RAISE EXCEPTION 'A staff email is required';
  END IF;

  IF staff_role IS NULL OR staff_role NOT IN ('AD', 'COACH', 'NURSE', 'SUPERVISOR') THEN
    RAISE EXCEPTION 'Invalid staff role';
  END IF;

  IF staff_role = 'COACH' AND cardinality(normalized_team_ids) = 0 THEN
    RAISE EXCEPTION 'A coach must be assigned to at least one sport';
  END IF;
  IF staff_role IN ('NURSE', 'SUPERVISOR') THEN
    normalized_team_ids := '{}'::text[];
  END IF;

  SELECT id INTO uid
  FROM auth.users
  WHERE lower(email) = normalized_email
  LIMIT 1;

  IF uid IS NULL THEN
    RETURN NULL;
  END IF;

  IF EXISTS (
    SELECT 1 FROM public.csw_profiles WHERE id = uid
  ) THEN
    RAISE EXCEPTION 'A profile already exists for this account';
  END IF;

  INSERT INTO public.csw_profiles (id, email, full_name, role, phone, team_id, assigned_team_ids)
  VALUES (
    uid,
    normalized_email,
    coalesce(nullif(btrim(full_name), ''), split_part(normalized_email, '@', 1)),
    staff_role,
    nullif(btrim(coalesce(staff_phone, '')), ''),
    normalized_team_ids[1],
    normalized_team_ids
  );

  RETURN uid;
END;
$function$;

REVOKE ALL ON FUNCTION public.admin_relink_staff(text, text, text, text, text[]) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_relink_staff(text, text, text, text, text[]) TO authenticated;

-- ---------- Venue safety packet ----------
ALTER TABLE public.csw_venue_status
  ADD COLUMN IF NOT EXISTS aed_location text NOT NULL DEFAULT '' CHECK (char_length(aed_location) <= 300),
  ADD COLUMN IF NOT EXISTS nearest_hospital text NOT NULL DEFAULT '' CHECK (char_length(nearest_hospital) <= 300),
  ADD COLUMN IF NOT EXISTS emergency_phone text NOT NULL DEFAULT '' CHECK (char_length(emergency_phone) <= 80),
  ADD COLUMN IF NOT EXISTS shelter_notes text NOT NULL DEFAULT '' CHECK (char_length(shelter_notes) <= 1000),
  ADD COLUMN IF NOT EXISTS safety_notes text NOT NULL DEFAULT '' CHECK (char_length(safety_notes) <= 2000);

-- ---------- Weather / heat decisions ----------
CREATE TABLE IF NOT EXISTS public.csw_weather_decisions (
  id uuid PRIMARY KEY DEFAULT extensions.gen_random_uuid(),
  team_id text NOT NULL CHECK (char_length(team_id) BETWEEN 1 AND 100),
  venue text NOT NULL DEFAULT '' CHECK (char_length(venue) <= 200),
  decision_date date NOT NULL DEFAULT CURRENT_DATE,
  heat_index_c numeric(5,1),
  lightning_distance_km numeric(5,1),
  aqi integer CHECK (aqi IS NULL OR aqi BETWEEN 0 AND 1000),
  action text NOT NULL DEFAULT 'proceed'
    CHECK (action IN ('proceed', 'modify', 'delay', 'stop')),
  notes text NOT NULL DEFAULT '' CHECK (char_length(notes) <= 2000),
  recorded_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  created_at timestamp with time zone NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_csw_weather_decisions_team_date
ON public.csw_weather_decisions (team_id, decision_date DESC);

ALTER TABLE public.csw_weather_decisions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.csw_weather_decisions FORCE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.csw_weather_decisions FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.csw_weather_decisions TO authenticated;

DROP POLICY IF EXISTS "Staff manage weather decisions" ON public.csw_weather_decisions;
CREATE POLICY "Staff manage weather decisions"
ON public.csw_weather_decisions FOR ALL TO authenticated
USING (public.is_csw_ad_user() OR public.csw_can_manage_any_team(ARRAY[team_id]))
WITH CHECK (public.is_csw_ad_user() OR public.csw_can_manage_any_team(ARRAY[team_id]));

-- ---------- Equipment lifecycle ----------
ALTER TABLE public.csw_equipment
  ADD COLUMN IF NOT EXISTS uniform_number text NOT NULL DEFAULT '' CHECK (char_length(uniform_number) <= 40),
  ADD COLUMN IF NOT EXISTS assigned_on date,
  ADD COLUMN IF NOT EXISTS due_on date,
  ADD COLUMN IF NOT EXISTS condition text NOT NULL DEFAULT '' CHECK (char_length(condition) <= 120),
  ADD COLUMN IF NOT EXISTS maintenance_due_on date,
  ADD COLUMN IF NOT EXISTS replacement_cost_cents integer CHECK (replacement_cost_cents IS NULL OR replacement_cost_cents >= 0),
  ADD COLUMN IF NOT EXISTS damage_notes text NOT NULL DEFAULT '' CHECK (char_length(damage_notes) <= 2000);

-- ---------- Volunteer clearance ----------
ALTER TABLE public.csw_volunteer_signups
  ADD COLUMN IF NOT EXISTS clearance_status text NOT NULL DEFAULT 'not_required'
    CHECK (clearance_status IN ('not_required', 'pending', 'verified', 'rejected', 'expired')),
  ADD COLUMN IF NOT EXISTS clearance_expires_on date,
  ADD COLUMN IF NOT EXISTS training_completed boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS clearance_document_path text CHECK (clearance_document_path IS NULL OR char_length(clearance_document_path) <= 1000),
  ADD COLUMN IF NOT EXISTS clearance_document_name text NOT NULL DEFAULT '' CHECK (char_length(clearance_document_name) <= 260);

-- ---------- Gate passes ----------
CREATE TABLE IF NOT EXISTS public.csw_gate_passes (
  id uuid PRIMARY KEY DEFAULT extensions.gen_random_uuid(),
  event_id uuid NOT NULL REFERENCES public.csw_big_events(id) ON DELETE CASCADE,
  team_id text CHECK (team_id IS NULL OR char_length(team_id) <= 100),
  holder_name text NOT NULL CHECK (char_length(holder_name) BETWEEN 1 AND 160),
  holder_email text NOT NULL DEFAULT '' CHECK (char_length(holder_email) <= 320),
  pass_code text NOT NULL UNIQUE CHECK (char_length(pass_code) BETWEEN 8 AND 80),
  status text NOT NULL DEFAULT 'issued'
    CHECK (status IN ('issued', 'used', 'revoked')),
  issued_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  issued_at timestamp with time zone NOT NULL DEFAULT now(),
  used_at timestamp with time zone,
  notes text NOT NULL DEFAULT '' CHECK (char_length(notes) <= 1000)
);

CREATE INDEX IF NOT EXISTS idx_csw_gate_passes_event_status
ON public.csw_gate_passes (event_id, status, issued_at DESC);

ALTER TABLE public.csw_gate_passes ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.csw_gate_passes FORCE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.csw_gate_passes FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.csw_gate_passes TO authenticated;

DROP POLICY IF EXISTS "Staff manage gate passes" ON public.csw_gate_passes;
CREATE POLICY "Staff manage gate passes"
ON public.csw_gate_passes FOR ALL TO authenticated
USING (public.is_csw_ad_user() OR public.csw_can_manage_any_team(ARRAY[team_id]))
WITH CHECK (public.is_csw_ad_user() OR public.csw_can_manage_any_team(ARRAY[team_id]));

-- ---------- Form signatures ----------
ALTER TABLE public.csw_team_form_submissions
  ADD COLUMN IF NOT EXISTS signature_name text NOT NULL DEFAULT '' CHECK (char_length(signature_name) <= 200),
  ADD COLUMN IF NOT EXISTS signed_at timestamp with time zone;

-- ---------- Parents read linked eligibility ----------
DROP POLICY IF EXISTS "Parents read linked athlete eligibility" ON public.csw_athlete_eligibility;
CREATE POLICY "Parents read linked athlete eligibility"
ON public.csw_athlete_eligibility FOR SELECT TO authenticated
USING (public.is_csw_parent_for_student(student_email));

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
  IF v_pass.status = 'used' THEN
    RETURN pg_catalog.jsonb_build_object('ok', false, 'reason', 'already_used', 'holderName', v_pass.holder_name, 'usedAt', v_pass.used_at);
  END IF;
  IF v_pass.status = 'revoked' THEN
    RETURN pg_catalog.jsonb_build_object('ok', false, 'reason', 'revoked', 'holderName', v_pass.holder_name);
  END IF;

  UPDATE public.csw_gate_passes
  SET status = 'used', used_at = now()
  WHERE id = v_pass.id;

  RETURN pg_catalog.jsonb_build_object('ok', true, 'holderName', v_pass.holder_name, 'passCode', v_pass.pass_code);
END;
$function$;

REVOKE ALL ON FUNCTION public.check_in_csw_gate_pass(text)
FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.check_in_csw_gate_pass(text)
TO authenticated;

NOTIFY pgrst, 'reload schema';

CREATE OR REPLACE FUNCTION public.get_csw_team_feature_access(p_team_id text)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $function$
BEGIN
  IF NOT (public.is_csw_ad_user() OR public.can_manage_csw_team(p_team_id)) THEN
    RAISE EXCEPTION 'You can only view access for your assigned sports.' USING ERRCODE = '42501';
  END IF;
  RETURN COALESCE((
    SELECT pg_catalog.jsonb_agg(pg_catalog.jsonb_build_object(
      'userId', access.user_id,
      'email', COALESCE(profile.email, parent.email, ''),
      'name', COALESCE(profile.full_name, parent.full_name, access.user_id::text),
      'featureKey', access.feature_key,
      'accessLevel', access.access_level,
      'teamId', access.team_id,
      'expiresAt', access.expires_at
    ) ORDER BY COALESCE(profile.full_name, parent.full_name), access.feature_key)
    FROM public.csw_feature_access AS access
    LEFT JOIN public.csw_profiles AS profile ON profile.id = access.user_id
    LEFT JOIN public.csw_parent_profiles AS parent ON parent.id = access.user_id
    WHERE access.team_id = p_team_id
  ), '[]'::jsonb);
END;
$function$;

REVOKE ALL ON FUNCTION public.get_csw_team_feature_access(text)
FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.get_csw_team_feature_access(text) TO authenticated;

NOTIFY pgrst, 'reload schema';

-- ---------- Supervisors receive scoped shared state ----------
CREATE OR REPLACE FUNCTION public.csw_get_supervisor_state_scope(p_user_id uuid)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $function$
DECLARE
  v_active boolean;
  v_all_teams boolean;
  v_team_ids text[];
  v_features text[];
  v_teams jsonb := '[]'::jsonb;
  v_practices jsonb := '[]'::jsonb;
  v_forms jsonb := '[]'::jsonb;
  v_games jsonb := '[]'::jsonb;
BEGIN
  IF p_user_id IS NULL THEN
    RETURN NULL;
  END IF;
  IF auth.uid() IS NULL OR auth.uid() <> p_user_id THEN
    RAISE EXCEPTION 'Supervisor state is private.' USING ERRCODE = '42501';
  END IF;

  SELECT EXISTS (
    SELECT 1 FROM public.csw_supervisor_assignments AS assignment
    WHERE assignment.user_id = p_user_id
      AND assignment.status = 'active'
      AND now() >= assignment.starts_at
      AND now() < assignment.ends_at
  ) INTO v_active;
  IF NOT v_active THEN
    RETURN NULL;
  END IF;

  SELECT EXISTS (
    SELECT 1 FROM public.csw_supervisor_assignments AS assignment
    WHERE assignment.user_id = p_user_id
      AND assignment.status = 'active'
      AND assignment.team_id IS NULL
      AND now() >= assignment.starts_at
      AND now() < assignment.ends_at
  ) INTO v_all_teams;

  IF v_all_teams THEN
    SELECT COALESCE(array_agg(team.value ->> 'id'), ARRAY[]::text[])
    INTO v_team_ids
    FROM public.csw_forces_state AS state_row
    CROSS JOIN LATERAL pg_catalog.jsonb_array_elements(
      CASE WHEN pg_catalog.jsonb_typeof(state_row.payload -> 'teams') = 'array'
        THEN state_row.payload -> 'teams' ELSE '[]'::jsonb END
    ) AS team(value)
    WHERE state_row.id = 'primary';
  ELSE
    SELECT COALESCE(array_agg(DISTINCT assignment.team_id), ARRAY[]::text[])
    INTO v_team_ids
    FROM public.csw_supervisor_assignments AS assignment
    WHERE assignment.user_id = p_user_id
      AND assignment.status = 'active'
      AND assignment.team_id IS NOT NULL
      AND now() >= assignment.starts_at
      AND now() < assignment.ends_at;
  END IF;

  SELECT COALESCE(array_agg(DISTINCT feature.value), ARRAY[]::text[])
  INTO v_features
  FROM public.csw_supervisor_assignments AS assignment
  CROSS JOIN LATERAL pg_catalog.jsonb_array_elements_text(to_jsonb(assignment.features)) AS feature(value)
  WHERE assignment.user_id = p_user_id
    AND assignment.status = 'active'
    AND now() >= assignment.starts_at
    AND now() < assignment.ends_at
    AND (assignment.team_id IS NULL OR assignment.team_id = ANY(v_team_ids));

  SELECT COALESCE(pg_catalog.jsonb_agg(
    pg_catalog.jsonb_build_object(
      'teamId', team.value ->> 'id',
      'roster', CASE WHEN EXISTS (
        SELECT 1 FROM public.csw_supervisor_assignments AS assignment
        WHERE assignment.user_id = p_user_id
          AND assignment.status = 'active'
          AND now() >= assignment.starts_at
          AND now() < assignment.ends_at
          AND (assignment.team_id IS NULL OR assignment.team_id = team.value ->> 'id')
          AND (assignment.features && ARRAY['team_roster', 'attendance_mode']::text[])
      ) THEN COALESCE(team.value -> 'roster', '[]'::jsonb) ELSE '[]'::jsonb END,
      'rosterGroups', CASE WHEN EXISTS (
        SELECT 1 FROM public.csw_supervisor_assignments AS assignment
        WHERE assignment.user_id = p_user_id
          AND assignment.status = 'active'
          AND now() >= assignment.starts_at
          AND now() < assignment.ends_at
          AND (assignment.team_id IS NULL OR assignment.team_id = team.value ->> 'id')
          AND (assignment.features && ARRAY['team_roster', 'attendance_mode']::text[])
      ) THEN COALESCE(team.value -> 'rosterGroups', '[]'::jsonb) ELSE '[]'::jsonb END,
      'rosterVersion', COALESCE(team.value -> 'rosterVersion', '0'::jsonb)
    )
  ), '[]'::jsonb)
  INTO v_teams
  FROM public.csw_forces_state AS state_row
  CROSS JOIN LATERAL pg_catalog.jsonb_array_elements(
    CASE WHEN pg_catalog.jsonb_typeof(state_row.payload -> 'teams') = 'array'
      THEN state_row.payload -> 'teams' ELSE '[]'::jsonb END
  ) AS team(value)
  WHERE state_row.id = 'primary'
    AND team.value ->> 'id' = ANY(v_team_ids);

  IF 'attendance_mode' = ANY(v_features) THEN
    SELECT COALESCE(pg_catalog.jsonb_agg(
      pg_catalog.jsonb_build_object(
        'id', practice.value ->> 'id',
        'attendance', COALESCE(practice.value -> 'attendance', '{}'::jsonb)
      )
    ), '[]'::jsonb)
    INTO v_practices
    FROM public.csw_forces_state AS state_row
    CROSS JOIN LATERAL pg_catalog.jsonb_array_elements(
      CASE WHEN pg_catalog.jsonb_typeof(state_row.payload -> 'practices') = 'array'
        THEN state_row.payload -> 'practices' ELSE '[]'::jsonb END
    ) AS practice(value)
    WHERE state_row.id = 'primary'
      AND practice.value ->> 'teamId' = ANY(v_team_ids)
      AND EXISTS (
        SELECT 1 FROM public.csw_supervisor_assignments AS assignment
        WHERE assignment.user_id = p_user_id
          AND assignment.status = 'active'
          AND now() >= assignment.starts_at
          AND now() < assignment.ends_at
          AND (assignment.team_id IS NULL OR assignment.team_id = practice.value ->> 'teamId')
          AND 'attendance_mode' = ANY(assignment.features)
      );
  END IF;

  IF 'forms_review' = ANY(v_features) THEN
    SELECT COALESCE(pg_catalog.jsonb_agg(form.value), '[]'::jsonb)
    INTO v_forms
    FROM public.csw_forces_state AS state_row
    CROSS JOIN LATERAL pg_catalog.jsonb_array_elements(
      CASE WHEN pg_catalog.jsonb_typeof(state_row.payload -> 'teamForms') = 'array'
        THEN state_row.payload -> 'teamForms' ELSE '[]'::jsonb END
    ) AS form(value)
    WHERE state_row.id = 'primary'
      AND form.value ->> 'teamId' = ANY(v_team_ids)
      AND COALESCE(form.value ->> 'audience', 'PUBLIC') IN ('PUBLIC', 'SIGNED_IN')
      AND EXISTS (
        SELECT 1 FROM public.csw_supervisor_assignments AS assignment
        WHERE assignment.user_id = p_user_id
          AND assignment.status = 'active'
          AND now() >= assignment.starts_at
          AND now() < assignment.ends_at
          AND (assignment.team_id IS NULL OR assignment.team_id = form.value ->> 'teamId')
          AND 'forms_review' = ANY(assignment.features)
      );
  END IF;

  IF 'game_scores' = ANY(v_features) THEN
    SELECT COALESCE(pg_catalog.jsonb_agg(
      pg_catalog.jsonb_build_object(
        'id', game.value ->> 'id',
        'teamId', game.value ->> 'teamId',
        'busTime', game.value -> 'busTime',
        'busNum', game.value -> 'busNum'
      )
    ), '[]'::jsonb)
    INTO v_games
    FROM public.csw_forces_state AS state_row
    CROSS JOIN LATERAL pg_catalog.jsonb_array_elements(
      CASE WHEN pg_catalog.jsonb_typeof(state_row.payload -> 'games') = 'array'
        THEN state_row.payload -> 'games' ELSE '[]'::jsonb END
    ) AS game(value)
    WHERE state_row.id = 'primary'
      AND game.value ->> 'teamId' = ANY(v_team_ids)
      AND EXISTS (
        SELECT 1 FROM public.csw_supervisor_assignments AS assignment
        WHERE assignment.user_id = p_user_id
          AND assignment.status = 'active'
          AND now() >= assignment.starts_at
          AND now() < assignment.ends_at
          AND (assignment.team_id IS NULL OR assignment.team_id = game.value ->> 'teamId')
          AND 'game_scores' = ANY(assignment.features)
      );
  END IF;

  RETURN pg_catalog.jsonb_build_object(
    'accessScope', 'supervisor',
    'supervisorFeatures', to_jsonb(v_features),
    'supervisorTeamIds', to_jsonb(v_team_ids),
    'privateTeams', v_teams,
    'privatePractices', v_practices,
    'privateTeamForms', public.csw_add_form_limits(v_forms),
    'privateGames', v_games
  );
END;
$function$;

REVOKE ALL ON FUNCTION public.csw_get_supervisor_state_scope(uuid) FROM PUBLIC, anon, authenticated;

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
  v_supervisor jsonb;
BEGIN
  IF (SELECT auth.uid()) IS NOT NULL
    AND EXISTS (
      SELECT 1 FROM public.csw_parent_profiles AS parent
      WHERE parent.id = (SELECT auth.uid())
    ) THEN
    v_supervisor := public.csw_get_supervisor_state_scope((SELECT auth.uid()));
    IF v_supervisor IS NOT NULL THEN
      RETURN public.get_public_forces_state() || v_supervisor;
    END IF;
    RETURN public.get_public_forces_state()
      || pg_catalog.jsonb_build_object('accessScope', 'parent');
  END IF;

  IF public.is_csw_nurse_user() THEN
    RETURN public.get_public_forces_state()
      || pg_catalog.jsonb_build_object('accessScope', 'nurse');
  END IF;

  IF EXISTS (
    SELECT 1 FROM public.csw_profiles
    WHERE id = (SELECT auth.uid()) AND role = 'SUPERVISOR'
  ) THEN
    v_supervisor := public.csw_get_supervisor_state_scope((SELECT auth.uid()));
    RETURN public.get_public_forces_state()
      || COALESCE(v_supervisor, pg_catalog.jsonb_build_object(
        'accessScope', 'supervisor',
        'supervisorFeatures', '[]'::jsonb,
        'supervisorTeamIds', '[]'::jsonb,
        'privateTeams', '[]'::jsonb,
        'privatePractices', '[]'::jsonb,
        'privateTeamForms', '[]'::jsonb,
        'privateGames', '[]'::jsonb
      ));
  END IF;

  v_payload := public.csw_add_roster_titles(
    public.csw_add_form_limits(public.get_csw_forces_state_with_rosters())
  );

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
    RETURN v_payload;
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

  RETURN v_payload || pg_catalog.jsonb_build_object('privateGames', v_private_games);
END;
$function$;

REVOKE ALL ON FUNCTION public.get_csw_forces_state() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.get_csw_forces_state() TO authenticated;

NOTIFY pgrst, 'reload schema';
