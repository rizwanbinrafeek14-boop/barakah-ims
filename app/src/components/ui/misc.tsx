import type { ReactNode } from 'react';
import { cn } from '@/lib/utils';
import type { LucideIcon } from 'lucide-react';

export function Card({ className, children, ...p }: React.HTMLAttributes<HTMLDivElement>) {
  return <div className={cn('min-w-0 rounded-2xl border border-line bg-surface shadow-card', className)} {...p}>{children}</div>;
}
export function CardHeader({ title, subtitle, action, icon: Icon, className }: { title: ReactNode; subtitle?: ReactNode; action?: ReactNode; icon?: LucideIcon; className?: string }) {
  return (
    <div className={cn('flex items-center gap-3 border-b border-line px-5 py-4', className)}>
      {Icon && <span className="grid size-8 place-items-center rounded-lg bg-gold-soft text-gold-ink"><Icon className="size-4" /></span>}
      <div className="min-w-0 flex-1">
        <h3 className="truncate text-[15px] font-bold text-ink">{title}</h3>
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

export function PageHeader({ title, subtitle, actions, children }: { title: ReactNode; subtitle?: ReactNode; actions?: ReactNode; children?: ReactNode }) {
  return (
    <div className="mb-5 flex flex-wrap items-end justify-between gap-3">
      <div className="min-w-0 flex-1 basis-[55%]">
        <h1 className="text-[22px] font-extrabold tracking-tight text-ink sm:text-2xl">{title}</h1>
        {subtitle && <p className="mt-0.5 text-sm text-muted">{subtitle}</p>}
        {children}
      </div>
      {actions && <div className="flex shrink-0 flex-wrap items-center justify-end gap-2">{actions}</div>}
    </div>
  );
}

export function EmptyState({ icon: Icon, title, description, action, className }: { icon?: LucideIcon; title: ReactNode; description?: ReactNode; action?: ReactNode; className?: string }) {
  return (
    <div className={cn('flex flex-col items-center justify-center gap-2 px-6 py-14 text-center', className)}>
      {Icon && <span className="mb-1 grid size-12 place-items-center rounded-2xl bg-surface-2 text-muted"><Icon className="size-6" /></span>}
      <p className="text-[15px] font-bold text-ink">{title}</p>
      {description && <p className="max-w-sm text-sm text-muted">{description}</p>}
      {action && <div className="mt-3">{action}</div>}
    </div>
  );
}

export function Skeleton({ className }: { className?: string }) { return <div className={cn('skeleton h-4', className)} />; }

export function StatCard({ label, value, sub, icon: Icon, tone = 'gold', loading, onClick }: { label: ReactNode; value: ReactNode; sub?: ReactNode; icon: LucideIcon; tone?: 'gold' | 'ok' | 'bad' | 'info' | 'ai'; loading?: boolean; onClick?(): void }) {
  const ring: Record<string, string> = { gold: 'bg-gold-soft text-gold-ink', ok: 'bg-ok-soft text-ok', bad: 'bg-bad-soft text-bad', info: 'bg-info-soft text-info', ai: 'bg-ai-soft text-ai' };
  return (
    <Card onClick={onClick} className={cn('min-w-0 p-4 sm:p-5 animate-fade-up', onClick && 'cursor-pointer transition hover:-translate-y-0.5 hover:shadow-pop/40')}>
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="text-[12px] font-semibold tracking-wide text-muted uppercase">{label}</p>
          {loading ? <Skeleton className="mt-2 h-8 w-24" /> : <p className="mt-1 truncate text-xl font-extrabold tracking-tight text-ink tabular sm:text-[28px]">{value}</p>}
          {sub && <p className="mt-1 truncate text-xs text-muted">{sub}</p>}
        </div>
        <span className={cn('hidden size-10 shrink-0 place-items-center rounded-xl min-[400px]:grid', ring[tone])}><Icon className="size-5" /></span>
      </div>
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

/** Simple responsive table wrapper. */
export function Table({ head, children, className }: { head: ReactNode[]; children: ReactNode; className?: string }) {
  return (
    <div className={cn('overflow-x-auto', className)}>
      <table className="w-full min-w-[640px] text-sm">
        <thead>
          <tr className="border-b border-line bg-surface-2/60 text-start">
            {head.map((h, i) => <th key={i} className="px-4 py-2.5 text-start text-[11px] font-bold tracking-wider whitespace-nowrap text-muted uppercase">{h}</th>)}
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
