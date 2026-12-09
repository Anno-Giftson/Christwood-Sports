-- AD-managed automatic chat flagging. The monitored terms live only in the
-- database and are managed from the AD moderation screen, never in this repo.

CREATE TABLE IF NOT EXISTS public.csw_chat_moderation_settings (
  id text PRIMARY KEY DEFAULT 'primary' CHECK (id = 'primary'),
  auto_flag_enabled boolean NOT NULL DEFAULT true,
  updated_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  updated_at timestamptz NOT NULL DEFAULT now()
);

INSERT INTO public.csw_chat_moderation_settings (id, auto_flag_enabled)
VALUES ('primary', true)
ON CONFLICT (id) DO NOTHING;

ALTER TABLE public.csw_chat_moderation_settings ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.csw_chat_moderation_settings FROM PUBLIC, anon, authenticated;

CREATE TABLE IF NOT EXISTS public.csw_chat_moderation_terms (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  term text NOT NULL CHECK (char_length(term) BETWEEN 2 AND 80),
  normalized_term text NOT NULL UNIQUE,
  created_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS csw_chat_moderation_terms_normalized_idx
ON public.csw_chat_moderation_terms (normalized_term);

ALTER TABLE public.csw_chat_moderation_terms ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.csw_chat_moderation_terms FROM PUBLIC, anon, authenticated;

CREATE TABLE IF NOT EXISTS public.csw_chat_moderation_channel_settings (
  channel_id text PRIMARY KEY,
  enabled boolean NOT NULL,
  updated_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  updated_by_role text,
  updated_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE public.csw_chat_moderation_channel_settings ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.csw_chat_moderation_channel_settings FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION public.can_manage_chat_moderation()
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $function$
  SELECT public.is_csw_ad_user()
    OR EXISTS (
      SELECT 1 FROM public.csw_profiles AS profile
      WHERE profile.id = (SELECT auth.uid()) AND profile.role = 'COACH'
    );
$function$;

REVOKE ALL ON FUNCTION public.can_manage_chat_moderation() FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION public.csw_mask_moderation_term(p_term text)
RETURNS text
LANGUAGE sql
IMMUTABLE
SET search_path = ''
AS $function$
  SELECT pg_catalog.string_agg(
    pg_catalog.left(word, 1) || pg_catalog.repeat('*', GREATEST(2, pg_catalog.char_length(word) - 1)),
    ' '
  )
  FROM pg_catalog.regexp_split_to_table(pg_catalog.btrim(COALESCE(p_term, '')), '\s+') AS word
  WHERE word <> '';
$function$;

REVOKE ALL ON FUNCTION public.csw_mask_moderation_term(text) FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION public.csw_chat_auto_flag_message()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $function$
DECLARE
  v_enabled boolean;
  v_channel_enabled boolean;
  v_text text;
  v_term text;
  v_channel_id text;
BEGIN
  SELECT settings.auto_flag_enabled INTO v_enabled
  FROM public.csw_chat_moderation_settings AS settings
  WHERE settings.id = 'primary';

  v_channel_id := COALESCE(NEW.channel_id, 'team:' || NEW.team_id);
  IF v_channel_id LIKE 'dm-%'
    OR EXISTS (
      SELECT 1 FROM public.csw_chat_channels AS channel
      WHERE channel.id = v_channel_id AND channel.is_direct = true
    ) THEN
    RETURN NEW;
  END IF;

  SELECT channel_setting.enabled INTO v_channel_enabled
  FROM public.csw_chat_moderation_channel_settings AS channel_setting
  WHERE channel_setting.channel_id = v_channel_id;

  IF COALESCE(v_channel_enabled, v_enabled, true) = false THEN
    RETURN NEW;
  END IF;

  v_text := pg_catalog.regexp_replace(
    pg_catalog.lower(COALESCE(NEW.message, '')),
    '\[MEDIA:(image|video):[^\]]+\]',
    ' ',
    'g'
  );
  IF v_text = '' THEN
    RETURN NEW;
  END IF;

  SELECT term.term INTO v_term
  FROM public.csw_chat_moderation_terms AS term
  WHERE term.normalized_term <> ''
    AND (
      (
        term.normalized_term ~ '^[a-z0-9]+$'
        AND term.normalized_term = ANY (
          pg_catalog.regexp_split_to_array(v_text, '[^a-z0-9]+')
        )
      )
      OR (
        term.normalized_term !~ '^[a-z0-9]+$'
        AND pg_catalog.strpos(v_text, term.normalized_term) > 0
      )
    )
  ORDER BY pg_catalog.length(term.normalized_term) DESC
  LIMIT 1;

  IF v_term IS NULL THEN
    RETURN NEW;
  END IF;

  IF NOT EXISTS (
    SELECT 1
    FROM public.csw_chat_message_reports AS report
    WHERE report.message_id = NEW.id
      AND report.reporter_email = 'Automatic safety filter'
      AND report.status = 'OPEN'
  ) THEN
    INSERT INTO public.csw_chat_message_reports
      (message_id, channel_id, reporter_id, reporter_email, reason)
    VALUES
      (NEW.id, v_channel_id, NULL, 'Automatic safety filter',
       'Auto-flagged: matched a saved moderation term.');
  END IF;

  RETURN NEW;
EXCEPTION WHEN others THEN
  RETURN NEW;
END;
$function$;

REVOKE ALL ON FUNCTION public.csw_chat_auto_flag_message() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS csw_auto_flag_chat_message_insert ON public.csw_chat_messages;
CREATE TRIGGER csw_auto_flag_chat_message_insert
AFTER INSERT ON public.csw_chat_messages
FOR EACH ROW EXECUTE FUNCTION public.csw_chat_auto_flag_message();

DROP TRIGGER IF EXISTS csw_auto_flag_chat_message_update ON public.csw_chat_messages;
CREATE TRIGGER csw_auto_flag_chat_message_update
AFTER UPDATE OF message ON public.csw_chat_messages
FOR EACH ROW EXECUTE FUNCTION public.csw_chat_auto_flag_message();

CREATE OR REPLACE FUNCTION public.get_chat_moderation_config()
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $function$
DECLARE
  v_enabled boolean;
  v_terms jsonb;
BEGIN
  IF NOT public.can_manage_chat_moderation() THEN
    RAISE EXCEPTION 'Only an Athletic Director or coach can manage chat moderation.';
  END IF;

  SELECT settings.auto_flag_enabled INTO v_enabled
  FROM public.csw_chat_moderation_settings AS settings
  WHERE settings.id = 'primary';

  SELECT COALESCE(
    pg_catalog.jsonb_agg(
      pg_catalog.jsonb_build_object('id', term.id, 'masked', public.csw_mask_moderation_term(term.term))
      ORDER BY term.term
    ),
    '[]'::jsonb
  )
  INTO v_terms
  FROM public.csw_chat_moderation_terms AS term;

  RETURN pg_catalog.jsonb_build_object(
    'enabled', COALESCE(v_enabled, true),
    'terms', v_terms
  );
END;
$function$;

REVOKE ALL ON FUNCTION public.get_chat_moderation_config() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_chat_moderation_config() TO authenticated;

CREATE OR REPLACE FUNCTION public.add_chat_moderation_term(p_term text)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $function$
DECLARE
  v_term text := pg_catalog.btrim(COALESCE(p_term, ''));
  v_normalized text;
  v_id uuid;
BEGIN
  IF NOT public.can_manage_chat_moderation() THEN
    RAISE EXCEPTION 'Only an Athletic Director or coach can manage chat moderation.';
  END IF;
  IF pg_catalog.length(v_term) < 2 OR pg_catalog.length(v_term) > 80 THEN
    RAISE EXCEPTION 'Enter a term between 2 and 80 characters.';
  END IF;

  v_normalized := pg_catalog.regexp_replace(pg_catalog.lower(v_term), '\s+', ' ', 'g');
  INSERT INTO public.csw_chat_moderation_terms (term, normalized_term, created_by)
  VALUES (v_term, v_normalized, (SELECT auth.uid()))
  ON CONFLICT (normalized_term) DO UPDATE
  SET term = EXCLUDED.term,
      created_by = EXCLUDED.created_by,
      created_at = pg_catalog.now()
  RETURNING id INTO v_id;

  INSERT INTO public.csw_audit_log (actor_id, action, entity, record_id)
  VALUES ((SELECT auth.uid()), 'INSERT', 'csw_chat_moderation_terms', v_id::text);

  RETURN pg_catalog.jsonb_build_object('id', v_id, 'masked', public.csw_mask_moderation_term(v_term));
END;
$function$;

REVOKE ALL ON FUNCTION public.add_chat_moderation_term(text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.add_chat_moderation_term(text) TO authenticated;

CREATE OR REPLACE FUNCTION public.remove_chat_moderation_term(p_id uuid)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $function$
BEGIN
  IF NOT public.can_manage_chat_moderation() THEN
    RAISE EXCEPTION 'Only an Athletic Director or coach can manage chat moderation.';
  END IF;

  DELETE FROM public.csw_chat_moderation_terms WHERE id = p_id;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Moderation term not found.';
  END IF;

  INSERT INTO public.csw_audit_log (actor_id, action, entity, record_id)
  VALUES ((SELECT auth.uid()), 'DELETE', 'csw_chat_moderation_terms', p_id::text);
END;
$function$;

REVOKE ALL ON FUNCTION public.remove_chat_moderation_term(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.remove_chat_moderation_term(uuid) TO authenticated;

CREATE OR REPLACE FUNCTION public.get_chat_moderation_channel_setting(p_channel_id text)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $function$
DECLARE
  v_global boolean;
  v_override boolean;
BEGIN
  IF NOT (public.is_csw_ad_user() OR public.can_manage_csw_chat_channel(p_channel_id)) THEN
    RAISE EXCEPTION 'Only an Athletic Director or a coach who manages this chat can change its moderation setting.';
  END IF;

  SELECT settings.auto_flag_enabled INTO v_global
  FROM public.csw_chat_moderation_settings AS settings
  WHERE settings.id = 'primary';

  SELECT channel_setting.enabled INTO v_override
  FROM public.csw_chat_moderation_channel_settings AS channel_setting
  WHERE channel_setting.channel_id = p_channel_id;

  RETURN pg_catalog.jsonb_build_object(
    'override', v_override,
    'effective', COALESCE(v_override, v_global, true),
    'global', COALESCE(v_global, true)
  );
END;
$function$;

REVOKE ALL ON FUNCTION public.get_chat_moderation_channel_setting(text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_chat_moderation_channel_setting(text) TO authenticated;

CREATE OR REPLACE FUNCTION public.set_chat_moderation_channel_setting(p_channel_id text, p_enabled boolean)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $function$
DECLARE
  v_role text;
BEGIN
  IF NOT (public.is_csw_ad_user() OR public.can_manage_csw_chat_channel(p_channel_id)) THEN
    RAISE EXCEPTION 'Only an Athletic Director or a coach who manages this chat can change its moderation setting.';
  END IF;

  IF p_enabled IS NULL THEN
    DELETE FROM public.csw_chat_moderation_channel_settings WHERE channel_id = p_channel_id;
  ELSE
    SELECT profile.role INTO v_role
    FROM public.csw_profiles AS profile
    WHERE profile.id = (SELECT auth.uid());

    INSERT INTO public.csw_chat_moderation_channel_settings
      (channel_id, enabled, updated_by, updated_by_role, updated_at)
    VALUES
      (p_channel_id, p_enabled, (SELECT auth.uid()), v_role, pg_catalog.now())
    ON CONFLICT (channel_id) DO UPDATE
    SET enabled = EXCLUDED.enabled,
        updated_by = EXCLUDED.updated_by,
        updated_by_role = EXCLUDED.updated_by_role,
        updated_at = EXCLUDED.updated_at;
  END IF;

  INSERT INTO public.csw_audit_log (actor_id, action, entity, record_id)
  VALUES ((SELECT auth.uid()), CASE WHEN p_enabled IS NULL THEN 'DELETE' ELSE 'UPDATE' END,
          'csw_chat_moderation_channel_settings', p_channel_id);

  RETURN public.get_chat_moderation_channel_setting(p_channel_id);
END;
$function$;

REVOKE ALL ON FUNCTION public.set_chat_moderation_channel_setting(text, boolean) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.set_chat_moderation_channel_setting(text, boolean) TO authenticated;

CREATE OR REPLACE FUNCTION public.set_chat_moderation_enabled(p_enabled boolean)
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $function$
BEGIN
  IF NOT public.is_csw_ad_user() THEN
    RAISE EXCEPTION 'Only an Athletic Director can change the school-wide moderation setting.';
  END IF;

  INSERT INTO public.csw_chat_moderation_settings (id, auto_flag_enabled, updated_by, updated_at)
  VALUES ('primary', COALESCE(p_enabled, true), (SELECT auth.uid()), pg_catalog.now())
  ON CONFLICT (id) DO UPDATE
  SET auto_flag_enabled = EXCLUDED.auto_flag_enabled,
      updated_by = EXCLUDED.updated_by,
      updated_at = EXCLUDED.updated_at;

  INSERT INTO public.csw_audit_log (actor_id, action, entity, record_id)
  VALUES ((SELECT auth.uid()), 'UPDATE', 'csw_chat_moderation_settings', 'primary');

  RETURN COALESCE(p_enabled, true);
END;
$function$;

REVOKE ALL ON FUNCTION public.set_chat_moderation_enabled(boolean) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.set_chat_moderation_enabled(boolean) TO authenticated;

NOTIFY pgrst, 'reload schema';
