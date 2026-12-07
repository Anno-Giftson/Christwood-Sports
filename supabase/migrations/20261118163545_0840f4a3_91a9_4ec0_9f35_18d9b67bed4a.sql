-- Reconstructed from the live Supabase migration history.
-- This migration predates the repository's local migration files.

-- ===== Types =====
create type public.app_role as enum ('ad', 'coach', 'student');
create type public.team_level as enum ('Varsity', 'JV', 'Freshman');

create or replace function public.update_updated_at_column()
returns trigger language plpgsql set search_path = public as $$
begin new.updated_at = now(); return new; end; $$;

-- ===== Private settings (no client access) =====
create table public.app_private_settings (
  key text primary key,
  value text not null
);
revoke all on public.app_private_settings from anon, authenticated;
grant all on public.app_private_settings to service_role;
alter table public.app_private_settings enable row level security;
-- The legacy AD bootstrap key is intentionally omitted from repository history.
-- First AD accounts are created manually, as described in the README.

-- ===== Teams =====
create table public.teams (
  id text primary key,
  name text not null,
  gender text not null default 'Coed',
  season text not null default 'Fall',
  record text not null default '0-0',
  facility text not null default '',
  head_coach text not null default '',
  coach_email text not null default '',
  conference text not null default '',
  coach_message text not null default '',
  tryout_info text not null default '',
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
grant select on public.teams to anon;
grant select, insert, update, delete on public.teams to authenticated;
grant all on public.teams to service_role;
alter table public.teams enable row level security;
create trigger teams_updated_at before update on public.teams for each row execute function public.update_updated_at_column();

-- ===== Profiles =====
create table public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  full_name text not null default '',
  email text not null default '',
  team_id text references public.teams(id) on delete set null,
  grade text,
  jersey_number text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
grant select, update on public.profiles to authenticated;
grant all on public.profiles to service_role;
alter table public.profiles enable row level security;
create trigger profiles_updated_at before update on public.profiles for each row execute function public.update_updated_at_column();

-- ===== Roles =====
create table public.user_roles (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  role public.app_role not null,
  created_at timestamptz not null default now(),
  unique (user_id, role)
);
grant select on public.user_roles to authenticated;
grant all on public.user_roles to service_role;
alter table public.user_roles enable row level security;

-- ===== Invites =====
create table public.user_invites (
  id uuid primary key default gen_random_uuid(),
  email text not null,
  full_name text not null default '',
  role public.app_role not null,
  team_id text references public.teams(id) on delete set null,
  grade text,
  jersey_number text,
  position text,
  created_by uuid,
  accepted_at timestamptz,
  created_at timestamptz not null default now()
);
create unique index user_invites_email_key on public.user_invites (lower(email));
grant select, insert, update, delete on public.user_invites to authenticated;
grant all on public.user_invites to service_role;
alter table public.user_invites enable row level security;

-- ===== Roster =====
create table public.roster_players (
  id uuid primary key default gen_random_uuid(),
  team_id text not null references public.teams(id) on delete cascade,
  name text not null,
  jersey_number text not null default '',
  position text not null default '',
  grade text not null default '',
  level public.team_level not null default 'Varsity',
  student_user_id uuid references public.profiles(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index roster_players_team_idx on public.roster_players (team_id);
create index roster_players_student_idx on public.roster_players (student_user_id);
grant select on public.roster_players to anon;
grant select, insert, update, delete on public.roster_players to authenticated;
grant all on public.roster_players to service_role;
alter table public.roster_players enable row level security;
create trigger roster_players_updated_at before update on public.roster_players for each row execute function public.update_updated_at_column();

-- ===== Games =====
create table public.games (
  id uuid primary key default gen_random_uuid(),
  team_id text not null references public.teams(id) on delete cascade,
  level public.team_level not null default 'Varsity',
  game_date date not null,
  game_time time,
  opponent text not null,
  location text not null default '',
  home_away text not null default 'Home',
  status text not null default 'Scheduled',
  csw_score integer,
  opp_score integer,
  notes text not null default '',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index games_team_idx on public.games (team_id, level, game_date);
grant select on public.games to anon;
grant select, insert, update, delete on public.games to authenticated;
grant all on public.games to service_role;
alter table public.games enable row level security;
create trigger games_updated_at before update on public.games for each row execute function public.update_updated_at_column();

-- ===== Practices =====
create table public.practices (
  id uuid primary key default gen_random_uuid(),
  team_id text not null references public.teams(id) on delete cascade,
  practice_date date not null,
  start_time time,
  end_time time,
  location text not null default '',
  focus text not null default '',
  notes text not null default '',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index practices_team_idx on public.practices (team_id, practice_date);
grant select on public.practices to anon;
grant select, insert, update, delete on public.practices to authenticated;
grant all on public.practices to service_role;
alter table public.practices enable row level security;
create trigger practices_updated_at before update on public.practices for each row execute function public.update_updated_at_column();

-- ===== Attendance =====
create table public.attendance (
  id uuid primary key default gen_random_uuid(),
  team_id text not null references public.teams(id) on delete cascade,
  player_id uuid not null references public.roster_players(id) on delete cascade,
  attendance_date date not null,
  present boolean not null default true,
  marked_by uuid,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (player_id, attendance_date)
);
create index attendance_team_idx on public.attendance (team_id, attendance_date);
grant select, insert, update, delete on public.attendance to authenticated;
grant all on public.attendance to service_role;
alter table public.attendance enable row level security;
create trigger attendance_updated_at before update on public.attendance for each row execute function public.update_updated_at_column();

-- ===== Announcements =====
create table public.announcements (
  id uuid primary key default gen_random_uuid(),
  title text not null,
  body text not null default '',
  category text not null default 'General',
  pinned boolean not null default false,
  created_by uuid,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
grant select on public.announcements to anon;
grant select, insert, update, delete on public.announcements to authenticated;
grant all on public.announcements to service_role;
alter table public.announcements enable row level security;
create trigger announcements_updated_at before update on public.announcements for each row execute function public.update_updated_at_column();

-- ===== Helper functions =====
create or replace function public.has_role(_user_id uuid, _role public.app_role)
returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.user_roles where user_id = _user_id and role = _role)
$$;

create or replace function public.coaches_team(_user_id uuid, _team_id text)
returns boolean language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from public.profiles p
    join public.user_roles r on r.user_id = p.id and r.role = 'coach'
    where p.id = _user_id and p.team_id = _team_id
  )
$$;

create or replace function public.can_manage_team(_user_id uuid, _team_id text)
returns boolean language sql stable security definer set search_path = public as $$
  select public.has_role(_user_id, 'ad') or public.coaches_team(_user_id, _team_id)
$$;

create or replace function public.verify_ad_key(_key text)
returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.app_private_settings where key = 'ad_authorization_key' and value = _key)
$$;
grant execute on function public.verify_ad_key(text) to anon, authenticated;

-- ===== New user trigger =====
create or replace function public.handle_new_user()
returns trigger language plpgsql security definer set search_path = public as $$
declare
  inv public.user_invites%rowtype;
  v_key text := new.raw_user_meta_data ->> 'ad_key';
  v_name text := coalesce(nullif(new.raw_user_meta_data ->> 'full_name', ''), split_part(coalesce(new.email, ''), '@', 1));
begin
  select * into inv from public.user_invites
    where lower(email) = lower(coalesce(new.email, '')) and accepted_at is null
    limit 1;

  insert into public.profiles (id, full_name, email, team_id, grade, jersey_number)
  values (new.id, coalesce(nullif(inv.full_name, ''), v_name), coalesce(new.email, ''), inv.team_id, inv.grade, inv.jersey_number)
  on conflict (id) do nothing;

  if v_key is not null and public.verify_ad_key(v_key) then
    insert into public.user_roles (user_id, role) values (new.id, 'ad') on conflict do nothing;
  elsif inv.id is not null then
    insert into public.user_roles (user_id, role) values (new.id, inv.role) on conflict do nothing;
    if inv.role = 'student' and inv.team_id is not null then
      insert into public.roster_players (team_id, name, jersey_number, position, grade, student_user_id)
      values (inv.team_id, coalesce(nullif(inv.full_name, ''), v_name), coalesce(inv.jersey_number, ''), coalesce(inv.position, ''), coalesce(inv.grade, ''), new.id);
    end if;
    update public.user_invites set accepted_at = now() where id = inv.id;
  end if;

  if v_key is not null then
    update auth.users set raw_user_meta_data = raw_user_meta_data - 'ad_key' where id = new.id;
  end if;

  return new;
end;
$$;

create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function public.handle_new_user();

-- ===== Policies =====
-- teams
create policy "Anyone can view teams" on public.teams for select to anon, authenticated using (true);
create policy "AD can add teams" on public.teams for insert to authenticated with check (public.has_role(auth.uid(), 'ad'));
create policy "AD or team coach can edit team" on public.teams for update to authenticated using (public.can_manage_team(auth.uid(), id)) with check (public.can_manage_team(auth.uid(), id));
create policy "AD can delete teams" on public.teams for delete to authenticated using (public.has_role(auth.uid(), 'ad'));

-- profiles
create policy "View own, team or all profiles" on public.profiles for select to authenticated
  using (id = auth.uid() or public.has_role(auth.uid(), 'ad') or (team_id is not null and public.coaches_team(auth.uid(), team_id)));
create policy "AD can edit profiles" on public.profiles for update to authenticated
  using (public.has_role(auth.uid(), 'ad')) with check (public.has_role(auth.uid(), 'ad'));

-- user_roles
create policy "View own role or AD views all" on public.user_roles for select to authenticated
  using (user_id = auth.uid() or public.has_role(auth.uid(), 'ad'));

-- invites
create policy "AD manages invites" on public.user_invites for all to authenticated
  using (public.has_role(auth.uid(), 'ad')) with check (public.has_role(auth.uid(), 'ad'));

-- roster
create policy "Anyone can view rosters" on public.roster_players for select to anon, authenticated using (true);
create policy "AD or coach adds players" on public.roster_players for insert to authenticated with check (public.can_manage_team(auth.uid(), team_id));
create policy "AD or coach edits players" on public.roster_players for update to authenticated using (public.can_manage_team(auth.uid(), team_id)) with check (public.can_manage_team(auth.uid(), team_id));
create policy "AD or coach removes players" on public.roster_players for delete to authenticated using (public.can_manage_team(auth.uid(), team_id));

-- games
create policy "Anyone can view games" on public.games for select to anon, authenticated using (true);
create policy "AD or coach adds games" on public.games for insert to authenticated with check (public.can_manage_team(auth.uid(), team_id));
create policy "AD or coach edits games" on public.games for update to authenticated using (public.can_manage_team(auth.uid(), team_id)) with check (public.can_manage_team(auth.uid(), team_id));
create policy "AD or coach removes games" on public.games for delete to authenticated using (public.can_manage_team(auth.uid(), team_id));

-- practices
create policy "Anyone can view practices" on public.practices for select to anon, authenticated using (true);
create policy "AD or coach adds practices" on public.practices for insert to authenticated with check (public.can_manage_team(auth.uid(), team_id));
create policy "AD or coach edits practices" on public.practices for update to authenticated using (public.can_manage_team(auth.uid(), team_id)) with check (public.can_manage_team(auth.uid(), team_id));
create policy "AD or coach removes practices" on public.practices for delete to authenticated using (public.can_manage_team(auth.uid(), team_id));

-- attendance
create policy "Staff or the athlete views attendance" on public.attendance for select to authenticated
  using (
    public.can_manage_team(auth.uid(), team_id)
    or exists (select 1 from public.roster_players rp where rp.id = player_id and rp.student_user_id = auth.uid())
  );
create policy "AD or coach records attendance" on public.attendance for insert to authenticated with check (public.can_manage_team(auth.uid(), team_id));
create policy "AD or coach edits attendance" on public.attendance for update to authenticated using (public.can_manage_team(auth.uid(), team_id)) with check (public.can_manage_team(auth.uid(), team_id));
create policy "AD or coach removes attendance" on public.attendance for delete to authenticated using (public.can_manage_team(auth.uid(), team_id));

-- announcements
create policy "Anyone can view announcements" on public.announcements for select to anon, authenticated using (true);
create policy "AD adds announcements" on public.announcements for insert to authenticated with check (public.has_role(auth.uid(), 'ad'));
create policy "AD edits announcements" on public.announcements for update to authenticated using (public.has_role(auth.uid(), 'ad')) with check (public.has_role(auth.uid(), 'ad'));
create policy "AD removes announcements" on public.announcements for delete to authenticated using (public.has_role(auth.uid(), 'ad'));

-- ===== Seed data (copied from the existing portal) =====
insert into public.teams (id, name, gender, season, record, facility, head_coach, coach_email, conference) values
('fb','Football','Coed / Boys','Fall','4-6','CSW Main Stadium Field','Varsity Football Staff','','Blue Hen Flight A'),
('bsoc','Boys Soccer','Boys','Fall','11-4-1','CSW Turf Soccer Complex','Boys Soccer Staff','','Blue Hen Flight A'),
('fh','Field Hockey','Girls','Fall','9-6','CSW Lower Turf Field','Field Hockey Staff','','Blue Hen Flight A'),
('vb','Girls Volleyball','Girls','Fall','13-3','CSW Main Gymnasium','Volleyball Staff','','Blue Hen Flight A'),
('bxc','Boys Cross Country','Boys','Fall','8-1','Brandywine Creek / CSW Campus','Cross Country Staff','','Blue Hen Flight A'),
('gxc','Girls Cross Country','Girls','Fall','8-1','Brandywine Creek / CSW Campus','Cross Country Staff','','Blue Hen Flight A'),
('fcheer','Fall Cheerleading','Coed','Fall','Exhibition','CSW Stadium / Auxiliary Gym','Cheerleading Staff','','DIAA Division I'),
('uball','Unified Flag Football','Coed','Fall','5-1','CSW Main Stadium Field','Unified Sports Staff','','DIAA Unified Division'),
('bbball','Boys Basketball','Boys','Winter','12-8','CSW Main Gymnasium','Boys Basketball Staff','','Blue Hen Flight A'),
('gbball','Girls Basketball','Girls','Winter','14-6','CSW Main Gymnasium','Girls Basketball Staff','','Blue Hen Flight A'),
('bswim','Boys Swimming & Diving','Boys','Winter','10-1','CSW Natatorium Pool','Anno G','fikw1d27e4@tanpony.com','Blue Hen Flight A'),
('gswim','Girls Swimming & Diving','Girls','Winter','11-0','CSW Natatorium Pool','Aquatics Staff','','Blue Hen Flight A'),
('wrest','Wrestling','Coed / Boys','Winter','9-5','CSW Wrestling Room / Gym','Wrestling Staff','','Blue Hen Flight A'),
('bitrack','Boys Indoor Track','Boys','Winter','Invitational','CSW Track / Prince George''s','Track & Field Staff','','DIAA Division I'),
('gitrack','Girls Indoor Track','Girls','Winter','Invitational','CSW Track / Prince George''s','Track & Field Staff','','DIAA Division I'),
('wcheer','Winter Cheerleading','Coed','Winter','Competition','CSW Main Gymnasium','Cheerleading Staff','','DIAA Division I'),
('ubball','Unified Basketball','Coed','Winter','6-0','CSW Main Gymnasium','Unified Sports Staff','','DIAA Unified Division'),
('base','Baseball','Boys','Spring','11-7','CSW Varsity Baseball Diamond','Baseball Staff','','Blue Hen Flight A'),
('soft','Softball','Girls','Spring','10-8','CSW Varsity Softball Field','Softball Staff','','Blue Hen Flight A'),
('gsoc','Girls Soccer','Girls','Spring','13-3','CSW Turf Soccer Complex','Girls Soccer Staff','','Blue Hen Flight A'),
('blax','Boys Lacrosse','Boys','Spring','9-6','CSW Main Stadium Field','Boys Lacrosse Staff','','Blue Hen Flight A'),
('glax','Girls Lacrosse','Girls','Spring','11-4','CSW Main Stadium Field','Girls Lacrosse Staff','','Blue Hen Flight A'),
('bten','Boys Tennis','Boys','Spring','12-2','CSW Campus Tennis Courts','Tennis Staff','','Blue Hen Flight A'),
('gten','Girls Tennis','Girls','Spring','11-3','CSW Campus Tennis Courts','Tennis Staff','','Blue Hen Flight A'),
('golf','Golf','Coed','Spring','10-2','Delcastle Golf Club','Golf Staff','','Blue Hen Flight A'),
('botrack','Boys Outdoor Track & Field','Boys','Spring','7-1','CSW Stadium Track','Track & Field Staff','','Blue Hen Flight A'),
('gotrack','Girls Outdoor Track & Field','Girls','Spring','7-1','CSW Stadium Track','Track & Field Staff','','Blue Hen Flight A');

update public.teams set
  coach_message = 'Welcome to CSW ' || name || '! We compete with integrity, train with purpose, and hold ourselves to the same standard in the classroom as on the field. Every student athlete in good academic standing is encouraged to come out — no experience is too little.',
  tryout_info = case season
    when 'Fall' then E'Tryouts: Monday, Aug 10 – Wednesday, Aug 12\n3:30 PM – 5:30 PM\nBring a current physical, water and appropriate gear.'
    when 'Winter' then E'Tryouts: Monday, Nov 16 – Wednesday, Nov 18\n3:30 PM – 5:30 PM\nBring a current physical, water and appropriate gear.'
    else E'Tryouts: Monday, Mar 1 – Wednesday, Mar 3\n3:30 PM – 5:30 PM\nBring a current physical, water and appropriate gear.'
  end;

insert into public.roster_players (team_id, name, jersey_number, position, grade) values
('fb','M. Vance','12','QB','12'),
('fb','J. Carter','24','RB/LB','11'),
('bsoc','L. Morales','10','MID','12'),
('bsoc','D. Patel','1','GK','11'),
('fh','E. Brooks','7','FWD','12'),
('vb','S. Chen','4','S','12'),
('vb','K. Reynolds','15','OH','11'),
('bxc','A. Krishnan','—','Distance','12'),
('gxc','R. Gallagher','—','Distance','11'),
('bbball','T. Williams','3','PG','12'),
('bbball','N. Okafor','22','PF','11'),
('gbball','C. Dawson','11','SG','12'),
('bswim','H. Zhang','—','Free / Fly','12'),
('gswim','M. Kowalski','—','IM / Back','12'),
('wrest','J. Rivera','145','145 lbs','12'),
('base','C. Miller','9','SS/P','12'),
('soft','A. Bennett','14','P/1B','11'),
('gsoc','P. Nair','8','CM','12'),
('blax','G. Holloway','21','ATT','12'),
('glax','L. Abbott','5','MID','11'),
('bten','V. Subramanian','1','1st Singles','12'),
('gten','S. Lin','1','1st Singles','12'),
('golf','E. Callahan','—','Varsity #1','12');

insert into public.games (team_id, game_date, game_time, opponent, location, home_away, status, csw_score, opp_score, notes) values
('fb','2026-11-06','19:00','Salesianum School','CSW Main Stadium Field','Home','Final',21,24,'Senior Night Under the Lights'),
('bsoc','2026-11-10','15:45','Appoquinimink High School','Appoquinimink Turf Complex','Away','Final',2,1,'DIAA State Tournament Quarterfinal'),
('vb','2026-11-12','18:00','Padua Academy','CSW Main Gymnasium','Home','Final',3,1,'Blue Hen Conference Showcase'),
('fh','2026-11-14','11:00','Newark Charter School','CSW Lower Turf Field','Home','Final',3,0,'Crosstown Charter Rivalry'),
('bbball','2026-12-04','17:15','Concord High School','CSW Main Gymnasium','Home','Scheduled',null,null,'Winter Season Opener'),
('gbball','2026-12-04','15:45','Concord High School','CSW Main Gymnasium','Home','Scheduled',null,null,'Varsity Doubleheader Opener'),
('bswim','2026-12-08','15:30','Brandywine High School','CSW Natatorium Pool','Home','Scheduled',null,null,'Dual Meet'),
('gswim','2026-12-08','15:30','Brandywine High School','CSW Natatorium Pool','Home','Scheduled',null,null,'Dual Meet'),
('wrest','2026-12-11','18:30','Mount Pleasant High School','Mount Pleasant Main Gym','Away','Scheduled',null,null,'Flight A Dual'),
('ubball','2027-01-14','15:45','William Penn High School','CSW Main Gymnasium','Home','Scheduled',null,null,'Unified Blue Hen Matchup'),
('bbball','2026-12-11','19:00','Tower Hill School','Tower Hill Field House','Away','Scheduled',null,null,'Conference play'),
('gbball','2026-12-11','17:30','Tower Hill School','Tower Hill Field House','Away','Scheduled',null,null,'Conference play'),
('wrest','2026-12-18','18:00','St. Mark''s High School','CSW Main Gymnasium','Home','Scheduled',null,null,'Senior recognition');

insert into public.games (team_id, level, game_date, game_time, opponent, location, home_away, status, notes) values
('bbball','JV','2026-12-04','15:45','Concord High School','CSW Auxiliary Gymnasium','Home','Scheduled','JV opener'),
('bbball','Freshman','2026-12-07','16:00','Mount Pleasant High School','CSW Auxiliary Gymnasium','Home','Scheduled','Freshman opener'),
('gbball','JV','2026-12-04','14:15','Concord High School','CSW Auxiliary Gymnasium','Home','Scheduled','JV opener');

insert into public.practices (team_id, practice_date, start_time, end_time, location, focus, notes) values
('bbball','2026-11-18','15:30','17:30','CSW Main Gymnasium','Half-court defense & free throws','Bring reversible practice jerseys'),
('gbball','2026-11-18','15:30','17:15','CSW Auxiliary Gymnasium','Transition offense & conditioning','Full squad mandatory'),
('bswim','2026-11-19','15:15','17:00','CSW Natatorium Pool','Relay exchanges & 200m pace sets',''),
('gswim','2026-11-19','15:15','17:00','CSW Natatorium Pool','Starts, turns & sprint intervals',''),
('wrest','2026-11-19','15:30','17:45','CSW Wrestling Room','Takedown drills & live situational sparring','Hydration check before practice');

insert into public.announcements (title, body, category, pinned) values
('Winter tryouts are underway', 'Winter sport tryouts run Monday, Nov 16 through Wednesday, Nov 18. Check each team page for times and locations. A current physical must be on file before you can participate.', 'Tryouts', true),
('Fall season wrap-up', 'Congratulations to all of our fall athletes — Boys Soccer reached the DIAA State Quarterfinals and Field Hockey closed with a 3–0 rivalry win over Newark Charter. Thank you, families and fans!', 'Results', false),
('Winter opener doubleheader — Dec 4', 'Boys and Girls Basketball open the winter season at home against Concord High School. JV tips at 2:15 PM, Girls Varsity at 3:45 PM and Boys Varsity at 5:15 PM. Wear navy & gold!', 'Events', false);
