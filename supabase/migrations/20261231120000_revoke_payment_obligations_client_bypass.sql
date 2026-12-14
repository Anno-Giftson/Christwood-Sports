-- csw_payment_obligations was created after the client-privilege hardening
-- migration, so it inherited Supabase's permissive default table grants.
-- Browser roles must never be able to truncate, reference, or trigger it, and
-- anonymous users must not retain write access.
REVOKE ALL ON TABLE public.csw_payment_obligations FROM PUBLIC, anon;
REVOKE TRUNCATE, REFERENCES, TRIGGER ON TABLE public.csw_payment_obligations FROM authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.csw_payment_obligations TO authenticated;

ALTER DEFAULT PRIVILEGES IN SCHEMA public
  REVOKE ALL ON TABLES FROM PUBLIC, anon;
ALTER DEFAULT PRIVILEGES IN SCHEMA public
  REVOKE TRUNCATE, REFERENCES, TRIGGER ON TABLES FROM authenticated;
