-- Adds an AD-only RPC that removes media tags from old chat messages and
-- returns the storage paths so the browser can delete the objects through the
-- Storage API. The message text is preserved; only the media reference is
-- replaced with [media removed].

CREATE OR REPLACE FUNCTION public.admin_cleanup_old_chat_media(p_days integer)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $function$
DECLARE
  v_cutoff timestamptz;
  v_paths text[] := ARRAY[]::text[];
  v_messages integer := 0;
BEGIN
  IF auth.uid() IS NULL OR NOT public.is_csw_ad_user() THEN
    RAISE EXCEPTION 'Only an Athletic Director can clean up chat media';
  END IF;
  IF p_days IS NULL OR p_days < 1 OR p_days > 3650 THEN
    RAISE EXCEPTION 'Choose an age between 1 and 3650 days';
  END IF;

  v_cutoff := now() - make_interval(days => p_days);

  -- Chat text is user-controlled. Return only paths owned by the message's
  -- channel and sender so a crafted message cannot make the AD delete another
  -- user's file through the AD's broader storage permissions.
  SELECT COALESCE(array_agg(DISTINCT media_path), ARRAY[]::text[])
  INTO v_paths
  FROM (
    SELECT
      (regexp_matches(
        message,
        '\[MEDIA:(?:image|video):chat-media/([A-Za-z0-9._/-]+)\]',
        'g'
      ))[1] AS media_path,
      'c_' || translate(replace(encode(convert_to(channel_id, 'UTF8'), 'base64'), E'\n', ''), '+/=', '-_') AS channel_key,
      sender_id::text AS sender_id
    FROM public.csw_chat_messages
    WHERE created_at < v_cutoff
      AND message ~ '\[MEDIA:(?:image|video):chat-media/'
    UNION ALL
    SELECT
      (regexp_matches(
        COALESCE(media_url, ''),
        'chat-media/([A-Za-z0-9._/-]+)',
        'g'
      ))[1],
      'c_' || translate(replace(encode(convert_to(channel_id, 'UTF8'), 'base64'), E'\n', ''), '+/=', '-_'),
      sender_id::text
    FROM public.csw_chat_messages
    WHERE created_at < v_cutoff
      AND COALESCE(media_url, '') LIKE '%chat-media/%'
  ) AS matches
  WHERE media_path IS NOT NULL
    AND split_part(media_path, '/', 1) = channel_key
    AND split_part(media_path, '/', 2) = sender_id;

  UPDATE public.csw_chat_messages
  SET message = regexp_replace(
        message,
        '\[MEDIA:(?:image|video):chat-media/[A-Za-z0-9._/-]+\]',
        '[media removed]',
        'g'
      ),
      media_url = ''
  WHERE created_at < v_cutoff
    AND (
      message ~ '\[MEDIA:(?:image|video):chat-media/'
      OR COALESCE(media_url, '') LIKE '%chat-media/%'
    );
  GET DIAGNOSTICS v_messages = ROW_COUNT;

  INSERT INTO public.csw_audit_log (actor_id, action, entity, record_id, team_id)
  VALUES (auth.uid(), 'UPDATE', 'csw_chat_messages', 'media-cleanup:' || p_days || 'd', NULL);

  RETURN jsonb_build_object('messages', v_messages, 'paths', v_paths);
END;
$function$;

REVOKE ALL ON FUNCTION public.admin_cleanup_old_chat_media(integer) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_cleanup_old_chat_media(integer) TO authenticated;

-- An AD must be able to see and remove orphaned chat media even when its
-- channel was deleted and the normal membership helper no longer resolves it.
DROP POLICY IF EXISTS "AD views any private chat media" ON storage.objects;
CREATE POLICY "AD views any private chat media"
ON storage.objects FOR SELECT TO authenticated
USING (bucket_id = 'chat-media' AND public.is_csw_ad_user());

DROP POLICY IF EXISTS "AD deletes any private chat media" ON storage.objects;
CREATE POLICY "AD deletes any private chat media"
ON storage.objects FOR DELETE TO authenticated
USING (bucket_id = 'chat-media' AND public.is_csw_ad_user());
