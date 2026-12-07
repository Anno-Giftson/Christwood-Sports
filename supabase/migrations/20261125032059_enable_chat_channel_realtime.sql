-- Reconstructed from the live Supabase migration history.
-- This migration predates the repository's local migration files.

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_publication WHERE pubname = 'supabase_realtime')
     AND NOT EXISTS (
       SELECT 1 FROM pg_publication_tables
       WHERE pubname = 'supabase_realtime'
         AND schemaname = 'public'
         AND tablename = 'csw_chat_channels'
     ) THEN
    ALTER PUBLICATION supabase_realtime ADD TABLE public.csw_chat_channels;
  END IF;
END;
$$;
