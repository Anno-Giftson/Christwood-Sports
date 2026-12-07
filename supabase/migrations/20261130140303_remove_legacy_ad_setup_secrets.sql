-- Reconstructed from the live Supabase migration history.
-- This migration predates the repository's local migration files.

begin;
delete from public.csw_app_secrets;
delete from public.app_private_settings;
revoke all on table public.csw_app_secrets from anon, authenticated;
revoke all on table public.app_private_settings from anon, authenticated;
commit;
