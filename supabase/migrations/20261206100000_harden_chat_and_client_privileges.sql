-- Defense-in-depth hardening for the browser roles.
--
-- 1. The anonymous role may read only the two intentionally public tables.
-- 2. The anonymous role may execute only the two intentionally public RPCs.
-- 3. Chat rows and chat media are scoped to the signed-in user's channels.
-- 4. The chat-media bucket is private; team-photos stays public.
--
-- Run in staging first. The migration is additive and idempotent.

DO $revoke_anon_tables$
DECLARE
  relation record;
  public_tables text[] := ARRAY['csw_practices', 'csw_team_program_settings'];
BEGIN
  FOR relation IN
    SELECT namespace.nspname, class.relname
    FROM pg_catalog.pg_class AS class
    JOIN pg_catalog.pg_namespace AS namespace ON namespace.oid = class.relnamespace
    WHERE namespace.nspname = 'public'
      AND class.relkind IN ('r', 'p', 'v', 'm', 'f')
      AND class.relname <> ALL (public_tables)
      AND NOT EXISTS (
        SELECT 1
        FROM pg_catalog.pg_depend AS dependency
        WHERE dependency.classid = 'pg_catalog.pg_class'::pg_catalog.regclass
          AND dependency.objid = class.oid
          AND dependency.deptype = 'e'
      )
  LOOP
    EXECUTE format('REVOKE ALL ON TABLE %I.%I FROM anon', relation.nspname, relation.relname);
  END LOOP;
END;
$revoke_anon_tables$;

GRANT SELECT ON TABLE public.csw_practices, public.csw_team_program_settings TO anon;
REVOKE INSERT, UPDATE, DELETE, TRUNCATE, REFERENCES, TRIGGER
ON TABLE public.csw_practices, public.csw_team_program_settings FROM anon;

DO $revoke_anon_functions$
DECLARE
  routine record;
  public_functions text[] := ARRAY['get_public_forces_state', 'get_csw_public_games'];
BEGIN
  FOR routine IN
    SELECT namespace.nspname, proc.proname, pg_catalog.pg_get_function_identity_arguments(proc.oid) AS args
    FROM pg_catalog.pg_proc AS proc
    JOIN pg_catalog.pg_namespace AS namespace ON namespace.oid = proc.pronamespace
    WHERE namespace.nspname = 'public'
      AND proc.prokind = 'f'
      AND proc.proname <> ALL (public_functions)
      AND NOT EXISTS (
        SELECT 1
        FROM pg_catalog.pg_depend AS dependency
        WHERE dependency.classid = 'pg_catalog.pg_proc'::pg_catalog.regclass
          AND dependency.objid = proc.oid
          AND dependency.deptype = 'e'
      )
  LOOP
    EXECUTE format('REVOKE ALL ON FUNCTION %I.%I(%s) FROM anon', routine.nspname, routine.proname, routine.args);
  END LOOP;
END;
$revoke_anon_functions$;

DO $chat_tables_required$
BEGIN
  IF to_regclass('public.csw_chat_channels') IS NULL
     OR to_regclass('public.csw_chat_messages') IS NULL
     OR to_regclass('public.csw_chat_reactions') IS NULL THEN
    RAISE EXCEPTION 'The chat tables are missing; apply the base CSW schema before this migration';
  END IF;
END;
$chat_tables_required$;

CREATE OR REPLACE FUNCTION public.csw_can_access_chat_channel(p_channel_id text)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $function$
  SELECT CASE
    WHEN auth.uid() IS NULL THEN false
    WHEN EXISTS (
      SELECT 1 FROM public.csw_profiles
      WHERE id = auth.uid() AND role = 'AD'
    ) THEN true
    WHEN p_channel_id LIKE 'team:%' THEN
      EXISTS (
        SELECT 1
        FROM public.csw_profiles AS profile
        WHERE profile.id = auth.uid()
          AND (
            (profile.role = 'COACH' AND (
              profile.team_id = pg_catalog.substr(p_channel_id FROM 6)
              OR pg_catalog.substr(p_channel_id FROM 6) = ANY (COALESCE(profile.assigned_team_ids, ARRAY[]::text[]))
            ))
            OR
            (profile.role = 'STUDENT' AND (
              profile.team_id = pg_catalog.substr(p_channel_id FROM 6)
              OR pg_catalog.substr(p_channel_id FROM 6) = ANY (COALESCE(profile.assigned_team_ids, ARRAY[]::text[]))
              OR EXISTS (
                SELECT 1 FROM public.roster_players AS roster
                WHERE roster.student_user_id = profile.id
                  AND roster.team_id = pg_catalog.substr(p_channel_id FROM 6)
              )
            ))
          )
      )
    ELSE
      EXISTS (
        SELECT 1
        FROM public.csw_chat_channels AS channel
        WHERE channel.id = p_channel_id
          AND (
            channel.created_by = auth.uid()
            OR pg_catalog.lower(COALESCE(channel.created_by_email, '')) = pg_catalog.lower(COALESCE(auth.email(), ''))
            OR EXISTS (
              SELECT 1
              FROM pg_catalog.unnest(COALESCE(channel.member_emails, ARRAY[]::text[])) AS member(email)
              WHERE pg_catalog.lower(member.email) = pg_catalog.lower(COALESCE(auth.email(), ''))
            )
            OR (
              channel.team_id IS NOT NULL
              AND EXISTS (
                SELECT 1
                FROM public.csw_profiles AS coach
                WHERE coach.id = auth.uid()
                  AND coach.role = 'COACH'
                  AND (
                    coach.team_id = channel.team_id
                    OR channel.team_id = ANY (COALESCE(coach.assigned_team_ids, ARRAY[]::text[]))
                  )
              )
            )
          )
      )
  END;
$function$;

REVOKE ALL ON FUNCTION public.csw_can_access_chat_channel(text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.csw_can_access_chat_channel(text) TO authenticated;

CREATE OR REPLACE FUNCTION public.csw_can_send_chat_message(p_channel_id text)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $function$
  SELECT CASE
    WHEN auth.uid() IS NULL THEN false
    WHEN NOT public.csw_can_access_chat_channel(p_channel_id) THEN false
    WHEN EXISTS (
      SELECT 1 FROM public.csw_profiles
      WHERE id = auth.uid() AND role IN ('AD', 'COACH')
    ) THEN true
    WHEN p_channel_id LIKE 'team:%' THEN
      COALESCE(
        (SELECT state.payload -> 'teamChatPermissions' ->> p_channel_id
         FROM public.csw_forces_state AS state
         WHERE state.id = 'primary'),
        'ALL'
      ) <> 'STAFF_ONLY'
    ELSE
      COALESCE(
        (SELECT channel.permission FROM public.csw_chat_channels AS channel WHERE channel.id = p_channel_id),
        'ALL'
      ) <> 'STAFF_ONLY'
  END;
$function$;

REVOKE ALL ON FUNCTION public.csw_can_send_chat_message(text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.csw_can_send_chat_message(text) TO authenticated;

ALTER TABLE public.csw_chat_channels ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.csw_chat_messages ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.csw_chat_reactions ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Authenticated chat channels" ON public.csw_chat_channels;
CREATE POLICY "Authenticated chat channels"
ON public.csw_chat_channels FOR ALL TO authenticated
USING (true) WITH CHECK (true);

DROP POLICY IF EXISTS "Chat channels scoped to members" ON public.csw_chat_channels;
CREATE POLICY "Chat channels scoped to members"
ON public.csw_chat_channels AS RESTRICTIVE FOR SELECT TO authenticated
USING (public.csw_can_access_chat_channel(id));

DROP POLICY IF EXISTS "Chat channel creators insert" ON public.csw_chat_channels;
CREATE POLICY "Chat channel creators insert"
ON public.csw_chat_channels AS RESTRICTIVE FOR INSERT TO authenticated
WITH CHECK (created_by = auth.uid());

DROP POLICY IF EXISTS "Chat channel creators update" ON public.csw_chat_channels;
CREATE POLICY "Chat channel creators update"
ON public.csw_chat_channels AS RESTRICTIVE FOR UPDATE TO authenticated
USING (created_by = auth.uid() OR public.is_csw_ad())
WITH CHECK (created_by = auth.uid() OR public.is_csw_ad());

DROP POLICY IF EXISTS "Chat channel creators delete" ON public.csw_chat_channels;
CREATE POLICY "Chat channel creators delete"
ON public.csw_chat_channels AS RESTRICTIVE FOR DELETE TO authenticated
USING (created_by = auth.uid() OR public.is_csw_ad());

DROP POLICY IF EXISTS "Authenticated chat messages" ON public.csw_chat_messages;
CREATE POLICY "Authenticated chat messages"
ON public.csw_chat_messages FOR ALL TO authenticated
USING (true) WITH CHECK (true);

DROP POLICY IF EXISTS "Chat messages scoped to members" ON public.csw_chat_messages;
CREATE POLICY "Chat messages scoped to members"
ON public.csw_chat_messages AS RESTRICTIVE FOR SELECT TO authenticated
USING (public.csw_can_access_chat_channel(COALESCE(channel_id, 'team:' || team_id)));

DROP POLICY IF EXISTS "Chat message senders insert" ON public.csw_chat_messages;
CREATE POLICY "Chat message senders insert"
ON public.csw_chat_messages AS RESTRICTIVE FOR INSERT TO authenticated
WITH CHECK (
  sender_id = auth.uid()
  AND public.csw_can_access_chat_channel(COALESCE(channel_id, 'team:' || team_id))
  AND public.csw_can_send_chat_message(COALESCE(channel_id, 'team:' || team_id))
);

DROP POLICY IF EXISTS "Chat message senders update" ON public.csw_chat_messages;
CREATE POLICY "Chat message senders update"
ON public.csw_chat_messages AS RESTRICTIVE FOR UPDATE TO authenticated
USING (sender_id = auth.uid() OR public.is_csw_ad())
WITH CHECK (sender_id = auth.uid() OR public.is_csw_ad());

DROP POLICY IF EXISTS "Chat message senders delete" ON public.csw_chat_messages;
CREATE POLICY "Chat message senders delete"
ON public.csw_chat_messages AS RESTRICTIVE FOR DELETE TO authenticated
USING (sender_id = auth.uid() OR public.is_csw_ad());

DROP POLICY IF EXISTS "Authenticated chat reactions" ON public.csw_chat_reactions;
CREATE POLICY "Authenticated chat reactions"
ON public.csw_chat_reactions FOR ALL TO authenticated
USING (true) WITH CHECK (true);

DROP POLICY IF EXISTS "Chat reactions scoped to members" ON public.csw_chat_reactions;
CREATE POLICY "Chat reactions scoped to members"
ON public.csw_chat_reactions AS RESTRICTIVE FOR SELECT TO authenticated
USING (public.csw_can_access_chat_channel(channel_id));

DROP POLICY IF EXISTS "Chat reaction owners insert" ON public.csw_chat_reactions;
CREATE POLICY "Chat reaction owners insert"
ON public.csw_chat_reactions AS RESTRICTIVE FOR INSERT TO authenticated
WITH CHECK (
  pg_catalog.lower(user_email) = pg_catalog.lower(COALESCE(auth.email(), ''))
  AND public.csw_can_access_chat_channel(channel_id)
);

DROP POLICY IF EXISTS "Chat reaction owners update" ON public.csw_chat_reactions;
CREATE POLICY "Chat reaction owners update"
ON public.csw_chat_reactions AS RESTRICTIVE FOR UPDATE TO authenticated
USING (pg_catalog.lower(user_email) = pg_catalog.lower(COALESCE(auth.email(), '')) OR public.is_csw_ad())
WITH CHECK (pg_catalog.lower(user_email) = pg_catalog.lower(COALESCE(auth.email(), '')) OR public.is_csw_ad());

DROP POLICY IF EXISTS "Chat reaction owners delete" ON public.csw_chat_reactions;
CREATE POLICY "Chat reaction owners delete"
ON public.csw_chat_reactions AS RESTRICTIVE FOR DELETE TO authenticated
USING (pg_catalog.lower(user_email) = pg_catalog.lower(COALESCE(auth.email(), '')) OR public.is_csw_ad());

CREATE OR REPLACE FUNCTION public.csw_chat_channel_from_media_key(p_key text)
RETURNS text
LANGUAGE plpgsql
IMMUTABLE
SECURITY DEFINER
SET search_path = ''
AS $function$
DECLARE
  v_base64 text;
BEGIN
  IF p_key IS NULL OR p_key !~ '^c_[A-Za-z0-9_-]+$' THEN
    RETURN NULL;
  END IF;
  v_base64 := pg_catalog.translate(pg_catalog.substr(p_key, 3), '-_', '+/');
  v_base64 := v_base64 || pg_catalog.repeat('=', (4 - pg_catalog.length(v_base64) % 4) % 4);
  RETURN pg_catalog.convert_from(pg_catalog.decode(v_base64, 'base64'), 'UTF8');
EXCEPTION WHEN others THEN
  RETURN NULL;
END;
$function$;

REVOKE ALL ON FUNCTION public.csw_chat_channel_from_media_key(text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.csw_chat_channel_from_media_key(text) TO authenticated;

UPDATE storage.buckets SET public = false WHERE id = 'chat-media';
UPDATE storage.buckets SET public = true WHERE id = 'team-photos';

DROP POLICY IF EXISTS "Authenticated chat media access" ON storage.objects;
CREATE POLICY "Authenticated chat media access"
ON storage.objects FOR ALL TO authenticated
USING (bucket_id = 'chat-media')
WITH CHECK (bucket_id = 'chat-media');

DROP POLICY IF EXISTS "Chat media scoped to channel members" ON storage.objects;
CREATE POLICY "Chat media scoped to channel members"
ON storage.objects AS RESTRICTIVE FOR SELECT TO authenticated
USING (
  bucket_id <> 'chat-media'
  OR public.csw_can_access_chat_channel(
    public.csw_chat_channel_from_media_key(pg_catalog.split_part(name, '/', 1))
  )
);

DROP POLICY IF EXISTS "Chat media scoped to channel senders" ON storage.objects;
CREATE POLICY "Chat media scoped to channel senders"
ON storage.objects AS RESTRICTIVE FOR INSERT TO authenticated
WITH CHECK (
  bucket_id <> 'chat-media'
  OR (
    pg_catalog.split_part(name, '/', 2) = auth.uid()::text
    AND public.csw_can_send_chat_message(
      public.csw_chat_channel_from_media_key(pg_catalog.split_part(name, '/', 1))
    )
  )
);

DROP POLICY IF EXISTS "Chat media owners update" ON storage.objects;
CREATE POLICY "Chat media owners update"
ON storage.objects AS RESTRICTIVE FOR UPDATE TO authenticated
USING (
  bucket_id <> 'chat-media'
  OR pg_catalog.split_part(name, '/', 2) = auth.uid()::text
  OR public.is_csw_ad()
)
WITH CHECK (
  bucket_id <> 'chat-media'
  OR pg_catalog.split_part(name, '/', 2) = auth.uid()::text
  OR public.is_csw_ad()
);

DROP POLICY IF EXISTS "Chat media owners delete" ON storage.objects;
CREATE POLICY "Chat media owners delete"
ON storage.objects AS RESTRICTIVE FOR DELETE TO authenticated
USING (
  bucket_id <> 'chat-media'
  OR pg_catalog.split_part(name, '/', 2) = auth.uid()::text
  OR public.is_csw_ad()
);
