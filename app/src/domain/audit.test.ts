import { describe, expect, it } from 'vitest';
import { round2, savedVatRate } from './money';
import { waNumber, whatsappText } from '@/features/quotations/whatsapp';
import { backupRow } from '@/features/admin/Settings';
import { dayISO, toCSV } from '@/lib/utils';
import type { Quotation } from './types';

describe('fixes from the code audit', () => {
  it('rounds halves up, like a person would', () => {
    expect([round2(10.075), round2(1.005), round2(2.675), round2(0), round2(-5.5), round2(1234567.895)]).toEqual([10.08, 1.01, 2.68, 0, -5.5, 1234567.9]);
  });
  it('keeps an old quotation at the VAT rate it was made with', () => {
    expect(savedVatRate({ subtotal: 100, vat: 15 }, 15)).toBe(15);
    expect(savedVatRate({ subtotal: 100, vat: 5 }, 15)).toBe(5);
    expect(savedVatRate({ subtotal: 0.07, vat: 0.01 }, 15)).toBe(15); // rounding, not another rate
    expect(savedVatRate({ subtotal: null, vat: null }, 15)).toBe(15);
  });
  it('gives WhatsApp the international number', () => {
    expect(['050 123 4567', '+966 50 123 4567', '00966501234567', '501234567', '013-894-1999', '0501234567 / 0559999999', '+971 50 123 4567', null].map(waNumber))
      .toEqual(['966501234567', '966501234567', '966501234567', '966501234567', '966138941999', '966501234567', '971501234567', '']);
  });
  it('sends quotation lines in order, with the terms', () => {
    const q = { quot_no: 'QT-1', company: 'bv', client: 'X', created_at: '2026-01-01T00:00:00Z', payment_terms: 'Net 30', quotation_lines: [{ custom_desc: 'second', qty: 1, unit_price: 1, sort_order: 1 }, { custom_desc: 'first', qty: 1, unit_price: 1, sort_order: 0 }] } as unknown as Quotation;
    const t = whatsappText(q, new Map(), 15);
    expect(t.indexOf('1. first')).toBeGreaterThan(0);
    expect(t).toContain('2. second');
    expect(t).toContain('Payment terms: Net 30');
  });
  it('splits a backup value too long for one Excel cell and loses nothing', () => {
    const long = 'x'.repeat(70_000);
    const r = backupRow({ id: 1, lines: long });
    expect(Object.keys(r)).toEqual(['id', 'lines', 'lines (2)', 'lines (3)']);
    expect(String(r.lines) + r['lines (2)'] + r['lines (3)']).toBe(long);
  });
  it('never lets a CSV cell run as a formula, and leaves numbers alone', () => {
    expect(toCSV([['=1+1', '-5', '+966 5', '@x', -3.5]])).toContain("'=1+1");
    expect(toCSV([[-3.5, '-5']])).not.toContain("'");
    expect(dayISO('2026-03-05')).toBe('2026-03-05');
  });
});
