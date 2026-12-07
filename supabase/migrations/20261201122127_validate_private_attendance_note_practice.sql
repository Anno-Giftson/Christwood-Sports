CREATE OR REPLACE FUNCTION public.validate_private_attendance_note_practice()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  practices_json jsonb;
BEGIN
  SELECT CASE
    WHEN pg_catalog.jsonb_typeof(payload->'practices') = 'array' THEN payload->'practices'
    ELSE '[]'::jsonb
  END
  INTO practices_json
  FROM public.csw_forces_state
  WHERE id = 'primary';

  IF NOT EXISTS (
    SELECT 1
    FROM pg_catalog.jsonb_array_elements(coalesce(practices_json, '[]'::jsonb)) AS practice(value)
    WHERE practice.value->>'id' = NEW.practice_id
      AND practice.value->>'teamId' = NEW.team_id
  ) THEN
    RAISE EXCEPTION 'Attendance note must match an existing practice and sport'
      USING ERRCODE = '23503';
  END IF;

  RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION public.validate_private_attendance_note_practice() FROM PUBLIC, anon, authenticated;

CREATE TRIGGER validate_private_attendance_note_practice
BEFORE INSERT OR UPDATE OF practice_id, team_id
ON public.csw_coach_attendance_notes
FOR EACH ROW
EXECUTE FUNCTION public.validate_private_attendance_note_practice();
