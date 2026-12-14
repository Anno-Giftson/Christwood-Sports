-- Acknowledgement writes go through the security-definer RPC so the client
-- cannot forge rows for another user or bypass announcement checks.
REVOKE INSERT, UPDATE ON TABLE public.csw_announcement_acknowledgements FROM authenticated;
GRANT SELECT ON TABLE public.csw_announcement_acknowledgements TO authenticated;
