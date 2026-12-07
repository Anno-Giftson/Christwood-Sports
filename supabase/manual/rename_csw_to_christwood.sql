-- Manual schema rename: csw_* -> christwood_*.
--
-- This file is intentionally NOT in supabase/migrations because the browser
-- code still calls the legacy csw_* names. Run it only together with a code
-- deployment that uses the christwood_* names, and take a database backup
-- first. The script preserves object OIDs, grants, RLS policies, and trigger
-- dependencies by renaming functions in place before replacing their bodies.
--
-- Usage: paste into the Supabase SQL editor for the target project and run once.

BEGIN;

-- 1. Tables. csw_forces_state becomes christwood_state so the old brand does
--    not survive in the new name.
DO $rename_tables$
DECLARE
  r record;
  v_new text;
BEGIN
  FOR r IN
    SELECT c.oid, c.relname
    FROM pg_catalog.pg_class c
    JOIN pg_catalog.pg_namespace n ON n.oid = c.relnamespace
    WHERE n.nspname = 'public'
      AND c.relkind IN ('r', 'p')
      AND c.relname LIKE 'csw\_%' ESCAPE '\'
    ORDER BY c.relname
  LOOP
    v_new := CASE WHEN r.relname = 'csw_forces_state'
      THEN 'christwood_state'
      ELSE 'christwood_' || pg_catalog.substr(r.relname, 5)
    END;
    IF NOT EXISTS (
      SELECT 1
      FROM pg_catalog.pg_class c2
      JOIN pg_catalog.pg_namespace n2 ON n2.oid = c2.relnamespace
      WHERE n2.nspname = 'public' AND c2.relname = v_new
    ) THEN
      EXECUTE pg_catalog.format('ALTER TABLE public.%I RENAME TO %I', r.relname, v_new);
    END IF;
  END LOOP;
END
$rename_tables$;

-- 2. Views and materialized views.
DO $rename_views$
DECLARE
  r record;
  v_new text;
BEGIN
  FOR r IN
    SELECT c.oid, c.relname, c.relkind
    FROM pg_catalog.pg_class c
    JOIN pg_catalog.pg_namespace n ON n.oid = c.relnamespace
    WHERE n.nspname = 'public'
      AND c.relkind IN ('v', 'm')
      AND c.relname LIKE 'csw\_%' ESCAPE '\'
    ORDER BY c.relname
  LOOP
    v_new := 'christwood_' || pg_catalog.substr(r.relname, 5);
    IF NOT EXISTS (
      SELECT 1
      FROM pg_catalog.pg_class c2
      JOIN pg_catalog.pg_namespace n2 ON n2.oid = c2.relnamespace
      WHERE n2.nspname = 'public' AND c2.relname = v_new
    ) THEN
      EXECUTE pg_catalog.format(
        CASE WHEN r.relkind = 'm'
          THEN 'ALTER MATERIALIZED VIEW public.%I RENAME TO %I'
          ELSE 'ALTER VIEW public.%I RENAME TO %I'
        END,
        r.relname, v_new
      );
    END IF;
  END LOOP;
END
$rename_views$;

-- 3. Sequences (serial/identity names are cosmetic, but keep them consistent).
DO $rename_sequences$
DECLARE
  r record;
  v_new text;
BEGIN
  FOR r IN
    SELECT c.oid, c.relname
    FROM pg_catalog.pg_class c
    JOIN pg_catalog.pg_namespace n ON n.oid = c.relnamespace
    WHERE n.nspname = 'public'
      AND c.relkind = 'S'
      AND c.relname LIKE 'csw\_%' ESCAPE '\'
    ORDER BY c.relname
  LOOP
    v_new := 'christwood_' || pg_catalog.substr(r.relname, 5);
    IF NOT EXISTS (
      SELECT 1
      FROM pg_catalog.pg_class c2
      JOIN pg_catalog.pg_namespace n2 ON n2.oid = c2.relnamespace
      WHERE n2.nspname = 'public' AND c2.relname = v_new
    ) THEN
      EXECUTE pg_catalog.format('ALTER SEQUENCE public.%I RENAME TO %I', r.relname, v_new);
    END IF;
  END LOOP;
END
$rename_sequences$;

-- 4. Rename functions in place so policies, triggers, and grants keep their
--    OIDs and dependencies.
DO $rename_functions$
DECLARE
  r record;
  v_new text;
BEGIN
  FOR r IN
    SELECT p.oid, p.proname, p.prokind,
           pg_catalog.pg_get_function_identity_arguments(p.oid) AS args
    FROM pg_catalog.pg_proc p
    JOIN pg_catalog.pg_namespace n ON n.oid = p.pronamespace
    WHERE n.nspname = 'public'
      AND p.prokind IN ('f', 'p', 'w')
      AND (
        p.proname LIKE 'csw\_%' ESCAPE '\'
        OR p.proname IN (
          'get_public_forces_state',
          'get_public_forces_state_with_rosters',
          'get_csw_forces_state',
          'get_csw_forces_state_with_rosters'
        )
      )
    ORDER BY p.proname, p.oid
  LOOP
    v_new := CASE r.proname
      WHEN 'csw_forces_state' THEN 'christwood_state'
      WHEN 'get_public_forces_state_with_rosters' THEN 'get_public_christwood_state_with_rosters'
      WHEN 'get_public_forces_state' THEN 'get_public_christwood_state'
      WHEN 'get_csw_forces_state_with_rosters' THEN 'get_christwood_state_with_rosters'
      WHEN 'get_csw_forces_state' THEN 'get_christwood_state'
      ELSE 'christwood_' || pg_catalog.substr(r.proname, 5)
    END;
    IF v_new <> r.proname AND NOT EXISTS (
      SELECT 1
      FROM pg_catalog.pg_proc p2
      JOIN pg_catalog.pg_namespace n2 ON n2.oid = p2.pronamespace
      WHERE n2.nspname = 'public'
        AND p2.proname = v_new
        AND pg_catalog.pg_get_function_identity_arguments(p2.oid) = r.args
    ) THEN
      EXECUTE pg_catalog.format(
        'ALTER %s public.%I(%s) RENAME TO %I',
        CASE r.prokind WHEN 'p' THEN 'PROCEDURE' ELSE 'FUNCTION' END,
        r.proname, r.args, v_new
      );
    END IF;
  END LOOP;
END
$rename_functions$;

-- 5. Rewrite function bodies so they call the new table and function names.
DO $rewrite_function_bodies$
DECLARE
  r record;
  v_def text;
BEGIN
  FOR r IN
    SELECT p.oid, pg_catalog.pg_get_functiondef(p.oid) AS def
    FROM pg_catalog.pg_proc p
    JOIN pg_catalog.pg_namespace n ON n.oid = p.pronamespace
    WHERE n.nspname = 'public'
      AND p.prokind IN ('f', 'p', 'w')
      AND (
        p.proname LIKE 'christwood\_%' ESCAPE '\'
        OR p.proname IN (
          'get_public_christwood_state',
          'get_public_christwood_state_with_rosters',
          'get_christwood_state',
          'get_christwood_state_with_rosters'
        )
      )
  LOOP
    v_def := r.def;
    v_def := pg_catalog.replace(v_def, 'get_public_forces_state_with_rosters', 'get_public_christwood_state_with_rosters');
    v_def := pg_catalog.replace(v_def, 'get_public_forces_state', 'get_public_christwood_state');
    v_def := pg_catalog.replace(v_def, 'get_csw_forces_state_with_rosters', 'get_christwood_state_with_rosters');
    v_def := pg_catalog.replace(v_def, 'get_csw_forces_state', 'get_christwood_state');
    v_def := pg_catalog.replace(v_def, 'csw_forces_state', 'christwood_state');
    v_def := pg_catalog.replace(v_def, 'csw_', 'christwood_');
    EXECUTE v_def;
  END LOOP;
END
$rewrite_function_bodies$;

NOTIFY pgrst, 'reload schema';

-- 6. Verification: both queries should return zero rows.
SELECT c.relname AS remaining_csw_relation
FROM pg_catalog.pg_class c
JOIN pg_catalog.pg_namespace n ON n.oid = c.relnamespace
WHERE n.nspname = 'public' AND c.relname LIKE 'csw\_%' ESCAPE '\';

SELECT p.proname AS remaining_csw_function
FROM pg_catalog.pg_proc p
JOIN pg_catalog.pg_namespace n ON n.oid = p.pronamespace
WHERE n.nspname = 'public' AND p.proname LIKE 'csw\_%' ESCAPE '\';

COMMIT;
