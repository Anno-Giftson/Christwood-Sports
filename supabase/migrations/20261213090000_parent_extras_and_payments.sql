-- Parent family extras: team photos and team payment obligations.

CREATE TABLE IF NOT EXISTS public.csw_payment_obligations (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  team_id text NOT NULL,
  title text NOT NULL,
  description text NOT NULL DEFAULT '',
  amount_cents integer NOT NULL DEFAULT 0 CHECK (amount_cents >= 0),
  due_date date,
  payment_url text NOT NULL DEFAULT '',
  active boolean NOT NULL DEFAULT true,
  created_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS csw_payment_obligations_team_idx
  ON public.csw_payment_obligations (team_id, active, due_date);

ALTER TABLE public.csw_payment_obligations ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "csw_payment_obligations_ad_read" ON public.csw_payment_obligations;
CREATE POLICY "csw_payment_obligations_ad_read"
  ON public.csw_payment_obligations FOR SELECT TO authenticated
  USING (public.is_csw_ad_user());

DROP POLICY IF EXISTS "csw_payment_obligations_ad_write" ON public.csw_payment_obligations;
CREATE POLICY "csw_payment_obligations_ad_write"
  ON public.csw_payment_obligations FOR ALL TO authenticated
  USING (public.is_csw_ad_user())
  WITH CHECK (public.is_csw_ad_user());

GRANT SELECT, INSERT, UPDATE, DELETE ON public.csw_payment_obligations TO authenticated;

CREATE OR REPLACE FUNCTION public.get_csw_parent_extras()
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $function$
DECLARE
  v_team_ids text[];
BEGIN
  IF auth.uid() IS NULL OR NOT EXISTS (
    SELECT 1 FROM public.csw_parent_profiles WHERE id = auth.uid()
  ) THEN
    RAISE EXCEPTION 'Sign in as a parent or guardian.' USING ERRCODE = '42501';
  END IF;

  SELECT COALESCE(pg_catalog.array_agg(DISTINCT team.value ->> 'id'), ARRAY[]::text[])
  INTO v_team_ids
  FROM public.csw_forces_state AS state_row
  CROSS JOIN LATERAL pg_catalog.jsonb_array_elements(
    CASE WHEN pg_catalog.jsonb_typeof(state_row.payload -> 'teams') = 'array'
      THEN state_row.payload -> 'teams' ELSE '[]'::jsonb END
  ) AS team(value)
  CROSS JOIN LATERAL pg_catalog.jsonb_array_elements(
    CASE WHEN pg_catalog.jsonb_typeof(team.value -> 'roster') = 'array'
      THEN team.value -> 'roster' ELSE '[]'::jsonb END
  ) AS player(value)
  WHERE state_row.id = 'primary'
    AND EXISTS (
      SELECT 1 FROM public.csw_parent_links AS link
      WHERE link.parent_id = auth.uid()
        AND lower(link.student_email) = lower(player.value ->> 'email')
    );

  RETURN pg_catalog.jsonb_build_object(
    'photos', COALESCE((
      SELECT pg_catalog.jsonb_agg(pg_catalog.jsonb_build_object(
        'id', photo.value ->> 'id',
        'teamId', photo.value ->> 'teamId',
        'teamName', team.value ->> 'name',
        'url', photo.value ->> 'url',
        'caption', photo.value ->> 'caption',
        'mediaType', COALESCE(photo.value ->> 'mediaType', 'image'),
        'createdAt', photo.value ->> 'createdAt'
      ) ORDER BY photo.value ->> 'createdAt' DESC)
      FROM public.csw_forces_state AS state_row
      CROSS JOIN LATERAL pg_catalog.jsonb_array_elements(
        CASE WHEN pg_catalog.jsonb_typeof(state_row.payload -> 'teamPhotos') = 'array'
          THEN state_row.payload -> 'teamPhotos' ELSE '[]'::jsonb END
      ) AS photo(value)
      LEFT JOIN LATERAL (
        SELECT value FROM pg_catalog.jsonb_array_elements(
          CASE WHEN pg_catalog.jsonb_typeof(state_row.payload -> 'teams') = 'array'
            THEN state_row.payload -> 'teams' ELSE '[]'::jsonb END
        ) AS team_value
        WHERE team_value.value ->> 'id' = photo.value ->> 'teamId'
        LIMIT 1
      ) AS team(value) ON true
      WHERE state_row.id = 'primary'
        AND photo.value ->> 'teamId' = ANY(v_team_ids)
        AND COALESCE(photo.value ->> 'url', '') <> ''
    ), '[]'::jsonb),
    'payments', COALESCE((
      SELECT pg_catalog.jsonb_agg(pg_catalog.jsonb_build_object(
        'id', obligation.id,
        'teamId', obligation.team_id,
        'teamName', team.value ->> 'name',
        'title', obligation.title,
        'description', obligation.description,
        'amountCents', obligation.amount_cents,
        'dueDate', obligation.due_date,
        'paymentUrl', obligation.payment_url
      ) ORDER BY obligation.due_date NULLS LAST, obligation.created_at)
      FROM public.csw_payment_obligations AS obligation
      LEFT JOIN LATERAL (
        SELECT value FROM public.csw_forces_state AS state_row
        CROSS JOIN LATERAL pg_catalog.jsonb_array_elements(
          CASE WHEN pg_catalog.jsonb_typeof(state_row.payload -> 'teams') = 'array'
            THEN state_row.payload -> 'teams' ELSE '[]'::jsonb END
        ) AS team_value
        WHERE state_row.id = 'primary'
          AND team_value.value ->> 'id' = obligation.team_id
        LIMIT 1
      ) AS team(value) ON true
      WHERE obligation.active
        AND obligation.team_id = ANY(v_team_ids)
    ), '[]'::jsonb)
  );
END;
$function$;

REVOKE ALL ON FUNCTION public.get_csw_parent_extras() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.get_csw_parent_extras() TO authenticated;
