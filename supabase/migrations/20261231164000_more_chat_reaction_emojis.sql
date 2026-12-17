-- Expand the reaction picker from six emojis to a broader common set.
DROP POLICY IF EXISTS "Authorized members add reactions" ON public.csw_chat_reactions;

CREATE POLICY "Authorized members add reactions" ON public.csw_chat_reactions
  FOR INSERT TO authenticated
  WITH CHECK (
    lower(user_email) = lower(COALESCE(auth.jwt() ->> 'email', ''))
    AND EXISTS (
      SELECT 1 FROM public.csw_profiles p
      WHERE p.id = auth.uid()
        AND p.full_name = user_name
        AND NULLIF(btrim(p.full_name), '') IS NOT NULL
    )
    AND emoji = ANY (ARRAY[
      '👍', '❤️', '😂', '🔥', '👏', '😮',
      '😀', '😁', '😊', '😍', '😘', '😎', '🤩', '🥳',
      '😢', '😭', '😡', '😤', '😱', '🤔', '🤯', '😴', '🤒',
      '🙌', '👊', '🤝', '🙏', '💪', '✌️', '🤞', '👌',
      '💯', '✅', '❌', '⚠️', '🎉', '🏆', '🥇', '🥈', '🥉',
      '⚽', '🏀', '🏈', '⚾', '🎾', '🏐', '🏃', '👀', '💬', '💡'
    ]::text[])
    AND EXISTS (
      SELECT 1 FROM public.csw_chat_messages m
      WHERE m.id::text = message_id
        AND m.channel_id = csw_chat_reactions.channel_id
        AND public.can_access_csw_chat_channel(m.channel_id, m.team_id)
    )
  );
