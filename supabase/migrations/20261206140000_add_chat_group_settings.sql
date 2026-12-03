-- Adds per-channel controls for coaches and ADs. Team channels keep their
-- message permission in csw_forces_state; custom groups store all settings
-- on csw_chat_channels so every member receives them with the channel row.

ALTER TABLE public.csw_chat_channels
  ADD COLUMN IF NOT EXISTS description text NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS allow_reactions boolean NOT NULL DEFAULT true,
  ADD COLUMN IF NOT EXISTS allow_attachments boolean NOT NULL DEFAULT true,
  ADD COLUMN IF NOT EXISTS delete_permission text NOT NULL DEFAULT 'AUTHOR_OR_AD';

ALTER TABLE public.csw_chat_channels
  DROP CONSTRAINT IF EXISTS csw_chat_channels_permission_check;
ALTER TABLE public.csw_chat_channels
  ADD CONSTRAINT csw_chat_channels_permission_check
  CHECK (permission IN ('ALL', 'STAFF_ONLY', 'AD_ONLY'));

ALTER TABLE public.csw_chat_channels
  DROP CONSTRAINT IF EXISTS csw_chat_channels_delete_permission_check;
ALTER TABLE public.csw_chat_channels
  ADD CONSTRAINT csw_chat_channels_delete_permission_check
  CHECK (delete_permission IN ('AUTHOR_OR_AD', 'STAFF', 'AD'));

ALTER TABLE public.csw_chat_channels
  DROP CONSTRAINT IF EXISTS csw_chat_channels_description_length_check;
ALTER TABLE public.csw_chat_channels
  ADD CONSTRAINT csw_chat_channels_description_length_check
  CHECK (char_length(description) <= 200);

NOTIFY pgrst, 'reload schema';
