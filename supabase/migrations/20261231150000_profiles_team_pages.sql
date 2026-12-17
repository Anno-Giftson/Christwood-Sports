-- Generic self-service profiles, student-only team pages, and coach announcements.

ALTER TABLE public.csw_profiles
  ADD COLUMN IF NOT EXISTS headline text NOT NULL DEFAULT '' CHECK (char_length(headline) <= 200),
  ADD COLUMN IF NOT EXISTS bio text NOT NULL DEFAULT '' CHECK (char_length(bio) <= 4000),
  ADD COLUMN IF NOT EXISTS links text NOT NULL DEFAULT '' CHECK (char_length(links) <= 2000),
  ADD COLUMN IF NOT EXISTS profile_updated_at timestamp with time zone;

ALTER TABLE public.csw_school_settings
  ADD COLUMN IF NOT EXISTS coach_profile_updates_enabled boolean NOT NULL DEFAULT true,
  ADD COLUMN IF NOT EXISTS staff_profile_updates_enabled boolean NOT NULL DEFAULT true;

CREATE TABLE IF NOT EXISTS public.csw_team_pages (
  team_id text PRIMARY KEY CHECK (char_length(team_id) BETWEEN 1 AND 100),
  intro text NOT NULL DEFAULT '' CHECK (char_length(intro) <= 1000),
  show_roster boolean NOT NULL DEFAULT true,
  show_announcements boolean NOT NULL DEFAULT true,
  show_schedule boolean NOT NULL DEFAULT true,
  show_stats boolean NOT NULL DEFAULT true,
  updated_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  updated_at timestamp with time zone NOT NULL DEFAULT now()
);

ALTER TABLE public.csw_team_pages ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.csw_team_pages FORCE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.csw_team_pages FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.csw_team_pages TO authenticated;

DROP POLICY IF EXISTS "Staff manage team pages" ON public.csw_team_pages;
CREATE POLICY "Staff manage team pages"
ON public.csw_team_pages FOR ALL TO authenticated
USING (public.is_csw_ad_user() OR public.can_manage_csw_team(team_id))
WITH CHECK (public.is_csw_ad_user() OR public.can_manage_csw_team(team_id));

CREATE TABLE IF NOT EXISTS public.csw_team_announcements (
  id uuid PRIMARY KEY DEFAULT extensions.gen_random_uuid(),
  team_id text NOT NULL CHECK (char_length(team_id) BETWEEN 1 AND 100),
  title text NOT NULL CHECK (char_length(title) BETWEEN 1 AND 160),
  body text NOT NULL CHECK (char_length(body) BETWEEN 1 AND 4000),
  pinned boolean NOT NULL DEFAULT false,
  posted_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  posted_by_name text NOT NULL DEFAULT '' CHECK (char_length(posted_by_name) <= 200),
  published_at timestamp with time zone NOT NULL DEFAULT now(),
  created_at timestamp with time zone NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_csw_team_announcements_team
ON public.csw_team_announcements (team_id, pinned DESC, published_at DESC);

ALTER TABLE public.csw_team_announcements ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.csw_team_announcements FORCE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.csw_team_announcements FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.csw_team_announcements TO authenticated;

DROP POLICY IF EXISTS "Staff manage team announcements" ON public.csw_team_announcements;
CREATE POLICY "Staff manage team announcements"
ON public.csw_team_announcements FOR ALL TO authenticated
USING (public.is_csw_ad_user() OR public.can_manage_csw_team(team_id))
WITH CHECK (public.is_csw_ad_user() OR public.can_manage_csw_team(team_id));

CREATE OR REPLACE FUNCTION public.update_my_profile(
  p_headline text,
  p_bio text,
  p_links text
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $function$
DECLARE
  v_profile public.csw_profiles%ROWTYPE;
  v_settings public.csw_school_settings%ROWTYPE;
  v_headline text := pg_catalog.left(pg_catalog.btrim(COALESCE(p_headline, '')), 200);
  v_bio text := pg_catalog.left(pg_catalog.btrim(COALESCE(p_bio, '')), 4000);
  v_links text := pg_catalog.left(pg_catalog.btrim(COALESCE(p_links, '')), 2000);
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'Sign in to update your profile.' USING ERRCODE = '42501';
  END IF;

  SELECT * INTO v_profile FROM public.csw_profiles WHERE id = auth.uid();
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Profile not found.' USING ERRCODE = 'P0002';
  END IF;

  SELECT * INTO v_settings FROM public.csw_school_settings WHERE id = 'primary';

  IF v_profile.role = 'STUDENT' AND COALESCE(v_settings.student_profile_updates_enabled, true) IS NOT TRUE THEN
    RAISE EXCEPTION 'Student profile updates are turned off.' USING ERRCODE = '42501';
  END IF;
  IF v_profile.role = 'COACH' AND COALESCE(v_settings.coach_profile_updates_enabled, true) IS NOT TRUE THEN
    RAISE EXCEPTION 'Coach profile updates are turned off.' USING ERRCODE = '42501';
  END IF;
  IF v_profile.role IN ('AD', 'NURSE', 'SUPERVISOR') AND COALESCE(v_settings.staff_profile_updates_enabled, true) IS NOT TRUE THEN
    RAISE EXCEPTION 'Staff profile updates are turned off.' USING ERRCODE = '42501';
  END IF;

  UPDATE public.csw_profiles
  SET headline = v_headline,
      bio = v_bio,
      links = v_links,
      profile_updated_at = now()
  WHERE id = auth.uid();

  RETURN pg_catalog.jsonb_build_object(
    'headline', v_headline,
    'bio', v_bio,
    'links', v_links
  );
END;
$function$;

REVOKE ALL ON FUNCTION public.update_my_profile(text, text, text)
FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.update_my_profile(text, text, text)
TO authenticated;

CREATE OR REPLACE FUNCTION public.get_csw_student_team_page(p_team_id text)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $function$
DECLARE
  v_profile public.csw_profiles%ROWTYPE;
  v_team jsonb;
  v_settings public.csw_team_pages%ROWTYPE;
  v_roster jsonb := '[]'::jsonb;
  v_announcements jsonb := '[]'::jsonb;
  v_practices jsonb := '[]'::jsonb;
  v_games jsonb := '[]'::jsonb;
  v_stats jsonb := '[]'::jsonb;
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'Sign in to view your team page.' USING ERRCODE = '42501';
  END IF;

  SELECT * INTO v_profile FROM public.csw_profiles WHERE id = auth.uid();
  IF NOT FOUND OR v_profile.role <> 'STUDENT' THEN
    RAISE EXCEPTION 'Student access required.' USING ERRCODE = '42501';
  END IF;

  IF NOT (pg_catalog.btrim(COALESCE(p_team_id, '')) = ANY(public.csw_user_team_ids())) THEN
    RAISE EXCEPTION 'You are not on this team.' USING ERRCODE = '42501';
  END IF;

  SELECT team.value INTO v_team
  FROM public.csw_forces_state AS state_row
  CROSS JOIN LATERAL pg_catalog.jsonb_array_elements(
    CASE
      WHEN pg_catalog.jsonb_typeof(state_row.payload -> 'teams') = 'array'
        THEN state_row.payload -> 'teams'
      ELSE '[]'::jsonb
    END
  ) AS team(value)
  WHERE state_row.id = 'primary'
    AND team.value ->> 'id' = p_team_id
  LIMIT 1;

  IF v_team IS NULL THEN
    RAISE EXCEPTION 'Team not found.' USING ERRCODE = 'P0002';
  END IF;

  SELECT * INTO v_settings FROM public.csw_team_pages WHERE team_id = p_team_id;
  IF NOT FOUND THEN
    v_settings.show_roster := true;
    v_settings.show_announcements := true;
    v_settings.show_schedule := true;
    v_settings.show_stats := true;
    v_settings.intro := '';
  END IF;

  IF v_settings.show_roster THEN
    SELECT COALESCE(pg_catalog.jsonb_agg(
      pg_catalog.jsonb_build_object(
        'name', player.value ->> 'name',
        'grade', player.value ->> 'grade',
        'number', player.value ->> 'number',
        'position', player.value ->> 'position',
        'title', player.value ->> 'title',
        'headline', COALESCE(profile.headline, ''),
        'bio', COALESCE(profile.bio, ''),
        'links', COALESCE(profile.links, ''),
        'avatarUrl', COALESCE(profile.avatar_url, '')
      )
      ORDER BY player.value ->> 'name'
    ), '[]'::jsonb)
    INTO v_roster
    FROM pg_catalog.jsonb_array_elements(
      CASE
        WHEN pg_catalog.jsonb_typeof(v_team -> 'roster') = 'array'
          THEN v_team -> 'roster'
        ELSE '[]'::jsonb
      END
    ) AS player(value)
    LEFT JOIN public.csw_profiles AS profile
      ON pg_catalog.lower(profile.email) = pg_catalog.lower(COALESCE(player.value ->> 'email', ''))
      AND profile.role = 'STUDENT';
  END IF;

  IF v_settings.show_announcements THEN
    SELECT COALESCE(pg_catalog.jsonb_agg(
      pg_catalog.jsonb_build_object(
        'id', announcement.id,
        'title', announcement.title,
        'body', announcement.body,
        'pinned', announcement.pinned,
        'postedByName', announcement.posted_by_name,
        'publishedAt', announcement.published_at
      )
      ORDER BY announcement.pinned DESC, announcement.published_at DESC
    ), '[]'::jsonb)
    INTO v_announcements
    FROM public.csw_team_announcements AS announcement
    WHERE announcement.team_id = p_team_id;
  END IF;

  IF v_settings.show_schedule THEN
    SELECT COALESCE(pg_catalog.jsonb_agg(practice.value ORDER BY practice.value ->> 'date'), '[]'::jsonb)
    INTO v_practices
    FROM public.csw_forces_state AS state_row
    CROSS JOIN LATERAL pg_catalog.jsonb_array_elements(
      CASE
        WHEN pg_catalog.jsonb_typeof(state_row.payload -> 'practices') = 'array'
          THEN state_row.payload -> 'practices'
        ELSE '[]'::jsonb
      END
    ) AS practice(value)
    WHERE state_row.id = 'primary'
      AND practice.value ->> 'teamId' = p_team_id;

    SELECT COALESCE(pg_catalog.jsonb_agg(game.value ORDER BY game.value ->> 'date'), '[]'::jsonb)
    INTO v_games
    FROM public.csw_forces_state AS state_row
    CROSS JOIN LATERAL pg_catalog.jsonb_array_elements(
      CASE
        WHEN pg_catalog.jsonb_typeof(state_row.payload -> 'games') = 'array'
          THEN state_row.payload -> 'games'
        ELSE '[]'::jsonb
      END
    ) AS game(value)
    WHERE state_row.id = 'primary'
      AND game.value ->> 'teamId' = p_team_id;
  END IF;

  IF v_settings.show_stats THEN
    SELECT COALESCE(pg_catalog.jsonb_agg(
      pg_catalog.jsonb_build_object(
        'studentName', stats.student_name,
        'stats', stats.stats,
        'updatedAt', stats.updated_at
      )
      ORDER BY stats.student_name
    ), '[]'::jsonb)
    INTO v_stats
    FROM public.csw_player_stats AS stats
    WHERE stats.team_id = p_team_id;
  END IF;

  RETURN pg_catalog.jsonb_build_object(
    'team', pg_catalog.jsonb_build_object(
      'id', v_team ->> 'id',
      'name', v_team ->> 'name',
      'coach', v_team ->> 'coach',
      'season', v_team ->> 'season',
      'record', v_team ->> 'record',
      'level', v_team ->> 'level'
    ),
    'intro', v_settings.intro,
    'settings', pg_catalog.jsonb_build_object(
      'showRoster', v_settings.show_roster,
      'showAnnouncements', v_settings.show_announcements,
      'showSchedule', v_settings.show_schedule,
      'showStats', v_settings.show_stats
    ),
    'roster', v_roster,
    'announcements', v_announcements,
    'practices', v_practices,
    'games', v_games,
    'stats', v_stats,
    'statLabels', COALESCE(v_team -> 'statLabels', '[]'::jsonb)
  );
END;
$function$;

REVOKE ALL ON FUNCTION public.get_csw_student_team_page(text)
FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.get_csw_student_team_page(text)
TO authenticated;

NOTIFY pgrst, 'reload schema';
