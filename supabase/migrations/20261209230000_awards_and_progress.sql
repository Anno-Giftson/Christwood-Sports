-- Awards, certificates, and staff-only student progress tracking.

CREATE TABLE IF NOT EXISTS public.csw_award_types (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  team_id text CHECK (team_id IS NULL OR char_length(team_id) BETWEEN 1 AND 100),
  name text NOT NULL CHECK (char_length(name) BETWEEN 1 AND 160),
  description text NOT NULL DEFAULT '' CHECK (char_length(description) <= 1000),
  template_message text NOT NULL DEFAULT '' CHECK (char_length(template_message) <= 4000),
  is_custom boolean NOT NULL DEFAULT false,
  active boolean NOT NULL DEFAULT true,
  created_by uuid REFERENCES auth.users(id) ON DELETE SET NULL DEFAULT auth.uid(),
  created_at timestamp with time zone NOT NULL DEFAULT now(),
  updated_at timestamp with time zone NOT NULL DEFAULT now()
);

CREATE UNIQUE INDEX IF NOT EXISTS idx_csw_award_types_name_team
ON public.csw_award_types (lower(name), COALESCE(team_id, ''));

ALTER TABLE public.csw_award_types ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.csw_award_types FORCE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.csw_award_types FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.csw_award_types TO authenticated;

DROP POLICY IF EXISTS "Staff read award types" ON public.csw_award_types;
CREATE POLICY "Staff read award types"
ON public.csw_award_types FOR SELECT TO authenticated
USING (true);

DROP POLICY IF EXISTS "ADs manage award types" ON public.csw_award_types;
CREATE POLICY "ADs manage award types"
ON public.csw_award_types FOR ALL TO authenticated
USING (public.is_csw_ad_user())
WITH CHECK (public.is_csw_ad_user());

INSERT INTO public.csw_award_types (name, description, template_message, is_custom)
VALUES
  (
    'Student Athlete of the Week',
    'Weekly recognition for an outstanding student athlete.',
    $msg$Dear {student_name},

Congratulations on being named Student Athlete of the Week for {team}. Your effort, attitude, and leadership stood out this week. Keep up the excellent work.

— Christwood Athletics$msg$,
    false
  ),
  (
    'Student of the Week',
    'Weekly recognition for a student who has shown exceptional commitment.',
    $msg$Dear {student_name},

Congratulations on being named Student of the Week for {team}. Your commitment and positive impact have been noticed. Keep up the excellent work.

— Christwood Athletics$msg$,
    false
  ),
  (
    'Student Athlete of the Month',
    'Monthly recognition for sustained excellence.',
    $msg$Dear {student_name},

Congratulations on being named Student Athlete of the Month for {team}. Your consistent effort and contribution to the team have been outstanding.

— Christwood Athletics$msg$,
    false
  ),
  (
    'Coach''s Award',
    'Recognizes attitude, reliability, and dedication to the team.',
    $msg$Dear {student_name},

You have earned the Coach's Award for {team}. Thank you for your attitude, reliability, and dedication to your teammates.

— Christwood Athletics$msg$,
    false
  ),
  (
    'Most Improved Player',
    'Recognizes the athlete who has made the greatest progress.',
    $msg$Dear {student_name},

Congratulations on earning the Most Improved Player award for {team}. Your progress and hard work have been remarkable.

— Christwood Athletics$msg$,
    false
  ),
  (
    'Leadership Award',
    'Recognizes leadership on and off the field.',
    $msg$Dear {student_name},

Congratulations on receiving the Leadership Award for {team}. Your example and leadership make a real difference to the team.

— Christwood Athletics$msg$,
    false
  ),
  (
    'Sportsmanship Award',
    'Recognizes respect, fairness, and positive conduct.',
    $msg$Dear {student_name},

Congratulations on receiving the Sportsmanship Award for {team}. Your respect for teammates, opponents, and officials represents the best of Christwood Athletics.

— Christwood Athletics$msg$,
    false
  ),
  (
    'Academic Excellence Award',
    'Recognizes excellence in academics alongside athletics.',
    $msg$Dear {student_name},

Congratulations on receiving the Academic Excellence Award for {team}. Your balance of academic achievement and athletic commitment is commendable.

— Christwood Athletics$msg$,
    false
  ),
  (
    'Varsity Letter',
    'Recognizes a student who has earned a varsity letter.',
    $msg$Dear {student_name},

Congratulations on earning your Varsity Letter for {team}. This recognition reflects your dedication and contribution to the program.

— Christwood Athletics$msg$,
    false
  )
ON CONFLICT DO NOTHING;

ALTER TABLE public.csw_awards
  ADD COLUMN IF NOT EXISTS award_type_id uuid REFERENCES public.csw_award_types(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS message text NOT NULL DEFAULT '' CHECK (char_length(message) <= 4000),
  ADD COLUMN IF NOT EXISTS certificate_path text NOT NULL DEFAULT '' CHECK (char_length(certificate_path) <= 500),
  ADD COLUMN IF NOT EXISTS certificate_file_name text NOT NULL DEFAULT '' CHECK (char_length(certificate_file_name) <= 255),
  ADD COLUMN IF NOT EXISTS certificate_mime text NOT NULL DEFAULT '' CHECK (char_length(certificate_mime) <= 100),
  ADD COLUMN IF NOT EXISTS sent_at timestamp with time zone,
  ADD COLUMN IF NOT EXISTS created_by uuid REFERENCES auth.users(id) ON DELETE SET NULL DEFAULT auth.uid();

CREATE INDEX IF NOT EXISTS idx_csw_awards_student
ON public.csw_awards (team_id, lower(student_email), award_year DESC);

GRANT SELECT (message, certificate_path, certificate_file_name, certificate_mime, sent_at)
ON public.csw_awards TO anon;

REVOKE SELECT ON TABLE public.csw_awards FROM authenticated;
GRANT SELECT (id, team_id, award_type_id, student_email, student_name, award, season, award_year, message, certificate_path, certificate_file_name, certificate_mime, sent_at, created_at, created_by)
ON public.csw_awards TO authenticated;

CREATE OR REPLACE FUNCTION public.csw_award_internal_notes(p_award_ids uuid[])
RETURNS TABLE(award_id uuid, internal_notes text)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $function$
  SELECT award.id, award.notes
  FROM public.csw_awards AS award
  WHERE public.is_csw_ad_user()
    AND award.id = ANY(COALESCE(p_award_ids, ARRAY[]::uuid[]));
$function$;

REVOKE ALL ON FUNCTION public.csw_award_internal_notes(uuid[]) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.csw_award_internal_notes(uuid[]) TO authenticated;

DROP POLICY IF EXISTS "Staff manage awards" ON public.csw_awards;
DROP POLICY IF EXISTS "ADs manage awards" ON public.csw_awards;
CREATE POLICY "ADs manage awards"
ON public.csw_awards FOR ALL TO authenticated
USING (public.is_csw_ad_user())
WITH CHECK (public.is_csw_ad_user());

INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES (
  'award-certificates',
  'award-certificates',
  true,
  5242880,
  ARRAY['application/pdf', 'image/jpeg', 'image/png', 'image/webp']
)
ON CONFLICT (id) DO UPDATE SET
  public = EXCLUDED.public,
  file_size_limit = EXCLUDED.file_size_limit,
  allowed_mime_types = EXCLUDED.allowed_mime_types;

DROP POLICY IF EXISTS "Public reads award certificates" ON storage.objects;
CREATE POLICY "Public reads award certificates"
ON storage.objects FOR SELECT TO anon, authenticated
USING (bucket_id = 'award-certificates');

DROP POLICY IF EXISTS "ADs manage award certificates" ON storage.objects;
CREATE POLICY "ADs manage award certificates"
ON storage.objects FOR ALL TO authenticated
USING (bucket_id = 'award-certificates' AND public.is_csw_ad_user())
WITH CHECK (bucket_id = 'award-certificates' AND public.is_csw_ad_user());

CREATE OR REPLACE FUNCTION public.csw_student_on_team(p_team_id text, p_student_email text)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $function$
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
      AND team.value ->> 'id' = p_team_id
      AND lower(player.value ->> 'email') = lower(pg_catalog.btrim(COALESCE(p_student_email, '')))
  );
$function$;

REVOKE ALL ON FUNCTION public.csw_student_on_team(text, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.csw_student_on_team(text, text) TO authenticated;

CREATE OR REPLACE FUNCTION public.csw_send_award_notification(p_award_id uuid)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $function$
DECLARE
  v_award public.csw_awards%ROWTYPE;
  v_student_id uuid;
  v_notified boolean := false;
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'Sign in to send awards.' USING ERRCODE = '42501';
  END IF;
  IF NOT public.is_csw_ad_user() THEN
    RAISE EXCEPTION 'Only an Athletic Director can send awards.' USING ERRCODE = '42501';
  END IF;

  SELECT * INTO v_award
  FROM public.csw_awards
  WHERE id = p_award_id
  FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Award not found.' USING ERRCODE = 'P0001';
  END IF;

  SELECT id INTO v_student_id
  FROM public.csw_profiles
  WHERE lower(email) = lower(v_award.student_email)
  LIMIT 1;

  IF v_student_id IS NOT NULL THEN
    INSERT INTO public.csw_user_notifications (user_id, kind, title, body, link)
    VALUES (
      v_student_id,
      'award',
      pg_catalog.left('You received ' || v_award.award, 160),
      pg_catalog.left(
        COALESCE(NULLIF(v_award.message, ''), 'Open the athletics portal to view your award.'),
        1000
      ),
      './?award=' || v_award.id::text
    );
    v_notified := true;
  END IF;

  UPDATE public.csw_awards
  SET sent_at = COALESCE(sent_at, pg_catalog.now())
  WHERE id = v_award.id;

  RETURN pg_catalog.jsonb_build_object(
    'ok', true,
    'notified', v_notified,
    'awardId', v_award.id
  );
END;
$function$;

REVOKE ALL ON FUNCTION public.csw_send_award_notification(uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.csw_send_award_notification(uuid) TO authenticated;

CREATE TABLE IF NOT EXISTS public.csw_progress_notes (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  team_id text NOT NULL CHECK (char_length(team_id) BETWEEN 1 AND 100),
  student_email text NOT NULL CHECK (char_length(student_email) BETWEEN 3 AND 320),
  student_name text NOT NULL DEFAULT '' CHECK (char_length(student_name) <= 200),
  category text NOT NULL DEFAULT 'general'
    CHECK (category IN ('general', 'performance', 'behavior', 'attendance', 'wellbeing', 'academic')),
  status text NOT NULL DEFAULT 'on_track'
    CHECK (status IN ('excellent', 'on_track', 'needs_support', 'injured', 'watch')),
  note text NOT NULL CHECK (char_length(note) BETWEEN 1 AND 4000),
  created_by uuid REFERENCES auth.users(id) ON DELETE SET NULL DEFAULT auth.uid(),
  created_at timestamp with time zone NOT NULL DEFAULT now(),
  updated_at timestamp with time zone NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_csw_progress_notes_team_student
ON public.csw_progress_notes (team_id, lower(student_email), created_at DESC);

ALTER TABLE public.csw_progress_notes ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.csw_progress_notes FORCE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.csw_progress_notes FROM PUBLIC, anon, authenticated;
GRANT SELECT ON TABLE public.csw_progress_notes TO authenticated;

DROP POLICY IF EXISTS "Assigned staff read progress notes" ON public.csw_progress_notes;
CREATE POLICY "Assigned staff read progress notes"
ON public.csw_progress_notes FOR SELECT TO authenticated
USING (public.is_csw_ad_user() OR public.can_manage_csw_team(team_id));

CREATE TABLE IF NOT EXISTS public.csw_progress_checklists (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  team_id text NOT NULL CHECK (char_length(team_id) BETWEEN 1 AND 100),
  title text NOT NULL CHECK (char_length(title) BETWEEN 1 AND 160),
  description text NOT NULL DEFAULT '' CHECK (char_length(description) <= 2000),
  items jsonb NOT NULL DEFAULT '[]'::jsonb
    CHECK (jsonb_typeof(items) = 'array' AND jsonb_array_length(items) BETWEEN 1 AND 50),
  active boolean NOT NULL DEFAULT true,
  created_by uuid REFERENCES auth.users(id) ON DELETE SET NULL DEFAULT auth.uid(),
  created_at timestamp with time zone NOT NULL DEFAULT now(),
  updated_at timestamp with time zone NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_csw_progress_checklists_team
ON public.csw_progress_checklists (team_id, created_at DESC);

ALTER TABLE public.csw_progress_checklists ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.csw_progress_checklists FORCE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.csw_progress_checklists FROM PUBLIC, anon, authenticated;
GRANT SELECT ON TABLE public.csw_progress_checklists TO authenticated;

DROP POLICY IF EXISTS "Assigned staff read progress checklists" ON public.csw_progress_checklists;
CREATE POLICY "Assigned staff read progress checklists"
ON public.csw_progress_checklists FOR SELECT TO authenticated
USING (public.is_csw_ad_user() OR public.can_manage_csw_team(team_id));

CREATE OR REPLACE FUNCTION public.csw_can_manage_progress_checklist(p_checklist_id uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $function$
  SELECT EXISTS (
    SELECT 1
    FROM public.csw_progress_checklists AS checklist
    WHERE checklist.id = p_checklist_id
      AND (public.is_csw_ad_user() OR public.can_manage_csw_team(checklist.team_id))
  );
$function$;

REVOKE ALL ON FUNCTION public.csw_can_manage_progress_checklist(uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.csw_can_manage_progress_checklist(uuid) TO authenticated;

CREATE TABLE IF NOT EXISTS public.csw_progress_checklist_marks (
  checklist_id uuid NOT NULL REFERENCES public.csw_progress_checklists(id) ON DELETE CASCADE,
  student_email text NOT NULL CHECK (char_length(student_email) BETWEEN 3 AND 320),
  item_key text NOT NULL CHECK (char_length(item_key) BETWEEN 1 AND 40),
  done boolean NOT NULL DEFAULT false,
  note text NOT NULL DEFAULT '' CHECK (char_length(note) <= 1000),
  updated_by uuid REFERENCES auth.users(id) ON DELETE SET NULL DEFAULT auth.uid(),
  updated_at timestamp with time zone NOT NULL DEFAULT now(),
  PRIMARY KEY (checklist_id, student_email, item_key)
);

ALTER TABLE public.csw_progress_checklist_marks ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.csw_progress_checklist_marks FORCE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.csw_progress_checklist_marks FROM PUBLIC, anon, authenticated;
GRANT SELECT ON TABLE public.csw_progress_checklist_marks TO authenticated;

DROP POLICY IF EXISTS "Assigned staff read progress checklist marks" ON public.csw_progress_checklist_marks;
CREATE POLICY "Assigned staff read progress checklist marks"
ON public.csw_progress_checklist_marks FOR SELECT TO authenticated
USING (public.csw_can_manage_progress_checklist(checklist_id));

CREATE OR REPLACE FUNCTION public.csw_save_progress_note(
  p_team_id text,
  p_student_email text,
  p_student_name text DEFAULT '',
  p_category text DEFAULT 'general',
  p_status text DEFAULT 'on_track',
  p_note text DEFAULT ''
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $function$
DECLARE
  v_email text := lower(pg_catalog.btrim(COALESCE(p_student_email, '')));
  v_name text := pg_catalog.btrim(COALESCE(p_student_name, ''));
  v_category text := lower(pg_catalog.btrim(COALESCE(p_category, 'general')));
  v_status text := lower(pg_catalog.btrim(COALESCE(p_status, 'on_track')));
  v_note text := pg_catalog.btrim(COALESCE(p_note, ''));
  v_row public.csw_progress_notes%ROWTYPE;
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'Sign in to track student progress.' USING ERRCODE = '42501';
  END IF;
  IF NOT (public.is_csw_ad_user() OR public.can_manage_csw_team(p_team_id)) THEN
    RAISE EXCEPTION 'You can only track students on your assigned teams.' USING ERRCODE = '42501';
  END IF;
  IF NOT public.csw_student_on_team(p_team_id, v_email) THEN
    RAISE EXCEPTION 'This athlete is not on the selected team roster.' USING ERRCODE = 'P0001';
  END IF;
  IF v_category NOT IN ('general', 'performance', 'behavior', 'attendance', 'wellbeing', 'academic') THEN
    v_category := 'general';
  END IF;
  IF v_status NOT IN ('excellent', 'on_track', 'needs_support', 'injured', 'watch') THEN
    v_status := 'on_track';
  END IF;
  IF pg_catalog.char_length(v_note) NOT BETWEEN 1 AND 4000 THEN
    RAISE EXCEPTION 'Add a note between 1 and 4,000 characters.' USING ERRCODE = '22023';
  END IF;

  INSERT INTO public.csw_progress_notes (
    team_id, student_email, student_name, category, status, note, created_by
  )
  VALUES (p_team_id, v_email, v_name, v_category, v_status, v_note, auth.uid())
  RETURNING * INTO v_row;

  RETURN pg_catalog.to_jsonb(v_row);
END;
$function$;

REVOKE ALL ON FUNCTION public.csw_save_progress_note(text, text, text, text, text, text)
FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.csw_save_progress_note(text, text, text, text, text, text)
TO authenticated;

CREATE OR REPLACE FUNCTION public.csw_delete_progress_note(p_note_id uuid)
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $function$
DECLARE
  v_team_id text;
BEGIN
  SELECT team_id INTO v_team_id
  FROM public.csw_progress_notes
  WHERE id = p_note_id
  FOR UPDATE;
  IF v_team_id IS NULL THEN
    RETURN false;
  END IF;
  IF NOT (public.is_csw_ad_user() OR public.can_manage_csw_team(v_team_id)) THEN
    RAISE EXCEPTION 'You can only delete notes for your assigned teams.' USING ERRCODE = '42501';
  END IF;
  DELETE FROM public.csw_progress_notes WHERE id = p_note_id;
  RETURN true;
END;
$function$;

REVOKE ALL ON FUNCTION public.csw_delete_progress_note(uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.csw_delete_progress_note(uuid) TO authenticated;

CREATE OR REPLACE FUNCTION public.csw_save_progress_checklist(
  p_checklist_id uuid,
  p_team_id text,
  p_title text,
  p_description text DEFAULT '',
  p_items jsonb DEFAULT '[]'::jsonb
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $function$
DECLARE
  v_title text := pg_catalog.btrim(COALESCE(p_title, ''));
  v_description text := pg_catalog.btrim(COALESCE(p_description, ''));
  v_items jsonb := '[]'::jsonb;
  v_keys text[] := ARRAY[]::text[];
  v_item record;
  v_label text;
  v_key text;
  v_index integer := 0;
  v_row public.csw_progress_checklists%ROWTYPE;
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'Sign in to manage progress checklists.' USING ERRCODE = '42501';
  END IF;
  IF NOT (public.is_csw_ad_user() OR public.can_manage_csw_team(p_team_id)) THEN
    RAISE EXCEPTION 'You can only manage checklists for your assigned teams.' USING ERRCODE = '42501';
  END IF;
  IF pg_catalog.char_length(v_title) NOT BETWEEN 1 AND 160 THEN
    RAISE EXCEPTION 'Add a checklist title between 1 and 160 characters.' USING ERRCODE = '22023';
  END IF;
  IF pg_catalog.char_length(v_description) > 2000 THEN
    RAISE EXCEPTION 'Keep the checklist description under 2,000 characters.' USING ERRCODE = '22023';
  END IF;
  IF p_items IS NULL
     OR pg_catalog.jsonb_typeof(p_items) <> 'array'
     OR pg_catalog.jsonb_array_length(p_items) NOT BETWEEN 1 AND 50 THEN
    RAISE EXCEPTION 'Add between 1 and 50 checklist items.' USING ERRCODE = '22023';
  END IF;

  FOR v_item IN SELECT value FROM pg_catalog.jsonb_array_elements(p_items)
  LOOP
    v_index := v_index + 1;
    IF pg_catalog.jsonb_typeof(v_item.value) <> 'object' THEN
      RAISE EXCEPTION 'Each checklist item must be an object.' USING ERRCODE = '22023';
    END IF;
    v_label := pg_catalog.btrim(COALESCE(v_item.value ->> 'label', ''));
    v_key := lower(pg_catalog.btrim(COALESCE(v_item.value ->> 'key', '')));
    IF pg_catalog.char_length(v_label) NOT BETWEEN 1 AND 200 THEN
      RAISE EXCEPTION 'Each checklist item needs a label under 200 characters.' USING ERRCODE = '22023';
    END IF;
    IF v_key = '' OR v_key !~ '^[a-z0-9_-]{1,40}$' THEN
      v_key := 'item_' || v_index::text;
    END IF;
    IF v_key = ANY(v_keys) THEN
      v_key := v_key || '_' || v_index::text;
    END IF;
    v_keys := pg_catalog.array_append(v_keys, v_key);
    v_items := v_items || pg_catalog.jsonb_build_array(
      pg_catalog.jsonb_build_object('key', v_key, 'label', v_label)
    );
  END LOOP;

  IF p_checklist_id IS NULL THEN
    INSERT INTO public.csw_progress_checklists (
      team_id, title, description, items, created_by
    )
    VALUES (p_team_id, v_title, v_description, v_items, auth.uid())
    RETURNING * INTO v_row;
  ELSE
    UPDATE public.csw_progress_checklists
    SET title = v_title,
        description = v_description,
        items = v_items,
        updated_at = pg_catalog.now()
    WHERE id = p_checklist_id
      AND team_id = p_team_id
    RETURNING * INTO v_row;
    IF NOT FOUND THEN
      RAISE EXCEPTION 'Checklist not found for this team.' USING ERRCODE = 'P0001';
    END IF;
  END IF;

  RETURN pg_catalog.to_jsonb(v_row);
END;
$function$;

REVOKE ALL ON FUNCTION public.csw_save_progress_checklist(uuid, text, text, text, jsonb)
FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.csw_save_progress_checklist(uuid, text, text, text, jsonb)
TO authenticated;

CREATE OR REPLACE FUNCTION public.csw_delete_progress_checklist(p_checklist_id uuid)
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $function$
DECLARE
  v_team_id text;
BEGIN
  SELECT team_id INTO v_team_id
  FROM public.csw_progress_checklists
  WHERE id = p_checklist_id
  FOR UPDATE;
  IF v_team_id IS NULL THEN
    RETURN false;
  END IF;
  IF NOT (public.is_csw_ad_user() OR public.can_manage_csw_team(v_team_id)) THEN
    RAISE EXCEPTION 'You can only delete checklists for your assigned teams.' USING ERRCODE = '42501';
  END IF;
  DELETE FROM public.csw_progress_checklists WHERE id = p_checklist_id;
  RETURN true;
END;
$function$;

REVOKE ALL ON FUNCTION public.csw_delete_progress_checklist(uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.csw_delete_progress_checklist(uuid) TO authenticated;

CREATE OR REPLACE FUNCTION public.csw_set_progress_mark(
  p_checklist_id uuid,
  p_student_email text,
  p_item_key text,
  p_done boolean DEFAULT false,
  p_note text DEFAULT ''
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $function$
DECLARE
  v_checklist public.csw_progress_checklists%ROWTYPE;
  v_email text := lower(pg_catalog.btrim(COALESCE(p_student_email, '')));
  v_key text := lower(pg_catalog.btrim(COALESCE(p_item_key, '')));
  v_note text := pg_catalog.btrim(COALESCE(p_note, ''));
  v_row public.csw_progress_checklist_marks%ROWTYPE;
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'Sign in to update checklist progress.' USING ERRCODE = '42501';
  END IF;

  SELECT * INTO v_checklist
  FROM public.csw_progress_checklists
  WHERE id = p_checklist_id;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Checklist not found.' USING ERRCODE = 'P0001';
  END IF;
  IF NOT (public.is_csw_ad_user() OR public.can_manage_csw_team(v_checklist.team_id)) THEN
    RAISE EXCEPTION 'You can only update checklists for your assigned teams.' USING ERRCODE = '42501';
  END IF;
  IF NOT public.csw_student_on_team(v_checklist.team_id, v_email) THEN
    RAISE EXCEPTION 'This athlete is not on the checklist team roster.' USING ERRCODE = 'P0001';
  END IF;
  IF NOT EXISTS (
    SELECT 1
    FROM pg_catalog.jsonb_array_elements(v_checklist.items) AS item(value)
    WHERE item.value ->> 'key' = v_key
  ) THEN
    RAISE EXCEPTION 'Checklist item not found.' USING ERRCODE = 'P0001';
  END IF;
  IF pg_catalog.char_length(v_note) > 1000 THEN
    RAISE EXCEPTION 'Keep checklist notes under 1,000 characters.' USING ERRCODE = '22023';
  END IF;

  INSERT INTO public.csw_progress_checklist_marks (
    checklist_id, student_email, item_key, done, note, updated_by, updated_at
  )
  VALUES (p_checklist_id, v_email, v_key, COALESCE(p_done, false), v_note, auth.uid(), pg_catalog.now())
  ON CONFLICT (checklist_id, student_email, item_key) DO UPDATE SET
    done = EXCLUDED.done,
    note = EXCLUDED.note,
    updated_by = EXCLUDED.updated_by,
    updated_at = pg_catalog.now()
  RETURNING * INTO v_row;

  RETURN pg_catalog.to_jsonb(v_row);
END;
$function$;

REVOKE ALL ON FUNCTION public.csw_set_progress_mark(uuid, text, text, boolean, text)
FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.csw_set_progress_mark(uuid, text, text, boolean, text)
TO authenticated;

NOTIFY pgrst, 'reload schema';
