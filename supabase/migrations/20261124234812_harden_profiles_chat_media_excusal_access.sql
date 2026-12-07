-- Reconstructed from the live Supabase migration history.
-- This migration predates the repository's local migration files.

CREATE OR REPLACE FUNCTION public.is_csw_ad_user()
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, auth, pg_temp
AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.csw_profiles p
    WHERE p.id = auth.uid() AND p.role = 'AD'
  );
$$;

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
  );
$$;

CREATE OR REPLACE FUNCTION public.get_csw_staff_directory()
RETURNS TABLE(id uuid, email text, full_name text, role text, team_id text, assigned_team_ids text[], phone text)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public, auth, pg_temp
AS $$
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'Authentication required';
  END IF;
  RETURN QUERY
    SELECT p.id, p.email, p.full_name, p.role, p.team_id, p.assigned_team_ids,
           CASE WHEN public.is_csw_ad_user() THEN p.phone ELSE NULL END
    FROM public.csw_profiles p
    WHERE p.role IN ('AD', 'COACH')
    ORDER BY p.full_name;
END;
$$;

CREATE OR REPLACE FUNCTION public.get_csw_student_directory()
RETURNS TABLE(id uuid, email text, full_name text, grade text)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public, auth, pg_temp
AS $$
BEGIN
  IF NOT public.is_csw_ad_user() THEN
    RAISE EXCEPTION 'Athletic Director access required';
  END IF;
  RETURN QUERY
    SELECT p.id, p.email, p.full_name, p.grade
    FROM public.csw_profiles p
    WHERE p.role = 'STUDENT'
    ORDER BY p.full_name;
END;
$$;

CREATE TABLE IF NOT EXISTS public.csw_chat_channels (
  id text PRIMARY KEY,
  name text NOT NULL,
  team_id text,
  is_direct boolean NOT NULL DEFAULT false,
  permission text NOT NULL DEFAULT 'ALL' CHECK (permission IN ('ALL', 'STAFF_ONLY')),
  member_emails text[] NOT NULL DEFAULT ARRAY[]::text[],
  created_by uuid REFERENCES auth.users(id) ON DELETE CASCADE,
  created_by_email text,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE OR REPLACE FUNCTION public.csw_chat_media_channel_key(_channel_id text)
RETURNS text
LANGUAGE sql
IMMUTABLE
STRICT
SET search_path = public, pg_temp
AS $$
  SELECT 'c_' || translate(
    rtrim(replace(encode(convert_to(_channel_id, 'UTF8'), 'base64'), E'\n', ''), '='),
    '+/', '-_'
  );
$$;

CREATE OR REPLACE FUNCTION public.can_access_csw_chat_channel(_channel_id text, _team_id text DEFAULT NULL)
RETURNS boolean
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public, auth, pg_temp
AS $$
DECLARE
  v_email text := lower(COALESCE(auth.jwt() ->> 'email', ''));
  v_team_id text;
BEGIN
  IF auth.uid() IS NULL THEN
    RETURN false;
  END IF;
  IF public.is_csw_ad_user() THEN
    RETURN true;
  END IF;

  IF _channel_id LIKE 'team:%' THEN
    v_team_id := substring(_channel_id FROM 6);
    IF _team_id IS NOT NULL AND _team_id <> v_team_id THEN
      RETURN false;
    END IF;
    RETURN public.can_manage_csw_team(v_team_id)
      OR EXISTS (
        SELECT 1
        FROM public.csw_profiles p
        JOIN public.csw_forces_state s ON s.id = 'primary'
        CROSS JOIN LATERAL jsonb_array_elements(
          CASE WHEN jsonb_typeof(s.payload -> 'teams') = 'array' THEN s.payload -> 'teams' ELSE '[]'::jsonb END
        ) t(value)
        CROSS JOIN LATERAL jsonb_array_elements(
          CASE WHEN jsonb_typeof(t.value -> 'roster') = 'array' THEN t.value -> 'roster' ELSE '[]'::jsonb END
        ) r(value)
        WHERE p.id = auth.uid()
          AND p.role = 'STUDENT'
          AND t.value ->> 'id' = v_team_id
          AND lower(COALESCE(r.value ->> 'email', '')) = v_email
      );
  END IF;

  RETURN EXISTS (
    SELECT 1 FROM public.csw_chat_channels c
    WHERE c.id = _channel_id
      AND (
        c.created_by = auth.uid()
        OR lower(COALESCE(c.created_by_email, '')) = v_email
        OR EXISTS (
          SELECT 1 FROM unnest(c.member_emails) member_email
          WHERE lower(member_email) = v_email
        )
        OR (c.team_id IS NOT NULL AND public.can_manage_csw_team(c.team_id))
      )
  );
END;
$$;

CREATE OR REPLACE FUNCTION public.can_send_csw_chat_channel(_channel_id text, _team_id text DEFAULT NULL)
RETURNS boolean
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public, auth, pg_temp
AS $$
DECLARE
  v_role text;
  v_permission text;
BEGIN
  IF NOT public.can_access_csw_chat_channel(_channel_id, _team_id) THEN
    RETURN false;
  END IF;
  SELECT p.role INTO v_role FROM public.csw_profiles p WHERE p.id = auth.uid();
  IF v_role IN ('AD', 'COACH') THEN
    RETURN true;
  END IF;
  IF _channel_id LIKE 'team:%' THEN
    SELECT s.payload -> 'teamChatPermissions' ->> _channel_id INTO v_permission
    FROM public.csw_forces_state s WHERE s.id = 'primary';
  ELSE
    SELECT c.permission INTO v_permission
    FROM public.csw_chat_channels c WHERE c.id = _channel_id;
  END IF;
  RETURN COALESCE(v_permission, 'ALL') = 'ALL';
END;
$$;

CREATE OR REPLACE FUNCTION public.can_access_csw_chat_media_channel(_channel_key text)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, auth, pg_temp
AS $$
  SELECT auth.uid() IS NOT NULL AND (
    EXISTS (
      SELECT 1
      FROM public.csw_forces_state s
      CROSS JOIN LATERAL jsonb_array_elements(
        CASE WHEN jsonb_typeof(s.payload -> 'teams') = 'array' THEN s.payload -> 'teams' ELSE '[]'::jsonb END
      ) t(value)
      WHERE s.id = 'primary'
        AND public.csw_chat_media_channel_key('team:' || COALESCE(t.value ->> 'id', '')) = _channel_key
        AND public.can_access_csw_chat_channel('team:' || (t.value ->> 'id'), t.value ->> 'id')
    )
    OR EXISTS (
      SELECT 1 FROM public.csw_chat_channels c
      WHERE public.csw_chat_media_channel_key(c.id) = _channel_key
        AND public.can_access_csw_chat_channel(c.id, c.team_id)
    )
  );
$$;

CREATE OR REPLACE FUNCTION public.can_send_csw_chat_media_channel(_channel_key text)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, auth, pg_temp
AS $$
  SELECT auth.uid() IS NOT NULL AND (
    EXISTS (
      SELECT 1
      FROM public.csw_forces_state s
      CROSS JOIN LATERAL jsonb_array_elements(
        CASE WHEN jsonb_typeof(s.payload -> 'teams') = 'array' THEN s.payload -> 'teams' ELSE '[]'::jsonb END
      ) t(value)
      WHERE s.id = 'primary'
        AND public.csw_chat_media_channel_key('team:' || COALESCE(t.value ->> 'id', '')) = _channel_key
        AND public.can_send_csw_chat_channel('team:' || (t.value ->> 'id'), t.value ->> 'id')
    )
    OR EXISTS (
      SELECT 1 FROM public.csw_chat_channels c
      WHERE public.csw_chat_media_channel_key(c.id) = _channel_key
        AND public.can_send_csw_chat_channel(c.id, c.team_id)
    )
  );
$$;

INSERT INTO public.csw_chat_channels (id, name, team_id, is_direct, permission, member_emails, created_by_email)
SELECT g.value ->> 'id',
       COALESCE(NULLIF(g.value ->> 'name', ''), 'Legacy chat'),
       NULLIF(g.value ->> 'teamId', ''),
       COALESCE((g.value ->> 'isDirect')::boolean, false),
       CASE WHEN g.value ->> 'permission' IN ('ALL', 'STAFF_ONLY') THEN g.value ->> 'permission' ELSE 'ALL' END,
       CASE WHEN jsonb_typeof(g.value -> 'memberEmails') = 'array'
         THEN ARRAY(SELECT lower(e.value) FROM jsonb_array_elements_text(g.value -> 'memberEmails') e(value))
         ELSE ARRAY[]::text[] END,
       NULLIF(g.value ->> 'createdByEmail', '')
FROM public.csw_forces_state s
CROSS JOIN LATERAL jsonb_array_elements(
  CASE WHEN jsonb_typeof(s.payload -> 'chatGroups') = 'array' THEN s.payload -> 'chatGroups' ELSE '[]'::jsonb END
) g(value)
WHERE s.id = 'primary' AND NULLIF(g.value ->> 'id', '') IS NOT NULL
ON CONFLICT (id) DO NOTHING;

CREATE TABLE IF NOT EXISTS public.csw_excusals (
  id text PRIMARY KEY,
  team_id text NOT NULL,
  team_name text NOT NULL,
  date text NOT NULL,
  time text NOT NULL,
  reason text NOT NULL,
  students jsonb NOT NULL DEFAULT '[]'::jsonb CHECK (jsonb_typeof(students) = 'array'),
  issued_by text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);

INSERT INTO public.csw_excusals (id, team_id, team_name, date, time, reason, students, issued_by)
SELECT COALESCE(NULLIF(e.value ->> 'id', ''), 'legacy-' || md5(e.value::text)),
       COALESCE(NULLIF(e.value ->> 'teamId', ''), 'legacy-unknown'),
       COALESCE(NULLIF(e.value ->> 'teamName', ''), 'Forces Athletics'),
       COALESCE(e.value ->> 'date', ''),
       COALESCE(e.value ->> 'time', ''),
       COALESCE(e.value ->> 'reason', ''),
       CASE WHEN jsonb_typeof(e.value -> 'students') = 'array' THEN e.value -> 'students' ELSE '[]'::jsonb END,
       COALESCE(e.value ->> 'issuedBy', '')
FROM public.csw_forces_state s
CROSS JOIN LATERAL jsonb_array_elements(
  CASE WHEN jsonb_typeof(s.payload -> 'excusals') = 'array' THEN s.payload -> 'excusals' ELSE '[]'::jsonb END
) e(value)
WHERE s.id = 'primary'
ON CONFLICT (id) DO NOTHING;

ALTER TABLE public.csw_profiles ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "ADs can manage all profiles" ON public.csw_profiles;
DROP POLICY IF EXISTS "Logged in users can view profiles" ON public.csw_profiles;
DROP POLICY IF EXISTS "Public read staff profiles" ON public.csw_profiles;
DROP POLICY IF EXISTS "AD delete profile" ON public.csw_profiles;
DROP POLICY IF EXISTS "Authenticated users can view own profile" ON public.csw_profiles;
DROP POLICY IF EXISTS "Users can read own profile" ON public.csw_profiles;
DROP POLICY IF EXISTS "Users can insert own student profile" ON public.csw_profiles;
DROP POLICY IF EXISTS "Users can update own student profile" ON public.csw_profiles;
CREATE POLICY "AD manages profiles" ON public.csw_profiles
  FOR ALL TO authenticated
  USING (public.is_csw_ad_user())
  WITH CHECK (public.is_csw_ad_user());
CREATE POLICY "Users read own profile" ON public.csw_profiles
  FOR SELECT TO authenticated
  USING (id = auth.uid());
CREATE POLICY "Students create own profile" ON public.csw_profiles
  FOR INSERT TO authenticated
  WITH CHECK (
    id = auth.uid() AND role = 'STUDENT'
    AND lower(email) = lower(COALESCE(auth.jwt() ->> 'email', ''))
    AND NULLIF(btrim(full_name), '') IS NOT NULL
  );
CREATE POLICY "Students update own profile" ON public.csw_profiles
  FOR UPDATE TO authenticated
  USING (id = auth.uid() AND role = 'STUDENT')
  WITH CHECK (
    id = auth.uid() AND role = 'STUDENT'
    AND lower(email) = lower(COALESCE(auth.jwt() ->> 'email', ''))
    AND NULLIF(btrim(full_name), '') IS NOT NULL
  );

ALTER TABLE public.csw_chat_channels ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "Chat channel members can read" ON public.csw_chat_channels;
DROP POLICY IF EXISTS "Authenticated users create chat channels" ON public.csw_chat_channels;
DROP POLICY IF EXISTS "Channel creators and managers update" ON public.csw_chat_channels;
DROP POLICY IF EXISTS "Channel members and managers delete" ON public.csw_chat_channels;
CREATE POLICY "Chat channel members can read" ON public.csw_chat_channels
  FOR SELECT TO authenticated
  USING (public.can_access_csw_chat_channel(id, team_id));
CREATE POLICY "Authenticated users create chat channels" ON public.csw_chat_channels
  FOR INSERT TO authenticated
  WITH CHECK (
    created_by = auth.uid()
    AND lower(COALESCE(created_by_email, '')) = lower(COALESCE(auth.jwt() ->> 'email', ''))
    AND EXISTS (
      SELECT 1 FROM unnest(member_emails) member_email
      WHERE lower(member_email) = lower(COALESCE(auth.jwt() ->> 'email', ''))
    )
    AND (team_id IS NULL OR public.can_manage_csw_team(team_id))
  );
CREATE POLICY "Channel creators and managers update" ON public.csw_chat_channels
  FOR UPDATE TO authenticated
  USING (created_by = auth.uid() OR public.can_manage_csw_team(team_id))
  WITH CHECK (
    (created_by = auth.uid() OR public.can_manage_csw_team(team_id))
    AND lower(COALESCE(created_by_email, '')) = lower(COALESCE(auth.jwt() ->> 'email', ''))
  );
CREATE POLICY "Channel members and managers delete" ON public.csw_chat_channels
  FOR DELETE TO authenticated
  USING (public.can_access_csw_chat_channel(id, team_id));

ALTER TABLE public.csw_excusals ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "Assigned staff read excusals" ON public.csw_excusals;
DROP POLICY IF EXISTS "Assigned staff issue excusals" ON public.csw_excusals;
DROP POLICY IF EXISTS "Assigned staff delete excusals" ON public.csw_excusals;
CREATE POLICY "Assigned staff read excusals" ON public.csw_excusals
  FOR SELECT TO authenticated USING (public.can_manage_csw_team(team_id));
CREATE POLICY "Assigned staff issue excusals" ON public.csw_excusals
  FOR INSERT TO authenticated WITH CHECK (public.can_manage_csw_team(team_id));
CREATE POLICY "Assigned staff delete excusals" ON public.csw_excusals
  FOR DELETE TO authenticated USING (public.can_manage_csw_team(team_id));

DROP POLICY IF EXISTS "Team members and AD can read chat" ON public.csw_chat_messages;
DROP POLICY IF EXISTS "Team members and AD can send chat" ON public.csw_chat_messages;
DROP POLICY IF EXISTS "AD or sender delete chat" ON public.csw_chat_messages;
CREATE POLICY "Authorized members read chat" ON public.csw_chat_messages
  FOR SELECT TO authenticated
  USING (public.can_access_csw_chat_channel(channel_id, team_id));
CREATE POLICY "Authorized members send chat" ON public.csw_chat_messages
  FOR INSERT TO authenticated
  WITH CHECK (
    sender_id = auth.uid()
    AND lower(sender_email) = lower(COALESCE(auth.jwt() ->> 'email', ''))
    AND EXISTS (
      SELECT 1 FROM public.csw_profiles p
      WHERE p.id = auth.uid() AND p.role = sender_role AND p.full_name = sender_name
    )
    AND public.can_send_csw_chat_channel(channel_id, team_id)
  );
CREATE POLICY "Authorized sender or AD deletes chat" ON public.csw_chat_messages
  FOR DELETE TO authenticated
  USING (
    (sender_id = auth.uid() OR public.is_csw_ad_user())
    AND public.can_access_csw_chat_channel(channel_id, team_id)
  );

DROP POLICY IF EXISTS "Team members can add reactions" ON public.csw_chat_reactions;
DROP POLICY IF EXISTS "Team members can read reactions" ON public.csw_chat_reactions;
DROP POLICY IF EXISTS "Users remove own reaction" ON public.csw_chat_reactions;
CREATE POLICY "Authorized members read reactions" ON public.csw_chat_reactions
  FOR SELECT TO authenticated
  USING (
    EXISTS (
      SELECT 1 FROM public.csw_chat_messages m
      WHERE m.id::text = message_id
        AND m.channel_id = csw_chat_reactions.channel_id
        AND public.can_access_csw_chat_channel(m.channel_id, m.team_id)
    )
  );
CREATE POLICY "Authorized members add reactions" ON public.csw_chat_reactions
  FOR INSERT TO authenticated
  WITH CHECK (
    lower(user_email) = lower(COALESCE(auth.jwt() ->> 'email', ''))
    AND EXISTS (
      SELECT 1 FROM public.csw_profiles p
      WHERE p.id = auth.uid()
        AND p.full_name = user_name
        AND NULLIF(btrim(p.full_name), '') IS NOT NULL
    )
    AND emoji = ANY (ARRAY['👍', '❤️', '😂', '🔥', '👏', '😮']::text[])
    AND EXISTS (
      SELECT 1 FROM public.csw_chat_messages m
      WHERE m.id::text = message_id
        AND m.channel_id = csw_chat_reactions.channel_id
        AND public.can_access_csw_chat_channel(m.channel_id, m.team_id)
    )
  );
CREATE POLICY "Users remove own accessible reaction" ON public.csw_chat_reactions
  FOR DELETE TO authenticated
  USING (
    lower(user_email) = lower(COALESCE(auth.jwt() ->> 'email', ''))
    AND EXISTS (
      SELECT 1 FROM public.csw_chat_messages m
      WHERE m.id::text = message_id
        AND m.channel_id = csw_chat_reactions.channel_id
        AND public.can_access_csw_chat_channel(m.channel_id, m.team_id)
    )
  );

DROP POLICY IF EXISTS "Authenticated staff can upload team photos" ON storage.objects;
DROP POLICY IF EXISTS "Authenticated staff can delete team photos" ON storage.objects;
DROP POLICY IF EXISTS "Staff upload team photos" ON storage.objects;
DROP POLICY IF EXISTS "Staff delete team photos" ON storage.objects;
DROP POLICY IF EXISTS "Public view team photos" ON storage.objects;
DROP POLICY IF EXISTS "Authenticated upload chat media" ON storage.objects;
DROP POLICY IF EXISTS "Authenticated delete chat media" ON storage.objects;
DROP POLICY IF EXISTS "Authenticated users can view chat media" ON storage.objects;
CREATE POLICY "Assigned staff upload team photos" ON storage.objects
  FOR INSERT TO authenticated
  WITH CHECK (
    bucket_id = 'team-photos'
    AND public.can_manage_csw_team((storage.foldername(name))[1])
  );
CREATE POLICY "Assigned staff delete team photos" ON storage.objects
  FOR DELETE TO authenticated
  USING (
    bucket_id = 'team-photos'
    AND public.can_manage_csw_team((storage.foldername(name))[1])
  );
CREATE POLICY "Authorized members view private chat media" ON storage.objects
  FOR SELECT TO authenticated
  USING (
    bucket_id = 'chat-media'
    AND cardinality(storage.foldername(name)) >= 3
    AND public.can_access_csw_chat_media_channel((storage.foldername(name))[1])
  );
CREATE POLICY "Authorized members upload private chat media" ON storage.objects
  FOR INSERT TO authenticated
  WITH CHECK (
    bucket_id = 'chat-media'
    AND cardinality(storage.foldername(name)) >= 3
    AND (storage.foldername(name))[2] = auth.uid()::text
    AND public.can_send_csw_chat_media_channel((storage.foldername(name))[1])
  );
CREATE POLICY "Owner or AD deletes private chat media" ON storage.objects
  FOR DELETE TO authenticated
  USING (
    bucket_id = 'chat-media'
    AND cardinality(storage.foldername(name)) >= 3
    AND ((storage.foldername(name))[2] = auth.uid()::text OR public.is_csw_ad_user())
    AND public.can_access_csw_chat_media_channel((storage.foldername(name))[1])
  );

UPDATE storage.buckets
SET public = false,
    file_size_limit = 104857600,
    allowed_mime_types = ARRAY['image/avif','image/gif','image/jpeg','image/png','image/webp','video/mp4','video/ogg','video/quicktime','video/webm']::text[]
WHERE id = 'chat-media';
UPDATE storage.buckets
SET file_size_limit = 104857600,
    allowed_mime_types = ARRAY['image/avif','image/gif','image/jpeg','image/png','image/webp','video/mp4','video/ogg','video/quicktime','video/webm']::text[]
WHERE id = 'team-photos';

ALTER TABLE public.csw_excusals ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON FUNCTION public.is_csw_ad_user() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.can_manage_csw_team(text) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.get_csw_staff_directory() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.get_csw_student_directory() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.csw_chat_media_channel_key(text) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.can_access_csw_chat_channel(text, text) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.can_send_csw_chat_channel(text, text) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.can_access_csw_chat_media_channel(text) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.can_send_csw_chat_media_channel(text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.is_csw_ad_user() TO authenticated;
GRANT EXECUTE ON FUNCTION public.can_manage_csw_team(text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.get_csw_staff_directory() TO authenticated;
GRANT EXECUTE ON FUNCTION public.get_csw_student_directory() TO authenticated;
GRANT EXECUTE ON FUNCTION public.csw_chat_media_channel_key(text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.can_access_csw_chat_channel(text, text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.can_send_csw_chat_channel(text, text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.can_access_csw_chat_media_channel(text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.can_send_csw_chat_media_channel(text) TO authenticated;

REVOKE ALL ON TABLE public.csw_profiles, public.csw_forces_state, public.csw_games,
  public.csw_chat_messages, public.csw_chat_reactions, public.csw_chat_channels, public.csw_excusals
FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.csw_profiles TO authenticated;
GRANT SELECT ON TABLE public.csw_forces_state TO anon, authenticated;
GRANT INSERT, UPDATE ON TABLE public.csw_forces_state TO authenticated;
GRANT SELECT ON TABLE public.csw_games TO anon, authenticated;
GRANT INSERT, UPDATE, DELETE ON TABLE public.csw_games TO authenticated;
GRANT SELECT, INSERT, DELETE ON TABLE public.csw_chat_messages TO authenticated;
GRANT SELECT, INSERT, DELETE ON TABLE public.csw_chat_reactions TO authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.csw_chat_channels TO authenticated;
GRANT SELECT, INSERT, DELETE ON TABLE public.csw_excusals TO authenticated;

UPDATE public.csw_forces_state
SET payload = payload - 'excusals' - 'chatGroups' - 'staffUsers' - 'studentDirectory' - 'passwordResetLogs'
WHERE id = 'primary'
  AND (payload ? 'excusals' OR payload ? 'chatGroups' OR payload ? 'staffUsers' OR payload ? 'studentDirectory' OR payload ? 'passwordResetLogs');
