UPDATE public.csw_forces_state AS state_row
SET payload = jsonb_set(
  jsonb_set(
    state_row.payload,
    '{familyResources}',
    CASE
      WHEN jsonb_typeof(state_row.payload -> 'familyResources') = 'object'
        THEN (state_row.payload -> 'familyResources') - ARRAY[
          'physicalFormsUrl',
          'medicalContactName',
          'medicalContactEmail',
          'trainerContactName',
          'trainerContactEmail'
        ]::text[]
      ELSE '{}'::jsonb
    END,
    true
  ),
  '{announcements}',
  CASE
    WHEN jsonb_typeof(state_row.payload -> 'announcements') = 'array' THEN (
      SELECT coalesce(jsonb_agg(
        CASE
          WHEN announcement.item ->> 'id' = 'n-3' THEN announcement.item || jsonb_build_object(
            'title', 'Christwood Admissions & Athletics',
            'tag', 'Admissions / Athletics',
            'body', 'Contact the school office or visit christwood.edu.in/admissions for admissions and athletics participation details.'
          )
          ELSE announcement.item
        END
        ORDER BY announcement.ordinality
      ), '[]'::jsonb)
      FROM jsonb_array_elements(state_row.payload -> 'announcements')
        WITH ORDINALITY AS announcement(item, ordinality)
      WHERE announcement.item ->> 'tag' IS DISTINCT FROM 'Physicals / Medical'
         OR announcement.item ->> 'id' = 'n-3'
    )
    ELSE coalesce(state_row.payload -> 'announcements', '[]'::jsonb)
  END,
  true
)
WHERE state_row.id = 'primary'
  AND jsonb_typeof(state_row.payload) = 'object';
