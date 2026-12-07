-- Reconstructed from the live Supabase migration history.
-- This migration predates the repository's local migration files.

create or replace function public.has_role(_user_id uuid, _role app_role)
returns boolean
language sql
stable
security definer
set search_path to 'public', 'auth', 'pg_temp'
as $function$
  select auth.uid() is not null
    and (_user_id = auth.uid() or public.is_csw_ad_user())
    and exists (
      select 1 from public.user_roles
      where user_id = _user_id and role = _role
    )
$function$;

create or replace function public.coaches_team(_user_id uuid, _team_id text)
returns boolean
language sql
stable
security definer
set search_path to 'public', 'auth', 'pg_temp'
as $function$
  select auth.uid() is not null
    and (_user_id = auth.uid() or public.is_csw_ad_user())
    and exists (
      select 1 from public.profiles p
      join public.user_roles r on r.user_id = p.id and r.role = 'coach'
      where p.id = _user_id and p.team_id = _team_id
    )
$function$;

create or replace function public.can_manage_team(_user_id uuid, _team_id text)
returns boolean
language sql
stable
security definer
set search_path to 'public', 'auth', 'pg_temp'
as $function$
  select auth.uid() is not null
    and (_user_id = auth.uid() or public.is_csw_ad_user())
    and (public.has_role(_user_id, 'ad') or public.coaches_team(_user_id, _team_id))
$function$;

create or replace function public.get_csw_student_directory()
returns table(id uuid, email text, full_name text, grade text)
language plpgsql
stable
security definer
set search_path to 'public', 'auth', 'pg_temp'
as $function$
declare
  v_role text;
  v_team_id text;
  v_team_ids text[];
begin
  select p.role, p.team_id, p.assigned_team_ids
    into v_role, v_team_id, v_team_ids
  from public.csw_profiles p
  where p.id = auth.uid();

  if v_role = 'AD' then
    return query
      select p.id, p.email, p.full_name, p.grade
      from public.csw_profiles p
      where p.role = 'STUDENT'
      order by p.full_name;
  elsif v_role = 'COACH' then
    return query
      select distinct p.id, p.email, p.full_name, p.grade
      from public.csw_profiles p
      join public.csw_forces_state s on s.id = 'primary'
      cross join lateral jsonb_array_elements(
        case when jsonb_typeof(s.payload -> 'teams') = 'array' then s.payload -> 'teams' else '[]'::jsonb end
      ) t(value)
      cross join lateral jsonb_array_elements(
        case when jsonb_typeof(t.value -> 'roster') = 'array' then t.value -> 'roster' else '[]'::jsonb end
      ) r(value)
      where p.role = 'STUDENT'
        and (t.value ->> 'id' = any(coalesce(v_team_ids, array[]::text[])) or t.value ->> 'id' = v_team_id)
        and lower(coalesce(r.value ->> 'email', '')) = lower(p.email)
      order by p.full_name;
  else
    raise exception 'Staff access required';
  end if;
end;
$function$;
