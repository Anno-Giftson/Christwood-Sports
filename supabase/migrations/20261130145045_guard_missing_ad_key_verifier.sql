CREATE OR REPLACE FUNCTION public.handle_new_user()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'auth', 'pg_temp'
AS $function$
DECLARE
  inv public.user_invites%rowtype;
  v_key text := new.raw_user_meta_data ->> 'ad_key';
  v_name text := coalesce(nullif(new.raw_user_meta_data ->> 'full_name', ''), split_part(coalesce(new.email, ''), '@', 1));
BEGIN
  SELECT * INTO inv
  FROM public.user_invites
  WHERE lower(email) = lower(coalesce(new.email, ''))
    AND accepted_at IS NULL
  LIMIT 1;

  INSERT INTO public.profiles (id, full_name, email, team_id, grade, jersey_number)
  VALUES (new.id, coalesce(nullif(inv.full_name, ''), v_name), coalesce(new.email, ''), inv.team_id, inv.grade, inv.jersey_number)
  ON CONFLICT (id) DO NOTHING;

  IF v_key IS NOT NULL THEN
    IF public.verify_ad_key(v_key) THEN
      INSERT INTO public.user_roles (user_id, role)
      VALUES (new.id, 'ad')
      ON CONFLICT DO NOTHING;
    END IF;
  ELSIF inv.id IS NOT NULL THEN
    INSERT INTO public.user_roles (user_id, role)
    VALUES (new.id, inv.role)
    ON CONFLICT DO NOTHING;
    IF inv.role = 'student' AND inv.team_id IS NOT NULL THEN
      INSERT INTO public.roster_players (team_id, name, jersey_number, position, grade, student_user_id)
      VALUES (inv.team_id, coalesce(nullif(inv.full_name, ''), v_name), coalesce(inv.jersey_number, ''), coalesce(inv.position, ''), coalesce(inv.grade, ''), new.id);
    END IF;
    UPDATE public.user_invites SET accepted_at = now() WHERE id = inv.id;
  END IF;

  IF v_key IS NOT NULL THEN
    UPDATE auth.users
    SET raw_user_meta_data = raw_user_meta_data - 'ad_key'
    WHERE id = new.id;
  END IF;

  RETURN new;
END;
$function$;
