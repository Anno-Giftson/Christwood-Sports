-- The portal presents all schedules in India Standard Time.
ALTER TABLE public.csw_school_settings
  ALTER COLUMN automation_timezone SET DEFAULT 'Asia/Kolkata';

UPDATE public.csw_school_settings
SET automation_timezone = 'Asia/Kolkata'
WHERE id = 'primary'
  AND automation_timezone = 'UTC';
