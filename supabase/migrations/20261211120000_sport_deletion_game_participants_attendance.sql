-- Secure sport deletion, game levels/participants, and game attendance.
--
-- Game rosters are explicit: a coach chooses the level and the students who
-- are participating. Attendance sessions can target a game as well as a
-- practice, and signed-in students can check themselves in from their portal
-- without needing a QR/link.

begin;

alter table public.csw_games
  add column if not exists level text not null default 'Varsity'
    check (level in ('Varsity', 'JV', 'Freshman')),
  add column if not exists participants jsonb not null default '[]'::jsonb
    check (jsonb_typeof(participants) = 'array' and pg_column_size(participants) <= 20000);

create table if not exists public.csw_game_attendance (
  game_id text not null check (char_length(game_id) between 1 and 100),
  team_id text not null check (char_length(team_id) between 1 and 100),
  student_email text not null check (char_length(student_email) between 3 and 320),
  status text not null default 'Present'
    check (status in ('Present', 'Tardy', 'Excused', 'Absent')),
  updated_by uuid references auth.users(id) on delete set null,
  updated_at timestamp with time zone not null default pg_catalog.now(),
  primary key (game_id, team_id, student_email)
);

create index if not exists csw_game_attendance_team_game_idx
on public.csw_game_attendance (team_id, game_id);

alter table public.csw_game_attendance enable row level security;
alter table public.csw_game_attendance force row level security;
revoke all on table public.csw_game_attendance from public, anon, authenticated;
grant select, insert, update, delete on table public.csw_game_attendance to authenticated;

drop policy if exists "Assigned staff read game attendance" on public.csw_game_attendance;
create policy "Assigned staff read game attendance"
on public.csw_game_attendance for select to authenticated
using (public.is_csw_ad_user() or public.can_manage_csw_team(team_id));

drop policy if exists "Assigned staff manage game attendance" on public.csw_game_attendance;
create policy "Assigned staff manage game attendance"
on public.csw_game_attendance for all to authenticated
using (public.is_csw_ad_user() or public.can_manage_csw_team(team_id))
with check (public.is_csw_ad_user() or public.can_manage_csw_team(team_id));

alter table public.csw_attendance_checkins
  drop constraint if exists csw_attendance_checkins_method_check;
alter table public.csw_attendance_checkins
  add constraint csw_attendance_checkins_method_check
  check (method in ('kiosk', 'qr', 'staff', 'portal'));

create or replace function public.get_csw_public_games()
returns jsonb
language sql
stable
security definer
set search_path = ''
as $function$
  select coalesce(
    pg_catalog.jsonb_agg(
      pg_catalog.jsonb_build_object(
        'id', game.id,
        'teamId', game.team_id,
        'opponent', game.opponent,
        'date', game.game_date,
        'time', game.game_time,
        'homeAway', game.home_away,
        'location', game.location,
        'status', game.status,
        'cswScore', game.score_us,
        'oppScore', game.score_them,
        'level', game.level,
        'participants', case
          when auth.uid() is not null
            and (public.is_csw_ad_user() or public.can_manage_csw_team(game.team_id))
          then game.participants
          else '[]'::jsonb
        end
      )
      order by game.game_date, game.game_time
    ),
    '[]'::jsonb
  )
  from public.csw_games as game;
$function$;

revoke all on function public.get_csw_public_games()
from public, anon, authenticated;
grant execute on function public.get_csw_public_games() to anon, authenticated;

create or replace function public.apply_attendance_session(
  p_session_id uuid,
  p_unmarked_status text default null
)
returns integer
language plpgsql
security definer
set search_path = ''
as $function$
declare
  v_session public.csw_attendance_sessions%rowtype;
  v_count integer := 0;
  v_status text;
begin
  select * into v_session
  from public.csw_attendance_sessions
  where id = p_session_id;
  if not found then
    raise exception 'Attendance session not found.' using errcode = 'P0001';
  end if;
  if not (public.is_csw_ad_user()
          or public.csw_has_feature_access('attendance_mode', v_session.team_id) = 'full'
          or (public.csw_has_feature_access('attendance_mode', v_session.team_id) = ''
              and public.can_manage_csw_team(v_session.team_id))) then
    raise exception 'Only full attendance access can apply a session without review.' using errcode = '42501';
  end if;
  if v_session.practice_id is null and v_session.game_id is null then
    return 0;
  end if;

  v_status := case
    when p_unmarked_status in ('Present', 'Tardy', 'Excused', 'Absent') then p_unmarked_status
    else coalesce((select attendance_unmarked_status from public.csw_school_settings where id = 'primary'), 'Absent')
  end;
  if v_status not in ('Present', 'Tardy', 'Excused', 'Absent') then
    v_status := 'Absent';
  end if;

  if v_session.practice_id is not null then
    insert into public.csw_practice_attendance (
      practice_id, team_id, student_email, status, updated_by, updated_at
    )
    select v_session.practice_id, v_session.team_id, pg_catalog.lower(checkin.student_email),
           checkin.status, auth.uid(), pg_catalog.now()
    from public.csw_attendance_checkins as checkin
    where checkin.session_id = v_session.id
    on conflict (practice_id, team_id, student_email)
    do update set status = excluded.status, updated_by = excluded.updated_by, updated_at = pg_catalog.now();

    get diagnostics v_count = row_count;

    insert into public.csw_practice_attendance (
      practice_id, team_id, student_email, status, updated_by, updated_at
    )
    select v_session.practice_id, v_session.team_id, pg_catalog.lower(player.value ->> 'email'),
           v_status, auth.uid(), pg_catalog.now()
    from public.csw_forces_state as state_row
    cross join lateral pg_catalog.jsonb_array_elements(
      case when pg_catalog.jsonb_typeof(state_row.payload -> 'teams') = 'array'
        then state_row.payload -> 'teams' else '[]'::jsonb end
    ) as team(value)
    cross join lateral pg_catalog.jsonb_array_elements(
      case when pg_catalog.jsonb_typeof(team.value -> 'roster') = 'array'
        then team.value -> 'roster' else '[]'::jsonb end
    ) as player(value)
    where state_row.id = 'primary'
      and team.value ->> 'id' = v_session.team_id
      and pg_catalog.lower(player.value ->> 'email') <> ''
      and not exists (
        select 1 from public.csw_attendance_checkins as checkin
        where checkin.session_id = v_session.id
          and pg_catalog.lower(checkin.student_email) = pg_catalog.lower(player.value ->> 'email')
      )
    on conflict (practice_id, team_id, student_email)
    do update set status = excluded.status, updated_by = excluded.updated_by, updated_at = pg_catalog.now();

    v_count := v_count + (
      select count(*) from public.csw_practice_attendance
      where practice_id = v_session.practice_id and team_id = v_session.team_id
    );
  else
    insert into public.csw_game_attendance (
      game_id, team_id, student_email, status, updated_by, updated_at
    )
    select v_session.game_id, v_session.team_id, pg_catalog.lower(checkin.student_email),
           checkin.status, auth.uid(), pg_catalog.now()
    from public.csw_attendance_checkins as checkin
    where checkin.session_id = v_session.id
    on conflict (game_id, team_id, student_email)
    do update set status = excluded.status, updated_by = excluded.updated_by, updated_at = pg_catalog.now();

    get diagnostics v_count = row_count;

    insert into public.csw_game_attendance (
      game_id, team_id, student_email, status, updated_by, updated_at
    )
    select v_session.game_id, v_session.team_id, pg_catalog.lower(participant.value),
           v_status, auth.uid(), pg_catalog.now()
    from public.csw_games as game
    cross join lateral pg_catalog.jsonb_array_elements_text(
      case when pg_catalog.jsonb_typeof(game.participants) = 'array'
        then game.participants else '[]'::jsonb end
    ) as participant(value)
    where game.id::text = v_session.game_id
      and game.team_id = v_session.team_id
      and pg_catalog.lower(participant.value) <> ''
      and not exists (
        select 1 from public.csw_attendance_checkins as checkin
        where checkin.session_id = v_session.id
          and pg_catalog.lower(checkin.student_email) = pg_catalog.lower(participant.value)
      )
    on conflict (game_id, team_id, student_email)
    do update set status = excluded.status, updated_by = excluded.updated_by, updated_at = pg_catalog.now();

    if not exists (
      select 1 from public.csw_games as game
      where game.id::text = v_session.game_id
        and pg_catalog.jsonb_typeof(game.participants) = 'array'
        and pg_catalog.jsonb_array_length(game.participants) > 0
    ) then
      insert into public.csw_game_attendance (
        game_id, team_id, student_email, status, updated_by, updated_at
      )
      select v_session.game_id, v_session.team_id, pg_catalog.lower(player.value ->> 'email'),
             v_status, auth.uid(), pg_catalog.now()
      from public.csw_forces_state as state_row
      cross join lateral pg_catalog.jsonb_array_elements(
        case when pg_catalog.jsonb_typeof(state_row.payload -> 'teams') = 'array'
          then state_row.payload -> 'teams' else '[]'::jsonb end
      ) as team(value)
      cross join lateral pg_catalog.jsonb_array_elements(
        case when pg_catalog.jsonb_typeof(team.value -> 'roster') = 'array'
          then team.value -> 'roster' else '[]'::jsonb end
      ) as player(value)
      where state_row.id = 'primary'
        and team.value ->> 'id' = v_session.team_id
        and pg_catalog.lower(player.value ->> 'email') <> ''
        and not exists (
          select 1 from public.csw_attendance_checkins as checkin
          where checkin.session_id = v_session.id
            and pg_catalog.lower(checkin.student_email) = pg_catalog.lower(player.value ->> 'email')
        )
      on conflict (game_id, team_id, student_email)
      do update set status = excluded.status, updated_by = excluded.updated_by, updated_at = pg_catalog.now();
    end if;

    v_count := v_count + (
      select count(*) from public.csw_game_attendance
      where game_id = v_session.game_id and team_id = v_session.team_id
    );
  end if;

  return v_count;
end;
$function$;

revoke all on function public.apply_attendance_session(uuid, text)
from public, anon, authenticated;
grant execute on function public.apply_attendance_session(uuid, text) to authenticated;

create or replace function public.get_student_attendance_sessions()
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $function$
declare
  v_profile public.csw_profiles%rowtype;
  v_email text;
  v_result jsonb;
begin
  if auth.uid() is null then
    return '[]'::jsonb;
  end if;

  select * into v_profile from public.csw_profiles where id = auth.uid();
  if not found or v_profile.role <> 'STUDENT' then
    return '[]'::jsonb;
  end if;
  v_email := pg_catalog.lower(coalesce(v_profile.email, ''));
  if v_email = '' then
    return '[]'::jsonb;
  end if;

  select coalesce(pg_catalog.jsonb_agg(
    pg_catalog.jsonb_build_object(
      'sessionId', session.id,
      'teamId', session.team_id,
      'practiceId', session.practice_id,
      'gameId', session.game_id,
      'openedAt', session.opened_at,
      'checkedIn', checkin.student_email is not null,
      'status', coalesce(checkin.status, '')
    )
    order by session.opened_at desc
  ), '[]'::jsonb)
  into v_result
  from public.csw_attendance_sessions as session
  left join public.csw_attendance_checkins as checkin
    on checkin.session_id = session.id
   and pg_catalog.lower(checkin.student_email) = v_email
  where session.closed_at is null
    and session.token_revoked_at is null
    and session.token_expires_at > pg_catalog.now()
    and (session.practice_id is not null or session.game_id is not null)
    and exists (
      select 1
      from public.csw_forces_state as state_row
      cross join lateral pg_catalog.jsonb_array_elements(
        case when pg_catalog.jsonb_typeof(state_row.payload -> 'teams') = 'array'
          then state_row.payload -> 'teams' else '[]'::jsonb end
      ) as team(value)
      cross join lateral pg_catalog.jsonb_array_elements(
        case when pg_catalog.jsonb_typeof(team.value -> 'roster') = 'array'
          then team.value -> 'roster' else '[]'::jsonb end
      ) as player(value)
      where state_row.id = 'primary'
        and team.value ->> 'id' = session.team_id
        and pg_catalog.lower(player.value ->> 'email') = v_email
    )
    and (
      session.game_id is null
      or not exists (
        select 1 from public.csw_games as game
        where game.id::text = session.game_id
          and pg_catalog.jsonb_typeof(game.participants) = 'array'
          and pg_catalog.jsonb_array_length(game.participants) > 0
      )
      or exists (
        select 1
        from public.csw_games as game
        cross join lateral pg_catalog.jsonb_array_elements_text(
          case when pg_catalog.jsonb_typeof(game.participants) = 'array'
            then game.participants else '[]'::jsonb end
        ) as participant(value)
        where game.id::text = session.game_id
          and pg_catalog.lower(participant.value) = v_email
      )
    );

  return v_result;
end;
$function$;

revoke all on function public.get_student_attendance_sessions()
from public, anon, authenticated;
grant execute on function public.get_student_attendance_sessions() to authenticated;

create or replace function public.student_attendance_check_in(p_session_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $function$
declare
  v_session public.csw_attendance_sessions%rowtype;
  v_profile public.csw_profiles%rowtype;
  v_email text;
  v_name text;
  v_requires_participant boolean := false;
  v_is_participant boolean := false;
begin
  if auth.uid() is null then
    raise exception 'Sign in to check in.' using errcode = '42501';
  end if;

  select * into v_profile from public.csw_profiles where id = auth.uid();
  if not found or v_profile.role <> 'STUDENT' then
    raise exception 'Only students can check themselves in.' using errcode = '42501';
  end if;
  v_email := pg_catalog.lower(coalesce(v_profile.email, ''));
  if v_email = '' then
    raise exception 'Your student account has no email address.' using errcode = '42501';
  end if;

  select * into v_session from public.csw_attendance_sessions where id = p_session_id;
  if not found then
    raise exception 'This attendance session was not found.' using errcode = 'P0001';
  end if;
  if v_session.closed_at is not null then
    raise exception 'This attendance session is closed.' using errcode = 'P0001';
  end if;
  if v_session.token_revoked_at is not null then
    raise exception 'This attendance link was revoked.' using errcode = 'P0001';
  end if;
  if v_session.token_expires_at <= pg_catalog.now() then
    raise exception 'This attendance link has expired.' using errcode = 'P0001';
  end if;
  if v_session.practice_id is null and v_session.game_id is null then
    raise exception 'Attendance is only open when a practice or game is linked.' using errcode = 'P0001';
  end if;

  select player.value ->> 'name'
  into v_name
  from public.csw_forces_state as state_row
  cross join lateral pg_catalog.jsonb_array_elements(
    case when pg_catalog.jsonb_typeof(state_row.payload -> 'teams') = 'array'
      then state_row.payload -> 'teams' else '[]'::jsonb end
  ) as team(value)
  cross join lateral pg_catalog.jsonb_array_elements(
    case when pg_catalog.jsonb_typeof(team.value -> 'roster') = 'array'
      then team.value -> 'roster' else '[]'::jsonb end
  ) as player(value)
  where state_row.id = 'primary'
    and team.value ->> 'id' = v_session.team_id
    and pg_catalog.lower(player.value ->> 'email') = v_email
  limit 1;

  if v_name is null then
    raise exception 'You are not on the roster for this sport.' using errcode = 'P0001';
  end if;

  if v_session.game_id is not null then
    select exists (
      select 1 from public.csw_games as game
      where game.id::text = v_session.game_id
        and pg_catalog.jsonb_typeof(game.participants) = 'array'
        and pg_catalog.jsonb_array_length(game.participants) > 0
    ) into v_requires_participant;

    if v_requires_participant then
      select exists (
        select 1
        from public.csw_games as game
        cross join lateral pg_catalog.jsonb_array_elements_text(
          case when pg_catalog.jsonb_typeof(game.participants) = 'array'
            then game.participants else '[]'::jsonb end
        ) as participant(value)
        where game.id::text = v_session.game_id
          and pg_catalog.lower(participant.value) = v_email
      ) into v_is_participant;

      if not v_is_participant then
        raise exception 'You are not listed as a participant for this game.' using errcode = 'P0001';
      end if;
    end if;
  end if;

  insert into public.csw_attendance_checkins (session_id, student_email, method, status)
  values (v_session.id, v_email, 'portal', 'Present')
  on conflict (session_id, student_email)
  do update set status = 'Present', method = 'portal', checked_in_at = pg_catalog.now();

  return pg_catalog.jsonb_build_object(
    'ok', true,
    'name', v_name,
    'status', 'Present'
  );
end;
$function$;

revoke all on function public.student_attendance_check_in(uuid)
from public, anon, authenticated;
grant execute on function public.student_attendance_check_in(uuid) to authenticated;

create or replace function public.student_attendance_check_out(p_session_id uuid)
returns integer
language plpgsql
security definer
set search_path = ''
as $function$
declare
  v_profile public.csw_profiles%rowtype;
  v_email text;
  v_count integer := 0;
begin
  if auth.uid() is null then
    raise exception 'Sign in to update attendance.' using errcode = '42501';
  end if;

  select * into v_profile from public.csw_profiles where id = auth.uid();
  if not found or v_profile.role <> 'STUDENT' then
    raise exception 'Only students can update their own check-in.' using errcode = '42501';
  end if;
  v_email := pg_catalog.lower(coalesce(v_profile.email, ''));

  delete from public.csw_attendance_checkins
  where session_id = p_session_id
    and pg_catalog.lower(student_email) = v_email
    and method = 'portal';
  get diagnostics v_count = row_count;
  return v_count;
end;
$function$;

revoke all on function public.student_attendance_check_out(uuid)
from public, anon, authenticated;
grant execute on function public.student_attendance_check_out(uuid) to authenticated;

create or replace function public.csw_validate_attendance_checkin_target()
returns trigger
language plpgsql
security definer
set search_path = ''
as $function$
declare
  v_session public.csw_attendance_sessions%rowtype;
  v_has_participants boolean := false;
  v_is_participant boolean := false;
begin
  select * into v_session
  from public.csw_attendance_sessions
  where id = new.session_id;
  if not found then
    raise exception 'This attendance session was not found.' using errcode = 'P0001';
  end if;
  if v_session.practice_id is null and v_session.game_id is null then
    raise exception 'Attendance is only open when a practice or game is linked.' using errcode = 'P0001';
  end if;
  if v_session.game_id is null then
    return new;
  end if;

  select exists (
    select 1 from public.csw_games as game
    where game.id::text = v_session.game_id
      and pg_catalog.jsonb_typeof(game.participants) = 'array'
      and pg_catalog.jsonb_array_length(game.participants) > 0
  ) into v_has_participants;

  if not v_has_participants then
    return new;
  end if;

  select exists (
    select 1
    from public.csw_games as game
    cross join lateral pg_catalog.jsonb_array_elements_text(
      case when pg_catalog.jsonb_typeof(game.participants) = 'array'
        then game.participants else '[]'::jsonb end
    ) as participant(value)
    where game.id::text = v_session.game_id
      and pg_catalog.lower(participant.value) = pg_catalog.lower(new.student_email)
  ) into v_is_participant;

  if not v_is_participant then
    raise exception 'This athlete is not listed as a participant for this game.' using errcode = 'P0001';
  end if;
  return new;
end;
$function$;

drop trigger if exists csw_validate_attendance_checkin_target on public.csw_attendance_checkins;
create trigger csw_validate_attendance_checkin_target
before insert or update on public.csw_attendance_checkins
for each row execute function public.csw_validate_attendance_checkin_target();

create or replace function public.delete_csw_sport(
  p_team_id text,
  p_confirmation text
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $function$
declare
  v_team jsonb;
  v_team_name text;
begin
  if auth.uid() is null or not public.is_csw_ad_user() then
    raise exception 'Only an Athletic Director can delete a sport.' using errcode = '42501';
  end if;
  if pg_catalog.char_length(coalesce(p_team_id, '')) not between 1 and 100 then
    raise exception 'Choose a valid sport.' using errcode = '22023';
  end if;

  select team.value into v_team
  from public.csw_forces_state as state_row
  cross join lateral pg_catalog.jsonb_array_elements(
    case when pg_catalog.jsonb_typeof(state_row.payload -> 'teams') = 'array'
      then state_row.payload -> 'teams' else '[]'::jsonb end
  ) as team(value)
  where state_row.id = 'primary'
    and team.value ->> 'id' = p_team_id
  limit 1;

  if v_team is null then
    raise exception 'That sport was not found.' using errcode = 'P0001';
  end if;
  v_team_name := v_team ->> 'name';
  if pg_catalog.btrim(coalesce(p_confirmation, '')) <> v_team_name then
    raise exception 'Type the sport name exactly to confirm.' using errcode = '22023';
  end if;

  delete from public.csw_game_attendance where team_id = p_team_id;
  delete from public.csw_practice_attendance where team_id = p_team_id;
  delete from public.csw_attendance_sessions where team_id = p_team_id;
  delete from public.csw_game_rsvps where team_id = p_team_id;
  delete from public.csw_game_volunteers where team_id = p_team_id;
  delete from public.csw_event_plans where team_id = p_team_id;
  delete from public.csw_event_plan_templates where team_id = p_team_id;
  delete from public.csw_team_form_submissions where team_id = p_team_id;
  delete from public.csw_coach_roster_notes where team_id = p_team_id;
  delete from public.csw_coach_attendance_notes where team_id = p_team_id;
  delete from public.csw_live_games where team_id = p_team_id;
  delete from public.csw_excusals where team_id = p_team_id;
  delete from public.csw_team_program_settings where team_id = p_team_id;
  delete from public.csw_award_types where team_id = p_team_id;
  delete from public.csw_awards where team_id = p_team_id;
  delete from public.csw_player_stats where team_id = p_team_id;
  delete from public.csw_practice_plans where team_id = p_team_id;
  delete from public.csw_progress_notes where team_id = p_team_id;
  delete from public.csw_progress_checklists where team_id = p_team_id;
  delete from public.csw_tryout_templates where team_id = p_team_id;
  delete from public.csw_tryout_evaluations where team_id = p_team_id;
  delete from public.csw_volunteer_events where team_id = p_team_id;
  delete from public.csw_equipment where team_id = p_team_id;
  delete from public.csw_facility_bookings where team_id = p_team_id;
  delete from public.csw_photo_submissions where team_id = p_team_id;
  delete from public.csw_form_templates where team_id = p_team_id;
  delete from public.csw_feature_access where team_id = p_team_id;
  delete from public.csw_access_requests where team_id = p_team_id;
  delete from public.csw_games where team_id = p_team_id;
  delete from public.csw_practices where team_id = p_team_id;

  update public.csw_forces_state as state_row
  set payload = state_row.payload || pg_catalog.jsonb_build_object(
    'teams', coalesce((
      select pg_catalog.jsonb_agg(team.value)
      from pg_catalog.jsonb_array_elements(
        case when pg_catalog.jsonb_typeof(state_row.payload -> 'teams') = 'array'
          then state_row.payload -> 'teams' else '[]'::jsonb end
      ) as team(value)
      where team.value ->> 'id' <> p_team_id
    ), '[]'::jsonb),
    'games', coalesce((
      select pg_catalog.jsonb_agg(game.value)
      from pg_catalog.jsonb_array_elements(
        case when pg_catalog.jsonb_typeof(state_row.payload -> 'games') = 'array'
          then state_row.payload -> 'games' else '[]'::jsonb end
      ) as game(value)
      where game.value ->> 'teamId' <> p_team_id
    ), '[]'::jsonb),
    'practices', coalesce((
      select pg_catalog.jsonb_agg(practice.value)
      from pg_catalog.jsonb_array_elements(
        case when pg_catalog.jsonb_typeof(state_row.payload -> 'practices') = 'array'
          then state_row.payload -> 'practices' else '[]'::jsonb end
      ) as practice(value)
      where practice.value ->> 'teamId' <> p_team_id
    ), '[]'::jsonb),
    'teamPhotos', coalesce((
      select pg_catalog.jsonb_agg(photo.value)
      from pg_catalog.jsonb_array_elements(
        case when pg_catalog.jsonb_typeof(state_row.payload -> 'teamPhotos') = 'array'
          then state_row.payload -> 'teamPhotos' else '[]'::jsonb end
      ) as photo(value)
      where photo.value ->> 'teamId' <> p_team_id
    ), '[]'::jsonb),
    'teamForms', coalesce((
      select pg_catalog.jsonb_agg(form.value)
      from pg_catalog.jsonb_array_elements(
        case when pg_catalog.jsonb_typeof(state_row.payload -> 'teamForms') = 'array'
          then state_row.payload -> 'teamForms' else '[]'::jsonb end
      ) as form(value)
      where form.value ->> 'teamId' <> p_team_id
    ), '[]'::jsonb),
    'excusals', coalesce((
      select pg_catalog.jsonb_agg(excusal.value)
      from pg_catalog.jsonb_array_elements(
        case when pg_catalog.jsonb_typeof(state_row.payload -> 'excusals') = 'array'
          then state_row.payload -> 'excusals' else '[]'::jsonb end
      ) as excusal(value)
      where excusal.value ->> 'teamId' <> p_team_id
    ), '[]'::jsonb),
    'teamChatPermissions', coalesce(state_row.payload -> 'teamChatPermissions', '{}'::jsonb) - p_team_id,
    'teamChatSettings', coalesce(state_row.payload -> 'teamChatSettings', '{}'::jsonb) - p_team_id
  )
  where state_row.id = 'primary';

  update public.csw_profiles
  set team_id = null
  where team_id = p_team_id;

  update public.csw_profiles
  set assigned_team_ids = pg_catalog.array_remove(assigned_team_ids, p_team_id)
  where p_team_id = any(assigned_team_ids);

  if to_regclass('public.roster_players') is not null then
    execute 'delete from public.roster_players where team_id::text = $1' using p_team_id;
  end if;

  insert into public.csw_audit_log (actor_id, action, entity, record_id, team_id)
  values (auth.uid(), 'DELETE', 'sport', p_team_id, p_team_id);

  return pg_catalog.jsonb_build_object(
    'ok', true,
    'teamId', p_team_id,
    'teamName', v_team_name
  );
end;
$function$;

revoke all on function public.delete_csw_sport(text, text)
from public, anon, authenticated;
grant execute on function public.delete_csw_sport(text, text) to authenticated;

commit;
