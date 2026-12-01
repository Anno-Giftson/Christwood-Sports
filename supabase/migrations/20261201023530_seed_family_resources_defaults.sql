UPDATE public.csw_forces_state AS state_row
SET payload = jsonb_set(
  state_row.payload,
  '{familyResources}',
  (
    CASE
      WHEN jsonb_typeof(state_row.payload -> 'familyResources') = 'object'
        THEN (state_row.payload -> 'familyResources')
          - ARRAY[
            'physicalFormsUrl',
            'medicalContactName',
            'medicalContactEmail',
            'trainerContactName',
            'trainerContactEmail'
          ]::text[]
      ELSE '{}'::jsonb
    END
  ) || jsonb_build_object(
    'registrationUrl', 'https://students.arbitersports.com/the-charter-school-of-wilmington/draft-athletics-registration-2026-2027',
    'registrationDescription', 'Start or manage your athletics registration and check current eligibility and deadlines.',
    'participationFees', 'Contact the Athletics Office for current participation fees and sibling discounts.'
  ),
  true
)
WHERE state_row.id = 'primary'
  AND jsonb_typeof(state_row.payload) = 'object';
