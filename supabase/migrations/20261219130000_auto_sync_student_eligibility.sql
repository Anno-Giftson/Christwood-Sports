-- Keep the Physicals list in step with student accounts.
insert into public.csw_athlete_eligibility (student_email, student_name, grade)
select distinct on (lower(trim(p.email)))
       lower(trim(p.email)),
       coalesce(nullif(trim(p.full_name), ''), lower(trim(p.email))),
       coalesce(p.grade, '')
from public.csw_profiles p
where p.role = 'STUDENT'
  and p.email is not null
  and trim(p.email) <> ''
order by lower(trim(p.email))
on conflict (student_email) do nothing;

create or replace function public.csw_sync_student_eligibility()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_new_email text;
  v_old_email text := '';
begin
  v_new_email := lower(trim(coalesce(new.email, '')));

  if new.role is distinct from 'STUDENT' or v_new_email = '' then
    return new;
  end if;

  if tg_op = 'UPDATE' then
    v_old_email := lower(trim(coalesce(old.email, '')));
    if old.role = 'STUDENT' and v_old_email <> '' and v_old_email <> v_new_email then
      update public.csw_athlete_eligibility
         set student_email = v_new_email,
             student_name = coalesce(nullif(trim(new.full_name), ''), v_new_email),
             grade = coalesce(new.grade, ''),
             updated_at = now()
       where student_email = v_old_email
         and not exists (
           select 1
           from public.csw_athlete_eligibility existing
           where existing.student_email = v_new_email
         );
    end if;
  end if;

  insert into public.csw_athlete_eligibility (student_email, student_name, grade)
  values (v_new_email, coalesce(nullif(trim(new.full_name), ''), v_new_email), coalesce(new.grade, ''))
  on conflict (student_email) do update
    set student_name = excluded.student_name,
        grade = excluded.grade,
        updated_at = now()
    where public.csw_athlete_eligibility.student_name is distinct from excluded.student_name
       or public.csw_athlete_eligibility.grade is distinct from excluded.grade;

  return new;
end;
$$;

drop trigger if exists csw_profiles_sync_student_eligibility on public.csw_profiles;
create trigger csw_profiles_sync_student_eligibility
after insert or update of role, email, full_name, grade on public.csw_profiles
for each row execute function public.csw_sync_student_eligibility();
