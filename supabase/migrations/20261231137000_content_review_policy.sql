-- Coaches may draft and submit content for review, but only an AD may publish.
DROP POLICY IF EXISTS "Staff create content versions" ON public.csw_content_versions;
CREATE POLICY "Staff create content versions"
ON public.csw_content_versions FOR INSERT TO authenticated
WITH CHECK (
  created_by = (SELECT auth.uid())
  AND (
    public.is_csw_ad_user()
    OR (
      status IN ('draft', 'review')
      AND EXISTS (
        SELECT 1 FROM public.csw_profiles AS profile
        WHERE profile.id = auth.uid()
          AND profile.role IN ('COACH', 'SUPERVISOR', 'NURSE')
      )
    )
  )
);

DROP POLICY IF EXISTS "Staff update own content versions" ON public.csw_content_versions;
CREATE POLICY "Staff update own content versions"
ON public.csw_content_versions FOR UPDATE TO authenticated
USING (public.is_csw_ad_user() OR created_by = (SELECT auth.uid()))
WITH CHECK (
  public.is_csw_ad_user()
  OR (created_by = (SELECT auth.uid()) AND status IN ('draft', 'review'))
);

NOTIFY pgrst, 'reload schema';
