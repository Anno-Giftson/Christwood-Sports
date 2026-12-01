DO $migration$
BEGIN
  IF NOT EXISTS (
    SELECT 1
    FROM public.csw_forces_state
    WHERE id = 'primary'
  ) THEN
    RAISE EXCEPTION 'Cannot seed programs: csw_forces_state primary row is missing';
  END IF;
END;
$migration$;

WITH defaults AS (
  SELECT value
  FROM pg_catalog.jsonb_array_elements(
    '[
      {"id":"fall-flag-g","name":"Girls Flag Football","season":"Fall","coach":"Coach TBD","record":"0-0","email":"","roster":[]},
      {"id":"fall-band","name":"Marching Band","season":"Fall","coach":"Coach TBD","record":"0-0","email":"","roster":[]},
      {"id":"fall-crew","name":"Fall Crew","season":"Fall","coach":"Coach TBD","record":"0-0","email":"","roster":[]},
      {"id":"win-dance","name":"Dance Team","season":"Winter","coach":"Coach TBD","record":"0-0","email":"","roster":[]},
      {"id":"win-wrest-g","name":"Girls Wrestling","season":"Winter","coach":"Coach TBD","record":"0-0","email":"","roster":[]},
      {"id":"spr-crew","name":"Spring Crew","season":"Spring","coach":"Coach TBD","record":"0-0","email":"","roster":[]}
    ]'::jsonb
  ) AS program(value)
),
existing AS (
  SELECT s.id, s.payload
  FROM public.csw_forces_state AS s
  WHERE s.id = 'primary'
),
missing AS (
  SELECT defaults.value
  FROM defaults
  CROSS JOIN existing
  WHERE NOT EXISTS (
    SELECT 1
    FROM pg_catalog.jsonb_array_elements(
      CASE
        WHEN pg_catalog.jsonb_typeof(existing.payload -> 'teams') = 'array'
          THEN existing.payload -> 'teams'
        ELSE '[]'::jsonb
      END
    ) AS team(value)
    WHERE team.value ->> 'id' = defaults.value ->> 'id'
  )
)
UPDATE public.csw_forces_state AS state_row
SET payload = pg_catalog.jsonb_set(
  pg_catalog.jsonb_set(
    state_row.payload,
    '{teams}',
    (
      CASE
        WHEN pg_catalog.jsonb_typeof(state_row.payload -> 'teams') = 'array'
          THEN state_row.payload -> 'teams'
        ELSE '[]'::jsonb
      END
      || COALESCE((
        SELECT pg_catalog.jsonb_agg(missing.value ORDER BY missing.value ->> 'id')
        FROM missing
      ), '[]'::jsonb)
    ),
    true
  ),
  '{lastUpdated}',
  pg_catalog.to_jsonb((extract(epoch FROM statement_timestamp()) * 1000)::bigint),
  true
)
WHERE state_row.id = 'primary'
  AND EXISTS (SELECT 1 FROM missing);

INSERT INTO public.csw_team_program_settings (team_id, classification, team_level)
VALUES
  ('fall-flag-g', 'Girls', 'Varsity'),
  ('win-wrest-g', 'Girls', 'Varsity')
ON CONFLICT (team_id) DO NOTHING;
