-- Reconstructed from the live Supabase migration history.
-- This migration predates the repository's local migration files.

DROP POLICY IF EXISTS "Channel creators and managers update" ON public.csw_chat_channels;
CREATE POLICY "Channel creators and managers update" ON public.csw_chat_channels
  FOR UPDATE TO authenticated
  USING (created_by = auth.uid() OR public.can_manage_csw_team(team_id))
  WITH CHECK (
    (created_by = auth.uid() AND lower(COALESCE(created_by_email, '')) = lower(COALESCE(auth.jwt() ->> 'email', '')))
    OR public.can_manage_csw_team(team_id)
  );

DROP POLICY IF EXISTS "Authorized members view private chat media" ON storage.objects;
DROP POLICY IF EXISTS "Authorized members upload private chat media" ON storage.objects;
DROP POLICY IF EXISTS "Owner or AD deletes private chat media" ON storage.objects;
CREATE POLICY "Authorized members view private chat media" ON storage.objects
  FOR SELECT TO authenticated
  USING (
    bucket_id = 'chat-media'
    AND cardinality(storage.foldername(name)) >= 2
    AND public.can_access_csw_chat_media_channel((storage.foldername(name))[1])
  );
CREATE POLICY "Authorized members upload private chat media" ON storage.objects
  FOR INSERT TO authenticated
  WITH CHECK (
    bucket_id = 'chat-media'
    AND cardinality(storage.foldername(name)) >= 2
    AND (storage.foldername(name))[2] = auth.uid()::text
    AND public.can_send_csw_chat_media_channel((storage.foldername(name))[1])
  );
CREATE POLICY "Owner or AD deletes private chat media" ON storage.objects
  FOR DELETE TO authenticated
  USING (
    bucket_id = 'chat-media'
    AND cardinality(storage.foldername(name)) >= 2
    AND ((storage.foldername(name))[2] = auth.uid()::text OR public.is_csw_ad_user())
    AND public.can_access_csw_chat_media_channel((storage.foldername(name))[1])
  );
