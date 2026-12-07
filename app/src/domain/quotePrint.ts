/** Helpers for the printed quotation. */

const ONES = ['', 'ONE', 'TWO', 'THREE', 'FOUR', 'FIVE', 'SIX', 'SEVEN', 'EIGHT', 'NINE', 'TEN', 'ELEVEN', 'TWELVE', 'THIRTEEN', 'FOURTEEN', 'FIFTEEN', 'SIXTEEN', 'SEVENTEEN', 'EIGHTEEN', 'NINETEEN'];
const TENS = ['', '', 'TWENTY', 'THIRTY', 'FORTY', 'FIFTY', 'SIXTY', 'SEVENTY', 'EIGHTY', 'NINETY'];
const SCALES = ['', 'THOUSAND', 'MILLION', 'BILLION'];

function below1000(n: number): string {
  const h = Math.floor(n / 100), r = n % 100;
  const rest = r < 20 ? ONES[r] : TENS[Math.floor(r / 10)] + (r % 10 ? `-${ONES[r % 10]}` : '');
  return [h ? `${ONES[h]} HUNDRED` : '', rest].filter(Boolean).join(' ');
}

/** 36248.07 → "THIRTY-SIX THOUSAND TWO HUNDRED FORTY-EIGHT AND 07 / 100 SAR ONLY" */
export function amountInWords(amount: number): string {
  const cents = Math.round(Math.abs(amount) * 100);
  let whole = Math.floor(cents / 100);
  const frac = String(cents % 100).padStart(2, '0');
  const parts: string[] = [];
  for (let i = 0; whole > 0 && i < SCALES.length; i++, whole = Math.floor(whole / 1000)) {
    const chunk = whole % 1000;
    if (chunk) parts.unshift([below1000(chunk), SCALES[i]].filter(Boolean).join(' '));
  }
  return `${parts.join(' ') || 'ZERO'} AND ${frac} / 100 SAR ONLY`;
}

/** Pull "Validity: …", "Delivery time: …" and "Payment: …" out of the notes; whatever is left is remarks. */
export function parseTerms(notes: string | null | undefined): { validity: string; delivery: string; payment: string; remarks: string } {
  let rest = notes || '';
  const take = (re: RegExp) => {
    const m = rest.match(re);
    if (!m) return '';
    rest = rest.replace(m[0], ' ');
    return m[1].trim();
  };
  const validity = take(/validity\s*:\s*([^.\n]+)\.?/i);
  const delivery = take(/delivery(?:\s*time)?\s*:\s*([^.\n]+)\.?/i);
  const payment = take(/payment(?:\s*terms)?\s*:\s*([^\n]+?)(?:\.(?=\s|$)|\n|$)/i);
  return { validity, delivery, payment, remarks: rest.replace(/[ \t]+/g, ' ').replace(/\s*\n\s*/g, '\n').trim() };
}

/** The editor stores contact as "Name · phone"; split it for the Attention lines. */
export function splitContact(contact: string | null | undefined): { name: string; phone: string } {
  const [name = '', ...rest] = (contact || '').split(' · ');
  return { name: name.trim(), phone: rest.join(' · ').trim() };
}
