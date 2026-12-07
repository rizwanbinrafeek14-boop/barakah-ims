-- 009: Call history for the in-app staff calls (missed / incoming / outgoing, missed-call badge). SAFE TO RE-RUN.
-- Needs migration 002 (role functions). One row per person rung: a group call (later) shares one call_id.
-- The caller's app writes and updates the row; the person rung can only see it and mark it seen.
CREATE EXTENSION IF NOT EXISTS "uuid-ossp";
DO $$ BEGIN
  IF to_regprocedure('public.bims_role()') IS NULL THEN RAISE EXCEPTION 'Run migration 002 first (it creates the role functions).'; END IF;
END $$;

CREATE TABLE IF NOT EXISTS call_logs (id UUID PRIMARY KEY DEFAULT uuid_generate_v4());
ALTER TABLE call_logs
  ADD COLUMN IF NOT EXISTS call_id UUID NOT NULL DEFAULT uuid_generate_v4(),
  ADD COLUMN IF NOT EXISTS room_id UUID,                                  -- the chat the call was started from
  ADD COLUMN IF NOT EXISTS caller_id UUID NOT NULL DEFAULT auth.uid(),
  ADD COLUMN IF NOT EXISTS callee_id UUID NOT NULL,
  ADD COLUMN IF NOT EXISTS kind TEXT NOT NULL DEFAULT 'voice',             -- voice | video
  ADD COLUMN IF NOT EXISTS status TEXT NOT NULL DEFAULT 'ringing',         -- ringing | answered | missed | declined | busy | cancelled | failed
  ADD COLUMN IF NOT EXISTS started_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  ADD COLUMN IF NOT EXISTS answered_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS ended_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS duration_s INT,
  ADD COLUMN IF NOT EXISTS seen_at TIMESTAMPTZ;                            -- when the person rung saw a missed call
CREATE UNIQUE INDEX IF NOT EXISTS call_logs_call_callee ON call_logs (call_id, callee_id);
CREATE INDEX IF NOT EXISTS call_logs_caller_time ON call_logs (caller_id, started_at DESC);
CREATE INDEX IF NOT EXISTS call_logs_callee_time ON call_logs (callee_id, started_at DESC);
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'call_logs_status_check') THEN
    ALTER TABLE call_logs ADD CONSTRAINT call_logs_status_check CHECK (status IN ('ringing', 'answered', 'missed', 'declined', 'busy', 'cancelled', 'failed'));
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'call_logs_kind_check') THEN
    ALTER TABLE call_logs ADD CONSTRAINT call_logs_kind_check CHECK (kind IN ('voice', 'video'));
  END IF;
END $$;

ALTER TABLE call_logs ENABLE ROW LEVEL SECURITY;
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE tablename = 'call_logs' AND policyname = 'call_logs_select') THEN
    -- Only the two people on a call see it (admins too see only their own calls).
    CREATE POLICY call_logs_select ON call_logs FOR SELECT TO authenticated USING (caller_id = auth.uid() OR callee_id = auth.uid());
    CREATE POLICY call_logs_insert ON call_logs FOR INSERT TO authenticated WITH CHECK (caller_id = auth.uid() AND callee_id <> auth.uid() AND public.bims_role() IS NOT NULL);
    CREATE POLICY call_logs_update ON call_logs FOR UPDATE TO authenticated USING (caller_id = auth.uid()) WITH CHECK (caller_id = auth.uid());
  END IF;
END $$;

-- A call counts as missed for the person rung if nobody answered: no answer, the caller gave up, they were busy,
-- or it is still "ringing" two minutes on (the caller's app closed before it could write the outcome).
CREATE OR REPLACE FUNCTION public.call_is_missed(c call_logs) RETURNS boolean
LANGUAGE sql STABLE SET search_path = public AS $$
  SELECT c.status IN ('missed', 'cancelled', 'busy') OR (c.status = 'ringing' AND c.started_at < NOW() - INTERVAL '2 minutes')
$$;

CREATE OR REPLACE FUNCTION public.call_missed_count() RETURNS INT
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT count(*)::int FROM call_logs c
  WHERE public.bims_role() IS NOT NULL AND c.callee_id = auth.uid() AND c.seen_at IS NULL AND public.call_is_missed(c)
$$;

CREATE OR REPLACE FUNCTION public.call_mark_seen() RETURNS void
LANGUAGE sql SECURITY DEFINER SET search_path = public AS $$
  UPDATE call_logs SET seen_at = NOW() WHERE callee_id = auth.uid() AND seen_at IS NULL AND public.bims_role() IS NOT NULL
$$;

REVOKE ALL ON FUNCTION public.call_missed_count(), public.call_mark_seen() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.call_is_missed(call_logs), public.call_missed_count(), public.call_mark_seen() TO authenticated;

-- Live updates (the missed-call badge refreshes on its own).
DO $$ BEGIN
  IF EXISTS (SELECT 1 FROM pg_publication WHERE pubname = 'supabase_realtime')
     AND NOT EXISTS (SELECT 1 FROM pg_publication_tables WHERE pubname = 'supabase_realtime' AND schemaname = 'public' AND tablename = 'call_logs') THEN
    ALTER PUBLICATION supabase_realtime ADD TABLE public.call_logs;
  END IF;
END $$;

NOTIFY pgrst, 'reload schema';
