-- The browser uploads to <team>/<date>/<file>. The previous policy required
-- three folder segments, so every public photo submission failed RLS before
-- the file could be stored.

DROP POLICY IF EXISTS "Visitors upload photo submissions" ON storage.objects;
CREATE POLICY "Visitors upload photo submissions"
ON storage.objects FOR INSERT TO anon, authenticated
WITH CHECK (
  bucket_id = 'photo-submissions'
  AND pg_catalog.array_length(storage.foldername(name), 1) >= 2
);

NOTIFY pgrst, 'reload schema';
