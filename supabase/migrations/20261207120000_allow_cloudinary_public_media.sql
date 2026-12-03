-- Public galleries may use either Supabase team-photos or the Cloudinary CDN.
-- Keep the whitelist narrow: only the team-photos bucket and this Cloudinary cloud.
CREATE OR REPLACE FUNCTION public.csw_is_public_media_url(p_value text)
RETURNS boolean
LANGUAGE sql
IMMUTABLE
SET search_path = ''
AS $function$
  SELECT COALESCE(
    p_value LIKE 'https://abzaisrkoqexyxupxbzm.supabase.co/storage/v1/object/public/team-photos/%'
    OR p_value LIKE 'https://res.cloudinary.com/x34fc7dq/image/upload/%'
    OR p_value LIKE 'https://res.cloudinary.com/x34fc7dq/video/upload/%',
    false
  );
$function$;

REVOKE ALL ON FUNCTION public.csw_is_public_media_url(text) FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION public.get_public_forces_state_with_rosters()
RETURNS jsonb
LANGUAGE sql
SECURITY DEFINER
SET search_path = ''
AS $function$
  SELECT pg_catalog.jsonb_build_object(
    'lastUpdated', state_row.payload -> 'lastUpdated',
    'teams', COALESCE((
      SELECT pg_catalog.jsonb_agg(
        pg_catalog.jsonb_build_object(
          'id', team.value -> 'id',
          'name', team.value -> 'name',
          'season', team.value -> 'season',
          'coach', team.value -> 'coach',
          'email', team.value -> 'email',
          'record', team.value -> 'record',
          'bio', team.value -> 'bio',
          'coaches', COALESCE((
            SELECT pg_catalog.jsonb_agg(
              pg_catalog.jsonb_build_object(
                'name', coach.value -> 'name',
                'title', coach.value -> 'title',
                'email', coach.value -> 'email'
              )
            )
            FROM pg_catalog.jsonb_array_elements(
              CASE
                WHEN pg_catalog.jsonb_typeof(team.value -> 'coaches') = 'array'
                  THEN team.value -> 'coaches'
                ELSE '[]'::jsonb
              END
            ) AS coach(value)
          ), '[]'::jsonb),
          'roster', COALESCE((
            SELECT pg_catalog.jsonb_agg(
              pg_catalog.jsonb_build_object(
                'name', player.value -> 'name',
                'grade', player.value -> 'grade',
                'number', player.value -> 'number',
                'position', player.value -> 'position'
              )
            )
            FROM pg_catalog.jsonb_array_elements(
              CASE
                WHEN pg_catalog.jsonb_typeof(team.value -> 'roster') = 'array'
                  THEN team.value -> 'roster'
                ELSE '[]'::jsonb
              END
            ) AS player(value)
          ), '[]'::jsonb)
        )
      )
      FROM pg_catalog.jsonb_array_elements(
        CASE
          WHEN pg_catalog.jsonb_typeof(state_row.payload -> 'teams') = 'array'
            THEN state_row.payload -> 'teams'
          ELSE '[]'::jsonb
        END
      ) AS team(value)
    ), '[]'::jsonb),
    'games', COALESCE((
      SELECT pg_catalog.jsonb_agg(
        pg_catalog.jsonb_build_object(
          'id', game.value -> 'id',
          'teamId', game.value -> 'teamId',
          'opponent', game.value -> 'opponent',
          'date', game.value -> 'date',
          'time', game.value -> 'time',
          'homeAway', game.value -> 'homeAway',
          'location', game.value -> 'location',
          'status', game.value -> 'status',
          'cswScore', game.value -> 'cswScore',
          'oppScore', game.value -> 'oppScore',
          'busTime', game.value -> 'busTime',
          'busNum', game.value -> 'busNum'
        )
      )
      FROM pg_catalog.jsonb_array_elements(
        CASE
          WHEN pg_catalog.jsonb_typeof(state_row.payload -> 'games') = 'array'
            THEN state_row.payload -> 'games'
          ELSE '[]'::jsonb
        END
      ) AS game(value)
    ), '[]'::jsonb),
    'practices', COALESCE((
      SELECT pg_catalog.jsonb_agg(
        pg_catalog.jsonb_build_object(
          'id', practice.value -> 'id',
          'teamId', practice.value -> 'teamId',
          'date', practice.value -> 'date',
          'time', practice.value -> 'time',
          'location', practice.value -> 'location'
        )
      )
      FROM pg_catalog.jsonb_array_elements(
        CASE
          WHEN pg_catalog.jsonb_typeof(state_row.payload -> 'practices') = 'array'
            THEN state_row.payload -> 'practices'
          ELSE '[]'::jsonb
        END
      ) AS practice(value)
    ), '[]'::jsonb),
    'announcements', COALESCE((
      SELECT pg_catalog.jsonb_agg(
        pg_catalog.jsonb_build_object(
          'id', announcement.value -> 'id',
          'teamId', announcement.value -> 'teamId',
          'title', announcement.value -> 'title',
          'tag', announcement.value -> 'tag',
          'date', announcement.value -> 'date',
          'body', announcement.value -> 'body',
          'linkUrl', announcement.value -> 'linkUrl',
          'linkText', announcement.value -> 'linkText',
          'urgent', announcement.value -> 'urgent',
          'expiresAt', announcement.value -> 'expiresAt',
          'cardSize', announcement.value -> 'cardSize',
          'mediaUrl', CASE
            WHEN public.csw_is_public_media_url(announcement.value ->> 'mediaUrl')
              THEN announcement.value -> 'mediaUrl'
            ELSE NULL
          END,
          'mediaType', announcement.value -> 'mediaType'
        )
      )
      FROM pg_catalog.jsonb_array_elements(
        CASE
          WHEN pg_catalog.jsonb_typeof(state_row.payload -> 'announcements') = 'array'
            THEN state_row.payload -> 'announcements'
          ELSE '[]'::jsonb
        END
      ) AS announcement(value)
    ), '[]'::jsonb),
    'familyResources', pg_catalog.jsonb_build_object(
      'registrationUrl', state_row.payload #> '{familyResources,registrationUrl}',
      'registrationDescription', state_row.payload #> '{familyResources,registrationDescription}',
      'participationFees', state_row.payload #> '{familyResources,participationFees}'
    ),
    'urgentAlert', pg_catalog.jsonb_build_object(
      'active', state_row.payload #> '{urgentAlert,active}',
      'message', state_row.payload #> '{urgentAlert,message}',
      'updatedAt', state_row.payload #> '{urgentAlert,updatedAt}'
    ),
    'teamPhotos', COALESCE((
      SELECT pg_catalog.jsonb_agg(
        pg_catalog.jsonb_build_object(
          'id', photo.value -> 'id',
          'teamId', photo.value -> 'teamId',
          'url', CASE
            WHEN public.csw_is_public_media_url(photo.value ->> 'url')
              THEN photo.value -> 'url'
            ELSE NULL
          END,
          'caption', photo.value -> 'caption',
          'displaySize', photo.value -> 'displaySize',
          'mediaType', photo.value -> 'mediaType'
        )
      )
      FROM pg_catalog.jsonb_array_elements(
        CASE
          WHEN pg_catalog.jsonb_typeof(state_row.payload -> 'teamPhotos') = 'array'
            THEN state_row.payload -> 'teamPhotos'
          ELSE '[]'::jsonb
        END
      ) AS photo(value)
    ), '[]'::jsonb),
    'teamForms', COALESCE((
      SELECT pg_catalog.jsonb_agg(
        pg_catalog.jsonb_build_object(
          'id', form.value -> 'id',
          'teamId', form.value -> 'teamId',
          'title', form.value -> 'title',
          'description', form.value -> 'description',
          'audience', 'PUBLIC',
          'createdAt', form.value -> 'createdAt',
          'questions', COALESCE((
            SELECT pg_catalog.jsonb_agg(
              CASE
                WHEN pg_catalog.jsonb_typeof(question.value) = 'object'
                  THEN pg_catalog.jsonb_build_object(
                    'label', question.value -> 'label',
                    'type', question.value -> 'type',
                    'options', question.value -> 'options',
                    'required', question.value -> 'required'
                  )
                ELSE question.value
              END
            )
            FROM pg_catalog.jsonb_array_elements(
              CASE
                WHEN pg_catalog.jsonb_typeof(form.value -> 'questions') = 'array'
                  THEN form.value -> 'questions'
                ELSE '[]'::jsonb
              END
            ) AS question(value)
          ), '[]'::jsonb)
        )
      )
      FROM pg_catalog.jsonb_array_elements(
        CASE
          WHEN pg_catalog.jsonb_typeof(state_row.payload -> 'teamForms') = 'array'
            THEN state_row.payload -> 'teamForms'
          ELSE '[]'::jsonb
        END
      ) AS form(value)
      WHERE COALESCE(form.value ->> 'audience', 'PUBLIC') = 'PUBLIC'
    ), '[]'::jsonb),
    'archivedSports', COALESCE((
      SELECT pg_catalog.jsonb_agg(
        pg_catalog.jsonb_build_object(
          'id', archive.value -> 'id',
          'academicYear', archive.value -> 'academicYear',
          'season', archive.value -> 'season',
          'archivedAt', archive.value -> 'archivedAt',
          'teams', COALESCE((
            SELECT pg_catalog.jsonb_agg(
              pg_catalog.jsonb_build_object(
                'id', team.value -> 'id',
                'name', team.value -> 'name',
                'season', team.value -> 'season',
                'coach', team.value -> 'coach',
                'email', team.value -> 'email',
                'record', team.value -> 'record',
                'bio', team.value -> 'bio',
                'coaches', COALESCE((
                  SELECT pg_catalog.jsonb_agg(
                    pg_catalog.jsonb_build_object(
                      'name', coach.value -> 'name',
                      'title', coach.value -> 'title',
                      'email', coach.value -> 'email'
                    )
                  )
                  FROM pg_catalog.jsonb_array_elements(
                    CASE
                      WHEN pg_catalog.jsonb_typeof(team.value -> 'coaches') = 'array'
                        THEN team.value -> 'coaches'
                      ELSE '[]'::jsonb
                    END
                  ) AS coach(value)
                ), '[]'::jsonb),
                'roster', COALESCE((
                  SELECT pg_catalog.jsonb_agg(
                    pg_catalog.jsonb_build_object(
                      'name', player.value -> 'name',
                      'grade', player.value -> 'grade',
                      'number', player.value -> 'number',
                      'position', player.value -> 'position'
                    )
                  )
                  FROM pg_catalog.jsonb_array_elements(
                    CASE
                      WHEN pg_catalog.jsonb_typeof(team.value -> 'roster') = 'array'
                        THEN team.value -> 'roster'
                      ELSE '[]'::jsonb
                    END
                  ) AS player(value)
                ), '[]'::jsonb)
              )
            )
            FROM pg_catalog.jsonb_array_elements(
              CASE
                WHEN pg_catalog.jsonb_typeof(archive.value -> 'teams') = 'array'
                  THEN archive.value -> 'teams'
                ELSE '[]'::jsonb
              END
            ) AS team(value)
          ), '[]'::jsonb),
          'games', COALESCE((
            SELECT pg_catalog.jsonb_agg(
              pg_catalog.jsonb_build_object(
                'id', game.value -> 'id',
                'teamId', game.value -> 'teamId',
                'opponent', game.value -> 'opponent',
                'date', game.value -> 'date',
                'time', game.value -> 'time',
                'homeAway', game.value -> 'homeAway',
                'location', game.value -> 'location',
                'status', game.value -> 'status',
                'cswScore', game.value -> 'cswScore',
                'oppScore', game.value -> 'oppScore',
                'busTime', game.value -> 'busTime',
                'busNum', game.value -> 'busNum'
              )
            )
            FROM pg_catalog.jsonb_array_elements(
              CASE
                WHEN pg_catalog.jsonb_typeof(archive.value -> 'games') = 'array'
                  THEN archive.value -> 'games'
                ELSE '[]'::jsonb
              END
            ) AS game(value)
          ), '[]'::jsonb),
          'practices', COALESCE((
            SELECT pg_catalog.jsonb_agg(
              pg_catalog.jsonb_build_object(
                'id', practice.value -> 'id',
                'teamId', practice.value -> 'teamId',
                'date', practice.value -> 'date',
                'time', practice.value -> 'time',
                'location', practice.value -> 'location'
              )
            )
            FROM pg_catalog.jsonb_array_elements(
              CASE
                WHEN pg_catalog.jsonb_typeof(archive.value -> 'practices') = 'array'
                  THEN archive.value -> 'practices'
                ELSE '[]'::jsonb
              END
            ) AS practice(value)
          ), '[]'::jsonb),
          'teamPhotos', COALESCE((
            SELECT pg_catalog.jsonb_agg(
              pg_catalog.jsonb_build_object(
                'id', photo.value -> 'id',
                'teamId', photo.value -> 'teamId',
                'url', CASE
                  WHEN public.csw_is_public_media_url(photo.value ->> 'url')
                    THEN photo.value -> 'url'
                  ELSE NULL
                END,
                'caption', photo.value -> 'caption',
                'mediaType', photo.value -> 'mediaType'
              )
            )
            FROM pg_catalog.jsonb_array_elements(
              CASE
                WHEN pg_catalog.jsonb_typeof(archive.value -> 'teamPhotos') = 'array'
                  THEN archive.value -> 'teamPhotos'
                ELSE '[]'::jsonb
              END
            ) AS photo(value)
          ), '[]'::jsonb),
          'teamForms', COALESCE((
            SELECT pg_catalog.jsonb_agg(
              pg_catalog.jsonb_build_object(
                'id', form.value -> 'id',
                'teamId', form.value -> 'teamId',
                'title', form.value -> 'title',
                'description', form.value -> 'description',
                'questions', COALESCE((
                  SELECT pg_catalog.jsonb_agg(
                    CASE
                      WHEN pg_catalog.jsonb_typeof(question.value) = 'object'
                        THEN pg_catalog.jsonb_build_object('label', question.value -> 'label')
                      ELSE question.value
                    END
                  )
                  FROM pg_catalog.jsonb_array_elements(
                    CASE
                      WHEN pg_catalog.jsonb_typeof(form.value -> 'questions') = 'array'
                        THEN form.value -> 'questions'
                      ELSE '[]'::jsonb
                    END
                  ) AS question(value)
                ), '[]'::jsonb)
              )
            )
            FROM pg_catalog.jsonb_array_elements(
              CASE
                WHEN pg_catalog.jsonb_typeof(archive.value -> 'teamForms') = 'array'
                  THEN archive.value -> 'teamForms'
                ELSE '[]'::jsonb
              END
            ) AS form(value)
            WHERE COALESCE(form.value ->> 'audience', 'PUBLIC') = 'PUBLIC'
          ), '[]'::jsonb),
          'announcements', COALESCE((
            SELECT pg_catalog.jsonb_agg(
              pg_catalog.jsonb_build_object(
                'id', announcement.value -> 'id',
                'teamId', announcement.value -> 'teamId',
                'title', announcement.value -> 'title',
                'tag', announcement.value -> 'tag',
                'date', announcement.value -> 'date',
                'body', announcement.value -> 'body',
                'linkUrl', announcement.value -> 'linkUrl',
                'linkText', announcement.value -> 'linkText',
                'urgent', announcement.value -> 'urgent',
                'expiresAt', announcement.value -> 'expiresAt',
                'cardSize', announcement.value -> 'cardSize',
                'mediaUrl', CASE
                  WHEN public.csw_is_public_media_url(announcement.value ->> 'mediaUrl')
                    THEN announcement.value -> 'mediaUrl'
                  ELSE NULL
                END,
                'mediaType', announcement.value -> 'mediaType'
              )
            )
            FROM pg_catalog.jsonb_array_elements(
              CASE
                WHEN pg_catalog.jsonb_typeof(archive.value -> 'announcements') = 'array'
                  THEN archive.value -> 'announcements'
                ELSE '[]'::jsonb
              END
            ) AS announcement(value)
          ), '[]'::jsonb)
        )
      )
      FROM pg_catalog.jsonb_array_elements(
        CASE
          WHEN pg_catalog.jsonb_typeof(state_row.payload -> 'archivedSports') = 'array'
            THEN state_row.payload -> 'archivedSports'
          ELSE '[]'::jsonb
        END
      ) AS archive(value)
    ), '[]'::jsonb)
  )
  FROM public.csw_forces_state AS state_row
  WHERE state_row.id = 'primary';
$function$;

REVOKE ALL ON FUNCTION public.get_public_forces_state_with_rosters() FROM PUBLIC, anon, authenticated;

NOTIFY pgrst, 'reload schema';
