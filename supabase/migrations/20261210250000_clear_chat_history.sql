-- ADs can clear one team or group chat without deleting the channel itself.
-- Chat archives are snapshots and are not affected.

CREATE OR REPLACE FUNCTION public.admin_clear_chat_history(p_channel_id text)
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
  IF v_channel_id = '' OR pg_catalog.length(v_channel_id) > 200 THEN
    RAISE EXCEPTION 'Choose a chat to clear.';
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
  WHERE message.channel_id = v_channel_id
    OR (message.channel_id IS NULL AND 'team:' || message.team_id = v_channel_id);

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
  VALUES ((SELECT auth.uid()), 'DELETE', 'csw_chat_messages', v_channel_id, v_team_id);

  RETURN pg_catalog.jsonb_build_object('messages', v_messages, 'reactions', v_reactions);
END;
$function$;

REVOKE ALL ON FUNCTION public.admin_clear_chat_history(text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_clear_chat_history(text) TO authenticated;

NOTIFY pgrst, 'reload schema';
