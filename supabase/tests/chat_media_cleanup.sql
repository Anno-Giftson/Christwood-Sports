-- Verifies that the AD cleanup RPC returns only media owned by the message's
-- channel and sender. Run inside a transaction; the test rolls back its rows.
BEGIN;

DO $test$
DECLARE
  v_ad uuid;
  v_own_key text;
  v_result jsonb;
  v_paths text[];
  v_expected text;
BEGIN
  SELECT id INTO v_ad
  FROM public.csw_profiles
  WHERE role = 'AD'
  LIMIT 1;

  IF v_ad IS NULL THEN
    RAISE NOTICE 'Skipped chat media cleanup test: no AD profile';
    RETURN;
  END IF;

  PERFORM set_config('request.jwt.claims', json_build_object('sub', v_ad)::text, true);

  -- Browser-generated key for a 58-byte channel ID. PostgreSQL wraps base64
  -- output at 76 characters, so the RPC must unwrap it before comparing.
  v_own_key := 'c_dGVhbTptaWRkbGUtc2Nob29sLWdpcmxzLWluZG9vci10cmFjay1hbmQtZmllbGQtMTIzNDU2Nzg5MA';
  v_expected := v_own_key || '/' || v_ad::text || '/legit.jpg';

  INSERT INTO public.csw_chat_messages
    (team_id, sender_id, sender_name, message, channel_id, created_at)
  VALUES
    ('cleanup-test', v_ad, 'Cleanup Test',
     '[MEDIA:image:chat-media/' || v_expected || ']',
     'team:middle-school-girls-indoor-track-and-field-1234567890', now() - interval '100 days'),
    ('cleanup-test', v_ad, 'Cleanup Test',
     '[MEDIA:image:chat-media/' || v_own_key || '/00000000-0000-4000-8000-000000000001/victim.jpg]',
     'team:middle-school-girls-indoor-track-and-field-1234567890', now() - interval '100 days'),
    ('cleanup-test', v_ad, 'Cleanup Test',
     '[MEDIA:image:chat-media/other-channel/' || v_ad::text || '/other.jpg]',
     'team:middle-school-girls-indoor-track-and-field-1234567890', now() - interval '100 days');

  v_result := public.admin_cleanup_old_chat_media(90);
  v_paths := ARRAY(SELECT jsonb_array_elements_text(v_result -> 'paths'));

  IF v_paths <> ARRAY[v_expected] THEN
    RAISE EXCEPTION 'Unexpected cleanup paths: %', v_paths;
  END IF;

  IF EXISTS (
    SELECT 1 FROM public.csw_chat_messages
    WHERE team_id = 'cleanup-test' AND message LIKE '%chat-media/%'
  ) THEN
    RAISE EXCEPTION 'Old chat media tags were not removed';
  END IF;
END;
$test$;

ROLLBACK;
