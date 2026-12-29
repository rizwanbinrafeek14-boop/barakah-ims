import { traits, productTraits, type ProductLike } from './photoMatch';
import { detectColumns } from './importGuess';

export interface EnquiryItem { desc: string; qty: number; unit: string }

const UNIT_MAP: [RegExp, string][] = [
  [/^(pcs?|pieces?|nos?\.?|each|ea|units?)$/i, 'PCS'], [/^(mtrs?|meters?|metres?|m)$/i, 'MTR'], [/^kgs?$/i, 'KG'],
  [/^sets?$/i, 'SET'], [/^(box|boxes)$/i, 'BOX'], [/^rolls?$/i, 'ROLL'], [/^lengths?$/i, 'LENGTH'],
];
export function normUnit(u: unknown): string {
  const s = String(u ?? '').trim();
  return UNIT_MAP.find(([re]) => re.test(s))?.[1] ?? (s ? s.toUpperCase() : 'PCS');
}

const UNIT_WORDS = 'pcs?|pieces?|nos?\\.?|each|ea|sets?|mtrs?|meters?|metres?|kgs?|lengths?|rolls?|box(?:es)?|m';

/** Split one free-text enquiry line ("2\" ball valve SS 316 - 10 pcs") into description, qty and unit. */
export function parseLine(raw: string): EnquiryItem | null {
  let s = raw.replace(/[|\t]+/g, ' ').replace(/\s+/g, ' ').trim();
  s = s.replace(/^\(?\d{1,3}\s*[.)\-:]\s+/, '').replace(/^\d{1,3}\s+(?=[A-Za-z])/, ''); // serial number
  if (s.length < 3 || !/[A-Za-z]{2}/.test(s)) return null;
  let qty = 0, unit = 'PCS';
  const tryRe = (re: RegExp, qi: number, ui?: number) => {
    const m = s.match(re); if (!m) return false;
    qty = parseFloat(m[qi].replace(/,/g, '')); if (ui) unit = normUnit(m[ui]);
    s = (s.slice(0, m.index) + ' ' + s.slice((m.index ?? 0) + m[0].length)).replace(/\s+/g, ' ').replace(/[-–:,x×\s]+$/i, '').trim();
    return qty > 0;
  };
  void (tryRe(new RegExp(`(?:qty|quantity)\\s*[:=\\-]?\\s*(\\d+(?:[.,]\\d+)?)\\s*(${UNIT_WORDS})?\\b`, 'i'), 1, 2)
    || tryRe(new RegExp(`(?<![\\d/."'x×-])(\\d{1,6}(?:\\.\\d+)?)\\s*(${UNIT_WORDS})\\b(?!\\s*\\.?\\d)`, 'i'), 1, 2)
    || tryRe(/(?:[-–:]|\s[x×]\s?)\s*(\d{1,5})\s*$/i, 1)
    || tryRe(/\s(\d{1,5})\s*$/, 1));
  if (!qty) qty = 1;
  if (s.length < 3) return null;
  return { desc: s, qty, unit };
}

/** Lines of OCR text → items. Skips headings and totals. */
export function parseText(text: string): EnquiryItem[] {
  return text.split(/\r?\n/).map((l) => l.trim()).filter((l) => l && !/^(sr\.?|s\.?no|item|description|qty|unit|total|sub ?total|vat|page|date|ref|rfq|enquiry|inquiry|dear|regards|thank)\b/i.test(l))
    .map(parseLine).filter((x): x is EnquiryItem => !!x);
}

/** Spreadsheet rows (array of arrays) → items. Uses header detection, else falls back to text parsing per row. */
export function parseRows(rows: unknown[][]): EnquiryItem[] {
  const det = detectColumns(rows);
  const out: EnquiryItem[] = [];
  if (det) {
    const c = det.cols;
    for (const r of rows.slice(det.headerRow + 1)) {
      const desc = String(r[c.name!] ?? '').trim();
      if (desc.length < 3 || /^(total|sub ?total|vat|grand)/i.test(desc)) continue;
      const qn = c.qty === undefined ? NaN : parseFloat(String(r[c.qty] ?? '').replace(/,/g, ''));
      const extra = [c.size !== undefined ? r[c.size] : '', c.material !== undefined ? r[c.material] : '', c.grade !== undefined ? r[c.grade] : ''].map((v) => String(v ?? '').trim()).filter(Boolean).join(' ');
      out.push({ desc: [desc, extra].filter(Boolean).join(' ').trim(), qty: Number.isFinite(qn) && qn > 0 ? qn : 1, unit: c.unit === undefined ? 'PCS' : normUnit(r[c.unit]) });
    }
    return out;
  }
  for (const r of rows) {
    const cells = r.map((v) => String(v ?? '').trim()).filter(Boolean);
    const desc = cells.filter((x) => /[A-Za-z]{3}/.test(x)).sort((a, b) => b.length - a.length)[0];
    if (!desc || /^(total|sub ?total|vat)/i.test(desc)) continue;
    const num = cells.find((x) => /^\d+(\.\d+)?$/.test(x) && x !== desc);
    const unit = cells.find((x) => UNIT_MAP.some(([re]) => re.test(x)));
    const p = parseLine(desc);
    if (p) out.push({ desc: p.desc, qty: num ? parseFloat(num) : p.qty, unit: unit ? normUnit(unit) : p.unit });
  }
  return out;
}

const STOP = new Set(['the', 'and', 'for', 'with', 'steel', 'type', 'pcs', 'nos', 'size', 'class', 'sch', 'astm', 'item']);
const words = (s: string) => s.toLowerCase().split(/[^a-z0-9]+/).filter((w) => w.length > 1 && !STOP.has(w));
/** Normalise sizes: 2", 2 inch, 2in → 2in ; DN50/50 NB → dn50 ; 1/2" → 1/2in. */
export function sizes(s: string): Set<string> {
  const t = s.toLowerCase().replace(/[“”″]/g, '"').replace(/''/g, '"');
  const out = new Set<string>();
  for (const m of t.matchAll(/(\d+(?:[./]\d+)?(?:\s\d\/\d)?)\s*("|inch(?:es)?|in\b)/g)) out.add(m[1].replace(/\s+/g, '-') + 'in');
  for (const m of t.matchAll(/(?:dn|nb|nps)\s*(\d+)|(\d+)\s*(?:mm|nb|dn)\b/g)) out.add('dn' + (m[1] || m[2]));
  return out;
}

export interface Match<P> { product: P; score: number }
/** Best inventory match for an enquiry description, or null when nothing is a confident match. */
export function matchProduct<P extends ProductLike & { code?: string | null; size?: string | null }>(desc: string, products: P[]): Match<P> | null {
  const d = traits(desc), dw = new Set(words(desc)), ds = sizes(desc);
  let best: Match<P> | null = null;
  for (const p of products) {
    const pt = productTraits(p);
    if (d.type && pt.type && d.type !== pt.type) continue;
    if (d.angle && pt.angle && d.angle !== pt.angle) continue;
    if (d.material && pt.material && d.material !== pt.material) continue;
    const ps = sizes(`${p.name} ${p.size || ''}`);
    if (ds.size && ps.size && ![...ds].some((x) => ps.has(x))) continue;
    const pw = words(`${p.name} ${p.sub_type || ''} ${p.size || ''} ${p.material || ''}`);
    const shared = pw.filter((w) => dw.has(w)).length;
    let score = shared + (d.type && d.type === pt.type ? 3 : 0) + ([...ds].some((x) => ps.has(x)) ? 3 : 0) + (d.material && d.material === pt.material ? 1 : 0);
    if (p.code && desc.toLowerCase().includes(p.code.toLowerCase())) score += 6;
    if (score >= 5 && (!best || score > best.score)) best = { product: p, score };
  }
  return best;
}
