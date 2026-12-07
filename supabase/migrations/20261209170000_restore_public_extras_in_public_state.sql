-- Keep the public projection composed of every published extra. Later
-- migrations replaced get_public_forces_state without carrying the honors and
-- ticket/booster/spirit-wear links forward, so restore the full chain.

CREATE OR REPLACE FUNCTION public.csw_add_public_extras(p_payload jsonb)
RETURNS jsonb
LANGUAGE sql
STABLE
SET search_path = ''
AS $function$
  SELECT CASE
    WHEN pg_catalog.jsonb_typeof(p_payload) <> 'object' THEN p_payload
    ELSE p_payload || pg_catalog.jsonb_build_object(
      'honors', COALESCE((
        SELECT pg_catalog.jsonb_agg(
          pg_catalog.jsonb_build_object(
            'id', honor.value -> 'id',
            'teamId', honor.value -> 'teamId',
            'type', honor.value -> 'type',
            'title', honor.value -> 'title',
            'athlete', honor.value -> 'athlete',
            'year', honor.value -> 'year',
            'detail', honor.value -> 'detail'
          )
        )
        FROM public.csw_forces_state AS state_row
        CROSS JOIN LATERAL pg_catalog.jsonb_array_elements(
          CASE
            WHEN pg_catalog.jsonb_typeof(state_row.payload -> 'honors') = 'array'
              THEN state_row.payload -> 'honors'
            ELSE '[]'::jsonb
          END
        ) AS honor(value)
        WHERE state_row.id = 'primary'
          AND pg_catalog.jsonb_typeof(honor.value) = 'object'
      ), '[]'::jsonb),
      'familyResources', COALESCE(
        CASE WHEN pg_catalog.jsonb_typeof(p_payload -> 'familyResources') = 'object'
          THEN p_payload -> 'familyResources' END,
        '{}'::jsonb
      ) || COALESCE((
        SELECT pg_catalog.jsonb_strip_nulls(pg_catalog.jsonb_build_object(
          'ticketsUrl', state_row.payload #> '{familyResources,ticketsUrl}',
          'boosterUrl', state_row.payload #> '{familyResources,boosterUrl}',
          'spiritWearUrl', state_row.payload #> '{familyResources,spiritWearUrl}'
        ))
        FROM public.csw_forces_state AS state_row
        WHERE state_row.id = 'primary'
      ), '{}'::jsonb)
    )
  END;
$function$;

REVOKE ALL ON FUNCTION public.csw_add_public_extras(jsonb) FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION public.csw_add_announcement_pins(p_payload jsonb)
RETURNS jsonb
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $function$
  SELECT CASE
    WHEN pg_catalog.jsonb_typeof(p_payload) <> 'object' THEN p_payload
    ELSE p_payload || pg_catalog.jsonb_build_object(
      'announcements', COALESCE((
        SELECT pg_catalog.jsonb_agg(
          announcement.value || pg_catalog.jsonb_build_object(
            'pinned', COALESCE((
              SELECT source.value -> 'pinned'
              FROM public.csw_forces_state AS state_row
              CROSS JOIN LATERAL pg_catalog.jsonb_array_elements(
                CASE
                  WHEN pg_catalog.jsonb_typeof(state_row.payload -> 'announcements') = 'array'
                    THEN state_row.payload -> 'announcements'
                  ELSE '[]'::jsonb
                END
              ) AS source(value)
              WHERE state_row.id = 'primary'
                AND source.value ->> 'id' = announcement.value ->> 'id'
              LIMIT 1
            ), 'false'::jsonb)
          )
          ORDER BY announcement.position
        )
        FROM pg_catalog.jsonb_array_elements(
          CASE
            WHEN pg_catalog.jsonb_typeof(p_payload -> 'announcements') = 'array'
              THEN p_payload -> 'announcements'
            ELSE '[]'::jsonb
          END
        ) WITH ORDINALITY AS announcement(value, position)
      ), '[]'::jsonb)
    )
  END;
$function$;

REVOKE ALL ON FUNCTION public.csw_add_announcement_pins(jsonb)
FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION public.get_public_forces_state()
RETURNS jsonb
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $function$
  SELECT public.csw_add_form_limits(
    public.csw_add_official_links(
      public.csw_add_public_extras(
        public.csw_add_announcement_pins(
          public.csw_strip_rosters_from_public_state(
            public.get_public_forces_state_with_rosters()
          )
        )
      )
    )
  );
$function$;

REVOKE ALL ON FUNCTION public.get_public_forces_state()
FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.get_public_forces_state() TO anon, authenticated;

NOTIFY pgrst, 'reload schema';
