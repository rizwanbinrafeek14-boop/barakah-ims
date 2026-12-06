import { useMemo, useState } from 'react';
import { History } from 'lucide-react';
import { Badge, Button, Card, EmptyState, FilterPanel, PageHeader, SearchInput, Select, Skeleton, Table, Td } from '@/components/ui';
import { SetupNotice } from '@/components/shared';
import { useActivity } from '@/data/queries';
import { COMPANY_NAMES } from '@/domain/companies';
import type { CompanyCode } from '@/domain/types';
import { fmtDateTime, relTime } from '@/lib/utils';

const LABELS: Record<string, [string, 'neutral' | 'ok' | 'bad' | 'info' | 'gold' | 'warn' | 'ai']> = {
  login: ['Login', 'neutral'], product_add: ['Product added', 'ok'], product_edit: ['Product edited', 'info'], product_delete: ['Product deleted', 'bad'],
  product_import: ['Import', 'ok'], stock_transfer: ['Transfer', 'gold'], quotation_create: ['Quotation', 'info'], quotation_edit: ['Quotation edited', 'info'],
  quotation_accept: ['Quote accepted', 'ok'], quotation_rejected: ['Quote rejected', 'bad'], quotation_sent: ['Quote sent', 'info'], quotation_cancelled: ['Quote cancelled', 'warn'],
  quotation_delete: ['Quote deleted', 'bad'], po_create: ['PO created', 'gold'], po_edit: ['PO edited', 'gold'], po_receive: ['PO received', 'ok'], po_delete: ['PO deleted', 'bad'],
  customer_save: ['Customer', 'info'], supplier_save: ['Supplier', 'info'], photo_assign: ['Photos', 'ai'], user_create: ['User added', 'ok'], user_update: ['User changed', 'warn'], settings: ['Settings', 'warn'],
  pdf_tools: ['PDF Tools', 'info'],
};

export default function ActivityLog() {
  const [limit, setLimit] = useState(200);
  const { data = [], isLoading, error, refetch, isFetching } = useActivity(limit);
  const [q, setQ] = useState('');
  const [type, setType] = useState('');
  const [user, setUser] = useState('');
  const users = useMemo(() => [...new Set(data.map((a) => a.user_name).filter(Boolean) as string[])].sort(), [data]);
  const types = useMemo(() => [...new Set(data.map((a) => a.type))].sort(), [data]);
  const list = data.filter((a) => (!type || a.type === type) && (!user || a.user_name === user) && (!q || `${a.details || ''} ${a.user_name || ''} ${a.ref_id || ''}`.toLowerCase().includes(q.toLowerCase())));
  return (
    <div>
      <PageHeader title="Activity log" subtitle="Who did what, and when" actions={<Button variant="ghost" loading={isFetching} onClick={() => refetch()}>Refresh</Button>} />
      {error ? <Card><SetupNotice error={error} feature="Activity log" /></Card> : (
        <>
          <FilterPanel active={[type, user].filter(Boolean).length} search={<SearchInput value={q} onChange={setQ} placeholder="Search details…" />}>
            <Select value={type} onChange={(e) => setType(e.target.value)} className="lg:w-44"><option value="">All actions</option>{types.map((t) => <option key={t} value={t}>{LABELS[t]?.[0] || t}</option>)}</Select>
            <Select value={user} onChange={(e) => setUser(e.target.value)} className="lg:w-44"><option value="">All users</option>{users.map((u) => <option key={u}>{u}</option>)}</Select>
          </FilterPanel>
          <Card className="overflow-hidden">
            {isLoading ? <div className="grid gap-3 p-4">{Array.from({ length: 8 }).map((_, i) => <Skeleton key={i} className="h-10" />)}</div>
              : list.length === 0 ? <EmptyState icon={History} title="No activity" />
              : (
                <Table head={['When', 'User', 'Action', 'Details', 'Company']}>
                  {list.map((a) => {
                    const [label, tone] = LABELS[a.type] || [a.type, 'neutral'];
                    return (
                      <tr key={a.id}>
                        <Td className="text-xs whitespace-nowrap text-muted" title={fmtDateTime(a.created_at)}>{relTime(a.created_at)}</Td>
                        <Td><p className="text-[13px] font-semibold text-ink">{a.user_name || '—'}</p><p className="text-[11px] text-muted capitalize">{a.user_role}</p></Td>
                        <Td><Badge tone={tone}>{label}</Badge></Td>
                        <Td className="max-w-[420px] text-[13px] text-ink-2">{a.details}</Td>
                        <Td className="text-xs text-muted">{a.company ? COMPANY_NAMES[a.company as CompanyCode] || a.company : '—'}</Td>
                      </tr>
                    );
                  })}
                </Table>
              )}
            {data.length >= limit && <div className="border-t border-line p-3 text-center"><Button size="sm" onClick={() => setLimit((l) => l + 300)}>Load older</Button></div>}
          </Card>
        </>
      )}
    </div>
  );
}
