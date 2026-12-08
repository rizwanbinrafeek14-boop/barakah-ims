import { useCallback, useEffect, useLayoutEffect, useMemo, useReducer, useRef, useState, type CSSProperties, type PointerEvent as RPointerEvent } from 'react';
import { toast } from 'sonner';
import {
  ArrowUpRight, Bold, CalendarDays, Check, Copy, Eraser, Highlighter, Loader2, Minus, MousePointer2, PenLine, Plus, Redo2,
  Save, Signature, Square, Stamp, TextCursorInput, Trash2, Type, Undo2, X, ZoomIn, ZoomOut, type LucideIcon,
} from 'lucide-react';
import * as pdfjs from 'pdfjs-dist';
import { Button, Card, Dialog, Select } from '@/components/ui';
import { logActivity } from '@/lib/auth';
import { cn, errMsg } from '@/lib/utils';
import { openPdf, type PdfView } from '../pdf-core';
import { baseName } from '../ranges';
import { FileDrop, Results, type OutFile } from '../parts';
import { exportAnnotations } from './export';
import { SignatureDialog, type Picked } from './SignatureDialog';
import {
  BASELINE, FONT_LABEL, HIGHLIGHTS, LINE_HEIGHT, SWATCHES, bounds, cssFont, measureText, moveBy, thin, uid,
  type Ann, type FontKey, type ImageAnn, type LineAnn, type RectAnn, type RectStyle, type TextAnn,
} from './model';

/* ═════════════ Undo history ═════════════ */

function useHistory() {
  const [, force] = useReducer((x: number) => x + 1, 0);
  const r = useRef({ past: [] as Ann[][], present: [] as Ann[], future: [] as Ann[][], snap: null as Ann[] | null });
  const api = useMemo(() => {
    const push = (prev: Ann[]) => { const s = r.current; s.past = [...s.past.slice(-99), prev]; s.future = []; };
    const a = {
      get: () => r.current.present,
      live(fn: (a: Ann[]) => Ann[]) { r.current.present = fn(r.current.present); force(); },
      commit(fn: (a: Ann[]) => Ann[]) { const s = r.current; if (s.snap) a.end(); push(s.present); s.present = fn(s.present); force(); },
      /** Start a change made of many live updates (drag, typing); `end` turns it into one undo step. */
      begin() { if (!r.current.snap) r.current.snap = r.current.present; },
      end() { const s = r.current; if (s.snap && s.snap !== s.present) push(s.snap); s.snap = null; force(); },
      undo() { const s = r.current; if (s.snap) a.end(); const p = s.past.pop(); if (p) { s.future.push(s.present); s.present = p; force(); } },
      redo() { const s = r.current; const n = s.future.pop(); if (n) { s.past.push(s.present); s.present = n; force(); } },
      reset() { r.current = { past: [], present: [], future: [], snap: null }; force(); },
    };
    return a;
  }, []);
  return { ...api, anns: r.current.present, canUndo: r.current.past.length > 0, canRedo: r.current.future.length > 0 };
}

/* ═════════════ Tools ═════════════ */

type Tool = 'select' | 'edittext' | 'text' | 'whiteout' | 'highlight' | 'box' | 'line' | 'arrow' | 'pen' | 'place';
type Pending = { kind: 'image'; p: Picked } | { kind: 'text'; text: string };

const TOOLS: { key: Tool; label: string; icon: LucideIcon; hint: string }[] = [
  { key: 'select', label: 'Select', icon: MousePointer2, hint: 'Tap an item to move, resize or change it' },
  { key: 'edittext', label: 'Edit text', icon: TextCursorInput, hint: 'Tap existing text in the PDF to change it' },
  { key: 'text', label: 'Add text', icon: Type, hint: 'Tap where the new text should go' },
  { key: 'whiteout', label: 'White-out', icon: Eraser, hint: 'Drag over anything you want to hide' },
  { key: 'highlight', label: 'Highlight', icon: Highlighter, hint: 'Drag over text to highlight it' },
  { key: 'box', label: 'Box', icon: Square, hint: 'Drag to draw a box' },
  { key: 'line', label: 'Line', icon: Minus, hint: 'Drag to draw a line' },
  { key: 'arrow', label: 'Arrow', icon: ArrowUpRight, hint: 'Drag to draw an arrow' },
  { key: 'pen', label: 'Draw', icon: PenLine, hint: 'Draw freehand' },
];
/** Tools that stay active after use, because people usually need several in a row. */
const STICKY: Tool[] = ['whiteout', 'highlight', 'pen', 'edittext'];

interface Style { color: string; size: number; font: FontKey; bold: boolean; stroke: number; hl: string; wo: string }
const DEFAULT_STYLE: Style = { color: '#111827', size: 12, font: 'helv', bold: false, stroke: 2, hl: HIGHLIGHTS[0], wo: '#ffffff' };

interface PageInfo { w: number; h: number }
interface TextItem { str: string; x: number; y: number; w: number; h: number; family: FontKey }

type Drag =
  | { type: 'create-rect'; page: number; sx: number; sy: number; id: string; style: RectStyle }
  | { type: 'create-line'; page: number; sx: number; sy: number; id: string }
  | { type: 'pen'; page: number; id: string; pts: [number, number][] }
  | { type: 'move'; page: number; sx: number; sy: number; orig: Ann; moved: boolean }
  | { type: 'resize'; page: number; sx: number; sy: number; orig: Ann; ob: { w: number; h: number } }
  | { type: 'line-end'; page: number; end: 1 | 2; orig: LineAnn };

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));
const today = () => new Date().toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' });

/* ═════════════ Editor ═════════════ */

export function EditorTool() {
  const [file, setFile] = useState<File | null>(null);
  const [doc, setDoc] = useState<PdfView | null>(null);
  const [pages, setPages] = useState<PageInfo[]>([]);
  const [loading, setLoading] = useState(false);
  const [zoom, setZoom] = useState(1);
  const [tool, setTool] = useState<Tool>('select');
  const [pending, setPending] = useState<Pending | null>(null);
  const [sel, setSel] = useState<string | null>(null);
  const [editing, setEditing] = useState<string | null>(null);
  const [style, setStyle] = useState<Style>(DEFAULT_STYLE);
  const [sig, setSig] = useState<'signature' | 'stamp' | null>(null);
  const [busy, setBusy] = useState(false);
  const [out, setOut] = useState<OutFile[] | null>(null);
  const [savedAt, setSavedAt] = useState<Ann[] | null>(null);
  const h = useHistory();
  const editingRef = useRef<string | null>(null);
  editingRef.current = editing;
  const drag = useRef<{ d: Drag; el: HTMLElement } | null>(null);
  const scroller = useRef<HTMLDivElement>(null);
  const canvases = useRef(new Map<number, { c: HTMLCanvasElement; scale: number }>());
  const textCache = useRef(new Map<number, Promise<TextItem[]>>());

  const anns = h.anns;
  const selected = anns.find((a) => a.id === sel) || null;
  const dirty = anns.length > 0 && savedAt !== anns;

  /* ── open / close ── */
  const close = useCallback(() => {
    if (doc) void doc.loadingTask.destroy();
    canvases.current.clear(); textCache.current.clear();
    setDoc(null); setFile(null); setPages([]); setSel(null); setEditing(null); setOut(null); setSavedAt(null); setTool('select'); setPending(null); h.reset();
  }, [doc, h]);
  useEffect(() => () => { if (doc) void doc.loadingTask.destroy(); }, [doc]);

  const choose = async (files: File[]) => {
    const f = files.find((x) => x.type === 'application/pdf' || /\.pdf$/i.test(x.name));
    if (!f) { toast.error('Choose a PDF file'); return; }
    setLoading(true);
    try {
      const d = await openPdf(f);
      const info: PageInfo[] = [];
      for (let i = 1; i <= d.numPages; i++) { const vp = (await d.getPage(i)).getViewport({ scale: 1 }); info.push({ w: vp.width, h: vp.height }); }
      setFile(f); setDoc(d); setPages(info); h.reset();
    } catch (e) { toast.error('Could not open this PDF', { description: errMsg(e) }); }
    finally { setLoading(false); }
  };

  // Fit page width once the page area exists (it isn't rendered yet while the file is opening).
  useLayoutEffect(() => {
    if (!pages.length || !scroller.current) return;
    const avail = scroller.current.clientWidth - 24;
    setZoom(clamp(Math.floor((avail / Math.max(...pages.map((p) => p.w))) * 20) / 20, 0.3, 1.5));
  }, [pages]);

  /* ── leave warning ── */
  useEffect(() => {
    if (!dirty) return;
    const fn = (e: BeforeUnloadEvent) => { e.preventDefault(); };
    window.addEventListener('beforeunload', fn);
    return () => window.removeEventListener('beforeunload', fn);
  }, [dirty]);

  /* ── changes ── */
  const patch = (id: string, fn: (a: Ann) => Ann, live = false) => (live ? h.live : h.commit)((list) => list.map((a) => (a.id === id ? fn(a) : a)));
  const remove = (id: string) => { h.commit((list) => list.filter((a) => a.id !== id)); setSel(null); setEditing(null); };
  const duplicate = (a: Ann) => { const c = { ...moveBy(a, 12, 12), id: uid() } as Ann; h.commit((l) => [...l, c]); setSel(c.id); };
  const pickTool = (t: Tool) => { setTool(t); setPending(null); setSel(null); setEditing(null); };
  const afterUse = () => { if (!STICKY.includes(tool)) setTool('select'); };

  /** Apply a style change to the selection (if it fits) and remember it for new items. */
  const applyStyle = (p: Partial<Style>) => {
    setStyle((s) => ({ ...s, ...p }));
    if (!selected) return;
    patch(selected.id, (a) => {
      if (a.kind === 'text') return { ...a, ...(p.color && { color: p.color }), ...(p.size && { size: p.size }), ...(p.font && { font: p.font }), ...(p.bold !== undefined && { bold: p.bold }) };
      if (a.kind === 'rect') {
        if (a.style === 'highlight' && p.hl) return { ...a, color: p.hl };
        if (a.style === 'whiteout' && p.wo) return { ...a, color: p.wo };
        if (a.style === 'box') return { ...a, ...(p.color && { color: p.color }), ...(p.stroke && { stroke: p.stroke }) };
        return a;
      }
      if (a.kind === 'line' || a.kind === 'pen') return { ...a, ...(p.color && { color: p.color }), ...(p.stroke && { stroke: p.stroke }) };
      return a;
    });
  };

  /* ── existing text lookup (Edit text) ── */
  const pageText = (page: number) => {
    if (!doc) return Promise.resolve([]);
    if (!textCache.current.has(page)) {
      textCache.current.set(page, (async () => {
        const pg = await doc.getPage(page + 1);
        const vp = pg.getViewport({ scale: 1 });
        const tc = await pg.getTextContent();
        const items: TextItem[] = [];
        for (const it of tc.items) {
          if (!('str' in it) || !it.str.trim()) continue;
          const t = pdfjs.Util.transform(vp.transform, it.transform);
          if (Math.abs(t[1]) > 0.01 || Math.abs(t[2]) > 0.01 || t[0] <= 0) continue; // only upright, left-to-right text
          const fh = Math.hypot(t[2], t[3]);
          const fam = tc.styles[it.fontName]?.fontFamily || '';
          items.push({ str: it.str, x: t[4], y: t[5] - fh, w: it.width * vp.scale, h: fh, family: /mono/i.test(fam) ? 'courier' : /serif/i.test(fam) && !/sans/i.test(fam) ? 'times' : 'helv' });
        }
        return items;
      })());
    }
    return textCache.current.get(page)!;
  };

  /** Colour of the rendered page just left of a point, so white-out matches tinted backgrounds. */
  const sampleBg = (page: number, x: number, y: number) => {
    const c = canvases.current.get(page);
    if (!c) return '#ffffff';
    try {
      const px = c.c.getContext('2d')!.getImageData(Math.max(0, Math.round(x * c.scale)), Math.max(0, Math.round(y * c.scale)), 1, 1).data;
      return `#${[px[0], px[1], px[2]].map((v) => v.toString(16).padStart(2, '0')).join('')}`;
    } catch { return '#ffffff'; }
  };

  const editExisting = async (page: number, x: number, y: number) => {
    const items = await pageText(page);
    const hit = items.find((t) => x >= t.x - 2 && x <= t.x + t.w + 2 && y >= t.y - 2 && y <= t.y + t.h * 1.25 + 2);
    if (!hit) { toast('No text found there', { description: 'Tap directly on a word, or use "Add text" for new text.' }); return; }
    const size = Math.round(hit.h * 2) / 2;
    const baselineY = hit.y + hit.h;
    const wo: RectAnn = { id: uid(), page, kind: 'rect', style: 'whiteout', x: hit.x - 1.5, y: hit.y - hit.h * 0.05, w: hit.w + 3, h: hit.h * 1.3, color: sampleBg(page, hit.x - 3, hit.y + hit.h * 0.5), stroke: 0 };
    const tx: TextAnn = { id: uid(), page, kind: 'text', x: hit.x - 1, y: baselineY - BASELINE[hit.family] * size, text: hit.str, size, color: style.color, font: hit.family, bold: false };
    h.begin();
    h.live((l) => [...l, wo, tx]);
    setSel(tx.id); editingRef.current = tx.id; setEditing(tx.id);
  };

  /* ── pointer handling ── */
  const point = (e: { clientX: number; clientY: number }, el: HTMLElement, page: number): [number, number] => {
    const r = el.getBoundingClientRect();
    const p = pages[page];
    return [clamp((e.clientX - r.left) / zoom, 0, p.w), clamp((e.clientY - r.top) / zoom, 0, p.h)];
  };

  const startDrag = (d: Drag, el: HTMLElement) => {
    drag.current = { d, el };
    h.begin();
    const move = (ev: PointerEvent) => onMove(ev);
    const up = () => { window.removeEventListener('pointermove', move); window.removeEventListener('pointerup', up); window.removeEventListener('pointercancel', up); onUp(); };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
    window.addEventListener('pointercancel', up);
  };

  const onMove = (ev: PointerEvent) => {
    const cur = drag.current; if (!cur) return;
    const { d, el } = cur;
    const [x, y] = point(ev, el, d.page);
    switch (d.type) {
      case 'create-rect': patch(d.id, (a) => ({ ...a, x: Math.min(d.sx, x), y: Math.min(d.sy, y), w: Math.abs(x - d.sx), h: Math.abs(y - d.sy) }) as Ann, true); break;
      case 'create-line': patch(d.id, (a) => ({ ...a, x2: x, y2: y }) as Ann, true); break;
      case 'pen': d.pts.push([x, y]); patch(d.id, (a) => ({ ...a, points: [...d.pts] }) as Ann, true); break;
      case 'move': {
        const dx = x - d.sx, dy = y - d.sy;
        if (!d.moved && Math.hypot(dx, dy) < 2) return;
        d.moved = true;
        patch(d.orig.id, () => moveBy(d.orig, dx, dy), true); break;
      }
      case 'resize': {
        const dx = x - d.sx, dy = y - d.sy, o = d.orig;
        if (o.kind === 'rect') patch(o.id, () => ({ ...o, w: Math.max(4, o.w + dx), h: Math.max(4, o.h + dy) }), true);
        else if (o.kind === 'image') { const k = Math.max((o.w + dx) / o.w, (o.h + dy) / o.h, 12 / o.w); patch(o.id, () => ({ ...o, w: o.w * k, h: o.h * k }), true); }
        else if (o.kind === 'text') { const k = (d.ob.w + dx) / d.ob.w; patch(o.id, () => ({ ...o, size: clamp(Math.round(o.size * k * 2) / 2, 4, 200) }), true); }
        break;
      }
      case 'line-end': patch(d.orig.id, () => (d.end === 1 ? { ...d.orig, x1: x, y1: y } : { ...d.orig, x2: x, y2: y }), true); break;
    }
  };

  const onUp = () => {
    const cur = drag.current; drag.current = null; if (!cur) return;
    const { d } = cur;
    const a = h.get().find((x) => x.id === ('id' in d ? d.id : 'orig' in d ? d.orig.id : ''));
    if (d.type === 'create-rect' && a?.kind === 'rect' && a.w < 4 && a.h < 4) {
      const [w, hh] = d.style === 'box' ? [120, 60] : [120, style.size * 1.6];
      patch(a.id, () => ({ ...a, x: clamp(d.sx - w / 2, 0, pages[d.page].w - w), y: clamp(d.sy - hh / 2, 0, pages[d.page].h - hh), w, h: hh }), true);
    }
    if (d.type === 'create-line' && a?.kind === 'line' && Math.hypot(a.x2 - a.x1, a.y2 - a.y1) < 3) patch(a.id, () => ({ ...a, x2: Math.min(pages[d.page].w, a.x1 + 100) }), true);
    if (d.type === 'pen' && a?.kind === 'pen') patch(a.id, () => ({ ...a, points: thin(a.points) }), true);
    h.end();
    if (d.type === 'create-rect' || d.type === 'create-line') { setSel(STICKY.includes(tool) ? null : (a?.id ?? null)); afterUse(); }
  };

  const onPageDown = (e: RPointerEvent<HTMLDivElement>, page: number) => {
    if (e.button !== 0) return;
    const el = e.currentTarget;
    const [x, y] = point(e, el, page);
    if (editing) { finishEditing(); if (tool === 'select') return; }
    switch (tool) {
      case 'select': setSel(null); return;
      case 'edittext': void editExisting(page, x, y); return;
      case 'text': {
        const a: TextAnn = { id: uid(), page, kind: 'text', x, y: Math.max(0, y - style.size * 0.6), text: '', size: style.size, color: style.color, font: style.font, bold: style.bold };
        h.begin(); h.live((l) => [...l, a]); setSel(a.id); setEditing(a.id); afterUse(); return;
      }
      case 'whiteout': case 'highlight': case 'box': {
        const st: RectStyle = tool;
        const a: RectAnn = { id: uid(), page, kind: 'rect', style: st, x, y, w: 0, h: 0, color: st === 'highlight' ? style.hl : st === 'whiteout' ? (style.wo === '#ffffff' ? sampleBg(page, x, y) : style.wo) : style.color, stroke: style.stroke };
        h.begin(); h.live((l) => [...l, a]);
        e.preventDefault(); startDrag({ type: 'create-rect', page, sx: x, sy: y, id: a.id, style: st }, el); return;
      }
      case 'line': case 'arrow': {
        const a: LineAnn = { id: uid(), page, kind: 'line', x1: x, y1: y, x2: x, y2: y, color: style.color, stroke: style.stroke, arrow: tool === 'arrow' };
        h.begin(); h.live((l) => [...l, a]);
        e.preventDefault(); startDrag({ type: 'create-line', page, sx: x, sy: y, id: a.id }, el); return;
      }
      case 'pen': {
        const id = uid();
        h.begin(); h.live((l) => [...l, { id, page, kind: 'pen', points: [[x, y]], color: style.color, stroke: style.stroke }]);
        e.preventDefault(); startDrag({ type: 'pen', page, id, pts: [[x, y]] }, el); return;
      }
      case 'place': {
        if (!pending) return;
        let a: Ann;
        if (pending.kind === 'image') {
          const w = Math.min(160, pending.p.w), hh = (w * pending.p.h) / pending.p.w;
          a = { id: uid(), page, kind: 'image', src: pending.p.src, w, h: hh, x: clamp(x - w / 2, 0, pages[page].w - w), y: clamp(y - hh / 2, 0, pages[page].h - hh) } satisfies ImageAnn;
        } else {
          a = { id: uid(), page, kind: 'text', x, y: Math.max(0, y - style.size * 0.6), text: pending.text, size: style.size, color: style.color, font: style.font, bold: style.bold };
        }
        h.commit((l) => [...l, a]); setSel(a.id); setPending(null); setTool('select'); return;
      }
    }
  };

  const onAnnDown = (e: RPointerEvent, a: Ann, el: HTMLElement) => {
    if (e.button !== 0) return;
    e.stopPropagation();
    if (tool === 'edittext' || tool === 'text') { if (a.kind === 'text') { setSel(a.id); setEditing(a.id); h.begin(); } return; }
    if (tool !== 'select') return;
    if (editing && editing !== a.id) finishEditing();
    if (editing === a.id) return;
    setSel(a.id);
    const [x, y] = point(e, el, a.page);
    e.preventDefault();
    startDrag({ type: 'move', page: a.page, sx: x, sy: y, orig: a, moved: false }, el);
  };
  const onHandleDown = (e: RPointerEvent, a: Ann, el: HTMLElement, end?: 1 | 2) => {
    e.stopPropagation(); e.preventDefault();
    const [x, y] = point(e, el, a.page);
    if (a.kind === 'line' && end) startDrag({ type: 'line-end', page: a.page, end, orig: a }, el);
    else { const b = bounds(a); startDrag({ type: 'resize', page: a.page, sx: x, sy: y, orig: a, ob: { w: Math.max(1, b.w), h: Math.max(1, b.h) } }, el); }
  };

  /** Leave text editing. With `only`, does nothing unless that box is still the one being edited (late blur events). */
  const finishEditing = (only?: string) => {
    const id = editingRef.current;
    if (!id || (only && only !== id)) return;
    editingRef.current = null; setEditing(null);
    const a = h.get().find((x) => x.id === id);
    if (a?.kind === 'text' && !a.text.trim()) {
      // An emptied text box disappears. After "Edit text" its white-out stays, which removes the original words.
      h.live((l) => l.filter((x) => x.id !== id));
      setSel(null);
    }
    h.end();
  };

  /* ── keyboard ── */
  useEffect(() => {
    if (!doc) return;
    const fn = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement;
      if (t.closest('input, textarea, select, [contenteditable="true"], [role="dialog"]')) return;
      const mod = e.ctrlKey || e.metaKey;
      if (mod && e.key.toLowerCase() === 'z') { e.preventDefault(); if (e.shiftKey) h.redo(); else h.undo(); setSel(null); return; }
      if (mod && e.key.toLowerCase() === 'y') { e.preventDefault(); h.redo(); setSel(null); return; }
      if (e.key === 'Escape') { setSel(null); setPending(null); setTool('select'); return; }
      if (!selected) return;
      if (e.key === 'Delete' || e.key === 'Backspace') { e.preventDefault(); remove(selected.id); return; }
      if (mod && e.key.toLowerCase() === 'd') { e.preventDefault(); duplicate(selected); return; }
      const step = e.shiftKey ? 10 : 1;
      const dir = { ArrowLeft: [-step, 0], ArrowRight: [step, 0], ArrowUp: [0, -step], ArrowDown: [0, step] }[e.key];
      if (dir) { e.preventDefault(); patch(selected.id, (a) => moveBy(a, dir[0], dir[1])); }
    };
    window.addEventListener('keydown', fn);
    return () => window.removeEventListener('keydown', fn);
  });

  /* ── save ── */
  const save = async () => {
    if (!file) return;
    if (editing) finishEditing();
    const list = h.get();
    if (!list.length) { toast.error('Nothing has been changed yet'); return; }
    setBusy(true);
    try {
      const blob = await exportAnnotations(file, list);
      setOut([{ name: `${baseName(file.name)}-edited.pdf`, blob }]);
      setSavedAt(list);
      logActivity('pdf_tools', `Edited ${file.name} (${list.length} change${list.length === 1 ? '' : 's'})`);
    } catch (e) { toast.error('Could not save the PDF', { description: errMsg(e) }); }
    finally { setBusy(false); }
  };

  /* ── render ── */
  if (loading) return <Card className="flex items-center gap-2 p-6 text-sm text-muted"><Loader2 className="size-4 animate-spin" />Opening PDF…</Card>;
  if (!file || !doc) return <FileDrop accept="application/pdf,.pdf" onFiles={choose} label="Choose a PDF to edit" hint="Add text, signatures and stamps, white-out, highlight and draw" />;

  const activeKind: 'text' | 'whiteout' | 'highlight' | 'stroke' | 'image' | null = selected
    ? selected.kind === 'text' ? 'text' : selected.kind === 'rect' ? (selected.style === 'box' ? 'stroke' : selected.style) : selected.kind === 'image' ? 'image' : 'stroke'
    : tool === 'text' || tool === 'edittext' || (tool === 'place' && pending?.kind === 'text') ? 'text'
    : tool === 'whiteout' ? 'whiteout' : tool === 'highlight' ? 'highlight' : ['box', 'line', 'arrow', 'pen'].includes(tool) ? 'stroke' : null;
  const cur = (selected ?? {}) as { font?: FontKey; size?: number; bold?: boolean; color?: string; stroke?: number };
  const hint = tool === 'place' ? 'Tap the page where it should go' : TOOLS.find((t) => t.key === tool)?.hint;

  return (
    <div className="grid grid-cols-1 gap-3">
      {/* Toolbar */}
      <div className="sticky top-16 z-10 -mx-1 grid grid-cols-1 gap-2 rounded-2xl border border-line bg-surface/95 p-2 shadow-soft backdrop-blur">
        <div className="flex items-center gap-2">
        <div className="flex min-w-0 flex-1 items-center gap-1 overflow-x-auto [scrollbar-width:none]">
          {TOOLS.map((t) => <ToolBtn key={t.key} icon={t.icon} label={t.label} active={tool === t.key} onClick={() => pickTool(t.key)} />)}
          <Sep />
          <ToolBtn icon={Signature} label="Sign" onClick={() => setSig('signature')} />
          <ToolBtn icon={Stamp} label="Stamp" onClick={() => setSig('stamp')} />
          <ToolBtn icon={CalendarDays} label="Date" onClick={() => { setTool('place'); setPending({ kind: 'text', text: today() }); setSel(null); }} />
          <ToolBtn icon={Check} label="Tick" onClick={() => { setTool('place'); setPending({ kind: 'text', text: '✓' }); setSel(null); }} />
          <ToolBtn icon={X} label="Cross" onClick={() => { setTool('place'); setPending({ kind: 'text', text: '✗' }); setSel(null); }} />
          <Sep />
          <ToolBtn icon={Undo2} label="Undo" disabled={!h.canUndo} onClick={() => { h.undo(); setSel(null); setEditing(null); }} />
          <ToolBtn icon={Redo2} label="Redo" disabled={!h.canRedo} onClick={() => { h.redo(); setSel(null); }} />
          <Sep />
          <ToolBtn icon={ZoomOut} label="Zoom out" onClick={() => setZoom((z) => clamp(+(z - 0.1).toFixed(2), 0.3, 3))} />
          <span className="w-11 shrink-0 text-center text-xs font-semibold text-muted">{Math.round(zoom * 100)}%</span>
          <ToolBtn icon={ZoomIn} label="Zoom in" onClick={() => setZoom((z) => clamp(+(z + 0.1).toFixed(2), 0.3, 3))} />
        </div>
          <div className="flex shrink-0 gap-1 border-s border-line ps-2">
            <Button size="sm" variant="ghost" className="hidden sm:inline-flex" onClick={() => { if (!dirty || confirm('Close this PDF? Unsaved changes will be lost.')) close(); }}>Close</Button>
            <Button size="sm" variant="primary" loading={busy} onClick={save}><Save />Save</Button>
          </div>
        </div>
        {/* Properties */}
        <div className="flex min-h-9 flex-wrap items-center gap-x-3 gap-y-1.5 px-1 text-xs">
          {activeKind === 'text' && <>
            <Select value={cur.font ?? style.font} onChange={(e) => applyStyle({ font: e.target.value as FontKey })} className="h-8 w-24 py-0 text-xs">
              {(Object.keys(FONT_LABEL) as FontKey[]).map((k) => <option key={k} value={k}>{FONT_LABEL[k]}</option>)}
            </Select>
            <div className="flex items-center gap-0.5">
              <Button size="icon-sm" variant="ghost" onClick={() => applyStyle({ size: Math.max(4, (cur.size ?? style.size) - 1) })} aria-label="Smaller text"><Minus /></Button>
              <Select value={String(cur.size ?? style.size)} onChange={(e) => applyStyle({ size: Number(e.target.value) })} className="h-8 w-20 py-0 text-xs">
                {[...new Set([6, 8, 9, 10, 11, 12, 14, 16, 18, 20, 24, 28, 32, 40, 48, 64, 72, cur.size ?? style.size])].sort((a, b) => a - b).map((s) => <option key={s} value={s}>{s} pt</option>)}
              </Select>
              <Button size="icon-sm" variant="ghost" onClick={() => applyStyle({ size: Math.min(200, (cur.size ?? style.size) + 1) })} aria-label="Bigger text"><Plus /></Button>
            </div>
            <Button size="icon-sm" variant={(cur.bold ?? style.bold) ? 'primary' : 'ghost'} onClick={() => applyStyle({ bold: !(cur.bold ?? style.bold) })} aria-label="Bold"><Bold /></Button>
            <Swatches colors={SWATCHES.slice(0, -1)} value={cur.color ?? style.color} onChange={(c) => applyStyle({ color: c })} />
          </>}
          {activeKind === 'stroke' && <>
            <Swatches colors={SWATCHES.slice(0, -1)} value={cur.color ?? style.color} onChange={(c) => applyStyle({ color: c })} />
            <span className="font-semibold text-muted">Thickness</span>
            {[1, 2, 4, 6].map((w) => (
              <button key={w} onClick={() => applyStyle({ stroke: w })} aria-label={`Thickness ${w}`}
                className={cn('grid size-8 place-items-center rounded-lg border', (cur.stroke ?? style.stroke) === w ? 'border-gold bg-gold-soft' : 'border-line')}>
                <span className="w-4 rounded-full bg-ink" style={{ height: w }} />
              </button>
            ))}
          </>}
          {activeKind === 'highlight' && <Swatches colors={HIGHLIGHTS} value={cur.color ?? style.hl} onChange={(c) => applyStyle({ hl: c })} />}
          {activeKind === 'whiteout' && <>
            <span className="font-semibold text-muted">Fill</span>
            <Swatches colors={['#ffffff', '#f8fafc', '#fef9c3', '#e5e7eb', '#111827']} value={cur.color ?? style.wo} onChange={(c) => applyStyle({ wo: c })} />
            <span className="text-muted">White-out matches the page colour automatically.</span>
          </>}
          {selected && <div className="ms-auto flex items-center gap-1">
            {selected.kind === 'text' && <Button size="sm" variant="ghost" onClick={() => { setEditing(selected.id); h.begin(); }}><Type />Edit</Button>}
            <Button size="sm" variant="ghost" onClick={() => duplicate(selected)}><Copy />Duplicate</Button>
            <Button size="sm" variant="ghost" className="text-bad" onClick={() => remove(selected.id)}><Trash2 />Delete</Button>
          </div>}
          {!selected && !activeKind && hint && <span className="text-muted">{hint}</span>}
          {!selected && activeKind && hint && <span className="ms-auto hidden text-muted md:inline">{hint}</span>}
        </div>
      </div>

      {/* Pages */}
      <div ref={scroller} className="overflow-x-auto rounded-2xl bg-surface-2 p-3">
        <div className="mx-auto flex w-max flex-col items-center gap-4">
          {pages.map((p, i) => (
            <PageView key={i} doc={doc} index={i} info={p} zoom={zoom} tool={tool} anns={anns.filter((a) => a.page === i)}
              sel={sel} editing={editing} canvases={canvases.current}
              onPageDown={onPageDown} onAnnDown={onAnnDown} onHandleDown={onHandleDown}
              onAnnDouble={(a) => { if (a.kind === 'text') { setSel(a.id); setEditing(a.id); h.begin(); } }}
              onEditText={(id, text) => patch(id, (a) => ({ ...a, text }) as Ann, true)}
              onEditDone={(id) => finishEditing(id)} />
          ))}
        </div>
      </div>

      <SignatureDialog open={sig !== null} mode={sig ?? 'signature'} onOpenChange={(v) => !v && setSig(null)}
        onPick={(p) => { setPending({ kind: 'image', p }); setTool('place'); setSel(null); toast('Tap the page where it should go'); }} />
      <Dialog open={!!out} onOpenChange={(v) => !v && setOut(null)} title="Your PDF is ready" size="lg">
        {out && <Results files={out} zipName="edited.zip" onReset={() => { setOut(null); close(); }} onBack={() => setOut(null)} />}
      </Dialog>
    </div>
  );
}

/* ═════════════ Small UI bits ═════════════ */

function ToolBtn({ icon: Icon, label, active, disabled, onClick }: { icon: LucideIcon; label: string; active?: boolean; disabled?: boolean; onClick(): void }) {
  return (
    <button onClick={onClick} disabled={disabled} title={label} aria-label={label} aria-pressed={active}
      className={cn('flex shrink-0 flex-col items-center gap-0.5 rounded-xl px-2 py-1.5 text-[10.5px] font-semibold transition disabled:opacity-35',
        active ? 'bg-gold-soft text-gold-ink' : 'text-ink-2 hover:bg-surface-2')}>
      <Icon className="size-[18px]" /><span className="whitespace-nowrap">{label}</span>
    </button>
  );
}
const Sep = () => <span className="mx-1 h-8 w-px shrink-0 bg-line" />;

function Swatches({ colors, value, onChange }: { colors: string[]; value: string; onChange(c: string): void }) {
  return (
    <div className="flex items-center gap-1">
      {colors.map((c) => (
        <button key={c} onClick={() => onChange(c)} aria-label={`Colour ${c}`}
          className={cn('size-6 rounded-full border-2 shadow-sm', value.toLowerCase() === c ? 'border-gold ring-2 ring-gold/30' : 'border-line')} style={{ background: c }} />
      ))}
      <label className="relative size-6 cursor-pointer overflow-hidden rounded-full border-2 border-line bg-[conic-gradient(red,yellow,lime,cyan,blue,magenta,red)]" title="More colours">
        <input type="color" value={value} onChange={(e) => onChange(e.target.value)} className="absolute inset-0 cursor-pointer opacity-0" />
      </label>
    </div>
  );
}

/**
 * Text box being typed in. Focus is taken a tick after mounting: the tap that created it is
 * still being handled, and the browser would otherwise move focus to the page and close it.
 */
function EditBox({ value, onChange, onDone, style }: { value: string; onChange(v: string): void; onDone(): void; style: CSSProperties }) {
  const ref = useRef<HTMLTextAreaElement>(null);
  const ready = useRef(false);
  useEffect(() => {
    const t = setTimeout(() => { const el = ref.current; if (!el) return; el.focus({ preventScroll: true }); el.select(); ready.current = true; }, 0);
    return () => clearTimeout(t);
  }, []);
  return <textarea ref={ref} dir="auto" value={value} spellCheck={false} style={style}
    onChange={(e) => onChange(e.target.value)}
    onBlur={() => { if (ready.current) onDone(); }}
    onKeyDown={(e) => { if (e.key === 'Escape' || (e.key === 'Enter' && (e.ctrlKey || e.metaKey))) { e.preventDefault(); onDone(); } }}
    onPointerDown={(e) => e.stopPropagation()} />;
}

/* ═════════════ One page ═════════════ */

interface PageProps {
  doc: PdfView; index: number; info: PageInfo; zoom: number; tool: Tool; anns: Ann[]; sel: string | null; editing: string | null;
  canvases: Map<number, { c: HTMLCanvasElement; scale: number }>;
  onPageDown(e: RPointerEvent<HTMLDivElement>, page: number): void;
  onAnnDown(e: RPointerEvent, a: Ann, el: HTMLElement): void;
  onHandleDown(e: RPointerEvent, a: Ann, el: HTMLElement, end?: 1 | 2): void;
  onAnnDouble(a: Ann): void;
  onEditText(id: string, text: string): void;
  onEditDone(id: string): void;
}

function PageView({ doc, index, info, zoom, tool, anns, sel, editing, canvases, onPageDown, onAnnDown, onHandleDown, onAnnDouble, onEditText, onEditDone }: PageProps) {
  const wrap = useRef<HTMLDivElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const [visible, setVisible] = useState(index < 2);
  const W = info.w * zoom, H = info.h * zoom;

  useEffect(() => {
    const el = wrap.current; if (!el) return;
    const io = new IntersectionObserver(([e]) => { if (e.isIntersecting) setVisible(true); }, { rootMargin: '800px 0px' });
    io.observe(el);
    return () => io.disconnect();
  }, []);

  useEffect(() => {
    if (!visible) return;
    let task: { cancel(): void } | null = null;
    let cancelled = false;
    const t = setTimeout(async () => {
      try {
        const page = await doc.getPage(index + 1);
        let scale = zoom * Math.min(2, window.devicePixelRatio || 1);
        const px = info.w * info.h * scale * scale;
        if (px > 16_000_000) scale *= Math.sqrt(16_000_000 / px);
        const vp = page.getViewport({ scale });
        const off = document.createElement('canvas');
        off.width = Math.floor(vp.width); off.height = Math.floor(vp.height);
        const rt = page.render({ canvas: off, viewport: vp });
        task = rt;
        await rt.promise;
        if (cancelled || !canvas.current) return;
        const c = canvas.current;
        c.width = off.width; c.height = off.height;
        c.getContext('2d')!.drawImage(off, 0, 0);
        off.width = 0; off.height = 0;
        canvases.set(index, { c, scale });
      } catch { /* cancelled or failed render: leave the old image */ }
    }, 120);
    return () => { cancelled = true; clearTimeout(t); task?.cancel(); };
  }, [visible, zoom, doc, index, info.w, info.h, canvases]);

  const interactive = tool === 'select';
  const cursor = tool === 'select' ? 'default' : tool === 'text' || tool === 'edittext' ? 'text' : 'crosshair';

  return (
    <div className="flex flex-col items-center gap-1">
      <div ref={wrap} className="relative bg-white shadow-[0_2px_12px_rgba(15,23,42,.18)]" style={{ width: W, height: H }}>
        <canvas ref={canvas} className="absolute inset-0 size-full" />
        {!visible && <div className="absolute inset-0 grid place-items-center"><Loader2 className="size-5 animate-spin text-muted" /></div>}
        <div data-page={index} className="absolute inset-0 select-none" style={{ cursor, touchAction: interactive ? 'pan-x pan-y pinch-zoom' : 'none' }}
          onPointerDown={(e) => onPageDown(e, index)}>
          {/* Lines and freehand strokes */}
          <svg className="pointer-events-none absolute inset-0 size-full overflow-visible" viewBox={`0 0 ${info.w} ${info.h}`} preserveAspectRatio="none">
            {anns.map((a) => {
              if (a.kind === 'line') {
                const ang = Math.atan2(a.y2 - a.y1, a.x2 - a.x1), len = Math.max(8, a.stroke * 4);
                const head = a.arrow ? [-0.5, 0.5].map((d) => `M${a.x2},${a.y2} L${a.x2 - len * Math.cos(ang + d)},${a.y2 - len * Math.sin(ang + d)}`).join(' ') : '';
                const d = `M${a.x1},${a.y1} L${a.x2},${a.y2} ${head}`;
                return <g key={a.id}>
                  <path d={d} stroke={a.color} strokeWidth={a.stroke} strokeLinecap="round" fill="none" />
                  {interactive && <path d={d} stroke="transparent" strokeWidth={Math.max(12, a.stroke + 10)} fill="none" style={{ pointerEvents: 'stroke', cursor: 'move', touchAction: 'none' }}
                    onPointerDown={(e) => onAnnDown(e, a, e.currentTarget.ownerSVGElement!.parentElement!)} />}
                </g>;
              }
              if (a.kind === 'pen') {
                const d = a.points.map(([x, y], i) => `${i ? 'L' : 'M'}${x},${y}`).join(' ') + (a.points.length === 1 ? ' l0.01,0' : '');
                return <g key={a.id}>
                  <path d={d} stroke={a.color} strokeWidth={a.stroke} strokeLinecap="round" strokeLinejoin="round" fill="none" />
                  {interactive && <path d={d} stroke="transparent" strokeWidth={Math.max(12, a.stroke + 10)} fill="none" style={{ pointerEvents: 'stroke', cursor: 'move', touchAction: 'none' }}
                    onPointerDown={(e) => onAnnDown(e, a, e.currentTarget.ownerSVGElement!.parentElement!)} />}
                </g>;
              }
              return null;
            })}
          </svg>

          {/* Boxes, text and images */}
          {anns.map((a) => {
            if (a.kind === 'line' || a.kind === 'pen') return null;
            const textTarget = a.kind === 'text' && (tool === 'text' || tool === 'edittext');
            const common: CSSProperties = { position: 'absolute', left: a.x * zoom, top: a.y * zoom, pointerEvents: interactive || textTarget ? 'auto' : 'none', cursor: interactive ? 'move' : 'text', touchAction: interactive ? 'none' : 'auto' };
            const down = (e: RPointerEvent<HTMLElement>) => onAnnDown(e, a, e.currentTarget.parentElement!);
            if (a.kind === 'rect') {
              const s: CSSProperties = a.style === 'whiteout' ? { background: a.color }
                : a.style === 'highlight' ? { background: a.color, opacity: 0.4, mixBlendMode: 'multiply' }
                : { border: `${a.stroke * zoom}px solid ${a.color}` };
              return <div key={a.id} style={{ ...common, width: a.w * zoom, height: a.h * zoom, ...s }} onPointerDown={down} />;
            }
            if (a.kind === 'image') return <img key={a.id} src={a.src} alt="" draggable={false} style={{ ...common, width: a.w * zoom, height: a.h * zoom }} onPointerDown={down} />;
            // text
            const textStyle: CSSProperties = { font: cssFont(a, zoom), lineHeight: LINE_HEIGHT, color: a.color, whiteSpace: 'pre', paddingInlineStart: zoom };
            if (editing === a.id) {
              const m = measureText({ ...a, text: a.text || 'M' });
              return <EditBox key={a.id} value={a.text}
                onChange={(text) => onEditText(a.id, text)}
                onDone={() => onEditDone(a.id)}
                style={{ ...common, ...textStyle, cursor: 'text', pointerEvents: 'auto', width: (m.w + a.size) * zoom, height: m.h * zoom + 2, padding: 0, paddingInlineStart: zoom, margin: 0, border: 'none', outline: '1.5px dashed var(--color-gold)', outlineOffset: 2, background: 'rgba(255,255,255,.65)', resize: 'none', overflow: 'hidden' }} />;
            }
            return <div key={a.id} dir="auto" style={{ ...common, ...textStyle }} onPointerDown={down} onDoubleClick={() => onAnnDouble(a)}>{a.text || ' '}</div>;
          })}

          {/* Selection frame */}
          {(() => {
            const a = anns.find((x) => x.id === sel);
            if (!a || editing === a.id) return null;
            if (a.kind === 'line') {
              return [1, 2].map((end) => {
                const [x, y] = end === 1 ? [a.x1, a.y1] : [a.x2, a.y2];
                return <span key={end} className="absolute size-4 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-white bg-gold shadow" style={{ left: x * zoom, top: y * zoom, cursor: 'grab', touchAction: 'none' }}
                  onPointerDown={(e) => onHandleDown(e, a, e.currentTarget.parentElement!, end as 1 | 2)} />;
              });
            }
            const b = bounds(a), pad = 3;
            return <>
              <div className="pointer-events-none absolute rounded-sm border-[1.5px] border-dashed border-gold" style={{ left: b.x * zoom - pad, top: b.y * zoom - pad, width: b.w * zoom + pad * 2, height: b.h * zoom + pad * 2 }} />
              {a.kind !== 'pen' && <span className="absolute size-4 rounded-full border-2 border-white bg-gold shadow" title="Drag to resize"
                style={{ left: (b.x + b.w) * zoom + pad - 8, top: (b.y + b.h) * zoom + pad - 8, cursor: 'nwse-resize', touchAction: 'none' }}
                onPointerDown={(e) => onHandleDown(e, a, e.currentTarget.parentElement!)} />}
            </>;
          })()}
        </div>
      </div>
      <span className="text-[11px] font-semibold text-muted">Page {index + 1}</span>
    </div>
  );
}

