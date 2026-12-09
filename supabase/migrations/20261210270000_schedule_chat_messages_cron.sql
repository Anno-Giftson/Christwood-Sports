-- Send due scheduled chat announcements every minute.

CREATE EXTENSION IF NOT EXISTS pg_cron;

DO $block$
BEGIN
  PERFORM cron.unschedule(job_name)
  FROM cron.job
  WHERE job_name = 'csw-scheduled-chat-messages';
EXCEPTION WHEN others THEN
  NULL;
END;
$block$;

SELECT cron.schedule(
  'csw-scheduled-chat-messages',
  '* * * * *',
  'SELECT public.csw_send_due_scheduled_chat_messages();'
);

NOTIFY pgrst, 'reload schema';
