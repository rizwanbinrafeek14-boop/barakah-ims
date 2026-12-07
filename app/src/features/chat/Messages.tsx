import { useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import * as DM from '@radix-ui/react-dropdown-menu';
import { Check, CheckCheck, ClipboardList, Download, File as FileIcon, FileSpreadsheet, FileText, Image as ImageIcon, MoreHorizontal, Package, Pin, Receipt, Reply, ShoppingCart, FileQuestion, Pencil, Trash2, Copy } from 'lucide-react';
import { Dialog } from '@/components/ui';
import { downloadAttachment, useSignedUrl } from '@/data/chat';
import type { Attachment, ChatMessage, ChatMember, Profile, RecordLink } from '@/domain/types';
import { cn } from '@/lib/utils';

export const hhmm = (d: string) => new Date(d).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
export function dayLabel(d: string) {
  const x = new Date(d), t = new Date(), y = new Date(Date.now() - 864e5);
  const same = (a: Date, b: Date) => a.toDateString() === b.toDateString();
  return same(x, t) ? 'Today' : same(x, y) ? 'Yesterday' : x.toLocaleDateString([], { day: 'numeric', month: 'long', year: 'numeric' });
}
const sizeLabel = (n: number) => (n > 1048576 ? `${(n / 1048576).toFixed(1)} MB` : `${Math.max(1, Math.round(n / 1024))} KB`);
const fileIcon = (a: Attachment) => (/sheet|excel|csv/.test(a.type) || /\.(xlsx?|csv)$/i.test(a.name) ? FileSpreadsheet : /pdf/.test(a.type) || /\.pdf$/i.test(a.name) ? FileText : a.kind === 'image' ? ImageIcon : FileIcon);

export const RECORD_ICON = { enquiry: FileQuestion, quotation: ClipboardList, po: ShoppingCart, invoice: Receipt, product: Package } as const;
export function recordPath(r: RecordLink) {
  switch (r.type) { case 'enquiry': return `/enquiries/${r.id}`; case 'quotation': return `/quotations?open=${r.id}`; case 'po': return '/purchase-orders'; case 'invoice': return '/invoices'; default: return `/products?q=${encodeURIComponent(r.label)}`; }
}
export function RecordCard({ r, mine }: { r: RecordLink; mine?: boolean }) {
  const nav = useNavigate(); const I = RECORD_ICON[r.type] || ClipboardList;
  return (
    <button type="button" onClick={() => nav(recordPath(r))} className={cn('mt-1 flex w-full min-w-[220px] items-center gap-3 rounded-xl border p-2.5 text-start transition hover:shadow-soft', mine ? 'border-gold/40 bg-white/60 dark:bg-white/5' : 'border-line bg-surface')}>
      <span className="grid size-9 shrink-0 place-items-center rounded-lg bg-gold-soft text-gold-ink"><I className="size-4.5" /></span>
      <span className="min-w-0"><span className="block truncate text-[13px] font-semibold text-ink">{r.label}</span><span className="block truncate text-xs text-muted">{r.type}{r.sub ? ` · ${r.sub}` : ''} — tap to open</span></span>
    </button>
  );
}

function AttachmentView({ a, mine }: { a: Attachment; mine: boolean }) {
  const { data: url } = useSignedUrl(a.kind === 'file' && !/pdf/.test(a.type) ? null : a.path);
  const [open, setOpen] = useState(false);
  if (a.kind === 'image') return (
    <>
      <button type="button" onClick={() => setOpen(true)} className="block overflow-hidden rounded-xl">
        {url ? <img src={url} alt={a.name} loading="lazy" className="max-h-64 w-full max-w-[280px] object-cover" /> : <span className="grid h-40 w-56 place-items-center bg-surface-2 text-xs text-muted">Loading photo…</span>}
      </button>
      {open && <Dialog open onOpenChange={setOpen} size="lg" title={a.name} footer={<button type="button" onClick={() => void downloadAttachment(a)} className="inline-flex h-9 items-center gap-2 rounded-xl bg-gold px-4 text-sm font-semibold text-white dark:text-navy"><Download className="size-4" />Download</button>}>{url && <img src={url} alt={a.name} className="mx-auto max-h-[70vh] rounded-lg" />}</Dialog>}
    </>
  );
  if (a.kind === 'voice') return <VoiceView a={a} />;
  const I = fileIcon(a); const isPdf = /pdf/.test(a.type) || /\.pdf$/i.test(a.name);
  return (
    <div className={cn('flex min-w-[220px] max-w-[300px] items-center gap-3 rounded-xl border p-2.5', mine ? 'border-gold/40 bg-white/60 dark:bg-white/5' : 'border-line bg-surface')}>
      <span className="grid size-10 shrink-0 place-items-center rounded-lg bg-gold-soft text-gold-ink"><I className="size-5" /></span>
      <span className="min-w-0 flex-1"><span className="block truncate text-[13px] font-semibold text-ink" title={a.name}>{a.name}</span><span className="text-xs text-muted">{sizeLabel(a.size)}</span></span>
      {isPdf && url && <a href={url} target="_blank" rel="noreferrer" className="rounded-lg px-2 py-1 text-xs font-semibold text-gold-ink hover:bg-surface-2">Open</a>}
      <button type="button" onClick={() => void downloadAttachment(a)} aria-label={`Download ${a.name}`} className="grid size-8 place-items-center rounded-lg text-ink-2 hover:bg-surface-2"><Download className="size-4" /></button>
    </div>
  );
}
function VoiceView({ a }: { a: Attachment }) {
  const { data: url } = useSignedUrl(a.path);
  return <div className="min-w-[230px]"><audio controls preload="none" src={url} className="h-10 w-full" />{a.duration ? <span className="text-[11px] text-muted">{Math.floor(a.duration / 60)}:{String(Math.round(a.duration % 60)).padStart(2, '0')}</span> : null}</div>;
}

function Body({ text, names }: { text: string; names: string[] }) {
  // Highlight @mentions and make links clickable.
  const re = new RegExp(`(https?://\\S+|${names.length ? names.map((n) => '@' + n.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|') + '|' : ''}$^)`, 'g');
  return <>{text.split(re).map((p, i) => (/^https?:\/\//.test(p) ? <a key={i} href={p} target="_blank" rel="noreferrer" className="underline break-all">{p}</a> : p.startsWith('@') && names.includes(p.slice(1)) ? <b key={i} className="rounded bg-gold/20 px-0.5 text-gold-ink">{p}</b> : <span key={i}>{p}</span>))}</>;
}

export function MessageList({ messages, me, profiles, members, kind, canAct, isAdmin, onReply, onPin, onEdit, onDelete, hasMore, onMore, scrollKey }: {
  messages: ChatMessage[]; me: string; profiles: Map<string, Profile>; members: ChatMember[]; kind: string; canAct: boolean; isAdmin: boolean;
  onReply(m: ChatMessage): void; onPin(m: ChatMessage): void; onEdit(m: ChatMessage): void; onDelete(m: ChatMessage): void; hasMore: boolean; onMore(): void; scrollKey: string;
}) {
  const box = useRef<HTMLDivElement>(null);
  const byId = new Map(messages.map((m) => [m.id, m]));
  const names = [...profiles.values()].map((p) => p.full_name || p.username || '').filter(Boolean);
  const stick = useRef(true);
  useEffect(() => { stick.current = true; }, [scrollKey]);
  useEffect(() => { const el = box.current; if (el && stick.current) el.scrollTop = el.scrollHeight; }, [messages, scrollKey]);
  const others = members.filter((m) => m.user_id !== me);
  const read = (m: ChatMessage) => others.length > 0 && others.every((o) => new Date(o.last_read_at) >= new Date(m.created_at));
  let lastDay = '', lastSender = '';
  return (
    <div ref={box} onScroll={(e) => { const el = e.currentTarget; stick.current = el.scrollHeight - el.scrollTop - el.clientHeight < 80; }} className="flex-1 overflow-y-auto px-3 py-3 sm:px-5" role="log" aria-live="polite">
      {hasMore && <div className="mb-3 text-center"><button type="button" onClick={onMore} className="rounded-full border border-line bg-surface px-3 py-1 text-xs font-semibold text-ink-2 hover:bg-surface-2">Load earlier messages</button></div>}
      {messages.length === 0 && <p className="mt-10 text-center text-sm text-muted">No messages yet. Say hello 👋</p>}
      {messages.map((m) => {
        const mine = m.sender_id === me; const day = dayLabel(m.created_at); const sender = profiles.get(m.sender_id);
        const showDay = day !== lastDay; const showName = !mine && kind !== 'dm' && (showDay || lastSender !== m.sender_id);
        lastDay = day; lastSender = m.sender_id;
        const reply = m.reply_to ? byId.get(m.reply_to) : null;
        return (
          <div key={m.id}>
            {showDay && <div className="my-3 flex justify-center"><span className="rounded-full bg-surface-2 px-3 py-1 text-[11px] font-semibold text-muted">{day}</span></div>}
            <div className={cn('group mb-1 flex', mine ? 'justify-end' : 'justify-start')} id={`m-${m.id}`}>
              <div className={cn('relative max-w-[85%] rounded-2xl px-3 py-2 shadow-soft sm:max-w-[70%]', mine ? 'rounded-ee-md bg-gold-soft text-ink' : 'rounded-es-md border border-line bg-surface text-ink', m.pinned && 'ring-1 ring-gold/50')}>
                {showName && <p className="mb-0.5 text-[12px] font-semibold text-gold-ink">{sender?.full_name || sender?.username || 'Someone'}</p>}
                {m.deleted_at ? <p className="text-sm text-muted italic">This message was deleted</p> : (
                  <>
                    {reply && <a href={`#m-${reply.id}`} className="mb-1 block rounded-lg border-s-4 border-gold bg-black/5 px-2 py-1 text-xs text-ink-2 dark:bg-white/5"><b>{profiles.get(reply.sender_id)?.full_name || 'Someone'}</b><span className="block truncate">{reply.deleted_at ? 'Deleted message' : reply.body || (reply.attachments[0] ? `📎 ${reply.attachments[0].name}` : 'Record')}</span></a>}
                    {m.attachments.length > 0 && <div className="mb-1 grid gap-1.5">{m.attachments.map((a) => <AttachmentView key={a.path} a={a} mine={mine} />)}</div>}
                    {m.record && <RecordCard r={m.record} mine={mine} />}
                    {m.body && <p className="text-[14px] leading-relaxed break-words whitespace-pre-wrap"><Body text={m.body} names={names} /></p>}
                  </>
                )}
                <div className="mt-0.5 flex items-center justify-end gap-1.5 text-[10.5px] text-muted">
                  {m.pinned && <Pin className="size-3 text-gold" />}{m.edited_at && !m.deleted_at && <span>edited</span>}<span className="tabular">{hhmm(m.created_at)}</span>
                  {mine && kind !== 'channel' && !m.deleted_at && (read(m) ? <CheckCheck className="size-3.5 text-info" aria-label="Read" /> : <Check className="size-3.5" aria-label="Sent" />)}
                </div>
                {!m.deleted_at && (
                  <DM.Root>
                    <DM.Trigger asChild><button type="button" aria-label="Message options" className="absolute -top-2 end-1 hidden size-6 place-items-center rounded-full border border-line bg-surface text-muted shadow-soft group-hover:grid focus:grid"><MoreHorizontal className="size-3.5" /></button></DM.Trigger>
                    <DM.Portal><DM.Content align="end" sideOffset={4} className="z-50 min-w-[170px] rounded-xl border border-line bg-surface p-1 shadow-pop">
                      {([
                        canAct && { i: Reply, l: 'Reply', f: () => onReply(m) },
                        m.body && { i: Copy, l: 'Copy text', f: () => void navigator.clipboard?.writeText(m.body!) },
                        canAct && { i: Pin, l: m.pinned ? 'Unpin' : 'Pin', f: () => onPin(m) },
                        mine && m.body && { i: Pencil, l: 'Edit', f: () => onEdit(m) },
                        (mine || isAdmin) && { i: Trash2, l: 'Delete', f: () => onDelete(m), bad: true },
                      ].filter(Boolean) as { i: typeof Reply; l: string; f(): void; bad?: boolean }[]).map((x) => (
                        <DM.Item key={x.l} onSelect={x.f} className={cn('flex cursor-pointer items-center gap-2 rounded-lg px-2.5 py-1.5 text-sm outline-none data-[highlighted]:bg-surface-2', x.bad ? 'text-bad' : 'text-ink-2')}><x.i className="size-4" />{x.l}</DM.Item>
                      ))}
                    </DM.Content></DM.Portal>
                  </DM.Root>
                )}
              </div>
            </div>
          </div>
        );
      })}
    </div>
  );
}
