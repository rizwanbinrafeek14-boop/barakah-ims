import { useEffect, useMemo, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { Phone, Video, ArrowLeft, Bell, BellOff, Bell as BellOn, Eye, Hash, MessageSquarePlus, Pin, Users, FolderOpen, Download, UserPlus } from 'lucide-react';
import { Badge, Button, Card, Checkbox, Dialog, EmptyState, Field, Input, SearchInput } from '@/components/ui';
import { SetupNotice } from '@/components/shared';
import { ck, downloadAttachment, useChat, useChatRooms, useChatUnread, useMessages } from '@/data/chat';
import { MAX_PEOPLE, useCall, type CallKind, type Person } from '@/data/calls';
import { useProfiles } from '@/data/queries';
import { UserAvatar } from '@/components/UserAvatar';
import { must, sb } from '@/lib/supabase';
import { useAuth, usePerms } from '@/lib/auth';
import { useLive } from '@/lib/realtime';
import type { ChatMessage, ChatRoom, Profile } from '@/domain/types';
import { cn, errMsg } from '@/lib/utils';
import { Composer } from './Composer';
import { MessageList, dayLabel, hhmm } from './Messages';

const PAGE = 60;
const nameOf = (p?: Profile) => p?.full_name || p?.username || 'Unknown';
function Avatar({ name, url, online, group, className }: { name: string; url?: string | null; online?: boolean; group?: boolean; className?: string }) {
  const dot = online && <span className="absolute -end-0.5 -bottom-0.5 size-3 rounded-full border-2 border-surface bg-ok" />;
  if (group) return <span className={cn('relative grid size-11 shrink-0 place-items-center rounded-full bg-navy text-[13px] font-semibold text-white', className)}><Users className="size-5" />{dot}</span>;
  return <UserAvatar name={name} url={url} className={cn('size-11 bg-gold-soft text-[13px] text-gold-ink', className)}>{dot}</UserAvatar>;
}
function roomTitle(r: ChatRoom, me: string, pm: Map<string, Profile>) {
  if (r.kind === 'dm') { const o = r.chat_members?.find((m) => m.user_id !== me); return o ? nameOf(pm.get(o.user_id)) : 'Direct message'; }
  return r.kind === 'channel' ? `# ${r.name}` : r.name || 'Group';
}

export default function Chat() {
  const [params, setParams] = useSearchParams();
  const roomId = params.get('room');
  const { data: rooms = [], isLoading, error } = useChatRooms();
  const { data: unread } = useChatUnread();
  const { data: profiles = [] } = useProfiles();
  const { profile } = useAuth();
  const perms = usePerms();
  const { online } = useLive();
  const { notifyPermission, askNotify } = useChat();
  const [q, setQ] = useState('');
  const [creating, setCreating] = useState(false);
  const me = profile!.id;
  const pm = useMemo(() => new Map(profiles.map((p) => [p.id, p])), [profiles]);
  const onlineIds = useMemo(() => new Set(online.map((o) => o.id)), [online]);
  const room = rooms.find((r) => r.id === roomId) || null;
  const open = (id: string | null) => setParams(id ? { room: id } : {}, { replace: false });

  const mineRooms = rooms.filter((r) => r.chat_members?.some((m) => m.user_id === me) || (r.is_public && r.kind !== 'channel'));
  const spied = perms.isAdmin ? rooms.filter((r) => !mineRooms.includes(r) && !(r.is_public)) : [];
  const match = (r: ChatRoom) => !q.trim() || `${roomTitle(r, me, pm)} ${r.last_message_preview || ''}`.toLowerCase().includes(q.trim().toLowerCase());
  const sections: { title: string; rows: ChatRoom[]; admin?: boolean }[] = [
    { title: 'Channels', rows: rooms.filter((r) => r.kind === 'channel' && match(r)) },
    { title: 'Chats', rows: mineRooms.filter((r) => ['dm', 'group'].includes(r.kind) && match(r)) },
    { title: 'Record threads', rows: mineRooms.filter((r) => r.kind === 'thread' && match(r)) },
    { title: 'Other people’s chats (admin view)', rows: spied.filter(match), admin: true },
  ];

  const search = useQuery({
    queryKey: ['chat', 'search', q.trim()], enabled: q.trim().length >= 3,
    queryFn: async () => must(await sb.rpc('chat_search', { p_q: q.trim() })) as ChatMessage[],
  });

  if (error) return <Card><SetupNotice error={error} feature="Team chat" /></Card>;

  return (
    <div className="-m-1 grid h-[calc(100dvh-10.75rem)] lg:h-[calc(100dvh-7.5rem)] min-h-[480px] overflow-hidden rounded-2xl border border-line bg-surface shadow-soft lg:grid-cols-[340px_1fr]">
      <aside className={cn('flex min-h-0 flex-col border-line lg:border-e', roomId && 'hidden lg:flex')}>
        <div className="flex items-center gap-2 border-b border-line p-3">
          <h1 className="me-auto text-lg font-semibold text-ink">Chat</h1>
          <Button size="icon-sm" variant="secondary" aria-label="New chat" onClick={() => setCreating(true)}><MessageSquarePlus /></Button>
        </div>
        <div className="p-3 pb-2"><SearchInput value={q} onChange={setQ} placeholder="Search chats, messages, files…" /></div>
        {notifyPermission === 'default' && <button type="button" onClick={askNotify} className="mx-3 mb-2 flex items-center gap-2 rounded-lg bg-gold-soft px-3 py-2 text-start text-xs font-semibold text-gold-ink"><Bell className="size-4 shrink-0" />Turn on desktop notifications for new messages</button>}
        <div className="min-h-0 flex-1 overflow-y-auto pb-2">
          {q.trim().length >= 3 && (
            <div className="mb-2">
              <p className="px-4 py-1.5 text-xs font-medium text-muted">Messages & files</p>
              {search.isLoading && <p className="px-4 text-sm text-muted">Searching…</p>}
              {search.data?.length === 0 && <p className="px-4 text-sm text-muted">No messages found.</p>}
              {search.data?.map((m) => { const r = rooms.find((x) => x.id === m.room_id); return (
                <button key={m.id} type="button" onClick={() => { open(m.room_id); setQ(''); }} className="block w-full px-4 py-2 text-start hover:bg-surface-2">
                  <span className="flex justify-between text-xs text-muted"><span className="truncate font-semibold text-ink-2">{r ? roomTitle(r, me, pm) : 'Chat'} · {nameOf(pm.get(m.sender_id))}</span><span>{dayLabel(m.created_at)}</span></span>
                  <span className="block truncate text-sm text-ink">{m.body || (m.attachments[0] ? `📎 ${m.attachments[0].name}` : m.record?.label)}</span>
                </button>
              ); })}
            </div>
          )}
          {isLoading && <div className="grid gap-2 p-3">{Array.from({ length: 5 }).map((_, i) => <div key={i} className="skeleton h-14" />)}</div>}
          {sections.map((s) => s.rows.length > 0 && (
            <div key={s.title}>
              <p className="flex items-center gap-1.5 px-4 pt-3 pb-1 text-xs font-medium text-muted">{s.admin && <Eye className="size-3.5" />}{s.title}</p>
              {s.rows.map((r) => {
                const u = unread?.get(r.id); const title = roomTitle(r, me, pm); const other = r.kind === 'dm' ? r.chat_members?.find((m) => m.user_id !== me)?.user_id : undefined;
                return (
                  <button key={r.id} type="button" onClick={() => open(r.id)} className={cn('flex w-full items-center gap-3 px-4 py-2.5 text-start transition hover:bg-surface-2', r.id === roomId && 'bg-gold-soft/60')}>
                    <Avatar name={title.replace('# ', '')} url={other ? pm.get(other)?.avatar_url : null} group={r.kind !== 'dm'} online={!!other && onlineIds.has(other)} />
                    <span className="min-w-0 flex-1">
                      <span className="flex items-baseline justify-between gap-2"><span className="truncate text-[14px] font-semibold text-ink">{title}</span>{r.last_message_at && <span className={cn('shrink-0 text-[11px]', u?.unread ? 'font-semibold text-gold-ink' : 'text-muted')}>{dayLabel(r.last_message_at) === 'Today' ? hhmm(r.last_message_at) : dayLabel(r.last_message_at)}</span>}</span>
                      <span className="flex items-center justify-between gap-2"><span className="truncate text-[13px] text-muted">{r.last_message_preview ? `${r.last_message_by === me ? 'You: ' : r.kind !== 'dm' ? `${nameOf(pm.get(r.last_message_by || '')).split(' ')[0]}: ` : ''}${r.last_message_preview}` : 'No messages yet'}</span>
                        {u && u.unread > 0 && <span className={cn('grid min-w-5 shrink-0 place-items-center rounded-full px-1.5 text-[11px] font-semibold text-white', u.mentions ? 'bg-bad' : 'bg-gold')}>{u.mentions ? '@' : ''}{u.unread > 99 ? '99+' : u.unread}</span>}</span>
                    </span>
                  </button>
                );
              })}
            </div>
          ))}
          {!isLoading && sections.every((s) => !s.rows.length) && q.trim().length < 3 && <p className="p-6 text-center text-sm text-muted">No chats match.</p>}
        </div>
      </aside>

      <section className={cn('flex min-h-0 flex-col', !roomId && 'hidden lg:flex')}>
        {room ? <RoomView key={room.id} room={room} me={me} pm={pm} profiles={profiles} online={onlineIds} isAdmin={perms.isAdmin} onBack={() => open(null)} />
          : <div className="grid flex-1 place-items-center"><EmptyState icon={Hash} title="Team chat" description="Pick a chat on the left, or start a new one. Share photos, Excel, PDFs and voice notes, and link enquiries or quotations." action={<Button variant="primary" onClick={() => setCreating(true)}><MessageSquarePlus />New chat</Button>} /></div>}
      </section>
      {creating && <NewChat profiles={profiles} me={me} isAdmin={perms.isAdmin} onClose={() => setCreating(false)} onOpen={(id) => { setCreating(false); open(id); }} />}
    </div>
  );
}

function RoomView({ room, me, pm, profiles, online, isAdmin, onBack }: { room: ChatRoom; me: string; pm: Map<string, Profile>; profiles: Profile[]; online: Set<string>; isAdmin: boolean; onBack(): void }) {
  const qc = useQueryClient();
  const { typing } = useChat();
  const [limit, setLimit] = useState(PAGE);
  const [tab, setTab] = useState<'chat' | 'files' | 'pinned'>('chat');
  const [replyTo, setReplyTo] = useState<ChatMessage | null>(null);
  const [editing, setEditing] = useState<ChatMessage | null>(null);
  const [drag, setDrag] = useState(false);
  const [dropped, setDropped] = useState<File[]>([]);
  const [adding, setAdding] = useState(false);
  const { data: msgs = [] } = useMessages(room.id, limit);
  const members = room.chat_members || [];
  const mine = members.find((m) => m.user_id === me);
  const canPost = !!mine || room.is_public;
  const call = useCall();
  const other = room.kind === 'dm' ? members.find((m) => m.user_id !== me)?.user_id : undefined;
  const title = roomTitle(room, me, pm);
  const typers = (typing[room.id] || []);
  const people = room.is_public ? profiles.filter((p) => p.status !== 'inactive') : profiles.filter((p) => members.some((m) => m.user_id === p.id));

  // Mark read whenever you're looking at new messages.
  const last = msgs[msgs.length - 1]?.id;
  useEffect(() => {
    if (!canPost || document.hidden) return;
    void sb.rpc('chat_mark_read', { p_room: room.id }).then(() => { void qc.invalidateQueries({ queryKey: ck.unread }); void qc.invalidateQueries({ queryKey: ck.rooms }); });
  }, [room.id, last, canPost, qc]);

  const act = async (fn: () => PromiseLike<{ data?: unknown; error: { message: string } | null }>) => { try { must(await fn() as { data: unknown; error: { message: string } | null }); await qc.invalidateQueries({ queryKey: ck.msgs(room.id) }); return true; } catch (e) { toast.error('Failed', { description: errMsg(e) }); return false; } };
  const files = useMemo(() => msgs.filter((m) => !m.deleted_at && m.attachments.length).flatMap((m) => m.attachments.map((a) => ({ a, m }))).reverse(), [msgs]);
  const pinned = msgs.filter((m) => m.pinned && !m.deleted_at);
  const toggleMute = async () => { await sb.from('chat_members').update({ muted: !mine?.muted }).eq('room_id', room.id).eq('user_id', me); void qc.invalidateQueries({ queryKey: ck.rooms }); void qc.invalidateQueries({ queryKey: ck.unread }); };
  const sub = room.kind === 'dm' ? (other && online.has(other) ? 'Online' : 'Offline') : `${members.length || ''} ${room.kind === 'channel' ? 'members' : 'people'}${room.kind === 'thread' ? ' · managers & admins' : ''}`;
  const canAdd = room.kind === 'group' && (isAdmin || room.created_by === me);
  // Calls: a direct message rings the other person; a group rings everyone in it (or you pick, if there are more than 3).
  const group = room.kind === 'group';
  const callable: Person[] = room.kind === 'dm' ? (other ? [{ id: other, name: title }] : [])
    : group ? members.filter((m) => m.user_id !== me && pm.get(m.user_id)?.status !== 'inactive').map((m) => ({ id: m.user_id, name: nameOf(pm.get(m.user_id)) })) : [];
  const [picking, setPicking] = useState<CallKind | null>(null);
  const startCall = (kind: CallKind) => {
    if (callable.length <= MAX_PEOPLE - 1) void call.start({ room: room.id, kind, people: callable, title: group ? title : undefined });
    else setPicking(kind);
  };

  return (
    <div className="relative flex min-h-0 flex-1 flex-col" onDragOver={(e) => { if (canPost) { e.preventDefault(); setDrag(true); } }} onDragLeave={(e) => { if (e.currentTarget === e.target) setDrag(false); }} onDrop={(e) => { e.preventDefault(); setDrag(false); if (canPost) setDropped(Array.from(e.dataTransfer.files)); }}>
      <header className="flex items-center gap-2 border-b border-line px-2 py-2 sm:px-3">
        <Button size="icon-sm" variant="ghost" className="lg:hidden" aria-label="Back to chats" onClick={onBack}><ArrowLeft className="rtl:rotate-180" /></Button>
        <Avatar name={title.replace('# ', '')} url={other ? pm.get(other)?.avatar_url : null} group={room.kind !== 'dm'} online={!!other && online.has(other)} className="size-10" />
        <div className="min-w-0 flex-1"><p className="truncate text-[15px] font-semibold text-ink">{title}</p><p className="truncate text-xs text-muted" aria-live="polite">{typers.length ? <span className="font-semibold text-gold-ink">{typers.join(', ')} {typers.length > 1 ? 'are' : 'is'} typing…</span> : sub}</p></div>
        <div className="flex items-center rounded-lg bg-surface-2 p-0.5 text-xs font-semibold">
          {([['chat', 'Chat', null], ['files', 'Files', FolderOpen], ['pinned', 'Pinned', Pin]] as const).map(([k, l, I]) => <button key={k} type="button" onClick={() => setTab(k)} className={cn('inline-flex items-center gap-1 rounded-md px-2.5 py-1.5', tab === k ? 'bg-surface text-ink shadow-soft' : 'text-muted')}>{I && <I className="size-3.5" />}<span className={I ? 'hidden sm:inline' : ''}>{l}</span>{k === 'pinned' && pinned.length > 0 && <Badge tone="gold">{pinned.length}</Badge>}</button>)}
        </div>
        {callable.length > 0 && <Button size="icon-sm" variant="ghost" aria-label={group ? 'Group voice call' : 'Voice call'} title={group ? 'Group voice call' : 'Voice call'} onClick={() => startCall('voice')}><Phone /></Button>}
        {callable.length > 0 && <Button size="icon-sm" variant="ghost" aria-label={group ? 'Group video call' : 'Video call'} title={group ? 'Group video call' : 'Video call'} onClick={() => startCall('video')}><Video /></Button>}
        {canAdd && <Button size="icon-sm" variant="ghost" aria-label="Add people" onClick={() => setAdding(true)}><UserPlus /></Button>}
        {mine && <Button size="icon-sm" variant="ghost" aria-label={mine.muted ? 'Unmute' : 'Mute'} title={mine.muted ? 'Unmute' : 'Mute notifications'} onClick={() => void toggleMute()}>{mine.muted ? <BellOff /> : <BellOn />}</Button>}
      </header>
      {picking && <CallPicker people={callable} kind={picking} onClose={() => setPicking(null)} onStart={(people) => { setPicking(null); void call.start({ room: room.id, kind: picking, people, title }); }} />}
      {!canPost && <p className="flex items-center gap-2 bg-info-soft px-4 py-2 text-xs font-semibold text-info"><Eye className="size-4" />You are viewing this chat as an admin. You can read it but not write in it.</p>}

      {tab === 'chat' && (
        <MessageList messages={msgs} me={me} profiles={pm} members={members} kind={room.kind} canAct={canPost} isAdmin={isAdmin} hasMore={msgs.length >= limit} onMore={() => setLimit((l) => l + PAGE)} scrollKey={room.id}
          onReply={(m) => { setEditing(null); setReplyTo(m); }} onEdit={(m) => { setReplyTo(null); setEditing(m); }}
          onPin={(m) => void act(() => sb.rpc('chat_pin', { p_msg: m.id, p_pinned: !m.pinned }))}
          onDelete={(m) => void act(() => sb.from('chat_messages').update({ deleted_at: new Date().toISOString(), body: null, attachments: [], record: null }).eq('id', m.id))} />
      )}
      {tab === 'files' && (
        <div className="flex-1 overflow-y-auto p-4">{files.length === 0 ? <p className="mt-10 text-center text-sm text-muted">No files shared yet.</p> : (
          <div className="grid gap-2 sm:grid-cols-2">{files.map(({ a, m }) => (
            <button key={a.path} type="button" onClick={() => void downloadAttachment(a)} className="flex items-center gap-3 rounded-xl border border-line p-3 text-start hover:bg-surface-2"><Download className="size-4 shrink-0 text-gold-ink" /><span className="min-w-0"><span className="block truncate text-sm font-semibold text-ink">{a.name}</span><span className="text-xs text-muted">{nameOf(pm.get(m.sender_id))} · {dayLabel(m.created_at)}</span></span></button>
          ))}</div>
        )}</div>
      )}
      {tab === 'pinned' && (
        <div className="flex-1 overflow-y-auto p-4">{pinned.length === 0 ? <p className="mt-10 text-center text-sm text-muted">Nothing pinned. Use the ⋯ menu on a message to pin it.</p> : pinned.map((m) => (
          <div key={m.id} className="mb-2 rounded-xl border border-line p-3"><p className="text-xs font-semibold text-gold-ink">{nameOf(pm.get(m.sender_id))} · {dayLabel(m.created_at)}</p><p className="text-sm whitespace-pre-wrap text-ink">{m.body || (m.attachments[0] ? `📎 ${m.attachments[0].name}` : m.record?.label)}</p></div>
        ))}</div>
      )}

      {canPost && tab === 'chat' && <Composer room={room.id} me={me} people={people} replyTo={replyTo} onCancelReply={() => setReplyTo(null)} editing={editing} onCancelEdit={() => setEditing(null)} dropped={dropped}
        onSaveEdit={async (id, body) => { const ok = await act(() => sb.from('chat_messages').update({ body, edited_at: new Date().toISOString() }).eq('id', id)); if (ok) setEditing(null); return ok; }} />}
      {drag && <div className="pointer-events-none absolute inset-0 z-10 grid place-items-center rounded-2xl border-2 border-dashed border-gold bg-gold-soft/80 text-lg font-semibold text-gold-ink">Drop files to share</div>}
      {adding && <AddPeople room={room} profiles={profiles} onClose={() => setAdding(false)} />}
    </div>
  );
}

/** A group with more than 3 other people: choose who to ring (a call holds up to 4 people). */
function CallPicker({ people, kind, onClose, onStart }: { people: Person[]; kind: CallKind; onClose(): void; onStart(p: Person[]): void }) {
  const [sel, setSel] = useState<Set<string>>(new Set());
  const max = MAX_PEOPLE - 1;
  const { online } = useLive();
  const on = new Set(online.map((o) => o.id));
  const { data: profiles = [] } = useProfiles();
  const photos = new Map(profiles.map((p) => [p.id, p.avatar_url]));
  const sorted = [...people].sort((a, b) => Number(on.has(b.id)) - Number(on.has(a.id)) || a.name.localeCompare(b.name));
  return (
    <Dialog open onOpenChange={(v) => !v && onClose()} title={kind === 'video' ? 'Group video call' : 'Group voice call'} description={`Choose up to ${max} people to call. A call holds up to ${MAX_PEOPLE} people, you included.`}
      footer={<><Button onClick={onClose}>Cancel</Button><Button variant="primary" disabled={!sel.size} onClick={() => onStart(people.filter((p) => sel.has(p.id)))}>{kind === 'video' ? <Video /> : <Phone />}Call {sel.size || ''}</Button></>}>
      <div className="max-h-72 divide-y divide-line overflow-y-auto rounded-xl border border-line">
        {sorted.map((p) => {
          const checked = sel.has(p.id), full = !checked && sel.size >= max;
          return (
            <label key={p.id} className={cn('flex cursor-pointer items-center gap-3 px-3 py-2 hover:bg-surface-2', full && 'cursor-not-allowed opacity-50')}>
              <Checkbox checked={checked} onChange={() => { const n = new Set(sel); if (n.has(p.id)) n.delete(p.id); else if (n.size < max) n.add(p.id); setSel(n); }} />
              <Avatar name={p.name} url={photos.get(p.id)} online={on.has(p.id)} className="size-8 text-[11px]" />
              <span className="min-w-0 flex-1 truncate text-sm font-semibold text-ink">{p.name}</span>
            </label>
          );
        })}
      </div>
    </Dialog>
  );
}

function PeoplePicker({ profiles, me, value, onChange }: { profiles: Profile[]; me: string; value: Set<string>; onChange(v: Set<string>): void }) {
  const [q, setQ] = useState('');
  const list = profiles.filter((p) => p.id !== me && p.status !== 'inactive' && nameOf(p).toLowerCase().includes(q.toLowerCase()));
  return (
    <div><SearchInput value={q} onChange={setQ} placeholder="Search people…" />
      <div className="mt-2 max-h-56 divide-y divide-line overflow-y-auto rounded-xl border border-line">
        {list.map((p) => <label key={p.id} className="flex cursor-pointer items-center gap-3 px-3 py-2 hover:bg-surface-2"><Checkbox checked={value.has(p.id)} onChange={() => { const n = new Set(value); if (n.has(p.id)) n.delete(p.id); else n.add(p.id); onChange(n); }} /><span className="min-w-0 flex-1 truncate text-sm font-medium text-ink">{nameOf(p)}</span><span className="text-xs text-muted capitalize">{p.role}</span></label>)}
      </div>
    </div>
  );
}

function AddPeople({ room, profiles, onClose }: { room: ChatRoom; profiles: Profile[]; onClose(): void }) {
  const qc = useQueryClient(); const { profile } = useAuth(); const [sel, setSel] = useState(new Set<string>());
  const have = new Set((room.chat_members || []).map((m) => m.user_id));
  return (
    <Dialog open onOpenChange={(v) => !v && onClose()} title={`Add people to ${room.name}`} footer={<><Button onClick={onClose}>Cancel</Button><Button variant="primary" disabled={!sel.size} onClick={async () => { try { must(await sb.rpc('chat_add_members', { p_room: room.id, p_users: [...sel] })); await qc.invalidateQueries({ queryKey: ck.rooms }); onClose(); } catch (e) { toast.error('Could not add', { description: errMsg(e) }); } }}>Add {sel.size || ''}</Button></>}>
      <PeoplePicker profiles={profiles.filter((p) => !have.has(p.id))} me={profile!.id} value={sel} onChange={setSel} />
    </Dialog>
  );
}

function NewChat({ profiles, me, isAdmin, onClose, onOpen }: { profiles: Profile[]; me: string; isAdmin: boolean; onClose(): void; onOpen(id: string): void }) {
  const qc = useQueryClient();
  const [mode, setMode] = useState<'dm' | 'group' | 'channel'>('dm');
  const [sel, setSel] = useState(new Set<string>());
  const [name, setName] = useState('');
  const [mgr, setMgr] = useState(false);
  const [busy, setBusy] = useState(false);
  const run = async (fn: () => PromiseLike<{ data: unknown; error: { message: string } | null }>) => {
    setBusy(true);
    try { const id = must(await fn()) as string; await qc.invalidateQueries({ queryKey: ck.rooms }); onOpen(id); } catch (e) { toast.error('Could not create chat', { description: errMsg(e) }); } finally { setBusy(false); }
  };
  const modes: ('dm' | 'group' | 'channel')[] = isAdmin ? ['dm', 'group', 'channel'] : ['dm', 'group'];
  return (
    <Dialog open onOpenChange={(v) => !v && onClose()} title="New chat" footer={mode !== 'dm' ? <><Button onClick={onClose}>Cancel</Button><Button variant="primary" loading={busy} disabled={!name.trim() || (mode === 'group' && !sel.size)} onClick={() => void run(() => sb.rpc('chat_create_room', { p_name: name, p_kind: mode, p_public: mode === 'channel', p_min_role: mode === 'channel' && mgr ? 'manager' : null, p_members: [...sel] }))}>Create</Button></> : undefined}>
      <div className="mb-3 flex gap-1.5">{modes.map((m) => <button key={m} type="button" onClick={() => { setMode(m); setSel(new Set()); }} className={cn('rounded-full border px-3 py-1.5 text-[12.5px] font-semibold', mode === m ? 'border-gold bg-gold text-white dark:text-navy' : 'border-line text-ink-2')}>{m === 'dm' ? 'Direct message' : m === 'group' ? 'Group' : 'Channel (admin)'}</button>)}</div>
      {mode === 'dm' ? (
        <div className="max-h-72 divide-y divide-line overflow-y-auto rounded-xl border border-line">
          {profiles.filter((p) => p.id !== me && p.status !== 'inactive').map((p) => <button key={p.id} type="button" disabled={busy} onClick={() => void run(() => sb.rpc('chat_open_dm', { p_other: p.id }))} className="flex w-full items-center gap-3 px-3 py-2.5 text-start hover:bg-surface-2"><Avatar name={nameOf(p)} url={p.avatar_url} className="size-9 text-xs" /><span className="min-w-0 flex-1"><span className="block truncate text-sm font-semibold text-ink">{nameOf(p)}</span><span className="text-xs text-muted capitalize">{p.role}</span></span></button>)}
        </div>
      ) : (
        <div className="grid gap-3">
          <Field label={mode === 'channel' ? 'Channel name' : 'Group name'}><Input value={name} onChange={(e) => setName(e.target.value)} placeholder={mode === 'channel' ? 'e.g. Dispatch' : 'e.g. Aramco project team'} /></Field>
          {mode === 'group' ? <PeoplePicker profiles={profiles} me={me} value={sel} onChange={setSel} /> : <label className="flex items-center gap-2 text-sm"><Checkbox checked={mgr} onChange={() => setMgr(!mgr)} />Managers and admins only</label>}
          {mode === 'channel' && <p className="text-xs text-muted">Channels are open to everyone allowed in, with no invitations needed.</p>}
        </div>
      )}
    </Dialog>
  );
}
