import { useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { MessageSquare, Phone, PhoneCall, PhoneIncoming, PhoneMissed, PhoneOff, PhoneOutgoing, Video } from 'lucide-react';
import { Button, Card, EmptyState, PageHeader, Segmented } from '@/components/ui';
import { SetupNotice } from '@/components/shared';
import { callKeys, isMissed, useCall, useCallHistory, useMissedCalls, type CallKind, type CallLog } from '@/data/calls';
import { useProfiles } from '@/data/queries';
import { useChatRooms } from '@/data/chat';
import { must, sb } from '@/lib/supabase';
import { useAuth } from '@/lib/auth';
import { useLive } from '@/lib/realtime';
import type { Profile } from '@/domain/types';
import { cn, errMsg } from '@/lib/utils';
import { dayLabel, hhmm } from './Messages';

const nameOf = (p?: Profile) => p?.full_name || p?.username || 'Unknown';
const initials = (s: string) => s.split(/\s+/).map((x) => x[0]).join('').slice(0, 2).toUpperCase();
const dur = (s: number | null) => (!s ? '' : s < 60 ? `${s}s` : `${Math.floor(s / 60)}m ${String(s % 60).padStart(2, '0')}s`);

/** How a call reads from your side, e.g. "Missed", "Outgoing · 2m 05s". */
function describe(c: CallLog, me: string): { text: string; tone: 'bad' | 'muted'; Icon: typeof Phone } {
  const d = describeStatus(c, me);
  return c.kind === 'video' ? { ...d, text: `Video · ${d.text}`, Icon: d.tone === 'bad' ? d.Icon : Video } : d;
}
function describeStatus(c: CallLog, me: string): { text: string; tone: 'bad' | 'muted'; Icon: typeof Phone } {
  const out = c.caller_id === me;
  if (c.status === 'answered') return { text: `${out ? 'Outgoing' : 'Incoming'}${c.duration_s ? ` · ${dur(c.duration_s)}` : ''}`, tone: 'muted', Icon: out ? PhoneOutgoing : PhoneIncoming };
  if (c.status === 'failed') return { text: 'Couldn’t connect', tone: 'muted', Icon: PhoneOff };
  if (c.status === 'declined') return { text: out ? 'Declined by them' : 'You declined', tone: 'muted', Icon: out ? PhoneOutgoing : PhoneIncoming };
  if (out) {
    if (c.status === 'ringing' && !isMissed(c)) return { text: 'Ringing…', tone: 'muted', Icon: PhoneOutgoing };
    return { text: c.status === 'busy' ? 'They were busy' : c.status === 'cancelled' ? 'Cancelled' : 'No answer', tone: 'muted', Icon: PhoneOutgoing };
  }
  if (c.status === 'ringing' && !isMissed(c)) return { text: 'Ringing…', tone: 'muted', Icon: PhoneIncoming };
  return { text: c.status === 'busy' ? 'Missed (you were on a call)' : 'Missed', tone: 'bad', Icon: PhoneMissed };
}

export default function Calls() {
  const { profile } = useAuth();
  const me = profile!.id;
  const qc = useQueryClient();
  const nav = useNavigate();
  const call = useCall();
  const { online } = useLive();
  const { data: calls = [], isLoading, error } = useCallHistory();
  const { data: missed = 0 } = useMissedCalls();
  const { data: profiles = [] } = useProfiles();
  const { data: rooms = [] } = useChatRooms();
  const groupRooms = useMemo(() => new Map(rooms.filter((r) => r.kind === 'group').map((r) => [r.id, r.name || 'Group'])), [rooms]);
  const [filter, setFilter] = useState<'all' | 'missed'>('all');
  const [busy, setBusy] = useState<string | null>(null);
  const pm = useMemo(() => new Map(profiles.map((p) => [p.id, p])), [profiles]);
  const onlineIds = useMemo(() => new Set(online.map((o) => o.id)), [online]);

  // Looking at this page clears the missed-call badge.
  useEffect(() => {
    if (!missed || error) return;
    void sb.rpc('call_mark_seen').then(() => void qc.invalidateQueries({ queryKey: callKeys.missed }));
  }, [missed, error, qc]);

  const rows = calls.filter((c) => filter === 'all' || (c.callee_id === me && isMissed(c)));
  const groups = useMemo(() => {
    const g: { day: string; rows: CallLog[] }[] = [];
    for (const c of rows) { const d = dayLabel(c.started_at); const last = g[g.length - 1]; if (last?.day === d) last.rows.push(c); else g.push({ day: d, rows: [c] }); }
    return g;
  }, [rows]);

  const dm = async (peer: string) => must(await sb.rpc('chat_open_dm', { p_other: peer })) as string;
  const callBack = async (peer: string, kind: CallKind) => {
    setBusy(peer);
    try { const room = await dm(peer); await call.start({ room, kind, people: [{ id: peer, name: nameOf(pm.get(peer)) }] }); }
    catch (e) { toast.error(errMsg(e)); }
    finally { setBusy(null); }
  };
  const message = async (c: CallLog, peer: string) => {
    try { nav(`/chat?room=${c.room_id || (await dm(peer))}`); } catch (e) { toast.error(errMsg(e)); }
  };

  if (error) return <Card><SetupNotice error={error} feature="Call history" /></Card>;

  return (
    <div className="mx-auto grid max-w-3xl gap-4">
      <PageHeader title="Calls" subtitle="Voice and video calls with your team. Start one here or from any direct message in Team Chat."
        actions={<Segmented value={filter} onChange={setFilter} options={[{ value: 'all', label: 'All' }, { value: 'missed', label: 'Missed' }]} />} />
      <Card className="overflow-hidden p-0">
        {isLoading && <div className="grid gap-2 p-4">{Array.from({ length: 6 }).map((_, i) => <div key={i} className="skeleton h-14" />)}</div>}
        {!isLoading && !rows.length && (
          <EmptyState icon={filter === 'missed' ? PhoneMissed : PhoneCall} className="py-14"
            title={filter === 'missed' ? 'No missed calls' : 'No calls yet'}
            description={filter === 'missed' ? 'Calls you didn’t answer will show here.' : 'Open a direct message in Team Chat and press the phone button to call a colleague.'}
            action={filter === 'all' ? <Button variant="primary" onClick={() => nav('/chat')}><MessageSquare />Open Team Chat</Button> : undefined} />
        )}
        {groups.map((g) => (
          <section key={g.day}>
            <h2 className="border-b border-line bg-surface-2/60 px-4 py-1.5 text-[11px] font-bold tracking-wider text-muted uppercase">{g.day}</h2>
            <ul className="divide-y divide-line">
              {g.rows.map((c) => {
                const peer = c.caller_id === me ? c.callee_id : c.caller_id;
                const name = nameOf(pm.get(peer));
                const d = describe(c, me);
                const inGroup = c.room_id ? groupRooms.get(c.room_id) : undefined;
                return (
                  <li key={c.id} className="flex items-center gap-3 px-4 py-3">
                    <span className="relative grid size-11 shrink-0 place-items-center rounded-full bg-gold-soft text-[13px] font-bold text-gold-ink">
                      {initials(name)}
                      {onlineIds.has(peer) && <span className="absolute -end-0.5 -bottom-0.5 size-3 rounded-full border-2 border-surface bg-ok" title="Online" />}
                    </span>
                    <span className="min-w-0 flex-1">
                      <span className={cn('block truncate text-[14.5px] font-semibold', d.tone === 'bad' ? 'text-bad' : 'text-ink')}>{name}</span>
                      <span className={cn('flex items-center gap-1.5 text-[13px]', d.tone === 'bad' ? 'text-bad' : 'text-muted')}><d.Icon className="size-3.5 shrink-0" aria-hidden /><span className="truncate">{d.text}{inGroup ? ` · in ${inGroup}` : ''}</span></span>
                    </span>
                    <span className="tabular shrink-0 text-xs text-muted">{hhmm(c.started_at)}</span>
                    <Button size="icon-sm" variant="ghost" aria-label={`Message ${name}`} title="Message" onClick={() => void message(c, peer)}><MessageSquare /></Button>
                    <Button size="icon-sm" variant="ghost" aria-label={`Video call ${name}`} title="Video call" disabled={busy === peer || call.state.phase !== 'idle'} onClick={() => void callBack(peer, 'video')}><Video /></Button>
                    <Button size="icon-sm" variant="secondary" aria-label={`Call ${name}`} title="Voice call" disabled={busy === peer || call.state.phase !== 'idle'} onClick={() => void callBack(peer, 'voice')}><Phone /></Button>
                  </li>
                );
              })}
            </ul>
          </section>
        ))}
      </Card>
    </div>
  );
}
