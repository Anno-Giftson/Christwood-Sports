-- AD-only season archives for team and group chat messages.
-- Direct messages are intentionally excluded from season archives.
CREATE TABLE IF NOT EXISTS public.csw_chat_archives (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  academic_year text NOT NULL CHECK (academic_year ~ '^[0-9]{4}-[0-9]{4}$'),
  season text NOT NULL CHECK (season IN ('Fall', 'Winter', 'Spring')),
  channel_id text NOT NULL,
  channel_name text NOT NULL,
  channel_type text NOT NULL DEFAULT 'GROUP' CHECK (channel_type IN ('TEAM', 'GROUP')),
  team_id text,
  team_name text,
  message_count integer NOT NULL DEFAULT 0 CHECK (message_count >= 0),
  first_message_at timestamptz,
  last_message_at timestamptz,
  messages jsonb NOT NULL DEFAULT '[]'::jsonb,
  archived_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  archived_by_name text,
  archived_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (academic_year, season, channel_id)
);

CREATE INDEX IF NOT EXISTS csw_chat_archives_period_idx
ON public.csw_chat_archives (academic_year DESC, season, archived_at DESC);

CREATE INDEX IF NOT EXISTS csw_chat_archives_channel_idx
ON public.csw_chat_archives (channel_id);

ALTER TABLE public.csw_chat_archives ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON TABLE public.csw_chat_archives FROM PUBLIC, anon, authenticated;
GRANT SELECT, DELETE ON TABLE public.csw_chat_archives TO authenticated;

DROP POLICY IF EXISTS "ADs read chat archives" ON public.csw_chat_archives;
CREATE POLICY "ADs read chat archives"
ON public.csw_chat_archives
FOR SELECT
TO authenticated
USING (public.is_csw_ad());

DROP POLICY IF EXISTS "ADs delete chat archives" ON public.csw_chat_archives;
CREATE POLICY "ADs delete chat archives"
ON public.csw_chat_archives
FOR DELETE
TO authenticated
USING (public.is_csw_ad());

CREATE OR REPLACE FUNCTION public.admin_archive_chat_period(
  p_academic_year text,
  p_season text
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $function$
DECLARE
  v_start_year integer;
  v_start timestamptz;
  v_end timestamptz;
  v_actor_name text;
  v_archives integer := 0;
  v_messages integer := 0;
BEGIN
  IF NOT public.is_csw_ad() THEN
    RAISE EXCEPTION 'Only an Athletic Director can archive chats.';
  END IF;
  IF p_academic_year !~ '^[0-9]{4}-[0-9]{4}$' THEN
    RAISE EXCEPTION 'Academic year must look like 2026-2027.';
  END IF;
  IF p_season NOT IN ('Fall', 'Winter', 'Spring') THEN
    RAISE EXCEPTION 'Season must be Fall, Winter, or Spring.';
  END IF;

  v_start_year := pg_catalog.split_part(p_academic_year, '-', 1)::integer;
  IF pg_catalog.split_part(p_academic_year, '-', 2)::integer <> v_start_year + 1 THEN
    RAISE EXCEPTION 'Academic year must cover two consecutive years.';
  END IF;

  IF p_season = 'Fall' THEN
    v_start := pg_catalog.make_timestamptz(v_start_year, 8, 1, 0, 0, 0, 'UTC');
    v_end := pg_catalog.make_timestamptz(v_start_year, 12, 1, 0, 0, 0, 'UTC');
  ELSIF p_season = 'Winter' THEN
    v_start := pg_catalog.make_timestamptz(v_start_year, 12, 1, 0, 0, 0, 'UTC');
    v_end := pg_catalog.make_timestamptz(v_start_year + 1, 4, 1, 0, 0, 0, 'UTC');
  ELSE
    v_start := pg_catalog.make_timestamptz(v_start_year + 1, 4, 1, 0, 0, 0, 'UTC');
    v_end := pg_catalog.make_timestamptz(v_start_year + 1, 8, 1, 0, 0, 0, 'UTC');
  END IF;

  SELECT profile.full_name
  INTO v_actor_name
  FROM public.csw_profiles AS profile
  WHERE profile.id = (SELECT auth.uid());

  SELECT COUNT(DISTINCT COALESCE(message.channel_id, 'team:' || message.team_id)), COUNT(*)::integer
  INTO v_archives, v_messages
  FROM public.csw_chat_messages AS message
  LEFT JOIN public.csw_chat_channels AS channel
    ON channel.id = COALESCE(message.channel_id, 'team:' || message.team_id)
  WHERE message.created_at >= v_start
    AND message.created_at < v_end
    AND COALESCE(channel.is_direct, false) = false
    AND COALESCE(message.channel_id, '') NOT LIKE 'dm-%';

  WITH grouped AS (
    SELECT
      COALESCE(message.channel_id, 'team:' || message.team_id) AS channel_id,
      COALESCE(channel.name, COALESCE(message.channel_id, 'team:' || message.team_id)) AS channel_name,
      CASE
        WHEN COALESCE(channel.id, message.channel_id, 'team:' || message.team_id, '') LIKE 'team:%' THEN 'TEAM'
        ELSE 'GROUP'
      END AS channel_type,
      COALESCE(channel.team_id, message.team_id) AS team_id,
      (
        SELECT team.value ->> 'name'
        FROM pg_catalog.jsonb_array_elements(
          COALESCE(
            (SELECT state_row.payload -> 'teams' FROM public.csw_forces_state AS state_row WHERE state_row.id = 'primary'),
            '[]'::jsonb
          )
        ) AS team(value)
        WHERE team.value ->> 'id' = COALESCE(channel.team_id, message.team_id)
        LIMIT 1
      ) AS team_name,
      COUNT(*)::integer AS message_count,
      MIN(message.created_at) AS first_message_at,
      MAX(message.created_at) AS last_message_at,
      pg_catalog.jsonb_agg(
        pg_catalog.jsonb_build_object(
          'id', message.id,
          'senderId', message.sender_id,
          'senderName', message.sender_name,
          'senderEmail', message.sender_email,
          'senderRole', message.sender_role,
          'message', message.message,
          'createdAt', message.created_at,
          'mediaUrl', message.media_url,
          'mediaType', message.media_type,
          'mediaName', message.media_name,
          'reactions', COALESCE((
            SELECT pg_catalog.jsonb_agg(
              pg_catalog.jsonb_build_object(
                'emoji', reaction.emoji,
                'userName', reaction.user_name,
                'userEmail', reaction.user_email,
                'createdAt', reaction.created_at
              )
              ORDER BY reaction.created_at
            )
            FROM public.csw_chat_reactions AS reaction
            WHERE reaction.message_id = message.id::text
          ), '[]'::jsonb)
        )
        ORDER BY message.created_at
      ) AS messages
    FROM public.csw_chat_messages AS message
    LEFT JOIN public.csw_chat_channels AS channel
      ON channel.id = COALESCE(message.channel_id, 'team:' || message.team_id)
    WHERE message.created_at >= v_start
      AND message.created_at < v_end
      AND COALESCE(channel.is_direct, false) = false
      AND COALESCE(message.channel_id, '') NOT LIKE 'dm-%'
    GROUP BY
      COALESCE(message.channel_id, 'team:' || message.team_id),
      message.channel_id,
      channel.name,
      channel.id,
      channel.team_id,
      message.team_id
  )
  INSERT INTO public.csw_chat_archives (
    academic_year,
    season,
    channel_id,
    channel_name,
    channel_type,
    team_id,
    team_name,
    message_count,
    first_message_at,
    last_message_at,
    messages,
    archived_by,
    archived_by_name,
    archived_at
  )
  SELECT
    p_academic_year,
    p_season,
    grouped.channel_id,
    grouped.channel_name,
    grouped.channel_type,
    grouped.team_id,
    grouped.team_name,
    grouped.message_count,
    grouped.first_message_at,
    grouped.last_message_at,
    grouped.messages,
    (SELECT auth.uid()),
    v_actor_name,
    now()
  FROM grouped
  ON CONFLICT (academic_year, season, channel_id)
  DO UPDATE SET
    channel_name = EXCLUDED.channel_name,
    channel_type = EXCLUDED.channel_type,
    team_id = EXCLUDED.team_id,
    team_name = EXCLUDED.team_name,
    message_count = EXCLUDED.message_count,
    first_message_at = EXCLUDED.first_message_at,
    last_message_at = EXCLUDED.last_message_at,
    messages = EXCLUDED.messages,
    archived_by = EXCLUDED.archived_by,
    archived_by_name = EXCLUDED.archived_by_name,
    archived_at = EXCLUDED.archived_at;

  INSERT INTO public.csw_audit_log (actor_id, action, entity, record_id, team_id)
  VALUES (
    (SELECT auth.uid()),
    'INSERT',
    'csw_chat_archives',
    p_academic_year || ':' || p_season,
    NULL
  );

  RETURN pg_catalog.jsonb_build_object(
    'archives', v_archives,
    'messages', v_messages,
    'academicYear', p_academic_year,
    'season', p_season
  );
END;
$function$;

REVOKE ALL ON FUNCTION public.admin_archive_chat_period(text, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_archive_chat_period(text, text) TO authenticated;

CREATE OR REPLACE FUNCTION public.admin_delete_chat_archive(p_archive_id uuid)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $function$
DECLARE
  v_deleted integer := 0;
BEGIN
  IF NOT public.is_csw_ad() THEN
    RAISE EXCEPTION 'Only an Athletic Director can delete chat archives.';
  END IF;

  DELETE FROM public.csw_chat_archives WHERE id = p_archive_id;
  GET DIAGNOSTICS v_deleted = ROW_COUNT;

  INSERT INTO public.csw_audit_log (actor_id, action, entity, record_id, team_id)
  VALUES ((SELECT auth.uid()), 'DELETE', 'csw_chat_archives', p_archive_id::text, NULL);

  RETURN pg_catalog.jsonb_build_object('deleted', v_deleted);
END;
$function$;

REVOKE ALL ON FUNCTION public.admin_delete_chat_archive(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_delete_chat_archive(uuid) TO authenticated;

CREATE OR REPLACE FUNCTION public.admin_delete_all_chat_archives()
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $function$
DECLARE
  v_deleted integer := 0;
BEGIN
  IF NOT public.is_csw_ad() THEN
    RAISE EXCEPTION 'Only an Athletic Director can delete chat archives.';
  END IF;

  DELETE FROM public.csw_chat_archives WHERE true;
  GET DIAGNOSTICS v_deleted = ROW_COUNT;

  INSERT INTO public.csw_audit_log (actor_id, action, entity, record_id, team_id)
  VALUES ((SELECT auth.uid()), 'DELETE', 'csw_chat_archives', 'all', NULL);

  RETURN pg_catalog.jsonb_build_object('deleted', v_deleted);
END;
$function$;

REVOKE ALL ON FUNCTION public.admin_delete_all_chat_archives() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_delete_all_chat_archives() TO authenticated;

CREATE OR REPLACE FUNCTION public.admin_delete_all_chats()
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $function$
DECLARE
  v_messages integer := 0;
  v_reactions integer := 0;
  v_channels integer := 0;
BEGIN
  IF NOT public.is_csw_ad() THEN
    RAISE EXCEPTION 'Only an Athletic Director can delete all chats.';
  END IF;

  SELECT COUNT(*)::integer INTO v_reactions FROM public.csw_chat_reactions;
  SELECT COUNT(*)::integer INTO v_messages FROM public.csw_chat_messages;
  SELECT COUNT(*)::integer
  INTO v_channels
  FROM public.csw_chat_channels
  WHERE is_direct = true OR id NOT LIKE 'team:%';

  DELETE FROM public.csw_chat_reactions WHERE true;
  DELETE FROM public.csw_chat_messages WHERE true;
  DELETE FROM public.csw_chat_channel_settings
  WHERE channel_id NOT IN (SELECT id FROM public.csw_chat_channels WHERE id LIKE 'team:%');
  DELETE FROM public.csw_chat_channels
  WHERE is_direct = true OR id NOT LIKE 'team:%';

  INSERT INTO public.csw_audit_log (actor_id, action, entity, record_id, team_id)
  VALUES ((SELECT auth.uid()), 'DELETE', 'csw_chat_messages', 'all', NULL);

  RETURN pg_catalog.jsonb_build_object(
    'messages', v_messages,
    'reactions', v_reactions,
    'channels', v_channels
  );
END;
$function$;

REVOKE ALL ON FUNCTION public.admin_delete_all_chats() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_delete_all_chats() TO authenticated;

NOTIFY pgrst, 'reload schema';
