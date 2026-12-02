-- The portal reads and writes the single csw_forces_state payload. The
-- games, practices, and announcements tables are leftovers from an earlier
-- version and are not used by this app.
--
-- This migration copies each legacy table into an archive table before
-- deleting its rows, so the data can be recovered from the database without
-- relying on a dashboard backup (Free Plan projects have no downloadable
-- backups). It never touches csw_forces_state or any current table.
--
-- The archive tables are private to the database owner and service role.
-- The anonymous API role is also revoked from every legacy table, which
-- removes the anon-readable leftovers reported in the security review.
-- Authenticated access is left alone because roster_players is still used by
-- the current roster/attendance privacy policies and tests.

DO $migration$
DECLARE
  legacy_table text;
  archive_table text;
  archived_count bigint;
  legacy_tables text[] := ARRAY[
    'games',
    'practices',
    'announcements'
  ];
  all_legacy_tables text[] := ARRAY[
    'teams',
    'games',
    'practices',
    'announcements',
    'profiles',
    'user_roles',
    'user_invites',
    'roster_players',
    'attendance',
    'secure_members'
  ];
BEGIN
  FOREACH legacy_table IN ARRAY legacy_tables
  LOOP
    IF to_regclass(format('public.%I', legacy_table)) IS NULL THEN
      RAISE NOTICE 'Legacy table public.% does not exist; skipping.', legacy_table;
      CONTINUE;
    END IF;

    archive_table := format('legacy_archive_%s_20261205', legacy_table);

    -- If an archive already exists, leave the legacy table alone. This keeps
    -- the migration idempotent and avoids deleting data that was not copied
    -- by this run.
    IF to_regclass(format('public.%I', archive_table)) IS NOT NULL THEN
      RAISE NOTICE 'Archive public.% already exists; leaving public.% unchanged.', archive_table, legacy_table;
      CONTINUE;
    END IF;

    EXECUTE format('SELECT count(*) FROM public.%I', legacy_table) INTO archived_count;
    EXECUTE format('CREATE TABLE public.%I AS TABLE public.%I', archive_table, legacy_table);
    EXECUTE format('DELETE FROM public.%I', legacy_table);

    EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY', archive_table);
    IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon') THEN
      EXECUTE format('REVOKE ALL ON TABLE public.%I FROM anon', archive_table);
    END IF;
    IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'authenticated') THEN
      EXECUTE format('REVOKE ALL ON TABLE public.%I FROM authenticated', archive_table);
    END IF;

    RAISE NOTICE 'Archived % row(s) from public.% into public.% and cleared the legacy table.',
      archived_count, legacy_table, archive_table;
  END LOOP;

  -- Keep the legacy tables in place so a rollback can still inspect their
  -- structure, but remove anonymous API access. Do not revoke authenticated
  -- access: roster_players is still used by the current privacy policies and
  -- the account-health function reads the legacy profiles table.
  FOREACH legacy_table IN ARRAY all_legacy_tables
  LOOP
    IF to_regclass(format('public.%I', legacy_table)) IS NULL THEN
      CONTINUE;
    END IF;
    IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon') THEN
      EXECUTE format('REVOKE ALL ON TABLE public.%I FROM anon', legacy_table);
    END IF;
  END LOOP;
END;
$migration$;
