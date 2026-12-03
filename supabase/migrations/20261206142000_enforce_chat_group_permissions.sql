-- Keep the database rules in step with the group settings UI: AD-only
-- channels reject coach messages, and coaches can delete any message only
-- when the channel's delete policy is set to STAFF.

CREATE OR REPLACE FUNCTION public.can_send_csw_chat_channel(
  _channel_id text,
  _team_id text DEFAULT NULL
)
RETURNS boolean
LANGUAGE plpgsql
STABLE SECURITY DEFINER
SET search_path TO 'public', 'auth', 'pg_temp'
AS $function$
DECLARE
  v_role text;
  v_permission text;
BEGIN
  IF NOT public.can_access_csw_chat_channel(_channel_id, _team_id) THEN
    RETURN false;
  END IF;

  SELECT p.role INTO v_role
  FROM public.csw_profiles p
  WHERE p.id = auth.uid();

  IF v_role = 'AD' THEN
    RETURN true;
  END IF;

  IF _channel_id LIKE 'team:%' THEN
    SELECT s.permission INTO v_permission
    FROM public.csw_chat_channel_settings s
    WHERE s.channel_id = _channel_id;

    IF v_permission IS NULL THEN
      SELECT st.payload -> 'teamChatPermissions' ->> _channel_id INTO v_permission
      FROM public.csw_forces_state st
      WHERE st.id = 'primary';
    END IF;
  ELSE
    SELECT c.permission INTO v_permission
    FROM public.csw_chat_channels c
    WHERE c.id = _channel_id;
  END IF;

  v_permission := COALESCE(v_permission, 'ALL');
  IF v_role = 'COACH' THEN
    RETURN v_permission IN ('ALL', 'STAFF_ONLY');
  END IF;
  RETURN v_permission = 'ALL';
END;
$function$;

CREATE OR REPLACE FUNCTION public.can_delete_csw_chat_message(
  _channel_id text,
  _team_id text,
  _sender_id uuid
)
RETURNS boolean
LANGUAGE sql
STABLE SECURITY DEFINER
SET search_path TO 'public', 'auth', 'pg_temp'
AS $function$
  SELECT auth.uid() IS NOT NULL
    AND public.can_access_csw_chat_channel(_channel_id, _team_id)
    AND (
      public.is_csw_ad_user()
      OR CASE COALESCE(
        (SELECT s.delete_permission FROM public.csw_chat_channel_settings s WHERE s.channel_id = _channel_id),
        (SELECT c.delete_permission FROM public.csw_chat_channels c WHERE c.id = _channel_id),
        (SELECT st.payload -> 'teamChatSettings' -> _channel_id ->> 'deletePermission'
         FROM public.csw_forces_state st WHERE st.id = 'primary'),
        'AUTHOR_OR_AD'
      )
        WHEN 'AD' THEN false
        WHEN 'STAFF' THEN _sender_id = auth.uid() OR public.can_manage_csw_team(_team_id)
        ELSE _sender_id = auth.uid()
      END
    );
$function$;

DROP POLICY IF EXISTS "Authorized sender or AD deletes chat" ON public.csw_chat_messages;
DROP POLICY IF EXISTS "Authorized message managers delete chat" ON public.csw_chat_messages;
CREATE POLICY "Authorized message managers delete chat"
ON public.csw_chat_messages
FOR DELETE
TO authenticated
USING (public.can_delete_csw_chat_message(channel_id, team_id, sender_id));

NOTIFY pgrst, 'reload schema';
