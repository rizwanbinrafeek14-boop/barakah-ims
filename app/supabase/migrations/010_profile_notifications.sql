-- 010: Profile pictures and display names; email/password change requests that an admin approves;
--      phone/desktop notifications for calls (Web Push). SAFE TO RE-RUN. Needs 002 (role functions) and 009 (call history).
CREATE EXTENSION IF NOT EXISTS "uuid-ossp";
DO $$ BEGIN
  IF to_regprocedure('public.bims_role()') IS NULL THEN RAISE EXCEPTION 'Run migration 002 first (it creates the role functions).'; END IF;
  IF to_regclass('public.call_logs') IS NULL THEN RAISE EXCEPTION 'Run migration 009 first (call history).'; END IF;
END $$;

-- ── 1. Profile picture; people edit only their own name and picture ──────────────────────
ALTER TABLE profiles ADD COLUMN IF NOT EXISTS avatar_url TEXT;

-- A separate trigger from 005's guard, so re-running 005 never removes it.
-- Non-admins may change only their own row, and on it only: display name, picture, last sign-in,
-- and the email copy when it matches their sign-in email (the app keeps it in step after an approved change).
CREATE OR REPLACE FUNCTION public.bims_guard_profile_self() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF auth.uid() IS NULL OR coalesce(public.bims_role(), '') = 'admin' THEN RETURN NEW; END IF; -- SQL editor, service role, admins
  IF OLD.id IS DISTINCT FROM auth.uid() THEN RAISE EXCEPTION 'You can only change your own profile'; END IF;
  IF NEW.id IS DISTINCT FROM OLD.id OR NEW.username IS DISTINCT FROM OLD.username OR NEW.created_at IS DISTINCT FROM OLD.created_at THEN
    RAISE EXCEPTION 'Only an admin can change that';
  END IF;
  IF NEW.email IS DISTINCT FROM OLD.email AND NEW.email IS DISTINCT FROM (auth.jwt() ->> 'email') THEN
    RAISE EXCEPTION 'Ask an admin to change your email (My profile → Request email change)';
  END IF;
  NEW.full_name := nullif(left(trim(coalesce(NEW.full_name, '')), 80), '');
  RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS bims_guard_profile_self ON profiles;
CREATE TRIGGER bims_guard_profile_self BEFORE UPDATE ON profiles FOR EACH ROW EXECUTE FUNCTION public.bims_guard_profile_self();

-- Pictures: public bucket (shown across the app), 2 MB, images only; you can only write inside your own folder.
DO $$ BEGIN
  IF to_regclass('storage.buckets') IS NOT NULL AND to_regclass('storage.objects') IS NOT NULL THEN
    INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
    VALUES ('avatars', 'avatars', true, 2097152, ARRAY['image/jpeg', 'image/png', 'image/webp'])
    ON CONFLICT (id) DO UPDATE SET public = true, file_size_limit = 2097152, allowed_mime_types = ARRAY['image/jpeg', 'image/png', 'image/webp'];
    IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE schemaname = 'storage' AND tablename = 'objects' AND policyname = 'avatars_insert_own') THEN
      CREATE POLICY avatars_insert_own ON storage.objects FOR INSERT TO authenticated WITH CHECK (bucket_id = 'avatars' AND split_part(name, '/', 1) = auth.uid()::text);
      CREATE POLICY avatars_update_own ON storage.objects FOR UPDATE TO authenticated USING (bucket_id = 'avatars' AND split_part(name, '/', 1) = auth.uid()::text);
      CREATE POLICY avatars_delete_own ON storage.objects FOR DELETE TO authenticated USING (bucket_id = 'avatars' AND split_part(name, '/', 1) = auth.uid()::text);
      CREATE POLICY avatars_read ON storage.objects FOR SELECT USING (bucket_id = 'avatars');
    END IF;
  END IF;
END $$;

-- ── 2. Email / password change requests ──────────────────────────────────────────────────
-- Someone asks; an admin approves or rejects (through the team-actions function, which holds the
-- service key). An approved email change is applied at once; an approved password change lets the
-- person set a new password within 24 hours. New passwords are never stored here.
CREATE TABLE IF NOT EXISTS account_requests (id UUID PRIMARY KEY DEFAULT uuid_generate_v4());
ALTER TABLE account_requests
  ADD COLUMN IF NOT EXISTS user_id UUID NOT NULL DEFAULT auth.uid(),
  ADD COLUMN IF NOT EXISTS kind TEXT NOT NULL,                       -- email | password
  ADD COLUMN IF NOT EXISTS new_email TEXT,
  ADD COLUMN IF NOT EXISTS reason TEXT,
  ADD COLUMN IF NOT EXISTS status TEXT NOT NULL DEFAULT 'pending',   -- pending | approved | rejected | done | cancelled
  ADD COLUMN IF NOT EXISTS admin_note TEXT,
  ADD COLUMN IF NOT EXISTS decided_by UUID,
  ADD COLUMN IF NOT EXISTS decided_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS expires_at TIMESTAMPTZ,                   -- approved password change: set it before this
  ADD COLUMN IF NOT EXISTS created_at TIMESTAMPTZ NOT NULL DEFAULT NOW();
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'account_requests_kind_check') THEN
    ALTER TABLE account_requests ADD CONSTRAINT account_requests_kind_check CHECK (kind IN ('email', 'password'));
    ALTER TABLE account_requests ADD CONSTRAINT account_requests_status_check CHECK (status IN ('pending', 'approved', 'rejected', 'done', 'cancelled'));
    ALTER TABLE account_requests ADD CONSTRAINT account_requests_email_check CHECK (kind <> 'email' OR new_email ~* '^[^@\s]+@[^@\s]+\.[^@\s]+$');
  END IF;
END $$;
-- One open request of each kind per person.
CREATE UNIQUE INDEX IF NOT EXISTS account_requests_one_open ON account_requests (user_id, kind) WHERE status IN ('pending', 'approved');
CREATE INDEX IF NOT EXISTS account_requests_pending ON account_requests (created_at) WHERE status = 'pending';

ALTER TABLE account_requests ENABLE ROW LEVEL SECURITY;
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE tablename = 'account_requests' AND policyname = 'account_requests_select') THEN
    CREATE POLICY account_requests_select ON account_requests FOR SELECT TO authenticated USING (user_id = auth.uid() OR public.bims_is_admin());
    CREATE POLICY account_requests_insert ON account_requests FOR INSERT TO authenticated
      WITH CHECK (user_id = auth.uid() AND status = 'pending' AND decided_by IS NULL AND expires_at IS NULL AND public.bims_role() IS NOT NULL);
  END IF;
END $$;
-- Withdraw your own open request (all other changes go through the team-actions function).
CREATE OR REPLACE FUNCTION public.account_request_cancel(p_id UUID) RETURNS void
LANGUAGE sql SECURITY DEFINER SET search_path = public AS $$
  UPDATE account_requests SET status = 'cancelled', decided_at = NOW() WHERE id = p_id AND user_id = auth.uid() AND status IN ('pending', 'approved')
$$;
REVOKE ALL ON FUNCTION public.account_request_cancel(UUID) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.account_request_cancel(UUID) TO authenticated;

-- ── 3. Notifications (Web Push) ──────────────────────────────────────────────────────────
-- One row per phone/computer that turned notifications on.
CREATE TABLE IF NOT EXISTS push_subscriptions (id UUID PRIMARY KEY DEFAULT uuid_generate_v4());
ALTER TABLE push_subscriptions
  ADD COLUMN IF NOT EXISTS user_id UUID NOT NULL DEFAULT auth.uid(),
  ADD COLUMN IF NOT EXISTS endpoint TEXT NOT NULL,
  ADD COLUMN IF NOT EXISTS p256dh TEXT NOT NULL,
  ADD COLUMN IF NOT EXISTS auth TEXT NOT NULL,
  ADD COLUMN IF NOT EXISTS device TEXT,
  ADD COLUMN IF NOT EXISTS created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  ADD COLUMN IF NOT EXISTS last_used_at TIMESTAMPTZ;
CREATE UNIQUE INDEX IF NOT EXISTS push_subscriptions_endpoint ON push_subscriptions (endpoint);
CREATE INDEX IF NOT EXISTS push_subscriptions_user ON push_subscriptions (user_id);
ALTER TABLE push_subscriptions ENABLE ROW LEVEL SECURITY;
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE tablename = 'push_subscriptions' AND policyname = 'push_subscriptions_own') THEN
    CREATE POLICY push_subscriptions_own ON push_subscriptions FOR SELECT TO authenticated USING (user_id = auth.uid());
  END IF;
END $$;

-- The VAPID key pair that signs notifications. Readable by nobody but the service role (the team-actions function);
-- an admin creates it once from Settings → Notifications. Only the public half is handed out.
CREATE TABLE IF NOT EXISTS push_config (id INT PRIMARY KEY DEFAULT 1 CHECK (id = 1));
ALTER TABLE push_config
  ADD COLUMN IF NOT EXISTS public_key TEXT,
  ADD COLUMN IF NOT EXISTS private_key TEXT,
  ADD COLUMN IF NOT EXISTS created_at TIMESTAMPTZ NOT NULL DEFAULT NOW();
ALTER TABLE push_config ENABLE ROW LEVEL SECURITY; -- no policies on purpose
REVOKE ALL ON push_config FROM anon, authenticated;

CREATE OR REPLACE FUNCTION public.push_public_key() RETURNS TEXT
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT public_key FROM push_config WHERE id = 1 AND public.bims_role() IS NOT NULL
$$;
-- Admin only. Replacing the keys signs everyone out of notifications (they turn them on again).
CREATE OR REPLACE FUNCTION public.push_set_keys(p_public TEXT, p_private TEXT) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF NOT public.bims_is_admin() THEN RAISE EXCEPTION 'Only an admin can set up notifications'; END IF;
  IF length(coalesce(p_public, '')) < 80 OR length(coalesce(p_private, '')) < 40 THEN RAISE EXCEPTION 'Bad key'; END IF;
  INSERT INTO push_config (id, public_key, private_key, created_at) VALUES (1, p_public, p_private, NOW())
  ON CONFLICT (id) DO UPDATE SET public_key = EXCLUDED.public_key, private_key = EXCLUDED.private_key, created_at = NOW();
  DELETE FROM push_subscriptions WHERE true; -- Supabase refuses a DELETE with no WHERE
END $$;
-- Turn notifications on for this device (a shared device moves to whoever signed in last).
CREATE OR REPLACE FUNCTION public.push_subscribe(p_endpoint TEXT, p_p256dh TEXT, p_auth TEXT, p_device TEXT) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF public.bims_role() IS NULL THEN RAISE EXCEPTION 'Not allowed'; END IF;
  IF p_endpoint !~ '^https://' THEN RAISE EXCEPTION 'Bad endpoint'; END IF;
  INSERT INTO push_subscriptions (user_id, endpoint, p256dh, auth, device) VALUES (auth.uid(), p_endpoint, p_p256dh, p_auth, left(p_device, 120))
  ON CONFLICT (endpoint) DO UPDATE SET user_id = auth.uid(), p256dh = EXCLUDED.p256dh, auth = EXCLUDED.auth, device = EXCLUDED.device, created_at = NOW();
END $$;
CREATE OR REPLACE FUNCTION public.push_unsubscribe(p_endpoint TEXT) RETURNS void
LANGUAGE sql SECURITY DEFINER SET search_path = public AS $$
  DELETE FROM push_subscriptions WHERE endpoint = p_endpoint AND user_id = auth.uid()
$$;
REVOKE ALL ON FUNCTION public.push_public_key(), public.push_set_keys(TEXT, TEXT), public.push_subscribe(TEXT, TEXT, TEXT, TEXT), public.push_unsubscribe(TEXT) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.push_public_key(), public.push_set_keys(TEXT, TEXT), public.push_subscribe(TEXT, TEXT, TEXT, TEXT), public.push_unsubscribe(TEXT) TO authenticated;

-- Live updates for the request list (admins see new requests; people see the answer).
DO $$ BEGIN
  IF EXISTS (SELECT 1 FROM pg_publication WHERE pubname = 'supabase_realtime')
     AND NOT EXISTS (SELECT 1 FROM pg_publication_tables WHERE pubname = 'supabase_realtime' AND schemaname = 'public' AND tablename = 'account_requests') THEN
    ALTER PUBLICATION supabase_realtime ADD TABLE public.account_requests;
  END IF;
END $$;

NOTIFY pgrst, 'reload schema';
