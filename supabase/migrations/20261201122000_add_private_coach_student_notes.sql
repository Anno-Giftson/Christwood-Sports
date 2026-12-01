CREATE OR REPLACE FUNCTION public.can_manage_staff_student_notes(p_team_id text)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.csw_profiles AS profile
    WHERE profile.id = (SELECT auth.uid())
      AND (
        profile.role = 'AD'
        OR (
          profile.role = 'COACH'
          AND (
            profile.team_id = p_team_id
            OR p_team_id = ANY(coalesce(profile.assigned_team_ids, '{}'::text[]))
          )
        )
      )
  );
$$;

REVOKE ALL ON FUNCTION public.can_manage_staff_student_notes(text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.can_manage_staff_student_notes(text) TO authenticated;

CREATE TABLE public.csw_coach_roster_notes (
  team_id text NOT NULL,
  student_email text NOT NULL,
  note text NOT NULL DEFAULT '' CHECK (length(note) <= 2000),
  updated_by uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (team_id, student_email)
);

ALTER TABLE public.csw_coach_roster_notes ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.csw_coach_roster_notes FORCE ROW LEVEL SECURITY;
REVOKE ALL ON public.csw_coach_roster_notes FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.csw_coach_roster_notes TO authenticated;

CREATE POLICY "Assigned staff manage private roster notes"
ON public.csw_coach_roster_notes
FOR ALL
TO authenticated
USING (public.can_manage_staff_student_notes(team_id))
WITH CHECK (
  public.can_manage_staff_student_notes(team_id)
  AND updated_by = (SELECT auth.uid())
);

CREATE TABLE public.csw_coach_attendance_notes (
  practice_id text NOT NULL,
  team_id text NOT NULL,
  student_email text NOT NULL,
  note text NOT NULL DEFAULT '' CHECK (length(note) <= 2000),
  updated_by uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (practice_id, team_id, student_email)
);

CREATE INDEX csw_coach_attendance_notes_team_id_idx
ON public.csw_coach_attendance_notes (team_id);

ALTER TABLE public.csw_coach_attendance_notes ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.csw_coach_attendance_notes FORCE ROW LEVEL SECURITY;
REVOKE ALL ON public.csw_coach_attendance_notes FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.csw_coach_attendance_notes TO authenticated;

CREATE POLICY "Assigned staff manage private attendance notes"
ON public.csw_coach_attendance_notes
FOR ALL
TO authenticated
USING (public.can_manage_staff_student_notes(team_id))
WITH CHECK (
  public.can_manage_staff_student_notes(team_id)
  AND updated_by = (SELECT auth.uid())
);
