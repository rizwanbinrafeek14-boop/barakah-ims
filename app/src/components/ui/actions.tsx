import * as DM from '@radix-ui/react-dropdown-menu';
import { MoreHorizontal, SlidersHorizontal, type LucideIcon } from 'lucide-react';
import { useState, type ReactNode } from 'react';
import { Button } from './button';
import { Badge } from './misc';
import { cn } from '@/lib/utils';

export interface ActionItem { label: string; icon: LucideIcon; onClick(): void; show?: boolean; danger?: boolean }

/** Secondary actions inline on desktop, folded into a ⋯ menu on phones. */
export function HeaderActions({ items, primary }: { items: ActionItem[]; primary?: ReactNode }) {
  const visible = items.filter((i) => i.show !== false);
  return (
    <>
      <div className="hidden flex-wrap items-center gap-2 sm:flex">
        {visible.map((i) => <Button key={i.label} variant="ghost" onClick={i.onClick} className={i.danger ? 'text-bad' : ''}><i.icon />{i.label}</Button>)}
      </div>
      {visible.length > 0 && (
        <DM.Root>
          <DM.Trigger asChild><Button variant="secondary" size="icon" className="sm:hidden" aria-label="More actions"><MoreHorizontal /></Button></DM.Trigger>
          <DM.Portal>
            <DM.Content align="end" sideOffset={6} className="z-50 min-w-[200px] rounded-2xl border border-line/70 bg-surface/95 p-1.5 shadow-pop backdrop-blur-xl">
              {visible.map((i) => (
                <DM.Item key={i.label} onSelect={i.onClick} className={cn('flex cursor-pointer items-center gap-2.5 rounded-lg px-2.5 py-2.5 text-sm outline-none data-[highlighted]:bg-surface-2', i.danger ? 'text-bad' : 'text-ink-2')}>
                  <i.icon className="size-4" />{i.label}
                </DM.Item>
              ))}
            </DM.Content>
          </DM.Portal>
        </DM.Root>
      )}
      {primary}
    </>
  );
}

/** Filter area: always visible on desktop, collapsible on phones. */
export function FilterPanel({ search, children, active, trailing }: { search: ReactNode; children?: ReactNode; active: number; trailing?: ReactNode }) {
  const [open, setOpen] = useState(false);
  return (
    <div className={cn('mb-4 rounded-2xl border border-line bg-surface shadow-card', search ? 'p-3' : 'p-2')}>
      {/* No search: one compact row (filter toggle + trailing), filters wrap below when opened. */}
      <div className={cn('flex gap-2 lg:flex-row lg:flex-wrap lg:items-center', search ? 'flex-col' : 'flex-wrap items-center')}>
        <div className={cn('flex gap-2', search && 'lg:min-w-[260px] lg:flex-1')}>
          {search && <div className="min-w-0 flex-1">{search}</div>}
          {children && (
            <Button variant="secondary" size="icon" className="relative lg:hidden" onClick={() => setOpen((o) => !o)} aria-label="Filters">
              <SlidersHorizontal />
              {active > 0 && <Badge tone="gold" className="absolute -end-1.5 -top-1.5 px-1.5">{active}</Badge>}
            </Button>
          )}
        </div>
        {children && <div className={cn('grid grid-cols-2 gap-2 lg:flex lg:flex-wrap', !search && 'order-last basis-full lg:order-none lg:basis-auto', !open && 'hidden lg:flex')}>{children}</div>}
        {trailing && <div className={cn('flex items-center gap-2 lg:ms-auto', !search && 'ms-auto')}>{trailing}</div>}
      </div>
    </div>
  );
}
