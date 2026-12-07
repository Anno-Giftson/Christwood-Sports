ALTER TABLE public.csw_coach_roster_notes
  ALTER COLUMN updated_by DROP NOT NULL,
  DROP CONSTRAINT csw_coach_roster_notes_updated_by_fkey,
  ADD CONSTRAINT csw_coach_roster_notes_updated_by_fkey
    FOREIGN KEY (updated_by) REFERENCES auth.users(id) ON DELETE SET NULL;

ALTER TABLE public.csw_coach_attendance_notes
  ALTER COLUMN updated_by DROP NOT NULL,
  DROP CONSTRAINT csw_coach_attendance_notes_updated_by_fkey,
  ADD CONSTRAINT csw_coach_attendance_notes_updated_by_fkey
    FOREIGN KEY (updated_by) REFERENCES auth.users(id) ON DELETE SET NULL;
