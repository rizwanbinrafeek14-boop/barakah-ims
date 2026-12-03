/**
 * ZATCA (Saudi e-invoicing) Phase 1 QR code for simplified tax invoices:
 * Base64 of TLV fields — 1 seller name, 2 VAT number, 3 timestamp (ISO 8601), 4 total incl. VAT, 5 VAT total.
 * Lengths are UTF-8 byte counts, so Arabic seller names work.
 * Note: Phase 2 ("integration") additionally needs cryptographic stamping via the Fatoora portal.
 */
export function zatcaTLV(f: { seller: string; vatNumber: string; timestamp: string; total: number; vat: number }): string {
  const enc = new TextEncoder();
  const fields = [f.seller, f.vatNumber, f.timestamp, f.total.toFixed(2), f.vat.toFixed(2)];
  const bytes: number[] = [];
  fields.forEach((v, i) => {
    const b = enc.encode(v);
    if (b.length > 255) throw new Error(`ZATCA field ${i + 1} is too long`);
    bytes.push(i + 1, b.length, ...b);
  });
  let bin = '';
  bytes.forEach((x) => { bin += String.fromCharCode(x); });
  return btoa(bin);
}
