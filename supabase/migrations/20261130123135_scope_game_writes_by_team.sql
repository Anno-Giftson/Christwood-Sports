-- Reconstructed from the live Supabase migration history.
-- This migration predates the repository's local migration files.

drop policy if exists "ADs and Coaches can manage games" on public.csw_games;
drop policy if exists "Staff manage games" on public.csw_games;
create policy "Assigned staff manage games"
on public.csw_games
for all
to authenticated
using (public.can_manage_csw_team(team_id))
with check (public.can_manage_csw_team(team_id));
