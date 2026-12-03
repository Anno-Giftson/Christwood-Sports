-- Team channels are synthesized from the team list, so they have no row in
-- csw_chat_channels. Store their settings separately so assigned coaches can
-- save changes without needing AD-only access to the shared state table.

CREATE TABLE IF NOT EXISTS public.csw_chat_channel_settings (
  channel_id text PRIMARY KEY,
  team_id text,
  permission text NOT NULL DEFAULT 'ALL'
    CHECK (permission IN ('ALL', 'STAFF_ONLY', 'AD_ONLY')),
  description text NOT NULL DEFAULT ''
    CHECK (char_length(description) <= 200),
  allow_reactions boolean NOT NULL DEFAULT true,
  allow_attachments boolean NOT NULL DEFAULT true,
  delete_permission text NOT NULL DEFAULT 'AUTHOR_OR_AD'
    CHECK (delete_permission IN ('AUTHOR_OR_AD', 'STAFF', 'AD')),
  updated_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  updated_at timestamp with time zone NOT NULL DEFAULT now()
);

ALTER TABLE public.csw_chat_channel_settings ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Channel members read chat settings" ON public.csw_chat_channel_settings;
CREATE POLICY "Channel members read chat settings"
ON public.csw_chat_channel_settings
FOR SELECT
TO authenticated
USING (public.can_access_csw_chat_channel(channel_id, team_id));

DROP POLICY IF EXISTS "Channel managers insert chat settings" ON public.csw_chat_channel_settings;
CREATE POLICY "Channel managers insert chat settings"
ON public.csw_chat_channel_settings
FOR INSERT
TO authenticated
WITH CHECK (public.is_csw_ad_user() OR public.can_manage_csw_team(team_id));

DROP POLICY IF EXISTS "Channel managers update chat settings" ON public.csw_chat_channel_settings;
CREATE POLICY "Channel managers update chat settings"
ON public.csw_chat_channel_settings
FOR UPDATE
TO authenticated
USING (public.is_csw_ad_user() OR public.can_manage_csw_team(team_id))
WITH CHECK (public.is_csw_ad_user() OR public.can_manage_csw_team(team_id));

NOTIFY pgrst, 'reload schema';
