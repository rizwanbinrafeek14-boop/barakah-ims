import { useRef, type ReactNode } from 'react';
import { cn } from '@/lib/utils';
import type { LucideIcon } from 'lucide-react';
import { useHeroGlass } from '@/components/hero/useHeroGlass';

export function Card({ className, children, ...p }: React.HTMLAttributes<HTMLDivElement>) {
  return <div className={cn('isolate rounded-2xl border border-line bg-surface shadow-card min-w-0', className)} {...p}>{children}</div>;
}
export function CardHeader({ title, subtitle, action, icon: Icon, className }: { title: ReactNode; subtitle?: ReactNode; action?: ReactNode; icon?: LucideIcon; className?: string }) {
  return (
    <div className={cn('flex items-center gap-3 border-b border-line px-5 py-4', className)}>
      {Icon && <Icon className="size-4 shrink-0 text-muted" />}
      <div className="min-w-0 flex-1">
        <h3 className="truncate text-[15px] font-medium text-ink">{title}</h3>
        {subtitle && <p className="truncate text-xs text-muted">{subtitle}</p>}
      </div>
      {action}
    </div>
  );
}

type Tone = 'neutral' | 'gold' | 'ok' | 'bad' | 'info' | 'warn' | 'ai';
const tones: Record<Tone, string> = {
  neutral: 'bg-surface-2 text-ink-2 border-line',
  gold: 'bg-gold-soft text-gold-ink border-gold/20',
  ok: 'bg-ok-soft text-ok border-ok/20',
  bad: 'bg-bad-soft text-bad border-bad/20',
  info: 'bg-info-soft text-info border-info/20',
  warn: 'bg-warn-soft text-warn border-warn/20',
  ai: 'bg-ai-soft text-ai border-ai/20',
};
export function Badge({ tone = 'neutral', children, className, dot }: { tone?: Tone; children: ReactNode; className?: string; dot?: boolean }) {
  return (
    <span className={cn('inline-flex items-center gap-1.5 rounded-full border px-2 py-0.5 text-[11px] font-semibold whitespace-nowrap', tones[tone], className)}>
      {dot && <span className="size-1.5 rounded-full bg-current" />}
      {children}
    </span>
  );
}

/** A slim black title bar on every page. It is dark in both themes, so its actions get the dark tokens. */
export function PageHeader({ title, subtitle, actions, children }: { title: ReactNode; subtitle?: ReactNode; actions?: ReactNode; children?: ReactNode }) {
  return (
    <section className="mb-4 flex flex-wrap items-center justify-between gap-x-4 gap-y-3 rounded-2xl bg-navy px-4 py-3 text-white sm:px-6 sm:py-4 dark:bg-surface-2">
      <div className="min-w-0 flex-1 basis-36">
        <h1 className="text-xl font-bold tracking-tight text-white sm:text-2xl">{title}</h1>
        {subtitle && <p className="mt-0.5 text-[13px] text-white/70">{subtitle}</p>}
        {children}
      </div>
      {actions && <div className="dark flex flex-wrap items-center justify-end gap-2 text-ink">{actions}</div>}
    </section>
  );
}

/** The dashboard's big banner: its title under a draggable liquid-glass tile. */
export function HeroHeader({ title, actions }: { title: ReactNode; actions?: ReactNode }) {
  const ref = useRef<HTMLElement>(null);
  useHeroGlass(ref, 'dome', title);
  return (
    <section ref={ref} className="page-hero mb-5 flex flex-wrap items-end justify-between gap-x-6 gap-y-4 overflow-hidden rounded-[28px] px-5 pt-12 pb-5 sm:px-9 sm:pt-16 sm:pb-8">
      <div className="min-w-0 flex-1 basis-full sm:basis-[55%]"><h1 data-glass-layer className="hero-title">{title}</h1></div>
      {actions && <div className="dark flex shrink-0 flex-wrap items-center justify-end gap-2 text-ink">{actions}</div>}
    </section>
  );
}

export function EmptyState({ icon: Icon, title, description, action, className }: { icon?: LucideIcon; title: ReactNode; description?: ReactNode; action?: ReactNode; className?: string }) {
  return (
    <div className={cn('flex flex-col items-center justify-center gap-2 px-6 py-14 text-center', className)}>
      {Icon && <span className="mb-1 grid size-12 place-items-center rounded-2xl bg-surface-2 text-muted"><Icon className="size-6" /></span>}
      <p className="text-[15px] font-semibold text-ink">{title}</p>
      {description && <p className="max-w-sm text-sm text-muted">{description}</p>}
      {action && <div className="mt-3">{action}</div>}
    </div>
  );
}

export function Skeleton({ className }: { className?: string }) { return <div className={cn('skeleton h-4', className)} />; }

/** A stat is a number: label, figure, context. Only `bad` colours the figure; `icon` is accepted but not drawn. */
export function StatCard({ label, value, sub, tone, loading, onClick }: { label: ReactNode; value: ReactNode; sub?: ReactNode; icon?: LucideIcon; tone?: 'gold' | 'ok' | 'bad' | 'info' | 'ai'; loading?: boolean; onClick?(): void }) {
  return (
    <Card onClick={onClick} className={cn('h-full min-w-0 p-4 transition-colors group-hover/stat:bg-surface-2 sm:p-5', onClick && 'cursor-pointer hover:bg-surface-2')}>
      <p className="truncate text-xs text-muted">{label}</p>
      {loading ? <Skeleton className="mt-2 h-8 w-24" /> : <p className={cn('mt-1 truncate text-2xl font-medium text-ink tabular sm:text-[28px]', tone === 'bad' && 'text-bad')}>{value}</p>}
      {sub && <p className="mt-1 truncate text-xs text-muted">{sub}</p>}
    </Card>
  );
}

export function Segmented<T extends string>({ value, onChange, options, className }: { value: T; onChange: (v: T) => void; options: { value: NoInfer<T>; label: ReactNode }[]; className?: string }) {
  return (
    <div className={cn('inline-flex rounded-xl border border-line bg-surface-2 p-1', className)}>
      {options.map((o) => (
        <button key={o.value} type="button" onClick={() => onChange(o.value)}
          className={cn('rounded-lg px-3 py-1.5 text-[13px] font-semibold transition', value === o.value ? 'bg-surface text-ink shadow-soft' : 'text-muted hover:text-ink')}>
          {o.label}
        </button>
      ))}
    </div>
  );
}

export function Toolbar({ children, className }: { children: ReactNode; className?: string }) {
  return <Card className={cn('mb-4 flex flex-col gap-2 p-3 sm:flex-row sm:flex-wrap sm:items-center', className)}>{children}</Card>;
}

/** Responsive table: on phones each row becomes a card, with the column names as labels (.table-cards in index.css). */
export function Table({ head, children, className }: { head: ReactNode[]; children: ReactNode; className?: string }) {
  const labels = Object.fromEntries(head.map((h, i) => [`--h${i + 1}`, JSON.stringify(typeof h === 'string' ? h : '')])) as React.CSSProperties;
  return (
    <div className={cn('table-cards overflow-x-auto', className)} style={labels}>
      <table className="w-full text-sm md:min-w-[640px]">
        <thead>
          <tr className="border-b border-line bg-surface-2/60 text-start">
            {head.map((h, i) => <th key={i} className="px-4 py-2.5 text-start text-xs font-medium whitespace-nowrap text-muted">{h}</th>)}
          </tr>
        </thead>
        <tbody className="divide-y divide-line">{children}</tbody>
      </table>
    </div>
  );
}
export function Td({ children, className, ...p }: React.TdHTMLAttributes<HTMLTableCellElement>) {
  return <td className={cn('px-4 py-3 align-middle', className)} {...p}>{children}</td>;
}
