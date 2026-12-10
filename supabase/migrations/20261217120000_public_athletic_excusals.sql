-- Public athletic excusal details for the portal's Athletic Excusals page.
-- Only schedule-level fields are exposed; student names stay private.

CREATE OR REPLACE FUNCTION public.get_csw_public_excusals()
RETURNS TABLE(
  team_id text,
  team_name text,
  excusal_date text,
  dismissal_time text,
  reason text
)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $function$
  SELECT e.team_id,
         e.team_name,
         e.date,
         e.time,
         e.reason
  FROM public.csw_excusals e
  ORDER BY e.date, e.time;
$function$;

REVOKE ALL ON FUNCTION public.get_csw_public_excusals() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.get_csw_public_excusals() TO anon, authenticated;

NOTIFY pgrst, 'reload schema';
