-- Personal command center appearance and workspace mode.
ALTER TABLE public.csw_user_preferences
  ADD COLUMN IF NOT EXISTS ui_preferences jsonb NOT NULL DEFAULT '{}'::jsonb;

ALTER TABLE public.csw_user_preferences
  DROP CONSTRAINT IF EXISTS csw_user_preferences_ui_preferences_check;

ALTER TABLE public.csw_user_preferences
  ADD CONSTRAINT csw_user_preferences_ui_preferences_check
  CHECK (jsonb_typeof(ui_preferences) = 'object' AND pg_column_size(ui_preferences) <= 4000);

COMMENT ON COLUMN public.csw_user_preferences.ui_preferences IS
  'Per-user command center layout, accent, density, and style preferences.';
