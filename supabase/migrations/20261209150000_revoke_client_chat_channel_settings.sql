-- The chat settings table was created after the client-privilege hardening
-- migration, so it kept the default anon/authenticated grants. Match the
-- table's RLS policies: signed-in staff can read and manage settings, and no
-- client role can truncate or otherwise administer the table.

REVOKE ALL ON TABLE public.csw_chat_channel_settings FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT, UPDATE ON TABLE public.csw_chat_channel_settings TO authenticated;

NOTIFY pgrst, 'reload schema';
