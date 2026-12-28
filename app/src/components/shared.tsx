import { Link } from 'react-router-dom';
import { DatabaseZap } from 'lucide-react';
import { NotSetUpError } from '@/data/queries';
import { Package } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { Badge } from '@/components/ui';
import { ProductArt } from '@/components/ProductArt';
import type { Product } from '@/domain/types';
import { isCritical, isLowStock } from '@/domain/stock';
import { normalizeQuotStatus } from '@/domain/status';
import { cn } from '@/lib/utils';
import type { CompanyCode } from '@/domain/types';
import { COMPANY_COLORS, COMPANY_NAMES } from '@/domain/companies';

export function StockBadge({ p, threshold }: { p: Product; threshold: number }) {
  const { t } = useTranslation();
  if (isLowStock(p, threshold)) return <Badge tone="bad" dot>{t('status.low')}</Badge>;
  if (isCritical(p)) return <Badge tone="warn" dot>{t('status.critical')}</Badge>;
  return <Badge tone="ok" dot>{t('status.ok')}</Badge>;
}

/** The product's photo; until it has one, a drawing of its type (when `p` is given). */
export function ProductThumb({ url, p, className }: { url: string | null | undefined; p?: Pick<Product, 'name' | 'sub_type' | 'material'>; className?: string }) {
  return (
    <span className={cn('grid size-10 shrink-0 place-items-center overflow-hidden rounded-lg border border-line bg-surface-2', className)}>
      {url ? <img src={url} alt="" loading="lazy" className="size-full object-cover" /> : p ? <ProductArt p={p} className="size-[88%]" /> : <Package className="size-4 text-muted" />}
    </span>
  );
}

export function CompanyTag({ co, short }: { co: CompanyCode | string; short?: boolean }) {
  const c = co as CompanyCode;
  return (
    <span className="inline-flex items-center gap-1.5 text-[12px] font-semibold text-ink-2 whitespace-nowrap">
      <span className="size-2 rounded-full" style={{ background: COMPANY_COLORS[c] || '#94a3b8' }} />
      {short ? String(co).toUpperCase() : COMPANY_NAMES[c] || co}
    </span>
  );
}

const QTONE = { draft: 'neutral', sent: 'info', accepted: 'ok', rejected: 'bad', cancelled: 'warn' } as const;
export function QuotStatusBadge({ status }: { status: string }) {
  const { t } = useTranslation();
  const s = normalizeQuotStatus(status);
  return <Badge tone={QTONE[s]}>{t(`status.${s}`)}</Badge>;
}
const PTONE = { pending: 'warn', partial: 'info', received: 'ok', cancelled: 'bad' } as const;
export function PoStatusBadge({ status }: { status: string }) {
  const { t } = useTranslation();
  const s = (status in PTONE ? status : 'pending') as keyof typeof PTONE;
  return <Badge tone={PTONE[s]}>{t(`status.${s}`)}</Badge>;
}

export function QtyCell({ n, low }: { n: number; low?: boolean }) {
  return <span className={cn('font-semibold tabular', n === 0 ? 'text-muted' : low ? 'text-bad' : 'text-ink')}>{n.toLocaleString()}</span>;
}


/** Shown when a table from a migration hasn't been created yet. */
export function SetupNotice({ error, feature }: { error: unknown; feature: string }) {
  const notSetUp = error instanceof NotSetUpError;
  return (
    <div className="flex flex-col items-center gap-3 px-6 py-14 text-center">
      <span className="grid size-12 place-items-center rounded-2xl bg-warn-soft text-warn"><DatabaseZap className="size-6" /></span>
      <p className="text-[15px] font-semibold text-ink">{notSetUp ? `${feature} needs a one-time database update` : `Could not load ${feature.toLowerCase()}`}</p>
      <p className="max-w-md text-sm text-muted">{notSetUp ? 'An admin opens Settings → Database setup, copies the SQL and runs it in Supabase. It only adds tables and columns — existing data is never touched.' : String((error as Error)?.message || error)}</p>
      {notSetUp && <Link to="/settings?tab=database" className="mt-1 inline-flex h-9 items-center rounded-xl bg-gold px-4 text-sm font-semibold text-white dark:text-navy">Open database setup</Link>}
    </div>
  );
}
