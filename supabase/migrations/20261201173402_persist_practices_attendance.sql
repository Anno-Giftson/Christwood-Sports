CREATE TABLE public.csw_practices (
  id text PRIMARY KEY,
  team_id text NOT NULL,
  practice_date date NOT NULL,
  practice_time text NOT NULL DEFAULT '' CHECK (char_length(practice_time) <= 120),
  location text NOT NULL DEFAULT '' CHECK (char_length(location) <= 500),
  updated_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (id, team_id)
);

ALTER TABLE public.csw_practices ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.csw_practices FORCE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.csw_practices FROM PUBLIC, anon, authenticated;
GRANT SELECT ON TABLE public.csw_practices TO anon, authenticated;
GRANT INSERT, UPDATE, DELETE ON TABLE public.csw_practices TO authenticated;

CREATE POLICY "Public reads practice schedule"
ON public.csw_practices
FOR SELECT
TO anon, authenticated
USING (true);

CREATE POLICY "Assigned staff manage practices"
ON public.csw_practices
FOR ALL
TO authenticated
USING (public.can_manage_staff_student_notes(team_id))
WITH CHECK (
  public.can_manage_staff_student_notes(team_id)
  AND (updated_by IS NULL OR updated_by = (SELECT auth.uid()))
);

CREATE TABLE public.csw_practice_attendance (
  practice_id text NOT NULL,
  team_id text NOT NULL,
  student_email text NOT NULL
    CHECK (char_length(student_email) <= 320)
    CHECK (pg_catalog.strpos(student_email, '@') > 1),
  status text NOT NULL CHECK (status IN ('Present', 'Tardy', 'Excused', 'Absent')),
  updated_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (practice_id, team_id, student_email),
  FOREIGN KEY (practice_id, team_id)
    REFERENCES public.csw_practices(id, team_id)
    ON DELETE CASCADE
);

CREATE INDEX csw_practice_attendance_team_practice_idx
ON public.csw_practice_attendance (team_id, practice_id);

ALTER TABLE public.csw_practice_attendance ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.csw_practice_attendance FORCE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.csw_practice_attendance FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.csw_practice_attendance TO authenticated;

CREATE POLICY "Assigned staff manage practice attendance"
ON public.csw_practice_attendance
FOR ALL
TO authenticated
USING (public.can_manage_staff_student_notes(team_id))
WITH CHECK (
  public.can_manage_staff_student_notes(team_id)
  AND (updated_by IS NULL OR updated_by = (SELECT auth.uid()))
);

DO $precondition$
DECLARE
  v_invalid_practices bigint;
  v_invalid_attendance bigint;
BEGIN
  WITH practice_source AS (
    SELECT practice.value
    FROM public.csw_forces_state AS state_row
    CROSS JOIN LATERAL pg_catalog.jsonb_array_elements(
      CASE
        WHEN pg_catalog.jsonb_typeof(state_row.payload -> 'practices') = 'array'
          THEN state_row.payload -> 'practices'
        ELSE '[]'::jsonb
      END
    ) AS practice(value)
    WHERE state_row.id = 'primary'
    UNION ALL
    SELECT practice.value
    FROM public.csw_forces_state AS state_row
    CROSS JOIN LATERAL pg_catalog.jsonb_array_elements(
      CASE
        WHEN pg_catalog.jsonb_typeof(state_row.payload -> 'archivedSports') = 'array'
          THEN state_row.payload -> 'archivedSports'
        ELSE '[]'::jsonb
      END
    ) AS archive(value)
    CROSS JOIN LATERAL pg_catalog.jsonb_array_elements(
      CASE
        WHEN pg_catalog.jsonb_typeof(archive.value -> 'practices') = 'array'
          THEN archive.value -> 'practices'
        ELSE '[]'::jsonb
      END
    ) AS practice(value)
    WHERE state_row.id = 'primary'
  )
  SELECT count(*) INTO v_invalid_practices
  FROM practice_source
  WHERE NULLIF(value ->> 'id', '') IS NULL
     OR NULLIF(value ->> 'teamId', '') IS NULL
     OR NULLIF(value ->> 'date', '') IS NULL
     OR (value ->> 'date') !~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$';

  IF v_invalid_practices > 0 THEN
    RAISE EXCEPTION 'Cannot migrate practices: % record(s) have missing or invalid IDs, teams, or dates', v_invalid_practices;
  END IF;

  WITH practice_source AS (
    SELECT practice.value
    FROM public.csw_forces_state AS state_row
    CROSS JOIN LATERAL pg_catalog.jsonb_array_elements(
      CASE
        WHEN pg_catalog.jsonb_typeof(state_row.payload -> 'practices') = 'array'
          THEN state_row.payload -> 'practices'
        ELSE '[]'::jsonb
      END
    ) AS practice(value)
    WHERE state_row.id = 'primary'
    UNION ALL
    SELECT practice.value
    FROM public.csw_forces_state AS state_row
    CROSS JOIN LATERAL pg_catalog.jsonb_array_elements(
      CASE
        WHEN pg_catalog.jsonb_typeof(state_row.payload -> 'archivedSports') = 'array'
          THEN state_row.payload -> 'archivedSports'
        ELSE '[]'::jsonb
      END
    ) AS archive(value)
    CROSS JOIN LATERAL pg_catalog.jsonb_array_elements(
      CASE
        WHEN pg_catalog.jsonb_typeof(archive.value -> 'practices') = 'array'
          THEN archive.value -> 'practices'
        ELSE '[]'::jsonb
      END
    ) AS practice(value)
    WHERE state_row.id = 'primary'
  )
  SELECT
    (
      SELECT count(*)
      FROM practice_source
      WHERE value -> 'attendance' IS NOT NULL
        AND pg_catalog.jsonb_typeof(value -> 'attendance') <> 'object'
    ) +
    (
      SELECT count(*)
      FROM practice_source AS practice
      CROSS JOIN LATERAL pg_catalog.jsonb_each_text(
        CASE
          WHEN pg_catalog.jsonb_typeof(practice.value -> 'attendance') = 'object'
            THEN practice.value -> 'attendance'
          ELSE '{}'::jsonb
        END
      ) AS attendance(key, value)
      WHERE NULLIF(pg_catalog.btrim(attendance.key), '') IS NULL
         OR pg_catalog.strpos(attendance.key, '@') <= 1
         OR attendance.value IS NULL
         OR attendance.value NOT IN ('Present', 'Tardy', 'Excused', 'Absent')
    )
  INTO v_invalid_attendance;

  IF v_invalid_attendance > 0 THEN
    RAISE EXCEPTION 'Cannot migrate attendance: % record(s) have missing students or unsupported statuses', v_invalid_attendance;
  END IF;
END;
$precondition$;

WITH practice_source AS (
  SELECT practice.value
  FROM public.csw_forces_state AS state_row
  CROSS JOIN LATERAL pg_catalog.jsonb_array_elements(
    CASE
      WHEN pg_catalog.jsonb_typeof(state_row.payload -> 'practices') = 'array'
        THEN state_row.payload -> 'practices'
      ELSE '[]'::jsonb
    END
  ) AS practice(value)
  WHERE state_row.id = 'primary'
  UNION ALL
  SELECT practice.value
  FROM public.csw_forces_state AS state_row
  CROSS JOIN LATERAL pg_catalog.jsonb_array_elements(
    CASE
      WHEN pg_catalog.jsonb_typeof(state_row.payload -> 'archivedSports') = 'array'
        THEN state_row.payload -> 'archivedSports'
      ELSE '[]'::jsonb
    END
  ) AS archive(value)
  CROSS JOIN LATERAL pg_catalog.jsonb_array_elements(
    CASE
      WHEN pg_catalog.jsonb_typeof(archive.value -> 'practices') = 'array'
        THEN archive.value -> 'practices'
      ELSE '[]'::jsonb
    END
  ) AS practice(value)
  WHERE state_row.id = 'primary'
),
practice_rows AS (
  SELECT
    value ->> 'id' AS id,
    value ->> 'teamId' AS team_id,
    (value ->> 'date')::date AS practice_date,
    COALESCE(value ->> 'time', '') AS practice_time,
    COALESCE(value ->> 'location', '') AS location
  FROM practice_source
  WHERE NULLIF(value ->> 'id', '') IS NOT NULL
    AND NULLIF(value ->> 'teamId', '') IS NOT NULL
    AND NULLIF(value ->> 'date', '') IS NOT NULL
)
INSERT INTO public.csw_practices (id, team_id, practice_date, practice_time, location)
SELECT id, team_id, practice_date, practice_time, location
FROM practice_rows;

WITH practice_source AS (
  SELECT practice.value
  FROM public.csw_forces_state AS state_row
  CROSS JOIN LATERAL pg_catalog.jsonb_array_elements(
    CASE
      WHEN pg_catalog.jsonb_typeof(state_row.payload -> 'practices') = 'array'
        THEN state_row.payload -> 'practices'
      ELSE '[]'::jsonb
    END
  ) AS practice(value)
  WHERE state_row.id = 'primary'
  UNION ALL
  SELECT practice.value
  FROM public.csw_forces_state AS state_row
  CROSS JOIN LATERAL pg_catalog.jsonb_array_elements(
    CASE
      WHEN pg_catalog.jsonb_typeof(state_row.payload -> 'archivedSports') = 'array'
        THEN state_row.payload -> 'archivedSports'
      ELSE '[]'::jsonb
    END
  ) AS archive(value)
  CROSS JOIN LATERAL pg_catalog.jsonb_array_elements(
    CASE
      WHEN pg_catalog.jsonb_typeof(archive.value -> 'practices') = 'array'
        THEN archive.value -> 'practices'
      ELSE '[]'::jsonb
    END
  ) AS practice(value)
  WHERE state_row.id = 'primary'
)
INSERT INTO public.csw_practice_attendance (
  practice_id,
  team_id,
  student_email,
  status
)
SELECT
  practice.value ->> 'id',
  practice.value ->> 'teamId',
  pg_catalog.lower(pg_catalog.btrim(attendance.key)),
  attendance.value
FROM practice_source AS practice
CROSS JOIN LATERAL pg_catalog.jsonb_each_text(
  CASE
    WHEN pg_catalog.jsonb_typeof(practice.value -> 'attendance') = 'object'
      THEN practice.value -> 'attendance'
    ELSE '{}'::jsonb
  END
) AS attendance(key, value)
WHERE NULLIF(practice.value ->> 'id', '') IS NOT NULL
  AND NULLIF(practice.value ->> 'teamId', '') IS NOT NULL
  AND NULLIF(pg_catalog.btrim(attendance.key), '') IS NOT NULL
  AND attendance.value IN ('Present', 'Tardy', 'Excused', 'Absent');

CREATE TABLE public.csw_audit_log (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  actor_id uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  action text NOT NULL CHECK (action IN ('INSERT', 'UPDATE', 'DELETE')),
  entity text NOT NULL,
  record_id text,
  team_id text,
  occurred_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX csw_audit_log_occurred_at_idx
ON public.csw_audit_log (occurred_at DESC);

ALTER TABLE public.csw_audit_log ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.csw_audit_log FROM PUBLIC, anon, authenticated;
GRANT SELECT ON TABLE public.csw_audit_log TO authenticated;
REVOKE ALL ON SEQUENCE public.csw_audit_log_id_seq FROM PUBLIC, anon, authenticated;

CREATE POLICY "ADs read audit log"
ON public.csw_audit_log
FOR SELECT
TO authenticated
USING (public.is_csw_ad());

CREATE FUNCTION public.csw_audit_row_change()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $function$
DECLARE
  v_row jsonb;
BEGIN
  v_row := CASE WHEN TG_OP = 'DELETE' THEN pg_catalog.to_jsonb(OLD) ELSE pg_catalog.to_jsonb(NEW) END;

  INSERT INTO public.csw_audit_log (actor_id, action, entity, record_id, team_id)
  VALUES (
    (SELECT auth.uid()),
    TG_OP,
    TG_TABLE_NAME,
    COALESCE(v_row ->> 'id', v_row ->> 'student_user_id', v_row ->> 'practice_id'),
    v_row ->> 'team_id'
  );

  IF TG_OP = 'DELETE' THEN
    RETURN OLD;
  END IF;
  RETURN NEW;
END;
$function$;

REVOKE ALL ON FUNCTION public.csw_audit_row_change()
FROM PUBLIC, anon, authenticated;

CREATE TRIGGER audit_csw_profiles
AFTER INSERT OR UPDATE OR DELETE ON public.csw_profiles
FOR EACH ROW EXECUTE FUNCTION public.csw_audit_row_change();

CREATE TRIGGER audit_roster_players
AFTER INSERT OR UPDATE OR DELETE ON public.roster_players
FOR EACH ROW EXECUTE FUNCTION public.csw_audit_row_change();

CREATE TRIGGER audit_csw_games
AFTER INSERT OR UPDATE OR DELETE ON public.csw_games
FOR EACH ROW EXECUTE FUNCTION public.csw_audit_row_change();

CREATE TRIGGER audit_csw_practices
AFTER INSERT OR UPDATE OR DELETE ON public.csw_practices
FOR EACH ROW EXECUTE FUNCTION public.csw_audit_row_change();

CREATE TRIGGER audit_csw_practice_attendance
AFTER INSERT OR UPDATE OR DELETE ON public.csw_practice_attendance
FOR EACH ROW EXECUTE FUNCTION public.csw_audit_row_change();

CREATE TRIGGER audit_csw_forces_state
AFTER INSERT OR UPDATE OR DELETE ON public.csw_forces_state
FOR EACH ROW EXECUTE FUNCTION public.csw_audit_row_change();
