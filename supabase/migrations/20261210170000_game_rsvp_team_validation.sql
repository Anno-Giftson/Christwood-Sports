-- Keep RSVP and game-day volunteer rows attached to the game's real team.
-- The family insert policy checks the student, not the team, so this trigger
-- prevents a parent from writing an unrelated team_id and notifying other staff.

CREATE OR REPLACE FUNCTION public.csw_validate_game_team_reference()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $function$
DECLARE
  v_team_id text;
BEGIN
  SELECT team_id INTO v_team_id FROM public.csw_games WHERE id = NEW.game_id;
  IF v_team_id IS NULL THEN
    RAISE EXCEPTION 'That contest was not found.' USING ERRCODE = 'P0001';
  END IF;
  NEW.team_id := v_team_id;
  RETURN NEW;
END;
$function$;

REVOKE ALL ON FUNCTION public.csw_validate_game_team_reference()
FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS csw_validate_game_rsvp_team ON public.csw_game_rsvps;
CREATE TRIGGER csw_validate_game_rsvp_team
BEFORE INSERT OR UPDATE OF game_id, team_id ON public.csw_game_rsvps
FOR EACH ROW EXECUTE FUNCTION public.csw_validate_game_team_reference();

DROP TRIGGER IF EXISTS csw_validate_game_volunteer_team ON public.csw_game_volunteers;
CREATE TRIGGER csw_validate_game_volunteer_team
BEFORE INSERT OR UPDATE OF game_id, team_id ON public.csw_game_volunteers
FOR EACH ROW EXECUTE FUNCTION public.csw_validate_game_team_reference();

NOTIFY pgrst, 'reload schema';
