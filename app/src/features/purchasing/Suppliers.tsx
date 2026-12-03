import { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { ChevronRight, Lock, Phone, Plus, Truck } from 'lucide-react';
import { Badge, Button, Card, EmptyState, PageHeader, SearchInput, Skeleton, Table, Td } from '@/components/ui';
import { SetupNotice } from '@/components/shared';
import { usePurchaseOrders, useSupplierProducts, useSuppliers } from '@/data/queries';
import { formatSAR } from '@/domain/money';
import { fmtDate } from '@/lib/utils';
import { SupplierForm } from './SupplierForm';
import { poTotal } from './PurchaseOrders';

export default function Suppliers() {
  const { data: suppliers = [], isLoading, error } = useSuppliers();
  const { data: sp = [] } = useSupplierProducts(!error);
  const { data: pos = [] } = usePurchaseOrders();
  const [q, setQ] = useState('');
  const [adding, setAdding] = useState(false);
  const stats = useMemo(() => new Map(suppliers.map((s) => {
    const mine = pos.filter((p) => p.supplier_id === s.id || (!p.supplier_id && (p.supplier || '').trim().toLowerCase() === s.name.trim().toLowerCase()));
    return [s.id, { items: sp.filter((x) => x.supplier_id === s.id).length, pos: mine.length, spend: mine.filter((p) => p.status !== 'cancelled').reduce((a, p) => a + poTotal(p), 0), last: mine[0]?.created_at || null }];
  })), [suppliers, sp, pos]);
  const list = suppliers.filter((s) => !q || `${s.name} ${s.contact_person || ''} ${s.phone || ''}`.toLowerCase().includes(q.toLowerCase()));

  return (
    <div>
      <PageHeader title="Suppliers" subtitle={<span className="inline-flex items-center gap-1.5"><Lock className="size-3.5" />Admin only · who sells what, and at what price</span>}
        actions={!error && <Button variant="primary" onClick={() => setAdding(true)}><Plus />Add supplier</Button>} />
      {error ? <Card><SetupNotice error={error} feature="Suppliers" /></Card> : (
        <>
          <SearchInput value={q} onChange={setQ} placeholder="Search suppliers…" className="mb-4 max-w-lg" />
          <Card className="overflow-hidden">
            {isLoading ? <div className="grid gap-3 p-4">{Array.from({ length: 5 }).map((_, i) => <Skeleton key={i} className="h-12" />)}</div>
              : list.length === 0 ? <EmptyState icon={Truck} title={suppliers.length ? 'No matches' : 'No suppliers yet'} description="Add suppliers and the products they sell. Receiving a PO keeps their prices up to date." action={!suppliers.length ? <Button variant="primary" onClick={() => setAdding(true)}><Plus />Add supplier</Button> : undefined} />
              : (
                <Table head={['Supplier', 'Contact', 'Products', 'POs', 'Total ordered', 'Last order', '']}>
                  {list.map((s) => {
                    const st = stats.get(s.id)!;
                    return (
                      <tr key={s.id} className="hover:bg-surface-2/60">
                        <Td><Link to={`/suppliers/${s.id}`} className="font-semibold text-ink hover:text-gold">{s.name}</Link>{s.payment_terms && <p className="text-xs text-muted">{s.payment_terms}</p>}</Td>
                        <Td className="text-[13px]">{s.contact_person && <p>{s.contact_person}</p>}{s.phone && <a href={`tel:${s.phone}`} className="flex items-center gap-1 text-muted hover:text-gold"><Phone className="size-3" />{s.phone}</a>}</Td>
                        <Td><Badge tone={st.items ? 'gold' : 'neutral'}>{st.items} items</Badge></Td>
                        <Td className="tabular">{st.pos}</Td>
                        <Td className="font-semibold tabular">{st.spend ? formatSAR(st.spend, { compact: true }) : '—'}</Td>
                        <Td className="text-xs text-muted">{st.last ? fmtDate(st.last) : '—'}</Td>
                        <Td className="text-end"><Link to={`/suppliers/${s.id}`} className="inline-flex items-center gap-1 text-[13px] font-semibold text-gold">Open<ChevronRight className="size-4 rtl:rotate-180" /></Link></Td>
                      </tr>
                    );
                  })}
                </Table>
              )}
          </Card>
        </>
      )}
      <SupplierForm open={adding} onClose={() => setAdding(false)} />
    </div>
  );
}
