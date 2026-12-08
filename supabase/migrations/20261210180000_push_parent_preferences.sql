-- Parent accounts live in csw_parent_profiles, so the push preference filter
-- must resolve both profile tables before applying per-user preferences.

CREATE OR REPLACE FUNCTION public.csw_filter_push_emails(p_emails text[], p_kind text)
RETURNS text[]
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $function$
  SELECT COALESCE(pg_catalog.array_agg(DISTINCT pg_catalog.lower(recipient.email)), ARRAY[]::text[])
  FROM (
    SELECT profile.email, profile.id AS user_id
    FROM public.csw_profiles AS profile
    UNION ALL
    SELECT parent.email, parent.id AS user_id
    FROM public.csw_parent_profiles AS parent
  ) AS recipient
  WHERE pg_catalog.lower(recipient.email) = ANY(COALESCE(p_emails, ARRAY[]::text[]))
    AND public.csw_notification_enabled(recipient.user_id, p_kind);
$function$;

REVOKE ALL ON FUNCTION public.csw_filter_push_emails(text[], text)
FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.csw_filter_push_emails(text[], text) TO service_role;

NOTIFY pgrst, 'reload schema';
