CREATE TABLE public.csw_team_program_settings (
  team_id text PRIMARY KEY,
  classification text NOT NULL DEFAULT ''
    CHECK (classification IN ('', 'Boys', 'Girls', 'Co-ed', 'Unified', 'Open', 'Other')),
  team_level text NOT NULL DEFAULT ''
    CHECK (char_length(team_level) <= 80),
  practice_locations text NOT NULL DEFAULT ''
    CHECK (char_length(practice_locations) <= 2000),
  tryout_details text NOT NULL DEFAULT ''
    CHECK (char_length(tryout_details) <= 4000),
  resource_links text NOT NULL DEFAULT ''
    CHECK (char_length(resource_links) <= 4000),
  updated_at timestamp with time zone NOT NULL DEFAULT now()
);

ALTER TABLE public.csw_team_program_settings ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.csw_team_program_settings FORCE ROW LEVEL SECURITY;

REVOKE ALL ON TABLE public.csw_team_program_settings
FROM PUBLIC, anon, authenticated;
GRANT SELECT ON TABLE public.csw_team_program_settings TO anon, authenticated;
GRANT INSERT, UPDATE, DELETE ON TABLE public.csw_team_program_settings TO authenticated;

CREATE POLICY "Public reads program information"
ON public.csw_team_program_settings
FOR SELECT
TO anon, authenticated
USING (true);

CREATE POLICY "Assigned staff manage program information"
ON public.csw_team_program_settings
FOR ALL
TO authenticated
USING (public.can_manage_staff_student_notes(team_id))
WITH CHECK (public.can_manage_staff_student_notes(team_id));
