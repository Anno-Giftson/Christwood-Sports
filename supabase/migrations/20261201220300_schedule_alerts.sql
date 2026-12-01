CREATE TABLE public.csw_schedule_alert_subscriptions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  email text NOT NULL UNIQUE
    CHECK (email = lower(btrim(email)))
    CHECK (char_length(email) <= 320)
    CHECK (position('@' IN email) > 1),
  confirmed_at timestamptz,
  unsubscribed_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE public.csw_schedule_alert_subscriptions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.csw_schedule_alert_subscriptions FORCE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.csw_schedule_alert_subscriptions FROM PUBLIC, anon, authenticated;
GRANT ALL ON TABLE public.csw_schedule_alert_subscriptions TO service_role;

CREATE TABLE public.csw_schedule_alert_tokens (
  token_hash text PRIMARY KEY CHECK (token_hash ~ '^[0-9a-f]{64}$'),
  subscription_id uuid NOT NULL REFERENCES public.csw_schedule_alert_subscriptions(id) ON DELETE CASCADE,
  purpose text NOT NULL CHECK (purpose IN ('confirm', 'unsubscribe')),
  expires_at timestamptz NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE public.csw_schedule_alert_tokens ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.csw_schedule_alert_tokens FORCE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.csw_schedule_alert_tokens FROM PUBLIC, anon, authenticated;
GRANT ALL ON TABLE public.csw_schedule_alert_tokens TO service_role;

CREATE TABLE public.csw_schedule_alert_rate_limits (
  bucket_hash text PRIMARY KEY CHECK (bucket_hash ~ '^[0-9a-f]{64}$'),
  window_started_at timestamptz NOT NULL,
  request_count integer NOT NULL CHECK (request_count > 0)
);

ALTER TABLE public.csw_schedule_alert_rate_limits ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.csw_schedule_alert_rate_limits FORCE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.csw_schedule_alert_rate_limits FROM PUBLIC, anon, authenticated;
GRANT ALL ON TABLE public.csw_schedule_alert_rate_limits TO service_role;

CREATE OR REPLACE FUNCTION public.consume_csw_schedule_alert_rate_limit(
  p_bucket_hash text,
  p_limit integer,
  p_window_seconds integer
)
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  request_count integer;
BEGIN
  IF p_bucket_hash !~ '^[0-9a-f]{64}$' OR p_limit < 1 OR p_window_seconds < 1 THEN
    RAISE EXCEPTION 'Invalid rate-limit parameters';
  END IF;

  INSERT INTO public.csw_schedule_alert_rate_limits AS limits (
    bucket_hash,
    window_started_at,
    request_count
  )
  VALUES (p_bucket_hash, now(), 1)
  ON CONFLICT (bucket_hash) DO UPDATE
  SET
    request_count = CASE
      WHEN limits.window_started_at <= now() - make_interval(secs => p_window_seconds) THEN 1
      ELSE limits.request_count + 1
    END,
    window_started_at = CASE
      WHEN limits.window_started_at <= now() - make_interval(secs => p_window_seconds) THEN now()
      ELSE limits.window_started_at
    END
  RETURNING limits.request_count INTO request_count;

  RETURN request_count <= p_limit;
END;
$function$;

REVOKE ALL ON FUNCTION public.consume_csw_schedule_alert_rate_limit(text, integer, integer) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.consume_csw_schedule_alert_rate_limit(text, integer, integer) TO service_role;
