-- ADs and coaches with full photo review access can publish family photos
-- directly instead of sending their own uploads through the review queue.

DROP POLICY IF EXISTS "Staff add approved family photos" ON public.csw_photo_submissions;
CREATE POLICY "Staff add approved family photos"
ON public.csw_photo_submissions FOR INSERT TO authenticated
WITH CHECK (
  status = 'approved'
  AND (public.is_csw_ad_user() OR public.can_manage_csw_team(team_id))
  AND public.csw_has_feature_access('photos_review', team_id) <> 'limited'
);

DROP TRIGGER IF EXISTS csw_notify_photo_submission ON public.csw_photo_submissions;
CREATE TRIGGER csw_notify_photo_submission
AFTER INSERT ON public.csw_photo_submissions
FOR EACH ROW
WHEN (NEW.status = 'pending')
EXECUTE FUNCTION public.csw_notify_photo_submission();

DROP POLICY IF EXISTS "Staff delete photo submission files" ON storage.objects;
CREATE POLICY "Staff delete photo submission files"
ON storage.objects FOR DELETE TO authenticated
USING (
  bucket_id = 'photo-submissions'
  AND (
    public.is_csw_ad_user()
    OR public.can_manage_csw_team((storage.foldername(name))[1])
  )
);

NOTIFY pgrst, 'reload schema';
