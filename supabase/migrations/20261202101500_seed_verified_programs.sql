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
      {"id":"fall-fb-b","name":"Boys Football","season":"Fall","coach":"Coach TBD","record":"0-0","email":"askus@christwood.edu.in","roster":[]},
      {"id":"fall-fb-g","name":"Girls Football","season":"Fall","coach":"Coach TBD","record":"0-0","email":"askus@christwood.edu.in","roster":[]},
      {"id":"win-bball-b","name":"Boys Basketball","season":"Winter","coach":"Coach TBD","record":"0-0","email":"askus@christwood.edu.in","roster":[]},
      {"id":"win-bball-g","name":"Girls Basketball","season":"Winter","coach":"Coach TBD","record":"0-0","email":"askus@christwood.edu.in","roster":[]},
      {"id":"win-vb-b","name":"Boys Volleyball","season":"Winter","coach":"Coach TBD","record":"0-0","email":"askus@christwood.edu.in","roster":[]},
      {"id":"win-vb-g","name":"Girls Volleyball","season":"Winter","coach":"Coach TBD","record":"0-0","email":"askus@christwood.edu.in","roster":[]},
      {"id":"win-arch-b","name":"Boys Archery","season":"Winter","coach":"Coach TBD","record":"0-0","email":"askus@christwood.edu.in","roster":[]},
      {"id":"win-arch-g","name":"Girls Archery","season":"Winter","coach":"Coach TBD","record":"0-0","email":"askus@christwood.edu.in","roster":[]},
      {"id":"spr-ath-b","name":"Boys Athletics","season":"Spring","coach":"Coach TBD","record":"0-0","email":"askus@christwood.edu.in","roster":[]},
      {"id":"spr-ath-g","name":"Girls Athletics","season":"Spring","coach":"Coach TBD","record":"0-0","email":"askus@christwood.edu.in","roster":[]}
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
  ('fall-fb-b', 'Boys', 'Senior School'),
  ('fall-fb-g', 'Girls', 'Senior School'),
  ('win-bball-b', 'Boys', 'Senior School'),
  ('win-bball-g', 'Girls', 'Senior School'),
  ('win-vb-b', 'Boys', 'Senior School'),
  ('win-vb-g', 'Girls', 'Senior School'),
  ('win-arch-b', 'Boys', 'Senior School'),
  ('win-arch-g', 'Girls', 'Senior School'),
  ('spr-ath-b', 'Boys', 'Senior School'),
  ('spr-ath-g', 'Girls', 'Senior School')
ON CONFLICT (team_id) DO NOTHING;
