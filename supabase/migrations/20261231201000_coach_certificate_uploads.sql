-- Coach certification files
--
-- Certificate numbers are optional (an empty string means "not recorded").
-- The uploaded file is stored in a private bucket so only ADs and the staff
-- member whose folder it belongs to can read it.

ALTER TABLE public.csw_staff_certifications
  ADD COLUMN IF NOT EXISTS certificate_path text NOT NULL DEFAULT ''
    CHECK (char_length(certificate_path) <= 2000),
  ADD COLUMN IF NOT EXISTS certificate_file_name text NOT NULL DEFAULT ''
    CHECK (char_length(certificate_file_name) <= 255),
  ADD COLUMN IF NOT EXISTS certificate_mime text NOT NULL DEFAULT ''
    CHECK (char_length(certificate_mime) <= 120);

INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES (
  'coach-certificates',
  'coach-certificates',
  false,
  10485760,
  ARRAY['application/pdf', 'image/jpeg', 'image/png', 'image/webp']
)
ON CONFLICT (id) DO UPDATE
SET public = excluded.public,
    file_size_limit = excluded.file_size_limit,
    allowed_mime_types = excluded.allowed_mime_types;

DROP POLICY IF EXISTS "ADs manage coach certificates" ON storage.objects;
CREATE POLICY "ADs manage coach certificates"
ON storage.objects FOR ALL TO authenticated
USING (bucket_id = 'coach-certificates' AND public.is_csw_ad_user())
WITH CHECK (bucket_id = 'coach-certificates' AND public.is_csw_ad_user());

DROP POLICY IF EXISTS "Staff read own coach certificates" ON storage.objects;
CREATE POLICY "Staff read own coach certificates"
ON storage.objects FOR SELECT TO authenticated
USING (
  bucket_id = 'coach-certificates'
  AND (
    public.is_csw_ad_user()
    OR (storage.foldername(name))[1] = auth.uid()::text
  )
);
