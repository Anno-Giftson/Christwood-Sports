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
    'registrationUrl', 'https://christwood.edu.in/admissions/',
    'registrationDescription', 'Start or manage admissions and athletics enquiries with Christwood School.',
    'participationFees', 'Contact the Christwood School office for current sports participation fees, transport, and equipment details.'
  ),
  true
)
WHERE state_row.id = 'primary'
  AND jsonb_typeof(state_row.payload) = 'object';
