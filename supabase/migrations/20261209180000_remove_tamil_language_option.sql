-- Tamil is no longer offered. Normalize stored preferences and keep the
-- language column locked to English so older clients cannot reintroduce it.
UPDATE public.csw_user_preferences
SET language = 'en'
WHERE language <> 'en';

ALTER TABLE public.csw_user_preferences
DROP CONSTRAINT IF EXISTS csw_user_preferences_language_check;

ALTER TABLE public.csw_user_preferences
ADD CONSTRAINT csw_user_preferences_language_check
CHECK (language = 'en');
