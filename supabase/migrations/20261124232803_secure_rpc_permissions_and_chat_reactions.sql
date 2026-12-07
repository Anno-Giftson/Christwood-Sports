-- Reconstructed from the live Supabase migration history.
-- This migration predates the repository's local migration files.

ALTER FUNCTION public.admin_delete_user(uuid) SET search_path = public, auth, pg_temp;
ALTER FUNCTION public.admin_relink_student(text, text, text) SET search_path = public, auth, pg_temp;
ALTER FUNCTION public.admin_reset_mfa(uuid) SET search_path = public, auth, pg_temp;
ALTER FUNCTION public.claim_ad_role(text, text) SET search_path = public, auth, pg_temp;
ALTER FUNCTION public.can_manage_team(uuid, text) SET search_path = public, auth, pg_temp;
ALTER FUNCTION public.coaches_team(uuid, text) SET search_path = public, auth, pg_temp;
ALTER FUNCTION public.csw_is_ad() SET search_path = public, auth, pg_temp;
ALTER FUNCTION public.handle_new_user() SET search_path = public, auth, pg_temp;
ALTER FUNCTION public.has_role(uuid, public.app_role) SET search_path = public, auth, pg_temp;
ALTER FUNCTION public.is_csw_ad() SET search_path = public, auth, pg_temp;
ALTER FUNCTION public.is_csw_staff() SET search_path = public, auth, pg_temp;
ALTER FUNCTION public.verify_ad_key(text) SET search_path = public, auth, pg_temp;

REVOKE EXECUTE ON FUNCTION public.admin_delete_user(uuid) FROM PUBLIC, anon;
REVOKE EXECUTE ON FUNCTION public.admin_relink_student(text, text, text) FROM PUBLIC, anon;
REVOKE EXECUTE ON FUNCTION public.admin_reset_mfa(uuid) FROM PUBLIC, anon;
REVOKE EXECUTE ON FUNCTION public.claim_ad_role(text, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_delete_user(uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.admin_relink_student(text, text, text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.admin_reset_mfa(uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.claim_ad_role(text, text) TO authenticated;

REVOKE EXECUTE ON FUNCTION public.can_manage_team(uuid, text) FROM PUBLIC, anon;
REVOKE EXECUTE ON FUNCTION public.coaches_team(uuid, text) FROM PUBLIC, anon;
REVOKE EXECUTE ON FUNCTION public.has_role(uuid, public.app_role) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.can_manage_team(uuid, text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.coaches_team(uuid, text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.has_role(uuid, public.app_role) TO authenticated;

REVOKE EXECUTE ON FUNCTION public.is_csw_ad() FROM PUBLIC, anon;
REVOKE EXECUTE ON FUNCTION public.is_csw_staff() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.is_csw_ad() TO authenticated;
GRANT EXECUTE ON FUNCTION public.is_csw_staff() TO authenticated;

REVOKE EXECUTE ON FUNCTION public.verify_ad_key(text) FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.handle_new_user() FROM PUBLIC, anon, authenticated;

DROP POLICY IF EXISTS "Team members can add reactions" ON public.csw_chat_reactions;
CREATE POLICY "Team members can add reactions"
ON public.csw_chat_reactions
FOR INSERT TO authenticated
WITH CHECK (
  EXISTS (
    SELECT 1
    FROM public.csw_chat_messages m
    WHERE m.id::text = csw_chat_reactions.message_id
      AND csw_chat_reactions.channel_id IS NOT DISTINCT FROM m.channel_id
      AND (
        public.is_csw_ad()
        OR EXISTS (
          SELECT 1
          FROM public.csw_profiles p
          WHERE p.id = auth.uid()
            AND p.team_id = m.team_id
        )
      )
  )
  AND lower(csw_chat_reactions.user_email) = lower(coalesce(auth.jwt()->>'email', ''))
  AND csw_chat_reactions.user_name = (
    SELECT p.full_name FROM public.csw_profiles p WHERE p.id = auth.uid()
  )
  AND csw_chat_reactions.emoji = ANY (ARRAY['👍', '❤️', '😂', '🔥', '👏', '😮']::text[])
);
