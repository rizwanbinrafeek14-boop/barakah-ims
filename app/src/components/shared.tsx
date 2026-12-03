import { Package } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { Badge } from '@/components/ui';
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

export function ProductThumb({ url, className }: { url: string | null | undefined; className?: string }) {
  return (
    <span className={cn('grid size-10 shrink-0 place-items-center overflow-hidden rounded-lg border border-line bg-surface-2', className)}>
      {url ? <img src={url} alt="" loading="lazy" className="size-full object-cover" /> : <Package className="size-4 text-muted" />}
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
