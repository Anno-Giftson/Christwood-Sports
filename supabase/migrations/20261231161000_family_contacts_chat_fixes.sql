-- Follow-up fixes for the family contacts RPC: changing a student email
-- moves contacts first, so clear both the old and new addresses before the
-- replacement contacts are inserted. Also reject duplicate contact emails.

CREATE OR REPLACE FUNCTION public.admin_save_student_contacts(
  p_student_email text,
  p_contacts jsonb,
  p_old_student_email text DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, auth, pg_temp
AS $$
DECLARE
  v_email text := lower(btrim(COALESCE(p_student_email, '')));
  v_old_email text := lower(btrim(COALESCE(NULLIF(p_old_student_email, ''), p_student_email, '')));
  v_contact jsonb;
  v_priority integer;
  v_name text;
  v_phone text;
  v_contact_email text;
  v_relationship text;
  v_parent_id uuid;
  v_parent_ids uuid[] := ARRAY[]::uuid[];
  v_result jsonb;
BEGIN
  IF NOT public.is_csw_ad_user() THEN
    RAISE EXCEPTION 'Athletic Director access required';
  END IF;
  IF v_email !~* '^[^@\s]+@[^@\s]+\.[^@\s]+$' THEN
    RAISE EXCEPTION 'Enter a valid student email address';
  END IF;
  IF jsonb_typeof(p_contacts) <> 'array'
     OR jsonb_array_length(p_contacts) < 2
     OR jsonb_array_length(p_contacts) > 3 THEN
    RAISE EXCEPTION 'Add two or three emergency contacts';
  END IF;

  FOR v_contact IN SELECT value FROM jsonb_array_elements(p_contacts) LOOP
    v_priority := COALESCE((v_contact ->> 'priority')::integer, 0);
    v_name := btrim(COALESCE(v_contact ->> 'fullName', ''));
    v_phone := btrim(COALESCE(v_contact ->> 'phone', ''));
    v_contact_email := lower(btrim(COALESCE(v_contact ->> 'email', '')));
    v_relationship := COALESCE(NULLIF(btrim(v_contact ->> 'relationship'), ''), 'Emergency contact');
    IF v_priority NOT BETWEEN 1 AND 3 THEN
      RAISE EXCEPTION 'Each contact needs a priority from 1 to 3';
    END IF;
    IF v_name = '' OR v_phone = '' THEN
      RAISE EXCEPTION 'Every contact needs a name and phone number';
    END IF;
    IF v_contact_email <> '' AND v_contact_email !~* '^[^@\s]+@[^@\s]+\.[^@\s]+$' THEN
      RAISE EXCEPTION 'Enter a valid contact email address';
    END IF;
  END LOOP;

  IF NOT EXISTS (SELECT 1 FROM jsonb_array_elements(p_contacts) item WHERE (item ->> 'priority')::integer = 1)
     OR NOT EXISTS (SELECT 1 FROM jsonb_array_elements(p_contacts) item WHERE (item ->> 'priority')::integer = 2) THEN
    RAISE EXCEPTION 'Contact 1 and contact 2 are required';
  END IF;

  IF EXISTS (
    SELECT 1
    FROM jsonb_array_elements(p_contacts) a
    JOIN jsonb_array_elements(p_contacts) b
      ON (a.value ->> 'priority')::integer < (b.value ->> 'priority')::integer
    WHERE lower(COALESCE(a.value ->> 'email', '')) <> ''
      AND lower(COALESCE(a.value ->> 'email', '')) = lower(COALESCE(b.value ->> 'email', ''))
  ) THEN
    RAISE EXCEPTION 'Each contact must use a different email address';
  END IF;

  DELETE FROM public.csw_student_contacts WHERE lower(student_email) IN (v_old_email, v_email);

  FOR v_contact IN SELECT value FROM jsonb_array_elements(p_contacts) LOOP
    v_priority := (v_contact ->> 'priority')::integer;
    v_name := btrim(v_contact ->> 'fullName');
    v_phone := btrim(v_contact ->> 'phone');
    v_contact_email := lower(btrim(COALESCE(v_contact ->> 'email', '')));
    v_relationship := COALESCE(NULLIF(btrim(v_contact ->> 'relationship'), ''), 'Emergency contact');
    v_parent_id := NULL;

    IF v_contact_email <> '' THEN
      SELECT id INTO v_parent_id
      FROM public.csw_parent_profiles
      WHERE lower(email) = v_contact_email
      LIMIT 1;
    END IF;

    INSERT INTO public.csw_student_contacts
      (student_email, full_name, relationship, phone, email, priority, can_pickup, parent_id)
    VALUES
      (v_email, v_name, v_relationship, v_phone, NULLIF(v_contact_email, ''), v_priority, COALESCE((v_contact ->> 'canPickup')::boolean, true), v_parent_id)
    ON CONFLICT (student_email, priority) DO UPDATE SET
      full_name = EXCLUDED.full_name,
      relationship = EXCLUDED.relationship,
      phone = EXCLUDED.phone,
      email = EXCLUDED.email,
      can_pickup = EXCLUDED.can_pickup,
      parent_id = EXCLUDED.parent_id,
      updated_at = now();

    IF v_parent_id IS NOT NULL THEN
      INSERT INTO public.csw_parent_links (parent_id, student_email, relationship)
      VALUES (v_parent_id, v_email, v_relationship)
      ON CONFLICT (parent_id, student_email) DO UPDATE SET relationship = EXCLUDED.relationship;
      v_parent_ids := array_append(v_parent_ids, v_parent_id);
    END IF;
  END LOOP;

  INSERT INTO public.csw_athlete_eligibility
    (student_email, student_name, grade, emergency_contact_name, emergency_contact_phone, updated_by, updated_at)
  SELECT v_email, COALESCE(profile.full_name, ''), COALESCE(profile.grade, ''),
         contact.full_name, contact.phone, auth.uid(), now()
  FROM public.csw_student_contacts contact
  LEFT JOIN public.csw_profiles profile ON lower(profile.email) = v_email
  WHERE lower(contact.student_email) = v_email AND contact.priority = 1
  ON CONFLICT (student_email) DO UPDATE SET
    student_name = EXCLUDED.student_name,
    grade = EXCLUDED.grade,
    emergency_contact_name = EXCLUDED.emergency_contact_name,
    emergency_contact_phone = EXCLUDED.emergency_contact_phone,
    updated_by = EXCLUDED.updated_by,
    updated_at = EXCLUDED.updated_at;

  FOR v_parent_id IN SELECT DISTINCT unnest(v_parent_ids) LOOP
    PERFORM public.sync_csw_family_group(v_parent_id);
  END LOOP;

  SELECT jsonb_agg(to_jsonb(contact) ORDER BY contact.priority)
  INTO v_result
  FROM public.csw_student_contacts contact
  WHERE lower(contact.student_email) = v_email;

  RETURN COALESCE(v_result, '[]'::jsonb);
END;
$$;

REVOKE ALL ON FUNCTION public.admin_save_student_contacts(text, jsonb, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.admin_save_student_contacts(text, jsonb, text) TO authenticated;
