-- Let an AD update a student or staff profile and keep email references in sync.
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
