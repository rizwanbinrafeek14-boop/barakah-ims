-- 008: Team chat (channels, groups, one-to-one, per-record threads) with file sharing. SAFE TO RE-RUN.
-- Needs migration 002 (role functions). Admins can read every room; everyone else sees only public
-- channels and the rooms they belong to. All room/membership changes go through the functions below.
CREATE EXTENSION IF NOT EXISTS "uuid-ossp";
DO $$ BEGIN
  IF to_regprocedure('public.bims_role()') IS NULL THEN RAISE EXCEPTION 'Run migration 002 first (it creates the role functions).'; END IF;
END $$;

CREATE TABLE IF NOT EXISTS chat_rooms (id UUID PRIMARY KEY DEFAULT uuid_generate_v4());
ALTER TABLE chat_rooms
  ADD COLUMN IF NOT EXISTS kind TEXT NOT NULL DEFAULT 'group',          -- channel | group | dm | thread
  ADD COLUMN IF NOT EXISTS name TEXT,
  ADD COLUMN IF NOT EXISTS is_public BOOLEAN NOT NULL DEFAULT FALSE,    -- visible to everyone (channels)
  ADD COLUMN IF NOT EXISTS min_role TEXT,                               -- NULL = everyone, 'manager' = managers and admins
  ADD COLUMN IF NOT EXISTS dm_key TEXT,
  ADD COLUMN IF NOT EXISTS ref_type TEXT,                               -- thread attached to a record, e.g. enquiry
  ADD COLUMN IF NOT EXISTS ref_id TEXT,
  ADD COLUMN IF NOT EXISTS created_by UUID,
  ADD COLUMN IF NOT EXISTS created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  ADD COLUMN IF NOT EXISTS last_message_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS last_message_preview TEXT,
  ADD COLUMN IF NOT EXISTS last_message_by UUID;
CREATE UNIQUE INDEX IF NOT EXISTS chat_rooms_dm_key ON chat_rooms (dm_key) WHERE dm_key IS NOT NULL;
CREATE UNIQUE INDEX IF NOT EXISTS chat_rooms_ref ON chat_rooms (ref_type, ref_id) WHERE ref_type IS NOT NULL;

CREATE TABLE IF NOT EXISTS chat_members (room_id UUID NOT NULL REFERENCES chat_rooms(id) ON DELETE CASCADE, user_id UUID NOT NULL, PRIMARY KEY (room_id, user_id));
ALTER TABLE chat_members
  ADD COLUMN IF NOT EXISTS last_read_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  ADD COLUMN IF NOT EXISTS muted BOOLEAN NOT NULL DEFAULT FALSE,
  ADD COLUMN IF NOT EXISTS joined_at TIMESTAMPTZ NOT NULL DEFAULT NOW();
CREATE INDEX IF NOT EXISTS chat_members_user ON chat_members (user_id);

CREATE TABLE IF NOT EXISTS chat_messages (id UUID PRIMARY KEY DEFAULT uuid_generate_v4());
ALTER TABLE chat_messages
  ADD COLUMN IF NOT EXISTS room_id UUID NOT NULL REFERENCES chat_rooms(id) ON DELETE CASCADE,
  ADD COLUMN IF NOT EXISTS sender_id UUID NOT NULL,
  ADD COLUMN IF NOT EXISTS body TEXT,
  ADD COLUMN IF NOT EXISTS attachments JSONB NOT NULL DEFAULT '[]'::jsonb,  -- [{name, path, type, size, duration?}]
  ADD COLUMN IF NOT EXISTS reply_to UUID,
  ADD COLUMN IF NOT EXISTS mentions UUID[] NOT NULL DEFAULT '{}',
  ADD COLUMN IF NOT EXISTS record JSONB,                                    -- {type, id, label, sub} linked enquiry/quotation/…
  ADD COLUMN IF NOT EXISTS pinned BOOLEAN NOT NULL DEFAULT FALSE,
  ADD COLUMN IF NOT EXISTS pinned_by UUID,
  ADD COLUMN IF NOT EXISTS edited_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS deleted_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS created_at TIMESTAMPTZ NOT NULL DEFAULT NOW();
CREATE INDEX IF NOT EXISTS chat_messages_room_time ON chat_messages (room_id, created_at DESC);

-- ── Access helpers (SECURITY DEFINER so policies don't recurse) ─────────────────────────
CREATE OR REPLACE FUNCTION public.chat_is_member(r UUID) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT EXISTS (SELECT 1 FROM chat_members WHERE room_id = r AND user_id = auth.uid())
$$;
CREATE OR REPLACE FUNCTION public.chat_can_post(r UUID) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT public.bims_role() IS NOT NULL AND (
    public.chat_is_member(r) OR EXISTS (SELECT 1 FROM chat_rooms x WHERE x.id = r AND x.is_public AND (x.min_role IS NULL OR public.bims_role() IN ('manager','admin'))))
$$;
CREATE OR REPLACE FUNCTION public.chat_can_see(r UUID) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT public.bims_role() IS NOT NULL AND (public.bims_role() = 'admin' OR public.chat_can_post(r))
$$;
GRANT EXECUTE ON FUNCTION public.chat_is_member(UUID), public.chat_can_post(UUID), public.chat_can_see(UUID) TO authenticated;

ALTER TABLE chat_rooms ENABLE ROW LEVEL SECURITY;
ALTER TABLE chat_members ENABLE ROW LEVEL SECURITY;
ALTER TABLE chat_messages ENABLE ROW LEVEL SECURITY;
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE tablename = 'chat_rooms' AND policyname = 'chat_rooms_select') THEN
    CREATE POLICY chat_rooms_select ON chat_rooms FOR SELECT TO authenticated USING (public.chat_can_see(id));
    CREATE POLICY chat_rooms_admin_update ON chat_rooms FOR UPDATE TO authenticated USING (public.bims_is_admin()) WITH CHECK (public.bims_is_admin());
    CREATE POLICY chat_rooms_admin_delete ON chat_rooms FOR DELETE TO authenticated USING (public.bims_is_admin());
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE tablename = 'chat_members' AND policyname = 'chat_members_select') THEN
    CREATE POLICY chat_members_select ON chat_members FOR SELECT TO authenticated USING (user_id = auth.uid() OR public.chat_can_see(room_id));
    CREATE POLICY chat_members_join ON chat_members FOR INSERT TO authenticated WITH CHECK (user_id = auth.uid() AND public.chat_can_post(room_id));
    CREATE POLICY chat_members_own_update ON chat_members FOR UPDATE TO authenticated USING (user_id = auth.uid()) WITH CHECK (user_id = auth.uid());
    CREATE POLICY chat_members_leave ON chat_members FOR DELETE TO authenticated USING (user_id = auth.uid() OR public.bims_is_admin());
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE tablename = 'chat_messages' AND policyname = 'chat_messages_select') THEN
    CREATE POLICY chat_messages_select ON chat_messages FOR SELECT TO authenticated USING (public.chat_can_see(room_id));
    CREATE POLICY chat_messages_insert ON chat_messages FOR INSERT TO authenticated WITH CHECK (sender_id = auth.uid() AND public.chat_can_post(room_id));
    CREATE POLICY chat_messages_edit_own ON chat_messages FOR UPDATE TO authenticated USING (sender_id = auth.uid() AND public.chat_can_post(room_id)) WITH CHECK (sender_id = auth.uid());
    CREATE POLICY chat_messages_admin_update ON chat_messages FOR UPDATE TO authenticated USING (public.bims_is_admin()) WITH CHECK (public.bims_is_admin());
  END IF;
END $$;

-- Keep the room list sorted and previewed; make sure the sender is a member (for unread tracking).
CREATE OR REPLACE FUNCTION public.chat_after_message() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  UPDATE chat_rooms SET last_message_at = NEW.created_at, last_message_by = NEW.sender_id,
    last_message_preview = left(CASE
      WHEN coalesce(trim(NEW.body), '') <> '' THEN NEW.body
      WHEN jsonb_array_length(NEW.attachments) > 0 THEN CASE WHEN NEW.attachments->0->>'kind' = 'voice' THEN 'Voice message' ELSE 'Attachment: ' || coalesce(NEW.attachments->0->>'name', 'file') END
      WHEN NEW.record IS NOT NULL THEN coalesce(NEW.record->>'label', 'Linked record')
      ELSE '' END, 120)
  WHERE id = NEW.room_id;
  INSERT INTO chat_members (room_id, user_id, last_read_at) VALUES (NEW.room_id, NEW.sender_id, NEW.created_at) ON CONFLICT (room_id, user_id) DO UPDATE SET last_read_at = GREATEST(chat_members.last_read_at, EXCLUDED.last_read_at);
  RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS chat_after_message ON chat_messages;
CREATE TRIGGER chat_after_message AFTER INSERT ON chat_messages FOR EACH ROW EXECUTE FUNCTION public.chat_after_message();

-- ── Functions the app calls ────────────────────────────────────────────────────────────
CREATE OR REPLACE FUNCTION public.chat_open_dm(p_other UUID) RETURNS UUID
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE me UUID := auth.uid(); k TEXT; rid UUID;
BEGIN
  IF public.bims_role() IS NULL THEN RAISE EXCEPTION 'Not allowed'; END IF;
  IF p_other = me OR NOT EXISTS (SELECT 1 FROM profiles WHERE id = p_other AND coalesce(status, 'active') <> 'inactive') THEN RAISE EXCEPTION 'Unknown user'; END IF;
  k := least(me::text, p_other::text) || ':' || greatest(me::text, p_other::text);
  SELECT id INTO rid FROM chat_rooms WHERE dm_key = k;
  IF rid IS NULL THEN
    INSERT INTO chat_rooms (kind, dm_key, created_by) VALUES ('dm', k, me) ON CONFLICT (dm_key) WHERE dm_key IS NOT NULL DO NOTHING RETURNING id INTO rid;
    IF rid IS NULL THEN SELECT id INTO rid FROM chat_rooms WHERE dm_key = k; END IF;
  END IF;
  INSERT INTO chat_members (room_id, user_id) VALUES (rid, me), (rid, p_other) ON CONFLICT DO NOTHING;
  RETURN rid;
END $$;

CREATE OR REPLACE FUNCTION public.chat_create_room(p_name TEXT, p_kind TEXT, p_public BOOLEAN, p_min_role TEXT, p_members UUID[]) RETURNS UUID
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE me UUID := auth.uid(); rid UUID;
BEGIN
  IF public.bims_role() IS NULL THEN RAISE EXCEPTION 'Not allowed'; END IF;
  IF coalesce(trim(p_name), '') = '' THEN RAISE EXCEPTION 'Give the chat a name'; END IF;
  IF p_kind NOT IN ('group', 'channel') THEN RAISE EXCEPTION 'Bad kind'; END IF;
  IF (p_kind = 'channel' OR p_public) AND NOT public.bims_is_admin() THEN RAISE EXCEPTION 'Only admins create public channels'; END IF;
  IF p_min_role IS NOT NULL AND p_min_role NOT IN ('manager') THEN RAISE EXCEPTION 'Bad role'; END IF;
  INSERT INTO chat_rooms (kind, name, is_public, min_role, created_by) VALUES (p_kind, trim(p_name), coalesce(p_public, false) OR p_kind = 'channel', p_min_role, me) RETURNING id INTO rid;
  INSERT INTO chat_members (room_id, user_id) SELECT rid, u FROM unnest(coalesce(p_members, '{}') || me) AS u WHERE EXISTS (SELECT 1 FROM profiles WHERE id = u AND coalesce(status, 'active') <> 'inactive') ON CONFLICT DO NOTHING;
  RETURN rid;
END $$;

CREATE OR REPLACE FUNCTION public.chat_add_members(p_room UUID, p_users UUID[]) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF NOT (public.bims_is_admin() OR EXISTS (SELECT 1 FROM chat_rooms WHERE id = p_room AND created_by = auth.uid() AND kind = 'group')) THEN RAISE EXCEPTION 'Only the creator or an admin can add people'; END IF;
  INSERT INTO chat_members (room_id, user_id) SELECT p_room, u FROM unnest(p_users) AS u WHERE EXISTS (SELECT 1 FROM profiles WHERE id = u AND coalesce(status, 'active') <> 'inactive') ON CONFLICT DO NOTHING;
END $$;

-- A discussion thread attached to a record (e.g. an enquiry). Visible to managers and admins.
CREATE OR REPLACE FUNCTION public.chat_thread(p_ref_type TEXT, p_ref_id TEXT, p_name TEXT) RETURNS UUID
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE rid UUID;
BEGIN
  IF public.bims_role() NOT IN ('manager', 'admin') THEN RAISE EXCEPTION 'Not allowed'; END IF;
  SELECT id INTO rid FROM chat_rooms WHERE ref_type = p_ref_type AND ref_id = p_ref_id;
  IF rid IS NULL THEN
    INSERT INTO chat_rooms (kind, name, is_public, min_role, ref_type, ref_id, created_by) VALUES ('thread', left(p_name, 120), true, 'manager', p_ref_type, p_ref_id, auth.uid())
    ON CONFLICT (ref_type, ref_id) WHERE ref_type IS NOT NULL DO NOTHING RETURNING id INTO rid;
    IF rid IS NULL THEN SELECT id INTO rid FROM chat_rooms WHERE ref_type = p_ref_type AND ref_id = p_ref_id; END IF;
  END IF;
  INSERT INTO chat_members (room_id, user_id) VALUES (rid, auth.uid()) ON CONFLICT DO NOTHING;
  RETURN rid;
END $$;

-- Everyone is joined to the public channels they may see (so unread counts work).
CREATE OR REPLACE FUNCTION public.chat_join_public() RETURNS void
LANGUAGE sql SECURITY DEFINER SET search_path = public AS $$
  INSERT INTO chat_members (room_id, user_id)
  SELECT r.id, auth.uid() FROM chat_rooms r
  WHERE public.bims_role() IS NOT NULL AND r.is_public AND r.kind = 'channel' AND (r.min_role IS NULL OR public.bims_role() IN ('manager', 'admin'))
  ON CONFLICT DO NOTHING
$$;

CREATE OR REPLACE FUNCTION public.chat_mark_read(p_room UUID) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF NOT public.chat_can_see(p_room) THEN RETURN; END IF;
  UPDATE chat_members SET last_read_at = NOW() WHERE room_id = p_room AND user_id = auth.uid();
END $$;

CREATE OR REPLACE FUNCTION public.chat_pin(p_msg UUID, p_pinned BOOLEAN) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE rid UUID;
BEGIN
  SELECT room_id INTO rid FROM chat_messages WHERE id = p_msg;
  IF rid IS NULL OR NOT public.chat_can_post(rid) THEN RAISE EXCEPTION 'Not allowed'; END IF;
  UPDATE chat_messages SET pinned = p_pinned, pinned_by = CASE WHEN p_pinned THEN auth.uid() END WHERE id = p_msg;
END $$;

-- Unread messages and @mentions per room for the signed-in user.
CREATE OR REPLACE FUNCTION public.chat_unread() RETURNS TABLE (room_id UUID, unread BIGINT, mentions BIGINT)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT cm.room_id,
         count(*) FILTER (WHERE x.sender_id <> auth.uid() AND x.created_at > cm.last_read_at AND x.deleted_at IS NULL),
         count(*) FILTER (WHERE x.sender_id <> auth.uid() AND x.created_at > cm.last_read_at AND x.deleted_at IS NULL AND auth.uid() = ANY (x.mentions))
  FROM chat_members cm
  JOIN chat_messages x ON x.room_id = cm.room_id
  WHERE cm.user_id = auth.uid() AND cm.muted = false AND public.bims_role() IS NOT NULL
  GROUP BY cm.room_id
$$;

-- Search messages and file names across every room you may see (row security applies).
CREATE OR REPLACE FUNCTION public.chat_search(p_q TEXT) RETURNS SETOF chat_messages
LANGUAGE sql STABLE SET search_path = public AS $$
  SELECT * FROM chat_messages
  WHERE deleted_at IS NULL AND length(trim(p_q)) >= 2
    AND (body ILIKE '%' || replace(replace(trim(p_q), '%', ''), '_', '') || '%' OR attachments::text ILIKE '%' || replace(replace(trim(p_q), '%', ''), '_', '') || '%')
  ORDER BY created_at DESC LIMIT 40
$$;
REVOKE ALL ON FUNCTION public.chat_search(TEXT) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.chat_search(TEXT) TO authenticated;

REVOKE ALL ON FUNCTION public.chat_open_dm(UUID), public.chat_create_room(TEXT, TEXT, BOOLEAN, TEXT, UUID[]), public.chat_add_members(UUID, UUID[]),
  public.chat_thread(TEXT, TEXT, TEXT), public.chat_join_public(), public.chat_mark_read(UUID), public.chat_pin(UUID, BOOLEAN), public.chat_unread() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.chat_open_dm(UUID), public.chat_create_room(TEXT, TEXT, BOOLEAN, TEXT, UUID[]), public.chat_add_members(UUID, UUID[]),
  public.chat_thread(TEXT, TEXT, TEXT), public.chat_join_public(), public.chat_mark_read(UUID), public.chat_pin(UUID, BOOLEAN), public.chat_unread() TO authenticated;

-- Starter channels (only created once).
INSERT INTO chat_rooms (kind, name, is_public)
SELECT 'channel', n, true FROM unnest(ARRAY['General', 'Sales', 'Purchasing', 'Warehouse']) AS n
WHERE NOT EXISTS (SELECT 1 FROM chat_rooms WHERE kind = 'channel');

-- Files: private bucket, 25 MB each; only people who can see the room can open its files.
CREATE OR REPLACE FUNCTION public.chat_path_room(p_name TEXT) RETURNS UUID
LANGUAGE plpgsql IMMUTABLE AS $$
BEGIN RETURN split_part(p_name, '/', 1)::uuid; EXCEPTION WHEN others THEN RETURN NULL; END $$;
GRANT EXECUTE ON FUNCTION public.chat_path_room(TEXT) TO authenticated;
DO $$ BEGIN
  IF to_regclass('storage.buckets') IS NOT NULL AND to_regclass('storage.objects') IS NOT NULL THEN
    INSERT INTO storage.buckets (id, name, public, file_size_limit) VALUES ('chat-files', 'chat-files', false, 26214400)
    ON CONFLICT (id) DO UPDATE SET public = false, file_size_limit = 26214400;
    IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE schemaname = 'storage' AND tablename = 'objects' AND policyname = 'chat_files_insert') THEN
      CREATE POLICY chat_files_insert ON storage.objects FOR INSERT TO authenticated WITH CHECK (bucket_id = 'chat-files' AND public.chat_can_post(public.chat_path_room(name)));
      CREATE POLICY chat_files_select ON storage.objects FOR SELECT TO authenticated USING (bucket_id = 'chat-files' AND public.chat_can_see(public.chat_path_room(name)));
    END IF;
  END IF;
END $$;

-- Live updates.
DO $$
DECLARE t TEXT;
BEGIN
  IF EXISTS (SELECT 1 FROM pg_publication WHERE pubname = 'supabase_realtime') THEN
    FOREACH t IN ARRAY ARRAY['chat_messages', 'chat_members', 'chat_rooms'] LOOP
      IF NOT EXISTS (SELECT 1 FROM pg_publication_tables WHERE pubname = 'supabase_realtime' AND schemaname = 'public' AND tablename = t) THEN
        EXECUTE format('ALTER PUBLICATION supabase_realtime ADD TABLE public.%I', t);
      END IF;
    END LOOP;
  END IF;
END $$;

NOTIFY pgrst, 'reload schema';
