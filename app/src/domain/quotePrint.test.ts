import { describe, expect, it } from 'vitest';
import { amountInWords, parseTerms, splitContact } from './quotePrint';

describe('quotation print helpers', () => {
  it('writes amounts in words like the reference quotation', () => {
    expect(amountInWords(36248.07)).toBe('THIRTY-SIX THOUSAND TWO HUNDRED FORTY-EIGHT AND 07 / 100 SAR ONLY');
    expect(amountInWords(0)).toBe('ZERO AND 00 / 100 SAR ONLY');
    expect(amountInWords(1000000.5)).toBe('ONE MILLION AND 50 / 100 SAR ONLY');
    expect(amountInWords(115)).toBe('ONE HUNDRED FIFTEEN AND 00 / 100 SAR ONLY');
  });

  it('reads terms out of the notes and keeps the rest as remarks', () => {
    expect(parseTerms('Validity: 30 days. Payment: as agreed. Prices in SAR.')).toEqual({ validity: '30 days', delivery: '', payment: 'as agreed', remarks: 'Prices in SAR.' });
    expect(parseTerms('Validity: 15 DAYS\nDelivery time: 7 DAYS\nPayment terms: 50% ADV / 50% ON DELIVERY')).toEqual({ validity: '15 DAYS', delivery: '7 DAYS', payment: '50% ADV / 50% ON DELIVERY', remarks: '' });
    expect(parseTerms(null).remarks).toBe('');
  });

  it('splits "Name · phone" contacts', () => {
    expect(splitContact('Eng. Ahmed · +966 55 123 4567')).toEqual({ name: 'Eng. Ahmed', phone: '+966 55 123 4567' });
    expect(splitContact('Eng. Ahmed')).toEqual({ name: 'Eng. Ahmed', phone: '' });
  });
});
