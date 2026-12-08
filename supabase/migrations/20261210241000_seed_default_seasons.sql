-- Give existing deployments the three default seasons immediately. ADs can
-- rename them or add more from the Programs & Rosters tab.

UPDATE public.csw_forces_state
SET payload = payload || pg_catalog.jsonb_build_object(
  'seasons',
  '[
    {"id":"season-1","name":"Fall","order":0},
    {"id":"season-2","name":"Winter","order":1},
    {"id":"season-3","name":"Spring","order":2}
  ]'::jsonb
)
WHERE id = 'primary'
  AND NOT (payload ? 'seasons');

NOTIFY pgrst, 'reload schema';
