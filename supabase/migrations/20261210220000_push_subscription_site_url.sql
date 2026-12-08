-- Remember which portal URL a browser subscribed from so push notification
-- clicks open that deployment instead of the origin root (for example, a
-- GitHub Pages repository path).

ALTER TABLE public.csw_push_subscriptions
  ADD COLUMN IF NOT EXISTS site_url text NOT NULL DEFAULT '';

DROP FUNCTION IF EXISTS public.csw_register_push_subscription(text, text, text, text);

CREATE OR REPLACE FUNCTION public.csw_register_push_subscription(
  p_endpoint text,
  p_p256dh text,
  p_auth text,
  p_user_agent text DEFAULT '',
  p_site_url text DEFAULT ''
)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_email text := lower(COALESCE(auth.jwt() ->> 'email', ''));
  v_site_url text := '';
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
  IF p_site_url IS NOT NULL AND p_site_url <> '' THEN
    IF p_site_url !~ '^https://[^?#[:space:]]+$' OR length(p_site_url) > 500 THEN
      RAISE EXCEPTION 'Invalid portal URL.' USING ERRCODE = '22023';
    END IF;
    v_site_url := p_site_url;
  END IF;

  INSERT INTO public.csw_push_subscriptions (
    user_id, email, endpoint, p256dh, auth, user_agent, site_url, enabled, updated_at
  ) VALUES (
    auth.uid(),
    v_email,
    p_endpoint,
    p_p256dh,
    p_auth,
    left(COALESCE(p_user_agent, ''), 300),
    v_site_url,
    true,
    now()
  )
  ON CONFLICT (endpoint) DO UPDATE SET
    user_id = EXCLUDED.user_id,
    email = EXCLUDED.email,
    p256dh = EXCLUDED.p256dh,
    auth = EXCLUDED.auth,
    user_agent = EXCLUDED.user_agent,
    site_url = EXCLUDED.site_url,
    enabled = true,
    updated_at = now();
END;
$$;

REVOKE ALL ON FUNCTION public.csw_register_push_subscription(text, text, text, text, text)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.csw_register_push_subscription(text, text, text, text, text)
  TO authenticated;

NOTIFY pgrst, 'reload schema';
