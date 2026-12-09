-- Chat controls for ADs and coaches: retention, quiet hours, expiry,
-- roster sync, pins, edits, reports, read receipts, and scheduled messages.

ALTER TABLE public.csw_chat_channel_settings
  ADD COLUMN IF NOT EXISTS retention_days integer NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS quiet_hours_enabled boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS quiet_start time NOT NULL DEFAULT '21:00',
  ADD COLUMN IF NOT EXISTS quiet_end time NOT NULL DEFAULT '06:00',
  ADD COLUMN IF NOT EXISTS staff_only_mode boolean NOT NULL DEFAULT false;

ALTER TABLE public.csw_chat_channels
  ADD COLUMN IF NOT EXISTS retention_days integer NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS quiet_hours_enabled boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS quiet_start time NOT NULL DEFAULT '21:00',
  ADD COLUMN IF NOT EXISTS quiet_end time NOT NULL DEFAULT '06:00',
  ADD COLUMN IF NOT EXISTS staff_only_mode boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS sync_roster boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS expires_at timestamptz;

ALTER TABLE public.csw_chat_channel_settings
  DROP CONSTRAINT IF EXISTS csw_chat_channel_settings_retention_check;
ALTER TABLE public.csw_chat_channel_settings
  ADD CONSTRAINT csw_chat_channel_settings_retention_check
  CHECK (retention_days IN (0, 30, 60, 90));

ALTER TABLE public.csw_chat_channels
  DROP CONSTRAINT IF EXISTS csw_chat_channels_retention_check;
ALTER TABLE public.csw_chat_channels
  ADD CONSTRAINT csw_chat_channels_retention_check
  CHECK (retention_days IN (0, 30, 60, 90));

ALTER TABLE public.csw_chat_messages
  ADD COLUMN IF NOT EXISTS pinned_at timestamptz,
  ADD COLUMN IF NOT EXISTS pinned_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS edited_at timestamptz,
  ADD COLUMN IF NOT EXISTS edited_by uuid REFERENCES auth.users(id) ON DELETE SET NULL;

CREATE TABLE IF NOT EXISTS public.csw_chat_message_edits (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  message_id uuid NOT NULL REFERENCES public.csw_chat_messages(id) ON DELETE CASCADE,
  channel_id text,
  edited_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  edited_by_name text,
  old_message text NOT NULL,
  new_message text NOT NULL,
  edited_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS csw_chat_message_edits_message_idx
ON public.csw_chat_message_edits (message_id, edited_at DESC);

ALTER TABLE public.csw_chat_message_edits ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.csw_chat_message_edits FROM PUBLIC, anon, authenticated;

CREATE TABLE IF NOT EXISTS public.csw_chat_message_reports (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  message_id uuid NOT NULL REFERENCES public.csw_chat_messages(id) ON DELETE CASCADE,
  channel_id text NOT NULL,
  reporter_id uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  reporter_email text NOT NULL,
  reason text NOT NULL CHECK (char_length(reason) BETWEEN 1 AND 500),
  status text NOT NULL DEFAULT 'OPEN' CHECK (status IN ('OPEN', 'DISMISSED', 'RESOLVED')),
  created_at timestamptz NOT NULL DEFAULT now(),
  reviewed_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  reviewed_at timestamptz
);

CREATE UNIQUE INDEX IF NOT EXISTS csw_chat_message_reports_open_unique
ON public.csw_chat_message_reports (message_id, reporter_id)
WHERE status = 'OPEN';

CREATE INDEX IF NOT EXISTS csw_chat_message_reports_status_idx
ON public.csw_chat_message_reports (status, created_at DESC);

ALTER TABLE public.csw_chat_message_reports ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.csw_chat_message_reports FROM PUBLIC, anon, authenticated;

CREATE TABLE IF NOT EXISTS public.csw_chat_channel_reads (
  channel_id text NOT NULL,
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  user_email text NOT NULL,
  user_name text NOT NULL DEFAULT '',
  last_read_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (channel_id, user_id)
);

CREATE INDEX IF NOT EXISTS csw_chat_channel_reads_channel_idx
ON public.csw_chat_channel_reads (channel_id, last_read_at DESC);

ALTER TABLE public.csw_chat_channel_reads ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.csw_chat_channel_reads FROM PUBLIC, anon, authenticated;

CREATE TABLE IF NOT EXISTS public.csw_chat_scheduled_messages (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  channel_id text NOT NULL,
  team_id text,
  message text NOT NULL CHECK (char_length(message) BETWEEN 1 AND 1000),
  send_at timestamptz NOT NULL,
  created_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  created_by_name text NOT NULL,
  created_by_email text NOT NULL,
  created_by_role text NOT NULL DEFAULT 'AD',
  status text NOT NULL DEFAULT 'PENDING' CHECK (status IN ('PENDING', 'SENT', 'CANCELLED')),
  sent_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS csw_chat_scheduled_messages_due_idx
ON public.csw_chat_scheduled_messages (status, send_at);

ALTER TABLE public.csw_chat_scheduled_messages ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.csw_chat_scheduled_messages FROM PUBLIC, anon, authenticated;

DROP POLICY IF EXISTS "Channel creators and managers update" ON public.csw_chat_channels;
CREATE POLICY "Channel creators and managers update"
ON public.csw_chat_channels
FOR UPDATE
TO authenticated
USING (
  public.is_csw_ad_user()
  OR created_by = auth.uid()
  OR public.can_manage_csw_team(team_id)
)
WITH CHECK (
  public.is_csw_ad_user()
  OR public.can_manage_csw_team(team_id)
  OR (
    created_by = auth.uid()
    AND pg_catalog.lower(COALESCE(created_by_email, '')) = pg_catalog.lower(COALESCE(auth.jwt() ->> 'email', ''))
  )
);

CREATE OR REPLACE FUNCTION public.csw_chat_channel_team_id(_channel_id text)
RETURNS text
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $function$
  SELECT COALESCE(
    (SELECT channel.team_id FROM public.csw_chat_channels AS channel WHERE channel.id = _channel_id),
    CASE WHEN _channel_id LIKE 'team:%' THEN pg_catalog.substr(_channel_id, 6) ELSE NULL END
  );
$function$;

REVOKE ALL ON FUNCTION public.csw_chat_channel_team_id(text) FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION public.can_manage_csw_chat_channel(_channel_id text)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $function$
  SELECT auth.uid() IS NOT NULL
    AND public.can_access_csw_chat_channel(
      _channel_id,
      public.csw_chat_channel_team_id(_channel_id)
    )
    AND (
      public.is_csw_ad_user()
      OR public.can_manage_csw_team(public.csw_chat_channel_team_id(_channel_id))
      OR EXISTS (
        SELECT 1
        FROM public.csw_chat_channels AS channel
        WHERE channel.id = _channel_id AND channel.created_by = auth.uid()
      )
    );
$function$;

REVOKE ALL ON FUNCTION public.can_manage_csw_chat_channel(text) FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION public.can_access_csw_chat_channel(_channel_id text, _team_id text DEFAULT NULL)
RETURNS boolean
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $function$
DECLARE
  v_email text := pg_catalog.lower(COALESCE(auth.jwt() ->> 'email', ''));
  v_team_id text;
BEGIN
  IF auth.uid() IS NULL THEN
    RETURN false;
  END IF;
  IF public.is_csw_ad_user() THEN
    RETURN true;
  END IF;

  IF _channel_id LIKE 'team:%' THEN
    v_team_id := pg_catalog.substr(_channel_id, 6);
    IF _team_id IS NOT NULL AND _team_id <> v_team_id THEN
      RETURN false;
    END IF;
    RETURN public.can_manage_csw_team(v_team_id)
      OR EXISTS (
        SELECT 1
        FROM public.csw_profiles AS profile
        JOIN public.csw_forces_state AS state_row ON state_row.id = 'primary'
        CROSS JOIN LATERAL pg_catalog.jsonb_array_elements(
          CASE WHEN pg_catalog.jsonb_typeof(state_row.payload -> 'teams') = 'array' THEN state_row.payload -> 'teams' ELSE '[]'::jsonb END
        ) AS team(value)
        CROSS JOIN LATERAL pg_catalog.jsonb_array_elements(
          CASE WHEN pg_catalog.jsonb_typeof(team.value -> 'roster') = 'array' THEN team.value -> 'roster' ELSE '[]'::jsonb END
        ) AS roster(value)
        WHERE profile.id = auth.uid()
          AND profile.role = 'STUDENT'
          AND team.value ->> 'id' = v_team_id
          AND pg_catalog.lower(COALESCE(roster.value ->> 'email', '')) = v_email
      );
  END IF;

  RETURN EXISTS (
    SELECT 1 FROM public.csw_chat_channels AS channel
    WHERE channel.id = _channel_id
      AND (channel.expires_at IS NULL OR channel.expires_at > pg_catalog.now())
      AND (
        channel.created_by = auth.uid()
        OR pg_catalog.lower(COALESCE(channel.created_by_email, '')) = v_email
        OR EXISTS (
          SELECT 1 FROM pg_catalog.unnest(channel.member_emails) AS member_email
          WHERE pg_catalog.lower(member_email) = v_email
        )
        OR (channel.team_id IS NOT NULL AND public.can_manage_csw_team(channel.team_id))
      )
  );
END;
$function$;

CREATE OR REPLACE FUNCTION public.can_send_csw_chat_channel(
  _channel_id text,
  _team_id text DEFAULT NULL
)
RETURNS boolean
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $function$
DECLARE
  v_role text;
  v_permission text;
  v_quiet_enabled boolean := false;
  v_quiet_start time := '21:00';
  v_quiet_end time := '06:00';
  v_staff_only boolean := false;
  v_now time;
BEGIN
  IF NOT public.can_access_csw_chat_channel(_channel_id, _team_id) THEN
    RETURN false;
  END IF;

  SELECT profile.role INTO v_role
  FROM public.csw_profiles AS profile
  WHERE profile.id = auth.uid();

  IF v_role = 'AD' THEN
    RETURN true;
  END IF;

  IF _channel_id LIKE 'team:%' THEN
    SELECT settings.permission, settings.quiet_hours_enabled, settings.quiet_start,
           settings.quiet_end, settings.staff_only_mode
    INTO v_permission, v_quiet_enabled, v_quiet_start, v_quiet_end, v_staff_only
    FROM public.csw_chat_channel_settings AS settings
    WHERE settings.channel_id = _channel_id;

    IF NOT FOUND THEN
      SELECT state_row.payload -> 'teamChatPermissions' ->> _channel_id
      INTO v_permission
      FROM public.csw_forces_state AS state_row
      WHERE state_row.id = 'primary';
      v_quiet_enabled := false;
      v_quiet_start := '21:00';
      v_quiet_end := '06:00';
      v_staff_only := false;
    END IF;
  ELSE
    SELECT channel.permission, channel.quiet_hours_enabled, channel.quiet_start,
           channel.quiet_end, channel.staff_only_mode
    INTO v_permission, v_quiet_enabled, v_quiet_start, v_quiet_end, v_staff_only
    FROM public.csw_chat_channels AS channel
    WHERE channel.id = _channel_id;
  END IF;

  v_permission := COALESCE(v_permission, 'ALL');
  IF v_role = 'COACH' THEN
    RETURN v_permission IN ('ALL', 'STAFF_ONLY');
  END IF;
  IF v_permission <> 'ALL' OR COALESCE(v_staff_only, false) THEN
    RETURN false;
  END IF;
  IF COALESCE(v_quiet_enabled, false) THEN
    v_now := (pg_catalog.now() AT TIME ZONE 'Asia/Kolkata')::time;
    IF (v_quiet_start <= v_quiet_end AND v_now >= v_quiet_start AND v_now < v_quiet_end)
      OR (v_quiet_start > v_quiet_end AND (v_now >= v_quiet_start OR v_now < v_quiet_end)) THEN
      RETURN false;
    END IF;
  END IF;
  RETURN true;
END;
$function$;

CREATE OR REPLACE FUNCTION public.csw_enforce_chat_retention()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $function$
DECLARE
  v_days integer;
  v_channel_id text;
  v_message_ids text[];
BEGIN
  v_channel_id := COALESCE(NEW.channel_id, 'team:' || NEW.team_id);
  SELECT COALESCE(
    (SELECT settings.retention_days FROM public.csw_chat_channel_settings AS settings WHERE settings.channel_id = v_channel_id),
    (SELECT channel.retention_days FROM public.csw_chat_channels AS channel WHERE channel.id = v_channel_id),
    0
  ) INTO v_days;

  IF COALESCE(v_days, 0) <= 0 THEN
    RETURN NEW;
  END IF;

  SELECT COALESCE(pg_catalog.array_agg(message.id::text), '{}'::text[])
  INTO v_message_ids
  FROM public.csw_chat_messages AS message
  WHERE COALESCE(message.channel_id, 'team:' || message.team_id) = v_channel_id
    AND message.id <> NEW.id
    AND message.created_at < pg_catalog.now() - pg_catalog.make_interval(days => v_days);

  IF pg_catalog.cardinality(v_message_ids) > 0 THEN
    DELETE FROM public.csw_chat_reactions AS reaction
    WHERE reaction.message_id = ANY(v_message_ids);
    DELETE FROM public.csw_chat_messages AS message
    WHERE message.id::text = ANY(v_message_ids);
  END IF;
  RETURN NEW;
END;
$function$;

DROP TRIGGER IF EXISTS csw_enforce_chat_retention ON public.csw_chat_messages;
CREATE TRIGGER csw_enforce_chat_retention
AFTER INSERT ON public.csw_chat_messages
FOR EACH ROW EXECUTE FUNCTION public.csw_enforce_chat_retention();

CREATE OR REPLACE FUNCTION public.admin_clear_chat_history_before(
  p_channel_id text,
  p_before timestamptz
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $function$
DECLARE
  v_channel_id text := pg_catalog.btrim(COALESCE(p_channel_id, ''));
  v_message_ids text[] := '{}'::text[];
  v_messages integer := 0;
  v_reactions integer := 0;
  v_team_id text;
BEGIN
  IF NOT public.is_csw_ad_user() THEN
    RAISE EXCEPTION 'Only an Athletic Director can clear chat history.';
  END IF;
  IF v_channel_id = '' OR pg_catalog.length(v_channel_id) > 200 OR p_before IS NULL THEN
    RAISE EXCEPTION 'Choose a chat and a cutoff date to clear.';
  END IF;
  IF v_channel_id LIKE 'dm-%'
    OR EXISTS (
      SELECT 1 FROM public.csw_chat_channels AS channel
      WHERE channel.id = v_channel_id AND channel.is_direct = true
    ) THEN
    RAISE EXCEPTION 'Direct-message history cannot be cleared from group settings.';
  END IF;

  SELECT COALESCE(pg_catalog.array_agg(message.id::text), '{}'::text[]), pg_catalog.max(message.team_id)
  INTO v_message_ids, v_team_id
  FROM public.csw_chat_messages AS message
  WHERE (message.channel_id = v_channel_id
      OR (message.channel_id IS NULL AND 'team:' || message.team_id = v_channel_id))
    AND message.created_at < p_before;

  v_messages := pg_catalog.cardinality(v_message_ids);
  IF v_messages = 0 THEN
    RETURN pg_catalog.jsonb_build_object('messages', 0, 'reactions', 0);
  END IF;

  SELECT pg_catalog.count(*)::integer
  INTO v_reactions
  FROM public.csw_chat_reactions AS reaction
  WHERE reaction.message_id = ANY(v_message_ids);

  DELETE FROM public.csw_chat_reactions AS reaction
  WHERE reaction.message_id = ANY(v_message_ids);
  DELETE FROM public.csw_chat_messages AS message
  WHERE message.id::text = ANY(v_message_ids);

  INSERT INTO public.csw_audit_log (actor_id, action, entity, record_id, team_id)
  VALUES ((SELECT auth.uid()), 'DELETE', 'csw_chat_messages', v_channel_id || ':before:' || p_before::text, v_team_id);

  RETURN pg_catalog.jsonb_build_object('messages', v_messages, 'reactions', v_reactions);
END;
$function$;

REVOKE ALL ON FUNCTION public.admin_clear_chat_history_before(text, timestamptz) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_clear_chat_history_before(text, timestamptz) TO authenticated;

CREATE OR REPLACE FUNCTION public.admin_export_chat_history(p_channel_id text)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $function$
DECLARE
  v_rows jsonb;
BEGIN
  IF NOT public.is_csw_ad_user() THEN
    RAISE EXCEPTION 'Only an Athletic Director can export chat history.';
  END IF;

  SELECT COALESCE(
    pg_catalog.jsonb_agg(
      pg_catalog.jsonb_build_object(
        'id', message.id,
        'channel_id', COALESCE(message.channel_id, 'team:' || message.team_id),
        'sender_name', message.sender_name,
        'sender_email', message.sender_email,
        'sender_role', message.sender_role,
        'created_at', message.created_at,
        'message', message.message,
        'edited_at', message.edited_at
      )
      ORDER BY message.created_at
    ),
    '[]'::jsonb
  )
  INTO v_rows
  FROM public.csw_chat_messages AS message
  WHERE message.channel_id = p_channel_id
    OR (message.channel_id IS NULL AND 'team:' || message.team_id = p_channel_id);

  RETURN pg_catalog.jsonb_build_object('channel_id', p_channel_id, 'messages', v_rows);
END;
$function$;

REVOKE ALL ON FUNCTION public.admin_export_chat_history(text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_export_chat_history(text) TO authenticated;

CREATE OR REPLACE FUNCTION public.set_chat_message_pin(
  p_message_id uuid,
  p_pinned boolean
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $function$
DECLARE
  v_channel_id text;
BEGIN
  SELECT COALESCE(message.channel_id, 'team:' || message.team_id)
  INTO v_channel_id
  FROM public.csw_chat_messages AS message
  WHERE message.id = p_message_id;

  IF v_channel_id IS NULL THEN
    RAISE EXCEPTION 'Message not found.';
  END IF;
  IF NOT public.can_manage_csw_chat_channel(v_channel_id) THEN
    RAISE EXCEPTION 'You do not have permission to pin messages in this chat.';
  END IF;

  UPDATE public.csw_chat_messages
  SET pinned_at = CASE WHEN p_pinned THEN pg_catalog.now() ELSE NULL END,
      pinned_by = CASE WHEN p_pinned THEN (SELECT auth.uid()) ELSE NULL END
  WHERE id = p_message_id;

  INSERT INTO public.csw_audit_log (actor_id, action, entity, record_id, team_id)
  VALUES ((SELECT auth.uid()), 'UPDATE', 'csw_chat_messages', p_message_id::text, public.csw_chat_channel_team_id(v_channel_id));

  RETURN pg_catalog.jsonb_build_object('pinned', p_pinned);
END;
$function$;

REVOKE ALL ON FUNCTION public.set_chat_message_pin(uuid, boolean) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.set_chat_message_pin(uuid, boolean) TO authenticated;

CREATE OR REPLACE FUNCTION public.edit_chat_message(
  p_message_id uuid,
  p_message text
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $function$
DECLARE
  v_old_message text;
  v_channel_id text;
  v_sender_id uuid;
  v_new_message text := pg_catalog.btrim(COALESCE(p_message, ''));
  v_media_tag text;
  v_editor_name text;
BEGIN
  SELECT message.message, COALESCE(message.channel_id, 'team:' || message.team_id), message.sender_id
  INTO v_old_message, v_channel_id, v_sender_id
  FROM public.csw_chat_messages AS message
  WHERE message.id = p_message_id;

  IF v_old_message IS NULL THEN
    RAISE EXCEPTION 'Message not found.';
  END IF;
  IF v_sender_id IS DISTINCT FROM auth.uid() THEN
    RAISE EXCEPTION 'You can only edit your own messages.';
  END IF;
  IF pg_catalog.length(v_new_message) > 1000 THEN
    RAISE EXCEPTION 'Messages must be 1000 characters or fewer.';
  END IF;

  v_media_tag := (pg_catalog.regexp_match(v_old_message, '\[MEDIA:(image|video):[^\]]+\]'))[1];
  IF v_media_tag IS NOT NULL AND v_new_message NOT LIKE '%[MEDIA:%' THEN
    v_new_message := CASE WHEN v_new_message = '' THEN v_media_tag ELSE v_new_message || E'\n' || v_media_tag END;
  END IF;
  IF v_new_message = '' THEN
    RAISE EXCEPTION 'Enter message text.';
  END IF;

  SELECT profile.full_name INTO v_editor_name
  FROM public.csw_profiles AS profile
  WHERE profile.id = auth.uid();

  INSERT INTO public.csw_chat_message_edits
    (message_id, channel_id, edited_by, edited_by_name, old_message, new_message)
  VALUES
    (p_message_id, v_channel_id, (SELECT auth.uid()), v_editor_name, v_old_message, v_new_message);

  UPDATE public.csw_chat_messages
  SET message = v_new_message,
      edited_at = pg_catalog.now(),
      edited_by = (SELECT auth.uid())
  WHERE id = p_message_id;

  INSERT INTO public.csw_audit_log (actor_id, action, entity, record_id, team_id)
  VALUES ((SELECT auth.uid()), 'UPDATE', 'csw_chat_messages', p_message_id::text, public.csw_chat_channel_team_id(v_channel_id));

  RETURN pg_catalog.jsonb_build_object('message', v_new_message, 'edited_at', pg_catalog.now());
END;
$function$;

REVOKE ALL ON FUNCTION public.edit_chat_message(uuid, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.edit_chat_message(uuid, text) TO authenticated;

CREATE OR REPLACE FUNCTION public.get_chat_message_edits(p_message_id uuid)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $function$
DECLARE
  v_sender_id uuid;
  v_edits jsonb;
BEGIN
  SELECT message.sender_id INTO v_sender_id
  FROM public.csw_chat_messages AS message
  WHERE message.id = p_message_id;

  IF v_sender_id IS NULL THEN
    RAISE EXCEPTION 'Message not found.';
  END IF;
  IF v_sender_id IS DISTINCT FROM auth.uid() AND NOT public.is_csw_ad_user() THEN
    RAISE EXCEPTION 'Only the author or an Athletic Director can view edit history.';
  END IF;

  SELECT COALESCE(
    pg_catalog.jsonb_agg(
      pg_catalog.jsonb_build_object(
        'old_message', edit.old_message,
        'new_message', edit.new_message,
        'edited_at', edit.edited_at,
        'edited_by_name', edit.edited_by_name
      )
      ORDER BY edit.edited_at DESC
    ),
    '[]'::jsonb
  )
  INTO v_edits
  FROM public.csw_chat_message_edits AS edit
  WHERE edit.message_id = p_message_id;

  RETURN v_edits;
END;
$function$;

REVOKE ALL ON FUNCTION public.get_chat_message_edits(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_chat_message_edits(uuid) TO authenticated;

CREATE OR REPLACE FUNCTION public.remove_chat_message_media(p_message_id uuid)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $function$
DECLARE
  v_message record;
  v_channel_id text;
  v_media_path text;
  v_new_message text;
BEGIN
  SELECT message.id, message.message, message.channel_id, message.team_id, message.sender_id
  INTO v_message
  FROM public.csw_chat_messages AS message
  WHERE message.id = p_message_id;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Message not found.';
  END IF;

  v_channel_id := COALESCE(v_message.channel_id, 'team:' || v_message.team_id);
  IF NOT public.can_delete_csw_chat_message(v_channel_id, v_message.team_id, v_message.sender_id) THEN
    RAISE EXCEPTION 'You do not have permission to remove this attachment.';
  END IF;

  v_media_path := (pg_catalog.regexp_match(v_message.message, '\[MEDIA:(?:image|video):(chat-media/[^\]]+)\]'))[1];
  IF v_media_path IS NULL THEN
    RAISE EXCEPTION 'This message has no attachment to remove.';
  END IF;

  v_new_message := pg_catalog.btrim(pg_catalog.regexp_replace(v_message.message, '\[MEDIA:(?:image|video):[^\]]+\]', '', 'g'));
  UPDATE public.csw_chat_messages
  SET message = v_new_message,
      media_url = NULL,
      media_type = NULL,
      media_name = NULL
  WHERE id = p_message_id;

  INSERT INTO public.csw_audit_log (actor_id, action, entity, record_id, team_id)
  VALUES ((SELECT auth.uid()), 'UPDATE', 'csw_chat_messages', p_message_id::text, public.csw_chat_channel_team_id(v_channel_id));

  RETURN pg_catalog.jsonb_build_object(
    'message', v_new_message,
    'media_paths', pg_catalog.jsonb_build_array(v_media_path)
  );
END;
$function$;

REVOKE ALL ON FUNCTION public.remove_chat_message_media(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.remove_chat_message_media(uuid) TO authenticated;

CREATE OR REPLACE FUNCTION public.report_chat_message(
  p_message_id uuid,
  p_reason text
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $function$
DECLARE
  v_message record;
  v_channel_id text;
  v_name text;
  v_email text;
  v_inserted integer := 0;
BEGIN
  SELECT message.id, message.channel_id, message.team_id
  INTO v_message
  FROM public.csw_chat_messages AS message
  WHERE message.id = p_message_id;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Message not found.';
  END IF;

  v_channel_id := COALESCE(v_message.channel_id, 'team:' || v_message.team_id);
  IF NOT public.can_access_csw_chat_channel(v_channel_id, v_message.team_id) THEN
    RAISE EXCEPTION 'You cannot report a message in this chat.';
  END IF;
  IF pg_catalog.btrim(COALESCE(p_reason, '')) = '' OR pg_catalog.length(p_reason) > 500 THEN
    RAISE EXCEPTION 'Enter a short reason for the report.';
  END IF;

  SELECT profile.full_name, COALESCE(profile.email, auth.jwt() ->> 'email')
  INTO v_name, v_email
  FROM public.csw_profiles AS profile
  WHERE profile.id = auth.uid();

  INSERT INTO public.csw_chat_message_reports
    (message_id, channel_id, reporter_id, reporter_email, reason)
  VALUES
    (p_message_id, v_channel_id, (SELECT auth.uid()), COALESCE(v_email, ''), pg_catalog.btrim(p_reason))
  ON CONFLICT (message_id, reporter_id) WHERE status = 'OPEN' DO NOTHING;

  GET DIAGNOSTICS v_inserted = ROW_COUNT;
  RETURN pg_catalog.jsonb_build_object('reported', v_inserted > 0, 'reporter_name', v_name);
END;
$function$;

REVOKE ALL ON FUNCTION public.report_chat_message(uuid, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.report_chat_message(uuid, text) TO authenticated;

CREATE OR REPLACE FUNCTION public.get_chat_message_reports()
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $function$
DECLARE
  v_rows jsonb;
BEGIN
  IF NOT public.is_csw_ad_user() THEN
    RAISE EXCEPTION 'Only an Athletic Director can review chat reports.';
  END IF;

  SELECT COALESCE(
    pg_catalog.jsonb_agg(
      pg_catalog.jsonb_build_object(
        'id', report.id,
        'message_id', report.message_id,
        'channel_id', report.channel_id,
        'reason', report.reason,
        'status', report.status,
        'created_at', report.created_at,
        'reporter_email', report.reporter_email,
        'message', message.message,
        'sender_name', message.sender_name,
        'sender_email', message.sender_email
      )
      ORDER BY CASE WHEN report.status = 'OPEN' THEN 0 ELSE 1 END, report.created_at DESC
    ),
    '[]'::jsonb
  )
  INTO v_rows
  FROM public.csw_chat_message_reports AS report
  LEFT JOIN public.csw_chat_messages AS message ON message.id = report.message_id;

  RETURN v_rows;
END;
$function$;

REVOKE ALL ON FUNCTION public.get_chat_message_reports() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_chat_message_reports() TO authenticated;

CREATE OR REPLACE FUNCTION public.resolve_chat_message_report(
  p_report_id uuid,
  p_status text
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $function$
BEGIN
  IF NOT public.is_csw_ad_user() THEN
    RAISE EXCEPTION 'Only an Athletic Director can review chat reports.';
  END IF;
  IF p_status NOT IN ('DISMISSED', 'RESOLVED') THEN
    RAISE EXCEPTION 'Choose a valid report status.';
  END IF;

  UPDATE public.csw_chat_message_reports
  SET status = p_status,
      reviewed_by = (SELECT auth.uid()),
      reviewed_at = pg_catalog.now()
  WHERE id = p_report_id;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Report not found.';
  END IF;
  RETURN pg_catalog.jsonb_build_object('status', p_status);
END;
$function$;

REVOKE ALL ON FUNCTION public.resolve_chat_message_report(uuid, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.resolve_chat_message_report(uuid, text) TO authenticated;

CREATE OR REPLACE FUNCTION public.mark_chat_channel_read(p_channel_id text)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $function$
DECLARE
  v_team_id text;
  v_name text;
  v_email text;
BEGIN
  v_team_id := public.csw_chat_channel_team_id(p_channel_id);
  IF NOT public.can_access_csw_chat_channel(p_channel_id, v_team_id) THEN
    RAISE EXCEPTION 'You cannot mark this chat as read.';
  END IF;

  SELECT profile.full_name, COALESCE(profile.email, auth.jwt() ->> 'email')
  INTO v_name, v_email
  FROM public.csw_profiles AS profile
  WHERE profile.id = auth.uid();

  INSERT INTO public.csw_chat_channel_reads (channel_id, user_id, user_email, user_name, last_read_at)
  VALUES (p_channel_id, (SELECT auth.uid()), COALESCE(v_email, ''), COALESCE(v_name, ''), pg_catalog.now())
  ON CONFLICT (channel_id, user_id) DO UPDATE
  SET user_email = EXCLUDED.user_email,
      user_name = EXCLUDED.user_name,
      last_read_at = EXCLUDED.last_read_at;
END;
$function$;

REVOKE ALL ON FUNCTION public.mark_chat_channel_read(text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.mark_chat_channel_read(text) TO authenticated;

CREATE OR REPLACE FUNCTION public.get_chat_message_readers(p_message_id uuid)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $function$
DECLARE
  v_message record;
  v_channel_id text;
  v_rows jsonb;
BEGIN
  SELECT message.id, message.channel_id, message.team_id, message.sender_id, message.created_at
  INTO v_message
  FROM public.csw_chat_messages AS message
  WHERE message.id = p_message_id;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Message not found.';
  END IF;
  v_channel_id := COALESCE(v_message.channel_id, 'team:' || v_message.team_id);
  IF NOT public.can_manage_csw_chat_channel(v_channel_id) THEN
    RAISE EXCEPTION 'You do not have permission to see read receipts for this chat.';
  END IF;

  SELECT COALESCE(
    pg_catalog.jsonb_agg(
      pg_catalog.jsonb_build_object(
        'name', reads.user_name,
        'email', reads.user_email,
        'last_read_at', reads.last_read_at
      )
      ORDER BY reads.last_read_at DESC
    ),
    '[]'::jsonb
  )
  INTO v_rows
  FROM public.csw_chat_channel_reads AS reads
  WHERE reads.channel_id = v_channel_id
    AND reads.last_read_at >= v_message.created_at
    AND reads.user_id IS DISTINCT FROM v_message.sender_id;

  RETURN pg_catalog.jsonb_build_object(
    'count', pg_catalog.jsonb_array_length(v_rows),
    'readers', v_rows
  );
END;
$function$;

REVOKE ALL ON FUNCTION public.get_chat_message_readers(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_chat_message_readers(uuid) TO authenticated;

CREATE OR REPLACE FUNCTION public.schedule_chat_announcement(
  p_channel_id text,
  p_message text,
  p_send_at timestamptz
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $function$
DECLARE
  v_name text;
  v_email text;
  v_role text;
  v_team_id text;
  v_id uuid;
BEGIN
  IF pg_catalog.length(COALESCE(p_message, '')) < 1 OR pg_catalog.length(p_message) > 1000 THEN
    RAISE EXCEPTION 'Enter a message of 1000 characters or fewer.';
  END IF;
  IF p_send_at IS NULL THEN
    RAISE EXCEPTION 'Choose when to send this message.';
  END IF;
  IF NOT public.can_manage_csw_chat_channel(p_channel_id) THEN
    RAISE EXCEPTION 'You do not have permission to schedule messages in this chat.';
  END IF;

  SELECT profile.full_name, COALESCE(profile.email, auth.jwt() ->> 'email'), profile.role
  INTO v_name, v_email, v_role
  FROM public.csw_profiles AS profile
  WHERE profile.id = auth.uid();

  v_team_id := public.csw_chat_channel_team_id(p_channel_id);

  INSERT INTO public.csw_chat_scheduled_messages
    (channel_id, team_id, message, send_at, created_by, created_by_name, created_by_email, created_by_role)
  VALUES
    (p_channel_id, v_team_id, pg_catalog.btrim(p_message), p_send_at, (SELECT auth.uid()),
     COALESCE(v_name, 'Staff'), COALESCE(v_email, ''), COALESCE(v_role, 'AD'))
  RETURNING id INTO v_id;

  RETURN pg_catalog.jsonb_build_object('id', v_id);
END;
$function$;

REVOKE ALL ON FUNCTION public.schedule_chat_announcement(text, text, timestamptz) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.schedule_chat_announcement(text, text, timestamptz) TO authenticated;

CREATE OR REPLACE FUNCTION public.list_scheduled_chat_announcements()
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $function$
DECLARE
  v_rows jsonb;
BEGIN
  SELECT COALESCE(
    pg_catalog.jsonb_agg(
      pg_catalog.jsonb_build_object(
        'id', scheduled.id,
        'channel_id', scheduled.channel_id,
        'team_id', scheduled.team_id,
        'message', scheduled.message,
        'send_at', scheduled.send_at,
        'created_by_name', scheduled.created_by_name,
        'status', scheduled.status
      )
      ORDER BY scheduled.send_at
    ),
    '[]'::jsonb
  )
  INTO v_rows
  FROM public.csw_chat_scheduled_messages AS scheduled
  WHERE scheduled.status = 'PENDING'
    AND (
      public.is_csw_ad_user()
      OR scheduled.created_by = auth.uid()
      OR public.can_manage_csw_chat_channel(scheduled.channel_id)
    );

  RETURN v_rows;
END;
$function$;

REVOKE ALL ON FUNCTION public.list_scheduled_chat_announcements() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.list_scheduled_chat_announcements() TO authenticated;

CREATE OR REPLACE FUNCTION public.cancel_scheduled_chat_announcement(p_id uuid)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $function$
BEGIN
  UPDATE public.csw_chat_scheduled_messages
  SET status = 'CANCELLED'
  WHERE id = p_id
    AND status = 'PENDING'
    AND (public.is_csw_ad_user() OR created_by = auth.uid());

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Scheduled message not found or already sent.';
  END IF;
END;
$function$;

REVOKE ALL ON FUNCTION public.cancel_scheduled_chat_announcement(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.cancel_scheduled_chat_announcement(uuid) TO authenticated;

CREATE OR REPLACE FUNCTION public.csw_send_due_scheduled_chat_messages()
RETURNS integer
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $function$
DECLARE
  v_row record;
  v_sent integer := 0;
BEGIN
  FOR v_row IN
    SELECT scheduled.*
    FROM public.csw_chat_scheduled_messages AS scheduled
    WHERE scheduled.status = 'PENDING'
      AND scheduled.send_at <= pg_catalog.now()
    ORDER BY scheduled.send_at
    FOR UPDATE SKIP LOCKED
  LOOP
    IF v_row.created_by IS NULL
      OR (v_row.channel_id NOT LIKE 'team:%'
        AND NOT EXISTS (SELECT 1 FROM public.csw_chat_channels AS channel WHERE channel.id = v_row.channel_id)) THEN
      UPDATE public.csw_chat_scheduled_messages SET status = 'CANCELLED' WHERE id = v_row.id;
      CONTINUE;
    END IF;

    INSERT INTO public.csw_chat_messages
      (team_id, channel_id, sender_id, sender_name, sender_email, sender_role, message)
    VALUES
      (COALESCE(v_row.team_id, public.csw_chat_channel_team_id(v_row.channel_id)),
       v_row.channel_id, v_row.created_by, v_row.created_by_name, v_row.created_by_email,
       v_row.created_by_role, v_row.message);

    UPDATE public.csw_chat_scheduled_messages
    SET status = 'SENT', sent_at = pg_catalog.now()
    WHERE id = v_row.id;
    v_sent := v_sent + 1;
  END LOOP;

  RETURN v_sent;
END;
$function$;

REVOKE ALL ON FUNCTION public.csw_send_due_scheduled_chat_messages() FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION public.trigger_due_scheduled_chat_messages()
RETURNS integer
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $function$
BEGIN
  IF NOT public.is_csw_ad_user() THEN
    RAISE EXCEPTION 'Only an Athletic Director can send scheduled chat messages.';
  END IF;
  RETURN public.csw_send_due_scheduled_chat_messages();
END;
$function$;

REVOKE ALL ON FUNCTION public.trigger_due_scheduled_chat_messages() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.trigger_due_scheduled_chat_messages() TO authenticated;

NOTIFY pgrst, 'reload schema';
