-- Reconstructed from the live Supabase migration history.
-- This migration predates the repository's local migration files.

begin;

drop function if exists public.verify_ad_key(text);

-- Shared state must not expose webhook addresses or staff/contact lists publicly.
drop policy if exists "Public can read forces state" on public.csw_forces_state;

drop policy if exists "Staff read forces state" on public.csw_forces_state;
create policy "Staff read forces state"
  on public.csw_forces_state
  for select
  to authenticated
  using (is_csw_ad() or is_csw_staff());

create or replace function public.get_public_forces_state()
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select case
    when payload is null then '{}'::jsonb
    else payload
      - 'webhookConfig'
      - 'teacherMailingList'
      - 'alertSubscribers'
      - 'teamChatPermissions'
  end
  from public.csw_forces_state
  where id = 'primary'
  limit 1;
$$;

revoke all on function public.get_public_forces_state() from public;
grant execute on function public.get_public_forces_state() to anon, authenticated;

commit;
