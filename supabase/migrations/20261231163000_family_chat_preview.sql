-- Let the Athletic Director preview a student's linked family chat without
-- changing the signed-in account. Normal parent/student access still resolves
-- the family from the authenticated user.
DROP FUNCTION IF EXISTS public.get_csw_family_chat();

CREATE OR REPLACE FUNCTION public.get_csw_family_chat(
  p_student_email text DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public, auth, pg_temp
AS $function$
DECLARE
  v_profile public.csw_profiles%ROWTYPE;
  v_family_id uuid;
  v_preview_email text := pg_catalog.lower(pg_catalog.btrim(COALESCE(p_student_email, '')));
BEGIN
  IF auth.uid() IS NULL THEN
    RETURN NULL;
  END IF;

  IF v_preview_email <> '' THEN
    SELECT * INTO v_profile FROM public.csw_profiles WHERE id = auth.uid();
    IF NOT FOUND OR v_profile.role <> 'AD' THEN
      RAISE EXCEPTION 'Family preview is available to the Athletic Director.'
        USING ERRCODE = '42501';
    END IF;

    SELECT family.id INTO v_family_id
    FROM public.csw_family_groups AS family
    JOIN public.csw_family_members AS member ON member.family_id = family.id
    WHERE pg_catalog.lower(member.member_email) = v_preview_email
      AND member.member_role = 'STUDENT'
    ORDER BY family.created_at DESC
    LIMIT 1;
  ELSE
    v_family_id := public.csw_current_family_id();
  END IF;

  IF v_family_id IS NULL THEN
    RETURN NULL;
  END IF;

  RETURN jsonb_build_object(
    'familyId', v_family_id,
    'familyName', (SELECT name FROM public.csw_family_groups WHERE id = v_family_id),
    'members', COALESCE((
      SELECT jsonb_agg(jsonb_build_object(
        'email', member_email,
        'name', member_name,
        'role', member_role
      ) ORDER BY member_role, member_name)
      FROM public.csw_family_members
      WHERE family_id = v_family_id
    ), '[]'::jsonb),
    'messages', COALESCE((
      SELECT jsonb_agg(jsonb_build_object(
        'id', recent.id,
        'senderId', recent.sender_id,
        'senderEmail', recent.sender_email,
        'senderName', recent.sender_name,
        'message', recent.message,
        'createdAt', recent.created_at
      ) ORDER BY recent.created_at)
      FROM (
        SELECT id, sender_id, sender_email, sender_name, message, created_at
        FROM public.csw_family_messages
        WHERE family_id = v_family_id
        ORDER BY created_at DESC
        LIMIT 200
      ) recent
    ), '[]'::jsonb)
  );
END;
$function$;

REVOKE ALL ON FUNCTION public.get_csw_family_chat(text)
FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.get_csw_family_chat(text)
TO authenticated;

NOTIFY pgrst, 'reload schema';
