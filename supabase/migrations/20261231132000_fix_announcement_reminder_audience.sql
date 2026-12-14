-- The announcement form uses STUDENTS, PARENTS, and STAFF labels, while
-- profiles store STUDENT, PARENT, and staff-specific roles. Match the same
-- audience rules used by the portal so reminders reach the right people.
CREATE OR REPLACE FUNCTION public.resend_csw_announcement_to_unacknowledged(
  p_announcement_id text,
  p_title text,
  p_body text,
  p_link text,
  p_roles text[],
  p_grades text[]
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, auth, pg_temp
AS $$
DECLARE
  v_id text := btrim(COALESCE(p_announcement_id, ''));
  v_count integer := 0;
BEGIN
  IF NOT public.is_csw_ad_user() THEN
    RAISE EXCEPTION 'Only an Athletic Director can resend announcement reminders.' USING ERRCODE = '42501';
  END IF;
  IF v_id = '' OR char_length(v_id) > 80 THEN
    RAISE EXCEPTION 'Invalid announcement.' USING ERRCODE = '22023';
  END IF;

  INSERT INTO public.csw_user_notifications (user_id, kind, title, body, link)
  SELECT
    p.id,
    'announcement',
    left(COALESCE(NULLIF(btrim(p_title), ''), 'Athletics announcement'), 160),
    left(COALESCE(p_body, ''), 1000),
    left(COALESCE(NULLIF(btrim(p_link), ''), '#announcements-section'), 500)
  FROM public.csw_profiles p
  WHERE (
      COALESCE(array_length(p_roles, 1), 0) = 0
      OR 'ALL' = ANY (p_roles)
      OR 'PUBLIC' = ANY (p_roles)
      OR (p.role = 'STUDENT' AND 'STUDENTS' = ANY (p_roles))
      OR (p.role = 'PARENT' AND 'PARENTS' = ANY (p_roles))
      OR (p.role IN ('AD', 'COACH', 'NURSE', 'SUPERVISOR') AND 'STAFF' = ANY (p_roles))
    )
    AND (
      COALESCE(array_length(p_grades, 1), 0) = 0
      OR p.role <> 'STUDENT'
      OR p.grade = ANY (p_grades)
    )
    AND NOT EXISTS (
      SELECT 1
      FROM public.csw_announcement_acknowledgements a
      WHERE a.announcement_id = v_id AND a.user_id = p.id
    );

  GET DIAGNOSTICS v_count = ROW_COUNT;
  RETURN jsonb_build_object('recipients', v_count);
END;
$$;

REVOKE ALL ON FUNCTION public.resend_csw_announcement_to_unacknowledged(text, text, text, text, text[], text[]) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.resend_csw_announcement_to_unacknowledged(text, text, text, text, text[], text[]) TO authenticated;
