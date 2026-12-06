import { sb } from '@/lib/supabase';

/**
 * Collision-free running number from the next_doc_no() database function (migration 004),
 * e.g. QT-BV-2026-0001. Falls back to the v1 timestamp format if the function isn't installed.
 */
export async function nextDocNo(kind: 'QT' | 'PO' | 'INV' | 'ENQ' | 'RFQ', company: string): Promise<string> {
  const prefix = `${kind}-${company.toUpperCase()}-${new Date().getFullYear()}`;
  try {
    const { data, error } = await sb.rpc('next_doc_no', { p_prefix: prefix });
    if (!error && typeof data === 'string' && data) return data;
  } catch { /* fall through */ }
  return `${kind}-${company.toUpperCase()}-${Date.now().toString().slice(-6)}`;
}
