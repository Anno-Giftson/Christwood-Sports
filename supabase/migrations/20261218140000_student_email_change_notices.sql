-- Let students confirm an AD-initiated sign-in email change and report a wrong email.
CREATE TABLE IF NOT EXISTS public.csw_email_change_notices (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  student_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  actor_id uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  old_email text NOT NULL,
  new_email text NOT NULL,
  acknowledged_at timestamptz,
  disputed_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS csw_email_change_notices_student_created_idx
ON public.csw_email_change_notices (student_id, created_at DESC);

ALTER TABLE public.csw_email_change_notices ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.csw_email_change_notices FORCE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.csw_email_change_notices FROM PUBLIC, anon, authenticated;
GRANT SELECT ON TABLE public.csw_email_change_notices TO authenticated;

DROP POLICY IF EXISTS "Students read own email change notices" ON public.csw_email_change_notices;
CREATE POLICY "Students read own email change notices"
ON public.csw_email_change_notices FOR SELECT TO authenticated
USING (student_id = auth.uid());

CREATE OR REPLACE FUNCTION public.get_csw_pending_email_change_notice()
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_notice jsonb;
BEGIN
  IF auth.uid() IS NULL THEN
    RETURN NULL;
  END IF;

  SELECT jsonb_build_object(
    'id', notice.id,
    'old_email', notice.old_email,
    'new_email', notice.new_email,
    'created_at', notice.created_at,
    'actor_id', notice.actor_id,
    'actor_name', actor.full_name,
    'actor_email', actor.email
  )
    INTO v_notice
    FROM public.csw_email_change_notices AS notice
    LEFT JOIN public.csw_profiles AS actor ON actor.id = notice.actor_id
   WHERE notice.student_id = auth.uid()
     AND notice.acknowledged_at IS NULL
     AND notice.disputed_at IS NULL
   ORDER BY notice.created_at DESC
   LIMIT 1;

  RETURN v_notice;
END;
$$;

REVOKE ALL ON FUNCTION public.get_csw_pending_email_change_notice() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.get_csw_pending_email_change_notice() TO authenticated;

CREATE OR REPLACE FUNCTION public.acknowledge_csw_email_change_notice(p_notice_id uuid)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_updated integer;
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'Sign in to confirm your email change.' USING ERRCODE = '42501';
  END IF;

  UPDATE public.csw_email_change_notices
     SET acknowledged_at = now()
   WHERE id = p_notice_id
     AND student_id = auth.uid()
     AND acknowledged_at IS NULL
     AND disputed_at IS NULL;

  GET DIAGNOSTICS v_updated = ROW_COUNT;
  IF v_updated = 0 THEN
    RAISE EXCEPTION 'Email change notice not found.' USING ERRCODE = 'P0002';
  END IF;

  RETURN jsonb_build_object('acknowledged', true);
END;
$$;

REVOKE ALL ON FUNCTION public.acknowledge_csw_email_change_notice(uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.acknowledge_csw_email_change_notice(uuid) TO authenticated;

CREATE OR REPLACE FUNCTION public.report_csw_email_change_dispute(p_notice_id uuid)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_student_id uuid := auth.uid();
  v_actor_id uuid;
  v_actor_name text;
  v_new_email text;
  v_student_name text;
  v_notified integer := 0;
BEGIN
  IF v_student_id IS NULL THEN
    RAISE EXCEPTION 'Sign in to report an email change.' USING ERRCODE = '42501';
  END IF;

  SELECT notice.actor_id, notice.new_email, student.full_name
    INTO v_actor_id, v_new_email, v_student_name
    FROM public.csw_email_change_notices AS notice
    JOIN public.csw_profiles AS student ON student.id = notice.student_id
   WHERE notice.id = p_notice_id
     AND notice.student_id = v_student_id
     AND notice.disputed_at IS NULL
   FOR UPDATE OF notice;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Email change notice not found.' USING ERRCODE = 'P0002';
  END IF;

  UPDATE public.csw_email_change_notices
     SET disputed_at = now()
   WHERE id = p_notice_id;

  SELECT full_name INTO v_actor_name
    FROM public.csw_profiles
   WHERE id = v_actor_id;

  IF v_actor_id IS NOT NULL THEN
    INSERT INTO public.csw_user_notifications (user_id, kind, title, body, link)
    VALUES (
      v_actor_id,
      'email_change',
      'Student email change needs review',
      pg_catalog.left(
        format('%s says the email change to %s is wrong. Please review their profile and correct it.',
          v_student_name, v_new_email),
        1000
      ),
      ''
    );
    v_notified := 1;
  ELSE
    INSERT INTO public.csw_user_notifications (user_id, kind, title, body, link)
    SELECT profile.id,
           'email_change',
           'Student email change needs review',
           pg_catalog.left(
             format('%s says the email change to %s is wrong. Please review their profile and correct it.',
               v_student_name, v_new_email),
             1000
           ),
           ''
      FROM public.csw_profiles AS profile
     WHERE profile.role = 'AD';
    GET DIAGNOSTICS v_notified = ROW_COUNT;
  END IF;

  INSERT INTO public.csw_user_notifications (user_id, kind, title, body, link)
  VALUES (
    v_student_id,
    'email_change',
    'Email report sent',
    'Your Athletic Director will review the email on your account.',
    ''
  );

  RETURN jsonb_build_object('reported', true, 'actor_name', v_actor_name, 'notified', v_notified);
END;
$$;

REVOKE ALL ON FUNCTION public.report_csw_email_change_dispute(uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.report_csw_email_change_dispute(uuid) TO authenticated;

CREATE OR REPLACE FUNCTION public.admin_update_profile_identity(
  p_actor uuid,
  p_target uuid,
  p_email text,
  p_full_name text,
  p_grade text DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_role text;
  v_old_email text;
  v_new_email text := lower(btrim(coalesce(p_email, '')));
  v_name text := btrim(coalesce(p_full_name, ''));
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM public.csw_profiles WHERE id = p_actor AND role = 'AD'
  ) THEN
    RAISE EXCEPTION 'Only an Athletic Director can update account profiles';
  END IF;

  IF v_new_email !~ '^[^@[:space:]]+@[^@[:space:]]+\.[^@[:space:]]+$' THEN
    RAISE EXCEPTION 'Enter a valid email address';
  END IF;
  IF char_length(v_name) < 1 OR char_length(v_name) > 200 THEN
    RAISE EXCEPTION 'Enter a name of 200 characters or fewer';
  END IF;

  SELECT role, lower(email)
    INTO v_role, v_old_email
    FROM public.csw_profiles
   WHERE id = p_target
   FOR UPDATE;

  IF v_role IS NULL THEN
    RAISE EXCEPTION 'Account not found';
  END IF;
  IF v_role NOT IN ('STUDENT', 'AD', 'COACH', 'NURSE') THEN
    RAISE EXCEPTION 'Only student and staff profiles can be updated here';
  END IF;
  IF v_role = 'STUDENT' AND p_grade NOT IN ('9', '10', '11', '12', 'Graduated', 'Archived') THEN
    RAISE EXCEPTION 'Choose a valid student grade';
  END IF;
  IF v_role <> 'STUDENT' AND nullif(btrim(coalesce(p_grade, '')), '') IS NOT NULL THEN
    RAISE EXCEPTION 'Only student profiles have a grade';
  END IF;
  IF EXISTS (
    SELECT 1 FROM public.csw_profiles
     WHERE id <> p_target AND lower(email) = v_new_email
  ) THEN
    RAISE EXCEPTION 'Another portal account already uses that email';
  END IF;
  IF EXISTS (
    SELECT 1 FROM public.csw_parent_profiles WHERE lower(email) = v_new_email
  ) THEN
    RAISE EXCEPTION 'A parent account already uses that email';
  END IF;

  UPDATE public.csw_profiles
     SET email = v_new_email,
         full_name = v_name,
         grade = CASE WHEN v_role = 'STUDENT' THEN p_grade ELSE grade END
   WHERE id = p_target;

  IF v_old_email <> v_new_email THEN
    IF v_role = 'STUDENT' THEN
      UPDATE public.csw_athlete_eligibility SET student_email = v_new_email WHERE lower(student_email) = v_old_email;
      UPDATE public.csw_attendance_checkins SET student_email = v_new_email WHERE lower(student_email) = v_old_email;
      UPDATE public.csw_awards SET student_email = v_new_email WHERE lower(student_email) = v_old_email;
      UPDATE public.csw_coach_attendance_notes SET student_email = v_new_email WHERE lower(student_email) = v_old_email;
      UPDATE public.csw_coach_roster_notes SET student_email = v_new_email WHERE lower(student_email) = v_old_email;
      UPDATE public.csw_game_attendance SET student_email = v_new_email WHERE lower(student_email) = v_old_email;
      UPDATE public.csw_game_rsvps SET student_email = v_new_email WHERE lower(student_email) = v_old_email;
      UPDATE public.csw_injury_reports SET student_email = v_new_email WHERE lower(student_email) = v_old_email;
      UPDATE public.csw_parent_links SET student_email = v_new_email WHERE lower(student_email) = v_old_email;
      UPDATE public.csw_player_stats SET student_email = v_new_email WHERE lower(student_email) = v_old_email;
      UPDATE public.csw_practice_attendance SET student_email = v_new_email WHERE lower(student_email) = v_old_email;
      UPDATE public.csw_progress_checklist_marks SET student_email = v_new_email WHERE lower(student_email) = v_old_email;
      UPDATE public.csw_progress_notes SET student_email = v_new_email WHERE lower(student_email) = v_old_email;
      UPDATE public.csw_tryout_evaluations SET student_email = v_new_email WHERE lower(student_email) = v_old_email;
      UPDATE public.csw_photo_submissions
         SET athlete_emails = array_replace(athlete_emails, v_old_email, v_new_email)
       WHERE v_old_email = ANY(athlete_emails);
    ELSE
      UPDATE public.teams SET coach_email = v_new_email WHERE lower(coach_email) = v_old_email;
    END IF;

    UPDATE public.csw_chat_channel_reads SET user_email = v_new_email WHERE lower(user_email) = v_old_email;
    UPDATE public.csw_chat_messages SET sender_email = v_new_email WHERE lower(sender_email) = v_old_email;
    UPDATE public.csw_chat_reactions SET user_email = v_new_email WHERE lower(user_email) = v_old_email;
    UPDATE public.csw_chat_scheduled_messages SET created_by_email = v_new_email WHERE lower(created_by_email) = v_old_email;
    UPDATE public.csw_chat_message_reports SET reporter_email = v_new_email WHERE lower(reporter_email) = v_old_email;
    UPDATE public.csw_chat_channels SET created_by_email = v_new_email WHERE lower(created_by_email) = v_old_email;
    UPDATE public.csw_chat_channels
       SET member_emails = array_replace(member_emails, v_old_email, v_new_email)
     WHERE v_old_email = ANY(member_emails);

    IF v_role = 'STUDENT' THEN
      INSERT INTO public.csw_email_change_notices (student_id, actor_id, old_email, new_email)
      VALUES (p_target, p_actor, v_old_email, v_new_email);
    END IF;
  END IF;

  INSERT INTO public.csw_audit_log (actor_id, action, entity, record_id, team_id)
  VALUES (p_actor, 'UPDATE', 'csw_profiles', p_target::text, NULL);

  RETURN jsonb_build_object(
    'id', p_target,
    'email', v_new_email,
    'full_name', v_name,
    'role', v_role,
    'grade', CASE WHEN v_role = 'STUDENT' THEN p_grade ELSE NULL END
  );
END;
$$;

REVOKE ALL ON FUNCTION public.admin_update_profile_identity(uuid, uuid, text, text, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.admin_update_profile_identity(uuid, uuid, text, text, text) TO service_role;
