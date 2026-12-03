CREATE TABLE IF NOT EXISTS public.csw_school_settings (
  id text PRIMARY KEY DEFAULT 'primary'
    CHECK (id = 'primary'),
  conference_name text NOT NULL DEFAULT 'Diamond State Conference'
    CHECK (char_length(conference_name) <= 120),
  division_name text NOT NULL DEFAULT 'Division I'
    CHECK (char_length(division_name) <= 80),
  updated_at timestamp with time zone NOT NULL DEFAULT now()
);

ALTER TABLE public.csw_school_settings ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.csw_school_settings FORCE ROW LEVEL SECURITY;

REVOKE ALL ON TABLE public.csw_school_settings FROM PUBLIC, anon, authenticated;
GRANT SELECT ON TABLE public.csw_school_settings TO anon, authenticated;
GRANT INSERT, UPDATE ON TABLE public.csw_school_settings TO authenticated;

DROP POLICY IF EXISTS "Public reads school settings" ON public.csw_school_settings;
CREATE POLICY "Public reads school settings"
ON public.csw_school_settings
FOR SELECT
TO anon, authenticated
USING (true);

DROP POLICY IF EXISTS "ADs manage school settings" ON public.csw_school_settings;
CREATE POLICY "ADs manage school settings"
ON public.csw_school_settings
FOR ALL
TO authenticated
USING (public.is_csw_ad_user())
WITH CHECK (public.is_csw_ad_user());

INSERT INTO public.csw_school_settings (id, conference_name, division_name)
VALUES ('primary', 'Diamond State Conference', 'Division I')
ON CONFLICT (id) DO NOTHING;

NOTIFY pgrst, 'reload schema';
