-- 019: "Turn on notifications" failed with "DELETE requires a WHERE clause": Supabase refuses a DELETE that has
--      no WHERE, and push_set_keys (update 010) cleared the old phone subscriptions that way. Same function,
--      with WHERE true. SAFE TO RE-RUN. Changes nothing until an admin turns notifications on.
CREATE OR REPLACE FUNCTION public.push_set_keys(p_public TEXT, p_private TEXT) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF NOT public.bims_is_admin() THEN RAISE EXCEPTION 'Only an admin can set up notifications'; END IF;
  IF length(coalesce(p_public, '')) < 80 OR length(coalesce(p_private, '')) < 40 THEN RAISE EXCEPTION 'Bad key'; END IF;
  INSERT INTO push_config (id, public_key, private_key, created_at) VALUES (1, p_public, p_private, NOW())
  ON CONFLICT (id) DO UPDATE SET public_key = EXCLUDED.public_key, private_key = EXCLUDED.private_key, created_at = NOW();
  -- new keys make the old phone subscriptions useless: each person turns notifications on again
  DELETE FROM push_subscriptions WHERE true;
END $$;
REVOKE ALL ON FUNCTION public.push_set_keys(TEXT, TEXT) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.push_set_keys(TEXT, TEXT) TO authenticated;
