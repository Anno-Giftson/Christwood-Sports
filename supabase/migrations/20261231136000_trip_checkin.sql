-- Bus/trip boarding check-in and return check-out on game RSVPs.
ALTER TABLE public.csw_game_rsvps
  ADD COLUMN IF NOT EXISTS checked_in_at timestamp with time zone,
  ADD COLUMN IF NOT EXISTS checked_out_at timestamp with time zone,
  ADD COLUMN IF NOT EXISTS checked_in_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS checked_out_by uuid REFERENCES auth.users(id) ON DELETE SET NULL;

CREATE INDEX IF NOT EXISTS idx_csw_game_rsvps_checkin
ON public.csw_game_rsvps (game_id, checked_in_at, checked_out_at);

NOTIFY pgrst, 'reload schema';
