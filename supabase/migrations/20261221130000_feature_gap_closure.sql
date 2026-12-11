-- Close the remaining compliance, safety-packet, and form-expiry gaps.
-- This migration is idempotent and is safe to re-run.

-- Venue evacuation detail and public-field hardening.
ALTER TABLE public.csw_venue_status
  ADD COLUMN IF NOT EXISTS evacuation_notes text NOT NULL DEFAULT ''
    CHECK (char_length(evacuation_notes) <= 1000);

REVOKE SELECT ON TABLE public.csw_venue_status FROM anon;
GRANT SELECT (id, venue, team_ids, status, message, created_at, updated_at)
  ON TABLE public.csw_venue_status TO anon;

-- Compliance now counts only required, non-expired forms. A form with no
-- close or expiry date stays required until it is edited or deleted.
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
            AND COALESCE(NULLIF(form.value ->> 'requiredForCompliance', '')::boolean, true)
            AND COALESCE(
              NULLIF(form.value ->> 'expiresAt', ''),
              NULLIF(form.value ->> 'closesAt', ''),
              '9999-12-31'
            ) >= pg_catalog.to_char(pg_catalog.now(), 'YYYY-MM-DD')
        ),
        'formsSubmitted', (
          SELECT count(DISTINCT submission.form_id)
          FROM public.csw_team_form_submissions AS submission
          JOIN public.csw_forces_state AS state_row ON state_row.id = 'primary'
          CROSS JOIN LATERAL pg_catalog.jsonb_array_elements(
            CASE WHEN pg_catalog.jsonb_typeof(state_row.payload -> 'teamForms') = 'array'
              THEN state_row.payload -> 'teamForms' ELSE '[]'::jsonb END
          ) AS form(value)
          WHERE submission.team_id = ANY(eligibility.team_ids)
            AND form.value ->> 'teamId' = ANY(eligibility.team_ids)
            AND form.value ->> 'id' = submission.form_id
            AND COALESCE(NULLIF(form.value ->> 'requiredForCompliance', '')::boolean, true)
            AND COALESCE(
              NULLIF(form.value ->> 'expiresAt', ''),
              NULLIF(form.value ->> 'closesAt', ''),
              '9999-12-31'
            ) >= pg_catalog.to_char(pg_catalog.now(), 'YYYY-MM-DD')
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
