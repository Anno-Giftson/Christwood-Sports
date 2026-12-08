-- Publish the ordered season list alongside the public schedule data so
-- anonymous visitors see custom season names in the same order ADs set them.

CREATE OR REPLACE FUNCTION public.csw_add_seasons(p_payload jsonb)
RETURNS jsonb
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $function$
  SELECT CASE
    WHEN pg_catalog.jsonb_typeof(p_payload) <> 'object' THEN p_payload
    ELSE p_payload || pg_catalog.jsonb_build_object(
      'seasons', COALESCE((
        SELECT pg_catalog.jsonb_agg(
          pg_catalog.jsonb_build_object(
            'id', LEFT(COALESCE(NULLIF(pg_catalog.btrim(season.value ->> 'id'), ''), 'season-' || season.position::text), 120),
            'name', LEFT(pg_catalog.btrim(season.value ->> 'name'), 80),
            'order', CASE
              WHEN (season.value ->> 'order') ~ '^[0-9]+$' THEN (season.value ->> 'order')::integer
              ELSE 0
            END
          )
          ORDER BY
            CASE
              WHEN (season.value ->> 'order') ~ '^[0-9]+$' THEN (season.value ->> 'order')::integer
              ELSE 0
            END,
            pg_catalog.btrim(season.value ->> 'name')
        )
        FROM public.csw_forces_state AS state_row
        CROSS JOIN LATERAL pg_catalog.jsonb_array_elements(
          CASE
            WHEN pg_catalog.jsonb_typeof(state_row.payload -> 'seasons') = 'array'
              THEN state_row.payload -> 'seasons'
            ELSE '[]'::jsonb
          END
        ) WITH ORDINALITY AS season(value, position)
        WHERE state_row.id = 'primary'
          AND pg_catalog.jsonb_typeof(season.value) = 'object'
          AND NULLIF(pg_catalog.btrim(season.value ->> 'name'), '') IS NOT NULL
      ), '[]'::jsonb)
    )
  END;
$function$;

REVOKE ALL ON FUNCTION public.csw_add_seasons(jsonb) FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION public.get_public_forces_state()
RETURNS jsonb
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $function$
  SELECT public.csw_add_seasons(
    public.csw_add_form_limits(
      public.csw_add_official_links(
        public.csw_add_public_extras(
          public.csw_add_announcement_pins(
            public.get_public_forces_state_with_rosters()
          )
        )
      )
    )
  );
$function$;

REVOKE ALL ON FUNCTION public.get_public_forces_state()
FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.get_public_forces_state()
TO anon, authenticated;

NOTIFY pgrst, 'reload schema';
