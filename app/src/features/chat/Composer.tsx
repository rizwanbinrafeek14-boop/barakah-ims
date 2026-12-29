import { useEffect, useMemo, useRef, useState } from 'react';
import { toast } from 'sonner';
import { Hash, Mic, Paperclip, Send, Square, X } from 'lucide-react';
import { Button, Dialog, SearchInput } from '@/components/ui';
import { useQueryClient } from '@tanstack/react-query';
import { sendMessage as rawSend, uploadChatFile, useChat, MAX_FILE, ck } from '@/data/chat';
import { useEnquiries, useInvoices, usePurchaseOrders, useProducts, useQuotations } from '@/data/queries';
import type { ChatMessage, Profile, RecordLink } from '@/domain/types';
import { cn, errMsg } from '@/lib/utils';
import { RECORD_ICON } from './Messages';

const TYPES: { k: RecordLink['type']; l: string }[] = [{ k: 'enquiry', l: 'Enquiries' }, { k: 'quotation', l: 'Quotations' }, { k: 'po', l: 'Purchase orders' }, { k: 'invoice', l: 'Invoices' }, { k: 'product', l: 'Products' }];

function RecordPicker({ onPick, onClose }: { onPick(r: RecordLink): void; onClose(): void }) {
  const [t, setT] = useState<RecordLink['type']>('enquiry');
  const [q, setQ] = useState('');
  const enq = useEnquiries(), quo = useQuotations(), po = usePurchaseOrders(), inv = useInvoices(), prod = useProducts();
  const rows: RecordLink[] = useMemo(() => {
    const s = q.trim().toLowerCase();
    const all: RecordLink[] = t === 'enquiry' ? (enq.data || []).map((e) => ({ type: t, id: e.id, label: `${e.enq_no} · ${e.client}`, sub: `${e.lines.length} items · ${e.status}` }))
      : t === 'quotation' ? (quo.data || []).map((x) => ({ type: t, id: x.id, label: `${x.quot_no} · ${x.client}`, sub: x.status }))
      : t === 'po' ? (po.data || []).map((x) => ({ type: t, id: x.id, label: `${x.po_no} · ${x.supplier || ''}`, sub: x.status }))
      : t === 'invoice' ? (inv.data || []).map((x) => ({ type: t, id: x.id, label: `${x.inv_no} · ${x.client}`, sub: x.status }))
      : (prod.data || []).map((x) => ({ type: t, id: x.id, label: x.name, sub: x.code || undefined }));
    return all.filter((r) => !s || `${r.label} ${r.sub || ''}`.toLowerCase().includes(s)).slice(0, 40);
  }, [t, q, enq.data, quo.data, po.data, inv.data, prod.data]);
  return (
    <Dialog open onOpenChange={(v) => !v && onClose()} title="Link a record" description="The card appears in the chat; tapping it opens the record.">
      <div className="mb-3 flex flex-wrap gap-1.5">{TYPES.map((x) => <button key={x.k} type="button" onClick={() => setT(x.k)} className={cn('rounded-full border px-3 py-1.5 text-[12.5px] font-semibold', t === x.k ? 'border-gold bg-gold text-white dark:text-navy' : 'border-line bg-surface text-ink-2')}>{x.l}</button>)}</div>
      <SearchInput value={q} onChange={setQ} placeholder="Search…" autoFocus />
      <div className="mt-3 max-h-[40vh] divide-y divide-line overflow-y-auto rounded-xl border border-line">
        {rows.length === 0 && <p className="p-4 text-center text-sm text-muted">Nothing found.</p>}
        {rows.map((r) => { const I = RECORD_ICON[r.type]; return (
          <button key={r.id} type="button" onClick={() => onPick(r)} className="flex w-full items-center gap-3 px-3 py-2.5 text-start hover:bg-surface-2"><I className="size-4 text-gold-ink" /><span className="min-w-0"><span className="block truncate text-sm font-semibold text-ink">{r.label}</span>{r.sub && <span className="block truncate text-xs text-muted">{r.sub}</span>}</span></button>
        ); })}
      </div>
    </Dialog>
  );
}

export function Composer({ room, me, people, replyTo, onCancelReply, editing, onCancelEdit, onSaveEdit, onFiles, dropped }: {
  room: string; me: string; people: Profile[]; replyTo: ChatMessage | null; onCancelReply(): void; editing: ChatMessage | null; onCancelEdit(): void; /** Resolves to false when it wasn't saved, so the text stays. */ onSaveEdit(id: string, body: string): Promise<boolean>;
  onFiles?(): void; dropped: File[];
}) {
  const { sendTyping } = useChat();
  const qc = useQueryClient();
  // Refresh right after sending so your own message shows even if the live connection is down.
  const sendMessage: typeof rawSend = async (m) => { await rawSend(m); void qc.invalidateQueries({ queryKey: ck.msgs(m.room) }); void qc.invalidateQueries({ queryKey: ck.rooms }); };
  const [text, setText] = useState('');
  const [files, setFiles] = useState<File[]>([]);
  const [record, setRecord] = useState<RecordLink | null>(null);
  const [picker, setPicker] = useState(false);
  const [busy, setBusy] = useState('');
  const [mention, setMention] = useState<{ q: string; at: number } | null>(null);
  const [picked, setPicked] = useState<Map<string, string>>(new Map()); // id -> display name
  const [rec, setRec] = useState<{ start: number; recorder: MediaRecorder; chunks: Blob[] } | null>(null);
  const [secs, setSecs] = useState(0);
  const ta = useRef<HTMLTextAreaElement>(null);
  const coarse = typeof matchMedia !== 'undefined' && matchMedia('(pointer: coarse)').matches;

  useEffect(() => { setText(''); setFiles([]); setRecord(null); setPicked(new Map()); setRec(null); }, [room]);
  // Leaving the chat mid-recording switches the microphone off and sends nothing
  useEffect(() => () => rec?.recorder.stream.getTracks().forEach((t) => t.stop()), [rec]);
  useEffect(() => { if (editing) { setText(editing.body || ''); ta.current?.focus(); } }, [editing]);
  useEffect(() => { if (dropped.length) addFiles(dropped); }, [dropped]);
  useEffect(() => { if (!rec) return; const t = setInterval(() => setSecs(Math.round((Date.now() - rec.start) / 1000)), 500); return () => clearInterval(t); }, [rec]);
  useEffect(() => { const el = ta.current; if (el) { el.style.height = 'auto'; el.style.height = Math.min(el.scrollHeight, 140) + 'px'; } }, [text]);

  const addFiles = (fs: File[]) => {
    const ok = fs.filter((f) => (f.size <= MAX_FILE ? true : (toast.error(`${f.name} is larger than 25 MB`), false)));
    setFiles((x) => [...x, ...ok].slice(0, 10));
  };
  const hits = useMemo(() => (mention ? people.filter((p) => p.id !== me && (p.full_name || p.username || '').toLowerCase().includes(mention.q.toLowerCase())).slice(0, 6) : []), [mention, people, me]);

  const onChange = (v: string) => {
    setText(v); if (!editing) sendTyping(room);
    const c = ta.current?.selectionStart ?? v.length; const m = v.slice(0, c).match(/(?:^|\s)@([^\s@]{0,20})$/);
    setMention(m ? { q: m[1], at: c - m[1].length - 1 } : null);
  };
  const choose = (p: Profile) => {
    const name = p.full_name || p.username || 'user'; const c = ta.current?.selectionStart ?? text.length;
    setText(text.slice(0, mention!.at) + '@' + name + ' ' + text.slice(c)); setPicked((m) => new Map(m).set(p.id, name)); setMention(null); ta.current?.focus();
  };

  const send = async () => {
    if (editing) { if (text.trim()) { if (await onSaveEdit(editing.id, text.trim())) setText(''); } return; }
    if (!text.trim() && !files.length && !record) return;
    setBusy(files.length ? `Uploading ${files.length} file${files.length > 1 ? 's' : ''}…` : 'Sending…');
    try {
      const attachments = [];
      for (const f of files) attachments.push(await uploadChatFile(room, f));
      const mentions = [...picked].filter(([, n]) => text.includes('@' + n)).map(([id]) => id);
      await sendMessage({ room, sender: me, body: text, attachments, reply_to: replyTo?.id, mentions, record });
      setText(''); setFiles([]); setRecord(null); setPicked(new Map()); onCancelReply();
    } catch (e) { toast.error('Could not send', { description: errMsg(e) }); } finally { setBusy(''); }
  };

  const startRec = async () => {
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      if (!ta.current) { stream.getTracks().forEach((t) => t.stop()); return; } // left the chat while the browser was asking
      const mime = ['audio/webm;codecs=opus', 'audio/mp4', 'audio/webm'].find((m) => MediaRecorder.isTypeSupported(m));
      const recorder = new MediaRecorder(stream, mime ? { mimeType: mime } : undefined); const chunks: Blob[] = [];
      recorder.ondataavailable = (e) => e.data.size && chunks.push(e.data);
      recorder.start(); setSecs(0); setRec({ start: Date.now(), recorder, chunks });
    } catch { toast.error('Microphone is not available', { description: 'Allow microphone access in your browser.' }); }
  };
  const stopRec = (cancel: boolean) => {
    if (!rec) return; const { recorder, chunks, start } = rec; setRec(null);
    recorder.onstop = async () => {
      recorder.stream.getTracks().forEach((t) => t.stop());
      if (cancel || !chunks.length) return;
      const type = recorder.mimeType || 'audio/webm'; const file = new File([new Blob(chunks, { type })], `voice-${Date.now()}.${type.includes('mp4') ? 'm4a' : 'webm'}`, { type });
      setBusy('Sending voice message…');
      try { await sendMessage({ room, sender: me, attachments: [await uploadChatFile(room, file, { kind: 'voice', duration: (Date.now() - start) / 1000 })] }); } catch (e) { toast.error('Could not send', { description: errMsg(e) }); } finally { setBusy(''); }
    };
    recorder.stop();
  };

  return (
    <div className="relative border-t border-line bg-surface p-2 sm:p-3">
      {(replyTo || editing) && (
        <div className="mb-2 flex items-center gap-2 rounded-lg border-s-4 border-gold bg-surface-2 px-3 py-1.5 text-xs">
          <span className="min-w-0 flex-1 truncate"><b>{editing ? 'Editing message' : `Replying to ${people.find((p) => p.id === replyTo!.sender_id)?.full_name || 'message'}`}</b>{!editing && <span className="ms-2 text-muted">{replyTo!.body || (replyTo!.attachments[0] ? `📎 ${replyTo!.attachments[0].name}` : 'Record')}</span>}</span>
          <button type="button" aria-label="Cancel" onClick={() => { onCancelReply(); onCancelEdit(); setText(''); }}><X className="size-4" /></button>
        </div>
      )}
      {(files.length > 0 || record) && (
        <div className="mb-2 flex flex-wrap gap-1.5">
          {files.map((f, i) => <span key={f.name + i} className="inline-flex max-w-[220px] items-center gap-1.5 rounded-lg border border-line bg-surface-2 px-2 py-1 text-xs"><Paperclip className="size-3.5 shrink-0" /><span className="truncate">{f.name}</span><button type="button" aria-label={`Remove ${f.name}`} onClick={() => setFiles((x) => x.filter((_, j) => j !== i))}><X className="size-3.5" /></button></span>)}
          {record && <span className="inline-flex max-w-[260px] items-center gap-1.5 rounded-lg border border-gold/40 bg-gold-soft px-2 py-1 text-xs font-semibold"><Hash className="size-3.5 shrink-0" /><span className="truncate">{record.label}</span><button type="button" aria-label="Remove record" onClick={() => setRecord(null)}><X className="size-3.5" /></button></span>}
        </div>
      )}
      {mention && hits.length > 0 && (
        <div className="absolute inset-x-3 bottom-full mb-1 overflow-hidden rounded-xl border border-line bg-surface shadow-pop">
          {hits.map((p) => <button key={p.id} type="button" onMouseDown={(e) => { e.preventDefault(); choose(p); }} className="flex w-full items-center gap-2 px-3 py-2 text-start text-sm hover:bg-surface-2"><span className="grid size-6 place-items-center rounded-full bg-gold-soft text-[10px] font-semibold text-gold-ink">{(p.full_name || '?')[0]}</span>{p.full_name || p.username}<span className="text-xs text-muted capitalize">{p.role}</span></button>)}
        </div>
      )}
      {rec ? (
        <div className="flex items-center gap-3 rounded-xl bg-bad/10 px-3 py-2"><span className="size-2.5 animate-pulse rounded-full bg-bad" /><span className="flex-1 text-sm font-semibold text-bad tabular">Recording {Math.floor(secs / 60)}:{String(secs % 60).padStart(2, '0')}</span><Button size="sm" variant="ghost" onClick={() => stopRec(true)}>Cancel</Button><Button size="sm" variant="primary" onClick={() => stopRec(false)}><Square className="size-3.5" />Send</Button></div>
      ) : (
        <div className="flex items-end gap-1.5">
          <label className="grid size-10 shrink-0 cursor-pointer place-items-center rounded-xl text-ink-2 hover:bg-surface-2" title="Attach photos, Excel, PDF…"><Paperclip className="size-5" /><span className="sr-only">Attach files</span>
            <input type="file" multiple className="hidden" onChange={(e) => { addFiles(Array.from(e.target.files || [])); e.target.value = ''; onFiles?.(); }} />
          </label>
          <button type="button" onClick={() => setPicker(true)} className="grid size-10 shrink-0 place-items-center rounded-xl text-ink-2 hover:bg-surface-2" title="Link an enquiry, quotation, product…" aria-label="Link a record"><Hash className="size-5" /></button>
          <textarea ref={ta} rows={1} value={text} disabled={!!busy} placeholder={editing ? 'Edit message' : 'Type a message — @ to mention, # to link a record'} aria-label="Message"
            onChange={(e) => onChange(e.target.value)}
            onKeyDown={(e) => { if (e.key === 'Enter' && !e.shiftKey && !coarse) { e.preventDefault(); void send(); } if (e.key === 'Escape') { setMention(null); if (editing) setText(''); onCancelEdit(); onCancelReply(); } }}
            onPaste={(e) => { const fs = Array.from(e.clipboardData.files); if (fs.length) { e.preventDefault(); addFiles(fs); } }}
            className="max-h-36 min-h-10 flex-1 resize-none rounded-xl border border-line bg-surface-2 px-3 py-2 text-[14px] leading-snug outline-none focus:border-gold" />
          {text.trim() || files.length || record || editing ? (
            <Button variant="primary" size="icon" aria-label="Send" loading={!!busy} onClick={() => void send()} className="shrink-0"><Send /></Button>
          ) : (
            <Button variant="secondary" size="icon" aria-label="Record voice message" onClick={() => void startRec()} className="shrink-0"><Mic /></Button>
          )}
        </div>
      )}
      {busy && <p className="mt-1 text-xs font-semibold text-gold" role="status">{busy}</p>}
      {picker && <RecordPicker onClose={() => setPicker(false)} onPick={(r) => { setRecord(r); setPicker(false); ta.current?.focus(); }} />}
    </div>
  );
}
