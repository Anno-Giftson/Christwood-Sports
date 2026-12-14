-- Announcement acknowledgement tracking and targeted reminders. Signed-in
-- users can acknowledge an announcement; ADs can resend an in-app reminder to
-- the audience members who have not acknowledged it yet.
CREATE TABLE IF NOT EXISTS public.csw_announcement_acknowledgements (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  announcement_id text NOT NULL CHECK (char_length(announcement_id) BETWEEN 1 AND 80),
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  user_email text NOT NULL DEFAULT '' CHECK (char_length(user_email) <= 320),
  user_name text NOT NULL DEFAULT '' CHECK (char_length(user_name) <= 160),
  acknowledged_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (announcement_id, user_id)
);

CREATE INDEX IF NOT EXISTS idx_csw_announcement_ack_announcement
  ON public.csw_announcement_acknowledgements (announcement_id, acknowledged_at DESC);

ALTER TABLE public.csw_announcement_acknowledgements ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.csw_announcement_acknowledgements FORCE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.csw_announcement_acknowledgements FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT, UPDATE ON TABLE public.csw_announcement_acknowledgements TO authenticated;

DROP POLICY IF EXISTS "Users read own announcement acknowledgements" ON public.csw_announcement_acknowledgements;
CREATE POLICY "Users read own announcement acknowledgements"
ON public.csw_announcement_acknowledgements FOR SELECT TO authenticated
USING (user_id = (SELECT auth.uid()) OR public.is_csw_ad_user());

DROP POLICY IF EXISTS "Users insert own announcement acknowledgements" ON public.csw_announcement_acknowledgements;
CREATE POLICY "Users insert own announcement acknowledgements"
ON public.csw_announcement_acknowledgements FOR INSERT TO authenticated
WITH CHECK (user_id = (SELECT auth.uid()));

DROP POLICY IF EXISTS "Users update own announcement acknowledgements" ON public.csw_announcement_acknowledgements;
CREATE POLICY "Users update own announcement acknowledgements"
ON public.csw_announcement_acknowledgements FOR UPDATE TO authenticated
USING (user_id = (SELECT auth.uid()))
WITH CHECK (user_id = (SELECT auth.uid()));

CREATE OR REPLACE FUNCTION public.acknowledge_csw_announcement(p_announcement_id text)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, auth, pg_temp
AS $$
DECLARE
  v_email text;
  v_name text;
  v_id text := btrim(COALESCE(p_announcement_id, ''));
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'Sign in to acknowledge announcements.' USING ERRCODE = '42501';
  END IF;
  IF v_id = '' OR char_length(v_id) > 80 THEN
    RAISE EXCEPTION 'Invalid announcement.' USING ERRCODE = '22023';
  END IF;

  SELECT email, full_name INTO v_email, v_name
  FROM public.csw_profiles
  WHERE id = auth.uid();

  INSERT INTO public.csw_announcement_acknowledgements
    (announcement_id, user_id, user_email, user_name)
  VALUES
    (v_id, auth.uid(), left(COALESCE(v_email, ''), 320), left(COALESCE(v_name, ''), 160))
  ON CONFLICT (announcement_id, user_id) DO UPDATE
    SET acknowledged_at = now(),
        user_email = EXCLUDED.user_email,
        user_name = EXCLUDED.user_name;

  RETURN jsonb_build_object('acknowledged', true);
END;
$$;

REVOKE ALL ON FUNCTION public.acknowledge_csw_announcement(text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.acknowledge_csw_announcement(text) TO authenticated;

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
    left(COALESCE(p_link, ''), 500)
  FROM public.csw_profiles p
  WHERE (COALESCE(array_length(p_roles, 1), 0) = 0 OR p.role = ANY (p_roles))
    AND (COALESCE(array_length(p_grades, 1), 0) = 0 OR p.grade = ANY (p_grades))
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
