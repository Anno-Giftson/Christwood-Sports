-- Family groups, emergency contacts, and a small text-only family chat.
-- Parent accounts remain in csw_parent_profiles; this migration adds the
-- contact records that can exist without a login and links siblings through
-- the parent account they share.

CREATE TABLE IF NOT EXISTS public.csw_student_contacts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  student_email text NOT NULL CHECK (char_length(student_email) BETWEEN 3 AND 320),
  full_name text NOT NULL CHECK (char_length(full_name) BETWEEN 1 AND 200),
  relationship text NOT NULL DEFAULT 'Parent/Guardian' CHECK (char_length(relationship) BETWEEN 1 AND 80),
  phone text CHECK (phone IS NULL OR char_length(phone) <= 40),
  email text CHECK (email IS NULL OR char_length(email) BETWEEN 3 AND 320),
  priority smallint NOT NULL CHECK (priority BETWEEN 1 AND 3),
  can_pickup boolean NOT NULL DEFAULT true,
  parent_id uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  created_at timestamp with time zone NOT NULL DEFAULT now(),
  updated_at timestamp with time zone NOT NULL DEFAULT now(),
  UNIQUE (student_email, priority)
);

CREATE INDEX IF NOT EXISTS idx_csw_student_contacts_student
ON public.csw_student_contacts (lower(student_email));

CREATE INDEX IF NOT EXISTS idx_csw_student_contacts_email
ON public.csw_student_contacts (lower(email));

CREATE INDEX IF NOT EXISTS idx_csw_student_contacts_parent
ON public.csw_student_contacts (parent_id);

CREATE UNIQUE INDEX IF NOT EXISTS idx_csw_student_contacts_unique_email
ON public.csw_student_contacts (lower(student_email), lower(email))
WHERE email IS NOT NULL;

CREATE UNIQUE INDEX IF NOT EXISTS idx_csw_parent_profiles_email_unique
ON public.csw_parent_profiles (lower(email));

ALTER TABLE public.csw_student_contacts ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.csw_student_contacts FORCE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.csw_student_contacts FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.csw_student_contacts TO authenticated;

DROP POLICY IF EXISTS "ADs manage student contacts" ON public.csw_student_contacts;
CREATE POLICY "ADs manage student contacts"
ON public.csw_student_contacts FOR ALL TO authenticated
USING (public.is_csw_ad_user())
WITH CHECK (public.is_csw_ad_user());

DROP POLICY IF EXISTS "Families read student contacts" ON public.csw_student_contacts;
CREATE POLICY "Families read student contacts"
ON public.csw_student_contacts FOR SELECT TO authenticated
USING (
  lower(student_email) = lower(COALESCE(auth.jwt() ->> 'email', ''))
  OR parent_id = auth.uid()
  OR EXISTS (
    SELECT 1 FROM public.csw_parent_links link
    WHERE link.parent_id = auth.uid()
      AND lower(link.student_email) = lower(csw_student_contacts.student_email)
  )
);

DROP TRIGGER IF EXISTS csw_touch_student_contacts ON public.csw_student_contacts;
CREATE TRIGGER csw_touch_student_contacts
BEFORE UPDATE ON public.csw_student_contacts
FOR EACH ROW EXECUTE FUNCTION public.csw_touch_updated_at();

CREATE TABLE IF NOT EXISTS public.csw_family_groups (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  parent_id uuid NOT NULL UNIQUE REFERENCES auth.users(id) ON DELETE CASCADE,
  name text NOT NULL DEFAULT 'Family' CHECK (char_length(name) BETWEEN 1 AND 160),
  created_at timestamp with time zone NOT NULL DEFAULT now()
);

ALTER TABLE public.csw_family_groups ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.csw_family_groups FORCE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.csw_family_groups FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.csw_family_groups TO authenticated;

CREATE TABLE IF NOT EXISTS public.csw_family_members (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  family_id uuid NOT NULL REFERENCES public.csw_family_groups(id) ON DELETE CASCADE,
  member_email text NOT NULL CHECK (char_length(member_email) BETWEEN 3 AND 320),
  member_name text NOT NULL DEFAULT '' CHECK (char_length(member_name) <= 200),
  member_role text NOT NULL CHECK (member_role IN ('PARENT', 'STUDENT')),
  created_at timestamp with time zone NOT NULL DEFAULT now(),
  UNIQUE (family_id, member_email)
);

CREATE INDEX IF NOT EXISTS idx_csw_family_members_email
ON public.csw_family_members (lower(member_email));

ALTER TABLE public.csw_family_members ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.csw_family_members FORCE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.csw_family_members FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.csw_family_members TO authenticated;

CREATE TABLE IF NOT EXISTS public.csw_family_messages (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  family_id uuid NOT NULL REFERENCES public.csw_family_groups(id) ON DELETE CASCADE,
  sender_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  sender_email text NOT NULL CHECK (char_length(sender_email) BETWEEN 3 AND 320),
  sender_name text NOT NULL DEFAULT '' CHECK (char_length(sender_name) <= 200),
  message text NOT NULL CHECK (char_length(message) BETWEEN 1 AND 2000),
  created_at timestamp with time zone NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_csw_family_messages_family_created
ON public.csw_family_messages (family_id, created_at DESC);

ALTER TABLE public.csw_family_messages ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.csw_family_messages FORCE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.csw_family_messages FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.csw_family_messages TO authenticated;

CREATE OR REPLACE FUNCTION public.is_csw_family_member(_family_id uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, auth, pg_temp
AS $$
  SELECT auth.uid() IS NOT NULL AND (
    public.is_csw_ad_user()
    OR EXISTS (
      SELECT 1 FROM public.csw_family_groups g
      WHERE g.id = _family_id AND g.parent_id = auth.uid()
    )
    OR EXISTS (
      SELECT 1 FROM public.csw_family_members m
      WHERE m.family_id = _family_id
        AND lower(m.member_email) = lower(COALESCE(auth.jwt() ->> 'email', ''))
    )
  );
$$;

DROP POLICY IF EXISTS "Family members read family groups" ON public.csw_family_groups;
CREATE POLICY "Family members read family groups"
ON public.csw_family_groups FOR SELECT TO authenticated
USING (public.is_csw_family_member(id));

DROP POLICY IF EXISTS "Family members read family members" ON public.csw_family_members;
CREATE POLICY "Family members read family members"
ON public.csw_family_members FOR SELECT TO authenticated
USING (public.is_csw_family_member(family_id));

DROP POLICY IF EXISTS "Family members read family messages" ON public.csw_family_messages;
CREATE POLICY "Family members read family messages"
ON public.csw_family_messages FOR SELECT TO authenticated
USING (public.is_csw_family_member(family_id));

DROP POLICY IF EXISTS "Family members send family messages" ON public.csw_family_messages;
CREATE POLICY "Family members send family messages"
ON public.csw_family_messages FOR INSERT TO authenticated
WITH CHECK (
  sender_id = auth.uid()
  AND lower(sender_email) = lower(COALESCE(auth.jwt() ->> 'email', ''))
  AND public.is_csw_family_member(family_id)
);

DROP POLICY IF EXISTS "Senders and ADs update family messages" ON public.csw_family_messages;
CREATE POLICY "Senders and ADs update family messages"
ON public.csw_family_messages FOR UPDATE TO authenticated
USING (sender_id = auth.uid() OR public.is_csw_ad_user())
WITH CHECK (sender_id = auth.uid() OR public.is_csw_ad_user());

DROP POLICY IF EXISTS "Senders and ADs delete family messages" ON public.csw_family_messages;
CREATE POLICY "Senders and ADs delete family messages"
ON public.csw_family_messages FOR DELETE TO authenticated
USING (sender_id = auth.uid() OR public.is_csw_ad_user());

CREATE OR REPLACE FUNCTION public.sync_csw_family_group(_parent_id uuid)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, auth, pg_temp
AS $$
DECLARE
  v_parent public.csw_parent_profiles%ROWTYPE;
  v_family_id uuid;
BEGIN
  SELECT * INTO v_parent FROM public.csw_parent_profiles WHERE id = _parent_id;
  IF NOT FOUND THEN
    RETURN NULL;
  END IF;

  INSERT INTO public.csw_family_groups (parent_id, name)
  VALUES (
    _parent_id,
    left(COALESCE(NULLIF(btrim(v_parent.full_name), ''), v_parent.email) || ' Family', 160)
  )
  ON CONFLICT (parent_id) DO UPDATE SET name = EXCLUDED.name
  RETURNING id INTO v_family_id;

  DELETE FROM public.csw_family_members WHERE family_id = v_family_id;

  INSERT INTO public.csw_family_members (family_id, member_email, member_name, member_role)
  VALUES (v_family_id, lower(v_parent.email), v_parent.full_name, 'PARENT')
  ON CONFLICT (family_id, member_email) DO UPDATE
  SET member_name = EXCLUDED.member_name,
      member_role = EXCLUDED.member_role;

  INSERT INTO public.csw_family_members (family_id, member_email, member_name, member_role)
  SELECT v_family_id, lower(link.student_email), COALESCE(profile.full_name, link.student_email), 'STUDENT'
  FROM public.csw_parent_links link
  LEFT JOIN public.csw_profiles profile ON lower(profile.email) = lower(link.student_email)
  WHERE link.parent_id = _parent_id
  ON CONFLICT (family_id, member_email) DO UPDATE
  SET member_name = EXCLUDED.member_name,
      member_role = EXCLUDED.member_role;

  RETURN v_family_id;
END;
$$;

CREATE OR REPLACE FUNCTION public.csw_sync_family_from_parent_link()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, auth, pg_temp
AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    PERFORM public.sync_csw_family_group(OLD.parent_id);
    RETURN OLD;
  END IF;
  PERFORM public.sync_csw_family_group(NEW.parent_id);
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS csw_sync_family_parent_link ON public.csw_parent_links;
CREATE TRIGGER csw_sync_family_parent_link
AFTER INSERT OR DELETE ON public.csw_parent_links
FOR EACH ROW EXECUTE FUNCTION public.csw_sync_family_from_parent_link();

CREATE OR REPLACE FUNCTION public.csw_sync_family_from_parent_profile()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, auth, pg_temp
AS $$
BEGIN
  PERFORM public.sync_csw_family_group(NEW.id);
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS csw_sync_family_parent_profile ON public.csw_parent_profiles;
CREATE TRIGGER csw_sync_family_parent_profile
AFTER INSERT OR UPDATE OF full_name, email ON public.csw_parent_profiles
FOR EACH ROW EXECUTE FUNCTION public.csw_sync_family_from_parent_profile();

CREATE OR REPLACE FUNCTION public.csw_sync_student_identity()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, auth, pg_temp
AS $$
BEGIN
  IF NEW.email IS DISTINCT FROM OLD.email THEN
    UPDATE public.csw_student_contacts
    SET student_email = lower(NEW.email), updated_at = now()
    WHERE lower(student_email) = lower(OLD.email);
    UPDATE public.csw_family_members
    SET member_email = lower(NEW.email), member_name = NEW.full_name
    WHERE member_role = 'STUDENT'
      AND lower(member_email) = lower(OLD.email);
    UPDATE public.csw_parent_links
    SET student_email = lower(NEW.email)
    WHERE lower(student_email) = lower(OLD.email);
  ELSIF NEW.full_name IS DISTINCT FROM OLD.full_name THEN
    UPDATE public.csw_family_members
    SET member_name = NEW.full_name
    WHERE member_role = 'STUDENT'
      AND lower(member_email) = lower(NEW.email);
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS csw_sync_student_identity ON public.csw_profiles;
CREATE TRIGGER csw_sync_student_identity
AFTER UPDATE OF email, full_name ON public.csw_profiles
FOR EACH ROW EXECUTE FUNCTION public.csw_sync_student_identity();

CREATE OR REPLACE FUNCTION public.csw_current_family_id()
RETURNS uuid
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, auth, pg_temp
AS $$
  SELECT g.id
  FROM public.csw_family_groups g
  WHERE auth.uid() IS NOT NULL
    AND (
      g.parent_id = auth.uid()
      OR EXISTS (
        SELECT 1 FROM public.csw_family_members m
        WHERE m.family_id = g.id
          AND lower(m.member_email) = lower(COALESCE(auth.jwt() ->> 'email', ''))
      )
    )
  ORDER BY (g.parent_id = auth.uid()) DESC
  LIMIT 1;
$$;

CREATE OR REPLACE FUNCTION public.get_csw_family_chat()
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public, auth, pg_temp
AS $$
DECLARE
  v_family_id uuid := public.csw_current_family_id();
BEGIN
  IF auth.uid() IS NULL OR v_family_id IS NULL THEN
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
$$;

CREATE OR REPLACE FUNCTION public.send_csw_family_message(p_message text)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, auth, pg_temp
AS $$
DECLARE
  v_family_id uuid := public.csw_current_family_id();
  v_email text := lower(COALESCE(auth.jwt() ->> 'email', ''));
  v_name text;
  v_row public.csw_family_messages%ROWTYPE;
BEGIN
  IF auth.uid() IS NULL OR v_family_id IS NULL THEN
    RAISE EXCEPTION 'No family group is linked to this account';
  END IF;
  IF char_length(btrim(COALESCE(p_message, ''))) NOT BETWEEN 1 AND 2000 THEN
    RAISE EXCEPTION 'Enter a message of 2000 characters or fewer';
  END IF;

  SELECT full_name INTO v_name FROM public.csw_parent_profiles WHERE id = auth.uid();
  IF NOT FOUND THEN
    SELECT full_name INTO v_name FROM public.csw_profiles WHERE id = auth.uid();
  END IF;

  INSERT INTO public.csw_family_messages (family_id, sender_id, sender_email, sender_name, message)
  VALUES (v_family_id, auth.uid(), v_email, COALESCE(v_name, v_email), btrim(p_message))
  RETURNING * INTO v_row;

  RETURN jsonb_build_object(
    'id', v_row.id,
    'senderId', v_row.sender_id,
    'senderEmail', v_row.sender_email,
    'senderName', v_row.sender_name,
    'message', v_row.message,
    'createdAt', v_row.created_at
  );
END;
$$;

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

  DELETE FROM public.csw_student_contacts WHERE lower(student_email) = v_old_email;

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
      (v_email, v_name, v_relationship, v_phone, NULLIF(v_contact_email, ''), v_priority, COALESCE((v_contact ->> 'canPickup')::boolean, true), v_parent_id);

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

-- Backfill one contact from the existing compliance record so older athletes
-- keep showing an emergency contact while ADs fill in the rest.
INSERT INTO public.csw_student_contacts
  (student_email, full_name, relationship, phone, priority)
SELECT lower(eligibility.student_email), eligibility.emergency_contact_name,
       'Parent/Guardian', eligibility.emergency_contact_phone, 1
FROM public.csw_athlete_eligibility eligibility
WHERE btrim(eligibility.emergency_contact_name) <> ''
  AND btrim(eligibility.emergency_contact_phone) <> ''
ON CONFLICT (student_email, priority) DO NOTHING;

-- Link existing contact emails to parent accounts when the email already
-- matches a parent profile, then build family groups for every parent.
INSERT INTO public.csw_parent_links (parent_id, student_email, relationship)
SELECT parent.id, lower(contact.student_email), COALESCE(NULLIF(contact.relationship, ''), 'Guardian')
FROM public.csw_student_contacts contact
JOIN public.csw_parent_profiles parent ON lower(parent.email) = lower(contact.email)
ON CONFLICT (parent_id, student_email) DO NOTHING;

DO $$
DECLARE
  parent_row record;
BEGIN
  FOR parent_row IN SELECT id FROM public.csw_parent_profiles LOOP
    PERFORM public.sync_csw_family_group(parent_row.id);
  END LOOP;
END;
$$;

REVOKE ALL ON FUNCTION public.is_csw_family_member(uuid) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.sync_csw_family_group(uuid) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.csw_sync_family_from_parent_link() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.csw_sync_family_from_parent_profile() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.csw_sync_student_identity() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.csw_current_family_id() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.get_csw_family_chat() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.send_csw_family_message(text) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.admin_save_student_contacts(text, jsonb, text) FROM PUBLIC, anon, authenticated;

GRANT EXECUTE ON FUNCTION public.is_csw_family_member(uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.csw_current_family_id() TO authenticated;
GRANT EXECUTE ON FUNCTION public.get_csw_family_chat() TO authenticated;
GRANT EXECUTE ON FUNCTION public.send_csw_family_message(text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.admin_save_student_contacts(text, jsonb, text) TO authenticated;
