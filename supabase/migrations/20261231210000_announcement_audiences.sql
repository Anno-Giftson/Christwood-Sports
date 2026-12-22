-- Add coach- and AD-specific announcement audiences so reminders follow the
-- same targeting rules as the portal announcement feed.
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

  WITH recipients AS (
    SELECT profile.id, profile.role, profile.grade
    FROM public.csw_profiles AS profile
    UNION ALL
    SELECT parent.id, 'PARENT'::text, NULL::text
    FROM public.csw_parent_profiles AS parent
    WHERE NOT EXISTS (
      SELECT 1 FROM public.csw_profiles AS existing WHERE existing.id = parent.id
    )
  )
  INSERT INTO public.csw_user_notifications (user_id, kind, title, body, link)
  SELECT
    recipient.id,
    'announcement',
    left(COALESCE(NULLIF(btrim(p_title), ''), 'Athletics announcement'), 160),
    left(COALESCE(p_body, ''), 1000),
    left(COALESCE(NULLIF(btrim(p_link), ''), '#announcements-section'), 500)
  FROM recipients AS recipient
  WHERE (
      COALESCE(array_length(p_roles, 1), 0) = 0
      OR 'ALL' = ANY (p_roles)
      OR 'PUBLIC' = ANY (p_roles)
      OR (recipient.role = 'STUDENT' AND 'STUDENTS' = ANY (p_roles))
      OR (recipient.role = 'PARENT' AND 'PARENTS' = ANY (p_roles))
      OR (recipient.role = 'COACH' AND 'COACHES' = ANY (p_roles))
      OR (recipient.role = 'AD' AND 'ADMINS' = ANY (p_roles))
      OR (recipient.role IN ('AD', 'COACH', 'NURSE', 'SUPERVISOR') AND 'STAFF' = ANY (p_roles))
    )
    AND (
      COALESCE(array_length(p_grades, 1), 0) = 0
      OR recipient.role <> 'STUDENT'
      OR recipient.grade = ANY (p_grades)
    )
    AND NOT EXISTS (
      SELECT 1
      FROM public.csw_announcement_acknowledgements AS ack
      WHERE ack.announcement_id = v_id AND ack.user_id = recipient.id
    );

  GET DIAGNOSTICS v_count = ROW_COUNT;
  RETURN jsonb_build_object('recipients', v_count);
END;
$$;

REVOKE ALL ON FUNCTION public.resend_csw_announcement_to_unacknowledged(text, text, text, text, text[], text[]) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.resend_csw_announcement_to_unacknowledged(text, text, text, text, text[], text[]) TO authenticated;
