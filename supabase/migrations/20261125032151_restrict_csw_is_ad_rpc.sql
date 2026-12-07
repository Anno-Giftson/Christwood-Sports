-- Reconstructed from the live Supabase migration history.
-- This migration predates the repository's local migration files.

REVOKE ALL ON FUNCTION public.csw_is_ad() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.csw_is_ad() TO authenticated;
