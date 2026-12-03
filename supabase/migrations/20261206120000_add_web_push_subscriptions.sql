-- Browser push subscriptions for signed-in users. The browser stores the
-- endpoint and encryption keys; the Edge Function sends through the Web Push
-- protocol with a VAPID key pair kept in function secrets.

CREATE TABLE IF NOT EXISTS public.csw_push_subscriptions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  email text NOT NULL,
  endpoint text NOT NULL UNIQUE,
  p256dh text NOT NULL,
  auth text NOT NULL,
  user_agent text NOT NULL DEFAULT '',
  enabled boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE public.csw_push_subscriptions ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Users read own push subscriptions" ON public.csw_push_subscriptions;
CREATE POLICY "Users read own push subscriptions"
  ON public.csw_push_subscriptions
  FOR SELECT
  TO authenticated
  USING (user_id = auth.uid());

DROP POLICY IF EXISTS "Users delete own push subscriptions" ON public.csw_push_subscriptions;
CREATE POLICY "Users delete own push subscriptions"
  ON public.csw_push_subscriptions
  FOR DELETE
  TO authenticated
  USING (user_id = auth.uid());

REVOKE ALL ON TABLE public.csw_push_subscriptions FROM PUBLIC, anon, authenticated;
GRANT SELECT, DELETE ON TABLE public.csw_push_subscriptions TO authenticated;

CREATE INDEX IF NOT EXISTS csw_push_subscriptions_email_idx
  ON public.csw_push_subscriptions (lower(email))
  WHERE enabled;

CREATE OR REPLACE FUNCTION public.csw_register_push_subscription(
  p_endpoint text,
  p_p256dh text,
  p_auth text,
  p_user_agent text DEFAULT ''
)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_email text := lower(COALESCE(auth.jwt() ->> 'email', ''));
BEGIN
  IF auth.uid() IS NULL OR v_email = '' THEN
    RAISE EXCEPTION 'Sign in before enabling push alerts.' USING ERRCODE = '42501';
  END IF;
  IF p_endpoint IS NULL OR p_endpoint !~ '^https://[^[:space:]]+$' OR length(p_endpoint) > 2048 THEN
    RAISE EXCEPTION 'Invalid push endpoint.' USING ERRCODE = '22023';
  END IF;
  IF p_p256dh IS NULL OR length(p_p256dh) < 40 OR length(p_p256dh) > 200 THEN
    RAISE EXCEPTION 'Invalid push key.' USING ERRCODE = '22023';
  END IF;
  IF p_auth IS NULL OR length(p_auth) < 8 OR length(p_auth) > 100 THEN
    RAISE EXCEPTION 'Invalid push auth secret.' USING ERRCODE = '22023';
  END IF;

  INSERT INTO public.csw_push_subscriptions (
    user_id, email, endpoint, p256dh, auth, user_agent, enabled, updated_at
  ) VALUES (
    auth.uid(),
    v_email,
    p_endpoint,
    p_p256dh,
    p_auth,
    left(COALESCE(p_user_agent, ''), 300),
    true,
    now()
  )
  ON CONFLICT (endpoint) DO UPDATE SET
    user_id = EXCLUDED.user_id,
    email = EXCLUDED.email,
    p256dh = EXCLUDED.p256dh,
    auth = EXCLUDED.auth,
    user_agent = EXCLUDED.user_agent,
    enabled = true,
    updated_at = now();
END;
$$;

REVOKE ALL ON FUNCTION public.csw_register_push_subscription(text, text, text, text)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.csw_register_push_subscription(text, text, text, text)
  TO authenticated;

CREATE OR REPLACE FUNCTION public.csw_delete_push_subscription(p_endpoint text)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  IF auth.uid() IS NULL OR p_endpoint IS NULL THEN
    RETURN;
  END IF;
  DELETE FROM public.csw_push_subscriptions
  WHERE endpoint = p_endpoint AND user_id = auth.uid();
END;
$$;

REVOKE ALL ON FUNCTION public.csw_delete_push_subscription(text)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.csw_delete_push_subscription(text)
  TO authenticated;

-- Used by the Edge Function to find everyone who can see a channel without
-- exposing the channel membership rules to the browser.
CREATE OR REPLACE FUNCTION public.csw_chat_push_recipients(_channel_id text)
RETURNS TABLE (email text)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_team_id text;
  v_channel_team_id text;
  v_member_emails text[];
  v_creator_email text;
BEGIN
  IF _channel_id IS NULL OR length(_channel_id) > 200 THEN
    RETURN;
  END IF;

  IF _channel_id LIKE 'team:%' THEN
    v_team_id := substring(_channel_id FROM 6);
    RETURN QUERY
      SELECT DISTINCT lower(candidate.email)
      FROM (
        SELECT p.email
        FROM public.csw_profiles p
        WHERE p.role = 'AD'
           OR (p.role = 'COACH' AND (
             p.team_id = v_team_id
             OR v_team_id = ANY(COALESCE(p.assigned_team_ids, '{}'::text[]))
           ))
        UNION ALL
        SELECT roster.value ->> 'email'
        FROM public.csw_forces_state state
        CROSS JOIN LATERAL jsonb_array_elements(
          CASE WHEN jsonb_typeof(state.payload -> 'teams') = 'array'
            THEN state.payload -> 'teams' ELSE '[]'::jsonb END
        ) team(value)
        CROSS JOIN LATERAL jsonb_array_elements(
          CASE WHEN jsonb_typeof(team.value -> 'roster') = 'array'
            THEN team.value -> 'roster' ELSE '[]'::jsonb END
        ) roster(value)
        WHERE state.id = 'primary'
          AND team.value ->> 'id' = v_team_id
        UNION ALL
        SELECT unnest(COALESCE(channel.member_emails, '{}'::text[]))
        FROM public.csw_chat_channels channel
        WHERE channel.id = _channel_id
      ) candidate
      WHERE candidate.email IS NOT NULL AND candidate.email <> '';
    RETURN;
  END IF;

  SELECT channel.team_id, channel.member_emails, channel.created_by_email
  INTO v_channel_team_id, v_member_emails, v_creator_email
  FROM public.csw_chat_channels channel
  WHERE channel.id = _channel_id;

  RETURN QUERY
    SELECT DISTINCT lower(candidate.email)
    FROM (
      SELECT unnest(COALESCE(v_member_emails, '{}'::text[])) AS email
      UNION ALL
      SELECT v_creator_email
      UNION ALL
      SELECT p.email
      FROM public.csw_profiles p
      WHERE p.role = 'AD'
         OR (v_channel_team_id IS NOT NULL AND p.role = 'COACH' AND (
           p.team_id = v_channel_team_id
           OR v_channel_team_id = ANY(COALESCE(p.assigned_team_ids, '{}'::text[]))
         ))
    ) candidate
    WHERE candidate.email IS NOT NULL AND candidate.email <> '';
END;
$$;

REVOKE ALL ON FUNCTION public.csw_chat_push_recipients(text)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.csw_chat_push_recipients(text)
  TO service_role;

NOTIFY pgrst, 'reload schema';
