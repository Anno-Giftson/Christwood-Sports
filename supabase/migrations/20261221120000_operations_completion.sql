-- Complete the safety, compliance, travel, equipment, volunteer, gate,
-- offline, scoreboard, and SIS workflows that sit on top of the existing
-- athletics tables. All objects remain scoped to csw_ and use the existing
-- role helpers.

-- ---------------------------------------------------------------------------
-- Compliance / eligibility extensions
-- ---------------------------------------------------------------------------
ALTER TABLE public.csw_athlete_eligibility
  ADD COLUMN IF NOT EXISTS academic_eligible boolean NOT NULL DEFAULT true,
  ADD COLUMN IF NOT EXISTS sis_source text NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS sis_synced_at timestamp with time zone;

ALTER TABLE public.csw_injury_reports
  ADD COLUMN IF NOT EXISTS mechanism text NOT NULL DEFAULT '' CHECK (char_length(mechanism) <= 500),
  ADD COLUMN IF NOT EXISTS availability text NOT NULL DEFAULT 'available'
    CHECK (availability IN ('available', 'limited', 'out', 'return_to_play_pending')),
  ADD COLUMN IF NOT EXISTS follow_up_on date;

ALTER TABLE public.csw_weather_decisions
  ADD COLUMN IF NOT EXISTS recorded_by_name text NOT NULL DEFAULT '' CHECK (char_length(recorded_by_name) <= 200);

ALTER TABLE public.csw_match_day
  ADD COLUMN IF NOT EXISTS stream_embed_url text NOT NULL DEFAULT '' CHECK (char_length(stream_embed_url) <= 1000);

ALTER TABLE public.csw_big_events
  ADD COLUMN IF NOT EXISTS ticket_url text NOT NULL DEFAULT '' CHECK (char_length(ticket_url) <= 1000);

ALTER TABLE public.csw_volunteer_signups
  ADD COLUMN IF NOT EXISTS availability text NOT NULL DEFAULT '' CHECK (char_length(availability) <= 500),
  ADD COLUMN IF NOT EXISTS clearance_notes text NOT NULL DEFAULT '' CHECK (char_length(clearance_notes) <= 2000),
  ADD COLUMN IF NOT EXISTS clearance_document_path text,
  ADD COLUMN IF NOT EXISTS clearance_document_name text NOT NULL DEFAULT '';

ALTER TABLE public.csw_game_volunteers
  ADD COLUMN IF NOT EXISTS clearance_status text NOT NULL DEFAULT 'pending'
    CHECK (clearance_status IN ('not_required', 'pending', 'verified', 'rejected', 'expired')),
  ADD COLUMN IF NOT EXISTS clearance_expires_on date,
  ADD COLUMN IF NOT EXISTS clearance_verified_at timestamp with time zone,
  ADD COLUMN IF NOT EXISTS availability text NOT NULL DEFAULT '' CHECK (char_length(availability) <= 500);

ALTER TABLE public.csw_equipment
  ADD COLUMN IF NOT EXISTS purchase_status text NOT NULL DEFAULT 'none'
    CHECK (purchase_status IN ('none', 'requested', 'approved', 'ordered', 'received')),
  ADD COLUMN IF NOT EXISTS low_stock_notified_at timestamp with time zone;

ALTER TABLE public.csw_equipment_checkouts
  ADD COLUMN IF NOT EXISTS return_status text NOT NULL DEFAULT 'returned'
    CHECK (return_status IN ('returned', 'damaged', 'lost', 'maintenance'));

-- Medical details are separated from the coach-facing availability record.
CREATE TABLE IF NOT EXISTS public.csw_injury_medical (
  injury_id uuid PRIMARY KEY REFERENCES public.csw_injury_reports(id) ON DELETE CASCADE,
  mechanism text NOT NULL DEFAULT '' CHECK (char_length(mechanism) <= 500),
  diagnosis text NOT NULL DEFAULT '' CHECK (char_length(diagnosis) <= 2000),
  treatment text NOT NULL DEFAULT '' CHECK (char_length(treatment) <= 2000),
  medical_notes text NOT NULL DEFAULT '' CHECK (char_length(medical_notes) <= 4000),
  nurse_clearance_status text NOT NULL DEFAULT 'pending'
    CHECK (nurse_clearance_status IN ('not_required', 'pending', 'cleared', 'denied')),
  nurse_cleared_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  nurse_cleared_at timestamp with time zone,
  follow_up_on date,
  follow_up_note text NOT NULL DEFAULT '' CHECK (char_length(follow_up_note) <= 2000),
  created_at timestamp with time zone NOT NULL DEFAULT now(),
  updated_at timestamp with time zone NOT NULL DEFAULT now()
);

INSERT INTO public.csw_injury_medical (injury_id, mechanism, treatment, medical_notes, created_at, updated_at)
SELECT id, mechanism, treatment, notes, created_at, updated_at
FROM public.csw_injury_reports
ON CONFLICT (injury_id) DO NOTHING;

ALTER TABLE public.csw_injury_medical ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.csw_injury_medical FORCE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.csw_injury_medical FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.csw_injury_medical TO authenticated;

DROP POLICY IF EXISTS "Nurses and ADs manage injury medical detail" ON public.csw_injury_medical;
CREATE POLICY "Nurses and ADs manage injury medical detail"
ON public.csw_injury_medical FOR ALL TO authenticated
USING (public.is_csw_ad_user() OR public.is_csw_nurse_user())
WITH CHECK (public.is_csw_ad_user() OR public.is_csw_nurse_user());

-- Payments are recorded per athlete so the compliance center can show a real
-- paid/unpaid status instead of treating every posted fee as outstanding.
CREATE TABLE IF NOT EXISTS public.csw_payment_records (
  id uuid PRIMARY KEY DEFAULT extensions.gen_random_uuid(),
  obligation_id uuid NOT NULL REFERENCES public.csw_payment_obligations(id) ON DELETE CASCADE,
  team_id text NOT NULL CHECK (char_length(team_id) BETWEEN 1 AND 100),
  student_email text NOT NULL CHECK (char_length(student_email) BETWEEN 3 AND 320),
  status text NOT NULL DEFAULT 'unpaid'
    CHECK (status IN ('unpaid', 'partial', 'paid', 'waived')),
  amount_paid_cents integer NOT NULL DEFAULT 0 CHECK (amount_paid_cents >= 0),
  paid_at timestamp with time zone,
  notes text NOT NULL DEFAULT '' CHECK (char_length(notes) <= 2000),
  updated_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  updated_at timestamp with time zone NOT NULL DEFAULT now(),
  UNIQUE (obligation_id, student_email)
);

CREATE INDEX IF NOT EXISTS idx_csw_payment_records_student
ON public.csw_payment_records (lower(student_email), team_id);

ALTER TABLE public.csw_payment_records ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.csw_payment_records FORCE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.csw_payment_records FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.csw_payment_records TO authenticated;

DROP POLICY IF EXISTS "Staff read team payment records" ON public.csw_payment_records;
CREATE POLICY "Staff read team payment records"
ON public.csw_payment_records FOR SELECT TO authenticated
USING (public.is_csw_ad_user() OR public.is_csw_nurse_user() OR public.csw_can_manage_any_team(ARRAY[team_id]));

DROP POLICY IF EXISTS "ADs manage payment records" ON public.csw_payment_records;
CREATE POLICY "ADs manage payment records"
ON public.csw_payment_records FOR ALL TO authenticated
USING (public.is_csw_ad_user())
WITH CHECK (public.is_csw_ad_user());

-- Travel consent with authorized pickup people and transport mode.
CREATE TABLE IF NOT EXISTS public.csw_travel_consents (
  id uuid PRIMARY KEY DEFAULT extensions.gen_random_uuid(),
  game_id uuid NOT NULL REFERENCES public.csw_games(id) ON DELETE CASCADE,
  team_id text NOT NULL CHECK (char_length(team_id) BETWEEN 1 AND 100),
  student_email text NOT NULL CHECK (char_length(student_email) BETWEEN 3 AND 320),
  student_name text NOT NULL DEFAULT '' CHECK (char_length(student_name) <= 200),
  parent_id uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  guardian_name text NOT NULL DEFAULT '' CHECK (char_length(guardian_name) <= 200),
  transport_mode text NOT NULL DEFAULT 'bus'
    CHECK (transport_mode IN ('bus', 'parent_dropoff', 'parent_pickup', 'other')),
  authorized_pickups jsonb NOT NULL DEFAULT '[]'::jsonb
    CHECK (jsonb_typeof(authorized_pickups) = 'array' AND pg_column_size(authorized_pickups) <= 10000),
  signature_name text NOT NULL DEFAULT '' CHECK (char_length(signature_name) <= 200),
  signed_at timestamp with time zone,
  notes text NOT NULL DEFAULT '' CHECK (char_length(notes) <= 2000),
  created_at timestamp with time zone NOT NULL DEFAULT now(),
  updated_at timestamp with time zone NOT NULL DEFAULT now(),
  UNIQUE (game_id, student_email)
);

CREATE INDEX IF NOT EXISTS idx_csw_travel_consents_team_game
ON public.csw_travel_consents (team_id, game_id, student_email);

ALTER TABLE public.csw_travel_consents ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.csw_travel_consents FORCE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.csw_travel_consents FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.csw_travel_consents TO authenticated;

DROP POLICY IF EXISTS "Families manage linked travel consent" ON public.csw_travel_consents;
CREATE POLICY "Families manage linked travel consent"
ON public.csw_travel_consents FOR ALL TO authenticated
USING (public.is_csw_parent_for_student(student_email))
WITH CHECK (public.is_csw_parent_for_student(student_email));

DROP POLICY IF EXISTS "Staff read team travel consent" ON public.csw_travel_consents;
CREATE POLICY "Staff read team travel consent"
ON public.csw_travel_consents FOR SELECT TO authenticated
USING (public.is_csw_ad_user() OR public.is_csw_nurse_user() OR public.csw_can_manage_any_team(ARRAY[team_id]));

-- ---------------------------------------------------------------------------
-- Equipment damage and purchasing
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.csw_equipment_damage_reports (
  id uuid PRIMARY KEY DEFAULT extensions.gen_random_uuid(),
  equipment_id uuid NOT NULL REFERENCES public.csw_equipment(id) ON DELETE CASCADE,
  checkout_id uuid REFERENCES public.csw_equipment_checkouts(id) ON DELETE SET NULL,
  team_id text NOT NULL CHECK (char_length(team_id) BETWEEN 1 AND 100),
  reported_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  condition text NOT NULL DEFAULT '' CHECK (char_length(condition) <= 200),
  damage_notes text NOT NULL DEFAULT '' CHECK (char_length(damage_notes) <= 2000),
  photo_path text CHECK (photo_path IS NULL OR char_length(photo_path) <= 1000),
  photo_name text NOT NULL DEFAULT '' CHECK (char_length(photo_name) <= 260),
  replacement_cost_cents integer CHECK (replacement_cost_cents IS NULL OR replacement_cost_cents >= 0),
  status text NOT NULL DEFAULT 'open'
    CHECK (status IN ('open', 'repair', 'replaced', 'closed')),
  created_at timestamp with time zone NOT NULL DEFAULT now(),
  resolved_at timestamp with time zone
);

CREATE INDEX IF NOT EXISTS idx_csw_equipment_damage_team
ON public.csw_equipment_damage_reports (team_id, created_at DESC);

ALTER TABLE public.csw_equipment_damage_reports ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.csw_equipment_damage_reports FORCE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.csw_equipment_damage_reports FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.csw_equipment_damage_reports TO authenticated;

DROP POLICY IF EXISTS "Staff manage equipment damage" ON public.csw_equipment_damage_reports;
CREATE POLICY "Staff manage equipment damage"
ON public.csw_equipment_damage_reports FOR ALL TO authenticated
USING (public.is_csw_ad_user() OR public.csw_can_manage_any_team(ARRAY[team_id]))
WITH CHECK (public.is_csw_ad_user() OR public.csw_can_manage_any_team(ARRAY[team_id]));

CREATE TABLE IF NOT EXISTS public.csw_equipment_purchase_requests (
  id uuid PRIMARY KEY DEFAULT extensions.gen_random_uuid(),
  equipment_id uuid REFERENCES public.csw_equipment(id) ON DELETE SET NULL,
  team_id text NOT NULL CHECK (char_length(team_id) BETWEEN 1 AND 100),
  item_name text NOT NULL CHECK (char_length(item_name) BETWEEN 1 AND 200),
  quantity integer NOT NULL DEFAULT 1 CHECK (quantity BETWEEN 1 AND 100000),
  estimated_cost_cents integer CHECK (estimated_cost_cents IS NULL OR estimated_cost_cents >= 0),
  status text NOT NULL DEFAULT 'requested'
    CHECK (status IN ('requested', 'approved', 'ordered', 'received', 'cancelled')),
  notes text NOT NULL DEFAULT '' CHECK (char_length(notes) <= 2000),
  requested_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  created_at timestamp with time zone NOT NULL DEFAULT now(),
  updated_at timestamp with time zone NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_csw_equipment_purchase_team
ON public.csw_equipment_purchase_requests (team_id, status, created_at DESC);

ALTER TABLE public.csw_equipment_purchase_requests ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.csw_equipment_purchase_requests FORCE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.csw_equipment_purchase_requests FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.csw_equipment_purchase_requests TO authenticated;

DROP POLICY IF EXISTS "Staff manage equipment purchases" ON public.csw_equipment_purchase_requests;
CREATE POLICY "Staff manage equipment purchases"
ON public.csw_equipment_purchase_requests FOR ALL TO authenticated
USING (public.is_csw_ad_user() OR public.csw_can_manage_any_team(ARRAY[team_id]))
WITH CHECK (public.is_csw_ad_user() OR public.csw_can_manage_any_team(ARRAY[team_id]));

-- ---------------------------------------------------------------------------
-- Reminder ledgers and SIS settings
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.csw_physical_reminder_log (
  student_email text NOT NULL CHECK (char_length(student_email) BETWEEN 3 AND 320),
  threshold_days integer NOT NULL CHECK (threshold_days IN (1, 7, 30, 60)),
  expires_on date NOT NULL,
  sent_at timestamp with time zone NOT NULL DEFAULT now(),
  PRIMARY KEY (student_email, threshold_days, expires_on)
);

ALTER TABLE public.csw_physical_reminder_log ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.csw_physical_reminder_log FORCE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.csw_physical_reminder_log FROM PUBLIC, anon, authenticated;
GRANT SELECT ON TABLE public.csw_physical_reminder_log TO authenticated;

DROP POLICY IF EXISTS "ADs read physical reminder log" ON public.csw_physical_reminder_log;
CREATE POLICY "ADs read physical reminder log"
ON public.csw_physical_reminder_log FOR SELECT TO authenticated
USING (public.is_csw_ad_user());

CREATE TABLE IF NOT EXISTS public.csw_injury_reminder_log (
  injury_id uuid NOT NULL REFERENCES public.csw_injury_reports(id) ON DELETE CASCADE,
  follow_up_on date NOT NULL,
  sent_at timestamp with time zone NOT NULL DEFAULT now(),
  PRIMARY KEY (injury_id, follow_up_on)
);

ALTER TABLE public.csw_injury_reminder_log ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.csw_injury_reminder_log FORCE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.csw_injury_reminder_log FROM PUBLIC, anon, authenticated;
GRANT SELECT ON TABLE public.csw_injury_reminder_log TO authenticated;

DROP POLICY IF EXISTS "Safety staff read injury reminder log" ON public.csw_injury_reminder_log;
CREATE POLICY "Safety staff read injury reminder log"
ON public.csw_injury_reminder_log FOR SELECT TO authenticated
USING (public.is_csw_ad_user() OR public.is_csw_nurse_user());

CREATE TABLE IF NOT EXISTS public.csw_sis_sync_settings (
  id boolean PRIMARY KEY DEFAULT true CHECK (id = true),
  provider text NOT NULL DEFAULT 'csv'
    CHECK (provider IN ('csv', 'google_classroom')),
  csv_url text NOT NULL DEFAULT '' CHECK (char_length(csv_url) <= 2000),
  google_classroom_course_id text NOT NULL DEFAULT '' CHECK (char_length(google_classroom_course_id) <= 200),
  last_sync_at timestamp with time zone,
  last_sync_status text NOT NULL DEFAULT '' CHECK (char_length(last_sync_status) <= 40),
  last_sync_message text NOT NULL DEFAULT '' CHECK (char_length(last_sync_message) <= 2000),
  updated_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  updated_at timestamp with time zone NOT NULL DEFAULT now()
);

ALTER TABLE public.csw_sis_sync_settings ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.csw_sis_sync_settings FORCE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.csw_sis_sync_settings FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.csw_sis_sync_settings TO authenticated;

DROP POLICY IF EXISTS "ADs manage SIS sync settings" ON public.csw_sis_sync_settings;
CREATE POLICY "ADs manage SIS sync settings"
ON public.csw_sis_sync_settings FOR ALL TO authenticated
USING (public.is_csw_ad_user())
WITH CHECK (public.is_csw_ad_user());

-- ---------------------------------------------------------------------------
-- Compliance RPC
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.get_csw_athlete_compliance()
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $function$
DECLARE
  v_is_ad boolean := public.is_csw_ad_user();
  v_is_nurse boolean := public.is_csw_nurse_user();
  v_team_ids text[];
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'Sign in to view athlete compliance.' USING ERRCODE = '42501';
  END IF;

  SELECT COALESCE(array_agg(DISTINCT team_id), ARRAY[]::text[])
  INTO v_team_ids
  FROM (
    SELECT unnest(COALESCE(profile.assigned_team_ids, ARRAY[]::text[])) AS team_id
    FROM public.csw_profiles AS profile
    WHERE profile.id = auth.uid() AND profile.role = 'COACH'
    UNION ALL
    SELECT profile.team_id
    FROM public.csw_profiles AS profile
    WHERE profile.id = auth.uid() AND profile.role = 'COACH' AND profile.team_id IS NOT NULL
  ) AS teams;

  IF NOT (v_is_ad OR v_is_nurse OR cardinality(v_team_ids) > 0) THEN
    RAISE EXCEPTION 'Only safety staff can view athlete compliance.' USING ERRCODE = '42501';
  END IF;

  RETURN COALESCE((
    SELECT pg_catalog.jsonb_agg(row_data ORDER BY row_data ->> 'studentName')
    FROM (
      SELECT pg_catalog.jsonb_build_object(
        'id', eligibility.id,
        'studentEmail', eligibility.student_email,
        'studentName', eligibility.student_name,
        'grade', eligibility.grade,
        'teamIds', eligibility.team_ids,
        'physicalStatus', eligibility.physical_status,
        'physicalDate', CASE WHEN v_is_ad OR v_is_nurse THEN eligibility.physical_date ELSE NULL END,
        'physicalExpiresOn', eligibility.physical_expires_on,
        'physicalDays', CASE WHEN eligibility.physical_expires_on IS NULL THEN NULL ELSE eligibility.physical_expires_on - current_date END,
        'mediaConsent', eligibility.media_consent,
        'emergencyContactConfirmed', (eligibility.emergency_contact_name <> '' AND eligibility.emergency_contact_phone <> ''),
        'emergencyContactName', CASE WHEN v_is_ad OR v_is_nurse THEN eligibility.emergency_contact_name ELSE '' END,
        'emergencyContactPhone', CASE WHEN v_is_ad OR v_is_nurse THEN eligibility.emergency_contact_phone ELSE '' END,
        'academicEligible', eligibility.academic_eligible,
        'sisSource', eligibility.sis_source,
        'sisSyncedAt', eligibility.sis_synced_at,
        'notes', CASE WHEN v_is_ad OR v_is_nurse THEN eligibility.notes ELSE '' END,
        'medicalDetail', (v_is_ad OR v_is_nurse),
        'formsRequired', (
          SELECT count(*)
          FROM public.csw_forces_state AS state_row
          CROSS JOIN LATERAL pg_catalog.jsonb_array_elements(
            CASE WHEN pg_catalog.jsonb_typeof(state_row.payload -> 'teamForms') = 'array'
              THEN state_row.payload -> 'teamForms' ELSE '[]'::jsonb END
          ) AS form(value)
          WHERE state_row.id = 'primary'
            AND form.value ->> 'teamId' = ANY(eligibility.team_ids)
            AND COALESCE(form.value ->> 'closesAt', '') >= pg_catalog.to_char(pg_catalog.now(), 'YYYY-MM-DD')
        ),
        'formsSubmitted', (
          SELECT count(DISTINCT submission.form_id)
          FROM public.csw_team_form_submissions AS submission
          WHERE submission.team_id = ANY(eligibility.team_ids)
            AND (
              pg_catalog.lower(COALESCE(submission.submitted_by, '')) LIKE '%' || pg_catalog.lower(eligibility.student_email) || '%'
              OR (eligibility.student_name <> '' AND pg_catalog.lower(COALESCE(submission.submitted_by, '')) LIKE '%' || pg_catalog.lower(eligibility.student_name) || '%')
            )
        ),
        'paymentStatus', (
          SELECT CASE
            WHEN count(obligation.id) = 0 THEN 'not_required'
            WHEN bool_and(COALESCE(record.status, 'unpaid') IN ('paid', 'waived')) THEN 'paid'
            WHEN bool_or(COALESCE(record.status, 'unpaid') = 'partial') THEN 'partial'
            WHEN bool_or(obligation.due_date IS NOT NULL AND obligation.due_date < current_date AND COALESCE(record.status, 'unpaid') = 'unpaid') THEN 'overdue'
            ELSE 'unpaid'
          END
          FROM public.csw_payment_obligations AS obligation
          LEFT JOIN public.csw_payment_records AS record
            ON record.obligation_id = obligation.id
           AND pg_catalog.lower(record.student_email) = pg_catalog.lower(eligibility.student_email)
          WHERE obligation.active = true
            AND obligation.team_id = ANY(eligibility.team_ids)
        ),
        'paymentDueCents', (
          SELECT COALESCE(sum(obligation.amount_cents), 0)
          FROM public.csw_payment_obligations AS obligation
          LEFT JOIN public.csw_payment_records AS record
            ON record.obligation_id = obligation.id
           AND pg_catalog.lower(record.student_email) = pg_catalog.lower(eligibility.student_email)
          WHERE obligation.active = true
            AND obligation.team_id = ANY(eligibility.team_ids)
            AND COALESCE(record.status, 'unpaid') NOT IN ('paid', 'waived')
        ),
        'volunteerClearance', COALESCE((
          SELECT CASE
            WHEN bool_or(signup.clearance_status = 'rejected') THEN 'rejected'
            WHEN bool_or(signup.clearance_status = 'expired' OR (signup.clearance_status = 'verified' AND signup.clearance_expires_on IS NOT NULL AND signup.clearance_expires_on < current_date)) THEN 'expired'
            WHEN bool_or(signup.clearance_status = 'verified') THEN 'verified'
            WHEN bool_or(signup.clearance_status = 'pending') THEN 'pending'
            ELSE 'not_required'
          END
          FROM public.csw_volunteer_signups AS signup
          WHERE signup.team_id = ANY(eligibility.team_ids)
            AND pg_catalog.lower(signup.email) IN (
              SELECT pg_catalog.lower(parent.email)
              FROM public.csw_parent_profiles AS parent
              JOIN public.csw_parent_links AS link ON link.parent_id = parent.id
              WHERE pg_catalog.lower(link.student_email) = pg_catalog.lower(eligibility.student_email)
            )
        ), 'not_required')
      ) AS row_data
      FROM public.csw_athlete_eligibility AS eligibility
      WHERE v_is_ad OR v_is_nurse OR eligibility.team_ids && v_team_ids
    ) AS rows
  ), '[]'::jsonb);
END;
$function$;

REVOKE ALL ON FUNCTION public.get_csw_athlete_compliance() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.get_csw_athlete_compliance() TO authenticated;

-- ---------------------------------------------------------------------------
-- Injury availability / medical workflow
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.get_csw_injury_availability()
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $function$
DECLARE
  v_is_ad boolean := public.is_csw_ad_user();
  v_is_nurse boolean := public.is_csw_nurse_user();
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'Sign in to view injury availability.' USING ERRCODE = '42501';
  END IF;
  IF NOT (v_is_ad OR v_is_nurse OR EXISTS (
    SELECT 1 FROM public.csw_profiles WHERE id = auth.uid() AND role = 'COACH'
  )) THEN
    RAISE EXCEPTION 'Only safety staff can view injury availability.' USING ERRCODE = '42501';
  END IF;

  RETURN COALESCE((
    SELECT pg_catalog.jsonb_agg(pg_catalog.jsonb_build_object(
      'id', report.id,
      'teamId', report.team_id,
      'studentEmail', report.student_email,
      'studentName', report.student_name,
      'incidentDate', report.incident_date,
      'incidentType', report.incident_type,
      'bodyArea', report.body_area,
      'severity', report.severity,
      'status', report.status,
      'availability', report.availability,
      'mechanism', report.mechanism,
      'parentNotified', report.parent_notified,
      'returnToPlayDate', report.return_to_play_date,
      'followUpOn', COALESCE(medical.follow_up_on, report.follow_up_on),
      'reportedByName', report.reported_by_name,
      'createdAt', report.created_at,
      'medical', CASE WHEN v_is_ad OR v_is_nurse THEN pg_catalog.jsonb_build_object(
        'diagnosis', COALESCE(medical.diagnosis, ''),
        'treatment', COALESCE(medical.treatment, ''),
        'medicalNotes', COALESCE(medical.medical_notes, ''),
        'nurseClearanceStatus', COALESCE(medical.nurse_clearance_status, 'pending'),
        'nurseClearedAt', medical.nurse_cleared_at,
        'followUpOn', medical.follow_up_on,
        'followUpNote', COALESCE(medical.follow_up_note, '')
      ) ELSE NULL END
    ) ORDER BY report.incident_date DESC, report.created_at DESC)
    FROM public.csw_injury_reports AS report
    LEFT JOIN public.csw_injury_medical AS medical ON medical.injury_id = report.id
    WHERE v_is_ad OR v_is_nurse OR public.csw_can_manage_any_team(ARRAY[report.team_id])
  ), '[]'::jsonb);
END;
$function$;

REVOKE ALL ON FUNCTION public.get_csw_injury_availability() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.get_csw_injury_availability() TO authenticated;

CREATE OR REPLACE FUNCTION public.clear_csw_injury_return_to_play(
  p_injury_id uuid,
  p_availability text,
  p_note text DEFAULT ''
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $function$
DECLARE
  v_report public.csw_injury_reports%ROWTYPE;
BEGIN
  IF NOT (public.is_csw_ad_user() OR public.is_csw_nurse_user()) THEN
    RAISE EXCEPTION 'Only a nurse or Athletic Director can clear return to play.' USING ERRCODE = '42501';
  END IF;
  IF p_availability NOT IN ('available', 'limited', 'out', 'return_to_play_pending') THEN
    RAISE EXCEPTION 'Invalid availability status.' USING ERRCODE = 'P0001';
  END IF;

  SELECT * INTO v_report FROM public.csw_injury_reports WHERE id = p_injury_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Injury report not found.' USING ERRCODE = 'P0002';
  END IF;

  UPDATE public.csw_injury_reports
  SET availability = p_availability,
      status = CASE
        WHEN p_availability = 'available' THEN 'closed'
        WHEN p_availability = 'return_to_play_pending' THEN 'return_to_play'
        ELSE 'monitoring'
      END,
      return_to_play_date = CASE WHEN p_availability = 'available' THEN current_date ELSE return_to_play_date END,
      updated_at = now()
  WHERE id = p_injury_id;

  INSERT INTO public.csw_injury_medical (
    injury_id, nurse_clearance_status, nurse_cleared_by, nurse_cleared_at, follow_up_note
  ) VALUES (
    p_injury_id,
    CASE WHEN p_availability = 'available' THEN 'cleared' WHEN p_availability = 'out' THEN 'denied' ELSE 'pending' END,
    auth.uid(),
    now(),
    pg_catalog.left(COALESCE(p_note, ''), 2000)
  )
  ON CONFLICT (injury_id) DO UPDATE
  SET nurse_clearance_status = EXCLUDED.nurse_clearance_status,
      nurse_cleared_by = EXCLUDED.nurse_cleared_by,
      nurse_cleared_at = EXCLUDED.nurse_cleared_at,
      follow_up_note = EXCLUDED.follow_up_note,
      updated_at = now();

  RETURN pg_catalog.jsonb_build_object('ok', true, 'availability', p_availability);
END;
$function$;

REVOKE ALL ON FUNCTION public.clear_csw_injury_return_to_play(uuid, text, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.clear_csw_injury_return_to_play(uuid, text, text) TO authenticated;

CREATE OR REPLACE FUNCTION public.get_csw_injury_trends()
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $function$
BEGIN
  IF NOT public.is_csw_ad_user() THEN
    RAISE EXCEPTION 'Only an Athletic Director can view injury trends.' USING ERRCODE = '42501';
  END IF;

  RETURN pg_catalog.jsonb_build_object(
    'byMonth', COALESCE((
      SELECT pg_catalog.jsonb_agg(pg_catalog.jsonb_build_object('month', month_key, 'count', count_value) ORDER BY month_key)
      FROM (
        SELECT pg_catalog.to_char(date_trunc('month', incident_date), 'YYYY-MM') AS month_key,
               count(*) AS count_value
        FROM public.csw_injury_reports
        WHERE incident_date >= current_date - interval '6 months'
        GROUP BY 1
      ) AS months
    ), '[]'::jsonb),
    'bySeverity', COALESCE((
      SELECT pg_catalog.jsonb_object_agg(severity, count_value)
      FROM (SELECT severity, count(*) AS count_value FROM public.csw_injury_reports GROUP BY severity) AS rows
    ), '{}'::jsonb),
    'byStatus', COALESCE((
      SELECT pg_catalog.jsonb_object_agg(status, count_value)
      FROM (SELECT status, count(*) AS count_value FROM public.csw_injury_reports GROUP BY status) AS rows
    ), '{}'::jsonb),
    'byTeam', COALESCE((
      SELECT pg_catalog.jsonb_agg(pg_catalog.jsonb_build_object('teamId', team_id, 'count', count_value) ORDER BY count_value DESC)
      FROM (SELECT team_id, count(*) AS count_value FROM public.csw_injury_reports GROUP BY team_id) AS rows
    ), '[]'::jsonb)
  );
END;
$function$;

REVOKE ALL ON FUNCTION public.get_csw_injury_trends() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.get_csw_injury_trends() TO authenticated;

-- ---------------------------------------------------------------------------
-- Reminder jobs
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.csw_send_physical_reminders()
RETURNS integer
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $function$
DECLARE
  v_row record;
  v_threshold integer;
  v_sent integer := 0;
BEGIN
  FOR v_row IN
    SELECT eligibility.student_email, eligibility.student_name, eligibility.team_ids, eligibility.physical_expires_on
    FROM public.csw_athlete_eligibility AS eligibility
    WHERE eligibility.physical_expires_on IS NOT NULL
      AND eligibility.physical_status NOT IN ('waived')
  LOOP
    FOREACH v_threshold IN ARRAY ARRAY[60, 30, 7, 1]
    LOOP
      CONTINUE WHEN v_row.physical_expires_on <> current_date + v_threshold;
      CONTINUE WHEN EXISTS (
        SELECT 1 FROM public.csw_physical_reminder_log
        WHERE student_email = v_row.student_email
          AND threshold_days = v_threshold
          AND expires_on = v_row.physical_expires_on
      );

      INSERT INTO public.csw_physical_reminder_log (student_email, threshold_days, expires_on)
      VALUES (v_row.student_email, v_threshold, v_row.physical_expires_on);

      INSERT INTO public.csw_user_notifications (user_id, kind, title, body, link)
      SELECT link.parent_id,
             'physical_expiry',
             'Physical expires in ' || v_threshold || CASE WHEN v_threshold = 1 THEN ' day' ELSE ' days' END,
             pg_catalog.left(COALESCE(v_row.student_name, v_row.student_email) || '''s physical expires on ' || v_row.physical_expires_on::text || '.', 1000),
             './?view=parent'
      FROM public.csw_parent_links AS link
      WHERE pg_catalog.lower(link.student_email) = pg_catalog.lower(v_row.student_email);

      PERFORM public.csw_notify_team_staff(
        team_id,
        'physical_expiry',
        'Physical expires in ' || v_threshold || CASE WHEN v_threshold = 1 THEN ' day' ELSE ' days' END,
        pg_catalog.left(COALESCE(v_row.student_name, v_row.student_email) || ' · physical expires ' || v_row.physical_expires_on::text, 1000),
        './?admin=compliance'
      )
      FROM unnest(v_row.team_ids) AS team_id;

      v_sent := v_sent + 1;
    END LOOP;
  END LOOP;
  RETURN v_sent;
END;
$function$;

REVOKE ALL ON FUNCTION public.csw_send_physical_reminders() FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION public.csw_send_injury_followups()
RETURNS integer
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $function$
DECLARE
  v_row record;
  v_sent integer := 0;
BEGIN
  FOR v_row IN
    SELECT report.id, report.team_id, report.student_email, report.student_name,
           COALESCE(medical.follow_up_on, report.follow_up_on) AS follow_up_on
    FROM public.csw_injury_reports AS report
    LEFT JOIN public.csw_injury_medical AS medical ON medical.injury_id = report.id
    WHERE COALESCE(medical.follow_up_on, report.follow_up_on) <= current_date
      AND report.status <> 'closed'
  LOOP
    CONTINUE WHEN EXISTS (
      SELECT 1 FROM public.csw_injury_reminder_log
      WHERE injury_id = v_row.id AND follow_up_on = v_row.follow_up_on
    );

    INSERT INTO public.csw_injury_reminder_log (injury_id, follow_up_on)
    VALUES (v_row.id, v_row.follow_up_on);

    PERFORM public.csw_notify_team_staff(
      v_row.team_id,
      'injury_followup',
      'Injury follow-up due',
      pg_catalog.left(COALESCE(v_row.student_name, v_row.student_email) || ' needs a return-to-play follow-up today.', 1000),
      './?admin=safety'
    );

    INSERT INTO public.csw_user_notifications (user_id, kind, title, body, link)
    SELECT link.parent_id,
           'injury_followup',
           'Athlete follow-up today',
           pg_catalog.left(COALESCE(v_row.student_name, v_row.student_email) || ' has a scheduled athletics follow-up today.', 1000),
           './?view=parent'
    FROM public.csw_parent_links AS link
    WHERE pg_catalog.lower(link.student_email) = pg_catalog.lower(v_row.student_email);

    v_sent := v_sent + 1;
  END LOOP;
  RETURN v_sent;
END;
$function$;

REVOKE ALL ON FUNCTION public.csw_send_injury_followups() FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION public.csw_send_equipment_maintenance_reminders()
RETURNS integer
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $function$
DECLARE
  v_row record;
  v_sent integer := 0;
BEGIN
  FOR v_row IN
    SELECT id, team_id, name, maintenance_due_on
    FROM public.csw_equipment
    WHERE maintenance_due_on IS NOT NULL
      AND maintenance_due_on <= current_date + 7
      AND status <> 'retired'
  LOOP
    PERFORM public.csw_notify_team_staff(
      v_row.team_id,
      'equipment_maintenance',
      'Equipment maintenance due',
      pg_catalog.left(v_row.name || ' is due for service on ' || v_row.maintenance_due_on::text || '.', 1000),
      './?admin=teamops'
    );
    v_sent := v_sent + 1;
  END LOOP;
  RETURN v_sent;
END;
$function$;

REVOKE ALL ON FUNCTION public.csw_send_equipment_maintenance_reminders() FROM PUBLIC, anon, authenticated;

-- ---------------------------------------------------------------------------
-- SIS / Classroom-compatible eligibility import
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.upsert_csw_sis_eligibility(p_rows jsonb)
RETURNS integer
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $function$
DECLARE
  v_row jsonb;
  v_email text;
  v_name text;
  v_grade text;
  v_teams text[];
  v_academic boolean;
  v_count integer := 0;
BEGIN
  IF NOT public.is_csw_ad_user() THEN
    RAISE EXCEPTION 'Only an Athletic Director can import SIS eligibility.' USING ERRCODE = '42501';
  END IF;
  IF p_rows IS NULL OR pg_catalog.jsonb_typeof(p_rows) <> 'array' THEN
    RAISE EXCEPTION 'SIS rows must be an array.' USING ERRCODE = 'P0001';
  END IF;

  FOR v_row IN SELECT value FROM pg_catalog.jsonb_array_elements(p_rows)
  LOOP
    v_email := pg_catalog.lower(pg_catalog.btrim(COALESCE(v_row ->> 'student_email', v_row ->> 'studentEmail', '')));
    CONTINUE WHEN v_email = '' OR v_email NOT LIKE '%@%';
    v_name := pg_catalog.left(pg_catalog.btrim(COALESCE(v_row ->> 'student_name', v_row ->> 'studentName', v_row ->> 'name', '')), 200);
    v_grade := pg_catalog.left(pg_catalog.btrim(COALESCE(v_row ->> 'grade', '')), 40);
    v_academic := COALESCE(
      NULLIF(v_row ->> 'academic_eligible', '')::boolean,
      NULLIF(v_row ->> 'academicEligible', '')::boolean,
      true
    );
    SELECT COALESCE(array_agg(DISTINCT team_id), ARRAY[]::text[])
    INTO v_teams
    FROM pg_catalog.jsonb_array_elements_text(
      CASE WHEN pg_catalog.jsonb_typeof(v_row -> 'team_ids') = 'array' THEN v_row -> 'team_ids'
           WHEN pg_catalog.jsonb_typeof(v_row -> 'teamIds') = 'array' THEN v_row -> 'teamIds'
           ELSE '[]'::jsonb END
    ) AS team_id;

    INSERT INTO public.csw_athlete_eligibility (
      student_email, student_name, grade, team_ids, academic_eligible, sis_source, sis_synced_at
    ) VALUES (
      v_email,
      COALESCE(NULLIF(v_name, ''), pg_catalog.split_part(v_email, '@', 1)),
      v_grade,
      v_teams,
      v_academic,
      'sis',
      now()
    )
    ON CONFLICT (student_email) DO UPDATE
    SET student_name = COALESCE(NULLIF(EXCLUDED.student_name, ''), public.csw_athlete_eligibility.student_name),
        grade = COALESCE(NULLIF(EXCLUDED.grade, ''), public.csw_athlete_eligibility.grade),
        team_ids = CASE WHEN cardinality(EXCLUDED.team_ids) > 0 THEN EXCLUDED.team_ids ELSE public.csw_athlete_eligibility.team_ids END,
        academic_eligible = EXCLUDED.academic_eligible,
        sis_source = 'sis',
        sis_synced_at = now(),
        updated_at = now();
    v_count := v_count + 1;
  END LOOP;

  RETURN v_count;
END;
$function$;

REVOKE ALL ON FUNCTION public.upsert_csw_sis_eligibility(jsonb) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.upsert_csw_sis_eligibility(jsonb) TO authenticated;

-- ---------------------------------------------------------------------------
-- Signature columns are populated from the existing answers payload.
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.csw_fill_form_signature_columns()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $function$
BEGIN
  IF NEW.answers ? 'Electronic signature' THEN
    NEW.signature_name := pg_catalog.left(COALESCE(NEW.answers ->> 'Electronic signature', ''), 200);
  END IF;
  IF NEW.answers ? 'Signed at' THEN
    BEGIN
      NEW.signed_at := NULLIF(NEW.answers ->> 'Signed at', '')::timestamp with time zone;
    EXCEPTION WHEN others THEN
      NEW.signed_at := NULL;
    END;
  END IF;
  RETURN NEW;
END;
$function$;

DROP TRIGGER IF EXISTS csw_fill_form_signature_columns ON public.csw_team_form_submissions;
CREATE TRIGGER csw_fill_form_signature_columns
BEFORE INSERT ON public.csw_team_form_submissions
FOR EACH ROW EXECUTE FUNCTION public.csw_fill_form_signature_columns();

-- ---------------------------------------------------------------------------
-- Storage buckets for volunteer clearances and equipment damage photos.
-- ---------------------------------------------------------------------------
INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES (
  'volunteer-clearances', 'volunteer-clearances', false, 10485760,
  ARRAY['application/pdf', 'image/jpeg', 'image/png', 'image/webp']
)
ON CONFLICT (id) DO NOTHING;

INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES (
  'equipment-damage', 'equipment-damage', false, 10485760,
  ARRAY['application/pdf', 'image/jpeg', 'image/png', 'image/webp']
)
ON CONFLICT (id) DO NOTHING;

DROP POLICY IF EXISTS "Volunteer clearance upload" ON storage.objects;
CREATE POLICY "Volunteer clearance upload"
ON storage.objects FOR INSERT TO authenticated
WITH CHECK (bucket_id = 'volunteer-clearances');

DROP POLICY IF EXISTS "Volunteer clearance read" ON storage.objects;
CREATE POLICY "Volunteer clearance read"
ON storage.objects FOR SELECT TO authenticated
USING (bucket_id = 'volunteer-clearances');

DROP POLICY IF EXISTS "Volunteer clearance update" ON storage.objects;
CREATE POLICY "Volunteer clearance update"
ON storage.objects FOR UPDATE TO authenticated
USING (bucket_id = 'volunteer-clearances')
WITH CHECK (bucket_id = 'volunteer-clearances');

DROP POLICY IF EXISTS "Volunteer clearance delete" ON storage.objects;
CREATE POLICY "Volunteer clearance delete"
ON storage.objects FOR DELETE TO authenticated
USING (bucket_id = 'volunteer-clearances');

DROP POLICY IF EXISTS "Equipment damage upload" ON storage.objects;
CREATE POLICY "Equipment damage upload"
ON storage.objects FOR INSERT TO authenticated
WITH CHECK (bucket_id = 'equipment-damage');

DROP POLICY IF EXISTS "Equipment damage read" ON storage.objects;
CREATE POLICY "Equipment damage read"
ON storage.objects FOR SELECT TO authenticated
USING (bucket_id = 'equipment-damage');

DROP POLICY IF EXISTS "Equipment damage delete" ON storage.objects;
CREATE POLICY "Equipment damage delete"
ON storage.objects FOR DELETE TO authenticated
USING (bucket_id = 'equipment-damage');

-- ---------------------------------------------------------------------------
-- Scheduled reminders
-- ---------------------------------------------------------------------------
CREATE EXTENSION IF NOT EXISTS pg_cron;

DO $block$
BEGIN
  PERFORM cron.unschedule(job_name)
  FROM cron.job
  WHERE job_name IN ('csw-physical-reminders', 'csw-injury-followups', 'csw-equipment-maintenance');
EXCEPTION WHEN others THEN
  NULL;
END;
$block$;

SELECT cron.schedule(
  'csw-physical-reminders',
  '15 2 * * *',
  'SELECT public.csw_send_physical_reminders();'
);

SELECT cron.schedule(
  'csw-injury-followups',
  '30 2 * * *',
  'SELECT public.csw_send_injury_followups();'
);

SELECT cron.schedule(
  'csw-equipment-maintenance',
  '45 2 * * *',
  'SELECT public.csw_send_equipment_maintenance_reminders();'
);

NOTIFY pgrst, 'reload schema';

-- Public event payload includes the optional ticket/RSVP link.
CREATE OR REPLACE FUNCTION public.get_public_csw_big_event(p_slug text)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $function$
DECLARE
  v_event public.csw_big_events%ROWTYPE;
  v_timeline jsonb;
  v_checklist jsonb;
  v_can_manage boolean;
BEGIN
  SELECT * INTO v_event FROM public.csw_big_events WHERE slug = pg_catalog.btrim(COALESCE(p_slug, ''));
  IF NOT FOUND THEN
    RETURN NULL;
  END IF;
  v_can_manage := public.can_manage_csw_big_event(v_event.id);
  IF v_event.visibility <> 'public' AND NOT v_can_manage THEN
    RETURN NULL;
  END IF;

  SELECT COALESCE(jsonb_agg(jsonb_build_object(
    'id', item.id, 'title', item.title, 'details', item.details, 'watchOut', item.watch_out,
    'owner', item.owner, 'category', item.category, 'startTime', item.start_time,
    'durationMinutes', item.duration_minutes, 'sortOrder', item.sort_order
  ) ORDER BY item.sort_order), '[]'::jsonb)
  INTO v_timeline
  FROM public.csw_big_event_items AS item
  WHERE item.event_id = v_event.id AND item.item_type = 'timeline';

  SELECT COALESCE(jsonb_agg(jsonb_build_object(
    'id', item.id, 'title', item.title, 'details', item.details, 'watchOut', item.watch_out,
    'owner', item.owner, 'category', item.category, 'dueDate', item.due_date,
    'completed', item.completed, 'sortOrder', item.sort_order
  ) ORDER BY item.sort_order), '[]'::jsonb)
  INTO v_checklist
  FROM public.csw_big_event_items AS item
  WHERE item.event_id = v_event.id AND item.item_type = 'checklist';

  RETURN jsonb_build_object(
    'id', v_event.id, 'slug', v_event.slug, 'title', v_event.title,
    'summary', v_event.summary, 'description', v_event.description,
    'eventDate', v_event.event_date, 'startTime', v_event.start_time, 'endTime', v_event.end_time,
    'location', v_event.location, 'meetingPoint', v_event.meeting_point,
    'eventLead', v_event.event_lead, 'contactEmail', v_event.contact_email,
    'ticketUrl', v_event.ticket_url,
    'status', v_event.status, 'visibility', v_event.visibility,
    'publicSummary', v_event.public_summary, 'logisticsNotes', v_event.logistics_notes,
    'links', v_event.links, 'timeline', v_timeline, 'checklist', v_checklist,
    'rsvpCount', (SELECT count(*) FROM public.csw_big_event_rsvps AS rsvp WHERE rsvp.event_id = v_event.id),
    'canManage', v_can_manage
  );
END;
$function$;

REVOKE ALL ON FUNCTION public.get_public_csw_big_event(text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.get_public_csw_big_event(text) TO anon, authenticated;

NOTIFY pgrst, 'reload schema';
