-- Reconstructed from the live Supabase migration history.
-- This migration predates the repository's local migration files.

revoke execute on function public.handle_new_user() from public, anon, authenticated;
revoke execute on function public.has_role(uuid, public.app_role) from public, anon;
revoke execute on function public.coaches_team(uuid, text) from public, anon;
revoke execute on function public.can_manage_team(uuid, text) from public, anon;
grant execute on function public.has_role(uuid, public.app_role) to authenticated;
grant execute on function public.coaches_team(uuid, text) to authenticated;
grant execute on function public.can_manage_team(uuid, text) to authenticated;
revoke execute on function public.verify_ad_key(text) from public;
grant execute on function public.verify_ad_key(text) to anon, authenticated;
