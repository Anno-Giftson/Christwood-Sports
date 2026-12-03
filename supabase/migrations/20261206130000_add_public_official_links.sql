-- Add the AD-managed Athletics Quick Links to the public projection. The
-- links live inside familyResources so the existing state sync can carry them
-- without a new table.

CREATE OR REPLACE FUNCTION public.csw_add_official_links(public_state jsonb)
RETURNS jsonb
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT pg_catalog.jsonb_set(
    COALESCE(public_state, '{}'::jsonb),
    '{familyResources,officialLinks}',
    COALESCE((
      SELECT pg_catalog.jsonb_agg(
        pg_catalog.jsonb_build_object(
          'label', pg_catalog.left(link.value ->> 'label', 120),
          'url', link.value ->> 'url'
        )
      )
      FROM public.csw_forces_state state
      CROSS JOIN LATERAL pg_catalog.jsonb_array_elements(
        CASE
          WHEN pg_catalog.jsonb_typeof(state.payload #> '{familyResources,officialLinks}') = 'array'
            THEN state.payload #> '{familyResources,officialLinks}'
          ELSE '[]'::jsonb
        END
      ) AS link(value)
      WHERE state.id = 'primary'
        AND COALESCE(link.value ->> 'label', '') <> ''
        AND COALESCE(link.value ->> 'url', '') LIKE 'https://%'
        AND length(link.value ->> 'url') <= 2048
    ), '[]'::jsonb),
    true
  );
$$;

REVOKE ALL ON FUNCTION public.csw_add_official_links(jsonb) FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION public.get_public_forces_state()
RETURNS jsonb
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT public.csw_add_official_links(
    public.csw_add_announcement_pins(
      public.csw_strip_rosters_from_public_state(
        public.get_public_forces_state_with_rosters()
      )
    )
  );
$$;

NOTIFY pgrst, 'reload schema';
