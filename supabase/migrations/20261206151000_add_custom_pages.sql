CREATE TABLE IF NOT EXISTS public.csw_custom_pages (
  id text PRIMARY KEY,
  slug text NOT NULL UNIQUE
    CHECK (slug ~ '^[a-z0-9]+(?:-[a-z0-9]+)*$' AND char_length(slug) <= 80),
  title text NOT NULL
    CHECK (char_length(title) BETWEEN 1 AND 120),
  summary text NOT NULL DEFAULT ''
    CHECK (char_length(summary) <= 300),
  nav_label text NOT NULL DEFAULT ''
    CHECK (char_length(nav_label) <= 40),
  status text NOT NULL DEFAULT 'draft'
    CHECK (status IN ('draft', 'published')),
  blocks jsonb NOT NULL DEFAULT '[]'::jsonb
    CHECK (jsonb_typeof(blocks) = 'array' AND pg_column_size(blocks) <= 200000),
  sort_order integer NOT NULL DEFAULT 0,
  created_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  created_at timestamp with time zone NOT NULL DEFAULT now(),
  updated_at timestamp with time zone NOT NULL DEFAULT now()
);

ALTER TABLE public.csw_custom_pages ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.csw_custom_pages FORCE ROW LEVEL SECURITY;

REVOKE ALL ON TABLE public.csw_custom_pages FROM PUBLIC, anon, authenticated;
GRANT SELECT ON TABLE public.csw_custom_pages TO anon, authenticated;
GRANT INSERT, UPDATE, DELETE ON TABLE public.csw_custom_pages TO authenticated;

DROP POLICY IF EXISTS "Public reads published custom pages" ON public.csw_custom_pages;
CREATE POLICY "Public reads published custom pages"
ON public.csw_custom_pages
FOR SELECT
TO anon, authenticated
USING (status = 'published');

DROP POLICY IF EXISTS "ADs read all custom pages" ON public.csw_custom_pages;
CREATE POLICY "ADs read all custom pages"
ON public.csw_custom_pages
FOR SELECT
TO authenticated
USING (public.is_csw_ad_user());

DROP POLICY IF EXISTS "ADs manage custom pages" ON public.csw_custom_pages;
CREATE POLICY "ADs manage custom pages"
ON public.csw_custom_pages
FOR ALL
TO authenticated
USING (public.is_csw_ad_user())
WITH CHECK (public.is_csw_ad_user());

CREATE TABLE IF NOT EXISTS public.csw_custom_page_submissions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  page_id text NOT NULL REFERENCES public.csw_custom_pages(id) ON DELETE CASCADE,
  block_id text NOT NULL
    CHECK (char_length(block_id) <= 100),
  payload jsonb NOT NULL
    CHECK (jsonb_typeof(payload) = 'object' AND pg_column_size(payload) <= 20000),
  created_at timestamp with time zone NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_csw_custom_page_submissions_page_created
ON public.csw_custom_page_submissions (page_id, created_at DESC);

ALTER TABLE public.csw_custom_page_submissions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.csw_custom_page_submissions FORCE ROW LEVEL SECURITY;

REVOKE ALL ON TABLE public.csw_custom_page_submissions FROM PUBLIC, anon, authenticated;
GRANT INSERT ON TABLE public.csw_custom_page_submissions TO anon, authenticated;
GRANT SELECT, DELETE ON TABLE public.csw_custom_page_submissions TO authenticated;

DROP POLICY IF EXISTS "Visitors submit published page forms" ON public.csw_custom_page_submissions;
CREATE POLICY "Visitors submit published page forms"
ON public.csw_custom_page_submissions
FOR INSERT
TO anon, authenticated
WITH CHECK (
  EXISTS (
    SELECT 1
    FROM public.csw_custom_pages
    WHERE id = page_id AND status = 'published'
  )
);

DROP POLICY IF EXISTS "ADs read page form submissions" ON public.csw_custom_page_submissions;
CREATE POLICY "ADs read page form submissions"
ON public.csw_custom_page_submissions
FOR SELECT
TO authenticated
USING (public.is_csw_ad_user());

DROP POLICY IF EXISTS "ADs delete page form submissions" ON public.csw_custom_page_submissions;
CREATE POLICY "ADs delete page form submissions"
ON public.csw_custom_page_submissions
FOR DELETE
TO authenticated
USING (public.is_csw_ad_user());

INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES (
  'page-media',
  'page-media',
  true,
  5242880,
  ARRAY['image/jpeg', 'image/png', 'image/webp', 'image/gif']
)
ON CONFLICT (id) DO UPDATE SET
  public = EXCLUDED.public,
  file_size_limit = EXCLUDED.file_size_limit,
  allowed_mime_types = EXCLUDED.allowed_mime_types;

DROP POLICY IF EXISTS "Public reads page media" ON storage.objects;
CREATE POLICY "Public reads page media"
ON storage.objects
FOR SELECT
TO anon, authenticated
USING (bucket_id = 'page-media');

DROP POLICY IF EXISTS "ADs manage page media" ON storage.objects;
CREATE POLICY "ADs manage page media"
ON storage.objects
FOR ALL
TO authenticated
USING (bucket_id = 'page-media' AND public.is_csw_ad_user())
WITH CHECK (bucket_id = 'page-media' AND public.is_csw_ad_user());

NOTIFY pgrst, 'reload schema';
