import type { QuotationStatus } from './types';

export const QUOTATION_STATUSES: QuotationStatus[] = ['draft', 'sent', 'accepted', 'rejected', 'cancelled'];

/** Old mobile app wrote "approved"; desktop wrote "accepted". Read both, rewrite nothing. */
export function normalizeQuotStatus(s: string | null | undefined): QuotationStatus {
  const v = (s || 'draft').toLowerCase();
  if (v === 'approved') return 'accepted';
  return (QUOTATION_STATUSES as string[]).includes(v) ? (v as QuotationStatus) : 'draft';
}
