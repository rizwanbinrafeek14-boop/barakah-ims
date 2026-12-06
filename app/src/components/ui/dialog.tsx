import * as D from '@radix-ui/react-dialog';
import { X } from 'lucide-react';
import { useCallback, useEffect, useRef, type PointerEvent as RPointerEvent, type ReactNode } from 'react';
import { cn } from '@/lib/utils';
import { Button } from './button';

// Remember where the last press happened so a dialog can grow out of the button that opened it.
let lastPress = { x: -1, y: -1 };
if (typeof window !== 'undefined') window.addEventListener('pointerdown', (e) => { lastPress = { x: e.clientX, y: e.clientY }; }, true);

/** Apple's momentum projection: where a flick would come to rest. */
const project = (v: number, rate = 0.998) => ((v / 1000) * rate) / (1 - rate);
const rubber = (over: number, dim: number, c = 0.55) => (over * dim * c) / (dim + c * Math.abs(over));

/** Centered dialog on desktop, bottom sheet on phones. On phones the sheet follows your finger when you drag the top
 *  area down, and a flick or a long drag closes it; otherwise it springs back. */

export function Dialog({ open, onOpenChange, title, description, children, footer, size = 'md' }: {
  open: boolean; onOpenChange(v: boolean): void; title: ReactNode; description?: ReactNode; children: ReactNode; footer?: ReactNode; size?: 'sm' | 'md' | 'lg' | 'xl';
}) {
  const sheet = useRef<HTMLDivElement | null>(null);
  const scrim = useRef<HTMLDivElement | null>(null);
  const drag = useRef<{ y0: number; t: { y: number; t: number }[]; active: boolean } | null>(null);
  const place = useCallback((el: HTMLDivElement | null) => {
    sheet.current = el; if (!el || lastPress.x < 0) return;
    const r = el.getBoundingClientRect();
    el.style.setProperty('--ox', `${Math.max(0, Math.min(r.width, lastPress.x - r.left))}px`);
    el.style.setProperty('--oy', `${Math.max(0, Math.min(r.height, lastPress.y - r.top))}px`);
  }, []);
  useEffect(() => { if (!open) drag.current = null; }, [open]);
  const isPhone = () => window.matchMedia('(max-width: 639px)').matches;
  const down = (e: RPointerEvent) => {
    if (!isPhone() || (e.target as HTMLElement).closest('button')) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    drag.current = { y0: e.clientY, t: [{ y: e.clientY, t: performance.now() }], active: true };
    if (sheet.current) { sheet.current.style.animation = 'none'; sheet.current.style.transition = 'none'; }
  };
  const move = (e: RPointerEvent) => {
    const d = drag.current; const el = sheet.current; if (!d?.active || !el) return;
    d.t.push({ y: e.clientY, t: performance.now() }); if (d.t.length > 6) d.t.shift();
    const dy = e.clientY - d.y0;
    const y = dy < 0 ? -rubber(-dy, el.offsetHeight) : dy; // resist when pulled up, follow 1:1 when pulled down
    el.style.transform = `translateY(${y}px)`;
    if (scrim.current) scrim.current.style.opacity = String(Math.max(0, 1 - Math.max(0, y) / el.offsetHeight));
  };
  const up = (e: RPointerEvent) => {
    const d = drag.current; const el = sheet.current; if (!d?.active || !el) return;
    d.active = false; try { e.currentTarget.releasePointerCapture(e.pointerId); } catch { /* already released */ }
    const a = d.t[0], b = d.t[d.t.length - 1];
    const v = b.t > a.t ? ((b.y - a.y) / (b.t - a.t)) * 1000 : 0; // px/s at release
    const y = Math.max(0, b.y - d.y0);
    const h = el.offsetHeight;
    const close = y + project(v) > h * 0.4;
    const easing = close ? 'cubic-bezier(.3,0,.8,.6)' : 'cubic-bezier(.22,1,.36,1)';
    const anim = el.animate([{ transform: el.style.transform || 'none' }, { transform: close ? `translateY(${h}px)` : 'translateY(0)' }], { duration: close ? 220 : 420, easing, fill: 'forwards' });
    scrim.current?.animate([{ opacity: scrim.current.style.opacity || '1' }, { opacity: close ? '0' : '1' }], { duration: close ? 220 : 420, fill: 'forwards' });
    anim.onfinish = () => {
      if (close) { el.style.animation = 'none'; el.style.transform = `translateY(${h}px)`; onOpenChange(false); }
      else { anim.cancel(); el.style.transform = ''; el.style.animation = 'none'; if (scrim.current) scrim.current.style.opacity = ''; }
    };
  };
  const w = { sm: 'sm:max-w-md', md: 'sm:max-w-xl', lg: 'sm:max-w-3xl', xl: 'sm:max-w-5xl' }[size];
  return (
    <D.Root open={open} onOpenChange={onOpenChange}>
      <D.Portal>
        <D.Overlay ref={scrim} className="dlg-scrim fixed inset-0 z-50" />
        <D.Content
          ref={place}
          aria-describedby={description ? undefined : undefined}
          className={cn(
            'dlg fixed z-50 flex max-h-[92dvh] w-full flex-col bg-surface shadow-pop outline-none ring-1 ring-black/5 dark:ring-white/10',
            'inset-x-0 bottom-0 rounded-t-[28px] sm:inset-auto sm:start-1/2 sm:top-1/2 sm:-translate-y-1/2 sm:rounded-[22px] sm:ltr:-translate-x-1/2 sm:rtl:translate-x-1/2',
            w,
          )}
        >
          <div className="touch-none sm:contents" onPointerDown={down} onPointerMove={move} onPointerUp={up} onPointerCancel={up}>
          <div className="mx-auto mt-2.5 h-1.5 w-10 rounded-full bg-line-strong sm:hidden" />
          <div className="flex items-start gap-3 px-5 pt-4 pb-3 sm:px-6 sm:pt-5">
            <div className="min-w-0 flex-1">
              <D.Title className="text-lg font-extrabold tracking-tight text-ink">{title}</D.Title>
              {description ? <D.Description className="mt-0.5 text-sm text-muted">{description}</D.Description> : <D.Description className="sr-only">{typeof title === 'string' ? title : 'Dialog'}</D.Description>}
            </div>
            <D.Close asChild><Button variant="ghost" size="icon-sm" aria-label="Close"><X /></Button></D.Close>
          </div>
          </div>
          <div className="min-h-0 flex-1 overflow-y-auto px-5 pb-4 sm:px-6">{children}</div>
          {footer && <div className="safe-bottom flex flex-wrap justify-end gap-2 border-t border-line bg-surface-2/50 px-5 py-3 sm:rounded-b-2xl sm:px-6">{footer}</div>}
        </D.Content>
      </D.Portal>
    </D.Root>
  );
}

export function ConfirmDialog({ open, onOpenChange, title, message, confirmLabel = 'Delete', onConfirm, loading, tone = 'danger' }: {
  open: boolean; onOpenChange(v: boolean): void; title: ReactNode; message: ReactNode; confirmLabel?: string; onConfirm(): void; loading?: boolean; tone?: 'danger' | 'primary';
}) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange} title={title} size="sm"
      footer={<>
        <Button variant="secondary" onClick={() => onOpenChange(false)}>Cancel</Button>
        <Button variant={tone} loading={loading} onClick={onConfirm}>{confirmLabel}</Button>
      </>}>
      <div className="text-sm leading-relaxed text-ink-2">{message}</div>
    </Dialog>
  );
}
