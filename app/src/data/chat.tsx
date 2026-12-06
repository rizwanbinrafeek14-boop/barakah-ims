import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useLocation, useNavigate } from 'react-router-dom';
import { toast } from 'sonner';
import { must, sb } from '@/lib/supabase';
import { useAuth } from '@/lib/auth';
import { useProfiles } from '@/data/queries';
import type { Attachment, ChatMessage, ChatRoom, RecordLink } from '@/domain/types';

export const BUCKET = 'chat-files';
export const MAX_FILE = 25 * 1024 * 1024;
export const ck = { rooms: ['chat', 'rooms'] as const, unread: ['chat', 'unread'] as const, msgs: (room: string) => ['chat', 'msgs', room] as const };

export function useChatRooms() {
  return useQuery({
    queryKey: ck.rooms,
    queryFn: async () => {
      await sb.rpc('chat_join_public'); // joins you to the public channels you may see (so unread counts work)
      return must(await sb.from('chat_rooms').select('*, chat_members(user_id, last_read_at, muted)').order('last_message_at', { ascending: false, nullsFirst: false })) as ChatRoom[];
    },
    retry: false,
  });
}
export function useChatUnread() {
  return useQuery({
    queryKey: ck.unread,
    queryFn: async () => {
      const rows = must(await sb.rpc('chat_unread')) as { room_id: string; unread: number; mentions: number }[];
      return new Map(rows.map((r) => [r.room_id, { unread: Number(r.unread), mentions: Number(r.mentions) }]));
    },
    retry: false, refetchInterval: 120_000,
  });
}
export function useMessages(room: string | null, limit: number) {
  return useQuery({
    queryKey: [...ck.msgs(room || ''), limit],
    enabled: !!room,
    queryFn: async () => (must(await sb.from('chat_messages').select('*').eq('room_id', room!).order('created_at', { ascending: false }).limit(limit)) as ChatMessage[]).reverse(),
  });
}

export async function sendMessage(m: { room: string; sender: string; body?: string; attachments?: Attachment[]; reply_to?: string | null; mentions?: string[]; record?: RecordLink | null }) {
  must(await sb.from('chat_messages').insert({ room_id: m.room, sender_id: m.sender, body: m.body?.trim() || null, attachments: m.attachments || [], reply_to: m.reply_to || null, mentions: m.mentions || [], record: m.record || null }));
}
export async function uploadChatFile(room: string, file: File, extra?: { kind?: 'voice'; duration?: number }): Promise<Attachment> {
  if (file.size > MAX_FILE) throw new Error(`${file.name} is larger than 25 MB`);
  const path = `${room}/${Date.now()}_${Math.random().toString(36).slice(2, 7)}_${file.name.replace(/[^\w.-]+/g, '_').slice(-80)}`;
  must(await sb.storage.from(BUCKET).upload(path, file, { contentType: file.type || undefined }));
  return { name: file.name, path, type: file.type || 'application/octet-stream', size: file.size, kind: extra?.kind || (file.type.startsWith('image/') ? 'image' : 'file'), duration: extra?.duration };
}
export function useSignedUrl(path: string | null) {
  return useQuery({
    queryKey: ['chat', 'url', path], enabled: !!path, staleTime: 50 * 60_000, gcTime: 60 * 60_000,
    queryFn: async () => must(await sb.storage.from(BUCKET).createSignedUrl(path!, 3600)).signedUrl,
  });
}
export async function downloadAttachment(a: Attachment) {
  const url = must(await sb.storage.from(BUCKET).createSignedUrl(a.path, 300, { download: a.name })).signedUrl;
  const el = document.createElement('a'); el.href = url; el.download = a.name; document.body.appendChild(el); el.click(); el.remove();
}

interface ChatCtx { unreadTotal: number; mentionTotal: number; activeRoom: string | null; typing: Record<string, string[]>; sendTyping(room: string): void; notifyPermission: NotificationPermission | 'unsupported'; askNotify(): void }
const Ctx = createContext<ChatCtx>({ unreadTotal: 0, mentionTotal: 0, activeRoom: null, typing: {}, sendTyping: () => {}, notifyPermission: 'unsupported', askNotify: () => {} });
export const useChat = () => useContext(Ctx);

function beep() {
  try {
    const a = new AudioContext(); const o = a.createOscillator(); const g = a.createGain();
    o.type = 'sine'; o.frequency.value = 880; g.gain.value = 0.04; o.connect(g); g.connect(a.destination); o.start(); o.stop(a.currentTime + 0.12); setTimeout(() => void a.close(), 300);
  } catch { /* sound blocked */ }
}

/** One live subscription for the whole app: refreshes chat data, shows notifications, tracks typing. */
export function ChatProvider({ children }: { children: ReactNode }) {
  const qc = useQueryClient();
  const { profile } = useAuth();
  const loc = useLocation();
  const nav = useNavigate();
  const { data: profiles = [] } = useProfiles();
  const { data: unread } = useChatUnread();
  const { data: rooms } = useChatRooms();
  const activeRoom = loc.pathname === '/chat' ? new URLSearchParams(loc.search).get('room') : null;
  const activeRef = useRef(activeRoom); activeRef.current = activeRoom;
  const roomsRef = useRef(rooms); roomsRef.current = rooms;
  const names = useRef(new Map<string, string>()); names.current = new Map(profiles.map((p) => [p.id, p.full_name || p.username || 'Someone']));
  const [typing, setTyping] = useState<Record<string, string[]>>({});
  const tch = useRef<ReturnType<typeof sb.channel> | null>(null);
  const lastTyping = useRef(0);
  const [perm, setPerm] = useState<NotificationPermission | 'unsupported'>(typeof Notification === 'undefined' ? 'unsupported' : Notification.permission);
  const timers = useRef(new Map<string, ReturnType<typeof setTimeout>>());

  useEffect(() => {
    if (!profile) return;
    let t: ReturnType<typeof setTimeout> | null = null;
    const refresh = () => { if (t) clearTimeout(t); t = setTimeout(() => { void qc.invalidateQueries({ queryKey: ck.rooms }); void qc.invalidateQueries({ queryKey: ck.unread }); }, 250); };
    const ch = sb.channel('chat-live')
      .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'chat_messages' }, (p) => {
        const m = p.new as ChatMessage;
        void qc.invalidateQueries({ queryKey: ck.msgs(m.room_id) }); refresh();
        if (m.sender_id === profile.id) return;
        const room = roomsRef.current?.find((r) => r.id === m.room_id);
        const mine = room?.chat_members?.find((x) => x.user_id === profile.id);
        if (mine?.muted) return;
        const mentioned = m.mentions?.includes(profile.id);
        const here = activeRef.current === m.room_id && !document.hidden;
        if (here || !room || (!mentioned && !mine && room.kind !== 'dm')) return;
        const who = names.current.get(m.sender_id) || 'Someone';
        const title = room.kind === 'dm' ? who : `${who} · ${room.name || 'Chat'}`;
        const body = m.body || (m.attachments?.[0] ? `📎 ${m.attachments[0].name}` : m.record?.label || 'New message');
        beep();
        if (perm === 'granted' && document.hidden) { const n = new Notification(title, { body, tag: m.room_id, icon: '/icon-192.png' }); n.onclick = () => { window.focus(); nav(`/chat?room=${m.room_id}`); n.close(); }; }
        else toast(title, { description: body.slice(0, 120), action: { label: 'Open', onClick: () => nav(`/chat?room=${m.room_id}`) }, duration: 5000 });
      })
      .on('postgres_changes', { event: 'UPDATE', schema: 'public', table: 'chat_messages' }, (p) => { void qc.invalidateQueries({ queryKey: ck.msgs((p.new as ChatMessage).room_id) }); refresh(); })
      .on('postgres_changes', { event: '*', schema: 'public', table: 'chat_members' }, (p) => { void qc.invalidateQueries({ queryKey: ck.rooms }); if ((p.new as { user_id?: string })?.user_id === profile.id) void qc.invalidateQueries({ queryKey: ck.unread }); })
      .on('postgres_changes', { event: '*', schema: 'public', table: 'chat_rooms' }, refresh)
      .subscribe();
    const tc = sb.channel('chat-typing', { config: { broadcast: { self: false } } })
      .on('broadcast', { event: 'typing' }, ({ payload }) => {
        const { room, user } = payload as { room: string; user: string };
        if (user === profile.id) return;
        const name = names.current.get(user) || 'Someone';
        setTyping((s) => ({ ...s, [room]: [...new Set([...(s[room] || []), name])] }));
        const key = room + user; clearTimeout(timers.current.get(key));
        timers.current.set(key, setTimeout(() => setTyping((s) => ({ ...s, [room]: (s[room] || []).filter((n) => n !== name) })), 3500));
      }).subscribe();
    tch.current = tc;
    return () => { if (t) clearTimeout(t); void sb.removeChannel(ch); void sb.removeChannel(tc); tch.current = null; };
  }, [profile, qc, nav, perm]);

  // Keep the tab title honest: "(3) Barakah IMS"
  const unreadTotal = useMemo(() => [...(unread?.values() || [])].reduce((a, x) => a + x.unread, 0), [unread]);
  const mentionTotal = useMemo(() => [...(unread?.values() || [])].reduce((a, x) => a + x.mentions, 0), [unread]);
  useEffect(() => { const base = document.title.replace(/^\(\d+\)\s*/, ''); document.title = unreadTotal ? `(${unreadTotal}) ${base}` : base; }, [unreadTotal, loc.pathname]);

  const sendTyping = useCallback((room: string) => {
    if (!profile || Date.now() - lastTyping.current < 2000) return;
    lastTyping.current = Date.now();
    void tch.current?.send({ type: 'broadcast', event: 'typing', payload: { room, user: profile.id } });
  }, [profile]);
  const askNotify = useCallback(() => { if (typeof Notification !== 'undefined') void Notification.requestPermission().then(setPerm); }, []);

  return <Ctx.Provider value={{ unreadTotal, mentionTotal, activeRoom, typing, sendTyping, notifyPermission: perm, askNotify }}>{children}</Ctx.Provider>;
}
